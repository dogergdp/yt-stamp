/* YT Stamp — Cross-Browser Background Script (Chromium Service Worker + Firefox Event Page) */
if (typeof importScripts === 'function') {
  importScripts(
    '../shared/browser-api.js',
    '../shared/constants.js',
    '../shared/time.js',
    '../shared/storage.js',
    '../shared/cloud-sync.js'
  );
}

(function (root) {
  'use strict';

  const ns = root.YTStamp;
  if (!ns) return;

  const { STORAGE_KEYS, MESSAGES, COLORS } = ns.constants;
  const { extractVideoId } = ns.time;
  const storage = ns.storage;
  const cloudSync = ns.cloudSync;
  const api = ns.browserApi;
  const raw = api.raw;

  async function updateBadgeForTab(tabId, url) {
    if (!tabId || !raw?.action) return;

    const videoId = extractVideoId(url);
    if (!videoId) {
      try {
        await raw.action.setBadgeText({ tabId, text: '' });
      } catch (_) {}
      return;
    }

    try {
      const record = await storage.getVideoRecord(videoId);
      const count = record?.stamps?.length || 0;
      const badgeText = count > 0 ? String(count > 99 ? '99+' : count) : '';

      await raw.action.setBadgeText({ tabId, text: badgeText });
      if (count > 0) {
        await raw.action.setBadgeBackgroundColor({ tabId, color: '#212121' });
        if (typeof raw.action.setBadgeTextColor === 'function') {
          await raw.action.setBadgeTextColor({ tabId, color: '#FFFFFF' });
        }
      }
    } catch (_) {
      // Tab may have closed mid-update
    }
  }

  async function refreshAllYouTubeTabs() {
    const tabs = await api.queryTabs({ url: 'https://www.youtube.com/*' });
    await Promise.all(tabs.map((tab) => updateBadgeForTab(tab.id, tab.url)));
  }

  async function startupSync() {
    if (!cloudSync) return;
    const cfg = await cloudSync.getSyncConfig();
    if (cfg.enabled && cfg.endpoint && cfg.token) {
      await cloudSync.syncNow();
    } else {
      await cloudSync.bootstrapFromEnvFile();
    }
  }

  /* -------------------- Cloud Sync Message Router -------------------- */

  api.onRuntimeMessage((msg, _sender, sendResponse) => {
    if (!msg?.type || !cloudSync) return false;

    if (msg.type === MESSAGES.OPEN_MANAGER) {
      const url = api.getExtensionUrl('src/manager/manager.html');
      api.queryTabs({ url }).then((existing) => {
        if (existing.length > 0 && raw?.tabs?.update) {
          raw.tabs.update(existing[0].id, { active: true });
          if (existing[0].windowId && raw?.windows?.update) {
            raw.windows.update(existing[0].windowId, { focused: true });
          }
        } else {
          api.openTab(url);
        }
        sendResponse({ ok: true });
      });
      return true;
    }

    if (msg.type === MESSAGES.SYNC_MUTATION && msg.mutation) {
      cloudSync
        .handleMutation(msg.mutation)
        .then((res) => sendResponse(res))
        .catch((err) => sendResponse({ ok: false, error: err?.message || 'Sync error' }));
      return true;
    }

    if (msg.type === MESSAGES.SYNC_FETCH_VIDEO && msg.videoId) {
      cloudSync
        .fetchVideoFromCloud(msg.videoId)
        .then((res) => sendResponse(res))
        .catch((err) => sendResponse({ ok: false, error: err?.message || 'Fetch error' }));
      return true;
    }

    if (msg.type === MESSAGES.SYNC_NOW) {
      cloudSync
        .syncNow({ full: Boolean(msg.full) })
        .then((res) => sendResponse(res))
        .catch((err) => sendResponse({ ok: false, error: err?.message || 'Sync error' }));
      return true;
    }

    if (msg.type === MESSAGES.SYNC_CONNECT) {
      cloudSync
        .connectAndSync(msg.endpoint, msg.token)
        .then((res) => sendResponse(res))
        .catch((err) => sendResponse({ ok: false, error: err?.message || 'Connection failed' }));
      return true;
    }

    if (msg.type === MESSAGES.SYNC_TEST) {
      cloudSync
        .testConnection(msg.endpoint, msg.token)
        .then((res) => sendResponse(res))
        .catch((err) => sendResponse({ ok: false, error: err?.message || 'Connection failed' }));
      return true;
    }

    if (msg.type === MESSAGES.SYNC_DISCONNECT) {
      cloudSync
        .clearSyncConfig()
        .then((cfg) => sendResponse({ ok: true, config: cfg }))
        .catch((err) => sendResponse({ ok: false, error: err?.message || 'Disconnect failed' }));
      return true;
    }

    return false;
  });

  /* -------------------- Tab & Storage Listeners -------------------- */

  raw?.tabs?.onUpdated?.addListener((tabId, changeInfo, tab) => {
    if (changeInfo.url || changeInfo.status === 'complete') {
      updateBadgeForTab(tabId, changeInfo.url || tab.url);
    }
  });

  raw?.tabs?.onActivated?.addListener(async ({ tabId }) => {
    const tab = await api.getTab(tabId);
    if (tab) updateBadgeForTab(tab.id, tab.url);
  });

  api.onStorageChanged((changes, areaName) => {
    if (areaName !== 'local') return;
    const touchedVideo =
      changes[STORAGE_KEYS.VIDEO_INDEX] ||
      Object.keys(changes).some((key) => key.startsWith(STORAGE_KEYS.VIDEO_PREFIX));
    if (touchedVideo) {
      refreshAllYouTubeTabs();
    }
  });

  raw?.runtime?.onInstalled?.addListener(() => {
    refreshAllYouTubeTabs();
    startupSync();
  });

  raw?.runtime?.onStartup?.addListener(() => {
    refreshAllYouTubeTabs();
    startupSync();
  });
})(typeof globalThis !== 'undefined' ? globalThis : this);
