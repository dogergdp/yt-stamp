/* Popup — "This video" tab view controller (colors, tags, folder, rich notes) */
(function (root) {
  'use strict';

  const ns = root.YTStamp = root.YTStamp || {};
  const { ICONS, COLORS, HIGHLIGHT_PALETTE, MESSAGES } = ns.constants;
  const {
    formatTime,
    formatStampRange,
    parseTime,
    isRangeStamp,
    sortStamps,
    formatStampsForCopy,
    getThumbnailUrl
  } = ns.time;
  const { escapeHtml, copyText, downloadJson } = ns.dom;
  const storage = ns.storage;

  function createCurrentVideoView({
    getState,
    sendToActiveTab,
    onRefreshStorage,
    onGoToLibrary,
    onNotify
  }) {
    let mode = 'point';
    let selectedColor = COLORS.YELLOW;
    let editingId = null;
    let confirmClear = false;
    let detailsOpen = false;

    const els = {
      countBadge: document.getElementById('currentCountBadge'),
      notOnYouTube: document.getElementById('notOnYouTube'),
      activeVideoWrap: document.getElementById('activeVideoWrap'),
      goToLibraryBtn: document.getElementById('goToLibraryBtn'),
      videoThumb: document.getElementById('videoThumb'),
      liveTimePill: document.getElementById('liveTimePill'),
      videoTitle: document.getElementById('videoTitle'),
      videoChannel: document.getElementById('videoChannel'),
      folderInput: document.getElementById('videoFolderInput'),
      folderSuggestions: document.getElementById('folderSuggestions'),
      stampForm: document.getElementById('stampForm'),
      modeBtns: document.querySelectorAll('.segmented__btn'),
      liveRangeBtn: document.getElementById('liveRangeBtn'),
      liveRangeText: document.getElementById('liveRangeText'),
      startInput: document.getElementById('startInput'),
      endInput: document.getElementById('endInput'),
      endBox: document.getElementById('endBox'),
      timeSep: document.getElementById('timeSep'),
      syncStartBtn: document.getElementById('syncStartBtn'),
      syncEndBtn: document.getElementById('syncEndBtn'),
      noteInput: document.getElementById('noteInput'),
      colorSwatches: document.getElementById('colorSwatches'),
      tagsInput: document.getElementById('tagsInput'),
      detailsBox: document.getElementById('detailsBox'),
      detailsInput: document.getElementById('detailsInput'),
      toggleDetailsBtn: document.getElementById('toggleDetailsBtn'),
      cancelEditBtn: document.getElementById('cancelEditBtn'),
      submitBtn: document.getElementById('submitBtn'),
      stampsList: document.getElementById('stampsList'),
      copyListBtn: document.getElementById('copyListBtn'),
      exportVideoBtn: document.getElementById('exportVideoBtn'),
      clearVideoBtn: document.getElementById('clearVideoBtn')
    };

    /* -------------------- Color Swatches -------------------- */

    function initColorSwatches() {
      els.colorSwatches.innerHTML = HIGHLIGHT_PALETTE.map(
        (c) =>
          `<button type="button" class="swatch${c.hex === selectedColor ? ' is-selected' : ''}" ` +
          `data-color="${c.hex}" title="${escapeHtml(c.name)}" aria-label="${escapeHtml(c.name)}" ` +
          `style="background:${c.hex}"></button>`
      ).join('');

      els.colorSwatches.querySelectorAll('[data-color]').forEach((btn) => {
        btn.addEventListener('click', () => setColor(btn.dataset.color));
      });
    }

    function setColor(hex) {
      selectedColor = hex || COLORS.YELLOW;
      els.colorSwatches.querySelectorAll('[data-color]').forEach((btn) => {
        btn.classList.toggle('is-selected', btn.dataset.color === selectedColor);
      });
    }

    function setDetailsOpen(open) {
      detailsOpen = Boolean(open);
      els.detailsBox.hidden = !detailsOpen;
      els.toggleDetailsBtn.textContent = detailsOpen ? 'Hide notes' : '+ Add notes';
    }

    function getCurrentRecord() {
      const { video, videosMap } = getState();
      return video?.videoId ? videosMap[video.videoId] || null : null;
    }

    function getCurrentStamps() {
      const rec = getCurrentRecord();
      return rec?.stamps ? sortStamps(rec.stamps) : [];
    }

    function setMode(nextMode) {
      mode = nextMode === 'range' ? 'range' : 'point';
      els.modeBtns.forEach((btn) => {
        btn.classList.toggle('is-selected', btn.dataset.mode === mode);
      });

      const isRange = mode === 'range';
      els.endBox.hidden = !isRange;
      els.timeSep.hidden = !isRange;

      const { video } = getState();
      if (isRange && !els.endInput.value.trim() && video) {
        const startSec = parseTime(els.startInput.value) ?? video.currentTime ?? 0;
        const maxDur = video.duration > 0 ? video.duration : startSec + 15;
        els.endInput.value = formatTime(Math.min(startSec + 15, maxDur));
      }
    }

    function resetComposer() {
      editingId = null;
      els.submitBtn.textContent = 'Highlight';
      els.cancelEditBtn.hidden = true;
      els.noteInput.value = '';
      els.tagsInput.value = '';
      els.detailsInput.value = '';
      els.endInput.value = '';
      setDetailsOpen(false);
      setColor(getState().settings?.defaultColor || COLORS.YELLOW);

      const { video } = getState();
      if (video) els.startInput.value = formatTime(video.currentTime || 0);
      setMode('point');
    }

    function startEdit(stamp) {
      editingId = stamp.id;
      const isRange = isRangeStamp(stamp);
      els.startInput.value = formatTime(stamp.time);
      els.endInput.value = isRange ? formatTime(stamp.endTime) : '';
      els.noteInput.value = stamp.label || '';
      els.tagsInput.value = (stamp.tags || []).join(', ');
      els.detailsInput.value = stamp.notes || '';
      setDetailsOpen(Boolean(stamp.notes));
      setColor(stamp.color || COLORS.YELLOW);
      els.submitBtn.textContent = 'Save';
      els.cancelEditBtn.hidden = false;
      setMode(isRange ? 'range' : 'point');
      els.noteInput.focus();
    }

    function syncStartInputIfIdle(seconds) {
      if (!editingId) {
        els.startInput.value = formatTime(seconds || 0);
      }
    }

    function renderFolderSuggestions(folders) {
      els.folderSuggestions.innerHTML = folders
        .map((f) => `<option value="${escapeHtml(f)}"></option>`)
        .join('');
    }

    function render() {
      const { video, folders } = getState();
      const hasVideo = Boolean(video?.videoId);

      els.notOnYouTube.hidden = hasVideo;
      els.activeVideoWrap.hidden = !hasVideo;

      const stamps = getCurrentStamps();
      els.countBadge.textContent = String(stamps.length);
      if (!hasVideo) return;

      const record = getCurrentRecord();
      els.videoTitle.textContent = video.title || 'YouTube Video';
      els.videoChannel.textContent = video.channel || 'youtube.com';
      els.liveTimePill.textContent = formatTime(video.currentTime || 0);

      renderFolderSuggestions(folders || []);
      if (document.activeElement !== els.folderInput) {
        els.folderInput.value = record?.folder || '';
      }

      const thumbUrl = getThumbnailUrl(video.videoId);
      if (els.videoThumb.getAttribute('src') !== thumbUrl) {
        els.videoThumb.src = thumbUrl;
      }

      const recording = video.activeRangeStart !== null && video.activeRangeStart !== undefined;
      els.liveRangeBtn.classList.toggle('is-recording', recording);
      els.liveRangeText.textContent = recording
        ? `Set end (${formatTime(video.activeRangeStart)}–)`
        : 'In → Out';

      renderList(stamps, video.videoId);
    }

    function renderList(stamps, videoId) {
      els.stampsList.innerHTML = '';

      if (stamps.length === 0) {
        const empty = document.createElement('div');
        empty.className = 'list-empty';
        empty.textContent = 'No highlights yet. Click Highlight above or press Alt+M on YouTube.';
        els.stampsList.appendChild(empty);
        return;
      }

      for (const stamp of stamps) {
        const isRange = isRangeStamp(stamp);
        const color = stamp.color || COLORS.YELLOW;
        const detailsHtml = stamp.notes
          ? `<div class="stamp-row__details">${escapeHtml(stamp.notes)}</div>`
          : '';
        const tagsHtml = stamp.tags?.length
          ? `<div class="stamp-row__tags">${stamp.tags.map((t) => `<span class="mini-tag">#${escapeHtml(t)}</span>`).join('')}</div>`
          : '';

        const row = document.createElement('div');
        row.className = 'stamp-row';
        row.innerHTML =
          `<span class="stamp-row__bar" style="background:${escapeHtml(color)}"></span>` +
          '<div class="stamp-row__content">' +
          '  <div class="stamp-row__top">' +
          `    <span class="stamp-chip">${escapeHtml(formatStampRange(stamp))}</span>` +
          (isRange ? '<span class="stamp-tag">Range</span>' : '') +
          '  </div>' +
          `  <div class="stamp-row__note${stamp.label ? '' : ' stamp-row__note--empty'}">${escapeHtml(stamp.label || 'Highlighted moment')}</div>` +
          detailsHtml +
          tagsHtml +
          '</div>' +
          '<div class="stamp-row__actions">' +
          `  <button type="button" class="row-icon-btn" data-action="edit" title="Edit">${ICONS.edit}</button>` +
          `  <button type="button" class="row-icon-btn" data-action="delete" title="Delete">${ICONS.trash}</button>` +
          '</div>';

        row.addEventListener('click', () => sendToActiveTab({ type: MESSAGES.SEEK, time: stamp.time }));
        row.querySelector('[data-action="edit"]').addEventListener('click', (e) => {
          e.stopPropagation();
          startEdit(stamp);
        });
        row.querySelector('[data-action="delete"]').addEventListener('click', async (e) => {
          e.stopPropagation();
          await storage.deleteStamp(videoId, stamp.id);
          await onRefreshStorage();
          onNotify(`Removed ${formatStampRange(stamp)}`);
        });

        els.stampsList.appendChild(row);
      }
    }

    /* -------------------- Event Bindings -------------------- */

    async function commitFolder() {
      const { video } = getState();
      if (!video?.videoId) return;
      const folderVal = storage.normalizeFolder(els.folderInput.value);
      const record = getCurrentRecord();
      if (!record) return;
      if (folderVal === (record.folder || '')) return;

      await storage.updateVideoFolder(video, folderVal);
      await onRefreshStorage();
      onNotify(folderVal ? `Moved to folder "${folderVal}"` : 'Removed from folder');
    }

    els.folderInput.addEventListener('change', commitFolder);
    els.folderInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        els.folderInput.blur();
      }
    });

    els.goToLibraryBtn.addEventListener('click', onGoToLibrary);
    els.modeBtns.forEach((btn) => btn.addEventListener('click', () => setMode(btn.dataset.mode)));
    els.toggleDetailsBtn.addEventListener('click', () => setDetailsOpen(!detailsOpen));
    els.cancelEditBtn.addEventListener('click', resetComposer);

    els.syncStartBtn.addEventListener('click', () => {
      const { video } = getState();
      if (video) els.startInput.value = formatTime(video.currentTime || 0);
    });

    els.syncEndBtn.addEventListener('click', () => {
      const { video } = getState();
      if (video) els.endInput.value = formatTime(video.currentTime || 0);
    });

    els.liveRangeBtn.addEventListener('click', async () => {
      const { video } = getState();
      if (!video) return;
      const recording = video.activeRangeStart !== null && video.activeRangeStart !== undefined;

      if (!recording) {
        const res = await sendToActiveTab({ type: MESSAGES.START_RANGE });
        if (res?.ok) {
          video.activeRangeStart = res.activeRangeStart;
          render();
          onNotify(`Range start set at ${formatTime(res.activeRangeStart)}`);
        }
      } else {
        const res = await sendToActiveTab({ type: MESSAGES.FINISH_RANGE });
        if (res?.ok) {
          video.activeRangeStart = null;
          await onRefreshStorage();
          onNotify('Range highlighted on timeline');
        }
      }
    });

    els.stampForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const { video } = getState();
      if (!video?.videoId) return;

      const startSec = parseTime(els.startInput.value);
      if (startSec === null) {
        els.startInput.focus();
        onNotify('Enter a valid time (e.g. 1:24)');
        return;
      }

      let endSec = null;
      if (mode === 'range') {
        const parsedEnd = parseTime(els.endInput.value);
        if (parsedEnd !== null && parsedEnd > startSec + 0.5) endSec = parsedEnd;
      }

      const wasEdit = Boolean(editingId);
      const folder = storage.normalizeFolder(els.folderInput.value);
      const result = await storage.upsertStamp(
        { ...video, folder },
        {
          id: editingId || undefined,
          time: startSec,
          endTime: endSec,
          label: els.noteInput.value,
          notes: els.detailsInput.value,
          tags: storage.normalizeTags(els.tagsInput.value),
          color: selectedColor
        }
      );

      resetComposer();
      await onRefreshStorage();
      if (result?.stamp) {
        onNotify(
          wasEdit
            ? `Updated ${formatStampRange(result.stamp)}`
            : `Highlighted ${formatStampRange(result.stamp)} on timeline`
        );
      }
    });

    els.copyListBtn.addEventListener('click', async () => {
      const stamps = getCurrentStamps();
      if (stamps.length === 0) {
        onNotify('No timestamps to copy');
        return;
      }
      const ok = await copyText(formatStampsForCopy(stamps, getState().video?.title));
      onNotify(ok ? `Copied ${stamps.length} timestamp${stamps.length === 1 ? '' : 's'}` : 'Clipboard copy failed');
    });

    els.exportVideoBtn.addEventListener('click', () => {
      const { video, videosMap } = getState();
      const stamps = getCurrentStamps();
      if (!video || stamps.length === 0) {
        onNotify('No timestamps to export');
        return;
      }
      downloadJson(
        { exportedAt: new Date().toISOString(), videos: { [video.videoId]: videosMap[video.videoId] } },
        `yt-stamp-${video.videoId}.json`
      );
      onNotify('Exported video JSON');
    });

    els.clearVideoBtn.addEventListener('click', async () => {
      const { video } = getState();
      if (!video || getCurrentStamps().length === 0) return;

      if (!confirmClear) {
        confirmClear = true;
        els.clearVideoBtn.textContent = 'Confirm?';
        setTimeout(() => {
          confirmClear = false;
          els.clearVideoBtn.textContent = 'Clear';
        }, 3000);
        return;
      }

      confirmClear = false;
      els.clearVideoBtn.textContent = 'Clear';
      await storage.clearVideoStamps(video.videoId);
      await onRefreshStorage();
      onNotify('Cleared all highlights for this video');
    });

    initColorSwatches();

    return { render, syncStartInputIfIdle };
  }

  ns.createCurrentVideoView = createCurrentVideoView;
})(typeof globalThis !== 'undefined' ? globalThis : this);
