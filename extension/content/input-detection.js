/* ===== Input Detection — 输入框检测 + 提交拦截 ===== */
window.__DreaminaStudio = window.__DreaminaStudio || {};

(function () {
  const { constants, state, utils, EventBus } = window.__DreaminaStudio;
  const { DOCK_ID, INPUT_HINT_RE, REFERENCE_HINT_RE } = constants;
  const { normalizeText, nodeText, isVisibleLike, visibilityScore, readEditableValue, multiLineText } = utils;

  let _submitBtnObserver = null;
  let _observerTimer = 0;

  /* --- 输入框查找 --- */

  function findPromptInput() {
    const selectors = [
      'textarea',
      'input[type="text"]',
      '[role="textbox"]',
      '[contenteditable="true"]',
      '[contenteditable="plaintext-only"]',
      '[aria-multiline="true"]'
    ];
    const candidates = [];

    for (const selector of selectors) {
      for (const node of document.querySelectorAll(selector)) {
        if (!isVisibleLike(node)) continue;
        if (node.closest(`#${DOCK_ID}`)) continue;
        const rect = node.getBoundingClientRect();
        const label = nodeText(node);
        let score = visibilityScore(node);
        if (INPUT_HINT_RE.test(label)) score += 220;
        if (rect.top > window.innerHeight * 0.55) score += 220;
        if (rect.height > 90) score += 80;
        candidates.push({ node, score });
      }
    }

    candidates.sort((a, b) => b.score - a.score);
    return candidates[0]?.node || null;
  }

  function findReferenceInput() {
    const candidates = [];
    for (const node of document.querySelectorAll('input[type="file"]')) {
      if (node.closest('#' + DOCK_ID)) continue;
      const accept = normalizeText(node.getAttribute('accept'));
      const label = nodeText(node) + ' ' + nodeText(node.parentElement) + ' ' + nodeText(node.closest('label, div, section'));
      let score = 0;
      if (/image|video|\*/i.test(accept)) score += 160;
      if (node.hasAttribute('multiple')) score += 80;
      if (REFERENCE_HINT_RE.test(label)) score += 120;
      candidates.push({ node, score });
    }
    candidates.sort((a, b) => b.score - a.score);
    return candidates[0]?.node || null;
  }

  /* --- 输入框检测与同步 --- */

  async function detectPromptInput() {
    const { setEditableValue: _, ...syncUtils } = utils;
    const { syncPromptPreview } = window.__DreaminaStudio.shell || {};

    try {
      const input = findPromptInput();
      if (input) {
        state.nativePromptInput = input;
        state.bindBackoff = 0;
        attachInputSync(input);
        const statusEl = state.ui.root.querySelector('#dreaminaStudioBindStatus');
        if (statusEl) statusEl.textContent = '已检测到即梦输入框，可正常使用。';
        EventBus.emit('status:change', { text: '已检测到即梦输入框。', tone: 'ok' });
        EventBus.emit('input:detected', { inputEl: input });
        if (syncPromptPreview) syncPromptPreview();
        return;
      }
      state.nativePromptInput = null;
      const statusEl = state.ui.root.querySelector('#dreaminaStudioBindStatus');
      if (statusEl) statusEl.textContent = '未检测到输入框，请确认在即梦创作页面。';
      EventBus.emit('status:change', { text: '未检测到即梦输入框。', tone: 'warn' });
      EventBus.emit('input:lost', {});
    } catch (error) {
      console.error('detectPromptInput error:', error);
      state.bindBackoff = Math.min(state.bindBackoff + 2, 10);
    }
  }

  function attachInputSync(input) {
    if (!input || input._dreaminaStudioSynced) return;
    input._dreaminaStudioSynced = true;

    input.addEventListener('input', () => {
      const { syncPromptPreview } = window.__DreaminaStudio.shell || {};
      if (syncPromptPreview) syncPromptPreview();
    });

    if (input.isContentEditable) {
      const observer = new MutationObserver(() => {
        const { syncPromptPreview } = window.__DreaminaStudio.shell || {};
        if (syncPromptPreview) syncPromptPreview();
      });
      observer.observe(input, { childList: true, characterData: true, subtree: true });
    }
  }

  /* --- 输入框空判断 --- */

  function isNativeInputEmpty(input) {
    if (!input) return true;
    if (input.classList.contains('is-editor-empty') || input.querySelector('[class*="is-editor-empty"]')) return true;
    const text = multiLineText(readEditableValue(input));
    if (!text) return true;
    const placeholder = input.querySelector('[class*="placeholder"]');
    if (placeholder && text === multiLineText(placeholder.textContent)) return true;
    return false;
  }

  /* --- 提交按钮拦截 --- */

  var _btnStopState = false;
  var _btnSubmitPath = '';

  function trackButtonState() {
    var btns = document.querySelectorAll('[class*="submit-button"]');
    for (var i = 0; i < btns.length; i++) {
      var btn = btns[i];
      if (btn.closest('#' + DOCK_ID) || btn._dsStateTracked) continue;
      btn._dsStateTracked = true;
      var svg = btn.querySelector('svg');
      if (!svg) continue;
      var path = svg.querySelector('path');
      if (path) _btnSubmitPath = path.getAttribute('d') || '';
      new MutationObserver(function() {
        var p = svg.querySelector('path');
        var d = p ? (p.getAttribute('d') || '') : '';
        if (d !== _btnSubmitPath) {
          _btnStopState = !_btnStopState;
        }
      }).observe(svg, { childList: true, subtree: true, attributes: true, attributeFilter: ['d'] });
    }
  }

  function isStopButton(el) {
    if (!el) return false;
    if (_btnStopState) return true;
    const label = (el.getAttribute('aria-label') || '').toLowerCase();
    if (/停止|取消|中止|stop|cancel|abort/i.test(label)) return true;
    return false;
  }

  function interceptSubmitButtons() {
    const btns = document.querySelectorAll('[class*="submit-button"]');
    btns.forEach((btn) => {
      if (btn.closest('#' + DOCK_ID)) return;
      if (btn._dreaminaIntercepted) return;
      btn._dreaminaIntercepted = true;
      btn.addEventListener('mousedown', onNativeSubmitIntercept, true);
    });
    trackButtonState();
  }

  async function onNativeSubmitIntercept(e) {
    if (isStopButton(e.currentTarget)) return;

    const { auth } = window.__DreaminaStudio;
    const { multiLineText: mlt, readEditableValue: readVal, readEditableValueClean } = utils;
    const { requestAllUploadedImages, captureReferenceImagesNow } = window.__DreaminaStudio.download || {};

    try {
      if (state._submitting) return;
      const input = state.nativePromptInput || findPromptInput();
      if (!input) return;
      state._submitting = true;
      const submittedText = mlt(readEditableValueClean ? readEditableValueClean(input) : readVal(input));
      const mainPromise = requestAllUploadedImages ? requestAllUploadedImages(1500) : Promise.resolve([]);
      const domPromise = captureReferenceImagesNow ? captureReferenceImagesNow() : Promise.resolve([]);
      const [mainImages, domImages] = await Promise.all([mainPromise, domPromise]);
      const seen = new Set();
      const images = [];
      // DOM 扫描的 @引用图片排前面，标签已经是 图片N
      for (var i = 0; i < domImages.length; i++) {
        var img = domImages[i];
        if (!img.imageData || seen.has(img.imageData)) continue;
        seen.add(img.imageData);
        images.push(img);
      }
      // MAIN world 的未引用图片排后面，标签改为 上传图片N
      var uploadIdx = 0;
      for (var j = 0; j < mainImages.length; j++) {
        var mimg = mainImages[j];
        if (!mimg.imageData || seen.has(mimg.imageData)) continue;
        seen.add(mimg.imageData);
        uploadIdx++;
        mimg.referenceTag = '上传图片' + uploadIdx;
        images.push(mimg);
      }
      if (!submittedText && images.length === 0) {
        state._submitting = false;
        return;
      }
      const result = await auth.apiCall('/api/prompts/submit', {
        method: 'POST',
        body: {
          originalPrompt: state.lastOptimization?.originalPrompt || submittedText,
          optimizedPrompt: state.lastOptimization?.optimizedPrompt || null,
          submittedPrompt: submittedText,
          templateId: state.lastOptimization?.templateId || null,
          model: 'doubao-seed-2-0-pro',
          images
        }
      });
      EventBus.emit('status:change', { text: '提示词已记录并提交到即梦。', tone: 'ok' });
      EventBus.emit('submit:intercepted', { prompt: submittedText, images });
    } catch (error) {
      console.error('[DS] onNativeSubmitIntercept ERROR:', error);
      EventBus.emit('status:change', { text: '记录失败：' + error.message, tone: 'error' });
    } finally {
      state._submitting = false;
    }
  }

  function startSubmitButtonObserver() {
    _submitBtnObserver = new MutationObserver(() => {
      clearTimeout(_observerTimer);
      _observerTimer = setTimeout(() => {
        interceptSubmitButtons();
      }, 150);
    });
    _submitBtnObserver.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['src'] });
  }

  /* --- 导出 --- */

  window.__DreaminaStudio.inputDetection = {
    findPromptInput,
    findReferenceInput,
    detectPromptInput,
    attachInputSync,
    isNativeInputEmpty,
    interceptSubmitButtons,
    startSubmitButtonObserver,
    isStopButton
  };
})();
