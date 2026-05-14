/* ===== Auth — 认证模块 ===== */
window.__DreaminaStudio = window.__DreaminaStudio || {};

(function () {
  const { constants, state, utils } = window.__DreaminaStudio;
  const { AUTH_KEY, getApiBase } = constants;
  const { sendBackgroundMessage } = utils;

  async function apiCall(path, options = {}) {
    const headers = { 'Content-Type': 'application/json', ...(options.headers || {}) };
    if (state.auth?.token) headers['Authorization'] = `Bearer ${state.auth.token}`;
    const base = await getApiBase();
    const resp = await sendBackgroundMessage({
      type: 'dreaminaStudio:apiProxy',
      url: `${base}${path}`,
      method: options.method || 'GET',
      headers,
      body: options.body ? JSON.stringify(options.body) : undefined
    });
    if (!resp?.ok && resp?.data?.error) throw new Error(resp.data.error);
    if (!resp?.ok) throw new Error(`请求失败：HTTP ${resp?.status}`);
    return resp.data;
  }

  async function loadAuth() {
    const stored = await chrome.storage.local.get(AUTH_KEY);
    state.auth = stored[AUTH_KEY] || null;
  }

  async function saveAuth(auth) {
    state.auth = auth;
    if (auth) {
      await chrome.storage.local.set({ [AUTH_KEY]: auth });
      window.__DreaminaStudio.EventBus.emit('auth:login', { user: auth.user });
    } else {
      await chrome.storage.local.remove(AUTH_KEY);
      window.__DreaminaStudio.EventBus.emit('auth:logout', {});
    }
  }

  async function checkAuth() {
    if (!state.auth?.token) return false;
    try {
      const data = await apiCall('/api/auth/me');
      if (data?.ok && data.user) {
        state.auth = { ...state.auth, user: data.user };
        await saveAuth(state.auth);
        return true;
      }
    } catch (err) { console.error('[auth] checkAuth failed:', err.message); }
    // token 无效 → 统一清理，不保留残留
    await saveAuth(null);
    return false;
  }

  async function clearAuth() {
    state.auth = null;
    await chrome.storage.local.remove(AUTH_KEY);
    window.__DreaminaStudio.EventBus.emit('auth:logout', {});
  }

  async function validateToken() {
    const stored = await chrome.storage.local.get(AUTH_KEY);
    if (!stored[AUTH_KEY]?.token) return null;
    try {
      const base = await getApiBase();
      const resp = await sendBackgroundMessage({
        type: 'dreaminaStudio:apiProxy',
        url: `${base}/api/auth/me`,
        method: 'GET',
        headers: { Authorization: `Bearer ${stored[AUTH_KEY].token}` }
      });
      if (resp?.ok && resp?.data?.user) {
        return { token: stored[AUTH_KEY].token, user: resp.data.user };
      }
    } catch {}
    await clearAuth();
    return null;
  }

  /* --- 导出 --- */

  window.__DreaminaStudio.auth = {
    apiCall,
    loadAuth,
    saveAuth,
    checkAuth,
    clearAuth,
    validateToken
  };
})();
