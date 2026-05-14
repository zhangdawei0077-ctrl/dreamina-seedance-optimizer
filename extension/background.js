/* ===== Background Service Worker — API 代理 + 下载 + Alarms 积分检测调度 ===== */

// ===== Cookie 工具 =====

function normalizeCookieDomain(domain = '') {
  return String(domain || '').replace(/^\.+/, '').toLowerCase();
}

function belongsToRootDomain(cookieDomain, rootDomain) {
  const cd = normalizeCookieDomain(cookieDomain);
  const rd = normalizeCookieDomain(rootDomain);
  return cd === rd || cd.endsWith(`.${rd}`);
}

function buildCookieUrls(cookie, fallbackHost) {
  const host = normalizeCookieDomain(cookie.domain) || fallbackHost;
  const path = cookie.path || '/';
  const urls = new Set();
  if (cookie.secure) urls.add(`https://${host}${path}`);
  else {
    urls.add(`https://${host}${path}`);
    urls.add(`http://${host}${path}`);
  }
  return Array.from(urls);
}

function buildSetDetails(cookie, fallbackHost, storeId) {
  const details = {
    url: buildCookieUrls(cookie, fallbackHost)[0],
    name: cookie.name,
    value: cookie.value || '',
    path: cookie.path || '/',
    secure: Boolean(cookie.secure),
    httpOnly: Boolean(cookie.httpOnly)
  };
  if (storeId) details.storeId = storeId;
  if (cookie.partitionKey) details.partitionKey = cookie.partitionKey;
  if (cookie.sameSite && cookie.sameSite !== 'unspecified') details.sameSite = cookie.sameSite;
  if (typeof cookie.expirationDate === 'number' && Number.isFinite(cookie.expirationDate)) {
    details.expirationDate = cookie.expirationDate;
  }
  if (!cookie.__hostOnly && cookie.domain) details.domain = cookie.domain;
  return details;
}

async function getCookieStoreIdForTab(tabId) {
  const stores = await chrome.cookies.getAllCookieStores();
  return stores.find((store) => Array.isArray(store.tabIds) && store.tabIds.includes(tabId))?.id;
}

async function getCookiesForRootDomain(rootDomain, storeId) {
  const cookies = await chrome.cookies.getAll(storeId ? { storeId } : {});
  return cookies.filter((cookie) => belongsToRootDomain(cookie.domain, rootDomain));
}

async function clearCookiesForRootDomain(rootDomain, storeId, fallbackHost) {
  const existingCookies = await getCookiesForRootDomain(rootDomain, storeId);
  await Promise.all(existingCookies.flatMap((cookie) =>
    buildCookieUrls(cookie, fallbackHost).map((url) => {
      const details = { url, name: cookie.name };
      if (storeId) details.storeId = storeId;
      if (cookie.partitionKey) details.partitionKey = cookie.partitionKey;
      return chrome.cookies.remove(details).catch(() => null);
    })
  ));

  const remain = await getCookiesForRootDomain(rootDomain, storeId);
  return { before: existingCookies.length, after: remain.length };
}

async function injectCookies(savedCookies, storeId, host) {
  let successCount = 0;
  const failures = [];
  for (const cookie of savedCookies) {
    try {
      await chrome.cookies.set(buildSetDetails(cookie, host, storeId));
      successCount += 1;
    } catch (error) {
      failures.push(`${cookie.name}: ${error.message}`);
    }
  }
  return { successCount, failures };
}

// ===== 服务端配置 =====

const DEFAULT_API_BASE = 'http://localhost:3001/dreamina';
const API_BASE_STORAGE_KEY = 'dreamina_api_base';

async function getApiBase() {
  const stored = await chrome.storage.local.get(API_BASE_STORAGE_KEY);
  return stored[API_BASE_STORAGE_KEY] || DEFAULT_API_BASE;
}

let detectionIntervalMinutes = 30;

async function syncRemoteConfig() {
  try {
    const apiBase = await getApiBase();
    const resp = await fetch(`${apiBase}/api/plugin/config`);
    if (!resp.ok) return;
    const data = await resp.json();
    if (data?.ok && data.config?.detection_interval) {
      const val = parseInt(data.config.detection_interval, 10);
      if (val > 0 && val !== detectionIntervalMinutes) {
        detectionIntervalMinutes = val;
        await chrome.alarms.clear('pointsDetection');
        await chrome.alarms.create('pointsDetection', { periodInMinutes: val });
        console.log('[DS Background] Detection interval updated to', val, 'minutes');
      }
    }
  } catch {}
}

// ===== Tab 匹配 =====

