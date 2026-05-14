/* ===== Platform Credits — 通用平台积分采集（alarm 驱动，无自轮询） ===== */
window.__DreaminaStudio = window.__DreaminaStudio || {};

(function () {
  const CREDITS_CACHE_KEY = 'dreamina_credits_cache';
  const { auth, utils, EventBus } = window.__DreaminaStudio;
  const { sendBackgroundMessage } = utils;

  const hostname = window.location.hostname;

  /* --- 平台配置 --- */

  function resolveLovartOrigin() {
    return window.location.origin;
  }

  const PLATFORM_CONFIGS = {
    dreamina: {
      id: 'dreamina',
      hostnames: ['dreamina.capcut.com', 'dreamina.com', 'jimeng.jianying.com'],
      creditApi: {
        url: 'https://dreamina.capcut.com/commerce/v1/benefits/user_credit',
        method: 'POST',
        body: JSON.stringify({})
      },
      creditPath: 'data.credit',
      accountApi: {
        url: 'https://dreamina.capcut.com/passport/web/account/info/?aid=513641',
        method: 'GET'
      },
      accountIdPath: 'data.user_id_str',
      accountNamePath: 'data.connects.0.screen_name',
      backgroundMsgType: 'dreaminaStudio:dreaminaApi'
    },
    libtv: {
      id: 'libtv',
      hostnames: ['liblib.tv', 'www.liblib.tv'],
      creditApi: {
        url: 'https://api2.liblib.art/api/www/member/account?isApp=false',
        method: 'GET'
      },
      creditPath: 'data.attr.usablePower',
      accountApi: {
        url: 'https://api2.liblib.art/api/www/account/list',
        method: 'GET'
      },
      accountIdPath: 'data.accounts.0.accountId',
      accountNamePath: null,
      backgroundMsgType: 'dreaminaStudio:dreaminaApi'
    },
    lovart: {
      id: 'lovart',
      hostnames: ['lovart.ai', 'www.lovart.ai'],
      creditApi: {
        url: null,
        method: 'GET'
      },
      creditPath: 'data.attr.usablePower',
      accountApi: {
        url: null,
        method: 'GET'
      },
      accountIdPath: 'data.userId',
      accountNamePath: null,
      backgroundMsgType: 'dreaminaStudio:dreaminaApi'
    }
  };

  /* --- 平台检测 --- */

  function detectPlatform() {
    for (const [key, cfg] of Object.entries(PLATFORM_CONFIGS)) {
      for (const h of cfg.hostnames) {
        if (hostname === h || hostname.endsWith('.' + h)) {
          return key;
        }
      }
    }
    return null;
  }

  function getConfig(platformId) {
    const cfg = PLATFORM_CONFIGS[platformId];
    if (!cfg) return null;
    if (cfg.id === 'lovart') {
      const origin = resolveLovartOrigin();
      cfg.creditApi.url = origin + '/api/www/lovart/member/account';
      cfg.accountApi.url = origin + '/api/www/lovart/member/account';
    }
    return cfg;
  }

  /* --- 网络拦截（通用） --- */

  let _capturedCredits = null;

  function startNetworkCapture() {
    if (window._dreaminaPlatformCaptureActive) return;
    window._dreaminaPlatformCaptureActive = true;

    const origFetch = window.fetch.bind(window);
    window.fetch = function () {
      const req0 = arguments[0];
      const url = typeof req0 === 'string' ? req0 : (req0 && typeof req0.url === 'string' ? req0.url : '');
      if (/credit|benefit|balance|resource|quota|user_credit|member.*account|usablePower/i.test(url)) {
        return origFetch.apply(this, arguments).then(resp => {
          const clone = resp.clone();
          clone.text().then(text => {
            try {
              const data = JSON.parse(text);
              const pts = extractCredits(data);
              if (pts !== null) _capturedCredits = pts;
            } catch {}
          });
          return resp;
        });
      }
      return origFetch.apply(this, arguments);
    };

    const origXHROpen = XMLHttpRequest.prototype.open;
    XMLHttpRequest.prototype.open = function (method, url) {
      if (url && /credit|benefit|balance|resource|quota|user_credit|member.*account|usablePower/i.test(url)) {
        this.addEventListener('load', function () {
          try {
            const data = JSON.parse(this.responseText);
            const pts = extractCredits(data);
            if (pts !== null) _capturedCredits = pts;
          } catch {}
        });
      }
      return origXHROpen.apply(this, arguments);
    };
  }

  function extractCredits(data) {
    if (!data || typeof data !== 'object') return null;
    const code = data.code ?? data.ret ?? data.status ?? data.error_code;
    if (code !== 0 && code !== '0' && code !== undefined && code !== null) return null;
    const d = data.data || data.result || data;
    if (!d || typeof d !== 'object') return null;

    // 优先检查 credits_detail 结构，确保 vip_credit 与 residual_credits 一致
    try {
      const vipCredits = d?.credits_detail?.vip_credits;
      if (Array.isArray(vipCredits) && vipCredits.length) {
        const item = vipCredits[0];
        const vip = asNonNegativeNumber(item?.vip_credit);
        const residual = asNonNegativeNumber(item?.residual_credits);
        if (vip !== null && residual !== null && vip === residual) return vip;
        if (vip !== null && residual !== null && vip !== residual) {
          console.warn('[PlatformCredits] vip_credit !== residual_credits, skip:', vip, residual);
        }
      }
    } catch {}

    if (typeof d.credit === 'number' && d.credit >= 0) return d.credit;
    if (typeof d.credits === 'number' && d.credits >= 0) return d.credits;
    if (typeof d.balance === 'number' && d.balance >= 0) return d.balance;
    if (typeof d.points === 'number' && d.points >= 0) return d.points;
    for (const key of Object.keys(d)) {
      if (/credit|point|balance|coin|power/i.test(key) && typeof d[key] === 'number' && d[key] >= 0 && d[key] < 10000000) {
        return d[key];
      }
    }
    const deep = findCreditsDeep(d, 0);
    if (deep !== null) return deep;
    return null;
  }

  function asNonNegativeNumber(v) {
    if (typeof v === 'number' && Number.isFinite(v) && v >= 0 && v < 10000000) return v;
    if (typeof v === 'string') {
      const n = Number(v.replace(/[,，\s]/g, ''));
      if (Number.isFinite(n) && n >= 0 && n < 10000000) return n;
    }
    return null;
  }

  function findCreditsDeep(node, depth) {
    if (!node || depth > 6) return null;
    if (Array.isArray(node)) {
      for (const item of node) {
        const v = findCreditsDeep(item, depth + 1);
        if (v !== null) return v;
      }
      return null;
    }
    if (typeof node !== 'object') return null;

    for (const [k, v] of Object.entries(node)) {
      if (/credit|point|balance|coin|power|quota|remain/i.test(k)) {
        const n = asNonNegativeNumber(v);
        if (n !== null) return n;
      }
    }
    for (const v of Object.values(node)) {
      const n = findCreditsDeep(v, depth + 1);
      if (n !== null) return n;
    }
    return null;
  }

  /* --- 路径取值 --- */

  function getByPath(obj, path) {
    if (!obj || !path) return null;
    const keys = path.split('.');
    let current = obj;
    for (const key of keys) {
      if (current === null || current === undefined) return null;
      current = current[key];
    }
    return current ?? null;
  }

  /* --- Auth Token（Lovart 需要） --- */

  function getPlatformAuthToken() {
    // Lovart: 从 cookie 取 usertoken
    const match = document.cookie.match(/(?:^|;\s*)usertoken=([^;]+)/);
    if (match) return match[1];
    // 再尝试 localStorage/sessionStorage
    try {
      const stored = localStorage.getItem('usertoken') || sessionStorage.getItem('usertoken');
      if (stored) return stored;
    } catch {}
    return null;
  }

  /* --- API 查询 --- */

  async function platformFetch(url, method, body, backgroundMsgType) {
    const headers = { 'Accept': 'application/json' };
    if (method === 'POST') headers['Content-Type'] = 'application/json';

    const authToken = getPlatformAuthToken();
    if (authToken) headers['token'] = authToken;

    const isSameOrigin = url.startsWith(window.location.origin);

    if (isSameOrigin) {
      try {
        console.log('[DS PlatformCredits] Same-origin fetch:', url);
        const resp = await fetch(url, { method, credentials: 'include', headers, body });
        console.log('[DS PlatformCredits] Response status:', resp.status);
        if (resp.ok) {
          const json = await resp.json();
          console.log('[DS PlatformCredits] Response data:', JSON.stringify(json).substring(0, 300));
          return json;
        }
        const errText = await resp.text().catch(() => '');
        console.log('[DS PlatformCredits] Same-origin failed, fallback to background. status=', resp.status, 'body=', errText.substring(0, 120));
      } catch (e) {
        console.log('[DS PlatformCredits] Same-origin fetch error, fallback to background:', e?.message || e);
      }
    }
    const resp = await sendBackgroundMessage({
      type: backgroundMsgType,
      url,
      method,
      headers,
      body
    });
    if (!resp?.ok || !resp?.data) return null;
    return resp.data;
  }

  async function fetchCreditsViaApi(cfg) {
    try {
      const data = await platformFetch(cfg.creditApi.url, cfg.creditApi.method, cfg.creditApi.body, cfg.backgroundMsgType);
      if (!data) return null;
      const credits = getByPath(data, cfg.creditPath);
      if (typeof credits === 'number' && credits >= 0) return credits;
      return extractCredits(data);
    } catch {}
    return null;
  }

  async function fetchAccountViaApi(cfg) {
    try {
      const data = await platformFetch(cfg.accountApi.url, cfg.accountApi.method, undefined, cfg.backgroundMsgType);
      if (!data) return null;
      const accountId = getByPath(data, cfg.accountIdPath);
      if (accountId === null || accountId === undefined) return null;
      return {
        accountId: String(accountId),
        accountName: cfg.accountNamePath ? getByPath(data, cfg.accountNamePath) : null
      };
    } catch {}
    return null;
  }

  /* --- 缓存 --- */

  async function getCachedCredits() {
    const stored = await chrome.storage.local.get(CREDITS_CACHE_KEY);
    return stored[CREDITS_CACHE_KEY] || {};
  }

  async function saveCachedCredits(platformId, credits, account) {
    const cache = await getCachedCredits();
    cache[platformId] = {
      credits,
      accountId: account?.accountId || cache[platformId]?.accountId || null,
      accountName: account?.accountName || cache[platformId]?.accountName || null,
      updatedAt: Date.now()
    };
    await chrome.storage.local.set({ [CREDITS_CACHE_KEY]: cache });
    return cache;
  }

  /* --- 上报 --- */

  async function tryReportCached() {
    const cache = await getCachedCredits();
    const entries = Object.entries(cache);
    if (!entries.length) return;

    for (const [platformId, entry] of entries) {
      if (!entry.credits && entry.credits !== 0) continue;
      try {
        await auth.apiCall('/api/credits/report', {
          method: 'POST',
          body: {
            credits: entry.credits,
            source: 'auto',
            platform: platformId,
            account_id: entry.accountId || null,
            dreamina_account: entry.accountId || null,
            dreamina_account_name: entry.accountName || null
          }
        });
      } catch {}
    }
  }

  async function hasAuth() {
    try {
      const stored = await chrome.storage.local.get('dreaminaStudioAuthV1');
      return !!(stored.dreaminaStudioAuthV1?.token);
    } catch {
      return false;
    }
  }

  /* --- 单次采集 --- */

  let _currentCfg = null;
  let _currentPlatformId = null;

  async function detectAndReport() {
    if (!_currentCfg || !_currentPlatformId) return null;

    let credits = _capturedCredits;
    if (credits !== null) {
      console.log('[DS PlatformCredits] Using captured credits:', credits);
      _capturedCredits = null;
    } else {
      console.log('[DS PlatformCredits] Fetching credits via API:', _currentCfg.creditApi.url);
      credits = await fetchCreditsViaApi(_currentCfg);
      console.log('[DS PlatformCredits] API credits result:', credits);
    }
    if (credits === null) {
      console.log('[DS PlatformCredits] No live credits, falling back to cache...');
      const cache = await getCachedCredits();
      const cached = cache[_currentPlatformId];
      if (cached && typeof cached.credits === 'number') {
        credits = cached.credits;
        console.log('[DS PlatformCredits] Using cached credits:', credits);
      }
    }
    if (credits === null) { console.log('[DS PlatformCredits] No credits found (live + cache)'); return null; }

    let account = null;
    try {
      account = await fetchAccountViaApi(_currentCfg);
    } catch {}

    await saveCachedCredits(_currentPlatformId, credits, account);

    const { state } = window.__DreaminaStudio;
    if (state) {
      state[_currentPlatformId + 'Account'] = account;
      EventBus.emit('credits:updated', { credits, platform: _currentPlatformId });
    }

    // 发回给 background 上报
    chrome.runtime.sendMessage({
      type: 'pointsDetected',
      platform: _currentPlatformId,
      platformName: _currentCfg.id,
      points: credits,
      source: 'alarm',
      timestamp: Date.now(),
      url: window.location.href,
      accountInfo: account
    }).catch(() => {});

    // 同时本地检查登录状态直接上报
    if (auth?.apiCall && (window.__DreaminaStudio.state?.auth?.token || await hasAuth())) {
      await tryReportCached();
    }

    return { credits, account };
  }

  /* --- 初始化 --- */

  let _started = false;

  async function init() {
    if (_started) return;
    _started = true;

    const platformId = detectPlatform();
    console.log('[DS PlatformCredits] init platformId:', platformId, 'hostname:', hostname);
    if (!platformId) return;

    const cfg = getConfig(platformId);
    console.log('[DS PlatformCredits] cfg:', cfg?.id, 'creditApi:', cfg?.creditApi?.url);
    if (!cfg) return;

    _currentPlatformId = platformId;
    _currentCfg = cfg;

    // 确保 state 引用在 auth 模块加载之后依然可用
    // 注：LibTV/Lovart 页面不加载 storage.js，auth.js 闭包中的 state 引用可能已失效
    // 因此这里用 try-catch 包裹，state.auth 通过 hasAuth() 直接读 storage 兜底
    if (!window.__DreaminaStudio.state) {
      window.__DreaminaStudio.state = {};
    }
    try {
      await auth.loadAuth();
    } catch {
      // auth 模块闭包中的 state 引用无效（在 storage.js 未加载的页面上）
      const stored = await chrome.storage.local.get('dreaminaStudioAuthV1');
      window.__DreaminaStudio.state.auth = stored.dreaminaStudioAuthV1 || null;
    }

    startNetworkCapture();

    // 首次立即采集
    await detectAndReport();
  }

  /* --- EventBus 监听 --- */

  EventBus.on('auth:login', async () => {
    await tryReportCached();
  });

  // 跨页面登录检测
  chrome.storage.onChanged.addListener(async (changes, area) => {
    if (area === 'local' && changes.dreaminaStudioAuthV1?.newValue?.token) {
      await auth.loadAuth();
      await tryReportCached();
    }
  });

  // 接收 background alarm 驱动检测
  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (message?.action === 'detectPoints') {
      detectAndReport().then(result => {
        sendResponse({ success: !!result, ...(result || {}) });
      }).catch(() => {
        sendResponse({ success: false });
      });
      return true;
    }
  });

  /* --- 由 shell.js 调用的入口（即梦专用） --- */

  function startSilentCreditsCapture() {
    init();
  }

  /* --- 自动启动 --- */
  init().catch(() => {});

  /* --- 导出 --- */

  window.__DreaminaStudio.platformCredits = {
    init,
    detectPlatform,
    detectAndReport,
    startSilentCreditsCapture,
    tryReportCached
  };
})();
