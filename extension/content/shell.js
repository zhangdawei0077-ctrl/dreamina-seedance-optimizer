/* ===== Shell — Dock 容器 / 拖拽 / 缩放 / 认证面板 / 编排器 ===== */
window.__DreaminaStudio = window.__DreaminaStudio || {};

(function () {
  const { constants, state, utils, EventBus, auth, storage } = window.__DreaminaStudio;
  const { DOCK_ID, APP_SHELL_ATTR, TARGET_MODEL } = constants;
  const { normalizeText, escapeHtml } = utils;
  const { persistDatabase, getDatabase } = storage;
  const FORCE_BUBBLE_MODE = true;
  const LOGIN_PROMPT_ID = 'dreamina-studio-login-prompt';

  /* --- Dock 状态 --- */

  function applyDockState() {
    const root = state.ui.root;
    if (!root) return;
    if (root.classList.contains('dreamina-studio-bubble-mode')) return;
    root.classList.toggle('dreamina-studio-minimized', !state.open);
  }

  function getDefaultDockPosition() {
    const w = Math.round(window.innerWidth * 0.22);
    const h = Math.round(window.innerHeight * 1.0);
    return {
      top: Math.round((window.innerHeight - h) / 2),
      left: null,
      width: w,
      height: h
    };
  }

  function applyDockPosition(root, pos) {
    root.style.top = pos.top + 'px';
    if (pos.left != null) {
      root.style.left = pos.left + 'px';
      root.style.right = 'auto';
    } else {
      root.style.left = 'auto';
      root.style.right = '0';
    }
    root.style.width = pos.width + 'px';
    root.style.height = pos.height + 'px';
  }

  async function persistDockPosition() {
    const root = state.ui.root;
    if (!root) return;
    const rect = root.getBoundingClientRect();
    state.data.dockPosition = {
      top: Math.round(rect.top),
      left: Math.round(rect.left),
      width: Math.round(rect.width),
      height: Math.round(rect.height)
    };
    await persistDatabase();
  }

  /* --- 拖拽 --- */

  let _dragCleanup = null;

  function cleanupDrag() {
    if (_dragCleanup) {
      _dragCleanup();
      _dragCleanup = null;
    }
  }

  function initDrag(root) {
    cleanupDrag();
    const header = root.querySelector('.dreamina-studio-header');
    let isDragging = false;
    let startX, startY, startTop, startLeft;

    function onDown(e) {
      if (e.target.closest('button, input, select, a')) return;
      if (state._noDrag) return;
      isDragging = true;
      startX = e.clientX;
      startY = e.clientY;
      startTop = root.getBoundingClientRect().top;
      startLeft = root.getBoundingClientRect().left;
      e.preventDefault();
    }

    function onMove(e) {
      if (!isDragging) return;
      const dx = e.clientX - startX;
      const dy = e.clientY - startY;
      root.style.top = Math.max(0, Math.min(startTop + dy, window.innerHeight - 60)) + 'px';
      root.style.left = Math.max(0, Math.min(startLeft + dx, window.innerWidth - 100)) + 'px';
    }

    function onUp() {
      if (!isDragging) return;
      isDragging = false;
      persistDockPosition();
    }

    header.addEventListener('mousedown', onDown);
    document.addEventListener('mousemove', onMove);
    document.addEventListener('mouseup', onUp);
    _dragCleanup = () => {
      header.removeEventListener('mousedown', onDown);
      document.removeEventListener('mousemove', onMove);
      document.removeEventListener('mouseup', onUp);
    };
  }

  /* --- 缩放 --- */

  let _resizeCleanup = null;

  function cleanupResize() {
    if (_resizeCleanup) {
      _resizeCleanup();
      _resizeCleanup = null;
    }
  }

  function initResize(root) {
    cleanupResize();
    const handle = root.querySelector('.dreamina-studio-resize-handle');
    let isResizing = false;
    let startX, startY, startW, startH;

    function onDown(e) {
      if (state._noDrag) return;
      isResizing = true;
      startX = e.clientX;
      startY = e.clientY;
      startW = root.offsetWidth;
      startH = root.offsetHeight;
      e.preventDefault();
      e.stopPropagation();
    }

    function onMove(e) {
      if (!isResizing) return;
      root.style.width = Math.max(320, Math.min(startW + e.clientX - startX, window.innerWidth - 20)) + 'px';
      root.style.height = Math.max(200, Math.min(startH + e.clientY - startY, window.innerHeight - 20)) + 'px';
    }

    function onUp() {
      if (!isResizing) return;
      isResizing = false;
      persistDockPosition();
    }

    handle.addEventListener('mousedown', onDown);
    document.addEventListener('mousemove', onMove);
    document.addEventListener('mouseup', onUp);
    _resizeCleanup = () => {
      handle.removeEventListener('mousedown', onDown);
      document.removeEventListener('mousemove', onMove);
      document.removeEventListener('mouseup', onUp);
    };
  }

  /* --- 缓存 DOM 引用 --- */

  function cacheUIRefs(root) {
    state.ui.root = root;
    state.ui.statusPill = root.querySelector('#dreaminaStudioBindStatus');
    state.ui.footer = root.querySelector('#dreaminaStudioFooter');
    state.ui.drawer = root.querySelector('.dreamina-studio-drawer');
    state.ui.drawerEyebrow = root.querySelector('#drawerEyebrow');
    state.ui.drawerTitle = root.querySelector('#drawerTitle');
    state.ui.drawerBody = root.querySelector('#drawerBody');
  }

  /* --- 创建 Dock --- */

  function ensureDock() {
    let root = document.getElementById(DOCK_ID);
    if (root) {
      cacheUIRefs(root);
      return;
    }

    root = document.createElement('div');
    root.id = DOCK_ID;
    root.setAttribute(APP_SHELL_ATTR, 'true');

    const pos = state.data?.dockPosition || getDefaultDockPosition();
    applyDockPosition(root, pos);
    root.classList.toggle('dreamina-studio-minimized', !state.open);

    root.innerHTML = `
      <div class="dreamina-studio-shell">
        <header class="dreamina-studio-header">
          <div>
            <div class="dreamina-studio-eyebrow">Dreamina Studio</div>
            <h1>Seedance 2.0 Workbench</h1>
          </div>
          <div class="dreamina-studio-header-actions">
            <span id="dreaminaStudioUsername" style="font-size:12px;color:var(--dreamina-studio-muted);margin-right:4px"></span>
            <span id="dreaminaStudioBindStatus" class="dreamina-studio-badge dreamina-studio-status-ok">已绑定</span>
            <button id="dreaminaStudioLogout" class="dreamina-studio-ghost" type="button" title="退出登录" style="font-size:11px;padding:0 8px;min-height:26px;color:var(--dreamina-studio-error,#b63a3a)">退出</button>
            <button id="dreaminaStudioToggle" class="dreamina-studio-ghost" type="button" title="收起/展开">收起</button>
          </div>
        </header>

        <div class="dreamina-studio-toolbar">
          <div class="dreamina-studio-segmented">
            <button type="button" data-drawer="history">历史</button>
            <button type="button" data-drawer="library">提示词库</button>
            <button type="button" data-drawer="">关闭面板</button>
          </div>
          <div class="dreamina-studio-inline-actions">
            <button id="dreaminaOptimizeBtn" class="dreamina-studio-primary" type="button">优化</button>
            <button id="dreaminaUploadBtn" class="dreamina-studio-ghost" type="button">上传图片</button>
            <button id="dreaminaSaveBtn" class="dreamina-studio-ghost" type="button">保存</button>
            <button id="dreaminaClearBtn" class="dreamina-studio-ghost danger" type="button">清空</button>
          </div>
        </div>

        <input type="file" id="dreaminaFileInput" accept="image/*,video/*" multiple style="display:none" />

        <div class="dreamina-studio-workspace">
          <div class="dreamina-studio-main">
            <div class="dreamina-studio-native">
              <div class="dreamina-studio-section-head compact">
                <div>
                  <h3>原生提示词</h3>
                  <p class="dreamina-studio-subtitle">即梦页面输入框的实时镜像</p>
                </div>
              </div>
              <div class="dreamina-studio-native-host">
                <div id="dreaminaStudioPromptPreview" class="dreamina-studio-preview">正在检测即梦输入框…</div>
              </div>
            </div>

            <div class="dreamina-studio-card">
              <div class="dreamina-studio-section-head compact">
                <div>
                  <h3>优化工作区</h3>
                  <p class="dreamina-studio-subtitle">选择模板并优化提示词</p>
                </div>
              </div>
              <div class="dreamina-studio-field" style="margin-bottom:10px">
                <label>优化模板</label>
                <select id="dreaminaOptimizeTemplate" class="dreamina-studio-select"></select>
              </div>
              <div class="dreamina-studio-model-hints">
                <span class="dreamina-studio-badge dreamina-studio-badge-strong" style="font-size:11px">模型: ${escapeHtml(TARGET_MODEL)}</span>
              </div>
              <div id="dreaminaOptimizeStream" class="dreamina-studio-stream-output" style="display:none"></div>
            </div>
          </div>
        </div>

        <div class="dreamina-studio-drawer" data-open="false">
          <div class="dreamina-studio-drawer-head">
            <div>
              <div class="dreamina-studio-eyebrow" id="drawerEyebrow"></div>
              <h2 id="drawerTitle"></h2>
            </div>
            <button class="dreamina-studio-ghost" data-drawer="" type="button" style="min-height:28px;font-size:12px;padding:0 8px">关闭</button>
          </div>
          <div class="dreamina-studio-drawer-body" id="drawerBody"></div>
        </div>

        <div id="dreaminaStudioCreditsBar" style="padding:6px 14px;font-size:12px;color:var(--dreamina-studio-muted);display:flex;align-items:center;justify-content:space-between;border-top:1px solid var(--dreamina-studio-border,#e8e0d6)">
          <span>积分：<strong id="dreaminaCreditsValue" style="color:#c4a46e">--</strong></span>
          <button id="dreaminaCreditsRefresh" class="dreamina-studio-ghost" type="button" style="font-size:11px;padding:2px 10px;min-height:22px">刷新</button>
        </div>
        <footer class="dreamina-studio-footer" id="dreaminaStudioFooter">正在检测即梦输入框…</footer>
      </div>
      <div class="dreamina-studio-resize-handle"></div>
    `;

    document.body.appendChild(root);
    cacheUIRefs(root);
    initDrag(root);
    initResize(root);
    bindDockEvents(root);
  }

  /* --- 事件绑定 --- */

  function bindDockEvents(root) {
    root.querySelector('#dreaminaStudioToggle')?.addEventListener('click', () => {
      minimizeToBubble();
    });

    root.querySelector('#dreaminaStudioLogout')?.addEventListener('click', async () => {
      await auth.saveAuth(null);
      location.reload();
    });

    root.querySelectorAll('[data-drawer]').forEach((btn) => {
      btn.addEventListener('click', () => {
        openDrawer(btn.dataset.drawer || '');
      });
    });
  }

  function minimizeToBubble() {
    const root = state.ui.root;
    if (!root) return;
    state._savedDockRect = root.getBoundingClientRect();
    state._savedDockHTML = root.querySelector('.dreamina-studio-shell').innerHTML;
    renderMinimizedBubble();
  }

  function expandFromBubble() {
    if (FORCE_BUBBLE_MODE) return;
    const root = state.ui.root;
    if (!root) return;
    root.classList.remove('dreamina-studio-bubble-mode');
    root.style.position = '';
    root.style.width = '';
    root.style.height = '';
    root.style.top = '';
    root.style.right = '';
    root.style.left = '';
    root.style.transform = '';
    const shell = root.querySelector('.dreamina-studio-shell');
    if (shell && state._savedDockHTML) {
      shell.innerHTML = state._savedDockHTML;
    }
    cacheUIRefs(root);
    initDrag(root);
    initResize(root);
    bindDockEvents(root);
    if (state._savedDockRect) {
      applyDockPosition(root, {
        top: Math.round(state._savedDockRect.top),
        left: Math.round(state._savedDockRect.left),
        width: Math.round(state._savedDockRect.width),
        height: Math.round(state._savedDockRect.height)
      });
    }
    // 重新绑定模块事件
    const { init: initCredits } = window.__DreaminaStudio.credits || {};
    if (initCredits) initCredits(root);
    const { init: initPrompt } = window.__DreaminaStudio.prompt || {};
    if (initPrompt) initPrompt(root);
    const { init: initDownload } = window.__DreaminaStudio.download || {};
    if (initDownload) initDownload(root);
    renderStatus();
    const { detectPromptInput } = window.__DreaminaStudio.inputDetection || {};
    if (detectPromptInput) detectPromptInput().catch(() => {});
  }

  /* --- 状态栏 --- */

  function setBusy(flag) {
    state.busy = flag;
    state.ui.root.dataset.busy = flag ? 'true' : 'false';
  }

  function setStatus(text, tone = 'ok') {
    state.status = { text, tone };
    renderStatus();
  }

  function renderStatus() {
    if (!state.ui.statusPill) return;
    state.ui.statusPill.textContent = state.status.tone === 'ok' ? '已绑定' : state.status.tone === 'warn' ? '待处理' : '异常';
    var nameEl = state.ui.root?.querySelector('#dreaminaStudioUsername');
    if (nameEl) nameEl.textContent = state.auth?.user?.username || '';
    state.ui.statusPill.className = `dreamina-studio-badge dreamina-studio-status-${state.status.tone}`;
    state.ui.footer.textContent = state.status.text;
    state.ui.footer.className = `dreamina-studio-footer tone-${state.status.tone}`;
  }

  /* --- 提示词镜像 --- */

  function syncPromptPreview() {
    const { readEditableValue, readEditableValueClean, multiLineText } = utils;
    const previewEl = state.ui.root.querySelector('#dreaminaStudioPromptPreview');
    if (!previewEl) return;
    if (!state.nativePromptInput || !document.contains(state.nativePromptInput)) {
      previewEl.textContent = '未检测到即梦输入框。';
      return;
    }
    const text = multiLineText(readEditableValueClean ? readEditableValueClean(state.nativePromptInput) : readEditableValue(state.nativePromptInput));
    previewEl.textContent = text || '在即梦页面输入提示词后，这里会同步显示。';
  }

  /* --- 抽屉 --- */

  function openDrawer(name) {
    state.activeDrawer = name;
    state.ui.root.querySelectorAll('[data-drawer]').forEach((button) => {
      button.classList.toggle('active', button.dataset.drawer === name);
    });

    if (!name) {
      state.ui.drawer.dataset.open = 'false';
      state.ui.drawerBody.innerHTML = '';
      return;
    }

    state.ui.drawer.dataset.open = 'true';
    if (name === 'history') {
      const { renderHistoryDrawer } = window.__DreaminaStudio.prompt || {};
      if (renderHistoryDrawer) renderHistoryDrawer();
    }
    if (name === 'library') {
      const { renderLibraryDrawer } = window.__DreaminaStudio.prompt || {};
      if (renderLibraryDrawer) renderLibraryDrawer();
    }
  }

  function renderAll() {
    renderStatus();
    syncPromptPreview();
    if (state.activeDrawer) openDrawer(state.activeDrawer);
  }

  function removeLoginPrompt() {
    const existing = document.getElementById(LOGIN_PROMPT_ID);
    if (existing) existing.remove();
  }

  function requestOpenLoginPopup() {
    return chrome.runtime.sendMessage({ type: 'dreaminaStudio:openLoginPopup' }).catch(() => {});
  }

  function ensureLoginPrompt() {
    if (document.getElementById(LOGIN_PROMPT_ID)) return;

    const wrap = document.createElement('div');
    wrap.id = LOGIN_PROMPT_ID;
    wrap.style.cssText = [
      'position:fixed',
      'right:16px',
      'top:16px',
      'z-index:2147483647',
      'background:#fff',
      'border:1px solid #e6d8c1',
      'border-radius:12px',
      'box-shadow:0 8px 24px rgba(0,0,0,.14)',
      'padding:12px',
      'width:280px',
      'font-family:-apple-system,BlinkMacSystemFont,Segoe UI,Microsoft YaHei,sans-serif',
      'color:#2f2a23'
    ].join(';');

    wrap.innerHTML = `
      <div style="font-size:14px;font-weight:600;margin-bottom:6px;">请登录插件账号</div>
      <div style="font-size:12px;line-height:1.5;color:#6e6559;margin-bottom:10px;">请登录插件账号</div>
      <div style="display:flex;gap:8px;">
        <button id="dreaminaStudioLoginNowBtn" style="flex:1;min-height:30px;border:0;border-radius:8px;background:#c99b52;color:#fff;cursor:pointer;">立即登录</button>
        <button id="dreaminaStudioLoginCloseBtn" style="min-height:30px;border:1px solid #e4d8c5;border-radius:8px;background:#fff;color:#6e6559;cursor:pointer;">关闭</button>
      </div>
    `;
    document.body.appendChild(wrap);

    wrap.querySelector('#dreaminaStudioLoginNowBtn')?.addEventListener('click', () => {
      requestOpenLoginPopup();
    });
    wrap.querySelector('#dreaminaStudioLoginCloseBtn')?.addEventListener('click', () => {
      wrap.remove();
    });

    // 登录窗口由 background 统一控制，避免重复弹窗
  }

  /* --- 气泡模式 --- */

  function renderMinimizedBubble() {
    const root = state.ui.root;
    if (!root) return;

    const shell = root.querySelector('.dreamina-studio-shell');
    if (!shell) return;

    shell.innerHTML = '<div class="dreamina-studio-bubble" style="-webkit-app-region:no-drag;app-region:no-drag;user-select:none;"><span class="dreamina-studio-bubble-text">DS</span></div>';

    root.classList.add('dreamina-studio-bubble-mode');
    root.style.position = 'fixed';
    root.style.width = 'auto';
    root.style.height = 'auto';
    root.style.top = '50%';
    root.style.right = '-22px';
    root.style.left = 'auto';
    root.style.transform = 'translateY(-50%)';
    initBubbleDrag(root);
  }

  let _bubbleCleanup = null;

  function cleanupBubbleDrag() {
    if (_bubbleCleanup) {
      _bubbleCleanup();
      _bubbleCleanup = null;
    }
  }

  function initBubbleDrag(root) {
    cleanupBubbleDrag();
    const bubble = root.querySelector('.dreamina-studio-bubble');
    if (!bubble) return;

    let clickedBubble = false;
    let moved = false;
    let isDragging = false;
    let startX, startY, startTop, startLeft;

    function onMove(e) {
      if (!clickedBubble) return;
      const dx = e.clientX - startX;
      const dy = e.clientY - startY;
      if (Math.abs(dx) > 3 || Math.abs(dy) > 3) moved = true;
      if (!isDragging) return;
      root.style.top = Math.max(0, Math.min(startTop + dy, window.innerHeight - 60)) + 'px';
      root.style.left = Math.max(0, Math.min(startLeft + dx, window.innerWidth - 60)) + 'px';
    }

    function onUp() {
      if (!clickedBubble) return;
      clickedBubble = false;
      if (isDragging) {
        isDragging = false;
        state.data.dockPosition = {
          top: Math.round(root.getBoundingClientRect().top),
          left: Math.round(root.getBoundingClientRect().left),
          width: 44,
          height: 44
        };
        persistDatabase();
        return;
      }
      if (!moved) {
        if (!FORCE_BUBBLE_MODE) {
          cleanupBubbleDrag();
          expandFromBubble();
        }
      }
    }

    document.addEventListener('mousemove', onMove);
    document.addEventListener('mouseup', onUp);
    _bubbleCleanup = () => {
      document.removeEventListener('mousemove', onMove);
      document.removeEventListener('mouseup', onUp);
    };

    bubble.addEventListener('mousedown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      clickedBubble = true;
      moved = false;
      isDragging = false;
      startX = e.clientX;
      startY = e.clientY;
      startTop = root.getBoundingClientRect().top;
      startLeft = root.getBoundingClientRect().left;
    }, true);
  }

  /* --- EventBus 监听 --- */

  EventBus.on('status:change', (data) => setStatus(data.text, data.tone));
  EventBus.on('busy:change', (data) => setBusy(data.busy));
  EventBus.on('data:changed', () => renderAll());
  EventBus.on('credits:updated', (data) => {
    const valEl = state.ui.root?.querySelector('#dreaminaCreditsValue');
    if (valEl) valEl.textContent = data.credits;
  });

  /* --- 主入口 --- */

  async function init() {
    state.data = await getDatabase();
    await auth.loadAuth();

    // 积分静默采集：登录前即开始采集并缓存
    const { startSilentCreditsCapture } = window.__DreaminaStudio.platformCredits || {};
    if (startSilentCreditsCapture) startSilentCreditsCapture();

    let authenticated = false;
    try {
      authenticated = await auth.checkAuth();
    } catch {
      authenticated = false;
    }

    if (!authenticated) {
      ensureLoginPrompt();
      return;
    }

    removeLoginPrompt();

    ensureDock();
    applyDockState();
    if (FORCE_BUBBLE_MODE) {
      minimizeToBubble();
    }

    // 从服务器拉取积分显示在 dock 中（避免依赖页面 DOM 读取）
    auth.apiCall('/api/credits/platforms', { method: 'GET' }).then(data => {
      if (data?.ok && data.credits) {
        const valEl = state.ui.root?.querySelector('#dreaminaCreditsValue');
        if (valEl && data.credits.dreamina != null) {
          valEl.textContent = data.credits.dreamina;
        }
      }
    }).catch(() => {});

    const { startSubmitButtonObserver, interceptSubmitButtons, detectPromptInput } = window.__DreaminaStudio.inputDetection;
    startSubmitButtonObserver();
    interceptSubmitButtons();
    setInterval(() => { interceptSubmitButtons(); }, 2000);

    setInterval(() => {
      if (!state.open || state.busy) return;
      detectPromptInput().catch(() => {});
    }, 5000);

    // 初始化各模块
    const { init: initCredits } = window.__DreaminaStudio.credits || {};
    if (initCredits) initCredits(state.ui.root);

    const { init: initPrompt } = window.__DreaminaStudio.prompt || {};
    if (initPrompt) initPrompt(state.ui.root);

    const { init: initDownload } = window.__DreaminaStudio.download || {};
    if (initDownload) initDownload(state.ui.root);
  }

  init().catch((error) => {
    console.error(error);
    setStatus(`初始化失败：${error.message}`, 'error');
  });

  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (message?.type === 'dreaminaStudio:toggleDock') {
      const root = state.ui.root;
      if (FORCE_BUBBLE_MODE) {
        if (!root?.classList.contains('dreamina-studio-bubble-mode')) {
          minimizeToBubble();
        }
      } else {
        if (root?.classList.contains('dreamina-studio-bubble-mode')) {
          expandFromBubble();
        } else {
          minimizeToBubble();
        }
      }
      sendResponse({ ok: true });
    }
  });

  /* --- 导出 --- */

  chrome.storage.onChanged.addListener(async (changes, area) => {
    if (area === 'local' && changes.dreaminaStudioAuthV1 && !changes.dreaminaStudioAuthV1.newValue) {
      ensureLoginPrompt();
      const root = document.getElementById(DOCK_ID);
      if (root) root.remove();
    }
    if (area === 'local' && changes.dreaminaStudioAuthV1?.newValue?.token) {
      removeLoginPrompt();
      // 登录成功 → 触发缓存积分上报
      const { flushCachedCredits } = window.__DreaminaStudio.credits || {};
      if (flushCachedCredits) flushCachedCredits();
      const { tryReportCached } = window.__DreaminaStudio.platformCredits || {};
      if (tryReportCached) tryReportCached();
      // 如果Dock还未创建，重新初始化
      if (!document.getElementById(DOCK_ID)) {
        init();
      }
    }
  });

  window.__DreaminaStudio.shell = {
    applyDockState,
    getDefaultDockPosition,
    applyDockPosition,
    persistDockPosition,
    cacheUIRefs,
    ensureDock,
    setBusy,
    setStatus,
    renderStatus,
    syncPromptPreview,
    openDrawer,
    renderAll,
    renderMinimizedBubble,
    minimizeToBubble,
    expandFromBubble
  };
})();
