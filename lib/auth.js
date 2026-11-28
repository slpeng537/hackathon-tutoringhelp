import { randomBytes, createHash, timingSafeEqual } from 'node:crypto';

export function createAuth(password = process.env.APP_PASSWORD || '') {
  const tokens = new Map(), attempts = new Map();
  const hash = value => createHash('sha256').update(value).digest();
  return {
    configured: !!password,
    identify(req) {
      const token = (req.headers.cookie || '').split(';').map(s => s.trim()).find(s => s.startsWith('tutor_auth='))?.slice(11);
      const auth = tokens.get(token);
      if (!auth || auth.expires < Date.now()) { if (token) tokens.delete(token); return null; }
      return { ...auth, token };
    },
    login(req, res, value, demo = false) {
      const key = req.socket.remoteAddress;
      const tries = attempts.get(key) || [];
      const recent = tries.filter(time => Date.now() - time < 60000);
      if (!demo && (recent.length >= 5 || !password || typeof value !== 'string' || !timingSafeEqual(hash(value), hash(password)))) {
        recent.push(Date.now()); attempts.set(key, recent);
        throw Object.assign(new Error(recent.length >= 5 ? '잠시 후 다시 로그인해 주세요.' : '작업실 비밀번호를 확인해 주세요.'), { status: recent.length >= 5 ? 429 : 401 });
      }
      const token = randomBytes(32).toString('hex');
      const identity = { id: demo ? randomBytes(16).toString('hex') : 'operator', demo, expires: Date.now() + 12 * 3600_000 };
      tokens.set(token, identity);
      res.setHeader('Set-Cookie', `tutor_auth=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=43200${process.env.COOKIE_SECURE === 'true' ? '; Secure' : ''}`);
      return identity;
    },
    logout(req, res) {
      const identity = this.identify(req); if (identity) tokens.delete(identity.token);
      res.setHeader('Set-Cookie', 'tutor_auth=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0');
    },
  };
}
