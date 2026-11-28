import { QueueClient } from '@vercel/queue';
import { z } from 'zod';
import { hostedSupabase } from '../lib/supabase.js';
import { reelTopic, runNextStage } from '../lib/cloud-jobs.js';

const queue = new QueueClient();
const message = z.object({ sessionId: z.uuid(), workspaceId: z.string().regex(/^(operator|test|[0-9a-f]{32})$/), demo: z.boolean() });
export default queue.handleNodeCallback(async input => {
  const parsed = message.safeParse(input);
  if (!parsed.success) return;
  await runNextStage({ ...parsed.data, supabase: hostedSupabase(), dispatch: job => queue.send(reelTopic, job) });
}, {
  retry: error => ({ afterSeconds: error?.status === 409 ? 10 : 60 }),
});
