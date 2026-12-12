/* Simplified YouTube Chapters-style watch-page Timestamps panel with per-stamp thumbnails */
(function (root) {
  'use strict';

  const ns = root.YTStamp = root.YTStamp || {};
  const { ICONS, COLORS, HIGHLIGHT_PALETTE } = ns.constants;
  const { formatTime, formatStampRange, getStampDisplayLabel, coerceTimeSeconds, hasDuplicateStamp, isRangeStamp, isStampActiveAt, getThumbnailUrl } = ns.time;
  const { escapeHtml, isEditableTarget, bindDeleteConfirm, bindTimeInput } = ns.dom;
  const storage = ns.storage;
  const storyboard = ns.storyboard;
  const yt = ns.youtube;

  function renderSwatchesHtml(selectedHex) {
    return HIGHLIGHT_PALETTE.map(
      (c) =>
        `<button type="button" class="ytstamp-swatch${c.hex === selectedHex ? ' is-selected' : ''}" ` +
        `data-color="${c.hex}" title="${escapeHtml(c.name)}" aria-label="${escapeHtml(c.name)}" ` +
        `style="background:${c.hex}"></button>`
    ).join('');
  }

  function createEngagementPanel({
    getState,
    onSaveStamp,
    onDeleteStamp,
    onSeek,
    onToggleLiveRange,
    onCopyAll,
    onExportVideo,
    onOpenManager,
    onHistoryBack,
    onHistoryForward,
    onToggleCollapsed
  }) {
    let panelEl = null;
    let editingId = null;
    let moreOpen = false;
    let selectedColor = COLORS.YELLOW;
    let warningText = '';
    let warningTimer = null;

    function unmount() {
      panelEl?.remove();
      panelEl = null;
    }

    function setMoreOpen(open) {
      moreOpen = Boolean(open);
      if (!panelEl) return;
      panelEl.querySelector('[data-role="c-more"]').hidden = !moreOpen;
      panelEl.querySelector('[data-action="toggle-more"]').textContent = moreOpen
        ? 'Less ▴'
        : 'More ▾';
    }

    function setSelectedColor(hex) {
      selectedColor = hex || COLORS.YELLOW;
      if (!panelEl) return;
      panelEl.querySelectorAll('[data-color]').forEach((btn) => {
        btn.classList.toggle('is-selected', btn.dataset.color === selectedColor);
      });
    }

    function ensureMounted() {
      const { videoId, settings } = getState();
      if (!videoId || !yt.isWatchPage() || !settings.showSidePanel) {
        unmount();
        return;
      }

      const container = yt.getSecondaryContainerEl();
      if (!container) return;
      if (panelEl && container.contains(panelEl)) return;

      container.querySelector('.ytstamp-panel')?.remove();
      panelEl = document.createElement('section');
      panelEl.className = 'ytstamp-panel';
      if (settings.panelCollapsed) panelEl.classList.add('is-collapsed');

      panelEl.innerHTML =
        '<div class="ytstamp-panel__header">' +
        '  <div class="ytstamp-panel__title-group" data-action="toggle-collapse">' +
        `    <span class="ytstamp-panel__emblem">${ICONS.stamp}</span>` +
        '    <h2 class="ytstamp-panel__title">Timestamps</h2>' +
        '    <span class="ytstamp-panel__count" data-role="panel-count">0</span>' +
        '  </div>' +
        '  <div class="ytstamp-panel__header-actions">' +
        `    <button type="button" class="ytstamp-panel__icon-btn" data-action="copy-all" title="Copy timestamps" disabled>${ICONS.copy}</button>` +
        `    <button type="button" class="ytstamp-panel__icon-btn" data-action="export" title="Download JSON" disabled>${ICONS.download}</button>` +
        `    <button type="button" class="ytstamp-panel__icon-btn" data-action="open-manager" title="Open full manager">${ICONS.external}</button>` +
        `    <button type="button" class="ytstamp-panel__icon-btn" data-action="toggle-collapse" title="Expand / collapse"><span class="ytstamp-panel__chevron">${ICONS.chevronDown}</span></button>` +
        '  </div>' +
        '</div>' +
        '<div class="ytstamp-panel__content">' +
        '  <div class="ytstamp-panel__toolbar">' +
        `    <button type="button" class="ytstamp-yt-pill ytstamp-yt-pill--primary" data-action="open-composer">${ICONS.plus}<span>Mark</span><span class="ytstamp-yt-pill__time" data-role="btn-time">0:00</span></button>` +
        `    <button type="button" class="ytstamp-yt-pill ytstamp-yt-pill--secondary" data-action="toggle-range">${ICONS.range}<span data-role="range-label">Range</span></button>` +
        '    <div class="ytstamp-panel__history">' +
        `      <button type="button" class="ytstamp-panel__icon-btn ytstamp-panel__nav-btn" data-action="history-back" title="No previous position" aria-label="Back to previous position" disabled>${ICONS.arrowLeft}</button>` +
        `      <button type="button" class="ytstamp-panel__icon-btn ytstamp-panel__nav-btn" data-action="history-forward" title="No next position" aria-label="Forward to next position" disabled>${ICONS.arrowRight}</button>` +
        '    </div>' +
        '  </div>' +
        '  <form class="ytstamp-panel__composer" data-role="composer">' +
        '    <div class="ytstamp-panel__composer-row">' +
        '      <input type="text" class="ytstamp-panel__input ytstamp-panel__input--time" data-role="c-start" placeholder="0:00" aria-label="Start time" />' +
        '      <input type="text" class="ytstamp-panel__input ytstamp-panel__input--time" data-role="c-end" placeholder="End (opt)" aria-label="End time (optional)" />' +
        '      <button type="button" class="ytstamp-panel__more-btn" data-action="toggle-more">More ▾</button>' +
        '    </div>' +
        '    <div class="ytstamp-panel__notice" data-role="c-notice" aria-live="polite"></div>' +
        '    <div class="ytstamp-panel__more" data-role="c-more" hidden>' +
        '      <input type="text" class="ytstamp-panel__input" data-role="c-note" placeholder="Label (optional)" maxlength="240" aria-label="Label" />' +
        '      <div class="ytstamp-panel__composer-row">' +
        `        <div class="ytstamp-swatches" data-role="c-swatches">${renderSwatchesHtml(COLORS.YELLOW)}</div>` +
        '        <input type="text" class="ytstamp-panel__input" data-role="c-tags" placeholder="Tags (comma-separated)" aria-label="Tags" />' +
        '      </div>' +
        '      <textarea class="ytstamp-panel__input" data-role="c-details" rows="2" placeholder="Notes (optional)..." maxlength="2000" aria-label="Notes"></textarea>' +
        '    </div>' +
        '    <div class="ytstamp-panel__composer-actions">' +
        '      <button type="button" class="ytstamp-yt-pill ytstamp-yt-pill--secondary" data-action="cancel-composer">Cancel</button>' +
        '      <button type="button" class="ytstamp-yt-pill ytstamp-yt-pill--primary" data-role="c-submit">Highlight</button>' +
        '    </div>' +
        '  </form>' +
        '  <div class="ytstamp-panel__list" data-role="panel-list"></div>' +
        '</div>';

      bindEvents(panelEl);
      container.prepend(panelEl);
      render();
    }

    function bindEvents(panel) {
      panel.addEventListener('keydown', (e) => {
        if (isEditableTarget(e.target)) {
          e.stopPropagation();
          if (e.key === 'Escape') closeComposer();
        }
      });

      panel.querySelectorAll('[data-action="toggle-collapse"]').forEach((el) => {
        el.addEventListener('click', () => {
          const nextCollapsed = !panel.classList.contains('is-collapsed');
          panel.classList.toggle('is-collapsed', nextCollapsed);
          onToggleCollapsed(nextCollapsed);
        });
      });

      panel.querySelector('[data-action="toggle-more"]').addEventListener('click', () => setMoreOpen(!moreOpen));
      panel.querySelectorAll('[data-color]').forEach((btn) => {
        btn.addEventListener('click', () => setSelectedColor(btn.dataset.color));
      });

      panel.querySelector('[data-action="copy-all"]').addEventListener('click', onCopyAll);
      panel.querySelector('[data-action="export"]').addEventListener('click', onExportVideo);
      panel.querySelector('[data-action="open-manager"]').addEventListener('click', onOpenManager);
      panel.querySelector('[data-action="history-back"]').addEventListener('click', onHistoryBack);
      panel.querySelector('[data-action="history-forward"]').addEventListener('click', onHistoryForward);
      panel.querySelector('[data-action="open-composer"]').addEventListener('click', () => openComposer());
      panel.querySelector('[data-action="toggle-range"]').addEventListener('click', onToggleLiveRange);
      panel.querySelector('[data-action="cancel-composer"]').addEventListener('click', closeComposer);

      const startInputEl = panel.querySelector('[data-role="c-start"]');
      const endInputEl = panel.querySelector('[data-role="c-end"]');
      const tagsInputEl = panel.querySelector('[data-role="c-tags"]');

      bindTimeInput(startInputEl, {
        getMaxSeconds: () => yt.getDuration(),
        allowEmpty: false,
        onWarning: showTransientWarning,
        onChange: renderValidationState
      });
      bindTimeInput(endInputEl, {
        getMaxSeconds: () => yt.getDuration(),
        allowEmpty: true,
        onWarning: showTransientWarning,
        onChange: renderValidationState
      });
      tagsInputEl.addEventListener('blur', () => {
        tagsInputEl.value = storage.normalizeTags(tagsInputEl.value).join(', ');
      });

      panel.querySelector('[data-role="composer"]').addEventListener('submit', (e) => {
        e.preventDefault();
      });

      panel.querySelector('[data-role="c-submit"]').addEventListener('click', async () => {
        const check = evaluateComposerState();
        if (!check.valid) {
          renderValidationState();
          return;
        }

        startInputEl.value = formatTime(check.startSec);
        if (check.endSec !== null) endInputEl.value = formatTime(check.endSec);

        const label = panel.querySelector('[data-role="c-note"]').value;
        const tags = storage.normalizeTags(tagsInputEl.value);
        const notes = panel.querySelector('[data-role="c-details"]').value;
        const color = selectedColor;
        const wasEdit = Boolean(editingId);
        const id = editingId || undefined;

        closeComposer();
        await onSaveStamp({ id, time: check.startSec, endTime: check.endSec, label, tags, notes, color }, wasEdit);
      });
    }

    function showTransientWarning(msg) {
      warningText = msg || '';
      clearTimeout(warningTimer);
      renderValidationState();
      if (warningText) {
        warningTimer = setTimeout(() => {
          warningText = '';
          renderValidationState();
        }, 2200);
      }
    }

    function evaluateComposerState() {
      if (!panelEl) return { valid: false, error: '' };
      const startRaw = panelEl.querySelector('[data-role="c-start"]').value;
      const endRaw = panelEl.querySelector('[data-role="c-end"]').value;
      const maxDur = yt.getDuration();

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

      if (hasDuplicateStamp(getState().stamps, { time: startSec, endTime: endSec, ignoreId: editingId })) {
        return { valid: false, error: 'Already exists' };
      }

      return { valid: true, error: '', startSec, endSec };
    }

    function renderValidationState() {
      if (!panelEl) return;
      const check = evaluateComposerState();
      panelEl.querySelector('[data-role="c-notice"]').textContent = warningText || check.error || '';
      panelEl.querySelector('[data-role="c-submit"]').disabled = !check.valid;
    }

    function openComposer(editStamp) {
      if (!panelEl) return;
      panelEl.classList.remove('is-collapsed');

      const startInput = panelEl.querySelector('[data-role="c-start"]');
      const endInput = panelEl.querySelector('[data-role="c-end"]');
      const noteInput = panelEl.querySelector('[data-role="c-note"]');
      const tagsInput = panelEl.querySelector('[data-role="c-tags"]');
      const detailsInput = panelEl.querySelector('[data-role="c-details"]');
      const submitBtn = panelEl.querySelector('[data-role="c-submit"]');

      if (editStamp) {
        const idx = getState().stamps.findIndex((s) => s.id === editStamp.id);
        editingId = editStamp.id;
        startInput.value = formatTime(editStamp.time);
        endInput.value = isRangeStamp(editStamp) ? formatTime(editStamp.endTime) : '';
        noteInput.value = editStamp.label || '';
        noteInput.placeholder = `Timestamp #${idx >= 0 ? idx + 1 : 1}`;
        tagsInput.value = (editStamp.tags || []).join(', ');
        detailsInput.value = editStamp.notes || '';
        setSelectedColor(editStamp.color || COLORS.YELLOW);
        setMoreOpen(true);
        submitBtn.textContent = 'Save';
      } else {
        const nextNum = (getState().stamps?.length || 0) + 1;
        editingId = null;
        startInput.value = formatTime(yt.getCurrentTime());
        endInput.value = '';
        noteInput.value = '';
        noteInput.placeholder = `Timestamp #${nextNum}`;
        tagsInput.value = '';
        detailsInput.value = '';
        setSelectedColor(getState().settings?.defaultColor || COLORS.YELLOW);
        setMoreOpen(false);
        submitBtn.textContent = 'Highlight';
      }

      panelEl.querySelector('[data-role="composer"]').classList.add('is-open');
      warningText = '';
      clearTimeout(warningTimer);
      renderValidationState();
      (editStamp ? noteInput : startInput).focus();
    }

    function closeComposer() {
      editingId = null;
      panelEl?.querySelector('[data-role="composer"]')?.classList.remove('is-open');
    }

    function renderToolbarState() {
      if (!panelEl) return;
      const { activeRangeStart, stamps, backHistory = [], forwardHistory = [] } = getState();
      const rangeBtn = panelEl.querySelector('[data-action="toggle-range"]');
      const rangeLabel = panelEl.querySelector('[data-role="range-label"]');
      const recording = activeRangeStart !== null;

      rangeBtn.classList.toggle('ytstamp-yt-pill--recording', recording);
      rangeBtn.classList.toggle('ytstamp-yt-pill--secondary', !recording);
      rangeLabel.textContent = recording ? `End (${formatTime(activeRangeStart)}–)` : 'Range';

      const empty = stamps.length === 0;
      panelEl.querySelector('[data-action="copy-all"]').disabled = empty;
      panelEl.querySelector('[data-action="export"]').disabled = empty;

      const backBtn = panelEl.querySelector('[data-action="history-back"]');
      const fwdBtn = panelEl.querySelector('[data-action="history-forward"]');
      if (backBtn) {
        const hasBack = backHistory.length > 0;
        backBtn.disabled = !hasBack;
        backBtn.title = hasBack
          ? `Back to ${formatTime(backHistory[backHistory.length - 1])}`
          : 'No previous position';
      }
      if (fwdBtn) {
        const hasFwd = forwardHistory.length > 0;
        fwdBtn.disabled = !hasFwd;
        fwdBtn.title = hasFwd
          ? `Forward to ${formatTime(forwardHistory[forwardHistory.length - 1])}`
          : 'No next position';
      }
    }

    function renderList() {
      if (!panelEl) return;
      const { videoId, stamps } = getState();
      const listEl = panelEl.querySelector('[data-role="panel-list"]');
      panelEl.querySelector('[data-role="panel-count"]').textContent = String(stamps.length);
      listEl.innerHTML = '';

      if (stamps.length === 0) {
        const empty = document.createElement('div');
        empty.className = 'ytstamp-panel__empty';
        empty.innerHTML = 'No timestamps yet. Click <strong>Mark</strong> or press <kbd>Alt</kbd>+<kbd>M</kbd>.';
        listEl.appendChild(empty);
        return;
      }

      const currentTime = yt.getCurrentTime();
      const duration = yt.getDuration();
      const fallbackUrl = videoId ? getThumbnailUrl(videoId) : '';

      stamps.forEach((stamp, index) => {
        const isRange = isRangeStamp(stamp);
        const active = isStampActiveAt(stamp, currentTime);
        const displayLabel = getStampDisplayLabel(stamp, index);
        const labelHtml = `<div class="ytstamp-row__label${stamp.label ? '' : ' ytstamp-row__label--empty'}">${escapeHtml(displayLabel)}</div>`;
        const notesHtml = stamp.notes
          ? `<div class="ytstamp-row__notes">${escapeHtml(stamp.notes)}</div>`
          : '';
        const tagsHtml = stamp.tags?.length
          ? `<div class="ytstamp-row__tags">${stamp.tags.map((t) => `<span class="ytstamp-tag-pill">#${escapeHtml(t)}</span>`).join('')}</div>`
          : '';

        const row = document.createElement('div');
        row.className = `ytstamp-row${active ? ' ytstamp-row--active' : ''}`;
        row.dataset.stampId = stamp.id;
        row.innerHTML =
          `<span class="ytstamp-row__index">${index + 1}</span>` +
          '<div class="ytstamp-row__thumb ytstamp-thumb--loading" aria-hidden="true"></div>' +
          '<div class="ytstamp-row__main">' +
          '  <div class="ytstamp-row__top">' +
          `    <span class="ytstamp-row__chip">${escapeHtml(formatStampRange(stamp))}</span>` +
          (isRange ? '<span class="ytstamp-row__tag">Range</span>' : '') +
          '  </div>' +
          labelHtml +
          notesHtml +
          tagsHtml +
          '</div>' +
          '<div class="ytstamp-row__actions">' +
          `  <button type="button" class="ytstamp-panel__icon-btn" data-action="edit" title="Edit">${ICONS.edit}</button>` +
          `  <button type="button" class="ytstamp-panel__icon-btn" data-action="delete" title="Delete">${ICONS.trash}</button>` +
          '</div>';

        const thumbEl = row.querySelector('.ytstamp-row__thumb');
        storyboard?.applyTimestampThumbnail(thumbEl, {
          videoId,
          time: stamp.time,
          duration,
          minWidth: 320,
          fallbackUrl
        });

        row.addEventListener('click', () => onSeek(stamp.time));
        row.querySelector('[data-action="edit"]').addEventListener('click', (e) => {
          e.stopPropagation();
          openComposer(stamp);
        });
        bindDeleteConfirm(row.querySelector('[data-action="delete"]'), () => onDeleteStamp(stamp.id));

        listEl.appendChild(row);
      });
    }

    function render() {
      renderToolbarState();
      renderList();
      renderValidationState();
    }

    function updateLiveTime(formattedTime) {
      if (!panelEl) return;
      const el = panelEl.querySelector('[data-role="btn-time"]');
      if (el && el.textContent !== formattedTime) el.textContent = formattedTime;
    }

    function setActiveStamp(activeId) {
      if (!panelEl) return;
      panelEl.querySelectorAll('.ytstamp-row[data-stamp-id]').forEach((el) => {
        el.classList.toggle('ytstamp-row--active', el.dataset.stampId === activeId);
      });
    }

    function isMounted() {
      return Boolean(panelEl && document.contains(panelEl));
    }

    return {
      ensureMounted,
      render,
      renderToolbarState,
      closeComposer,
      updateLiveTime,
      setActiveStamp,
      isMounted
    };
  }

  ns.createEngagementPanel = createEngagementPanel;
})(typeof globalThis !== 'undefined' ? globalThis : this);
