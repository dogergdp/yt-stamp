/* YT Stamp — Full-Page Timestamps Manager Controller */
(function (root) {
  'use strict';

  const ns = root.YTStamp;
  if (!ns) return;

  const { STORAGE_KEYS, MESSAGES, COLORS, HIGHLIGHT_PALETTE, DEFAULT_SETTINGS, DEFAULT_SYNC_CONFIG, ICONS } = ns.constants;
  const { formatTime, formatStampRange, getStampDisplayLabel, coerceTimeSeconds, hasDuplicateStamp, isRangeStamp, sortStamps, formatStampsForCopy, buildVideoUrl, getThumbnailUrl } = ns.time;
  const { escapeHtml, copyText, downloadJson, bindDeleteConfirm, bindTimeInput } = ns.dom;
  const storage = ns.storage;
  const storyboard = ns.storyboard;
  const api = ns.browserApi;

  const state = {
    videosMap: {},
    folders: [],
    tags: [],
    settings: { ...DEFAULT_SETTINGS },
    syncConfig: { ...DEFAULT_SYNC_CONFIG },
    searchQuery: '',
    selectedFolder: '',
    selectedTag: '',
    selectedColor: '',
    sortBy: 'recent',
    editing: null, // { videoRecord, stamp }
    editColor: COLORS.YELLOW,
    editMoreOpen: false,
    editWarning: '',
    editWarningTimer: null,
    snackTimer: null
  };

  const els = {
    searchInput: document.getElementById('searchInput'),
    cloudBtn: document.getElementById('cloudBtn'),
    cloudBtnLabel: document.getElementById('cloudBtnLabel'),
    importBtn: document.getElementById('importBtn'),
    exportAllBtn: document.getElementById('exportAllBtn'),
    importFileInput: document.getElementById('importFileInput'),
    themeBtn: document.getElementById('themeBtn'),
    navAll: document.getElementById('navAll'),
    totalVideosCount: document.getElementById('totalVideosCount'),
    foldersNav: document.getElementById('foldersNav'),
    tagsNav: document.getElementById('tagsNav'),
    colorFilterSelect: document.getElementById('colorFilterSelect'),
    sidebarStats: document.getElementById('sidebarStats'),
    viewHeading: document.getElementById('viewHeading'),
    clearFiltersBtn: document.getElementById('clearFiltersBtn'),
    sortSelect: document.getElementById('sortSelect'),
    videosContainer: document.getElementById('videosContainer'),
    allFoldersDatalist: document.getElementById('allFoldersDatalist'),
    // Edit modal
    editModalBackdrop: document.getElementById('editModalBackdrop'),
    closeEditModalBtn: document.getElementById('closeEditModalBtn'),
    cancelEditModalBtn: document.getElementById('cancelEditModalBtn'),
    editStampForm: document.getElementById('editStampForm'),
    editStartInput: document.getElementById('editStartInput'),
    editEndInput: document.getElementById('editEndInput'),
    editModalNotice: document.getElementById('editModalNotice'),
    editMoreToggle: document.getElementById('editMoreToggle'),
    editMoreSection: document.getElementById('editMoreSection'),
    editLabelInput: document.getElementById('editLabelInput'),
    editColorSwatches: document.getElementById('editColorSwatches'),
    editTagsInput: document.getElementById('editTagsInput'),
    editNotesInput: document.getElementById('editNotesInput'),
    saveEditModalBtn: document.getElementById('saveEditModalBtn'),
    // Cloud modal
    cloudModalBackdrop: document.getElementById('cloudModalBackdrop'),
    closeCloudModalBtn: document.getElementById('closeCloudModalBtn'),
    cancelCloudModalBtn: document.getElementById('cancelCloudModalBtn'),
    cloudSummaryText: document.getElementById('cloudSummaryText'),
    cloudErrorText: document.getElementById('cloudErrorText'),
    cloudQuickActions: document.getElementById('cloudQuickActions'),
    modalSyncNowBtn: document.getElementById('modalSyncNowBtn'),
    modalFullRestoreBtn: document.getElementById('modalFullRestoreBtn'),
    modalDisconnectBtn: document.getElementById('modalDisconnectBtn'),
    cloudForm: document.getElementById('cloudForm'),
    cloudEndpointInput: document.getElementById('cloudEndpointInput'),
    cloudTokenInput: document.getElementById('cloudTokenInput'),
    cloudConnectBtn: document.getElementById('cloudConnectBtn'),
    snackbar: document.getElementById('snackbar')
  };

  function showSnack(message) {
    els.snackbar.textContent = message;
    els.snackbar.classList.add('is-visible');
    clearTimeout(state.snackTimer);
    state.snackTimer = setTimeout(() => els.snackbar.classList.remove('is-visible'), 2600);
  }

  function applyTheme(theme) {
    const html = document.documentElement;
    if (theme === 'dark' || theme === 'light') html.setAttribute('data-theme', theme);
    else html.removeAttribute('data-theme');
    const labels = { auto: 'Theme: System', light: 'Theme: Light', dark: 'Theme: Dark' };
    els.themeBtn.title = labels[theme] || 'Theme: System';
  }

  function renderSwatches(container, selectedHex, onPick) {
    container.innerHTML = HIGHLIGHT_PALETTE.map(
      (c) =>
        `<button type="button" class="swatch${c.hex === selectedHex ? ' is-selected' : ''}" ` +
        `data-hex="${c.hex}" title="${escapeHtml(c.name)}" aria-label="${escapeHtml(c.name)}" ` +
        `style="background:${c.hex}"></button>`
    ).join('');
    container.querySelectorAll('[data-hex]').forEach((btn) => {
      btn.addEventListener('click', () => onPick(btn.dataset.hex));
    });
  }

  /* -------------------- Filtering & Sorting -------------------- */

  function getAllRecords() {
    return Object.values(state.videosMap).filter((rec) => rec?.stamps?.length > 0);
  }

  function matchesVideoFilters(rec) {
    if (state.selectedFolder && (rec.folder || '') !== state.selectedFolder) return false;
    if (state.selectedTag && !rec.stamps.some((s) => (s.tags || []).includes(state.selectedTag))) return false;
    if (state.selectedColor && !rec.stamps.some((s) => (s.color || COLORS.YELLOW) === state.selectedColor)) return false;

    const q = state.searchQuery.trim().toLowerCase();
    if (!q) return true;
    if ((rec.title || '').toLowerCase().includes(q)) return true;
    if ((rec.channel || '').toLowerCase().includes(q)) return true;
    if ((rec.folder || '').toLowerCase().includes(q)) return true;

    return rec.stamps.some(
      (s) =>
        (s.label || '').toLowerCase().includes(q) ||
        (s.notes || '').toLowerCase().includes(q) ||
        (s.tags || []).some((t) => t.includes(q))
    );
  }

  function matchesStampFilters(stamp) {
    if (state.selectedTag && !(stamp.tags || []).includes(state.selectedTag)) return false;
    if (state.selectedColor && (stamp.color || COLORS.YELLOW) !== state.selectedColor) return false;
    return true;
  }

  function sortRecords(records) {
    const copy = [...records];
    if (state.sortBy === 'most') {
      return copy.sort((a, b) => (b.stamps?.length || 0) - (a.stamps?.length || 0));
    }
    if (state.sortBy === 'title') {
      return copy.sort((a, b) => (a.title || '').localeCompare(b.title || ''));
    }
    return copy.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
  }

  /* -------------------- Rendering -------------------- */

  function renderSidebar() {
    const all = getAllRecords();
    const totalStamps = all.reduce((sum, rec) => sum + rec.stamps.length, 0);

    els.totalVideosCount.textContent = String(all.length);
    els.exportAllBtn.disabled = all.length === 0;
    els.sidebarStats.textContent = `${all.length} video${all.length === 1 ? '' : 's'} · ${totalStamps} timestamp${totalStamps === 1 ? '' : 's'}`;
    els.navAll.classList.toggle('is-active', !state.selectedFolder && !state.selectedTag && !state.selectedColor);

    // Folders list + datalist
    els.allFoldersDatalist.innerHTML = state.folders
      .map((f) => `<option value="${escapeHtml(f)}"></option>`)
      .join('');

    if (state.folders.length === 0) {
      els.foldersNav.innerHTML = '<div class="nav-empty">No folders yet</div>';
    } else {
      const folderCounts = {};
      for (const rec of all) {
        if (rec.folder) folderCounts[rec.folder] = (folderCounts[rec.folder] || 0) + 1;
      }
      els.foldersNav.innerHTML = state.folders
        .map(
          (folder) =>
            `<button type="button" class="nav-item${state.selectedFolder === folder ? ' is-active' : ''}" data-folder="${escapeHtml(folder)}">` +
            `${ICONS.folder}<span>${escapeHtml(folder)}</span><span class="nav-count">${folderCounts[folder] || 0}</span></button>`
        )
        .join('');
      els.foldersNav.querySelectorAll('[data-folder]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const folder = btn.dataset.folder;
          state.selectedFolder = state.selectedFolder === folder ? '' : folder;
          render();
        });
      });
    }

    // Tags cloud
    if (state.tags.length === 0) {
      els.tagsNav.innerHTML = '<div class="nav-empty">No tags yet</div>';
    } else {
      els.tagsNav.innerHTML = state.tags
        .map(
          (tag) =>
            `<button type="button" class="tag-chip${state.selectedTag === tag ? ' is-selected' : ''}" data-tag="${escapeHtml(tag)}">#${escapeHtml(tag)}</button>`
        )
        .join('');
      els.tagsNav.querySelectorAll('[data-tag]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const tag = btn.dataset.tag;
          state.selectedTag = state.selectedTag === tag ? '' : tag;
          render();
        });
      });
    }

    // Timeline color select
    els.colorFilterSelect.innerHTML =
      '<option value="">All colors</option>' +
      HIGHLIGHT_PALETTE.map((c) => `<option value="${c.hex}">${escapeHtml(c.name)}</option>`).join('');
    els.colorFilterSelect.value = state.selectedColor;
  }

  function renderCloudStatus() {
    const cfg = state.syncConfig;
    const connected = Boolean(cfg?.enabled && cfg?.endpoint);
    const hasError = Boolean(cfg?.lastError);

    els.cloudBtnLabel.textContent = connected ? (hasError ? 'Sync issue' : 'Synced') : 'Cloud sync';

    els.cloudSummaryText.textContent = connected
      ? `Connected to ${cfg.endpoint}${cfg.lastSyncedAt ? ` · Last synced ${new Date(cfg.lastSyncedAt).toLocaleTimeString()}` : ''}`
      : 'Local storage only — connect your Cloudflare Worker to sync across browsers.';

    if (hasError) {
      els.cloudErrorText.textContent = `Sync notice: ${cfg.lastError}`;
      els.cloudErrorText.hidden = false;
    } else {
      els.cloudErrorText.hidden = true;
    }

    els.cloudQuickActions.hidden = !connected;
    if (document.activeElement !== els.cloudEndpointInput && cfg?.endpoint) {
      els.cloudEndpointInput.value = cfg.endpoint;
    }
    if (document.activeElement !== els.cloudTokenInput && cfg?.token) {
      els.cloudTokenInput.value = cfg.token;
    }
  }

  function renderMain() {
    const hasFilter = Boolean(state.searchQuery.trim() || state.selectedFolder || state.selectedTag || state.selectedColor);
    els.clearFiltersBtn.hidden = !hasFilter;

    if (state.selectedFolder) els.viewHeading.textContent = state.selectedFolder;
    else if (state.selectedTag) els.viewHeading.textContent = `#${state.selectedTag}`;
    else els.viewHeading.textContent = 'All videos';

    const filtered = sortRecords(getAllRecords().filter(matchesVideoFilters));
    els.videosContainer.innerHTML = '';

    if (filtered.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'empty-state';
      empty.innerHTML = hasFilter
        ? '<h2>No matching highlights</h2><p>Try clearing a filter or searching a different keyword.</p>'
        : '<h2>No timestamps yet</h2><p>Open any YouTube video and click the bookmark icon or press Alt+M to start highlighting moments.</p>';
      els.videosContainer.appendChild(empty);
      return;
    }

    for (const rec of filtered) {
      els.videosContainer.appendChild(buildVideoSection(rec));
    }
  }

  function buildVideoSection(rec) {
    const allStamps = sortStamps(rec.stamps);
    const visibleStamps = allStamps.filter(matchesStampFilters);
    const fallbackThumb = getThumbnailUrl(rec.videoId);

    const section = document.createElement('section');
    section.className = 'video-section';
    section.innerHTML =
      '<div class="video-section__header">' +
      '  <div class="video-section__meta">' +
      `    <img class="video-section__thumb" src="${escapeHtml(fallbackThumb)}" alt="" />` +
      '    <div class="video-section__info">' +
      `      <h2 class="video-section__title" title="${escapeHtml(rec.title)}">${escapeHtml(rec.title || 'YouTube Video')}</h2>` +
      '      <div class="video-section__sub">' +
      `        <span>${escapeHtml(rec.channel || 'YouTube')}</span>` +
      `        <span>·</span>` +
      `        <span>${allStamps.length} timestamp${allStamps.length === 1 ? '' : 's'}</span>` +
      `        <label class="folder-inline">${ICONS.folder}<input type="text" class="folder-inline__input" list="allFoldersDatalist" value="${escapeHtml(rec.folder || '')}" placeholder="Add folder..." maxlength="60" /></label>` +
      '      </div>' +
      '    </div>' +
      '  </div>' +
      '  <div class="video-section__actions">' +
      `    <button type="button" class="icon-btn" data-action="copy" title="Copy timestamps"${allStamps.length === 0 ? ' disabled' : ''}>${ICONS.copy}</button>` +
      `    <button type="button" class="icon-btn" data-action="export" title="Download JSON"${allStamps.length === 0 ? ' disabled' : ''}>${ICONS.download}</button>` +
      `    <button type="button" class="icon-btn" data-action="delete-video" title="Delete video highlights">${ICONS.trash}</button>` +
      '  </div>' +
      '</div>' +
      '<div class="stamps-grid"></div>';

    const openAt = (sec) => api.openTab(buildVideoUrl(rec.videoId, sec));
    section.querySelector('.video-section__thumb').addEventListener('click', () => openAt(0));
    section.querySelector('.video-section__title').addEventListener('click', () => openAt(0));

    const folderInput = section.querySelector('.folder-inline__input');
    folderInput.addEventListener('change', async () => {
      const nextFolder = storage.normalizeFolder(folderInput.value);
      if (nextFolder === (rec.folder || '')) return;
      await storage.updateVideoFolder(rec, nextFolder);
      await loadAll();
      showSnack(nextFolder ? `Moved to "${nextFolder}"` : 'Removed from folder');
    });

    section.querySelector('[data-action="copy"]').addEventListener('click', async () => {
      if (allStamps.length === 0) return;
      const ok = await copyText(formatStampsForCopy(allStamps, rec.title));
      showSnack(ok ? `Copied ${allStamps.length} timestamps` : 'Clipboard copy failed');
    });

    section.querySelector('[data-action="export"]').addEventListener('click', () => {
      if (allStamps.length === 0) return;
      downloadJson({ exportedAt: new Date().toISOString(), videos: { [rec.videoId]: rec } }, `yt-stamp-${rec.videoId}.json`);
      showSnack('Downloaded video JSON');
    });

    bindDeleteConfirm(section.querySelector('[data-action="delete-video"]'), async () => {
      await storage.clearVideoStamps(rec.videoId);
      await loadAll();
      showSnack('Removed video highlights');
    });

    const grid = section.querySelector('.stamps-grid');
    for (const stamp of visibleStamps) {
      const globalIndex = allStamps.findIndex((s) => s.id === stamp.id);
      const displayLabel = getStampDisplayLabel(stamp, globalIndex >= 0 ? globalIndex : 0);
      const card = document.createElement('article');
      card.className = 'stamp-card';
      card.innerHTML =
        '<div class="stamp-card__thumb-wrap">' +
        '  <div class="stamp-card__thumb ytstamp-thumb--loading" aria-hidden="true"></div>' +
        `  <span class="stamp-card__time-badge">${escapeHtml(formatStampRange(stamp))}</span>` +
        '</div>' +
        '<div class="stamp-card__body">' +
        '  <div class="stamp-card__top">' +
        `    <div class="stamp-card__label${stamp.label ? '' : ' stamp-card__label--empty'}">${escapeHtml(displayLabel)}</div>` +
        '    <div class="stamp-card__actions">' +
        `      <button type="button" class="icon-btn" data-action="edit" title="Edit">${ICONS.edit}</button>` +
        `      <button type="button" class="icon-btn" data-action="delete" title="Delete">${ICONS.trash}</button>` +
        '    </div>' +
        '  </div>' +
        (stamp.notes ? `<div class="stamp-card__notes">${escapeHtml(stamp.notes)}</div>` : '') +
        (stamp.tags?.length
          ? `<div class="stamp-card__tags">${stamp.tags.map((t) => `<span class="mini-tag">#${escapeHtml(t)}</span>`).join('')}</div>`
          : '') +
        '</div>';

      storyboard?.applyTimestampThumbnail(card.querySelector('.stamp-card__thumb'), {
        videoId: rec.videoId,
        time: stamp.time,
        duration: rec.duration || 0,
        minWidth: 320,
        fallbackUrl: fallbackThumb
      });

      card.querySelector('.stamp-card__thumb-wrap').addEventListener('click', () => openAt(stamp.time));
      card.querySelector('.stamp-card__label').addEventListener('click', () => openAt(stamp.time));
      card.querySelector('[data-action="edit"]').addEventListener('click', () => openEditModal(rec, stamp, globalIndex));
      bindDeleteConfirm(card.querySelector('[data-action="delete"]'), async () => {
        await storage.deleteStamp(rec.videoId, stamp.id);
        await loadAll();
        showSnack(`Removed ${formatStampRange(stamp)}`);
      });

      grid.appendChild(card);
    }

    return section;
  }

  function render() {
    renderSidebar();
    renderCloudStatus();
    renderMain();
  }

  /* -------------------- Edit Modal -------------------- */

  function setEditMore(open) {
    state.editMoreOpen = Boolean(open);
    els.editMoreSection.hidden = !state.editMoreOpen;
    els.editMoreToggle.textContent = state.editMoreOpen ? 'Less options ▴' : 'More options ▾';
  }

  function openEditModal(videoRecord, stamp, index = 0) {
    state.editing = { videoRecord, stamp };
    state.editColor = stamp.color || COLORS.YELLOW;

    els.editStartInput.value = formatTime(stamp.time);
    els.editEndInput.value = isRangeStamp(stamp) ? formatTime(stamp.endTime) : '';
    els.editLabelInput.value = stamp.label || '';
    els.editLabelInput.placeholder = `Timestamp #${(index >= 0 ? index : 0) + 1}`;
    els.editTagsInput.value = (stamp.tags || []).join(', ');
    els.editNotesInput.value = stamp.notes || '';

    const hasDetails = Boolean(stamp.label || stamp.notes || stamp.tags?.length || (stamp.color && stamp.color !== COLORS.YELLOW));
    setEditMore(hasDetails);

    function pickEditColor(hex) {
      state.editColor = hex;
      renderSwatches(els.editColorSwatches, state.editColor, pickEditColor);
    }
    renderSwatches(els.editColorSwatches, state.editColor, pickEditColor);

    state.editWarning = '';
    clearTimeout(state.editWarningTimer);
    renderEditValidation();
    els.editModalBackdrop.hidden = false;
    els.editStartInput.focus();
  }

  function showEditWarning(msg) {
    state.editWarning = msg || '';
    clearTimeout(state.editWarningTimer);
    renderEditValidation();
    if (state.editWarning) {
      state.editWarningTimer = setTimeout(() => {
        state.editWarning = '';
        renderEditValidation();
      }, 2200);
    }
  }

  function evaluateEditModal() {
    if (!state.editing) return { valid: false, error: '' };
    const { videoRecord, stamp } = state.editing;
    const maxDur = videoRecord?.duration || 0;
    const startRaw = els.editStartInput.value;
    const endRaw = els.editEndInput.value;

    const startParsed = coerceTimeSeconds(startRaw, maxDur);
    if (!startParsed) {
      return { valid: false, error: startRaw.trim() ? 'Invalid timestamp' : 'Enter a timestamp' };
    }

    let startSec = startParsed.seconds;
    let endSec = null;
    if (endRaw.trim()) {
      const endParsed = coerceTimeSeconds(endRaw, maxDur);
      if (!endParsed) return { valid: false, error: 'Invalid end time' };
      if (Math.abs(endParsed.seconds - startSec) <= 0.5) {
        return { valid: false, error: 'Range too short' };
      }
      if (endParsed.seconds < startSec) {
        [startSec, endSec] = [endParsed.seconds, startSec];
      } else {
        endSec = endParsed.seconds;
      }
    }

    if (hasDuplicateStamp(videoRecord.stamps, { time: startSec, endTime: endSec, ignoreId: stamp.id })) {
      return { valid: false, error: 'Already exists' };
    }

    return { valid: true, error: '', startSec, endSec };
  }

  function renderEditValidation() {
    const check = evaluateEditModal();
    els.editModalNotice.textContent = state.editWarning || check.error || '';
    els.saveEditModalBtn.disabled = !check.valid;
  }

  function closeEditModal() {
    state.editing = null;
    els.editModalBackdrop.hidden = true;
  }

  /* -------------------- Cloud Modal -------------------- */

  function openCloudModal() {
    renderCloudStatus();
    els.cloudModalBackdrop.hidden = false;
  }

  function closeCloudModal() {
    els.cloudModalBackdrop.hidden = true;
  }

  /* -------------------- Data Loading -------------------- */

  async function loadAll() {
    const [videos, folders, tags, settings, syncData] = await Promise.all([
      storage.getAllVideos(),
      storage.getAllFolders(),
      storage.getAllTags(),
      storage.getSettings(),
      api.storageGet(STORAGE_KEYS.SYNC_CONFIG)
    ]);
    state.videosMap = videos;
    state.folders = folders;
    state.tags = tags;
    state.settings = settings;
    state.syncConfig = { ...DEFAULT_SYNC_CONFIG, ...(syncData?.[STORAGE_KEYS.SYNC_CONFIG] || {}) };
    applyTheme(settings.theme);
    render();
  }

  /* -------------------- Global Events -------------------- */

  els.searchInput.addEventListener('input', (e) => {
    state.searchQuery = e.target.value;
    renderMain();
  });

  els.sortSelect.addEventListener('change', (e) => {
    state.sortBy = e.target.value;
    renderMain();
  });

  els.colorFilterSelect.addEventListener('change', (e) => {
    state.selectedColor = e.target.value;
    render();
  });

  els.navAll.addEventListener('click', () => {
    state.selectedFolder = '';
    state.selectedTag = '';
    state.selectedColor = '';
    render();
  });

  els.clearFiltersBtn.addEventListener('click', () => {
    state.searchQuery = '';
    state.selectedFolder = '';
    state.selectedTag = '';
    state.selectedColor = '';
    els.searchInput.value = '';
    render();
  });

  els.exportAllBtn.addEventListener('click', () => {
    const all = getAllRecords();
    if (all.length === 0) return;
    downloadJson(
      { exportedAt: new Date().toISOString(), videos: state.videosMap },
      `yt-stamp-library-${new Date().toISOString().slice(0, 10)}.json`
    );
    showSnack(`Exported ${all.length} video${all.length === 1 ? '' : 's'}`);
  });

  els.importBtn.addEventListener('click', () => els.importFileInput.click());
  els.importFileInput.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const json = JSON.parse(await file.text());
      const added = await storage.mergeImportedVideos(json);
      await loadAll();
      showSnack(`Imported ${added} new timestamp${added === 1 ? '' : 's'}`);
    } catch (_) {
      showSnack('Invalid JSON file');
    } finally {
      els.importFileInput.value = '';
    }
  });

  els.themeBtn.addEventListener('click', async () => {
    const cycle = ['auto', 'light', 'dark'];
    const theme = cycle[(cycle.indexOf(state.settings.theme) + 1) % cycle.length];
    state.settings = await storage.saveSettings({ theme });
    applyTheme(theme);
    showSnack(`Theme set to ${theme}`);
  });

  // Edit modal listeners
  els.closeEditModalBtn.addEventListener('click', closeEditModal);
  els.cancelEditModalBtn.addEventListener('click', closeEditModal);
  els.editModalBackdrop.addEventListener('click', (e) => {
    if (e.target === els.editModalBackdrop) closeEditModal();
  });
  els.editMoreToggle.addEventListener('click', () => setEditMore(!state.editMoreOpen));
  bindTimeInput(els.editStartInput, {
    getMaxSeconds: () => state.editing?.videoRecord?.duration || 0,
    allowEmpty: false,
    onWarning: showEditWarning,
    onChange: renderEditValidation
  });
  bindTimeInput(els.editEndInput, {
    getMaxSeconds: () => state.editing?.videoRecord?.duration || 0,
    allowEmpty: true,
    onWarning: showEditWarning,
    onChange: renderEditValidation
  });
  els.editTagsInput.addEventListener('blur', () => {
    els.editTagsInput.value = storage.normalizeTags(els.editTagsInput.value).join(', ');
  });

  els.editStampForm.addEventListener('submit', (e) => e.preventDefault());

  els.saveEditModalBtn.addEventListener('click', async () => {
    if (!state.editing) return;
    const check = evaluateEditModal();
    if (!check.valid) {
      renderEditValidation();
      return;
    }

    const { videoRecord, stamp } = state.editing;
    await storage.upsertStamp(videoRecord, {
      ...stamp,
      time: check.startSec,
      endTime: check.endSec,
      label: els.editLabelInput.value,
      notes: els.editNotesInput.value,
      tags: storage.normalizeTags(els.editTagsInput.value),
      color: state.editColor
    });

    closeEditModal();
    await loadAll();
    showSnack('Timestamp updated');
  });

  // Cloud modal listeners
  els.cloudBtn.addEventListener('click', openCloudModal);
  els.closeCloudModalBtn.addEventListener('click', closeCloudModal);
  els.cancelCloudModalBtn.addEventListener('click', closeCloudModal);
  els.cloudModalBackdrop.addEventListener('click', (e) => {
    if (e.target === els.cloudModalBackdrop) closeCloudModal();
  });

  els.cloudForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const endpoint = els.cloudEndpointInput.value.trim();
    const token = els.cloudTokenInput.value.trim();
    if (!endpoint || !token) {
      showSnack('Enter both Worker URL and API token');
      return;
    }
    els.cloudConnectBtn.disabled = true;
    els.cloudConnectBtn.textContent = 'Connecting…';
    const res = await api.sendRuntimeMessage({ type: MESSAGES.SYNC_CONNECT, endpoint, token });
    await loadAll();
    els.cloudConnectBtn.disabled = false;
    els.cloudConnectBtn.textContent = 'Connect & Sync';
    showSnack(res?.ok ? `Connected & synced (${res.videosCount ?? 0} videos)` : res?.error || 'Connection failed');
  });

  els.modalSyncNowBtn.addEventListener('click', async () => {
    const res = await api.sendRuntimeMessage({ type: MESSAGES.SYNC_NOW, full: false });
    await loadAll();
    showSnack(res?.ok ? 'Synced with Cloudflare D1' : res?.error || 'Sync failed');
  });

  els.modalFullRestoreBtn.addEventListener('click', async () => {
    const res = await api.sendRuntimeMessage({ type: MESSAGES.SYNC_NOW, full: true });
    await loadAll();
    showSnack(res?.ok ? `Restored ${res.videosCount ?? 0} videos` : res?.error || 'Restore failed');
  });

  els.modalDisconnectBtn.addEventListener('click', async () => {
    await api.sendRuntimeMessage({ type: MESSAGES.SYNC_DISCONNECT });
    els.cloudEndpointInput.value = '';
    els.cloudTokenInput.value = '';
    await loadAll();
    showSnack('Disconnected cloud sync');
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      if (!els.editModalBackdrop.hidden) closeEditModal();
      if (!els.cloudModalBackdrop.hidden) closeCloudModal();
    }
  });

  api.onStorageChanged((_changes, areaName) => {
    if (areaName === 'local') loadAll();
  });

  loadAll();
})(typeof globalThis !== 'undefined' ? globalThis : this);
