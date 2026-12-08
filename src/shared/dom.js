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

  /**
   * Enforce numeric/colon-only timestamp input with automatic formatting,
   * Enter-to-convert (never submits form), overflow correction, duration clamping,
   * paste cleanup, ArrowUp/ArrowDown +/-1s stepping, and short warning callbacks.
   */
  function bindTimeInput(input, options = {}) {
    if (!input || input.dataset.ytstampTimeBound === '1') return;
    input.dataset.ytstampTimeBound = '1';
    input.setAttribute('inputmode', 'numeric');
    input.setAttribute('maxlength', '8');

    const { getMaxSeconds, allowEmpty = false, onWarning, onChange } = options;
    const timeUtil = ns.time;
    if (!timeUtil) return;

    const ALLOWED_NAV_KEYS = new Set([
      'Backspace', 'Delete', 'Tab', 'Escape',
      'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'
    ]);

    function maxSec() {
      return typeof getMaxSeconds === 'function' ? Number(getMaxSeconds()) || 0 : 0;
    }

    function emitWarning(msg) {
      if (typeof onWarning === 'function') onWarning(msg);
    }

    function emitChange() {
      if (typeof onChange === 'function') onChange();
    }

    function commitFormat() {
      const raw = input.value.trim();
      if (!raw) {
        input.value = allowEmpty ? '' : '';
        emitChange();
        return;
      }

      const max = maxSec();
      const unclamped = timeUtil.coerceTimeSeconds(raw, 0);
      const res = timeUtil.coerceTimeSeconds(raw, max);
      if (!res) {
        input.value = allowEmpty ? '' : '';
        emitWarning('Invalid timestamp');
        emitChange();
        return;
      }

      input.value = res.formatted;
      if (max > 0 && unclamped && unclamped.seconds > Math.floor(max)) {
        emitWarning(`Max ${timeUtil.formatTime(max)}`);
      }
      emitChange();
    }

    input.addEventListener('keydown', (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;

      // Pressing Enter only converts/formats the field — never submits/adds the highlight
      if (e.key === 'Enter') {
        e.preventDefault();
        e.stopPropagation();
        commitFormat();
        return;
      }

      if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
        e.preventDefault();
        const current = timeUtil.coerceTimeSeconds(input.value, maxSec())?.seconds ?? 0;
        const delta = (e.key === 'ArrowUp' ? 1 : -1) * (e.shiftKey ? 10 : 1);
        const next = timeUtil.coerceTimeSeconds(Math.max(0, current + delta), maxSec());
        if (next) input.value = next.formatted;
        emitChange();
        return;
      }

      if (ALLOWED_NAV_KEYS.has(e.key)) return;
      if (/^\d$/.test(e.key)) return;

      if (e.key === ':') {
        const existingColons = (input.value.match(/:/g) || []).length;
        const selText = input.value.slice(input.selectionStart || 0, input.selectionEnd || 0);
        if (existingColons < 2 || selText.includes(':')) return;
        e.preventDefault();
        emitWarning('Format H:MM:SS');
        return;
      }

      // Block letters, spaces, and symbols with a short notice
      e.preventDefault();
      emitWarning('Numbers & ":" only');
    });

    input.addEventListener('paste', (e) => {
      const pasted = e.clipboardData?.getData('text');
      if (!pasted) return;
      e.preventDefault();
      const coerced = timeUtil.coerceTimeSeconds(pasted, maxSec());
      if (coerced) {
        input.value = coerced.formatted;
        if (/[^\d:\s]/.test(pasted.trim())) {
          emitWarning('Formatted timestamp');
        }
      } else {
        const cleaned = timeUtil.sanitizeTimeCharacters(pasted);
        input.value = cleaned;
        emitWarning('Numbers & ":" only');
      }
      emitChange();
    });

    input.addEventListener('input', () => {
      const prev = input.value;
      const cleaned = timeUtil.sanitizeTimeCharacters(prev);
      if (cleaned !== prev) {
        const pos = Math.max(0, (input.selectionStart || cleaned.length) - (prev.length - cleaned.length));
        input.value = cleaned;
        emitWarning('Numbers & ":" only');
        try {
          input.setSelectionRange(pos, pos);
        } catch (_) {}
      }
      emitChange();
    });

    input.addEventListener('blur', commitFormat);
  }

  ns.dom = {
    escapeHtml,
    isEditableTarget,
    copyText,
    downloadJson,
    bindDeleteConfirm,
    bindTimeInput
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = ns.dom;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
