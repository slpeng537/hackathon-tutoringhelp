import { send } from '@vercel/queue';
import { createApp } from '../server.js';
import { hostedSupabase } from '../lib/supabase.js';
import { reelTopic } from '../lib/cloud-jobs.js';

let listener;
export default async function handler(req, res) {
  try {
    listener ??= createApp({
      supabase: hostedSupabase(),
      dispatch: job => send(reelTopic, job),
    }).listeners('request')[0];
  } catch {
    res.writeHead(503, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify({ error: '작업실의 저장소 설정을 확인해 주세요.' }));
    return;
  }
  const url = new URL(req.url, 'https://app.invalid');
  if (url.pathname === '/api/app' && url.searchParams.has('__tutor_path')) {
    req.url = '/api/' + url.searchParams.get('__tutor_path');
  }
  return listener(req, res);
}
