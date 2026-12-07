/**
 * db/store.js - Zero-dependency SQLite persistence & hardened auth store (node:sqlite)
 */
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days
const INVITE_TTL_MS = 7 * 24 * 60 * 60 * 1000;  // 7 days
const RESET_TTL_MS = 24 * 60 * 60 * 1000;       // 24 hours
const DUMMY_SALT = '00112233445566778899aabbccddeeff';
const COMMON_WEAK_PASSWORDS = new Set([
  'password', 'password1', 'password123', '12345678', '123456789',
  'qwerty123', 'admin123', 'welcome1', 'letmein1', 'changeme'
]);

function validatePasswordStrength(password) {
  const pw = String(password || '');
  if (pw.length < 8) {
    throw new Error('Password must be at least 8 characters long.');
  }
  if (pw.length > 128) {
    throw new Error('Password must be 128 characters or fewer.');
  }
  if (COMMON_WEAK_PASSWORDS.has(pw.toLowerCase())) {
    throw new Error('Password is too common. Choose a stronger password.');
  }
  const classes = [
    /[a-z]/.test(pw),
    /[A-Z]/.test(pw),
    /[0-9]/.test(pw),
    /[^a-zA-Z0-9]/.test(pw)
  ].filter(Boolean).length;
  if (classes < 3) {
    throw new Error('Password must include at least 3 of: uppercase, lowercase, number, or symbol.');
  }
}

