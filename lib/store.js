import { mkdirSync, readFileSync, writeFileSync, renameSync, existsSync } from 'node:fs';
import { join } from 'node:path';

// Local, single-server persistence. Atomic metadata replacement prevents partial
// JSON files; photos live separately so approval changes don't rewrite images.
export function openStore(directory) {
  const sessions = new Map(), students = new Map();
  const read = (file, fallback) => existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : fallback;
  const atomic = (file, data) => { writeFileSync(`${file}.tmp`, JSON.stringify(data), { mode: 0o600 }); renameSync(`${file}.tmp`, file); };
  if (directory) {
    mkdirSync(directory, { recursive: true, mode: 0o700 });
    const index = read(join(directory, 'index.json'), { students: [], sessions: [] });
    for (const student of index.students) students.set(student.id, student);
    for (const id of index.sessions) {
      const s = read(join(directory, `${id}.json`), null);
      if (s) { s.exporting = false; for (const r of s.records) {
        r.busy = false; r.queued = false; r.sourceRevision ||= 1;
        for (const stage of Object.values(r.stages || {})) if (stage.status === 'running') { stage.status = 'failed'; stage.error = '서버가 다시 시작되었습니다. 이어서 준비해 주세요.'; }
      } sessions.set(id, s); }
    }
  }
  function saveIndex() {
    if (directory) atomic(join(directory, 'index.json'), { students: [...students.values()], sessions: [...sessions.keys()] });
  }
  function saveSession(s) {
    if (!directory) return;
    for (const r of s.records) if (r.image) {
      writeFileSync(join(directory, `${r.id}.jpg`), r.image, { mode: 0o600 });
      delete r.image;
    }
    atomic(join(directory, `${s.id}.json`), { ...s, exporting: false, records: s.records.map(({ image, busy, ...r }) => ({ ...r, busy: false })) });
    saveIndex();
  }
  function image(s, r) { return r.image || readFileSync(join(directory, `${r.id}.jpg`)); }
  return { sessions, students, saveIndex, saveSession, image };
}
