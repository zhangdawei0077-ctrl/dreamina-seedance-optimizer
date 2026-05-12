/* ===== Download Module — @引用图片捕获 / 上传文件到即梦 ===== */
window.__DreaminaStudio = window.__DreaminaStudio || {};

(function () {
  const { constants, utils, EventBus } = window.__DreaminaStudio;
  const { DOCK_ID } = constants;

  /* --- 提交时快照：从 prompt 的 @引用中提取图片 --- */

  async function captureReferenceImagesNow() {
    const images = [];
    const mentions = document.querySelectorAll('[class*="node-reference-mention-tag"]');
    for (const mention of mentions) {
      if (mention.closest('#' + DOCK_ID)) continue;
      const img = mention.querySelector('img[src^="blob:"]');
      if (!img) continue;
      try {
        const resp = await fetch(img.src);
        const blob = await resp.blob();
        const dataUrl = await new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(reader.result);
          reader.onerror = reject;
          reader.readAsDataURL(blob);
        });
        if (images.some(i => i.imageData === dataUrl)) continue;
        images.push({ referenceTag: '图片' + (images.length + 1), imageData: dataUrl, mimeType: blob.type || 'image/png' });
      } catch (e) {
        // 单张图片捕获失败不影响整体
      }
    }
    return images;
  }

  /* --- 上传文件到即梦原生输入框 --- */

  async function uploadFilesToDreamina(files) {
    const { setStatus } = window.__DreaminaStudio.shell || {};
    const { findReferenceInput } = window.__DreaminaStudio.inputDetection || {};
    const { detectPromptInput } = window.__DreaminaStudio.inputDetection || {};

    EventBus.emit('busy:change', { busy: true });
    try {
      if (detectPromptInput) await detectPromptInput();
      const input = findReferenceInput ? findReferenceInput() : null;
      if (input) {
        const transfer = new DataTransfer();
        for (const file of files) transfer.items.add(file);
        input.files = transfer.files;
        input.dispatchEvent(new Event('input', { bubbles: true }));
        input.dispatchEvent(new Event('change', { bubbles: true }));
      }
      if (setStatus) setStatus('已上传 ' + files.length + ' 张图片到即梦。', 'ok');
    } catch (error) {
      if (setStatus) setStatus('上传失败：' + error.message, 'error');
    } finally {
      EventBus.emit('busy:change', { busy: false });
    }
  }

  /* --- 初始化 --- */

  function init(rootEl) {
    const fileInput = rootEl.querySelector('#dreaminaFileInput');
    rootEl.querySelector('#dreaminaUploadBtn')?.addEventListener('click', () => {
      fileInput?.click();
    });
    fileInput?.addEventListener('change', (e) => {
      if (e.target.files?.length) {
        uploadFilesToDreamina(Array.from(e.target.files));
        e.target.value = '';
      }
    });
  }

  /* --- 从 MAIN world 请求所有上传图片 --- */

  function requestAllUploadedImages(timeout) {
    timeout = timeout || 2000;
    return new Promise(function(resolve) {
      var timer = setTimeout(function() {
        window.removeEventListener('message', handler);
        resolve([]);
      }, timeout);

      function handler(e) {
        if (e.data && e.data.source === 'dreamina-interceptor' && e.data.type === 'UPLOADED_IMAGES_RESPONSE') {
          clearTimeout(timer);
          window.removeEventListener('message', handler);
          resolve(e.data.payload || []);
        }
      }

      window.addEventListener('message', handler);
      window.postMessage({ source: 'dreamina-studio', type: 'REQUEST_UPLOADED_IMAGES' }, '*');
    });
  }

  /* --- 导出 --- */

  window.__DreaminaStudio.download = {
    init,
    captureReferenceImagesNow,
    uploadFilesToDreamina,
    requestAllUploadedImages
  };
})();
