import { send } from '@vercel/queue';
import { createApp } from '../server.js';
import { hostedSupabase } from '../lib/supabase.js';
import { reelTopic } from '../lib/cloud-jobs.js';

let listener;
export default async function handler(req, res) {
  const url = new URL(req.url, 'https://app.invalid');
  if (url.pathname === '/api/app' && url.searchParams.has('__tutor_path')) {
    req.url = '/api/' + url.searchParams.get('__tutor_path');
  }
  try {
    listener ??= createApp({
      supabase: hostedSupabase(),
      dispatch: job => send(reelTopic, job),
    }).listeners('request')[0];
  } catch (error) {
    if (error.reason !== 'configuration') console.error('{"component":"tutor.supabase","event":"initialization.failed"}');
    res.writeHead(503, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
    const failure = req.url === '/api/health' ? { ok: false, reason: 'configuration' } : {};
    res.end(JSON.stringify({ ...failure, error: '작업실의 저장소 설정을 확인해 주세요.' }));
    return;
  }
  return listener(req, res);
}
