import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, rm, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { createApp } from '../server.js';
import { loadServerEnv } from '../lib/env.js';

test('server-local environment uses local overrides and preserves deployment environment', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'tutor-env-'));
  try {
    await writeFile(join(dir, '.env'), 'TUTOR_TEST_VALUE=base\nTUTOR_TEST_DEPLOY=base\n');
    await writeFile(join(dir, '.env.local'), 'TUTOR_TEST_VALUE=local\nTUTOR_TEST_DEPLOY=local\n');
    process.env.TUTOR_TEST_DEPLOY = 'deployment';
    loadServerEnv(dir);
    assert.equal(process.env.TUTOR_TEST_VALUE, 'local');
    assert.equal(process.env.TUTOR_TEST_DEPLOY, 'deployment');
  } finally { delete process.env.TUTOR_TEST_VALUE; delete process.env.TUTOR_TEST_DEPLOY; await rm(dir, { recursive: true, force: true }); }
});
test('login protects operator data, demo workspaces are isolated, and logout revokes access', async () => {
  const previous = process.env.OPENAI_API_KEY;
  process.env.OPENAI_API_KEY = 'test-canary-never-a-real-key';
  const server = createApp({ dataDir: null, appPassword: 'test-only-workspace-password' });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const origin = `http://127.0.0.1:${server.address().port}`;
  async function request(path, body, cookie = '', expected = 200) {
    const res = await fetch(origin + path, body === undefined ? { headers: { Cookie: cookie } } : { method: 'POST', headers: { Cookie: cookie, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const text = await res.text();
    assert.ok(!text.includes(process.env.OPENAI_API_KEY));
    assert.equal(res.status, expected, text);
    return { data: JSON.parse(text), cookie: res.headers.get('set-cookie')?.split(';')[0], headers: res.headers };
  }
  try {
    await request('/api/students', undefined, '', 401);
    await request('/api/auth/login', { password: 'wrong' }, '', 401);
    const operator = await request('/api/auth/login', { password: 'test-only-workspace-password' });
    assert.match(operator.headers.get('set-cookie'), /HttpOnly; SameSite=Strict/);
    const student = await request('/api/students', { name: '비공개 학생' }, operator.cookie, 201);
    const work = await request('/api/sessions', { studentId: student.data.id, lesson: '비공개 숙제' }, operator.cookie, 201);
    const guest = await request('/api/auth/demo', {});
    assert.deepEqual((await request('/api/students', undefined, guest.cookie)).data, []);
    await request(`/api/sessions/${work.data.id}`, undefined, guest.cookie, 404);
    const guestSession = await request('/api/sessions', { nickname: '체험', lesson: '샘플' }, guest.cookie, 201);
    const path = `/api/sessions/${guestSession.data.id}`;
    const sample = await request(`${path}/sample`, {}, guest.cookie);
    const r = sample.data.records[0];
    await request(`${path}/records/${r.id}/confirm`, { ...r.source, question: r.source.question.replace('-3x', '-12x') }, guest.cookie);
    await request(`${path}/records/${r.id}/analyze`, {}, guest.cookie, 403);
    assert.equal((await request('/api/config', undefined, guest.cookie)).data.live, false);
    await request('/api/auth/logout', {}, operator.cookie);
    await request('/api/students', undefined, operator.cookie, 401);
    const env = await fetch(origin + '/.env.local'); assert.equal(env.status, 404);
    for (const path of ['/app.js', '/build/reels.js']) {
      const res = await fetch(origin + path); assert.equal(res.status, 200);
      assert.ok(!(await res.text()).includes(process.env.OPENAI_API_KEY));
    }
  } finally { await new Promise(resolve => server.close(resolve)); if (previous === undefined) delete process.env.OPENAI_API_KEY; else process.env.OPENAI_API_KEY = previous; }
});
test('Git ignores real environment and credential files while keeping the empty template', () => {
  const result = execFileSync('git', ['check-ignore', '.env.local', '.env.production', 'secrets.json', 'private.key'], { encoding: 'utf8' });
  assert.equal(result.trim().split('\n').length, 4);
  assert.throws(() => execFileSync('git', ['check-ignore', '.env.example'], { stdio: 'pipe' }));
});
