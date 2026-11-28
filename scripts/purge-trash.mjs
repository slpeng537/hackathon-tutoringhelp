import { loadServerEnv } from '../lib/env.js';
import { openStore } from '../lib/store.js';
import { existsSync, unlinkSync } from 'node:fs';
import { resolve, join } from 'node:path';
loadServerEnv();
if (!process.argv.includes('--confirm')) {
  console.log('Stop the server, then use: npm run purge-trash -- --confirm. This permanently removes folders trashed at least 30 days ago.');
  process.exitCode = 2;
} else {
  const directory = process.env.DATA_DIR || resolve('data');
  const store = openStore(directory);
  const cutoff = Date.now() - 30 * 86400_000;
  let count = 0;
  const remove = name => { if (!/^[a-f0-9-]+\.(json|jpg)$/.test(name)) throw new Error('Invalid storage identifier'); const path = join(directory, name); if (existsSync(path)) unlinkSync(path); };
  for (const student of store.students.values()) if (student.deletedAt && student.deletedAt < cutoff) {
    for (const s of store.sessions.values()) if (s.studentId === student.id) {
      for (const r of s.records) remove(`${r.id}.jpg`);
      remove(`${s.id}.json`); store.sessions.delete(s.id);
    }
    store.students.delete(student.id); count++;
  }
  store.saveIndex(); console.log(`Permanently removed ${count} expired trash folders.`);
}
