/* ===== Credits Module - Dreamina DOM-only reporting ===== */
window.__DreaminaStudio = window.__DreaminaStudio || {};

(function () {
  const { state, auth, utils, EventBus } = window.__DreaminaStudio;
  const sendBackgroundMessage = utils?.sendBackgroundMessage;

  const CREDITS_CACHE_KEY = 'dreamina_credits_cache';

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

  async function pollCredits() {
    try {
      const credits = readCreditsFromDOM();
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
