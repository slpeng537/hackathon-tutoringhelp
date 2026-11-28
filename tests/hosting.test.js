import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
import { createApp } from '../server.js';
import { createSupabase, hostedSupabase } from '../lib/supabase.js';
import { runNextStage } from '../lib/cloud-jobs.js';
import { sampleSource } from '../lib/demo.js';

const migration = await readFile(new URL('../supabase/migrations/20261128060000_tutor_hosting.sql', import.meta.url), 'utf8');

test('hosting accepts Supabase integration aliases and requires a server key', () => {
  const integrationEnv = { NEXT_PUBLIC_SUPABASE_URL: ' https://supabase.test/ ', SUPABASE_SERVICE_ROLE_KEY: ' unit-test-server-key ' };
  assert.doesNotThrow(() => hostedSupabase(integrationEnv));
  assert.throws(() => hostedSupabase({ SUPABASE_URL: integrationEnv.NEXT_PUBLIC_SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY: 'publishable' }));
});

async function migrate(t) {
  const db = new PGlite();
  t.after(() => db.close());
  await db.exec(`create role anon; create role authenticated; create role service_role bypassrls;
    create schema storage;
    create table storage.buckets (id text primary key, name text, public boolean,
      file_size_limit bigint, allowed_mime_types text[]);`);
  await db.exec(migration);
  return db;
}

test('Supabase migration restricts access, fences expired writers and enforces the shared cost limit', async t => {
  const db = await migrate(t);
  const student = randomUUID(), session = randomUUID(), old = randomUUID(), current = randomUUID();
  const namespace = 'test:production', workspace = namespace + ':operator';
  const bool = async (sql, args) => (await db.query('select ' + sql + ' as value', args)).rows[0].value;
  assert.equal(await bool("has_table_privilege('anon', 'tutor_sessions', 'select')"), false);
  assert.equal(await bool("has_function_privilege('authenticated', 'tutor_acquire(text,text,uuid,integer)', 'execute')"), false);
  assert.equal(await bool("has_function_privilege('service_role', 'tutor_acquire(text,text,uuid,integer)', 'execute')"), true);
  assert.equal(await bool("(select public from storage.buckets where id='tutor-private')"), false);
  await db.query("insert into tutor_students values ($1, $2, '{}')", [workspace, student]);
  const save = token => bool("tutor_save_session($1,$2,$3,$4,'{}','{}')", [workspace, session, student, token]);
  const acquire = (token, seconds) => bool('tutor_acquire($1,$2,$3,$4)', [workspace, 'session:' + session, token, seconds]);
  assert.equal(await save(null), true);
  assert.equal(await acquire(old, 0), true);
  assert.equal(await acquire(current, 30), true);
  assert.equal(await acquire(randomUUID(), 30), false);
  assert.equal(await save(old), false);
  assert.equal(await save(current), true);
  await Promise.all([6, 6].map(cost => bool('tutor_reserve($1,$2,$3,10)', [namespace, randomUUID(), cost])))
    .then(results => assert.equal(results.filter(Boolean).length, 1));
});

