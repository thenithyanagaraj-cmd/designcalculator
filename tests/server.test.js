const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { createStore } = require('../db/store.js');
const { createAppServer } = require('../server.js');

function makeTempDbPath() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pe-suite-test-'));
  return path.join(dir, 'test.db');
}

function invokeServer(server, { method = 'GET', url = '/', headers = {}, body = null } = {}) {
  return new Promise((resolve, reject) => {
    const req = new EventEmitter();
    req.method = method;
    req.url = url;
    req.headers = { host: 'localhost:8080', ...headers };
    req.socket = { remoteAddress: '127.0.0.1' };
    req.destroy = () => {};

    const resHeaders = {};
    const chunks = [];
    const res = {
      statusCode: 200,
      writeHead(code, hdrs = {}) {
        this.statusCode = code;
        for (const [k, v] of Object.entries(hdrs)) {
          resHeaders[k.toLowerCase()] = v;
        }
      },
      end(chunk) {
        if (chunk !== undefined) {
          chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
        }
        const rawBody = Buffer.concat(chunks).toString('utf-8');
        let json = null;
        if ((resHeaders['content-type'] || '').includes('application/json')) {
          json = JSON.parse(rawBody);
        }
        resolve({ status: this.statusCode, headers: resHeaders, body: rawBody, json });
      }
    };

    server.emit('request', req, res);
    process.nextTick(() => {
      try {
        if (body !== null) {
          const payload = typeof body === 'string' ? body : JSON.stringify(body);
          req.emit('data', Buffer.from(payload));
        }
        req.emit('end');
      } catch (e) {
        reject(e);
      }
    });
  });
}

test('SQLite store: password strength, invite onboarding, and cross-engineer sharing', () => {
  const dbPath = makeTempDbPath();
  const store = createStore(dbPath);
  try {
    assert.equal(store.countUsers(), 0);

    // Weak passwords rejected
    assert.throws(() => store.createUser({
      name: 'Niyu', email: 'niyu@company.com', password: '123456', role: 'admin'
    }), /at least 8/i);
    assert.throws(() => store.createUser({
      name: 'Niyu', email: 'niyu@company.com', password: 'password123', role: 'admin'
    }), /too common/i);
    assert.throws(() => store.createUser({
      name: 'Niyu', email: 'niyu@company.com', password: 'alllowercase', role: 'admin'
    }), /at least 3/i);

    const admin = store.createUser({
      name: 'Niyu',
      email: 'niyu@company.com',
      password: 'Admin#Pass99',
      role: 'admin'
    });

    const invA = store.createInvite({ name: 'Engineer A', email: 'enga@company.com', role: 'engineer', createdBy: admin.id });
    const invB = store.createInvite({ name: 'Engineer B', email: 'engb@company.com', role: 'engineer', createdBy: admin.id });

    const engA = store.acceptInvite(invA.token, 'EngA#Pass99');
    const engB = store.acceptInvite(invB.token, 'EngB#Pass99');

    // Invite token cannot be reused
    assert.throws(() => store.acceptInvite(invA.token, 'Another#99'), /invalid or expired/i);

    // Password change requires current password and revokes other sessions
    const sess1 = store.createSession(engA.id, { userAgent: 'Laptop1' });
    const sess2 = store.createSession(engA.id, { userAgent: 'Laptop2' });
    assert.throws(() => store.changeOwnPassword(engA.id, 'Wrong#123', 'NewPass#123', sess1.token), /incorrect/i);
    store.changeOwnPassword(engA.id, 'EngA#Pass99', 'EngANew#99', sess1.token);
    assert.ok(store.getUserByToken(sess1.token));
    assert.equal(store.getUserByToken(sess2.token), null);

    // Engineer A saves a design; Engineer B immediately sees it
    const saved = store.saveDesign({
      calcId: 'boost-pfc',
      calcTitle: 'CCM Boost PFC Stage',
      name: '390V 1kW Boost PFC',
      notes: 'Rev A',
      state: { v_blk_nom: '390', p_out: '1000', vac_min: '90', vac_max: '265' },
      summary: { v_out: '390', p_out: '1000' }
    }, engA);

    const listForB = store.listDesigns();
    assert.equal(listForB.length, 1);
    assert.equal(listForB[0].authorName, 'Engineer A');

    // Engineer B cannot delete Engineer A's design
    assert.throws(() => store.deleteDesign(saved.id, engB), /author or an admin/i);
    store.deleteDesign(saved.id, admin);
    assert.equal(store.listDesigns().length, 0);
  } finally {
    store.close();
    fs.rmSync(path.dirname(dbPath), { recursive: true, force: true });
  }
});

