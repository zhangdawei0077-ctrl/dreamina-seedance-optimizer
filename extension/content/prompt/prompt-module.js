/* ===== Prompt Module — 优化/保存/清除/历史/词库 ===== */
window.__DreaminaStudio = window.__DreaminaStudio || {};

(function () {
  const { state, auth, storage, utils, EventBus } = window.__DreaminaStudio;
  const { OPTIMIZATION_TEMPLATES, renderTemplate } = window.__DreaminaStudio.promptTemplates;
  const { escapeHtml, formatTime, generateId, multiLineText, readEditableValue, readEditableValueClean, setEditableValue } = utils;
  const { mutateDatabase } = storage;
  const { MAX_CHAT_HISTORY, MAX_PROMPT_LIBRARY } = window.__DreaminaStudio.constants;

  /* --- 辅助 --- */

  function getPromptTitle(text) {
    const clean = multiLineText(text).split('\n').find(Boolean) || '未命名提示词';
    return clean.slice(0, 46);
  }

  /* --- 优化 --- */

  async function callOptimizer(templateId, originalPrompt, extraVars, onChunk) {
    const tmpl = OPTIMIZATION_TEMPLATES[templateId];
    if (!tmpl) throw new Error(`未找到优化模板：${templateId}`);

    const messages = tmpl.messages.map((m) => ({
      role: m.role,
      content: renderTemplate(m.content, { originalPrompt, ...(extraVars || {}) })
    }));

    const data = await auth.apiCall('/api/optimize', {
      method: 'POST',
      body: { messages, stream: false }
    });
    const result = multiLineText(data?.content);
    if (!result) throw new Error('优化结果为空。');
    if (onChunk) onChunk(result, result);
    return result;
  }

  async function handleOptimizePrompt() {
    const { setStatus, syncPromptPreview } = window.__DreaminaStudio.shell || {};
    const { syncPromptPreview: syncPreview } = window.__DreaminaStudio.shell || {};

    const promptText = multiLineText(readEditableValueClean ? readEditableValueClean(state.nativePromptInput) : readEditableValue(state.nativePromptInput));
    if (!promptText) {
      if (setStatus) setStatus('先在原生输入区里输入提示词。', 'warn');
      return;
    }

    const templateId = state.ui.root.querySelector('#dreaminaOptimizeTemplate')?.value || 'image-general-optimize';
    const streamEl = state.ui.root.querySelector('#dreaminaOptimizeStream');
    const optimizeBtn = state.ui.root.querySelector('#dreaminaOptimizeBtn');

    EventBus.emit('busy:change', { busy: true });
    if (optimizeBtn) {
      optimizeBtn.disabled = true;
      optimizeBtn.textContent = '优化中…';
    }
    try {
      if (streamEl) {
        streamEl.style.display = 'block';
        streamEl.textContent = '';
        streamEl.className = 'dreamina-studio-stream-output streaming';
      }

      const optimized = await callOptimizer(templateId, promptText, null, (token, full) => {
        if (streamEl) streamEl.textContent = full;
      });

      if (streamEl) {
        streamEl.className = 'dreamina-studio-stream-output done';
      }
      setEditableValue(state.nativePromptInput, optimized);

      state.lastOptimization = {
        originalPrompt: promptText,
        optimizedPrompt: optimized,
        templateId,
        timestamp: new Date().toISOString()
      };

      await mutateDatabase((data) => {
        data.chatHistory.unshift({
          id: generateId('chat'),
          createdAt: new Date().toISOString(),
          provider: 'doubao',
          sourcePrompt: promptText,
          finalPrompt: optimized,
          templateId
        });
        data.chatHistory = data.chatHistory.slice(0, MAX_CHAT_HISTORY);
      });

      if (syncPreview) syncPreview();
      if (setStatus) setStatus(`优化完成（${OPTIMIZATION_TEMPLATES[templateId]?.name || templateId}），结果已回写。`, 'ok');
      EventBus.emit('prompt:optimized', { original: promptText, optimized });
    } catch (error) {
      console.error(error);
      if (streamEl) {
        streamEl.className = 'dreamina-studio-stream-output';
        streamEl.textContent = `优化失败：${error.message}`;
      }
      if (setStatus) setStatus(`优化失败：${error.message}`, 'error');
    } finally {
      EventBus.emit('busy:change', { busy: false });
      if (optimizeBtn) {
        optimizeBtn.disabled = false;
        optimizeBtn.textContent = '优化';
      }
    }
  }

  /* --- 保存 --- */

  async function handleSavePrompt() {
    const { setStatus } = window.__DreaminaStudio.shell || {};
    const promptText = multiLineText(readEditableValueClean ? readEditableValueClean(state.nativePromptInput) : readEditableValue(state.nativePromptInput));
    if (!promptText) {
      if (setStatus) setStatus('当前没有可保存的提示词。', 'warn');
      return;
    }

    await mutateDatabase((data) => {
      data.promptLibrary.unshift({
        id: generateId('prompt'),
        title: getPromptTitle(promptText),
        text: promptText,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString()
      });
      data.promptLibrary = data.promptLibrary.slice(0, MAX_PROMPT_LIBRARY);
    });

    if (setStatus) setStatus('已把当前提示词存入提示词库。', 'ok');
    EventBus.emit('prompt:saved', {});
  }

  /* --- 清空 --- */

  function handleClearPrompt() {
    const { setStatus, syncPromptPreview } = window.__DreaminaStudio.shell || {};
    const { detectPromptInput } = window.__DreaminaStudio.inputDetection || {};

    if (!state.nativePromptInput || !document.contains(state.nativePromptInput)) {
      if (detectPromptInput) detectPromptInput();
      if (setStatus) setStatus('未检测到即梦输入框。', 'warn');
      return;
    }
    setEditableValue(state.nativePromptInput, '');
    if (syncPromptPreview) syncPromptPreview();
    if (setStatus) setStatus('已清空当前提示词。', 'ok');
  }

  /* --- 历史抽屉 --- */

  function renderHistoryDrawer() {
    const { setStatus, syncPromptPreview, openDrawer } = window.__DreaminaStudio.shell || {};
    state.ui.drawerEyebrow.textContent = '历史';
    state.ui.drawerTitle.textContent = '优化记录';
    state.ui.drawerBody.innerHTML = '<div class="dreamina-studio-empty">加载中…</div>';

    auth.apiCall('/api/prompts?limit=30')
      .then((data) => {
        if (!data?.prompts?.length) {
          state.ui.drawerBody.innerHTML = '<div class="dreamina-studio-empty">暂无优化记录。</div>';
          return;
        }
        state.ui.drawerBody.innerHTML = `
          <div class="dreamina-studio-list">
            ${data.prompts.map((item) => `
              <article class="dreamina-studio-list-card" data-prompt-id="${escapeHtml(String(item.id))}">
                <div style="display:flex;justify-content:space-between;align-items:center;">
                  <div>
                    <h3>${escapeHtml(OPTIMIZATION_TEMPLATES[item.template_id]?.name || item.template_id || '未知模板')}</h3>
                    <small>${escapeHtml(formatTime(item.created_at))} · ${escapeHtml(item.model || '')}</small>
                  </div>
                  <button class="dreamina-studio-ghost" data-history-delete="${escapeHtml(String(item.id))}" type="button" style="min-height:28px;font-size:11px;padding:0 8px;">删除</button>
                </div>
                <p><strong>原始：</strong>${escapeHtml((item.original_prompt || '').slice(0, 120))}${item.original_prompt?.length > 120 ? '…' : ''}</p>
                <p><strong>优化：</strong>${escapeHtml((item.optimized_prompt || '').slice(0, 120))}${item.optimized_prompt?.length > 120 ? '…' : ''}</p>
                <div class="dreamina-studio-button-row">
                  <button class="dreamina-studio-ghost" data-history-use="${escapeHtml(String(item.id))}" type="button">填入优化结果</button>
                </div>
              </article>
            `).join('')}
          </div>
        `;

        state.ui.drawerBody.querySelectorAll('[data-history-use]').forEach((btn) => {
          btn.addEventListener('click', async () => {
            try {
              const detail = await auth.apiCall(`/api/prompts/${btn.dataset.historyUse}`);
              if (detail?.prompt?.optimized_prompt && state.nativePromptInput) {
                setEditableValue(state.nativePromptInput, detail.prompt.optimized_prompt);
                if (syncPromptPreview) syncPromptPreview();
                if (openDrawer) openDrawer('');
              }
            } catch (error) {
              if (setStatus) setStatus(`加载失败：${error.message}`, 'error');
            }
          });
        });

        state.ui.drawerBody.querySelectorAll('[data-history-delete]').forEach((btn) => {
          btn.addEventListener('click', async () => {
            try {
              await auth.apiCall(`/api/prompts/${btn.dataset.historyDelete}`, { method: 'DELETE' });
              renderHistoryDrawer();
            } catch (error) {
              if (setStatus) setStatus(`删除失败：${error.message}`, 'error');
            }
          });
        });
      })
      .catch((error) => {
        state.ui.drawerBody.innerHTML = `<div class="dreamina-studio-empty">加载失败：${escapeHtml(error.message)}</div>`;
      });
  }

  /* --- 词库抽屉 --- */

  function renderLibraryDrawer() {
    const { setStatus, syncPromptPreview, openDrawer } = window.__DreaminaStudio.shell || {};
    const records = (state.data.promptLibrary || [])
      .slice()
      .sort((a, b) => new Date(b.updatedAt || b.createdAt || 0) - new Date(a.updatedAt || a.createdAt || 0));

    state.ui.drawerEyebrow.textContent = '提示词库';
    state.ui.drawerTitle.textContent = '快速复用最近保存的提示词';
    state.ui.drawerBody.innerHTML = `
      <div class="dreamina-studio-list">
        ${records.length ? records.map((item) => `
          <article class="dreamina-studio-list-card">
            <div>
              <h3>${escapeHtml(item.title || getPromptTitle(item.text))}</h3>
              <small>${escapeHtml(formatTime(item.updatedAt || item.createdAt))}</small>
            </div>
            <p>${escapeHtml(item.text || '')}</p>
            <div class="dreamina-studio-button-row">
              <button class="dreamina-studio-primary" data-prompt-use="${escapeHtml(item.id)}" type="button">填入原生区</button>
              <button class="dreamina-studio-ghost" data-prompt-delete="${escapeHtml(item.id)}" type="button">删除</button>
            </div>
          </article>
        `).join('') : '<div class="dreamina-studio-empty">提示词库还是空的，先从工作台里存几条常用提示词。</div>'}
      </div>
    `;

    state.ui.drawerBody.querySelectorAll('[data-prompt-use]').forEach((button) => {
      button.addEventListener('click', () => {
        const target = state.data.promptLibrary.find((item) => item.id === button.dataset.promptUse);
        if (!target || !state.nativePromptInput) return;
        setEditableValue(state.nativePromptInput, target.text || '');
        if (syncPromptPreview) syncPromptPreview();
        if (setStatus) setStatus('已把提示词填回 Dreamina 原生输入区。', 'ok');
        if (openDrawer) openDrawer('');
      });
    });

    state.ui.drawerBody.querySelectorAll('[data-prompt-delete]').forEach((button) => {
      button.addEventListener('click', async () => {
        await mutateDatabase((data) => {
          data.promptLibrary = data.promptLibrary.filter((item) => item.id !== button.dataset.promptDelete);
        });
        renderLibraryDrawer();
        if (setStatus) setStatus('已删除这条提示词。', 'ok');
      });
    });
  }

  /* --- 填充模板 select --- */

  function populateTemplateSelect() {
    const select = state.ui.root.querySelector('#dreaminaOptimizeTemplate');
    if (!select) return;
    select.innerHTML = Object.values(OPTIMIZATION_TEMPLATES).map(t =>
      `<option value="${escapeHtml(t.id)}">${escapeHtml(t.name)}</option>`
    ).join('');
  }

  /* --- 初始化 --- */

  function init(rootEl) {
    populateTemplateSelect();

    rootEl.querySelector('#dreaminaOptimizeBtn')?.addEventListener('click', handleOptimizePrompt);
    rootEl.querySelector('#dreaminaSaveBtn')?.addEventListener('click', handleSavePrompt);
    rootEl.querySelector('#dreaminaClearBtn')?.addEventListener('click', handleClearPrompt);
  }

  /* --- 导出 --- */

  window.__DreaminaStudio.prompt = {
    init,
    handleOptimizePrompt,
    handleSavePrompt,
    handleClearPrompt,
    renderHistoryDrawer,
    renderLibraryDrawer,
    populateTemplateSelect,
    callOptimizer
  };
})();