const PLATFORM_DOMAINS = [
  'dreamina.capcut.com', 'dreamina.com', 'jimeng.jianying.com',
  'liblib.tv', 'www.liblib.tv',
  'lovart.ai', 'www.lovart.ai'
];

const LOGIN_PROMPT_HOSTS = [
  'dreamina.capcut.com',
  'jimeng.jianying.com',
  'dreamina.com',
  'liblib.tv',
  'www.liblib.tv',
  'lovart.ai',
  'www.lovart.ai'
];
const _tabLoginPromptTs = new Map();
const LOGIN_PROMPT_COOLDOWN_MS = 20000;
let _lastGlobalLoginPopupTs = 0;
const GLOBAL_LOGIN_POPUP_COOLDOWN_MS = 15000;
const _tabDetectTs = new Map();
const DETECT_COOLDOWN_MS = 8000;

function getRelevantTabs() {
  return chrome.tabs.query({}).then(tabs =>
    tabs.filter(tab =>
      tab.url && PLATFORM_DOMAINS.some(d => tab.url.includes(d))
    )
  );
}

function shouldAutoPromptLogin(url) {
  if (!url) return false;
  try {
    const u = new URL(url);
    const host = (u.hostname || '').toLowerCase();
    if (!/^https?:$/.test(u.protocol)) return false;
    return LOGIN_PROMPT_HOSTS.some(h => host === h || host.endsWith('.' + h));
  } catch {
    return false;
  }
}

function shouldDetectPointsUrl(url) {
  return shouldAutoPromptLogin(url);
}

function getInjectionPlan(url) {
  if (!url) return null;
  try {
    const host = new URL(url).hostname.toLowerCase();
    const commonJs = [
      'content/event-bus.js',
      'content/utils.js',
      'content/storage.js',
      'content/auth.js'
    ];

    if (
      host === 'dreamina.capcut.com' ||
      host === 'jimeng.jianying.com' ||
      host === 'dreamina.com' ||
      host.endsWith('.dreamina.com')
    ) {
      return {
        css: ['content.css'],
        js: [...commonJs, 'content/credits/credits-module.js']
      };
    }

    if (host === 'liblib.tv' || host === 'www.liblib.tv') {
      return { css: [], js: [...commonJs, 'content/platform-credits.js'] };
    }

    if (host === 'lovart.ai' || host === 'www.lovart.ai' || host.endsWith('.lovart.ai')) {
      return { css: [], js: [...commonJs, 'content/platform-credits.js'] };
    }
  } catch {}
  return null;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function sendDetectMessage(tabId) {
  return new Promise((resolve) => {
    chrome.tabs.sendMessage(tabId, { action: 'detectPoints' }, (res) => {
      const err = chrome.runtime.lastError?.message || null;
      resolve({ ok: !err, res, err });
    });
  });
}

async function ensureContentScriptsInjected(tabId, url) {
  const plan = getInjectionPlan(url);
  if (!plan) return false;
  try {
    for (const cssFile of plan.css) {
      await chrome.scripting.insertCSS({ target: { tabId }, files: [cssFile] }).catch(() => {});
    }
    for (const jsFile of plan.js) {
      await chrome.scripting.executeScript({ target: { tabId }, files: [jsFile] });
    }
    return true;
  } catch (e) {
    console.warn('[DS Background] Inject content scripts failed:', e?.message || e);
    return false;
  }
}

async function triggerDetectPointsForTab(tabId, url) {
  if (!shouldDetectPointsUrl(url)) return;
  const now = Date.now();
  const last = _tabDetectTs.get(tabId) || 0;
  if (now - last < DETECT_COOLDOWN_MS) return;
  _tabDetectTs.set(tabId, now);

  let result = await sendDetectMessage(tabId);
  if (!result.ok && /Receiving end does not exist|Could not establish connection/i.test(result.err || '')) {
    const injected = await ensureContentScriptsInjected(tabId, url);
    if (injected) {
      await sleep(180);
      result = await sendDetectMessage(tabId);
    }
  }
  if (!result.ok) {
    console.warn('[DS Background] detectPoints failed:', tabId, result.err);
  }
}

async function ensureLoginPopupForTab(tabId, url) {
  if (!shouldAutoPromptLogin(url)) return;
  const now = Date.now();
  const last = _tabLoginPromptTs.get(tabId) || 0;
  if (now - last < LOGIN_PROMPT_COOLDOWN_MS) return;
  if (now - _lastGlobalLoginPopupTs < GLOBAL_LOGIN_POPUP_COOLDOWN_MS) return;

  const auth = await chrome.storage.local.get('dreaminaStudioAuthV1');
  const token = auth?.dreaminaStudioAuthV1?.token;
  if (token) return;

  const popupUrl = chrome.runtime.getURL('popup.html');
  const existing = await chrome.tabs.query({ url: popupUrl }).catch(() => []);
  if (existing && existing.length > 0) {
    _tabLoginPromptTs.set(tabId, now);
    _lastGlobalLoginPopupTs = now;
    return;
  }

  _tabLoginPromptTs.set(tabId, now);
  _lastGlobalLoginPopupTs = now;
  try {
    await chrome.windows.create({
      url: popupUrl,
      type: 'popup',
      width: 420,
      height: 620,
      focused: true
    });
  } catch {
    await chrome.tabs.create({ url: popupUrl, active: true });
  }
}

// ===== 积分上报 =====

async function reportPointsToServer(data) {
  try {
    if (!data.points && data.points !== 0) return;
    const auth = await chrome.storage.local.get('dreaminaStudioAuthV1');
    const token = auth.dreaminaStudioAuthV1?.token;
    const headers = { 'Content-Type': 'application/json' };
    if (token) headers['Authorization'] = `Bearer ${token}`;

    const apiBase = await getApiBase();
    const resp = await fetch(`${apiBase}/api/credits/report`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        credits: data.points,
        source: data.source || 'alarm',
        platform: data.platform,
        dreamina_account: data.accountInfo?.accountId || null,
        dreamina_account_name: data.accountInfo?.accountName || null,
        account_id: data.accountInfo?.accountId || null
      })
    });
    if (resp.ok) {
      console.log('[DS Background] Points reported:', data.platform, data.points);
      return { ok: true };
    }
    return { ok: false, error: `Server returned ${resp.status}` };
  } catch (e) {
    console.warn('[DS Background] Report failed:', e.message);
    return { ok: false, error: e.message };
  }
}

