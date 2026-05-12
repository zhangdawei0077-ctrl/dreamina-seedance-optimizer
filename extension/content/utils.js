/* ===== Utils — 纯工具函数 + 常量 ===== */
window.__DreaminaStudio = window.__DreaminaStudio || {};

(function () {
  const STORAGE_KEY = 'dreaminaStudioDataV1';
  const AUTH_KEY = 'dreaminaStudioAuthV1';
  const DEFAULT_API_BASE = 'http://localhost:3001/dreamina';
  const API_BASE_STORAGE_KEY = 'dreamina_api_base';
  let _apiBase = null;

  async function getApiBase() {
    if (_apiBase) return _apiBase;
    try {
      const stored = await chrome.storage.local.get(API_BASE_STORAGE_KEY);
      _apiBase = stored[API_BASE_STORAGE_KEY] || DEFAULT_API_BASE;
    } catch {
      _apiBase = DEFAULT_API_BASE;
    }
    return _apiBase;
  }
  const VERSION = '0.2.0';
  const TARGET_MODEL = 'Dreamina Seedance 2.0';
  const DOCK_ID = 'dreamina-studio-root';
  const APP_SHELL_ATTR = 'data-dreamina-studio-shell';
  const WAIT_SHORT_MS = 220;
  const WAIT_MEDIUM_MS = 420;
  const MAX_CHAT_HISTORY = 60;
  const MAX_PROMPT_LIBRARY = 300;
  const INPUT_HINT_RE = /(prompt|describe|idea|script|textbox|message|reference|upload|输入|想法|剧本|参考|描述)/i;
  const MODEL_HINT_RE = /(seedance|dreamina seedance|模型|model)/i;
  const REFERENCE_HINT_RE = /(reference|upload|attach|image|video|参考|素材|上传|全能|omni)/i;

  /* --- 文本工具 --- */

  function sleep(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
  }

  function normalizeText(value) {
    return String(value || '').replace(/\s+/g, ' ').trim();
  }

  function multiLineText(value) {
    return String(value || '').replace(/\r\n/g, '\n').trim();
  }

  function escapeHtml(value) {
    return String(value || '')
      .replaceAll('&', '&amp;')
      .replaceAll('<', '&lt;')
      .replaceAll('>', '&gt;')
      .replaceAll('"', '&quot;')
      .replaceAll("'", '&#39;');
  }

  function generateId(prefix) {
    return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  }

  function formatTime(value) {
    if (!value) return '';
    try {
      return new Date(value).toLocaleString('zh-CN', {
        hour12: false,
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit'
      });
    } catch {
      return value;
    }
  }

  /* --- DOM 工具 --- */

  function nodeText(node) {
    const chunks = [
      node?.innerText,
      node?.textContent,
      node?.getAttribute?.('aria-label'),
      node?.getAttribute?.('title'),
      node?.getAttribute?.('placeholder'),
      node?.getAttribute?.('data-placeholder'),
      node?.getAttribute?.('name'),
      node?.getAttribute?.('value')
    ];
    return normalizeText(chunks.filter(Boolean).join(' '));
  }

  function isVisibleLike(node) {
    if (!node || !document.contains(node)) return false;
    const rect = node.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return false;
    if (rect.bottom < -120 || rect.top > window.innerHeight + 120) return false;
    const style = window.getComputedStyle(node);
    if (style.display === 'none' || style.visibility === 'hidden') return false;
    if (Number(style.opacity || '1') === 0) return false;
    return true;
  }

  function visibilityScore(node) {
    if (!isVisibleLike(node)) return -9999;
    const rect = node.getBoundingClientRect();
    let score = Math.min(rect.width, 960) + Math.min(rect.height, 480);
    if (rect.top > window.innerHeight * 0.45) score += 180;
    if (rect.width > 420) score += 140;
    if (rect.height > 56) score += 80;
    return score;
  }

  function readEditableValue(node) {
    if (!node) return '';
    if ('value' in node && typeof node.value === 'string') return node.value;
    return multiLineText(node.innerText || node.textContent || '');
  }

  function readEditableValueClean(node) {
    if (!node) return '';
    if ('value' in node && typeof node.value === 'string') return node.value;
    var imageCounter = 0;
    var result = '';
    var seenImageUrls = {};
    function walk(el) {
      for (var i = 0; i < el.childNodes.length; i++) {
        var child = el.childNodes[i];
        if (child.nodeType === 3) {
          result += child.textContent || '';
        } else if (child.nodeType === 1) {
          if (/(?:^|\s)node-reference-mention-tag(?:\s|$)/.test(' ' + (child.className || '') + ' ')) {
            var imgEl = child.querySelector('img[src^="blob:"]');
            var blobUrl = imgEl ? imgEl.getAttribute('src') : null;
            if (blobUrl && seenImageUrls[blobUrl] !== undefined) {
              result += '@图片' + seenImageUrls[blobUrl] + ' ';
            } else {
              imageCounter++;
              if (blobUrl) seenImageUrls[blobUrl] = imageCounter;
              result += '@图片' + imageCounter + ' ';
            }
            continue;
          }
          walk(child);
        }
      }
    }
    walk(node);
    return multiLineText(result);
  }

  function setTextareaValue(node, text) {
    const proto = Object.getPrototypeOf(node);
    const descriptor = Object.getOwnPropertyDescriptor(proto, 'value');
    if (descriptor?.set) descriptor.set.call(node, text);
    else node.value = text;
    node.dispatchEvent(new Event('input', { bubbles: true }));
    node.dispatchEvent(new Event('change', { bubbles: true }));
  }

  function setContentEditableValue(node, text) {
    node.focus();
    if (document.execCommand) {
      document.execCommand('selectAll', false, null);
      document.execCommand('insertText', false, text);
    } else {
      node.textContent = text;
    }
    node.dispatchEvent(new InputEvent('input', { bubbles: true, data: text, inputType: 'insertText' }));
    node.dispatchEvent(new Event('change', { bubbles: true }));
  }

  function setEditableValue(node, text) {
    if (!node) return false;
    if (node.tagName === 'TEXTAREA' || (node.tagName === 'INPUT' && /text|search|url|email/i.test(node.type || ''))) {
      setTextareaValue(node, text);
      return true;
    }
    if (node.isContentEditable || node.getAttribute('contenteditable') === 'true' || node.getAttribute('role') === 'textbox') {
      setContentEditableValue(node, text);
      return true;
    }
    return false;
  }

  /* --- 文件工具 --- */

  function readFileAsDataURL(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });
  }

  /* --- API 通信 --- */

  async function sendBackgroundMessage(message) {
    return chrome.runtime.sendMessage(message);
  }

  /* --- 导出 --- */

  window.__DreaminaStudio.utils = {
    normalizeText,
    multiLineText,
    escapeHtml,
    generateId,
    formatTime,
    sleep,
    nodeText,
    isVisibleLike,
    visibilityScore,
    readEditableValue,
    readEditableValueClean,
    setEditableValue,
    readFileAsDataURL,
    sendBackgroundMessage
  };

  window.__DreaminaStudio.constants = {
    STORAGE_KEY,
    AUTH_KEY,
    API_BASE,
    VERSION,
    TARGET_MODEL,
    DOCK_ID,
    APP_SHELL_ATTR,
    WAIT_SHORT_MS,
    WAIT_MEDIUM_MS,
    MAX_CHAT_HISTORY,
    MAX_PROMPT_LIBRARY,
    INPUT_HINT_RE,
    MODEL_HINT_RE,
    REFERENCE_HINT_RE
  };
})();
