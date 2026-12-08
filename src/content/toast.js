/* YouTube-style bottom-left snackbar / toast notification */
(function (root) {
  'use strict';

  const ns = root.YTStamp = root.YTStamp || {};

  function createToast() {
    let toastEl = null;
    let hideTimer = null;

    function ensureMounted() {
      if (toastEl && document.body.contains(toastEl)) return toastEl;
      toastEl = document.createElement('div');
      toastEl.className = 'ytstamp-toast';
      toastEl.setAttribute('role', 'status');
      toastEl.setAttribute('aria-live', 'polite');
      toastEl.innerHTML =
        '<span class="ytstamp-toast__dot"></span>' +
        '<span class="ytstamp-toast__msg"></span>' +
        '<button type="button" class="ytstamp-toast__action" hidden></button>';
      document.body.appendChild(toastEl);
      return toastEl;
    }

    function hide() {
      if (toastEl) toastEl.classList.remove('is-visible');
    }

    function show(message, actionLabel, onAction) {
      const el = ensureMounted();
      const msgEl = el.querySelector('.ytstamp-toast__msg');
      const actionEl = el.querySelector('.ytstamp-toast__action');

      msgEl.textContent = message;
      if (actionLabel && typeof onAction === 'function') {
        actionEl.textContent = actionLabel;
        actionEl.hidden = false;
        actionEl.onclick = () => {
          hide();
          onAction();
        };
      } else {
        actionEl.hidden = true;
        actionEl.onclick = null;
      }

      el.classList.add('is-visible');
      clearTimeout(hideTimer);
      hideTimer = setTimeout(hide, 3400);
    }

    return { show, hide };
  }

  ns.createToast = createToast;
})(typeof globalThis !== 'undefined' ? globalThis : this);
