/* ===== EventBus — 模块间发布/订阅通信 ===== */
window.__DreaminaStudio = window.__DreaminaStudio || {};

(function () {
  const listeners = {};

  window.__DreaminaStudio.EventBus = {
    on(event, handler) {
      (listeners[event] = listeners[event] || []).push(handler);
      return () => this.off(event, handler);
    },
    off(event, handler) {
      const arr = listeners[event];
      if (!arr) return;
      const idx = arr.indexOf(handler);
      if (idx !== -1) arr.splice(idx, 1);
    },
    emit(event, data) {
      (listeners[event] || []).forEach(fn => {
        try { fn(data); } catch (e) { console.error('[DS EventBus]', event, e); }
      });
    }
  };
})();
