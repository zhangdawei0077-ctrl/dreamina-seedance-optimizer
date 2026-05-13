/* ===== Credits Module - Dreamina DOM-only reporting ===== */
window.__DreaminaStudio = window.__DreaminaStudio || {};

(function () {
  const { state, auth, utils, EventBus } = window.__DreaminaStudio;
  const sendBackgroundMessage = utils?.sendBackgroundMessage;

  const CREDITS_CACHE_KEY = 'dreamina_credits_cache';
  let capturedCredits = null;

  function startNetworkCapture() {
    if (window._dreaminaCaptureActive) return;
    window._dreaminaCaptureActive = true;

    const fetchOrig = window.fetch.bind(window);
    window.fetch = function () {
      const req0 = arguments[0];
      const url = typeof req0 === 'string' ? req0 : (req0 && typeof req0.url === 'string' ? req0.url : '');
      if (/credit|benefit|balance|resource|quota|user_credit/i.test(url)) {
        return fetchOrig.apply(this, arguments).then((resp) => {
          const clone = resp.clone();
          clone.text().then((text) => {
            try {
              const data = JSON.parse(text);
              const points = extractCreditsFromResponse(data);
              if (points !== null) capturedCredits = points;
            } catch {}
          });
          return resp;
        });
      }
      return fetchOrig.apply(this, arguments);
    };

    const xhrOpenOrig = XMLHttpRequest.prototype.open;
    XMLHttpRequest.prototype.open = function (method, url) {
      if (url && /credit|benefit|balance|resource|quota|user_credit/i.test(url)) {
        this.addEventListener('load', function () {
          try {
            const data = JSON.parse(this.responseText);
            const points = extractCreditsFromResponse(data);
            if (points !== null) capturedCredits = points;
          } catch {}
        });
      }
      return xhrOpenOrig.apply(this, arguments);
    };
  }

  function asNonNegativeNumber(v) {
    if (typeof v === 'number' && Number.isFinite(v) && v >= 0 && v < 10000000) return v;
    if (typeof v === 'string') {
      const n = Number(v.replace(/[,\s]/g, ''));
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

  function extractCreditsDetailConsistent(d) {
    try {
      const vipCredits = d?.credits_detail?.vip_credits;
      if (!Array.isArray(vipCredits) || !vipCredits.length) return null;
      const item = vipCredits[0];
      const vip = asNonNegativeNumber(item?.vip_credit);
      const residual = asNonNegativeNumber(item?.residual_credits);
      if (vip === null || residual === null) return null;
      if (vip !== residual) {
        console.warn('[Credits] vip_credit !== residual_credits, skip:', vip, residual);
        return null;
      }
      return vip;
    } catch { return null; }
  }

  function extractCreditsFromResponse(data) {
    if (!data || typeof data !== 'object') return null;
    const code = data.code ?? data.ret ?? data.status ?? data.error_code;
    if (code !== 0 && code !== '0' && code !== undefined && code !== null) return null;

    const d = data.data || data.result || data;
    if (!d || typeof d !== 'object') return null;

    // 优先检查 credits_detail 结构，确保 vip_credit 与 residual_credits 一致
    const consistent = extractCreditsDetailConsistent(d);
    if (consistent !== null) return consistent;

    if (typeof d.credit === 'number' && d.credit >= 0) return d.credit;
    if (typeof d.credits === 'number' && d.credits >= 0) return d.credits;
    if (typeof d.balance === 'number' && d.balance >= 0) return d.balance;
    if (typeof d.points === 'number' && d.points >= 0) return d.points;

    for (const key of Object.keys(d)) {
      if (/credit|point|balance|coin|power/i.test(key) && typeof d[key] === 'number' && d[key] >= 0 && d[key] < 10000000) {
        return d[key];
      }
    }

    return findCreditsDeep(d, 0);
  }

  function parseCreditsText(text) {
    const t = String(text || '').trim().replace(/[,\s]/g, '');
    if (!t) return null;
    if (/k$/i.test(t)) return Math.round(parseFloat(t) * 1000);
    if (/w$/i.test(t)) return Math.round(parseFloat(t) * 10000);
    const num = parseInt(t, 10);
    return Number.isNaN(num) ? null : num;
  }

  function readCreditsFromDOM() {
    const selectors = [
      '.credit-amount-text-v9CQe9',
      '[class*="credit-amount-text"]',
      '[class*="credit-amount"]',
      '#SiderMenuCredit [class*="credit"]',
      '[class*="credit-display"] [class*="amount"]',
      '[class*="credit-display"] [class*="text"]'
    ];

    for (const sel of selectors) {
      const el = document.querySelector(sel);
      if (!el) continue;
      const n = parseCreditsText(el.textContent);
      if (n !== null && n >= 0 && n < 10000000) return n;
    }

    const allCreditEls = document.querySelectorAll('[class*="credit"]');
    for (const el of allCreditEls) {
      if (el.children.length > 3) continue;
      const n = parseCreditsText(el.textContent);
      if (n !== null && n >= 0 && n < 10000000 && String(el.textContent || '').trim().length < 16) return n;
    }

    return null;
  }

  async function fetchDreaminaCreditsViaScript() {
    if (!sendBackgroundMessage) return null;
    try {
      const resp = await sendBackgroundMessage({
        type: 'dreaminaStudio:dreaminaApi',
        url: 'https://dreamina.capcut.com/commerce/v1/benefits/user_credit',
        method: 'POST',
        body: JSON.stringify({})
      });
      if (!resp?.ok || !resp?.data) return null;
      return extractCreditsFromResponse(resp.data);
    } catch {
      return null;
    }
  }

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
    // Dreamina DOM-only mode: keep cache local, no source=cache backfill.
    return;
  }

  async function pollCredits() {
    try {
      let credits = capturedCredits;
      if (credits !== null) {
        capturedCredits = null;
      } else {
        credits = readCreditsFromDOM();
      }

      if (credits === null) {
        credits = await fetchDreaminaCreditsViaScript();
      }
      if (credits === null) return null;

      if (!state.dreaminaAccount) {
        state.dreaminaAccount = await fetchDreaminaAccount();
      }

      EventBus.emit('credits:updated', { credits, platform: 'dreamina' });

      if (state.auth?.token) {
        await auth.apiCall('/api/credits/report', {
          method: 'POST',
          body: {
            credits,
            source: 'dom',
            dreamina_account: state.dreaminaAccount?.accountId || null,
            dreamina_account_name: state.dreaminaAccount?.accountName || null
          }
        });
      } else {
        await cacheCreditsLocally(credits);
      }

      return { credits, account: state.dreaminaAccount };
    } catch {
      return null;
    }
  }

  function startCreditsPolling() {
    startNetworkCapture();
    pollCredits();

    let retries = 0;
    const retryTimer = setInterval(() => {
      retries += 1;
      const valEl = state.ui.root?.querySelector('#dreaminaCreditsValue');
      if (valEl && valEl.textContent === '--') {
        pollCredits();
      }
      if (retries >= 5 || (valEl && valEl.textContent !== '--')) {
        clearInterval(retryTimer);
      }
    }, 3000);
  }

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

  function init(rootEl) {
    rootEl.querySelector('#dreaminaCreditsRefresh')?.addEventListener('click', handleManualRefresh);
    startCreditsPolling();
  }

  EventBus.on('submit:intercepted', () => {
    setTimeout(() => pollCredits(), 2000);
  });

  EventBus.on('auth:login', () => {
    pollCredits();
  });

  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (message?.action === 'detectPoints') {
      pollCredits().then((result) => {
        sendResponse({ success: !!result, ...(result || {}) });
      }).catch(() => {
        sendResponse({ success: false });
      });
      return true;
    }
    return undefined;
  });

  window.__DreaminaStudio.credits = {
    init,
    pollCredits,
    startCreditsPolling,
    readCreditsFromDOM,
    handleManualRefresh,
    flushCachedCredits
  };
})();