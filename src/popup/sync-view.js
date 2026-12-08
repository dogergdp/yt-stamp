/* Popup — "Sync" (Cloudflare Workers + D1) view controller */
(function (root) {
  'use strict';

  const ns = root.YTStamp = root.YTStamp || {};
  const { MESSAGES } = ns.constants;
  const api = ns.browserApi;

  function formatRelativeTime(timestamp) {
    if (!timestamp) return 'Never synced';
    const diffSec = Math.max(0, Math.floor((Date.now() - timestamp) / 1000));
    if (diffSec < 15) return 'Just now';
    if (diffSec < 60) return `${diffSec}s ago`;
    const mins = Math.floor(diffSec / 60);
    if (mins < 60) return `${mins}m ago`;
    const hrs = Math.floor(mins / 60);
    if (hrs < 24) return `${hrs}h ago`;
    const days = Math.floor(hrs / 24);
    return `${days}d ago`;
  }

  function createSyncView({ getState, onRefreshStorage, onNotify }) {
    let busy = false;

    const els = {
      statusDot: document.getElementById('syncTabDot'),
      statusCard: document.getElementById('syncStatusCard'),
      statusTitle: document.getElementById('syncStatusTitle'),
      statusSub: document.getElementById('syncStatusSub'),
      errorBanner: document.getElementById('syncErrorBanner'),
      connectedActions: document.getElementById('syncConnectedActions'),
      syncNowBtn: document.getElementById('syncNowBtn'),
      fullRestoreBtn: document.getElementById('fullRestoreBtn'),
      disconnectBtn: document.getElementById('disconnectBtn'),
      form: document.getElementById('syncForm'),
      endpointInput: document.getElementById('syncEndpointInput'),
      tokenInput: document.getElementById('syncTokenInput'),
      toggleTokenBtn: document.getElementById('toggleTokenBtn'),
      connectBtn: document.getElementById('syncConnectBtn')
    };

    function setBusy(nextBusy, label) {
      busy = nextBusy;
      els.connectBtn.disabled = nextBusy;
      els.syncNowBtn.disabled = nextBusy;
      els.fullRestoreBtn.disabled = nextBusy;
      els.disconnectBtn.disabled = nextBusy;
      if (label) {
        els.connectBtn.textContent = label;
      } else {
        const { syncConfig } = getState();
        els.connectBtn.textContent = syncConfig?.enabled ? 'Update & Sync' : 'Connect & Sync';
      }
    }

    function render() {
      const { syncConfig, pendingQueueCount } = getState();
      const connected = Boolean(syncConfig?.enabled && syncConfig?.endpoint);
      const hasError = Boolean(syncConfig?.lastError);

      els.statusDot.classList.toggle('is-connected', connected && !hasError);
      els.statusDot.classList.toggle('is-error', connected && hasError);
      els.statusCard.classList.toggle('is-connected', connected);

      if (connected) {
        const pendingSuffix = pendingQueueCount > 0 ? ` · ${pendingQueueCount} pending` : '';
        els.statusTitle.textContent = 'Cloudflare D1 connected';
        els.statusSub.textContent = `Last synced: ${formatRelativeTime(syncConfig.lastSyncedAt)}${pendingSuffix}`;
      } else {
        els.statusTitle.textContent = 'Local storage only';
        els.statusSub.textContent = 'Connect your Cloudflare Worker to sync across Chrome & Firefox';
      }

      if (hasError) {
        els.errorBanner.textContent = `Sync notice: ${syncConfig.lastError}`;
        els.errorBanner.hidden = false;
      } else {
        els.errorBanner.hidden = true;
      }

      els.connectedActions.hidden = !connected;

      if (document.activeElement !== els.endpointInput && syncConfig?.endpoint) {
        els.endpointInput.value = syncConfig.endpoint;
      }
      if (document.activeElement !== els.tokenInput && syncConfig?.token) {
        els.tokenInput.value = syncConfig.token;
      }

      if (!busy) {
        els.connectBtn.textContent = connected ? 'Update & Sync' : 'Connect & Sync';
      }
    }

    /* -------------------- Event Bindings -------------------- */

    els.toggleTokenBtn.addEventListener('click', () => {
      const hidden = els.tokenInput.type === 'password';
      els.tokenInput.type = hidden ? 'text' : 'password';
      els.toggleTokenBtn.textContent = hidden ? 'Hide' : 'Show';
    });

    els.form.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (busy) return;

      const endpoint = els.endpointInput.value.trim();
      const token = els.tokenInput.value.trim();
      if (!endpoint || !token) {
        onNotify('Enter both your Worker URL and API token');
        return;
      }

      setBusy(true, 'Connecting…');
      const res = await api.sendRuntimeMessage({
        type: MESSAGES.SYNC_CONNECT,
        endpoint,
        token
      });

      await onRefreshStorage();
      setBusy(false);

      if (res?.ok) {
        onNotify(`Connected & synced (${res.videosCount ?? 0} videos)`);
      } else {
        onNotify(res?.error || 'Could not connect to Worker');
      }
    });

    els.syncNowBtn.addEventListener('click', async () => {
      if (busy) return;
      setBusy(true);
      els.syncNowBtn.textContent = 'Syncing…';
      const res = await api.sendRuntimeMessage({ type: MESSAGES.SYNC_NOW, full: false });
      await onRefreshStorage();
      els.syncNowBtn.textContent = 'Sync now';
      setBusy(false);

      if (res?.ok) {
        onNotify(`Synced (${res.videosCount ?? 0} videos)`);
      } else {
        onNotify(res?.error || 'Sync failed');
      }
    });

    els.fullRestoreBtn.addEventListener('click', async () => {
      if (busy) return;
      setBusy(true);
      els.fullRestoreBtn.textContent = 'Restoring…';
      const res = await api.sendRuntimeMessage({ type: MESSAGES.SYNC_NOW, full: true });
      await onRefreshStorage();
      els.fullRestoreBtn.textContent = 'Full restore';
      setBusy(false);

      if (res?.ok) {
        onNotify(`Restored ${res.videosCount ?? 0} videos from cloud`);
      } else {
        onNotify(res?.error || 'Restore failed');
      }
    });

    els.disconnectBtn.addEventListener('click', async () => {
      if (busy) return;
      setBusy(true);
      await api.sendRuntimeMessage({ type: MESSAGES.SYNC_DISCONNECT });
      els.endpointInput.value = '';
      els.tokenInput.value = '';
      await onRefreshStorage();
      setBusy(false);
      onNotify('Disconnected cloud sync (local highlights kept)');
    });

    return { render };
  }

  ns.createSyncView = createSyncView;
})(typeof globalThis !== 'undefined' ? globalThis : this);
