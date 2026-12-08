/* YT Stamp — Extension Popup Coordinator */
(function (root) {
  'use strict';

  const ns = root.YTStamp;
  if (!ns) return;

  const { STORAGE_KEYS, DEFAULT_SETTINGS, DEFAULT_SYNC_CONFIG, MESSAGES } = ns.constants;
  const { extractVideoId } = ns.time;
  const storage = ns.storage;
  const api = ns.browserApi;

  const AUTO_SYNC_INTERVAL_MS = 60 * 1000;

  const state = {
    activeTabId: null,
    video: null,
    videosMap: {},
    folders: [],
    tags: [],
    settings: { ...DEFAULT_SETTINGS },
    syncConfig: { ...DEFAULT_SYNC_CONFIG },
    pendingQueueCount: 0,
    pollTimer: null,
    snackTimer: null
  };

  const els = {
    tabs: document.querySelectorAll('.tab'),
    viewCurrent: document.getElementById('viewCurrent'),
    viewLibrary: document.getElementById('viewLibrary'),
    viewSync: document.getElementById('viewSync'),
    openManagerBtn: document.getElementById('openManagerBtn'),
    togglePanelBtn: document.getElementById('togglePanelBtn'),
    themeBtn: document.getElementById('themeBtn'),
    snackbar: document.getElementById('snackbar')
  };

  function showSnack(message) {
    els.snackbar.textContent = message;
    els.snackbar.classList.add('is-visible');
    clearTimeout(state.snackTimer);
    state.snackTimer = setTimeout(() => els.snackbar.classList.remove('is-visible'), 2400);
  }

  function switchTab(tabName) {
    els.tabs.forEach((btn) => {
      const active = btn.dataset.tab === tabName;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-selected', String(active));
    });
    els.viewCurrent.classList.toggle('is-active', tabName === 'current');
    els.viewLibrary.classList.toggle('is-active', tabName === 'library');
    els.viewSync.classList.toggle('is-active', tabName === 'sync');
  }

  function applyTheme(theme) {
    const html = document.documentElement;
    if (theme === 'dark' || theme === 'light') {
      html.setAttribute('data-theme', theme);
    } else {
      html.removeAttribute('data-theme');
    }
    const labels = { auto: 'Theme: System', light: 'Theme: Light', dark: 'Theme: Dark' };
    els.themeBtn.title = labels[theme] || 'Theme: System';
  }

  function applyPanelToggleUI() {
    const visible = Boolean(state.settings.showSidePanel);
    els.togglePanelBtn.classList.toggle('is-on', visible);
    els.togglePanelBtn.title = visible
      ? 'Watch-page Timestamps panel: Shown (click to hide)'
      : 'Watch-page Timestamps panel: Hidden (click to show)';
  }

  const currentVideoView = ns.createCurrentVideoView({
    getState: () => state,
    sendToActiveTab: (msg) => api.sendTabMessage(state.activeTabId, msg),
    onRefreshStorage: refreshStorage,
    onGoToLibrary: () => switchTab('library'),
    onNotify: showSnack
  });

  const libraryView = ns.createLibraryView({
    getState: () => state,
    onRefreshStorage: refreshStorage,
    onNotify: showSnack
  });

  const syncView = ns.createSyncView({
    getState: () => state,
    onRefreshStorage: refreshStorage,
    onNotify: showSnack
  });

  async function refreshStorage() {
    const [videos, folders, tags, settings, syncData, queueData] = await Promise.all([
      storage.getAllVideos(),
      storage.getAllFolders(),
      storage.getAllTags(),
      storage.getSettings(),
      api.storageGet(STORAGE_KEYS.SYNC_CONFIG),
      api.storageGet(STORAGE_KEYS.SYNC_QUEUE)
    ]);

    state.videosMap = videos;
    state.folders = folders;
    state.tags = tags;
    state.settings = settings;
    state.syncConfig = { ...DEFAULT_SYNC_CONFIG, ...(syncData?.[STORAGE_KEYS.SYNC_CONFIG] || {}) };
    state.pendingQueueCount = Array.isArray(queueData?.[STORAGE_KEYS.SYNC_QUEUE])
      ? queueData[STORAGE_KEYS.SYNC_QUEUE].length
      : 0;

    applyTheme(settings.theme);
    applyPanelToggleUI();
    currentVideoView.render();
    libraryView.render();
    syncView.render();
  }

  async function pollActiveTab(isInitial) {
    const [tab] = await api.queryTabs({ active: true, currentWindow: true });
    if (!tab) return;

    state.activeTabId = tab.id;
    const urlVideoId = extractVideoId(tab.url);
    if (!urlVideoId) {
      state.video = null;
      currentVideoView.render();
      return;
    }

    const live = await api.sendTabMessage(tab.id, { type: MESSAGES.GET_STATE });
    if (live?.videoId) {
      state.video = live;
    } else {
      const stored = state.videosMap[urlVideoId];
      state.video = {
        videoId: urlVideoId,
        title: stored?.title || (tab.title || '').replace(/\s*-\s*YouTube\s*$/i, '') || 'YouTube Video',
        channel: stored?.channel || '',
        duration: stored?.duration || 0,
        currentTime: 0,
        activeRangeStart: null
      };
    }

    if (isInitial) {
      currentVideoView.syncStartInputIfIdle(state.video.currentTime);
      // Cloud-first single-video refresh when opening popup on a YouTube video
      if (state.syncConfig.enabled) {
        api.sendRuntimeMessage({ type: MESSAGES.SYNC_FETCH_VIDEO, videoId: urlVideoId });
      }
    }
    currentVideoView.render();
  }

  async function autoSyncIfStale() {
    const cfg = state.syncConfig;
    if (!cfg.enabled || !cfg.endpoint || !cfg.token) return;
    if (Date.now() - (cfg.lastSyncedAt || 0) < AUTO_SYNC_INTERVAL_MS && state.pendingQueueCount === 0) {
      return;
    }
    await api.sendRuntimeMessage({ type: MESSAGES.SYNC_NOW, full: false });
    await refreshStorage();
  }

  /* -------------------- Global Controls & Sync -------------------- */

  els.tabs.forEach((btn) => btn.addEventListener('click', () => switchTab(btn.dataset.tab)));

  els.openManagerBtn.addEventListener('click', () => {
    api.sendRuntimeMessage({ type: MESSAGES.OPEN_MANAGER });
  });

  els.togglePanelBtn.addEventListener('click', async () => {
    const showSidePanel = !state.settings.showSidePanel;
    state.settings = await storage.saveSettings({ showSidePanel });
    applyPanelToggleUI();
    showSnack(showSidePanel ? 'Watch-page panel shown' : 'Watch-page panel hidden');
  });

  els.themeBtn.addEventListener('click', async () => {
    const cycle = ['auto', 'light', 'dark'];
    const theme = cycle[(cycle.indexOf(state.settings.theme) + 1) % cycle.length];
    state.settings = await storage.saveSettings({ theme });
    applyTheme(theme);
    showSnack(`Theme set to ${theme}`);
  });

  api.onStorageChanged((_changes, areaName) => {
    if (areaName === 'local') refreshStorage();
  });

  (async function init() {
    await refreshStorage();
    await pollActiveTab(true);
    autoSyncIfStale();
    state.pollTimer = setInterval(() => pollActiveTab(false), 1000);
    window.addEventListener('unload', () => clearInterval(state.pollTimer));
  })();
})(typeof globalThis !== 'undefined' ? globalThis : this);