function hashPassword(password, saltHex = null) {
  const salt = saltHex || crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(String(password), salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

function verifyPassword(password, stored) {
  if (!stored || !stored.includes(':')) {
    crypto.scryptSync(String(password || ''), DUMMY_SALT, 64);
    return false;
  }
  const [salt, expectedHex] = stored.split(':');
  const actualBuf = crypto.scryptSync(String(password), salt, 64);
  const expectedBuf = Buffer.from(expectedHex, 'hex');
  if (actualBuf.length !== expectedBuf.length) return false;
  return crypto.timingSafeEqual(actualBuf, expectedBuf);
}

function hashToken(rawToken) {
  return crypto.createHash('sha256').update(String(rawToken)).digest('hex');
}

function createStore(dbPath) {
  const dir = path.dirname(dbPath);
  if (dbPath !== ':memory:' && !fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }

  const db = new DatabaseSync(dbPath);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;

    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE COLLATE NOCASE,
      role TEXT NOT NULL CHECK (role IN ('admin', 'engineer')),
      password_hash TEXT NOT NULL,
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS invites (
      token_hash TEXT PRIMARY KEY,
      kind TEXT NOT NULL CHECK (kind IN ('invite', 'reset')),
      user_id TEXT,
      name TEXT NOT NULL,
      email TEXT NOT NULL COLLATE NOCASE,
      role TEXT NOT NULL CHECK (role IN ('admin', 'engineer')),
      created_by TEXT NOT NULL,
      expires_at INTEGER NOT NULL,
      used_at INTEGER,
      created_at INTEGER NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      user_agent TEXT NOT NULL DEFAULT '',
      ip_addr TEXT NOT NULL DEFAULT '',
      expires_at INTEGER NOT NULL,
      created_at INTEGER NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS designs (
      id TEXT PRIMARY KEY,
      calc_id TEXT NOT NULL,
      calc_title TEXT NOT NULL,
      name TEXT NOT NULL,
      notes TEXT NOT NULL DEFAULT '',
      state_json TEXT NOT NULL,
      summary_json TEXT NOT NULL,
      author_id TEXT NOT NULL,
      author_name TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      FOREIGN KEY (author_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_designs_updated ON designs(updated_at DESC);
    CREATE INDEX IF NOT EXISTS idx_sessions_expires ON sessions(expires_at);
    CREATE INDEX IF NOT EXISTS idx_invites_email ON invites(email);
  `);

  // Migrate existing sessions table if missing user_agent / ip_addr columns
  const sessionCols = db.prepare('PRAGMA table_info(sessions)').all().map(c => c.name);
  if (!sessionCols.includes('user_agent')) {
    db.exec("ALTER TABLE sessions ADD COLUMN user_agent TEXT NOT NULL DEFAULT ''");
  }
  if (!sessionCols.includes('ip_addr')) {
    db.exec("ALTER TABLE sessions ADD COLUMN ip_addr TEXT NOT NULL DEFAULT ''");
  }

  function countUsers() {
    const row = db.prepare('SELECT COUNT(*) AS cnt FROM users').get();
    return Number(row.cnt);
  }

  function sanitizeUser(row) {
    if (!row) return null;
    return {
      id: row.id,
      name: row.name,
      email: row.email,
      role: row.role,
      created_at: row.created_at
    };
  }

  function createUser({ name, email, password, role = 'engineer' }) {
    const cleanName = String(name || '').trim();
    const cleanEmail = String(email || '').trim().toLowerCase();
    if (!cleanName) throw new Error('Name is required.');
    if (!cleanEmail || !cleanEmail.includes('@')) throw new Error('Valid email is required.');
    validatePasswordStrength(password);
    if (role !== 'admin' && role !== 'engineer') throw new Error('Invalid role.');

    const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(cleanEmail);
    if (existing) throw new Error('An account with that email already exists.');

    const user = {
      id: 'usr_' + crypto.randomUUID(),
      name: cleanName,
      email: cleanEmail,
      role,
      password_hash: hashPassword(password),
      created_at: Date.now()
    };

    db.prepare(
      'INSERT INTO users (id, name, email, role, password_hash, created_at) VALUES (?, ?, ?, ?, ?, ?)'
    ).run(user.id, user.name, user.email, user.role, user.password_hash, user.created_at);

    return sanitizeUser(user);
  }

  function createInvite({ name, email, role = 'engineer', createdBy }) {
    const cleanName = String(name || '').trim();
    const cleanEmail = String(email || '').trim().toLowerCase();
    if (!cleanName) throw new Error('Name is required.');
    if (!cleanEmail || !cleanEmail.includes('@')) throw new Error('Valid email is required.');
    if (role !== 'admin' && role !== 'engineer') throw new Error('Invalid role.');

    const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(cleanEmail);
    if (existing) throw new Error('An account with that email already exists.');

    const now = Date.now();
    db.prepare("DELETE FROM invites WHERE email = ? AND kind = 'invite' AND used_at IS NULL").run(cleanEmail);

    const rawToken = crypto.randomBytes(24).toString('base64url');
    const tokenHash = hashToken(rawToken);
    const expiresAt = now + INVITE_TTL_MS;

    db.prepare(`
      INSERT INTO invites (token_hash, kind, user_id, name, email, role, created_by, expires_at, used_at, created_at)
      VALUES (?, 'invite', NULL, ?, ?, ?, ?, ?, NULL, ?)
    `).run(tokenHash, cleanName, cleanEmail, role, createdBy, expiresAt, now);

    return {
      tokenHash,
      token: rawToken,
      kind: 'invite',
      name: cleanName,
      email: cleanEmail,
      role,
      expiresAt
    };
  }

  function createPasswordResetInvite(targetUserId, createdBy) {
    const user = db.prepare('SELECT id, name, email, role FROM users WHERE id = ?').get(targetUserId);
    if (!user) throw new Error('User not found.');

    const now = Date.now();
    db.prepare("DELETE FROM invites WHERE user_id = ? AND kind = 'reset' AND used_at IS NULL").run(user.id);

    const rawToken = crypto.randomBytes(24).toString('base64url');
    const tokenHash = hashToken(rawToken);
    const expiresAt = now + RESET_TTL_MS;

    db.prepare(`
      INSERT INTO invites (token_hash, kind, user_id, name, email, role, created_by, expires_at, used_at, created_at)
      VALUES (?, 'reset', ?, ?, ?, ?, ?, ?, NULL, ?)
    `).run(tokenHash, user.id, user.name, user.email, user.role, createdBy, expiresAt, now);

    return {
      tokenHash,
      token: rawToken,
      kind: 'reset',
      name: user.name,
      email: user.email,
      role: user.role,
      expiresAt
    };
  }

  function inspectInvite(rawToken) {
    if (!rawToken) return null;
    const tokenHash = hashToken(String(rawToken).trim());
    const now = Date.now();
    const row = db.prepare(`
      SELECT token_hash, kind, user_id, name, email, role, expires_at, used_at
      FROM invites
      WHERE token_hash = ?
    `).get(tokenHash);
    if (!row || row.used_at !== null || row.expires_at < now) {
      return null;
    }
    return {
      kind: row.kind,
      name: row.name,
      email: row.email,
      role: row.role,
      expiresAt: row.expires_at
    };
  }

  function acceptInvite(rawToken, password) {
    if (!rawToken) throw new Error('Invite code is required.');
    validatePasswordStrength(password);

    const tokenHash = hashToken(String(rawToken).trim());
    const now = Date.now();

    db.exec('BEGIN IMMEDIATE');
    try {
      const row = db.prepare('SELECT * FROM invites WHERE token_hash = ?').get(tokenHash);
      if (!row || row.used_at !== null || row.expires_at < now) {
        throw new Error('Invite or reset link is invalid or expired.');
      }

      let user;
      if (row.kind === 'invite') {
        user = createUser({
          name: row.name,
          email: row.email,
          password,
          role: row.role
        });
      } else {
        db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hashPassword(password), row.user_id);
        db.prepare('DELETE FROM sessions WHERE user_id = ?').run(row.user_id);
        const uRow = db.prepare('SELECT id, name, email, role, created_at FROM users WHERE id = ?').get(row.user_id);
        user = sanitizeUser(uRow);
      }

      db.prepare('UPDATE invites SET used_at = ? WHERE token_hash = ?').run(now, tokenHash);
      db.exec('COMMIT');
      return user;
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
  }

  function listPendingInvites() {
    const now = Date.now();
    db.prepare('DELETE FROM invites WHERE expires_at < ? AND used_at IS NULL').run(now);
    return db.prepare(`
      SELECT token_hash, kind, name, email, role, expires_at, created_at
      FROM invites
      WHERE used_at IS NULL AND expires_at >= ?
      ORDER BY created_at DESC
    `).all(now).map(r => ({
      tokenHash: r.token_hash,
      kind: r.kind,
      name: r.name,
      email: r.email,
      role: r.role,
      expiresAt: r.expires_at,
      createdAt: r.created_at
    }));
  }

  function revokeInvite(tokenHash) {
    const res = db.prepare('DELETE FROM invites WHERE token_hash = ? AND used_at IS NULL').run(tokenHash);
    if (res.changes === 0) throw new Error('Invite not found.');
  }

  function authenticate(email, password) {
    const cleanEmail = String(email || '').trim().toLowerCase();
    const row = db.prepare('SELECT * FROM users WHERE email = ?').get(cleanEmail);
    if (!row) {
      verifyPassword(password, null);
      return null;
    }
    if (!verifyPassword(password, row.password_hash)) {
      return null;
    }
    return sanitizeUser(row);
  }

  function changeOwnPassword(userId, currentPassword, newPassword, currentToken = null) {
    validatePasswordStrength(newPassword);
    const row = db.prepare('SELECT id, password_hash FROM users WHERE id = ?').get(userId);
    if (!row) throw new Error('User not found.');
    if (!verifyPassword(currentPassword, row.password_hash)) {
      const err = new Error('Current password is incorrect.');
      err.statusCode = 403;
      throw err;
    }
    db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hashPassword(newPassword), userId);
    if (currentToken) {
      db.prepare('DELETE FROM sessions WHERE user_id = ? AND token_hash != ?').run(userId, hashToken(currentToken));
    } else {
      db.prepare('DELETE FROM sessions WHERE user_id = ?').run(userId);
    }
  }

  function createSession(userId, { userAgent = '', ipAddr = '' } = {}) {
    const now = Date.now();
    db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(now);
    const rawToken = crypto.randomBytes(32).toString('hex');
    const tokenHash = hashToken(rawToken);
    const expiresAt = now + SESSION_TTL_MS;
    db.prepare(
      'INSERT INTO sessions (token_hash, user_id, user_agent, ip_addr, expires_at, created_at) VALUES (?, ?, ?, ?, ?, ?)'
    ).run(tokenHash, userId, String(userAgent || '').slice(0, 160), String(ipAddr || '').slice(0, 64), expiresAt, now);
    return { token: rawToken, expiresAt };
  }

  function getUserByToken(rawToken) {
    if (!rawToken) return null;
    const tokenHash = hashToken(rawToken);
    const now = Date.now();
    const row = db.prepare(`
      SELECT u.id, u.name, u.email, u.role, u.created_at, s.expires_at
      FROM sessions s
      JOIN users u ON u.id = s.user_id
      WHERE s.token_hash = ?
    `).get(tokenHash);
    if (!row) return null;
    if (row.expires_at < now) {
      db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash);
      return null;
    }
    return sanitizeUser(row);
  }

  function listUserSessions(userId, currentToken) {
    const now = Date.now();
    db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(now);
    const curHash = currentToken ? hashToken(currentToken) : '';
    return db.prepare(
      'SELECT token_hash, user_agent, ip_addr, created_at, expires_at FROM sessions WHERE user_id = ? ORDER BY created_at DESC'
    ).all(userId).map(s => ({
      id: s.token_hash.slice(0, 12),
      userAgent: s.user_agent || 'Browser session',
      ipAddr: s.ip_addr || 'local',
      createdAt: s.created_at,
      expiresAt: s.expires_at,
      isCurrent: s.token_hash === curHash
    }));
  }

  function revokeOtherSessions(userId, currentToken) {
    if (!currentToken) return 0;
    const res = db.prepare('DELETE FROM sessions WHERE user_id = ? AND token_hash != ?').run(userId, hashToken(currentToken));
    return res.changes;
  }

  function deleteSession(rawToken) {
    if (!rawToken) return;
    db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(hashToken(rawToken));
  }

  function listUsers() {
    return db.prepare('SELECT id, name, email, role, created_at FROM users ORDER BY created_at ASC').all().map(sanitizeUser);
  }

  function deleteUser(userId) {
    const row = db.prepare('SELECT id, role FROM users WHERE id = ?').get(userId);
    if (!row) throw new Error('User not found.');
    if (row.role === 'admin') {
      const admins = db.prepare("SELECT COUNT(*) AS cnt FROM users WHERE role = 'admin'").get();
      if (Number(admins.cnt) <= 1) {
        throw new Error('Cannot delete the only admin account.');
      }
    }
    db.prepare('DELETE FROM users WHERE id = ?').run(userId);
  }

  function formatDesignRow(row) {
    if (!row) return null;
    return {
      id: row.id,
      calcId: row.calc_id,
      calcTitle: row.calc_title,
      name: row.name,
      notes: row.notes,
      state: JSON.parse(row.state_json),
      summary: JSON.parse(row.summary_json),
      authorId: row.author_id,
      authorName: row.author_name,
      timestamp: row.updated_at,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      dateStr: new Date(row.updated_at).toLocaleDateString('en-US', {
        year: 'numeric',
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit'
      })
    };
  }

  function listDesigns() {
    const rows = db.prepare('SELECT * FROM designs ORDER BY updated_at DESC').all();
    return rows.map(formatDesignRow);
  }

  function getDesign(id) {
    const row = db.prepare('SELECT * FROM designs WHERE id = ?').get(id);
    return formatDesignRow(row);
  }

  function saveDesign({ id, calcId, calcTitle, name, notes = '', state, summary = {} }, user) {
    const cleanName = String(name || '').trim();
    if (!cleanName) throw new Error('Design name is required.');
    if (!calcId) throw new Error('Calculator ID is required.');
    if (!state || typeof state !== 'object') throw new Error('Design input state is required.');

    const now = Date.now();
    const designId = id || ('proj_' + crypto.randomUUID());
    const existing = db.prepare('SELECT * FROM designs WHERE id = ?').get(designId);

    if (existing) {
      if (existing.author_id !== user.id && user.role !== 'admin') {
        const err = new Error('Only the design author or an admin can overwrite this design.');
        err.statusCode = 403;
        throw err;
      }
      db.prepare(`
        UPDATE designs
        SET calc_id = ?, calc_title = ?, name = ?, notes = ?, state_json = ?, summary_json = ?, updated_at = ?
        WHERE id = ?
      `).run(
        String(calcId),
        String(calcTitle || calcId),
        cleanName,
        String(notes || ''),
        JSON.stringify(state),
        JSON.stringify(summary || {}),
        now,
        designId
      );
      return getDesign(designId);
    }

    db.prepare(`
      INSERT INTO designs (id, calc_id, calc_title, name, notes, state_json, summary_json, author_id, author_name, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      designId,
      String(calcId),
      String(calcTitle || calcId),
      cleanName,
      String(notes || ''),
      JSON.stringify(state),
      JSON.stringify(summary || {}),
      user.id,
      user.name,
      now,
      now
    );
    return getDesign(designId);
  }

  function deleteDesign(id, user) {
    const existing = db.prepare('SELECT id, author_id FROM designs WHERE id = ?').get(id);
    if (!existing) {
      const err = new Error('Design not found.');
      err.statusCode = 404;
      throw err;
    }
    if (existing.author_id !== user.id && user.role !== 'admin') {
      const err = new Error('Only the design author or an admin can delete this design.');
      err.statusCode = 403;
      throw err;
    }
    db.prepare('DELETE FROM designs WHERE id = ?').run(id);
  }

  function close() {
    db.close();
  }

  return {
    countUsers,
    createUser,
    createInvite,
    createPasswordResetInvite,
    inspectInvite,
    acceptInvite,
    listPendingInvites,
    revokeInvite,
    authenticate,
    changeOwnPassword,
    createSession,
    getUserByToken,
    listUserSessions,
    revokeOtherSessions,
    deleteSession,
    listUsers,
    deleteUser,
    listDesigns,
    getDesign,
    saveDesign,
    deleteDesign,
    close
  };
}

module.exports = { createStore, SESSION_TTL_MS, validatePasswordStrength };
