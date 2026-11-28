import { isIP } from 'node:net';
import { randomBytes, createHash, timingSafeEqual } from 'node:crypto';

export function createAuth(password = process.env.APP_PASSWORD || '', backend) {
  const tokens = new Map(), attempts = new Map();
  const hash = value => createHash('sha256').update(value).digest();
  return {
    configured: !!password,
    async identify(req) {
      const token = (req.headers.cookie || '').split(';').map(s => s.trim()).find(s => s.startsWith('tutor_auth='))?.slice(11);
      if (!token || !/^[a-f0-9]{64}$/.test(token)) return null;
      const auth = backend ? await backend.find(hash(token).toString('hex')) : tokens.get(token);
      if (!auth || auth.expires < Date.now()) { if (token) tokens.delete(token); return null; }
      return { ...auth, token };
    },
    async login(req, res, value, demo = false) {
      const forwarded = req.headers['x-vercel-forwarded-for']?.split(',')[0].trim();
      const ip = backend && forwarded && isIP(forwarded) ? forwarded : req.socket.remoteAddress || 'unknown';
      const key = hash((demo ? 'demo:' : 'login:') + ip).toString('hex');
      if (backend && !await backend.rate(key, demo ? 12 : 5)) {
        throw Object.assign(new Error('잠시 후 다시 로그인해 주세요.'), { status: 429 });
      }
      if (backend && demo) await backend.cleanup();
      const tries = attempts.get(key) || [];
      const recent = tries.filter(time => Date.now() - time < 60000);
      if (!demo && (recent.length >= 5 || !password || typeof value !== 'string' || !timingSafeEqual(hash(value), hash(password)))) {
        recent.push(Date.now()); attempts.set(key, recent);
        throw Object.assign(new Error(recent.length >= 5 ? '잠시 후 다시 로그인해 주세요.' : '작업실 비밀번호를 확인해 주세요.'), { status: recent.length >= 5 ? 429 : 401 });
      }
      const token = randomBytes(32).toString('hex');
      const identity = { id: demo ? randomBytes(16).toString('hex') : 'operator', demo, expires: Date.now() + 12 * 3600_000 };
      if (backend) await backend.add(hash(token).toString('hex'), identity);
      else tokens.set(token, identity);
      res.setHeader('Set-Cookie', `tutor_auth=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=43200${(backend || process.env.COOKIE_SECURE === 'true') ? '; Secure' : ''}`);
      return identity;
    },
    async logout(req, res) {
      const identity = await this.identify(req);
      if (identity) {
        if (backend) await backend.remove(hash(identity.token).toString('hex'));
        else tokens.delete(identity.token);
      }
      const secure = backend || process.env.COOKIE_SECURE === 'true' ? '; Secure' : '';
      res.setHeader('Set-Cookie', 'tutor_auth=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0' + secure);
    },
  };
}
