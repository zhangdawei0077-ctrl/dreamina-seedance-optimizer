const AUTH_KEY = 'dreaminaStudioAuthV1';
const DEFAULT_API_BASE = 'http://localhost:3001/dreamina';
const API_BASE_STORAGE_KEY = 'dreamina_api_base';

async function getApiBase() {
  const stored = await chrome.storage.local.get(API_BASE_STORAGE_KEY);
  return stored[API_BASE_STORAGE_KEY] || DEFAULT_API_BASE;
}

const $ = (s) => document.querySelector(s);
const loginView = $('#loginView');
const creditsView = $('#creditsView');

function showLogin() {
  loginView.classList.remove('hidden');
  creditsView.style.display = 'none';
}

function showCredits(username) {
  loginView.classList.add('hidden');
  creditsView.style.display = 'block';
  $('#welcomeText').textContent = `欢迎，${username}`;
}

async function apiProxy(url, options = {}) {
  const resp = await chrome.runtime.sendMessage({
    type: 'dreaminaStudio:apiProxy',
    url,
    method: options.method || 'GET',
    headers: options.headers || {},
    body: options.body || undefined
  });
  if (!resp?.ok) {
    const msg = resp?.data?.error || `请求失败 (${resp?.status || 'unknown'})`;
    throw new Error(msg);
  }
  return resp.data;
}

function showLoginError(msg) {
  const el = $('#loginError');
  el.textContent = msg;
  el.style.display = 'block';
}

function clearLoginError() {
  const el = $('#loginError');
  el.style.display = 'none';
  el.textContent = '';
}

async function checkAuth() {
  const stored = await chrome.storage.local.get(AUTH_KEY);
  const auth = stored[AUTH_KEY];
  if (!auth?.token) return null;
  try {
    const apiBase = await getApiBase();
    const data = await apiProxy(`${apiBase}/api/auth/me`, {
      headers: { Authorization: `Bearer ${auth.token}` }
    });
    if (data?.ok && data.user) {
      return { token: auth.token, user: data.user };
    }
  } catch (err) {
    console.error('[popup] checkAuth failed:', err.message);
  }
  // token 无效 → 清理，不保留残留
  await chrome.storage.local.remove(AUTH_KEY);
  return null;
}

async function fetchCredits(token) {
  try {
    const apiBase = await getApiBase();
    const data = await apiProxy(`${apiBase}/api/credits/platforms`, {
      headers: { Authorization: `Bearer ${token}` }
    });
    if (data?.ok && data.credits) {
      $('#creditsDreamina').textContent = data.credits.dreamina ?? '--';
      $('#creditsLibtv').textContent = data.credits.libtv ?? '--';
      $('#creditsLovart').textContent = data.credits.lovart ?? '--';
    }
  } catch {
    $('#creditsDreamina').textContent = '--';
    $('#creditsLibtv').textContent = '--';
    $('#creditsLovart').textContent = '--';
  }
}

async function handleLogin() {
  clearLoginError();
  const username = ($('#authUsername').value || '').trim();
  const password = $('#authPassword').value;
  if (!username || !password) {
    showLoginError('请填写用户名和密码。');
    return;
  }
  const btn = $('#authSubmit');
  btn.disabled = true;
  btn.textContent = '登录中...';
  try {
    const apiBase = await getApiBase();
    const data = await apiProxy(`${apiBase}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username, password })
    });
    if (data?.ok && data.token) {
      await chrome.storage.local.set({ [AUTH_KEY]: { token: data.token, user: data.user } });
      // 通知所有 content script 登录完成
      try {
        const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
        for (const tab of tabs) {
          chrome.tabs.sendMessage(tab.id, { type: 'auth:token_stored' }).catch(() => {});
        }
      } catch {}
      window.close();
    } else {
      throw new Error(data?.error || '登录失败。');
    }
  } catch (err) {
    showLoginError(err.message);
    btn.disabled = false;
    btn.textContent = '登录';
  }
}

$('#authSubmit').addEventListener('click', handleLogin);
$('#authPassword').addEventListener('keydown', (e) => {
  if (e.key === 'Enter') handleLogin();
});

$('#logoutBtn').addEventListener('click', async () => {
  await chrome.storage.local.remove(AUTH_KEY);
  showLogin();
});

document.querySelectorAll('.btn-go').forEach((btn) => {
  btn.addEventListener('click', () => {
    chrome.tabs.create({ url: btn.dataset.url });
  });
});

(async () => {
  try {
    const auth = await checkAuth();
    if (!auth) {
      showLogin();
      return;
    }
    showCredits(auth.user.username || auth.user.realName || '');
    await fetchCredits(auth.token);
  } catch (err) {
    console.error('Popup init error:', err);
    showLogin();
  }
})();
