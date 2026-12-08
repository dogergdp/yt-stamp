/* YT Stamp — Content Script Orchestrator (Per-Video Cache + Cloud-First Refresh) */
(function (root) {
  'use strict';

  const ns = root.YTStamp;
  if (!ns) return;

  const { STORAGE_KEYS, MESSAGES, COLORS, DEFAULT_SETTINGS } = ns.constants;
  const { formatTime, formatStampRange, hasDuplicateStamp, extractVideoId, sortStamps, formatStampsForCopy, isStampActiveAt } = ns.time;
  const { isEditableTarget, copyText, downloadJson } = ns.dom;
  const storage = ns.storage;
  const api = ns.browserApi;
  const yt = ns.youtube;

  const state = {
    videoId: null,
    stamps: [],
    settings: { ...DEFAULT_SETTINGS },
    activeRangeStart: null,
    activeRangeThumb: '',
    lastUrl: location.href,
    boundVideoEl: null,
    activeStampId: null
  };

  const toast = ns.createToast();

  const timeline = ns.createTimelineOverlay({
    onSeek: handleSeek
  });

  const playerControls = ns.createPlayerControls({
    getState: () => state,
    onSaveStamp: handleSaveStamp,
    onDeleteStamp: handleDeleteStamp,
    onSeek: handleSeek,
    onToggleLiveRange: toggleLiveRange,
    onFinishRange: finishRangeHighlight,
    onCancelRange: cancelRangeHighlight
  });

  const panel = ns.createEngagementPanel({
    getState: () => state,
    onSaveStamp: handleSaveStamp,
    onDeleteStamp: handleDeleteStamp,
    onSeek: handleSeek,
    onToggleLiveRange: toggleLiveRange,
    onCopyAll: handleCopyAll,
    onExportVideo: handleExportVideo,
    onOpenManager: () => api.sendRuntimeMessage({ type: MESSAGES.OPEN_MANAGER }),
    onToggleCollapsed: async (panelCollapsed) => {
      state.settings = await storage.saveSettings({ panelCollapsed });
    }
  });

  /* -------------------- Core Actions -------------------- */

  function handleSeek(seconds) {
    yt.seekTo(seconds);
    syncActiveStamp();
  }

  async function loadCurrentVideo(fetchFromCloud = false) {
    if (!state.videoId) {
      state.stamps = [];
      renderAll();
      return;
    }

    const [record, settings] = await Promise.all([
      storage.getVideoRecord(state.videoId),
      storage.getSettings()
    ]);

    state.settings = settings;
    state.stamps = record?.stamps ? sortStamps(record.stamps) : [];
    renderAll();

    // Cloud-first background refresh for just this video
    if (fetchFromCloud) {
      api.sendRuntimeMessage({ type: MESSAGES.SYNC_FETCH_VIDEO, videoId: state.videoId });
    }
  }

  async function handleSaveStamp(stampInput, wasEdit = false) {
    if (!state.videoId) return null;

    let thumb = stampInput.thumb;
    if (!thumb && !wasEdit && Math.abs((Number(stampInput.time) || 0) - yt.getCurrentTime()) <= 2.5) {
      thumb = yt.captureFrameThumbnail();
    }

    const result = await storage.upsertStamp(yt.getVideoMeta(state.videoId), {
      ...stampInput,
      thumb,
      color: stampInput.color || state.settings.defaultColor || COLORS.YELLOW
    });

    if (result?.record) {
      state.stamps = result.record.stamps;
      renderAll();
    }

    if (result?.stamp) {
      toast.show(
        wasEdit
          ? `Updated stamp at ${formatStampRange(result.stamp)}`
          : `Highlighted ${formatStampRange(result.stamp)} on timeline`
      );
    }
    return result?.stamp || null;
  }

  async function handleDeleteStamp(stampId) {
    if (!state.videoId || !stampId) return;
    const removed = state.stamps.find((s) => s.id === stampId);
    const updated = await storage.deleteStamp(state.videoId, stampId);
    state.stamps = updated ? updated.stamps : [];
    renderAll();

    if (removed) {
      toast.show(`Removed stamp at ${formatStampRange(removed)}`, 'Undo', () => {
        handleSaveStamp(removed, false);
      });
    }
  }

  async function handleCopyAll() {
    if (state.stamps.length === 0) {
      toast.show('No timestamps to copy yet');
      return;
    }
    const text = formatStampsForCopy(state.stamps, yt.getVideoMeta(state.videoId).title);
    const ok = await copyText(text);
    toast.show(
      ok
        ? `Copied ${state.stamps.length} timestamp${state.stamps.length === 1 ? '' : 's'} to clipboard`
        : 'Could not access clipboard'
    );
  }

  function handleExportVideo() {
    if (state.stamps.length === 0) {
      toast.show('No timestamps to export yet');
      return;
    }
    downloadJson(
      {
        exportedAt: new Date().toISOString(),
        videos: { [state.videoId]: { ...yt.getVideoMeta(state.videoId), stamps: state.stamps } }
      },
      `yt-stamp-${state.videoId}.json`
    );
    toast.show('Exported video timestamps as JSON');
  }

  /* -------------------- Live Range Highlighting (In -> Out) -------------------- */

  function toggleLiveRange() {
    if (state.activeRangeStart === null) startRangeHighlight();
    else finishRangeHighlight();
  }

  function startRangeHighlight() {
    state.activeRangeStart = Math.round(yt.getCurrentTime() * 100) / 100;
    state.activeRangeThumb = yt.captureFrameThumbnail();
    playerControls.syncIndicators();
    timeline.renderLivePreview(state.activeRangeStart);
    panel.renderToolbarState();
    toast.show(`Range start set at ${formatTime(state.activeRangeStart)} — click Set end when ready`);
  }

  async function finishRangeHighlight() {
    if (state.activeRangeStart === null) return null;

    const now = yt.getCurrentTime();
    const start = Math.min(state.activeRangeStart, now);
    const end = Math.max(state.activeRangeStart, now);
    const endTime = end > start + 0.5 ? end : null;
    const thumb = state.activeRangeStart <= now ? state.activeRangeThumb : yt.captureFrameThumbnail();
    state.activeRangeStart = null;
    state.activeRangeThumb = '';

    playerControls.syncIndicators();
    panel.renderToolbarState();
    timeline.renderLivePreview(null);

    if (hasDuplicateStamp(state.stamps, { time: start, endTime })) {
      toast.show('Timestamp already exists');
      return null;
    }

    const result = await storage.upsertStamp(yt.getVideoMeta(state.videoId), {
      time: start,
      endTime,
      label: '',
      thumb,
      color: state.settings.defaultColor || COLORS.YELLOW
    });

    if (result?.record) {
      state.stamps = result.record.stamps;
      renderAll();
    }

    if (result?.stamp) {
      toast.show(`Highlighted ${formatStampRange(result.stamp)} on timeline`, 'Add note', () => {
        playerControls.openPopover({ editStamp: result.stamp });
      });
    }
    return result?.stamp || null;
  }

  function cancelRangeHighlight() {
    state.activeRangeStart = null;
    playerControls.syncIndicators();
    timeline.renderLivePreview(null);
    panel.renderToolbarState();
  }

  /* -------------------- Rendering & Live Playback Updates -------------------- */

  function renderAll() {
    playerControls.ensureMounted();
    panel.ensureMounted();
    timeline.render(state.stamps, state.activeRangeStart);
    panel.render();
    if (playerControls.isOpen) playerControls.renderPopoverList();
    playerControls.syncIndicators();
  }

  function syncActiveStamp() {
    const now = yt.getCurrentTime();
    const match = state.stamps.find((stamp) => isStampActiveAt(stamp, now));
    const nextId = match ? match.id : null;
    if (nextId === state.activeStampId) return;

    state.activeStampId = nextId;
    timeline.setActiveStamp(nextId);
    panel.setActiveStamp(nextId);
  }

  function handleTimeUpdate() {
    const formatted = formatTime(yt.getCurrentTime());
    panel.updateLiveTime(formatted);
    playerControls.updateLiveTime(formatted);

    if (state.activeRangeStart !== null) {
      timeline.renderLivePreview(state.activeRangeStart);
    }
    syncActiveStamp();
  }

  /* -------------------- Keyboard Shortcuts -------------------- */

  async function quickStampNow() {
    if (!state.videoId) return;
    const now = yt.getCurrentTime();
    if (hasDuplicateStamp(state.stamps, { time: now })) {
      toast.show('Timestamp already exists');
      return;
    }
    const result = await storage.upsertStamp(yt.getVideoMeta(state.videoId), {
      time: now,
      label: '',
      thumb: yt.captureFrameThumbnail(),
      color: state.settings.defaultColor || COLORS.YELLOW
    });
    if (result?.record) {
      state.stamps = result.record.stamps;
      renderAll();
    }
    if (result?.stamp) {
      toast.show(`Highlighted ${formatTime(result.stamp.time)} on timeline`, 'Add note', () => {
        playerControls.openPopover({ editStamp: result.stamp });
      });
    }
  }

  function jumpRelativeStamp(direction) {
    if (state.stamps.length === 0) return;
    const now = yt.getCurrentTime();
    const target = direction > 0
      ? state.stamps.find((s) => s.time > now + 0.8)
      : [...state.stamps].reverse().find((s) => s.time < now - 1.5);

    if (!target) return;
    handleSeek(target.time);
    toast.show(`Jumped to ${formatStampRange(target)}${target.label ? ` · ${target.label}` : ''}`);
  }

  document.addEventListener('keydown', (e) => {
    if (!state.videoId || isEditableTarget(e.target)) return;
    if (!e.altKey || e.ctrlKey || e.metaKey) return;

    const key = e.key.toLowerCase();
    if (key === 'm' && e.shiftKey) {
      e.preventDefault();
      e.stopPropagation();
      quickStampNow();
    } else if (key === 'm') {
      e.preventDefault();
      e.stopPropagation();
      playerControls.togglePopover();
    } else if (e.key === '[') {
      e.preventDefault();
      e.stopPropagation();
      jumpRelativeStamp(-1);
    } else if (e.key === ']') {
      e.preventDefault();
      e.stopPropagation();
      jumpRelativeStamp(1);
    }
  });

  // Capture-phase outside click closes our popover even when YouTube's Settings button stops propagation
  document.addEventListener(
    'mousedown',
    (e) => {
      if (playerControls.isOpen && !playerControls.containsTarget(e.target)) {
        playerControls.closePopover();
      }
    },
    true
  );

  /* -------------------- Video Binding, Navigation & Sync -------------------- */

  function bindVideoElement() {
    const video = yt.getVideoEl();
    if (!video || video === state.boundVideoEl) return;

    if (state.boundVideoEl) {
      state.boundVideoEl.removeEventListener('timeupdate', handleTimeUpdate);
      state.boundVideoEl.removeEventListener('loadedmetadata', renderTimeline);
      state.boundVideoEl.removeEventListener('durationchange', renderTimeline);
    }

    state.boundVideoEl = video;
    video.addEventListener('timeupdate', handleTimeUpdate);
    video.addEventListener('loadedmetadata', renderTimeline);
    video.addEventListener('durationchange', renderTimeline);
  }

  function renderTimeline() {
    timeline.render(state.stamps, state.activeRangeStart);
    panel.render();
  }

  async function handleNavigation() {
    const nextVideoId = extractVideoId(location.href);
    const changed = nextVideoId !== state.videoId;

    state.videoId = nextVideoId;
    state.lastUrl = location.href;

    if (changed) {
      state.activeRangeStart = null;
      state.activeStampId = null;
      playerControls.closePopover();
      panel.closeComposer();
      await loadCurrentVideo(true);
    }

    bindVideoElement();
    renderAll();
  }

  api.onStorageChanged((changes, areaName) => {
    if (areaName !== 'local') return;
    if (storage.isVideoStorageChange(changes, state.videoId) || changes[STORAGE_KEYS.SETTINGS]) {
      loadCurrentVideo(false);
    }
  });

  api.onRuntimeMessage((msg, _sender, sendResponse) => {
    if (!msg?.type) return;

    switch (msg.type) {
      case MESSAGES.GET_STATE:
        sendResponse({
          ...yt.getVideoMeta(state.videoId),
          currentTime: yt.getCurrentTime(),
          paused: yt.isPaused(),
          activeRangeStart: state.activeRangeStart
        });
        return true;

      case MESSAGES.CAPTURE_FRAME:
        sendResponse({ thumb: yt.captureFrameThumbnail() });
        return true;

      case MESSAGES.SEEK:
        handleSeek(Number(msg.time) || 0);
        sendResponse({ ok: true });
        return true;

      case MESSAGES.START_RANGE:
        startRangeHighlight();
        sendResponse({ ok: true, activeRangeStart: state.activeRangeStart });
        return true;

      case MESSAGES.FINISH_RANGE:
        finishRangeHighlight().then((stamp) => sendResponse({ ok: true, stamp }));
        return true;

      case MESSAGES.CANCEL_RANGE:
        cancelRangeHighlight();
        sendResponse({ ok: true });
        return true;

      case MESSAGES.OPEN_POPOVER:
        playerControls.openPopover();
        sendResponse({ ok: true });
        return true;

      default:
        return false;
    }
  });

  window.addEventListener('yt-navigate-finish', () => {
    handleNavigation();
    setTimeout(renderAll, 450);
    setTimeout(renderAll, 1200);
  });
  window.addEventListener('popstate', handleNavigation);

  let remountTimer = null;
  const observer = new MutationObserver(() => {
    if (location.href !== state.lastUrl) {
      handleNavigation();
      return;
    }
    if (!state.videoId) return;

    const needsPanel = state.settings.showSidePanel && yt.isWatchPage() && !panel.isMounted();
    if (!timeline.isMounted() || !playerControls.isMounted() || needsPanel) {
      clearTimeout(remountTimer);
      remountTimer = setTimeout(() => {
        bindVideoElement();
        renderAll();
      }, 150);
    }
  });

  observer.observe(document.documentElement, { childList: true, subtree: true });

  handleNavigation();
  setTimeout(renderAll, 600);
  setTimeout(renderAll, 1500);
})(typeof globalThis !== 'undefined' ? globalThis : this);
