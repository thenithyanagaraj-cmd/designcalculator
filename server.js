/**
 * server.js - Hardened Self-Hosted Office Server for Power Electronics Design Suite
 * Features:
 * - Salted scrypt passwords with complexity enforcement & timing-equalized checks
 * - Per-IP + per-account login/invite rate limiting (brute-force protection)
 * - HttpOnly + SameSite=Strict session cookies + Same-Origin CSRF checks
 * - Security headers (nosniff, X-Frame-Options, Referrer-Policy)
 */
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');

const { createStore, SESSION_TTL_MS } = require('./db/store.js');

const ROOT_DIR = path.resolve(__dirname);
const DEFAULT_DB_PATH = path.join(ROOT_DIR, 'data', 'power_suite.db');
const COOKIE_NAME = 'pe_suite_session';
const MAX_BODY_BYTES = 1024 * 1024;
const RATE_WINDOW_MS = 15 * 60 * 1000;
const RATE_MAX_FAILURES = 5;

const ALLOWED_STATIC_FILES = new Set(['/index.html', '/styles.css']);
const ALLOWED_STATIC_DIRS = ['/js/', '/calculators/'];

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png'
};

const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'same-origin'
};

function parseCookies(cookieHeader) {
  const out = {};
  if (!cookieHeader) return out;
  String(cookieHeader).split(';').forEach(part => {
    const idx = part.indexOf('=');
    if (idx === -1) return;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    if (k) {
      try {
        out[k] = decodeURIComponent(v);
      } catch (e) {
        out[k] = v;
      }
    }
  });
  return out;
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', chunk => {
      total += chunk.length;
      if (total > MAX_BODY_BYTES) {
        const err = new Error('Request payload too large.');
        err.statusCode = 413;
        reject(err);
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf-8').trim();
      if (!raw) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch (e) {
        const err = new Error('Invalid JSON request body.');
        err.statusCode = 400;
        reject(err);
      }
    });
    req.on('error', reject);
  });
}

function sendJson(res, statusCode, data, extraHeaders = {}) {
  const body = JSON.stringify(data);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
    ...SECURITY_HEADERS,
    ...extraHeaders
  });
  res.end(body);
}

function sessionCookieHeader(token, maxAgeSec) {
  return `${COOKIE_NAME}=${encodeURIComponent(token)}; HttpOnly; Path=/; SameSite=Strict; Max-Age=${maxAgeSec}`;
}

function isAllowedStaticPath(cleanPath) {
  if (ALLOWED_STATIC_FILES.has(cleanPath)) return true;
  return ALLOWED_STATIC_DIRS.some(prefix => cleanPath.startsWith(prefix));
}

function createRateLimiter() {
  const buckets = new Map();

  function prune(entry, now) {
    while (entry.length > 0 && now - entry[0] > RATE_WINDOW_MS) {
      entry.shift();
    }
  }

  return {
    check(key) {
      const now = Date.now();
      const entry = buckets.get(key);
      if (!entry) return { blocked: false, retryAfterSec: 0 };
      prune(entry, now);
      if (entry.length >= RATE_MAX_FAILURES) {
        const retryAfterSec = Math.max(1, Math.ceil((RATE_WINDOW_MS - (now - entry[0])) / 1000));
        return { blocked: true, retryAfterSec };
      }
      return { blocked: false, retryAfterSec: 0 };
    },
    recordFailure(key) {
      const now = Date.now();
      if (buckets.size > 5000) {
        for (const [k, list] of buckets.entries()) {
          prune(list, now);
          if (list.length === 0) buckets.delete(k);
        }
      }
      const entry = buckets.get(key) || [];
      prune(entry, now);
      entry.push(now);
      buckets.set(key, entry);
    },
    clear(key) {
      buckets.delete(key);
    }
  };
}

function isSameOriginRequest(req) {
  const origin = req.headers.origin;
  if (!origin) return true;
  const host = req.headers.host;
  if (!host) return false;
  try {
    const parsed = new URL(origin);
    return parsed.host === host;
  } catch (e) {
    return false;
  }
}

