/**
 * js/storage.js - Shared Team Repository Client (SQLite Server API + localStorage fallback)
 */
(function (global) {
  const HISTORY_STORAGE_KEY = 'power_calc_projects_history_v1';
  const DRAFT_PREFIX = 'power_calc_active_draft_v1_';
  const LEGACY_DRAFT_KEY = 'power_calc_active_draft_v1';

  let authState = {
    serverMode: false,
    needsSetup: false,
    user: null
  };
  let cachedDesigns = [];

  async function apiFetch(url, options = {}) {
    const res = await fetch(url, {
      credentials: 'same-origin',
      headers: {
        'Content-Type': 'application/json',
        ...(options.headers || {})
      },
      ...options
    });
    const text = await res.text();
    let data = {};
    try {
      data = text ? JSON.parse(text) : {};
    } catch (e) {
      data = {};
    }
    if (!res.ok) {
      const err = new Error(data.error || `Request failed (${res.status})`);
      err.status = res.status;
      throw err;
    }
    return data;
  }

  function inferLegacyCalcId(state = {}) {
    if (state.v_indc_nom || state.l_n || state.q_e || state.rectifier_type) return 'hb-llc';
    return 'boost-pfc';
  }

  function getLocalHistory() {
    try {
      const raw = localStorage.getItem(HISTORY_STORAGE_KEY);
      const list = raw ? JSON.parse(raw) : [];
      return Array.isArray(list) ? list.map(item => ({ ...item, calcId: item.calcId || inferLegacyCalcId(item.state) })) : [];
    } catch (e) {
      return [];
    }
  }

  function saveLocalHistory(list) {
    try {
      localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(list));
    } catch (e) {}
  }

  async function init() {
    try {
      const data = await apiFetch('/api/auth/me', { method: 'GET' });
      authState = {
        serverMode: Boolean(data.serverMode),
        needsSetup: Boolean(data.needsSetup),
        user: data.user || null
      };
      if (authState.user) {
        await refreshDesigns();
      } else {
        cachedDesigns = [];
      }
    } catch (e) {
      authState = { serverMode: false, needsSetup: false, user: null };
      cachedDesigns = getLocalHistory();
    }
    return authState;
  }

  function getAuthState() {
    return authState;
  }

  async function setupAdmin({ name, email, password }) {
    const data = await apiFetch('/api/auth/setup', {
      method: 'POST',
      body: JSON.stringify({ name, email, password })
    });
    authState = { serverMode: true, needsSetup: false, user: data.user };
    await refreshDesigns();
    return authState;
  }

  async function login({ email, password }) {
    const data = await apiFetch('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password })
    });
    authState = { serverMode: true, needsSetup: false, user: data.user };
    await refreshDesigns();
    return authState;
  }

  async function logout() {
    if (authState.serverMode) {
      try {
        await apiFetch('/api/auth/logout', { method: 'POST', body: '{}' });
      } catch (e) {}
    }
    authState = { ...authState, user: null };
    cachedDesigns = [];
    return authState;
  }

  async function inspectInvite(token) {
    const data = await apiFetch(`/api/auth/invite?token=${encodeURIComponent(token)}`, { method: 'GET' });
    return data.invite;
  }

  async function acceptInvite({ token, password }) {
    const data = await apiFetch('/api/auth/accept-invite', {
      method: 'POST',
      body: JSON.stringify({ token, password })
    });
    authState = { serverMode: true, needsSetup: false, user: data.user };
    await refreshDesigns();
    return authState;
  }

  async function changeOwnPassword({ currentPassword, newPassword }) {
    return apiFetch('/api/auth/change-password', {
      method: 'POST',
      body: JSON.stringify({ currentPassword, newPassword })
    });
  }

  async function listSessions() {
    const data = await apiFetch('/api/auth/sessions', { method: 'GET' });
    return data.sessions || [];
  }

  async function revokeOtherSessions() {
    return apiFetch('/api/auth/sessions', { method: 'DELETE' });
  }

  async function listTeam() {
    return apiFetch('/api/users', { method: 'GET' });
  }

  async function createInvite({ name, email, role }) {
    const data = await apiFetch('/api/invites', {
      method: 'POST',
      body: JSON.stringify({ name, email, role })
    });
    return data.invite;
  }

  async function revokeInvite(tokenHash) {
    return apiFetch(`/api/invites/${encodeURIComponent(tokenHash)}`, {
      method: 'DELETE'
    });
  }

  async function createResetInvite(userId) {
    const data = await apiFetch(`/api/users/${encodeURIComponent(userId)}/reset-invite`, {
      method: 'POST',
      body: '{}'
    });
    return data.invite;
  }

  async function deleteUser(userId) {
    return apiFetch(`/api/users/${encodeURIComponent(userId)}`, {
      method: 'DELETE'
    });
  }

  async function refreshDesigns() {
    if (!authState.serverMode) {
      cachedDesigns = getLocalHistory();
      return cachedDesigns;
    }
    if (!authState.user) {
      cachedDesigns = [];
      return cachedDesigns;
    }
    const data = await apiFetch('/api/designs', { method: 'GET' });
    cachedDesigns = data.designs || [];
    return cachedDesigns;
  }

  function getCachedDesigns() {
    return authState.serverMode ? cachedDesigns : getLocalHistory();
  }

  async function saveDesign(entry) {
    if (!authState.serverMode) {
      const list = getLocalHistory();
      const item = {
        ...entry,
        id: entry.id || ('proj_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7)),
        timestamp: Date.now(),
        dateStr: new Date().toLocaleDateString(undefined, {
          year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit'
        })
      };
      list.unshift(item);
      saveLocalHistory(list);
      cachedDesigns = list;
      return item;
    }
    const data = await apiFetch('/api/designs', {
      method: 'POST',
      body: JSON.stringify(entry)
    });
    await refreshDesigns();
    return data.design;
  }

  async function deleteDesign(id) {
    if (!authState.serverMode) {
      const list = getLocalHistory().filter(x => x.id !== id);
      saveLocalHistory(list);
      cachedDesigns = list;
      return;
    }
    await apiFetch(`/api/designs/${encodeURIComponent(id)}`, { method: 'DELETE' });
    await refreshDesigns();
  }

  function clearLocalDesigns() {
    if (authState.serverMode) return;
    saveLocalHistory([]);
    cachedDesigns = [];
  }

  function getDraft(calcId) {
    try {
      const key = DRAFT_PREFIX + calcId;
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : null;
    } catch (e) {
      return null;
    }
  }

  function saveDraft(calcId, state) {
    try {
      localStorage.setItem(DRAFT_PREFIX + calcId, JSON.stringify(state));
    } catch (e) {}
  }

  function clearDraft(calcId) {
    try {
      localStorage.removeItem(DRAFT_PREFIX + calcId);
    } catch (e) {}
  }

  global.CalculatorStorage = {
    init,
    getAuthState,
    setupAdmin,
    login,
    logout,
    inspectInvite,
    acceptInvite,
    changeOwnPassword,
    listSessions,
    revokeOtherSessions,
    listTeam,
    createInvite,
    revokeInvite,
    createResetInvite,
    deleteUser,
    refreshDesigns,
    getCachedDesigns,
    saveDesign,
    deleteDesign,
    clearLocalDesigns,
    getDraft,
    saveDraft,
    clearDraft
  };
})(window);
