import http from 'node:http';
import { randomUUID, createHash } from 'node:crypto';
import { readFile, stat } from 'node:fs/promises';
import { resolve, extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { z } from 'zod';
import { questionSchema } from './lib/schemas.js';
import { sampleSource, sameSample, publicQuestion } from './lib/demo.js';
import { exactVerification, manualVerification } from './lib/verify.js';
import { recognize, verifyLive } from './lib/ai.js';
import { worksheetPdf, mathSvg } from './lib/pdf.js';
import { openStore } from './lib/store.js';
import { loadServerEnv } from './lib/env.js';
import { createAIRuntime } from './lib/ai-runtime.js';
import { createPipeline, resetSource } from './lib/pipeline.js';
import { createAuth } from './lib/auth.js';
import { queueSession } from './lib/cloud-jobs.js';

loadServerEnv(fileURLToPath(new URL('.', import.meta.url)));

const root = fileURLToPath(new URL('.', import.meta.url));
const fail = (status, message) => { throw Object.assign(new Error(message), { status }); };
const digest = b => createHash('sha256').update(b).digest('hex');
const clone = x => structuredClone(x);
const sample = await readFile(resolve(root, 'public/assets/sample-homework.png'));
const sampleHash = digest(sample);
const hostedSample = () => sharp(sample).rotate().resize({ width: 1800, withoutEnlargement: true }).jpeg({ quality: 90 }).toBuffer();
const sourceShape = questionSchema.extend({ needsClearer: z.boolean(), concerns: z.array(z.string().max(500)).max(10) });
function validateQuestion(q, checkMath = false) {
  if (q.answerFormat === '객관식' && q.choices.length !== 5) fail(422, '객관식 선택지 5개를 입력하세요.');
  if (q.answerFormat === '단답형' && q.choices.length) fail(422, '단답형은 선택지를 비워 주세요.');
  if (checkMath) for (const text of [q.question, ...q.conditions, ...q.choices]) {
    const rest = text.replace(/\$\$[\s\S]*?\$\$|\$[^$]+\$/g, token => {
      try { mathSvg(token.replace(/^\$\$?|\$\$?$/g, '')); }
      catch { fail(422, '수식 표기를 확인해 주세요. LaTeX 명령과 중괄호가 올바른지 확인하세요.'); }
      return '';
    });
    if (rest.includes('$')) fail(422, '수식의 시작과 끝에 $ 기호를 짝지어 입력하세요.');
  }
  return q;
}
export function isProcessing(record) {
  return !!record.queued || (!!record.busy && (!record.processingUntil || record.processingUntil > Date.now()));
}
function view(s) {
  return { id: s.id, studentId: s.studentId, nickname: s.nickname, lesson: s.lesson, records: s.records.map(record => {
    const { image, imagePath, sample, busy, processingUntil, ...r } = record;
    return { ...r, processing: isProcessing(record) };
  }) };
}
function invalidate(record) { record.approved = false; record.reviewAcknowledged = false; record.pdfReady = false; }
async function body(req) {
  // Vercel may deserialize JSON before invoking a Node API route.
  if (req.body !== undefined && typeof req.body === 'object' && !Buffer.isBuffer(req.body)) return req.body;
  let bytes = 0; const chunks = [];
  for await (const chunk of req) {
    bytes += chunk.length;
    if (bytes > 24 * 1024 * 1024) fail(413, '사진 용량이 큽니다. 사진을 나누어 올려 주세요.');
    chunks.push(chunk);
  }
  try { return JSON.parse(Buffer.concat(chunks).toString() || '{}'); }
  catch { fail(400, '요청 형식이 올바르지 않습니다.'); }
}
function json(res, status, data) { res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(data)); }
async function makeRecord(s, input, previous, runtime, cloud = false) {
  const buffer = input === 'sample' ? sample : Buffer.from(z.string().max(16 * 1024 * 1024).parse(input.data), 'base64');
  if (!buffer.length || buffer.length > 12 * 1024 * 1024) fail(413, '사진 한 장은 12MB 이하로 올려 주세요.');
  const isSample = digest(buffer) === sampleHash;
  if (cloud && s.demo && !isSample) fail(403, '샘플 작업실에서는 제공된 사진만 사용할 수 있습니다.');
  let image;
  try {
    const decoder = sharp(buffer, { limitInputPixels: 40_000_000 });
    const metadata = await decoder.metadata();
    if (!['jpeg', 'png', 'webp'].includes(metadata.format)) throw new Error('Unsupported image format');
    image = await decoder.rotate().resize({ width: 1800, withoutEnlargement: true }).jpeg({ quality: 90 }).toBuffer();
  }
  catch { fail(415, '사진을 읽을 수 없습니다. JPG, PNG, WebP 사진을 선택하세요. HEIC는 JPG로 변환해 주세요.'); }
  const id = previous?.id || randomUUID();
  const record = { id, name: input === 'sample' ? '샘플 오답 사진' : String(input.name || '숙제 사진').slice(0, 100), image,
    sample: isSample, photoUrl: `/api/sessions/${s.id}/records/${id}/photo`,
    source: null, confirmed: false, analysis: null, candidate: null, mode: 'numbers', attempt: 0,
    approved: false, excluded: false, verification: null, error: '', busy: false, sourceRevision: (previous?.sourceRevision || 0) + 1, stages: {}, reel: null };
  try {
    record.source = validateQuestion(isSample ? clone(sampleSource) : await runtime.run(s, record, () => recognize(image)));
  } catch (error) { if (error.storage) throw error; record.error = error.status === 503 ? error.message : '사진 인식에 실패했습니다. 잠시 후 다시 시도하거나 더 선명한 사진으로 교체해 주세요.'; }
  return record;
}