function getClientIp(req) {
  return req.socket?.remoteAddress || '127.0.0.1';
}

function createAppServer({ dbPath = DEFAULT_DB_PATH } = {}) {
  const store = createStore(dbPath);
  const limiter = createRateLimiter();

  const server = http.createServer(async (req, res) => {
    try {
      const urlObj = new URL(req.url, 'http://localhost');
      const pathname = urlObj.pathname;
      const method = req.method.toUpperCase();

      if (pathname.startsWith('/api/') && (method === 'POST' || method === 'PUT' || method === 'DELETE')) {
        if (!isSameOriginRequest(req)) {
          return sendJson(res, 403, { error: 'Cross-origin state-changing request rejected.' });
        }
      }

      const cookies = parseCookies(req.headers.cookie);
      const rawToken = cookies[COOKIE_NAME];
      const currentUser = rawToken ? store.getUserByToken(rawToken) : null;
      const clientIp = getClientIp(req);
      const userAgent = req.headers['user-agent'] || '';
      // -----------------------------------------------------------------------
      // AUTHENTICATION & INVITE ACTIVATION ROUTES
      // -----------------------------------------------------------------------
      if (method === 'GET' && pathname === '/api/auth/me') {
        return sendJson(res, 200, {
          serverMode: true,
          needsSetup: store.countUsers() === 0,
          user: currentUser
        });
      }

      if (method === 'POST' && pathname === '/api/auth/setup') {
        if (store.countUsers() > 0) {
          return sendJson(res, 403, { error: 'Initial admin account already exists. Please sign in.' });
        }
        const body = await readJsonBody(req);
        const user = store.createUser({
          name: body.name,
          email: body.email,
          password: body.password,
          role: 'admin'
        });
        const session = store.createSession(user.id, { userAgent, ipAddr: clientIp });
        return sendJson(
          res,
          201,
          { user },
          { 'Set-Cookie': sessionCookieHeader(session.token, Math.floor(SESSION_TTL_MS / 1000)) }
        );
      }

      if (method === 'POST' && pathname === '/api/auth/login') {
        const body = await readJsonBody(req);
        const emailKey = `login:email:${String(body.email || '').trim().toLowerCase()}`;
        const ipKey = `login:ip:${clientIp}`;
        const emailCheck = limiter.check(emailKey);
        const ipCheck = limiter.check(ipKey);
        if (emailCheck.blocked || ipCheck.blocked) {
          const retry = Math.max(emailCheck.retryAfterSec, ipCheck.retryAfterSec);
          return sendJson(
            res,
            429,
            { error: `Too many failed sign-in attempts. Try again in ${retry}s.` },
            { 'Retry-After': String(retry) }
          );
        }

        const user = store.authenticate(body.email, body.password);
        if (!user) {
          limiter.recordFailure(emailKey);
          limiter.recordFailure(ipKey);
          return sendJson(res, 401, { error: 'Invalid email or password.' });
        }
        limiter.clear(emailKey);
        limiter.clear(ipKey);
        const session = store.createSession(user.id, { userAgent, ipAddr: clientIp });
        return sendJson(
          res,
          200,
          { user },
          { 'Set-Cookie': sessionCookieHeader(session.token, Math.floor(SESSION_TTL_MS / 1000)) }
        );
      }

      if (method === 'POST' && pathname === '/api/auth/logout') {
        if (rawToken) store.deleteSession(rawToken);
        return sendJson(res, 200, { ok: true }, { 'Set-Cookie': sessionCookieHeader('', 0) });
      }

      if (method === 'GET' && pathname === '/api/auth/invite') {
        const token = urlObj.searchParams.get('token') || '';
        const info = store.inspectInvite(token);
        if (!info) {
          return sendJson(res, 404, { error: 'Invite or reset link is invalid or expired.' });
        }
        return sendJson(res, 200, { invite: info });
      }

      if (method === 'POST' && pathname === '/api/auth/accept-invite') {
        const ipKey = `invite:ip:${clientIp}`;
        const ipCheck = limiter.check(ipKey);
        if (ipCheck.blocked) {
          return sendJson(
            res,
            429,
            { error: `Too many invalid invite attempts. Try again in ${ipCheck.retryAfterSec}s.` },
            { 'Retry-After': String(ipCheck.retryAfterSec) }
          );
        }

        const body = await readJsonBody(req);
        let user;
        try {
          user = store.acceptInvite(body.token, body.password);
        } catch (err) {
          if (/invalid or expired/i.test(err.message)) {
            limiter.recordFailure(ipKey);
          }
          throw err;
        }
        limiter.clear(ipKey);
        const session = store.createSession(user.id, { userAgent, ipAddr: clientIp });
        return sendJson(
          res,
          200,
          { user },
          { 'Set-Cookie': sessionCookieHeader(session.token, Math.floor(SESSION_TTL_MS / 1000)) }
        );
      }

      if (method === 'POST' && pathname === '/api/auth/change-password') {
        if (!currentUser) return sendJson(res, 401, { error: 'Sign in required.' });
        const body = await readJsonBody(req);
        store.changeOwnPassword(currentUser.id, body.currentPassword, body.newPassword, rawToken);
        return sendJson(res, 200, { ok: true });
      }

      if (pathname === '/api/auth/sessions') {
        if (!currentUser) return sendJson(res, 401, { error: 'Sign in required.' });
        if (method === 'GET') {
          return sendJson(res, 200, { sessions: store.listUserSessions(currentUser.id, rawToken) });
        }
        if (method === 'DELETE') {
          const revoked = store.revokeOtherSessions(currentUser.id, rawToken);
          return sendJson(res, 200, { revoked });
        }
      }

      // -----------------------------------------------------------------------
      // TEAM INVITES & USER MANAGEMENT (ADMIN ONLY — NO ADMIN-SET PASSWORDS)
      // -----------------------------------------------------------------------
      if (method === 'GET' && pathname === '/api/users') {
        if (!currentUser) return sendJson(res, 401, { error: 'Authentication required.' });
        if (currentUser.role !== 'admin') return sendJson(res, 403, { error: 'Admin access required.' });
        return sendJson(res, 200, {
          users: store.listUsers(),
          invites: store.listPendingInvites()
        });
      }

      if (method === 'POST' && pathname === '/api/invites') {
        if (!currentUser) return sendJson(res, 401, { error: 'Authentication required.' });
        if (currentUser.role !== 'admin') return sendJson(res, 403, { error: 'Admin access required.' });
        const body = await readJsonBody(req);
        const invite = store.createInvite({
          name: body.name,
          email: body.email,
          role: body.role === 'admin' ? 'admin' : 'engineer',
          createdBy: currentUser.id
        });
        return sendJson(res, 201, { invite });
      }

      if (method === 'DELETE' && pathname.startsWith('/api/invites/')) {
        if (!currentUser) return sendJson(res, 401, { error: 'Authentication required.' });
        if (currentUser.role !== 'admin') return sendJson(res, 403, { error: 'Admin access required.' });
        const tokenHash = decodeURIComponent(pathname.slice('/api/invites/'.length));
        store.revokeInvite(tokenHash);
        return sendJson(res, 200, { ok: true });
      }

      if (method === 'POST' && pathname.startsWith('/api/users/') && pathname.endsWith('/reset-invite')) {
        if (!currentUser) return sendJson(res, 401, { error: 'Authentication required.' });
        if (currentUser.role !== 'admin') return sendJson(res, 403, { error: 'Admin access required.' });
        const targetId = decodeURIComponent(
          pathname.slice('/api/users/'.length, -'/reset-invite'.length)
        );
        const invite = store.createPasswordResetInvite(targetId, currentUser.id);
        return sendJson(res, 201, { invite });
      }

      if (method === 'DELETE' && pathname.startsWith('/api/users/')) {
        if (!currentUser) return sendJson(res, 401, { error: 'Authentication required.' });
        if (currentUser.role !== 'admin') return sendJson(res, 403, { error: 'Admin access required.' });
        const targetId = decodeURIComponent(pathname.slice('/api/users/'.length));
        if (targetId === currentUser.id) return sendJson(res, 400, { error: 'Cannot delete your own active account.' });
        store.deleteUser(targetId);
        return sendJson(res, 200, { ok: true });
      }

      // -----------------------------------------------------------------------
      // SHARED DESIGN REPOSITORY ROUTES
      // -----------------------------------------------------------------------
      if (pathname === '/api/designs') {
        if (!currentUser) return sendJson(res, 401, { error: 'Sign in required to access shared team designs.' });
        if (method === 'GET') {
          return sendJson(res, 200, { designs: store.listDesigns() });
        }
        if (method === 'POST') {
          const body = await readJsonBody(req);
          const design = store.saveDesign(body, currentUser);
          return sendJson(res, 201, { design });
        }
      }

      if (pathname.startsWith('/api/designs/')) {
        if (!currentUser) return sendJson(res, 401, { error: 'Sign in required to access shared team designs.' });
        const designId = decodeURIComponent(pathname.slice('/api/designs/'.length));
        if (!designId) return sendJson(res, 400, { error: 'Design ID is required.' });
        if (method === 'GET') {
          const design = store.getDesign(designId);
          if (!design) return sendJson(res, 404, { error: 'Design not found.' });
          return sendJson(res, 200, { design });
        }
        if (method === 'PUT') {
          const body = await readJsonBody(req);
          const design = store.saveDesign({ ...body, id: designId }, currentUser);
          return sendJson(res, 200, { design });
        }
        if (method === 'DELETE') {
          store.deleteDesign(designId, currentUser);
          return sendJson(res, 200, { ok: true });
        }
      }

      if (pathname.startsWith('/api/')) {
        return sendJson(res, 404, { error: 'API endpoint not found.' });
      }

      // -----------------------------------------------------------------------
      // STATIC ASSET SERVING (ALLOWLISTED FRONTEND FILES ONLY)
      // -----------------------------------------------------------------------
      if (method !== 'GET' && method !== 'HEAD') {
        res.writeHead(405, SECURITY_HEADERS);
        return res.end();
      }

      let cleanPath = pathname === '/' ? '/index.html' : pathname;
      try {
        cleanPath = decodeURIComponent(cleanPath);
      } catch (e) {
        res.writeHead(400, SECURITY_HEADERS);
        return res.end('Bad path');
      }

      const resolved = path.resolve(ROOT_DIR, '.' + cleanPath);
      const normalizedRel = '/' + path.relative(ROOT_DIR, resolved).split(path.sep).join('/');
      if (!resolved.startsWith(ROOT_DIR + path.sep) || !isAllowedStaticPath(normalizedRel)) {
        res.writeHead(403, SECURITY_HEADERS);
        return res.end('Forbidden');
      }

      if (!fs.existsSync(resolved) || !fs.statSync(resolved).isFile()) {
        res.writeHead(404, SECURITY_HEADERS);
        return res.end('Not found');
      }

      const ext = path.extname(resolved).toLowerCase();
      const content = fs.readFileSync(resolved);
      res.writeHead(200, {
        'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
        'Content-Length': content.length,
        'Cache-Control': 'no-cache',
        ...SECURITY_HEADERS
      });
      res.end(method === 'HEAD' ? undefined : content);
    } catch (err) {
      const code = err.statusCode || 400;
      sendJson(res, code, { error: err.message || 'Server error' });
    }
  });

  server.on('close', () => store.close());
  server.store = store;
  return server;
}

if (require.main === module) {
  const port = Number(process.env.PORT || 8080);
  const host = process.env.HOST || '0.0.0.0';
  const dbPath = process.env.DB_PATH || DEFAULT_DB_PATH;
  const server = createAppServer({ dbPath });
  server.listen(port, host, () => {
    console.log(`Power Electronics Design Suite server listening on http://${host === '0.0.0.0' ? 'localhost' : host}:${port}`);
    console.log(`SQLite database: ${dbPath}`);
  });
}

module.exports = { createAppServer };
