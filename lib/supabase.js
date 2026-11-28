import { randomUUID } from 'node:crypto';

const identifier = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const unavailable = () => Object.assign(new Error('저장소에 연결하지 못했습니다. 잠시 후 다시 시도해 주세요.'), { status: 503, storage: true });
const conflict = () => Object.assign(new Error('이 숙제의 작업이 진행 중입니다. 잠시 후 다시 시도해 주세요.'), { status: 409, storage: true });
const bucket = 'tutor-private';

export function summarize(s) {
  return {
    id: s.id, studentId: s.studentId, lesson: s.lesson, updatedAt: s.touched,
    questionCount: s.records.length, generatedCount: s.records.filter(r => r.candidate).length,
    approvedCount: s.records.filter(r => r.approved && !r.excluded && !r.dirty).length,
    reelCount: s.records.filter(r => r.reel).length,
    processing: s.records.some(r => r.queued || (r.busy && (!r.processingUntil || r.processingUntil > Date.now()))),
  };
}

export function createSupabase({ url, key, namespace, fetcher = fetch }) {
  if (!url || !key || !namespace) throw unavailable();
  const endpoint = new URL(url);
  if (endpoint.protocol !== 'https:' || endpoint.username || endpoint.password || endpoint.pathname !== '/' || endpoint.search || endpoint.hash) throw unavailable();
  const credentials = { apikey: key };
  if (/^[\w-]+\.[\w-]+\.[\w-]+$/.test(key)) credentials.Authorization = `Bearer ${key}`;

  async function request(path, { method = 'GET', json, bytes, headers, missing = false } = {}) {
    try {
      const response = await fetcher(endpoint.origin + path, {
        method,
        headers: { ...credentials, ...(json === undefined ? {} : { 'Content-Type': 'application/json' }), ...headers },
        body: bytes ?? (json === undefined ? undefined : JSON.stringify(json)),
        redirect: 'error',
        signal: AbortSignal.timeout(15000),
      });
      if (missing && response.status === 404) return null;
      if (missing && response.status === 400) {
        const problem = await response.json();
        if (String(problem.statusCode) === '404' && /object not found|nosuchkey/i.test(problem.error + ' ' + problem.message)) return null;
      }
      if (!response.ok) throw unavailable();
      if (response.status === 204 || response.headers.get('content-length') === '0') return null;
      const type = response.headers.get('content-type') || '';
      if (type.includes('json')) return response.json();
      return Buffer.from(await response.arrayBuffer());
    } catch { throw unavailable(); }
  }

  const rest = (table, query, options) => request('/rest/v1/' + table + '?' + new URLSearchParams(query), options);
  const rpc = (name, json) => request('/rest/v1/rpc/tutor_' + name, { method: 'POST', json });
  async function list(table, query, select) {
    const rows = [];
    for (let offset = 0; ; offset += 250) {
      const page = await rest(table, { ...query, select, order: 'id.asc', limit: '250', offset: String(offset) });
      rows.push(...page);
      if (page.length < 250) return rows;
    }
  }
  const objectPath = path => '/storage/v1/object/' + bucket + '/' + path.split('/').map(encodeURIComponent).join('/');
  const getObject = (path, missing = false) => request(objectPath(path).replace('/object/', '/object/authenticated/'), { missing });

  function workspace(identity, samplePhoto) {
    const workspace = namespace + (identity.demo ? ':demo:' + identity.id : ':operator');
    const photoFolder = (s, r) => `${workspace.replaceAll(':', '/')}/${s.id}/${r.id}/`;
    const scope = { workspace: 'eq.' + workspace };
    const byId = id => ({ ...scope, id: 'eq.' + id });
    return {
      cloud: true,
      async listStudents() { return (await list('tutor_students', scope, 'data')).map(r => r.data); },
      async getStudent(id) {
        if (!identifier.test(id)) return null;
        return (await rest('tutor_students', { ...byId(id), select: 'data' }))[0]?.data ?? null;
      },
      async saveStudent(student) {
        await rest('tutor_students', { on_conflict: 'workspace,id' }, {
          method: 'POST', json: { workspace, id: student.id, data: student },
          headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
        });
      },
      async listSessions(studentId) {
        const query = studentId ? { ...scope, student_id: 'eq.' + studentId } : scope;
        return (await list('tutor_sessions', query, 'summary')).map(r => r.summary);
      },
      async getSession(id) {
        if (!identifier.test(id)) return null;
        return (await rest('tutor_sessions', { ...byId(id), select: 'data' }))[0]?.data ?? null;
      },
      async acquire(resource, seconds = 290) {
        const token = randomUUID();
        const got = await rpc('acquire', { p_workspace: workspace, p_resource: resource, p_token: token, p_seconds: seconds });
        if (!got) throw conflict();
        return {
          token,
          release: () => rest('tutor_leases', { ...scope, resource: 'eq.' + resource, token: 'eq.' + token }, { method: 'DELETE' }),
        };
      },
      async saveSession(s, lease) {
        const replacedPhotos = [];
        for (const r of s.records) if (r.image) {
          if (!identity.demo) {
            // An immutable object name keeps a timed-out writer from replacing a newer photo.
            const folder = photoFolder(s, r);
            const path = folder + randomUUID() + '.jpg';
            await request(objectPath(path), { method: 'POST', bytes: r.image, headers: { 'Content-Type': 'image/jpeg' } });
            if (r.imagePath?.startsWith(folder)) replacedPhotos.push(r.imagePath);
            r.imagePath = path;
          }
          delete r.image;
        }
        if (!await rpc('save_session', {
          p_workspace: workspace, p_id: s.id, p_student: s.studentId, p_token: lease?.token ?? null,
          p_data: s, p_summary: summarize(s),
        })) throw conflict();
        if (replacedPhotos.length) {
          await request('/storage/v1/object/' + bucket, { method: 'DELETE', json: { prefixes: replacedPhotos } })
            .catch(() => console.error('Could not remove replaced photo from private storage'));
        }
      },
      async image(s, r) {
        if (identity.demo) return samplePhoto;
        if (!r.imagePath?.startsWith(photoFolder(s, r))) throw unavailable();
        return getObject(r.imagePath);
      },
    };
  }

  return {
    workspace,
    auth: {
      async find(tokenHash) {
        return (await rest('tutor_login_sessions', { namespace: 'eq.' + namespace, token_hash: 'eq.' + tokenHash, expires_at: 'gt.' + new Date().toISOString(), select: 'identity' }))[0]?.identity ?? null;
      },
      async add(tokenHash, identity) {
        await rest('tutor_login_sessions', {}, { method: 'POST', json: { namespace, token_hash: tokenHash, identity, expires_at: new Date(identity.expires).toISOString() } });
      },
      async remove(tokenHash) {
        await rest('tutor_login_sessions', { namespace: 'eq.' + namespace, token_hash: 'eq.' + tokenHash }, {
          method: 'PATCH', json: { expires_at: new Date().toISOString() },
        });
      },
      rate: (key, limit) => rpc('rate', { p_namespace: namespace, p_key: key, p_limit: limit }),
      cleanup: () => rpc('cleanup', { p_namespace: namespace }),
    },
    usage: {
      reserve: (id, cost, limit) => rpc('reserve', { p_namespace: namespace, p_id: id, p_cost: cost, p_limit: limit }),
      record: (id, event) => rest('tutor_usage', { namespace: 'eq.' + namespace, id: 'eq.' + id }, {
        method: 'PATCH', json: { cost: event.costKrw, event },
      }),
    },
    levelTest: () => getObject('level-test.pdf', true),
    async ready() {
      const [, storage] = await Promise.all([
        rest('tutor_students', { workspace: 'eq.' + namespace + ':operator', select: 'id', limit: '1' }),
        request('/storage/v1/bucket/' + bucket),
      ]);
      if (storage?.public !== false) throw unavailable();
    },
  };
}

export function hostedSupabase(env = process.env) {
  const namespace = ['tutor', env.VERCEL_PROJECT_ID || 'default', env.VERCEL_ENV || 'development'].join(':');
  const url = env.SUPABASE_URL?.trim() || env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const key = env.SUPABASE_SECRET_KEY?.trim() || env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  return createSupabase({ url, key, namespace });
}