// ===== Alarms 管理 =====

async function setupAlarms() {
  await chrome.alarms.clearAll();

  await syncRemoteConfig();

  await chrome.alarms.create('pointsDetection', {
    periodInMinutes: detectionIntervalMinutes
  });

  await chrome.alarms.create('syncConfig', {
    periodInMinutes: 10
  });

  console.log('[DS Background] Alarms created: detection every', detectionIntervalMinutes, 'min, config sync every 10 min');
}

chrome.alarms.onAlarm.addListener(async (alarm) => {
  if (alarm.name === 'pointsDetection') {
    const tabs = await getRelevantTabs();
    console.log('[DS Background] Detection alarm, tabs:', tabs.length);
    for (const tab of tabs) {
      await triggerDetectPointsForTab(tab.id, tab.url);
    }
  } else if (alarm.name === 'syncConfig') {
    await syncRemoteConfig();
  }
});

chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  if (changeInfo.status !== 'complete') return;
  ensureLoginPopupForTab(tabId, tab?.url).catch(() => {});
  triggerDetectPointsForTab(tabId, tab?.url).catch(() => {});
});

chrome.tabs.onActivated.addListener(async ({ tabId }) => {
  try {
    const tab = await chrome.tabs.get(tabId);
    await ensureLoginPopupForTab(tabId, tab?.url);
    await triggerDetectPointsForTab(tabId, tab?.url);
  } catch {}
});

// ===== 初始化 =====

chrome.runtime.onStartup.addListener(() => {
  setupAlarms().then(async () => {
    const tabs = await getRelevantTabs();
    for (const tab of tabs) {
      await triggerDetectPointsForTab(tab.id, tab.url);
    }
  }).catch(() => {});
});

chrome.runtime.onInstalled.addListener(() => {
  setupAlarms().then(async () => {
    const tabs = await getRelevantTabs();
    for (const tab of tabs) {
      await triggerDetectPointsForTab(tab.id, tab.url);
    }
  }).catch(() => {});
});

setupAlarms().catch(() => {});

