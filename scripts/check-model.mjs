import OpenAI from 'openai';
import { loadServerEnv } from '../lib/env.js';
loadServerEnv();
if (!process.env.OPENAI_API_KEY) {
  console.log('OPENAI_API_KEY is not configured. Paste it into the ignored .env.local file.');
  process.exitCode = 2;
} else {
  const model = process.env.OPENAI_MODEL || 'gpt-6-luna';
  try {
    const result = await new OpenAI({ apiKey: process.env.OPENAI_API_KEY, maxRetries: 0, timeout: 15000 }).models.retrieve(model);
    console.log(JSON.stringify({ model: result.id, accessible: true }));
  } catch (error) {
    console.log(JSON.stringify({ model, accessible: false, httpStatus: error.status || null }));
    process.exitCode = 1;
  }
}
