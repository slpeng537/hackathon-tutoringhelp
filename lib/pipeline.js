import { sameSample, sampleAnalysis, demoCandidate } from './demo.js';
import { exactVerification } from './verify.js';
import { sampleReel, validateReel } from './scenes.js';
import { solveOriginal, generateReel, generateCandidate, verifyLive } from './ai.js';

export function resetSource(r) {
  r.analysis = null; r.reel = null; r.candidate = null; r.verification = null;
  r.approved = false; r.reviewAcknowledged = false; r.stages = {}; r.artifactMeta = {};
  r.reelApproved = false; r.lastGenerateRequest = null; r.pendingGenerateRequest = null; r.attempt = 0;
}
export function createPipeline({ runtime, save }) {
  const queue = []; let running = 0;
  const concurrency = Math.min(4, Math.max(1, Math.floor(Number(process.env.BATCH_CONCURRENCY || 2))));
  async function stage(s, r, name, cached, task) {
    if (cached()) return;
    r.stages ||= {}; r.stages[name] = { status: 'running', sourceRevision: r.sourceRevision };
    await save(s);
    try {
      await runtime.run(s, r, task);
      r.stages[name] = { status: 'complete', sourceRevision: r.sourceRevision, completedAt: new Date().toISOString() };
      r.artifactMeta ||= {}; r.artifactMeta[name] = { ...(r.generationMeta || { model: 'bundled-example', promptVersion: 'demo-2' }), sourceRevision: r.sourceRevision, generatedAt: new Date().toISOString(), sceneSchemaVersion: 1 };
      await save(s);
    } catch (error) {
      r.stages[name] = { status: 'failed', sourceRevision: r.sourceRevision, error: error.status ? error.message : '결과 형식을 검증하지 못했습니다. 다시 만들어 주세요.' };
      await save(s); throw error;
    }
  }
  const demo = r => r.sample && sameSample(r.source);
  const api = {
    analyze(s, r) {
      return stage(s, r, 'analysis', () => !!r.analysis, async () => {
        if (!r.confirmed) throw Object.assign(new Error('먼저 원문을 확인하세요.'), { status: 422 });
        r.analysis = demo(r) ? structuredClone(sampleAnalysis) : await solveOriginal(r.source);
      });
    },
    reel(s, r) {
      return stage(s, r, 'reel', () => !!r.reel, async () => {
        if (!r.analysis) throw Object.assign(new Error('먼저 원문 풀이를 분석하세요.'), { status: 422 });
        r.reel = demo(r) ? validateReel(sampleReel(r.id, r.sourceRevision, r.analysis), r.analysis, r.id, r.sourceRevision, r.source)
          : await generateReel(r.source, r.analysis, r.id, r.sourceRevision);
        r.reelReview = demo(r) ? 'passed' : 'review';
      });
    },
    variant(s, r) {
      return stage(s, r, 'variant', () => !!r.candidate, async () => {
        if (!r.analysis) throw Object.assign(new Error('먼저 원문 풀이를 분석하세요.'), { status: 422 });
        r.attempt ||= 1;
        r.candidate = demo(r) ? demoCandidate(r.mode, Math.max(0, r.attempt - 1)) : await generateCandidate(r.source, r.analysis, r.mode);
      });
    },
    verify(s, r) {
      return stage(s, r, 'verification', () => !!r.verification, async () => {
        if (!r.candidate) throw Object.assign(new Error('먼저 연습 문제를 만드세요.'), { status: 422 });
        r.verification = demo(r) ? exactVerification(r.candidate, r.source) : await verifyLive(r.candidate, r.source, r.analysis);
      });
    },
    async all(s, r) {
      const started = Date.now();
      for (const name of ['analyze', 'reel', 'variant', 'verify']) {
        if (Date.now() - started > Number(process.env.MAX_JOB_MS || 300000)) {
          r.stages ||= {}; r.stages.job = { status: 'failed', error: '한 문항의 처리 시간 한도를 넘었습니다. 완료된 단계부터 이어서 준비하세요.' }; await save(s); return;
        }
        await api[name](s, r);
      }
    },
    async enqueue(s, ids) {
      for (const r of s.records) if (r.confirmed && !r.busy && (!ids || ids.includes(r.id))) {
        r.busy = true; r.queued = true; queue.push({ s, r });
      }
      await save(s); pump();
    },
    get active() { return running; },
  };
  function pump() {
    while (running < concurrency && queue.length) {
      const { s, r } = queue.shift(); running++; r.queued = false;
      api.all(s, r).catch(() => {}).finally(() => { r.busy = false; running--; save(s); pump(); });
    }
  }
  return api;
}
