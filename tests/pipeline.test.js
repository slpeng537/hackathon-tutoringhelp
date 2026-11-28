import { test } from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import { createApp } from '../server.js';
import { sampleSource, sampleAnalysis, demoCandidate } from '../lib/demo.js';
import { sampleReel } from '../lib/scenes.js';

delete process.env.OPENAI_API_KEY;
const originalAnalysis = { ...sampleAnalysis, insight: 'SECRET_ORIGINAL_INSIGHT' };
function transportFactory({ failOnce = false, delay = 0 } = {}) {
  const calls = []; let failed = false;
  return { calls, transport: async (args, meta) => {
    calls.push({ args, ...meta });
    if (delay) await new Promise(resolve => setTimeout(resolve, delay));
    if (failOnce && !failed && meta.stage === 'reel') { failed = true; throw Object.assign(new Error('fixture failure'), { status: 400 }); }
    const result = meta.stage === 'recognition' ? sampleSource : meta.stage === 'analysis' ? originalAnalysis : meta.stage === 'reel' ? sampleReel(meta.questionId, 1, originalAnalysis) : meta.stage === 'variant' ? demoCandidate('numbers') : { answer: '3', reasoning: ['정확 계산으로 열린 구간의 정수를 센다.'], correctChoiceIndices: [2], conclusive: true, errors: [] };
    return { output_parsed: result, model: 'gpt-6-luna', usage: { input_tokens: 100, input_tokens_details: { cached_tokens: 25 }, output_tokens: 200, output_tokens_details: { reasoning_tokens: 50 } } };
  } };
}
async function start(mock) {
  const server = createApp({ dataDir: null, auth: false, aiTransport: mock.transport });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const origin = `http://127.0.0.1:${server.address().port}`;
  async function request(path, body, status = 200) {
    const res = await fetch(origin + path, body === undefined ? {} : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const data = await res.json(); assert.equal(res.status, status, JSON.stringify(data)); return data;
  }
  return { request, close: () => new Promise(resolve => server.close(resolve)) };
}
async function completed(request, path, predicate) {
  for (let i = 0; i < 300; i++) {
    const s = await request(path);
    if (predicate(s)) return s;
    await new Promise(resolve => setTimeout(resolve, 10));
  }
  assert.fail('Pipeline did not reach expected state');
}
const picture = (await sharp({ create: { width: 30, height: 30, channels: 3, background: 'white' } }).png().toBuffer()).toString('base64');

test('five-call pipeline, blind verification, cached playback, and separate invalidation', async () => {
  const mock = transportFactory(); const app = await start(mock);
  try {
    let s = await app.request('/api/sessions', { nickname: '시험 학생', lesson: '파이프라인' }, 201);
    const path = `/api/sessions/${s.id}`;
    s = await app.request(`${path}/photos`, { images: [{ name: 'fixture.png', data: picture }] });
    const record = `${path}/records/${s.records[0].id}`;
    await app.request(`${record}/confirm`, sampleSource);
    assert.equal(mock.calls.length, 1, 'confirmation performs no AI call');
    await app.request(`${path}/process`, {}, 202);
    s = await completed(app.request, path, s => s.records[0].verification && !s.records[0].processing);
    assert.deepEqual(mock.calls.map(c => c.stage), ['recognition', 'analysis', 'reel', 'variant', 'verification']);
    for (const c of mock.calls) {
      const imageCount = c.args.input[1].content.filter(c => c.type === 'input_image').length;
      assert.equal(imageCount, c.stage === 'recognition' ? 1 : 0);
      if (c.stage === 'verification') assert.ok(!JSON.stringify(c.args).includes('SECRET_ORIGINAL_INSIGHT'));
    }
    await app.request(`${record}/reel`); await app.request(`${record}/reel`);
    await app.request(`${path}/process`, {}, 202);
    await completed(app.request, path, s => !s.records[0].processing);
    assert.equal(mock.calls.length, 5, 'retrieval/replay/resume reuse cached artifacts');
    const reel = structuredClone(s.records[0].reel);
    await app.request(`${record}/approve`, { reviewAcknowledged: true });
    await app.request(`${record}/invalidate`, { kind: 'candidate' });
    s = await app.request(path); assert.deepEqual(s.records[0].reel, reel); assert.equal(s.records[0].approved, false);
    await app.request(`${record}/invalidate`, { kind: 'source' });
    s = await app.request(path); assert.equal(s.records[0].reel, null); assert.equal(s.records[0].analysis, null);
    assert.equal(s.records[0].sourceRevision, 2);
  } finally { await app.close(); }
});
test('failed reel resumes from cached original analysis', async () => {
  const mock = transportFactory({ failOnce: true }); const app = await start(mock);
  try {
    let s = await app.request('/api/sessions', { nickname: '복구', lesson: '중단 복구' }, 201);
    const path = `/api/sessions/${s.id}`;
    s = await app.request(`${path}/photos`, { images: [{ name: 'fixture.png', data: picture }] });
    await app.request(`${path}/records/${s.records[0].id}/confirm`, sampleSource);
    await app.request(`${path}/process`, {}, 202);
    s = await completed(app.request, path, s => s.records[0].stages.reel?.status === 'failed' && !s.records[0].processing);
    assert.ok(s.records[0].analysis); assert.equal(s.records[0].candidate, null);
    await app.request(`${path}/process`, {}, 202);
    await completed(app.request, path, s => !!s.records[0].verification && !s.records[0].processing);
    assert.equal(mock.calls.filter(c => c.stage === 'analysis').length, 1);
    assert.equal(mock.calls.filter(c => c.stage === 'reel').length, 2);
  } finally { await app.close(); }
});
test('20 questions use bounded concurrency and expose partial reel completion', async () => {
  const mock = transportFactory({ delay: 4 }); let active = 0, maxActive = 0;
  const original = mock.transport;
  mock.transport = async (...args) => { active++; maxActive = Math.max(maxActive, active); try { return await original(...args); } finally { active--; } };
  const app = await start(mock);
  try {
    let s = await app.request('/api/sessions', { nickname: '배치', lesson: '20문항' }, 201);
    const path = `/api/sessions/${s.id}`;
    for (let i = 0; i < 20; i++) await app.request(`${path}/photos`, { images: [{ name: 'fixture.png', data: picture }] });
    s = await app.request(path);
    for (const r of s.records) await app.request(`${path}/records/${r.id}/confirm`, sampleSource);
    await app.request(`${path}/process`, {}, 202);
    s = await completed(app.request, path, s => s.records.some(r => r.reel) && s.records.some(r => !r.verification));
    assert.ok(s.records.some(r => r.processing));
    s = await completed(app.request, path, s => s.records.every(r => r.verification && !r.processing));
    assert.equal(s.records.length, 20); assert.ok(maxActive <= 2);
    assert.equal(mock.calls.length, 100);
  } finally { await app.close(); }
});
test('budget guard pauses work rather than bypassing verification', async () => {
  const before = process.env.MAX_QUESTION_KRW; process.env.MAX_QUESTION_KRW = '1';
  const mock = transportFactory(); const app = await start(mock);
  try {
    let s = await app.request('/api/sessions', { nickname: '예산', lesson: '한도' }, 201);
    const path = `/api/sessions/${s.id}`;
    s = await app.request(`${path}/sample`, {});
    // Edit the example text to force a live analysis with a tiny budget.
    await app.request(`${path}/records/${s.records[0].id}/confirm`, { ...sampleSource, question: sampleSource.question.replace('-3x', '-12x') });
    await app.request(`${path}/process`, {}, 202);
    s = await completed(app.request, path, s => !!s.records[0].stages.analysis?.error && !s.records[0].processing);
    assert.equal(s.records[0].approved, false); assert.equal(s.records[0].verification, null); assert.equal(mock.calls.length, 0);
  } finally { if (before === undefined) delete process.env.MAX_QUESTION_KRW; else process.env.MAX_QUESTION_KRW = before; await app.close(); }
});
