import { createAIRuntime } from './ai-runtime.js';
import { createPipeline } from './pipeline.js';

export const reelTopic = 'tutor-reel-jobs';

export async function queueSession({ s, ids, store, identity, dispatch }) {
  for (const record of s.records) {
    if (!record.confirmed || (ids && !ids.includes(record.id))) continue;
    if (record.analysis && record.reel && record.candidate && record.verification) continue;
    record.queued = true;
    record.busy = true;
    delete record.processingUntil;
  }
  if (!s.records.some(record => record.queued)) return;
  await store.saveSession(s);
  try {
    await dispatch({ sessionId: s.id, workspaceId: identity.id, demo: identity.demo });
  } catch {
    // The saved jobs remain visible and can be dispatched again from the UI.
    throw Object.assign(new Error('대기열에 연결하지 못했습니다. 이어서 준비를 눌러 주세요.'), { status: 503 });
  }
}

const stages = ['analysis', 'reel', 'candidate', 'verification'];
const actions = ['analyze', 'reel', 'variant', 'verify'];

// One provider stage per delivery keeps requests under the function duration.
// The database lease fences duplicate deliveries and concurrent editor requests.
export async function runNextStage({ supabase, sessionId, workspaceId, demo, dispatch, aiTransport }) {
  const store = supabase.workspace({ id: workspaceId, demo });
  const lease = await store.acquire('session:' + sessionId);
  let hasMore = false;
  try {
    const session = await store.getSession(sessionId);
    const student = session && await store.getStudent(session.studentId);
    if (!student || student.deletedAt) return;
    const record = session.records.find(item => item.queued);
    if (!record) return;
    const next = stages.findIndex(name => !record[name]);
    const save = s => store.saveSession(s, lease);
    const runtime = createAIRuntime({ usage: supabase.usage, transport: aiTransport, save });
    const pipeline = createPipeline({ runtime, save });
    let failed = false;
    try {
      if (next >= 0) await pipeline[actions[next]](session, record);
    } catch (error) {
      if (error.storage) throw error;
      failed = true;
    }
    record.queued = !failed && stages.some(name => !record[name]);
    record.busy = record.queued;
    session.touched = Date.now();
    await save(session);
    hasMore = session.records.some(item => item.queued);
  } finally {
    await lease.release();
  }
  if (hasMore) await dispatch({ sessionId, workspaceId, demo });
}
