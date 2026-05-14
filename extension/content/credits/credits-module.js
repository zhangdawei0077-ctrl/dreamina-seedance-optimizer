/* ===== Credits Module - Dreamina (网络拦截主力 + DOM备用) ===== */
window.__DreaminaStudio = window.__DreaminaStudio || {};

(function () {
  const { state, auth, utils, EventBus } = window.__DreaminaStudio;
  const sendBackgroundMessage = utils?.sendBackgroundMessage;

  const CREDITS_CACHE_KEY = 'dreamina_credits_cache';
  const DOM_POLL_INTERVAL_MS = 10 * 60 * 1000; // 备用轮询间隔 10 分钟
  const DOM_RETRY_COUNT = 3;                    // 每轮重试次数
  const DOM_RETRY_DELAY_MS = 3000;              // 重试间隔 3 秒

  // ==================== 公用：上报 ====================

  async function ensureAccount() {
    if (state.dreaminaAccount) return;
    state.dreaminaAccount = await fetchDreaminaAccount();
  }

  async function reportCredits(credits, source) {
    if (credits === null || credits === undefined) return;

    await ensureAccount();

    EventBus.emit('credits:updated', { credits, platform: 'dreamina' });

    if (state.auth?.token) {
      await auth.apiCall('/api/credits/report', {
        method: 'POST',
        body: {
          credits,
          source,
          dreamina_account: state.dreaminaAccount?.accountId || null,
          dreamina_account_name: state.dreaminaAccount?.accountName || null
        }
      });
    } else {
      await cacheCreditsLocally(credits);
    }
  }

  // ==================== 公用：账户信息 ====================

  async function fetchDreaminaAccount() {
    if (!sendBackgroundMessage) return null;
    try {
      const resp = await sendBackgroundMessage({
        type: 'dreaminaStudio:dreaminaApi',
        url: 'https://dreamina.capcut.com/passport/web/account/info/?aid=513641',
        method: 'GET'
      });
      if (!resp?.ok || !resp?.data?.data) return null;
      const d = resp.data.data;
      return {
        accountId: d.user_id_str || d.uid || null,
        accountName: d.connects?.[0]?.screen_name || d.screen_name || null
      };
    } catch {
      return null;
    }
  }

  async function cacheCreditsLocally(credits) {
    const stored = await chrome.storage.local.get(CREDITS_CACHE_KEY);
    const cache = stored[CREDITS_CACHE_KEY] || {};
    cache.dreamina = {
      credits,
      accountId: state.dreaminaAccount?.accountId || cache.dreamina?.accountId || null,
      accountName: state.dreaminaAccount?.accountName || cache.dreamina?.accountName || null,
      updatedAt: Date.now()
    };
    await chrome.storage.local.set({ [CREDITS_CACHE_KEY]: cache });
  }

  async function flushCachedCredits() {
    return;
  }

  // ==================== 方式① 主力：网络拦截 ====================

  function startNetworkIntercept() {
    if (window.__dreaminaInterceptActive) return;
    window.__dreaminaInterceptActive = true;

    const CREDIT_URL_RE = /\/commerce\/v1\/benefits\/user_credit(?:[/?#]|$)/;

    function extractResidualCredits(json) {
      if (!json || typeof json !== 'object') return null;
      const v1 = json?.data?.credits_detail?.vip_credits?.[0]?.residual_credits;
      if (typeof v1 === 'number') return v1;
      const v2 = json?.data?.credit?.vip_credit;
      if (typeof v2 === 'number') return v2;
      return null;
    }

    function parsePayload(raw) {
      if (!raw) return null;
      if (typeof raw === 'string') {
        try { return JSON.parse(raw); } catch { return null; }
      }
      if (typeof raw === 'object') {
        if (typeof raw.response === 'string') {
          try {
            const nested = JSON.parse(raw.response);
            return raw.data ? raw : { ...raw, data: nested };
          } catch { return raw; }
        }
        return raw;
      }
      return null;
    }

    // Hook fetch
    const _fetch = window.fetch;
    if (typeof _fetch === 'function') {
      window.fetch = async function (...args) {
        const reqUrl = typeof args[0] === 'string' ? args[0] : args[0]?.url || '';
        const res = await _fetch.apply(this, args);
        try {
          if (CREDIT_URL_RE.test(reqUrl)) {
            const json = parsePayload(await res.clone().json());
            const credits = extractResidualCredits(json);
            if (typeof credits === 'number') {
              console.log('[Credits] 网络拦截:', credits, '| source: intercept');
              reportCredits(credits, 'intercept');
            }
          }
        } catch (_) {}
        return res;
      };
    }

    // Hook XHR
    const _open = XMLHttpRequest.prototype.open;
    const _send = XMLHttpRequest.prototype.send;

    XMLHttpRequest.prototype.open = function (method, url, ...rest) {
      this.__credit_url = typeof url === 'string' ? url : '';
      return _open.call(this, method, url, ...rest);
    };

    XMLHttpRequest.prototype.send = function (...args) {
      this.addEventListener('load', function () {
        try {
          const reqUrl = this.__credit_url || '';
          if (!CREDIT_URL_RE.test(reqUrl)) return;
          const json = parsePayload(this.responseText);
          const credits = extractResidualCredits(json);
          if (typeof credits === 'number') {
            console.log('[Credits] XHR拦截:', credits, '| source: intercept');
            reportCredits(credits, 'intercept');
          }
        } catch (_) {}
      });
      return _send.apply(this, args);
    };
  }

  // ==================== 方式② 备用：容器 DOM 抓取 ====================

  function readCreditsFromDOM() {
    const container = document.querySelector('[class*="credit-amount-container"]');
    if (!container) return null;
    const textEl = container.querySelector('[class*="credit-amount-text"]');
    if (!textEl) return null;
    const raw = textEl.textContent.trim();
    const num = parseFloat(raw);
    if (isNaN(num)) return null;
    return Math.round(num * (raw.includes('K') ? 1000 : raw.includes('W') ? 10000 : 1));
  }

  let _domPollTimer = null;

  async function runDomCycle() {
    for (let i = 0; i < DOM_RETRY_COUNT; i++) {
      const credits = readCreditsFromDOM();
      if (credits !== null) {
        console.log('[Credits] DOM备用:', credits, '| 第' + (i + 1) + '次 | source: dom');
        await reportCredits(credits, 'dom');
        return;
      }
      if (i < DOM_RETRY_COUNT - 1) {
        await new Promise(r => setTimeout(r, DOM_RETRY_DELAY_MS));
      }
    }
  }

  function startDomPolling() {
    runDomCycle(); // 启动后先跑一轮
    _domPollTimer = setInterval(() => {
      runDomCycle();
    }, DOM_POLL_INTERVAL_MS);
  }

  // ==================== 入口 & 事件 ====================

  function init(rootEl) {
    rootEl.querySelector('#dreaminaCreditsRefresh')?.addEventListener('click', handleManualRefresh);

    startNetworkIntercept(); // 主力：网络拦截，积分API一调用就抓到
    startDomPolling();       // 备用：每10分钟，3次×3秒DOM抓取
  }

  // 手动刷新：立即跑一次DOM
  async function handleManualRefresh() {
    const valEl = state.ui.root?.querySelector('#dreaminaCreditsValue');
    if (!valEl) return;

    valEl.textContent = '检测中...';
    const credits = readCreditsFromDOM();

    if (credits !== null) {
      valEl.textContent = String(credits);
      if (state.auth?.token) {
        try {
          await auth.apiCall('/api/credits/report', { method: 'POST', body: { credits, source: 'dom' } });
        } catch {}
      } else {
        await cacheCreditsLocally(credits);
      }
      return;
    }
    valEl.textContent = '未检测到';
  }

  EventBus.on('submit:intercepted', () => {
    setTimeout(() => runDomCycle(), 2000);
  });

  EventBus.on('auth:login', () => {
    runDomCycle();
  });

  // background alarm 触发 → 跑一轮DOM
  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (message?.action === 'detectPoints') {
      (async () => {
        const credits = readCreditsFromDOM();
        if (credits !== null) {
          await reportCredits(credits, 'dom');
          sendResponse({ success: true, credits });
        } else {
          sendResponse({ success: false });
        }
      })();
      return true;
    }
    return undefined;
  });

  // 导出
  window.__DreaminaStudio.credits = {
    init,
    readCreditsFromDOM,
    handleManualRefresh,
    flushCachedCredits,
    runDomCycle
  };
})();
