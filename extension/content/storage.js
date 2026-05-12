/* ===== Storage — 数据库 CRUD + 全局状态 ===== */
window.__DreaminaStudio = window.__DreaminaStudio || {};

(function () {
  const { constants, utils, EventBus } = window.__DreaminaStudio;
  const { STORAGE_KEY, MAX_CHAT_HISTORY, MAX_PROMPT_LIBRARY } = constants;
  const { normalizeText } = utils;

  /* --- 全局状态 --- */

  const state = {
    open: true,
    activeDrawer: '',
    data: null,
    nativePromptInput: null,
    refreshTimer: 0,
    observer: null,
    busy: false,
    bindBackoff: 0,
    mirrorDebounceTimer: 0,
    auth: null,
    _submitting: false,
    lastOptimization: null,
    dreaminaAccount: null,
    status: {
      tone: 'ok',
      text: '正在检测即梦输入框…'
    },
    ui: {}
  };

  /* --- 数据库操作 --- */

  function createDefaultData() {
    return {
      version: 2,
      promptLibrary: [],
      chatHistory: [],
      dockPosition: null
    };
  }

  function normalizeDatabase(raw) {
    const base = createDefaultData();
    const data = raw && typeof raw === 'object' ? raw : {};
    return {
      ...base,
      ...data,
      promptLibrary: Array.isArray(data.promptLibrary) ? data.promptLibrary.slice(0, MAX_PROMPT_LIBRARY) : [],
      chatHistory: Array.isArray(data.chatHistory) ? data.chatHistory.slice(0, MAX_CHAT_HISTORY) : []
    };
  }

  async function getDatabase() {
    const stored = await chrome.storage.local.get(STORAGE_KEY);
    return normalizeDatabase(stored[STORAGE_KEY]);
  }

  async function persistDatabase() {
    state.data = normalizeDatabase(state.data);
    await chrome.storage.local.set({ [STORAGE_KEY]: state.data });
  }

  async function mutateDatabase(mutator) {
    state.data = normalizeDatabase(state.data || createDefaultData());
    mutator(state.data);
    await persistDatabase();
    EventBus.emit('data:changed');
  }

  /* --- 导出 --- */

  window.__DreaminaStudio.state = state;

  window.__DreaminaStudio.storage = {
    createDefaultData,
    normalizeDatabase,
    getDatabase,
    persistDatabase,
    mutateDatabase
  };
})();