export function createApp({ dataDir = process.env.DATA_DIR || resolve(root, 'data'), levelTestPath = process.env.LEVEL_TEST_PDF || resolve(root, 'data/level-test.pdf'), aiTransport, auth = true, appPassword, supabase, dispatch } = {}) {
  const store = supabase ? null : openStore(dataDir);
  const runtime = store ? createAIRuntime({ dataDir, transport: aiTransport, save: store.saveSession }) : null;
  const pipeline = store ? createPipeline({ runtime, save: store.saveSession }) : null;
  const authentication = createAuth(appPassword, supabase?.auth);
  const demos = new Map();
  let samplePhoto;
  const maxQuestions = Math.max(20, Math.min(500, Number(process.env.MAX_SESSION_QUESTIONS || 100)));
  const studentView = (student, work) => ({
    ...student, sessionCount: work.length, generatedCount: work.reduce((n, s) => n + s.generatedCount, 0),
  });
  async function levelTest() {
    if (supabase) return supabase.levelTest();
    try { return (await stat(levelTestPath)).isFile() ? await readFile(levelTestPath) : null; }
    catch (error) { if (error.code === 'ENOENT') return null; throw error; }
  }
  const isPdf = bytes => bytes?.subarray(0, 5).toString() === '%PDF-';
  return http.createServer(async (req, res) => {
    let lease;
    let responseArgs;
    const end = res.end.bind(res);
    if (supabase && req.method === 'POST') res.end = (...args) => { responseArgs = args; return res; };
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    try {
      const url = new URL(req.url, 'http://localhost');
      const path = url.pathname;
      if (req.method === 'POST' && req.headers.origin && new URL(req.headers.origin).host !== req.headers.host) fail(403, '다른 사이트에서는 요청할 수 없습니다.');
      if (path === '/api/health' && req.method === 'GET') {
        try { await supabase?.ready(); }
        catch (error) {
          const reason = ['authentication', 'bucket', 'schema', 'connection'].includes(error.reason) ? error.reason : 'upstream';
          return json(res, 503, { ok: false, reason, error: '저장소에 연결하지 못했습니다. 잠시 후 다시 시도해 주세요.' });
        }
        return json(res, 200, { ok: true, storage: supabase ? 'supabase' : 'local' });
      }
      const identity = auth ? await authentication.identify(req) : { id: 'test', demo: false };
      if (path === '/api/config' && req.method === 'GET') return json(res, 200, { live: !!process.env.OPENAI_API_KEY && !!identity && !identity.demo, authRequired: auth && !identity, authConfigured: authentication.configured, demo: !!identity?.demo, levelTestAvailable: !!identity && !identity.demo && isPdf(await levelTest()), uploadMaxBytes: supabase ? 3_000_000 : null, maxQuestions, pricePerQuestion: 150 });
      if (path === '/api/auth/login' && req.method === 'POST') {
        const { password } = z.object({ password: z.string().max(1024) }).parse(await body(req));
        await authentication.login(req, res, password); return json(res, 200, { ok: true });
      }
      if (path === '/api/auth/demo' && req.method === 'POST') { await authentication.login(req, res, '', true); return json(res, 200, { ok: true }); }
      if (path === '/api/auth/logout' && req.method === 'POST') { await authentication.logout(req, res); return json(res, 200, { ok: true }); }
      if (path.startsWith('/api/') && !identity) fail(401, '먼저 작업실에 로그인해 주세요.');
      if (!path.startsWith('/api/')) return await serveStatic(req, res, path);
      let workspace = { store, runtime, pipeline };
      if (supabase) {
        if (identity.demo) samplePhoto ||= hostedSample();
        const cloudStore = supabase.workspace(identity, identity.demo ? await samplePhoto : undefined);
        const save = s => cloudStore.saveSession(s, lease);
        const cloudRuntime = createAIRuntime({ transport: aiTransport, usage: supabase.usage, save });
        workspace = {
          store: { ...cloudStore, saveSession: save, createSession: s => cloudStore.saveSession(s) },
          runtime: cloudRuntime,
          pipeline: createPipeline({ runtime: cloudRuntime, save }),
        };
      } else if (identity.demo) {
        for (const [id, entry] of demos) if (entry.expires < Date.now()) demos.delete(id);
        if (!demos.has(identity.id)) {
          const demoStore = openStore(null);
          const demoRuntime = createAIRuntime({ save: demoStore.saveSession });
          demos.set(identity.id, { store: demoStore, runtime: demoRuntime, pipeline: createPipeline({ runtime: demoRuntime, save: demoStore.saveSession }), expires: identity.expires });
        }
        workspace = demos.get(identity.id);
      }
      return await handleWorkspace();
      async function handleWorkspace() {
      const { store, runtime, pipeline } = workspace;
      if (path === '/api/level-test' && req.method === 'GET') {
        if (identity?.demo) fail(403, '샘플 작업실에서는 등록된 시험지를 내려받을 수 없습니다.');
        const pdf = await levelTest();
        if (!isPdf(pdf)) fail(404, '레벨 테스트 PDF가 아직 등록되지 않았습니다.');
        res.writeHead(200, { 'Content-Type': 'application/pdf', 'Content-Disposition': `attachment; filename="level-test.pdf"; filename*=UTF-8''${encodeURIComponent('수학_레벨테스트.pdf')}`, 'Cache-Control': 'no-store' });
        return res.end(pdf);
      }
      if (path === '/api/students' && req.method === 'GET') {
        const [students, sessions] = await Promise.all([store.listStudents(), store.listSessions()]);
        return json(res, 200, students.filter(s => !s.deletedAt).map(s => studentView(s, sessions.filter(work => work.studentId === s.id))));
      }
      if (path === '/api/trash' && req.method === 'GET') {
        return json(res, 200, (await store.listStudents()).filter(s => s.deletedAt).map(({ id, name, deletedAt }) => ({ id, name, deletedAt })));
      }
      if (path === '/api/students' && req.method === 'POST') {
        const { name } = z.object({ name: z.string().trim().min(1).max(30) }).parse(await body(req));
        const student = { id: randomUUID(), name, createdAt: Date.now() };
        await store.saveStudent(student);
        return json(res, 201, studentView(student, []));
      }
      const studentPath = path.match(/^\/api\/students\/([^/]+)(?:\/(trash|restore))?$/);
      if (studentPath) {
        if (store.cloud && req.method === 'POST') lease = await store.acquire('student:' + studentPath[1], 30);
        const student = await store.getStudent(studentPath[1]);
        if (!student) fail(404, '학생 폴더를 찾을 수 없습니다.');
        const work = await store.listSessions(student.id);
        if (studentPath[2] && req.method === 'POST') {
          if (work.some(s => s.processing)) fail(409, '문항 처리가 끝난 뒤 폴더를 이동하세요.');
          if (studentPath[2] === 'trash') student.deletedAt = Date.now(); else delete student.deletedAt;
          await store.saveStudent(student); return json(res, 200, { ok: true });
        }
        if (student.deletedAt) fail(404, '휴지통에 있는 학생 폴더입니다.');
        if (req.method === 'POST') {
          student.name = z.object({ name: z.string().trim().min(1).max(30) }).parse(await body(req)).name;
          await store.saveStudent(student);
        } else if (req.method !== 'GET') fail(405, '지원하지 않는 요청입니다.');
        return json(res, 200, { student: studentView(student, work), sessions: work.sort((a, b) => b.updatedAt - a.updatedAt) });
      }
      if (path === '/api/sessions' && req.method === 'POST') {
        const input = z.object({ studentId: z.string().optional(), nickname: z.string().trim().min(1).max(30).optional(), lesson: z.string().trim().min(1).max(80) }).parse(await body(req));
        let student = input.studentId ? await store.getStudent(input.studentId) : null;
        if (input.studentId && (!student || student.deletedAt)) fail(404, '학생 폴더를 찾을 수 없습니다.');
        if (!student) {
          if (!input.nickname) fail(422, '학생 이름을 입력하세요.');
          student = (await store.listStudents()).find(s => s.name === input.nickname && !s.deletedAt);
          if (!student) { student = { id: randomUUID(), name: input.nickname, createdAt: Date.now() }; await store.saveStudent(student); }
        }
        if (identity.demo && (await store.listSessions()).length >= 5) fail(429, '데모에서는 숙제를 5회까지 체험할 수 있습니다.');
        const s = { id: randomUUID(), studentId: student.id, nickname: student.name, lesson: input.lesson, records: [], touched: Date.now(), exporting: false, demo: !!identity.demo };
        await store.createSession(s);
        return json(res, 201, view(s));
      }
      const parts = path.match(/^\/api\/sessions\/([^/]+)(?:\/(.*))?$/);
      if (parts) {
        if (store.cloud && req.method === 'POST' && !/^[0-9a-f-]{36}$/i.test(parts[1])) fail(404, '저장된 오답 학습지를 찾을 수 없습니다.');
        if (store.cloud && req.method === 'POST') lease = await store.acquire('session:' + parts[1].toLowerCase());
        const s = await store.getSession(parts[1]);
        const student = s && await store.getStudent(s.studentId);
        if (!s || !student || student.deletedAt) fail(404, '저장된 오답 학습지를 찾을 수 없습니다.');
        s.nickname = student.name;
        if (req.method === 'POST') s.touched = Date.now();
        const tail = parts[2] || '';
        if (!tail && req.method === 'GET') return json(res, 200, view(s));
        if (req.method === 'POST' && s.exporting) fail(409, 'PDF를 만드는 중입니다. 잠시 후 다시 시도하세요.');
        if (tail === 'process' && req.method === 'POST') {
          const input = z.object({ ids: z.array(z.string()).max(500).optional() }).parse(await body(req));
          if (store.cloud) await queueSession({ s, ids: input.ids, store, identity, dispatch });
          else await pipeline.enqueue(s, input.ids); return json(res, 202, view(s));
        }
        if ((tail === 'photos' || tail === 'sample') && req.method === 'POST') {
          const input = await body(req);
          const inputs = tail === 'sample' ? Array(z.number().int().min(1).max(maxQuestions).parse(input.count || 1)).fill('sample') : z.array(z.object({ name: z.string(), data: z.string() })).min(1).max(store.cloud ? 1 : 8).parse(input.images);
          if (s.records.length + inputs.length > maxQuestions) fail(422, `한 숙제에는 최대 ${maxQuestions}문항까지 담을 수 있습니다.`);
          for (const input of inputs) { s.records.push(await makeRecord(s, input, undefined, runtime, store.cloud)); await store.saveSession(s); }
          return json(res, 200, view(s));
        }
        if (tail === 'pdf' && req.method === 'GET') {
          if (s.records.some(isProcessing)) fail(409, '문항 처리가 끝난 뒤 PDF를 저장하세요.');
          const approved = s.records.filter(r => r.approved && !r.excluded && r.candidate && r.verification?.status !== 'blocked');
          if (!approved.length) fail(422, '승인한 문항이 없습니다.');
          s.exporting = true;
          try {
            // Only student-visible fields cross the PDF boundary.
            const pdf = await worksheetPdf(approved.map(r => publicQuestion(r.candidate)));
            res.writeHead(200, { 'Content-Type': 'application/pdf', 'Content-Disposition': `inline; filename="practice-worksheet.pdf"; filename*=UTF-8''${encodeURIComponent('수학_연습문제.pdf')}`, 'Cache-Control': 'no-store' });
            res.end(pdf);
          } finally { s.exporting = false; }
          return;
        }
        const item = tail.match(/^records\/([^/]+)\/(photo|confirm|analyze|reel|reel-approve|generate|edit|approve|exclude|mode|replace|retry|invalidate)$/);
        if (item) {
          const r = s.records.find(r => r.id === item[1]);
          if (!r) fail(404, '문항을 찾을 수 없습니다.');
          const action = item[2];
          if (action === 'photo' && req.method === 'GET') { const image = await store.image(s, r); res.writeHead(200, { 'Content-Type': 'image/jpeg', 'Cache-Control': 'no-store' }); return res.end(image); }
          if (action === 'reel' && req.method === 'GET') {
            if (!r.reel || r.reel.sourceRevision !== r.sourceRevision) fail(404, '아직 준비된 원문 풀이 영상이 없습니다.');
            return json(res, 200, r.reel);
          }
          if (req.method !== 'POST') fail(405, '지원하지 않는 요청입니다.');
          if (store.cloud ? r.queued : r.busy) fail(409, '이 문항을 처리 중입니다.');
          r.busy = true;
          if (store.cloud) r.processingUntil = Date.now() + 290_000;
          try {
            const input = await body(req);
            if (action === 'confirm') {
              const source = validateQuestion(sourceShape.parse(input), true);
              if (!r.source || r.source.needsClearer || source.needsClearer) fail(422, '가려진 조건이나 그래프가 있습니다. 더 선명한 사진으로 교체해 주세요.');
              const hash = digest(JSON.stringify(publicQuestion(source)));
              if (r.sourceHash !== hash || !r.confirmed) {
                if (r.sourceHash && !r.dirty) r.sourceRevision = (r.sourceRevision || 1) + 1;
                resetSource(r);
              }
              r.source = source;
              r.sourceHash = hash; r.sourceRevision ||= 1;
              r.confirmed = true; r.dirty = false; r.error = '';
            } else if (action === 'analyze') {
              await pipeline.analyze(s, r);
            } else if (action === 'reel') {
              if (input.regenerate) { r.reel = null; r.reelApproved = false; }
              await pipeline.reel(s, r);
            } else if (action === 'reel-approve') {
              if (!r.reel || input.reviewAcknowledged !== true) fail(422, '원문과 영상의 수식·경계 조건을 확인한 뒤 승인하세요.');
              r.reelApproved = true;
            } else if (action === 'generate') {
              if (!r.confirmed || !r.analysis) fail(422, '먼저 원문을 확인하세요.');
              if (input.requestId) z.string().max(128).parse(input.requestId);
              if (input.requestId && r.lastGenerateRequest === input.requestId && r.candidate) return json(res, 200, view(s));
              const resuming = input.requestId && r.pendingGenerateRequest === input.requestId;
              if (!resuming) {
                if (r.attempt >= Number(process.env.MAX_USER_REGENERATIONS || 3) + 1) fail(429, '이 문항의 다시 만들기 횟수를 모두 사용했습니다.');
                invalidate(r); r.candidate = null; r.verification = null;
                r.mode = z.enum(['numbers', 'type']).parse(input.mode || r.mode);
                r.attempt++; r.pendingGenerateRequest = input.requestId || null;
              }
              await pipeline.variant(s, r); validateQuestion(r.candidate, true); await pipeline.verify(s, r);
              r.lastGenerateRequest = input.requestId || null; r.pendingGenerateRequest = null;
              r.excluded = false; r.dirty = false;
            } else if (action === 'edit') {
              if (!r.candidate) fail(422, '먼저 연습 문제를 만드세요.');
              invalidate(r);
              const q = validateQuestion(questionSchema.parse(input), true);
              r.candidate = { ...r.candidate, ...q }; r.dirty = false;
              // Never retain a stale pass after an edit, even if re-verification fails.
              r.verification = manualVerification();
              r.verification = r.sample && sameSample(r.source)
                ? exactVerification(r.candidate, r.source) || manualVerification()
                : await runtime.run(s, r, () => verifyLive(r.candidate, r.source, r.analysis));
            } else if (action === 'approve') {
              if (r.candidate) validateQuestion(r.candidate, true);
              if (r.dirty || !r.confirmed || !r.candidate || !r.verification || r.verification.status === 'blocked') fail(422, '수정 내용을 저장하고 검증 오류를 해결한 뒤 승인하세요.');
              if (input.reviewAcknowledged !== true) fail(422, '검증 결과와 발상·난이도·문체를 직접 검토한 뒤 승인하세요.');
              r.approved = true; r.excluded = false; r.reviewAcknowledged = input.reviewAcknowledged === true;
            } else if (action === 'exclude') {
              invalidate(r); r.excluded = !r.excluded;
            } else if (action === 'invalidate') {
              invalidate(r); r.dirty = true;
              if (input.kind === 'source') { r.confirmed = false; r.sourceRevision = (r.sourceRevision || 1) + 1; resetSource(r); }
            } else if (action === 'mode') {
              const mode = z.enum(['numbers', 'type']).parse(input.mode);
              if (mode !== r.mode) { invalidate(r); r.candidate = null; r.verification = null; r.mode = mode; }
            } else if (action === 'replace' || action === 'retry') {
              const next = await makeRecord(s, action === 'retry' ? { data: r.sample ? sample.toString('base64') : (await store.image(s, r)).toString('base64'), name: r.name } : input, r, runtime, store.cloud);
              Object.assign(r, next);
            }
          } finally { r.busy = false; delete r.processingUntil; await store.saveSession(s); }
          return json(res, 200, view(s));
        }
        fail(404, '요청을 찾을 수 없습니다.');
      }
      fail(404, '요청을 찾을 수 없습니다.');
      }
    } catch (error) {
      const status = error.status || (error instanceof z.ZodError ? 422 : 500);
      if (status === 500) console.error('Request failed:', error.name); // Never log photo payloads or keys.
      json(res, status, { error: status === 500 ? '처리하지 못했습니다. 서버 설정과 연결을 확인한 후 다시 시도하세요.' : error instanceof z.ZodError ? '입력 내용을 확인하세요.' : error.message });
    } finally {
      if (lease) await lease.release().catch(() => console.error('Storage lease release failed'));
      if (responseArgs) end(...responseArgs);
    }
  });
}

async function serveStatic(req, res, path) {
  if (req.method !== 'GET') fail(405, '지원하지 않는 요청입니다.');
  const vendor = path.startsWith('/vendor/');
  const base = resolve(root, vendor ? 'node_modules/katex/dist' : 'public');
  const requested = path === '/' ? 'index.html' : vendor ? path.slice(8) : path.slice(1);
  const target = resolve(base, requested);
  if (!target.startsWith(`${base}/`)) fail(403, '접근할 수 없습니다.');
  let file;
  try { file = await readFile(target); } catch { fail(404, '파일을 찾을 수 없습니다.'); }
  const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.otf': 'font/otf', '.woff2': 'font/woff2', '.woff': 'font/woff', '.ttf': 'font/ttf' };
  res.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'");
  res.writeHead(200, { 'Content-Type': types[extname(target)] || 'text/plain; charset=utf-8' }); res.end(file);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT || 3100);
  createApp().listen(port, process.env.HOST || '0.0.0.0', () => console.log(`Tutoring app: http://localhost:${port} (LAN enabled)`));
}
