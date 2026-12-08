/* Pure DOM & browser interaction helpers */
(function (root) {
  'use strict';

  const ns = root.YTStamp = root.YTStamp || {};

  function escapeHtml(value) {
    return String(value ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function isEditableTarget(el) {
    if (!el) return false;
    const tag = el.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
    if (el.isContentEditable) return true;
    return Boolean(el.closest && el.closest('[contenteditable="true"]'));
  }

  async function copyText(text) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch (_) {
      return false;
    }
  }

  function downloadJson(data, filename) {
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  /**
   * Two-step inline delete confirmation (fullscreen-safe, avoids window.confirm).
   * First click switches button to "Sure?" for 3s; second click runs onConfirm().
   */
  function bindDeleteConfirm(button, onConfirm, confirmLabel = 'Sure?') {
    if (!button) return;
    let armed = false;
    let timer = null;
    const originalHtml = button.innerHTML;
    const originalTitle = button.getAttribute('title') || '';

    function reset() {
      armed = false;
      clearTimeout(timer);
      button.classList.remove('is-confirm-delete');
      button.innerHTML = originalHtml;
      if (originalTitle) button.setAttribute('title', originalTitle);
    }

    button.addEventListener('click', (e) => {
      e.stopPropagation();
      if (!armed) {
        armed = true;
        button.classList.add('is-confirm-delete');
        button.textContent = confirmLabel;
        button.setAttribute('title', 'Click again to confirm deletion');
        clearTimeout(timer);
        timer = setTimeout(reset, 3200);
        return;
      }
      reset();
      onConfirm();
    });
  }

  ns.dom = {
    escapeHtml,
    isEditableTarget,
    copyText,
    downloadJson,
    bindDeleteConfirm
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = ns.dom;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
