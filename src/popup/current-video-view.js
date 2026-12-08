/* Popup — "This video" tab view controller (simple by default, More toggle, thumbnails, disabled empty actions) */
(function (root) {
  'use strict';

  const ns = root.YTStamp = root.YTStamp || {};
  const { ICONS, COLORS, HIGHLIGHT_PALETTE, MESSAGES } = ns.constants;
  const {
    formatTime,
    formatStampRange,
    getStampDisplayLabel,
    coerceTimeSeconds,
    isRangeStamp,
    sortStamps,
    formatStampsForCopy,
    getThumbnailUrl
  } = ns.time;
  const { escapeHtml, copyText, downloadJson, bindDeleteConfirm, bindTimeInput } = ns.dom;
  const storage = ns.storage;
  const storyboard = ns.storyboard;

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
    let moreOpen = false;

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
      composerMore: document.getElementById('composerMore'),
      toggleMoreBtn: document.getElementById('toggleMoreBtn'),
      noteInput: document.getElementById('noteInput'),
      colorSwatches: document.getElementById('colorSwatches'),
      tagsInput: document.getElementById('tagsInput'),
      detailsInput: document.getElementById('detailsInput'),
      cancelEditBtn: document.getElementById('cancelEditBtn'),
      submitBtn: document.getElementById('submitBtn'),
      stampsList: document.getElementById('stampsList'),
      copyListBtn: document.getElementById('copyListBtn'),
      exportVideoBtn: document.getElementById('exportVideoBtn'),
      clearVideoBtn: document.getElementById('clearVideoBtn')
    };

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

    function setMoreOpen(open) {
      moreOpen = Boolean(open);
      els.composerMore.hidden = !moreOpen;
      els.toggleMoreBtn.textContent = moreOpen ? 'Less ▴' : 'More ▾';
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
        const startSec = coerceTimeSeconds(els.startInput.value, video.duration || 0)?.seconds ?? video.currentTime ?? 0;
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
      setMoreOpen(false);
      setColor(getState().settings?.defaultColor || COLORS.YELLOW);

      const { video } = getState();
      if (video) els.startInput.value = formatTime(video.currentTime || 0);
      setMode('point');
    }

    function startEdit(stamp, index) {
      editingId = stamp.id;
      const isRange = isRangeStamp(stamp);
      els.startInput.value = formatTime(stamp.time);
      els.endInput.value = isRange ? formatTime(stamp.endTime) : '';
      els.noteInput.value = stamp.label || '';
      els.noteInput.placeholder = `Timestamp #${(index ?? 0) + 1}`;
      els.tagsInput.value = (stamp.tags || []).join(', ');
      els.detailsInput.value = stamp.notes || '';
      setColor(stamp.color || COLORS.YELLOW);
      setMoreOpen(true);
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

      const empty = stamps.length === 0;
      els.copyListBtn.disabled = empty;
      els.exportVideoBtn.disabled = empty;
      els.clearVideoBtn.disabled = empty;

      if (!editingId) {
        els.noteInput.placeholder = `Timestamp #${stamps.length + 1}`;
      }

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

      const duration = getState().video?.duration || 0;
      const fallbackUrl = getThumbnailUrl(videoId);
      stamps.forEach((stamp, index) => {
        const isRange = isRangeStamp(stamp);
        const displayLabel = getStampDisplayLabel(stamp, index);
        const labelHtml = `<div class="stamp-row__note${stamp.label ? '' : ' stamp-row__note--empty'}">${escapeHtml(displayLabel)}</div>`;
        const detailsHtml = stamp.notes
          ? `<div class="stamp-row__details">${escapeHtml(stamp.notes)}</div>`
          : '';
        const tagsHtml = stamp.tags?.length
          ? `<div class="stamp-row__tags">${stamp.tags.map((t) => `<span class="mini-tag">#${escapeHtml(t)}</span>`).join('')}</div>`
          : '';

        const row = document.createElement('div');
        row.className = 'stamp-row';
        row.innerHTML =
          '<div class="stamp-row__thumb ytstamp-thumb--loading" aria-hidden="true"></div>' +
          '<div class="stamp-row__content">' +
          '  <div class="stamp-row__top">' +
          `    <span class="stamp-chip">${escapeHtml(formatStampRange(stamp))}</span>` +
          (isRange ? '<span class="stamp-tag">Range</span>' : '') +
          '  </div>' +
          labelHtml +
          detailsHtml +
          tagsHtml +
          '</div>' +
          '<div class="stamp-row__actions">' +
          `  <button type="button" class="row-icon-btn" data-action="edit" title="Edit">${ICONS.edit}</button>` +
          `  <button type="button" class="row-icon-btn" data-action="delete" title="Delete">${ICONS.trash}</button>` +
          '</div>';

        storyboard?.applyTimestampThumbnail(row.querySelector('.stamp-row__thumb'), {
          videoId,
          time: stamp.time,
          duration,
          minWidth: 160,
          fallbackUrl
        });

        row.addEventListener('click', () => sendToActiveTab({ type: MESSAGES.SEEK, time: stamp.time }));
        row.querySelector('[data-action="edit"]').addEventListener('click', (e) => {
          e.stopPropagation();
          startEdit(stamp, index);
        });
        bindDeleteConfirm(row.querySelector('[data-action="delete"]'), async () => {
          await storage.deleteStamp(videoId, stamp.id);
          await onRefreshStorage();
          onNotify(`Removed ${formatStampRange(stamp)}`);
        });

        els.stampsList.appendChild(row);
      });
    }

    async function commitFolder() {
      const { video } = getState();
      if (!video?.videoId) return;
      const folderVal = storage.normalizeFolder(els.folderInput.value);
      const record = getCurrentRecord();
      if (!record || folderVal === (record.folder || '')) return;

      await storage.updateVideoFolder(video, folderVal);
      await onRefreshStorage();
      onNotify(folderVal ? `Moved to "${folderVal}"` : 'Removed from folder');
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
    els.toggleMoreBtn.addEventListener('click', () => setMoreOpen(!moreOpen));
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

    bindTimeInput(els.startInput, { getMaxSeconds: () => getState().video?.duration || 0, allowEmpty: false });
    bindTimeInput(els.endInput, { getMaxSeconds: () => getState().video?.duration || 0, allowEmpty: true });
    els.tagsInput.addEventListener('blur', () => {
      els.tagsInput.value = storage.normalizeTags(els.tagsInput.value).join(', ');
    });

    els.stampForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const { video } = getState();
      if (!video?.videoId) return;

      const maxDur = video.duration || 0;
      const startParsed = coerceTimeSeconds(els.startInput.value, maxDur);
      if (!startParsed) {
        els.startInput.value = formatTime(video.currentTime || 0);
        els.startInput.focus();
        onNotify('Enter a valid time (e.g. 1:24)');
        return;
      }
      els.startInput.value = startParsed.formatted;

      let startSec = startParsed.seconds;
      let endSec = null;
      if (mode === 'range') {
        const endParsed = coerceTimeSeconds(els.endInput.value, maxDur);
        if (endParsed) {
          els.endInput.value = endParsed.formatted;
          if (Math.abs(endParsed.seconds - startSec) > 0.5) {
            if (endParsed.seconds < startSec) {
              [startSec, endSec] = [endParsed.seconds, startSec];
            } else {
              endSec = endParsed.seconds;
            }
          }
        }
      }

      const wasEdit = Boolean(editingId);
      let thumb = undefined;
      if (!wasEdit && Math.abs(startSec - (video.currentTime || 0)) <= 2.5) {
        const frameRes = await sendToActiveTab({ type: MESSAGES.CAPTURE_FRAME });
        if (frameRes?.thumb) thumb = frameRes.thumb;
      }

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
          color: selectedColor,
          ...(thumb ? { thumb } : {})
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
      if (stamps.length === 0) return;
      const ok = await copyText(formatStampsForCopy(stamps, getState().video?.title));
      onNotify(ok ? `Copied ${stamps.length} timestamp${stamps.length === 1 ? '' : 's'}` : 'Clipboard copy failed');
    });

    els.exportVideoBtn.addEventListener('click', () => {
      const { video, videosMap } = getState();
      const stamps = getCurrentStamps();
      if (!video || stamps.length === 0) return;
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