// The production adapter still issues the real REST/RPC shapes. Each mock query
// returns fresh JSON, like separate Vercel invocations reading Supabase.
function supabaseTransport(db) {
  const photos = new Map();
  return async (address, options) => {
    const { pathname, searchParams } = new URL(address);
    assert.equal(options.headers.apikey, 'unit-test-server-key');
    const { method } = options;
    if (pathname === '/storage/v1/bucket/tutor-private') {
      const { rows } = await db.query("select public from storage.buckets where id = 'tutor-private'");
      return Response.json(rows[0]);
    }
    if (pathname.startsWith('/storage/v1/')) {
      const path = decodeURIComponent(pathname.split('/tutor-private')[1]);
      if (method === 'POST') { photos.set(path, options.body); return Response.json({}); }
      return photos.has(path) ? new Response(photos.get(path)) : new Response(null, { status: 404 });
    }
    const data = options.body ? JSON.parse(options.body) : {};
    const table = pathname.split('/').at(-1);
    const values = Object.values(data);
    const slots = values.map((_, i) => '$' + (i + 1));
    if (pathname.includes('/rpc/')) {
      const args = Object.keys(data).map((key, i) => key + ' => ' + slots[i]);
      const { rows } = await db.query(`select ${table}(${args}) as result`, values);
      return Response.json(rows[0].result);
    }
    const filters = [];
    for (const [key, filter] of searchParams) {
      if (!/^(eq|gt)\./.test(filter)) continue;
      values.push(filter.slice(3));
      filters.push(`${key} ${filter.startsWith('eq.') ? '=' : '>'} $${values.length}`);
    }
    const where = filters.length ? ' where ' + filters.join(' and ') : '';
    if (method === 'GET') return Response.json((await db.query(`select ${searchParams.get('select')} from ${table}${where}`, values)).rows);
    if (method === 'POST') await db.query(`insert into ${table} (${Object.keys(data)}) values (${slots})`, values);
    if (method === 'PATCH') await db.query(`update ${table} set ${Object.keys(data).map((key, i) => `${key} = ${slots[i]}`)}${where}`, values);
    if (method === 'DELETE') await db.query(`delete from ${table}${where}`, values);
    return new Response(null, { status: 204 });
  };
}

test('hosted HTTP flow persists in Supabase across API and queue invocations and exports a PDF', async t => {
  const db = await migrate(t);
  const fetcher = supabaseTransport(db);
  const hosted = () => createSupabase({ url: 'https://supabase.test', key: 'unit-test-server-key', namespace: 'test:production', fetcher });
  const jobs = [];
  const dispatch = async job => { jobs.push(job); };
  async function start() {
    const server = createApp({ supabase: hosted(), dispatch, appPassword: 'unit-test-password' });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    t.after(() => server.close());
    return `http://127.0.0.1:${server.address().port}`;
  }
  let origin = await start(), cookie = '';
  async function request(path, input, status = 200) {
    const headers = { Cookie: cookie };
    if (input !== undefined) headers['Content-Type'] = 'application/json';
    const response = await fetch(origin + '/api' + path, { headers, method: input === undefined ? 'GET' : 'POST', body: JSON.stringify(input) });
    assert.equal(response.status, status, response.ok ? undefined : await response.clone().text());
    return response;
  }
  await request('/health');
  await request('/students', undefined, 401);
  const login = await request('/auth/login', { password: 'unit-test-password' });
  assert.match(login.headers.get('set-cookie'), /HttpOnly.*Secure/);
  cookie = login.headers.get('set-cookie').split(';')[0];
  assert.equal((await (await request('/config')).json()).levelTestAvailable, false);
  const student = await (await request('/students', { name: '민준' }, 201)).json();
  const created = await (await request('/sessions', { studentId: student.id, lesson: '미분 오답' }, 201)).json();
  const path = `/sessions/${created.id}`;
  const uploaded = await (await request(path + '/sample', {})).json();
  const record = path + '/records/' + uploaded.records[0].id;
  assert.equal((await request(record + '/photo')).headers.get('content-type'), 'image/jpeg');
  await request(record + '/confirm', sampleSource);
  await request(path + '/process', {}, 202);
  await request(path + '/pdf', undefined, 409);
  for (let step = 0; step < 4; step++) {
    assert.equal(jobs.length, 1);
    await runNextStage({ ...jobs.shift(), supabase: hosted(), dispatch });
  }
  assert.equal(jobs.length, 0);
  origin = await start();
  const session = await (await request(path)).json();
  assert.equal(session.records[0].verification.status, 'passed');
  assert.equal(session.records[0].processing, false);
  assert.equal('imagePath' in session.records[0], false);
  await request(record + '/approve', { reviewAcknowledged: true });
  assert.equal(Buffer.from(await (await request(path + '/pdf')).arrayBuffer()).subarray(0, 5).toString(), '%PDF-');
  const operatorCookie = cookie;
  const demo = await request('/auth/demo', {});
  cookie = demo.headers.get('set-cookie').split(';')[0];
  assert.deepEqual(await (await request('/students')).json(), []);
  await request(record + '/photo', undefined, 404);
  cookie = operatorCookie;
  await request('/auth/logout', {});
  await request('/students', undefined, 401);
});
