import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { loadEnvFile } from 'node:process';

// Server entry point only. Existing process/deployment environment wins.
// Read local overrides first because loadEnvFile preserves existing variables.
export function loadServerEnv(directory = process.cwd()) {
  for (const name of ['.env.local', '.env']) {
    const path = resolve(directory, name);
    if (existsSync(path)) loadEnvFile(path);
  }
}