// ===== 消息处理 =====

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message?.type?.startsWith('dreaminaStudio:') && !message?.type?.startsWith('points')) return;

  const tabId = sender.tab?.id;
  const host = sender.tab?.url ? new URL(sender.tab.url).hostname : 'dreamina.com';

  async function run() {
    // ---- 积分检测结果（来自 content script） ----
    if (message.type === 'pointsDetected') {
      const result = await reportPointsToServer(message);
      return result;
    }

    // ---- API 代理 ----
    if (message.type === 'dreaminaStudio:apiProxy') {
      const { url, method, headers, body } = message;
      const resp = await fetch(url, { method: method || 'GET', headers: headers || {}, body });
      const data = await resp.json().catch(() => null);
      return { ok: resp.ok, status: resp.status, data };
    }

    if (message.type === 'dreaminaStudio:openLoginPopup') {
      const popupUrl = chrome.runtime.getURL('popup.html');
      try {
        await chrome.windows.create({
          url: popupUrl,
          type: 'popup',
          width: 420,
          height: 620,
          focused: true
        });
      } catch {
        await chrome.tabs.create({ url: popupUrl, active: true });
      }
      return { ok: true };
    }

    // ---- 平台 API 代理 ----
    if (message.type === 'dreaminaStudio:dreaminaApi') {
      const urlLower = (message.url || '').toLowerCase();
      const allowedHosts = [
        'dreamina.capcut.com', 'dreamina.com',
        'api2.liblib.art', 'liblib.tv',
        'lovart.ai'
      ];
      const isAllowed = allowedHosts.some(h => urlLower.includes(h));
      if (!isAllowed) throw new Error('域名未授权：' + message.url);

      const resp = await fetch(message.url, {
        method: message.method || 'GET',
        headers: message.headers || { 'Accept': 'application/json', 'Content-Type': 'application/json' },
        body: message.body || undefined,
        credentials: 'include'
      });
      const data = await resp.json().catch(() => null);
      if (!resp.ok) {
        console.warn('[DS Background] dreaminaApi failed:', message.url, resp.status, JSON.stringify(data).substring(0, 200));
      }
      return { ok: resp.ok, status: resp.status, data };
    }

    // ---- Cookie 操作 ----
    if (message.type === 'dreaminaStudio:getCurrentCookies') {
      if (!tabId) throw new Error('没有拿到当前标签页。');
      const storeId = await getCookieStoreIdForTab(tabId);
      const cookies = await getCookiesForRootDomain(message.rootDomain, storeId);
      return { ok: true, cookies, host };
    }

    if (message.type === 'dreaminaStudio:switchAccountCookies') {
      if (!tabId) throw new Error('没有拿到当前标签页。');
      const storeId = await getCookieStoreIdForTab(tabId);
      await clearCookiesForRootDomain(message.rootDomain, storeId, host);
      const injected = await injectCookies(message.cookies || [], storeId, host);
      return { ok: true, injected };
    }

    if (message.type === 'dreaminaStudio:clearLoginCookies') {
      if (!tabId) throw new Error('没有拿到当前标签页。');
      const storeId = await getCookieStoreIdForTab(tabId);
      const result = await clearCookiesForRootDomain(message.rootDomain, storeId, host);
      return { ok: true, result };
    }

    throw new Error(`未知消息类型：${message.type}`);
  }

  run()
    .then((result) => sendResponse(result))
    .catch((error) => sendResponse({ ok: false, error: error?.message || String(error) }));

  return true;
});

// ===== 下载器消息处理 =====
let _dlFilename = null;
let _dlTime = 0;

chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (request.action === 'DOWNLOAD') {
    (async () => {
      try {
        // 鉴权：校验 token 有效性
        const auth = await chrome.storage.local.get('dreaminaStudioAuthV1');
        const token = auth.dreaminaStudioAuthV1?.token;
        if (!token) {
          sendResponse({ ok: false, error: '未登录，请先登录后再下载。' });
          return;
        }
        const apiBase = await getApiBase();
        const resp = await fetch(`${apiBase}/api/auth/me`, {
          headers: { Authorization: `Bearer ${token}` }
        });
        if (!resp.ok) {
          // token 无效 → 清理
          await chrome.storage.local.remove('dreaminaStudioAuthV1');
          sendResponse({ ok: false, error: '登录已过期，请重新登录。' });
          return;
        }

        _dlFilename = request.filename || `dreamina_video_${Date.now()}.mp4`;
        _dlTime = Date.now();
        chrome.downloads.download({
          url: request.url,
          filename: _dlFilename,
          saveAs: true
        }, (downloadId) => {
          if (chrome.runtime.lastError) {
            console.error("Download error:", chrome.runtime.lastError.message);
          }
        });
        sendResponse({ ok: true });
      } catch (err) {
        sendResponse({ ok: false, error: err.message });
      }
    })();
    return true;  // 异步响应
  }
});

chrome.downloads.onDeterminingFilename.addListener((item, suggest) => {
  if (item.byExtensionId === chrome.runtime.id && _dlFilename && (Date.now() - _dlTime < 10000)) {
    suggest({ filename: _dlFilename, conflictAction: 'uniquify' });
  }
});
