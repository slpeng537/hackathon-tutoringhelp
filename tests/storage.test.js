import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../server.js';
import { sampleSource, demoCandidate } from '../lib/demo.js';
import { worksheetPdf } from '../lib/pdf.js';

async function start(options) {
  const app = createApp({ ...options, auth: false });
  await new Promise(resolve => app.listen(0, '127.0.0.1', resolve));
  return { app, origin: `http://127.0.0.1:${app.address().port}` };
}
const close = app => new Promise(resolve => app.close(resolve));
async function request(origin, path, body, status = 200) {
  const res = await fetch(origin + path, body === undefined ? {} : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const data = await res.json(); assert.equal(res.status, status, JSON.stringify(data)); return data;
}

test('student folders, renamed names, photos and approved questions survive server restart', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'tutor-storage-'));
  let server;
  try {
    server = await start({ dataDir: dir });
    const student = await request(server.origin, '/api/students', { name: '지우' }, 201);
    const other = await request(server.origin, '/api/students', { name: '서준' }, 201);
    let s = await request(server.origin, '/api/sessions', { studentId: student.id, lesson: '미분 1회차' }, 201);
    const path = `/api/sessions/${s.id}`;
    s = await request(server.origin, `${path}/sample`, {});
    const record = `${path}/records/${s.records[0].id}`;
    await request(server.origin, `${record}/confirm`, sampleSource);
    await request(server.origin, `${record}/analyze`, {});
    await request(server.origin, `${record}/generate`, { mode: 'numbers' });
    await request(server.origin, `${record}/approve`, { reviewAcknowledged: true });
    await request(server.origin, `/api/students/${student.id}`, { name: '지우 수학' });
    await close(server.app); server = await start({ dataDir: dir });
    const folders = await request(server.origin, '/api/students');
    assert.equal(folders.find(s => s.id === student.id).name, '지우 수학');
    assert.equal(folders.find(s => s.id === other.id).sessionCount, 0);
    const detail = await request(server.origin, `/api/students/${student.id}`);
    assert.equal(detail.sessions[0].approvedCount, 1);
    const restored = await request(server.origin, path);
    assert.equal(restored.nickname, '지우 수학');
    assert.equal(restored.records[0].approved, true);
    assert.equal(restored.records[0].candidate.answer, '3');
    await request(server.origin, `/api/students/${student.id}/trash`, {});
    assert.ok(!(await request(server.origin, '/api/students')).some(s => s.id === student.id));
    await request(server.origin, path, undefined, 404);
    assert.equal((await request(server.origin, '/api/trash'))[0].id, student.id);
    await request(server.origin, `/api/students/${student.id}/restore`, {});
    const photo = await fetch(server.origin + restored.records[0].photoUrl);
    assert.equal(photo.headers.get('content-type'), 'image/jpeg');
    assert.ok((await photo.arrayBuffer()).byteLength > 1000);
    const pdf = await fetch(server.origin + `${path}/pdf`);
    assert.equal(pdf.headers.get('content-type'), 'application/pdf');
    assert.equal(Buffer.from(await pdf.arrayBuffer()).subarray(0, 4).toString(), '%PDF');
    await request(server.origin, `${record}/generate`, { mode: 'numbers' });
    await close(server.app); server = await start({ dataDir: dir });
    assert.equal((await request(server.origin, path)).records[0].approved, false);
  } finally { if (server) await close(server.app); await rm(dir, { recursive: true, force: true }); }
});

test('fixed PDF download reports missing file and serves the configured PDF unchanged', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'tutor-level-test-'));
  const levelTestPath = join(dir, 'level-test.pdf');
  const server = await start({ dataDir: null, levelTestPath });
  try {
    assert.equal((await request(server.origin, '/api/config')).levelTestAvailable, false);
    await request(server.origin, '/api/level-test', undefined, 404);
    const fixture = await worksheetPdf([demoCandidate('numbers')]);
    await writeFile(levelTestPath, fixture);
    assert.equal((await request(server.origin, '/api/config')).levelTestAvailable, true);
    const res = await fetch(server.origin + '/api/level-test');
    assert.equal(res.headers.get('content-type'), 'application/pdf');
    assert.match(res.headers.get('content-disposition'), /^attachment/);
    assert.deepEqual(Buffer.from(await res.arrayBuffer()), fixture);
    await writeFile(levelTestPath, 'not a pdf');
    assert.equal((await request(server.origin, '/api/config')).levelTestAvailable, false);
  } finally { await close(server.app); await rm(dir, { recursive: true, force: true }); }
});