test('HTTP server: security headers, CSRF, rate limiting, sessions, and invite flow', async () => {
  const dbPath = makeTempDbPath();
  const server = createAppServer({ dbPath });
  try {
    // 1. Static files include security headers; server/db files blocked
    const home = await invokeServer(server, { method: 'GET', url: '/' });
    assert.equal(home.status, 200);
    assert.equal(home.headers['x-content-type-options'], 'nosniff');
    assert.equal(home.headers['x-frame-options'], 'DENY');
    assert.equal((await invokeServer(server, { method: 'GET', url: '/data/power_suite.db' })).status, 403);
    assert.equal((await invokeServer(server, { method: 'GET', url: '/server.js' })).status, 403);

    // 2. Cross-origin state-changing request rejected (CSRF protection)
    const csrfRes = await invokeServer(server, {
      method: 'POST',
      url: '/api/auth/login',
      headers: { origin: 'https://evil.example' },
      body: { email: 'lead@company.com', password: 'Lead#Pass99' }
    });
    assert.equal(csrfRes.status, 403);

    // 3. First-time setup creates Admin with SameSite=Strict HttpOnly cookie
    const setupRes = await invokeServer(server, {
      method: 'POST',
      url: '/api/auth/setup',
      body: { name: 'Team Lead', email: 'lead@company.com', password: 'Lead#Pass99' }
    });
    assert.equal(setupRes.status, 201);
    assert.ok(setupRes.headers['set-cookie'].includes('HttpOnly'));
    assert.ok(setupRes.headers['set-cookie'].includes('SameSite=Strict'));
    const adminCookie = setupRes.headers['set-cookie'].split(';')[0];

    // 4. Brute-force rate limiting blocks after 5 failed logins
    for (let i = 0; i < 5; i++) {
      const badLogin = await invokeServer(server, {
        method: 'POST',
        url: '/api/auth/login',
        body: { email: 'lead@company.com', password: 'Wrong#Pass1' }
      });
      assert.equal(badLogin.status, 401);
    }
    const rateLimited = await invokeServer(server, {
      method: 'POST',
      url: '/api/auth/login',
      body: { email: 'lead@company.com', password: 'Lead#Pass99' }
    });
    assert.equal(rateLimited.status, 429);
    assert.ok(rateLimited.headers['retry-after']);

    // 5. Admin creates invite for Engineer A; Engineer A activates and checks sessions
    const invARes = await invokeServer(server, {
      method: 'POST',
      url: '/api/invites',
      headers: { cookie: adminCookie },
      body: { name: 'Engineer A', email: 'a@company.com', role: 'engineer' }
    });
    assert.equal(invARes.status, 201);
    const tokenA = invARes.json.invite.token;

    const acceptA = await invokeServer(server, {
      method: 'POST',
      url: '/api/auth/accept-invite',
      body: { token: tokenA, password: 'EngA#Pass99' }
    });
    assert.equal(acceptA.status, 200);
    const cookieA = acceptA.headers['set-cookie'].split(';')[0];

    const sessRes = await invokeServer(server, {
      method: 'GET',
      url: '/api/auth/sessions',
      headers: { cookie: cookieA }
    });
    assert.equal(sessRes.status, 200);
    assert.equal(sessRes.json.sessions.length, 1);
    assert.equal(sessRes.json.sessions[0].isCurrent, true);

    // Engineer A saves a design
    const saveA = await invokeServer(server, {
      method: 'POST',
      url: '/api/designs',
      headers: { cookie: cookieA },
      body: {
        calcId: 'hb-llc',
        calcTitle: 'Half-Bridge LLC Converter',
        name: '48V 2kW Telecom',
        state: { v_out: '48', p_out: '2000', v_indc_nom: '390' },
        summary: { v_out: '48', p_out: '2000' }
      }
    });
    assert.equal(saveA.status, 201);

    // Malformed percent-encoding in cookies must never crash request handling
    const badCookieRes = await invokeServer(server, {
      method: 'GET',
      url: '/api/auth/me',
      headers: { cookie: 'other=%ZZ; ' + cookieA }
    });
    assert.equal(badCookieRes.status, 200);
    assert.equal(badCookieRes.json.user.email, 'a@company.com');

    // Empty design ID on PUT /api/designs/ must reject with 400
    const emptyIdRes = await invokeServer(server, {
      method: 'PUT',
      url: '/api/designs/',
      headers: { cookie: cookieA },
      body: { calcId: 'hb-llc', name: 'Bad', state: {} }
    });
    assert.equal(emptyIdRes.status, 400);
  } finally {
    server.close();
    fs.rmSync(path.dirname(dbPath), { recursive: true, force: true });
  }
});
