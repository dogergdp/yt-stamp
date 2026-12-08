/* YouTube watch-page collapsible Timestamps engagement panel */
(function (root) {
  'use strict';

  const ns = root.YTStamp = root.YTStamp || {};
  const { ICONS, COLORS, HIGHLIGHT_PALETTE } = ns.constants;
  const { formatTime, formatStampRange, parseTime, isRangeStamp, isStampActiveAt } = ns.time;
  const { escapeHtml, isEditableTarget } = ns.dom;
  const storage = ns.storage;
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
    onToggleCollapsed
  }) {
    let panelEl = null;
    let editingId = null;
    let selectedColor = COLORS.YELLOW;

    function unmount() {
      panelEl?.remove();
      panelEl = null;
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
        `    <span class="ytstamp-panel__emblem">${ICONS.stampFilled}</span>` +
        '    <h2 class="ytstamp-panel__title">Timestamps</h2>' +
        '    <span class="ytstamp-panel__count" data-role="panel-count">0</span>' +
        '  </div>' +
        '  <div class="ytstamp-panel__header-actions">' +
        `    <button type="button" class="ytstamp-panel__icon-btn" data-action="copy-all" title="Copy timestamps">${ICONS.copy}</button>` +
        `    <button type="button" class="ytstamp-panel__icon-btn" data-action="export" title="Export JSON">${ICONS.download}</button>` +
        `    <button type="button" class="ytstamp-panel__icon-btn" data-action="toggle-collapse" title="Expand / collapse"><span class="ytstamp-panel__chevron">${ICONS.chevronDown}</span></button>` +
        '  </div>' +
        '</div>' +
        '<div class="ytstamp-panel__content">' +
        '  <div class="ytstamp-panel__toolbar">' +
        `    <button type="button" class="ytstamp-yt-pill ytstamp-yt-pill--primary" data-action="open-composer">${ICONS.plus}<span>Mark</span><span class="ytstamp-yt-pill__time" data-role="btn-time">0:00</span></button>` +
        `    <button type="button" class="ytstamp-yt-pill ytstamp-yt-pill--secondary" data-action="toggle-range">${ICONS.range}<span data-role="range-label">Range</span></button>` +
        '  </div>' +
        '  <form class="ytstamp-panel__composer" data-role="composer">' +
        '    <div class="ytstamp-panel__composer-row">' +
        '      <input type="text" class="ytstamp-panel__input ytstamp-panel__input--time" data-role="c-start" placeholder="0:00" aria-label="Start time" />' +
        '      <input type="text" class="ytstamp-panel__input ytstamp-panel__input--time" data-role="c-end" placeholder="End (opt)" aria-label="End time (optional)" />' +
        '      <input type="text" class="ytstamp-panel__input" data-role="c-note" placeholder="Title..." maxlength="240" aria-label="Timestamp title" />' +
        '    </div>' +
        '    <div class="ytstamp-panel__composer-row">' +
        `      <div class="ytstamp-swatches" data-role="c-swatches">${renderSwatchesHtml(COLORS.YELLOW)}</div>` +
        '      <input type="text" class="ytstamp-panel__input" data-role="c-tags" placeholder="Tags (comma-separated)" aria-label="Tags" />' +
        '    </div>' +
        '    <textarea class="ytstamp-panel__input" data-role="c-details" rows="2" placeholder="Additional notes (optional)..." maxlength="2000" aria-label="Additional notes"></textarea>' +
        '    <div class="ytstamp-panel__composer-actions">' +
        '      <button type="button" class="ytstamp-yt-pill ytstamp-yt-pill--secondary" data-action="cancel-composer">Cancel</button>' +
        '      <button type="submit" class="ytstamp-yt-pill ytstamp-yt-pill--primary" data-role="c-submit">Highlight</button>' +
        '    </div>' +
        '  </form>' +
        '  <div class="ytstamp-panel__list" data-role="panel-list"></div>' +
        '  <div class="ytstamp-panel__footer">' +
        '    <span>Alt+M mark · Alt+Shift+M quick</span>' +
        '    <span>Alt+[ / ] jump</span>' +
        '  </div>' +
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

      panel.querySelectorAll('[data-color]').forEach((btn) => {
        btn.addEventListener('click', () => setSelectedColor(btn.dataset.color));
      });

      panel.querySelector('[data-action="copy-all"]').addEventListener('click', onCopyAll);
      panel.querySelector('[data-action="export"]').addEventListener('click', onExportVideo);
      panel.querySelector('[data-action="open-composer"]').addEventListener('click', () => openComposer());
      panel.querySelector('[data-action="toggle-range"]').addEventListener('click', onToggleLiveRange);
      panel.querySelector('[data-action="cancel-composer"]').addEventListener('click', closeComposer);

      panel.querySelector('[data-role="composer"]').addEventListener('submit', async (e) => {
        e.preventDefault();
        const startInput = panel.querySelector('[data-role="c-start"]');
        const startSec = parseTime(startInput.value);
        if (startSec === null) {
          startInput.focus();
          return;
        }

        const endRaw = panel.querySelector('[data-role="c-end"]').value.trim();
        const parsedEnd = endRaw ? parseTime(endRaw) : null;
        const endSec = parsedEnd !== null && parsedEnd > startSec + 0.5 ? parsedEnd : null;
        const label = panel.querySelector('[data-role="c-note"]').value;
        const tags = storage.normalizeTags(panel.querySelector('[data-role="c-tags"]').value);
        const notes = panel.querySelector('[data-role="c-details"]').value;
        const color = selectedColor;
        const wasEdit = Boolean(editingId);
        const id = editingId || undefined;

        closeComposer();
        await onSaveStamp({ id, time: startSec, endTime: endSec, label, tags, notes, color }, wasEdit);
      });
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
        editingId = editStamp.id;
        startInput.value = formatTime(editStamp.time);
        endInput.value = isRangeStamp(editStamp) ? formatTime(editStamp.endTime) : '';
        noteInput.value = editStamp.label || '';
        tagsInput.value = (editStamp.tags || []).join(', ');
        detailsInput.value = editStamp.notes || '';
        setSelectedColor(editStamp.color || COLORS.YELLOW);
        submitBtn.textContent = 'Save';
      } else {
        editingId = null;
        startInput.value = formatTime(yt.getCurrentTime());
        endInput.value = '';
        noteInput.value = '';
        tagsInput.value = '';
        detailsInput.value = '';
        setSelectedColor(getState().settings?.defaultColor || COLORS.YELLOW);
        submitBtn.textContent = 'Highlight';
      }

      panelEl.querySelector('[data-role="composer"]').classList.add('is-open');
      noteInput.focus();
    }

    function closeComposer() {
      editingId = null;
      panelEl?.querySelector('[data-role="composer"]')?.classList.remove('is-open');
    }

    function renderToolbarState() {
      if (!panelEl) return;
      const { activeRangeStart } = getState();
      const rangeBtn = panelEl.querySelector('[data-action="toggle-range"]');
      const rangeLabel = panelEl.querySelector('[data-role="range-label"]');
      const recording = activeRangeStart !== null;

      rangeBtn.classList.toggle('ytstamp-yt-pill--recording', recording);
      rangeBtn.classList.toggle('ytstamp-yt-pill--secondary', !recording);
      rangeLabel.textContent = recording ? `End (${formatTime(activeRangeStart)}–)` : 'Range';
    }

    function renderList() {
      if (!panelEl) return;
      const { stamps } = getState();
      const listEl = panelEl.querySelector('[data-role="panel-list"]');
      panelEl.querySelector('[data-role="panel-count"]').textContent = String(stamps.length);
      listEl.innerHTML = '';

      if (stamps.length === 0) {
        const empty = document.createElement('div');
        empty.className = 'ytstamp-panel__empty';
        empty.innerHTML =
          'Mark moments to highlight them on the timeline.<br/>' +
          'Press <kbd>Alt</kbd> + <kbd>M</kbd> or click <strong>Mark</strong> above.';
        listEl.appendChild(empty);
        return;
      }

      const currentTime = yt.getCurrentTime();
      for (const stamp of stamps) {
        const isRange = isRangeStamp(stamp);
        const active = isStampActiveAt(stamp, currentTime);
        const color = stamp.color || COLORS.YELLOW;
        const tagsHtml = stamp.tags?.length
          ? `<div class="ytstamp-row__tags">${stamp.tags.map((t) => `<span class="ytstamp-tag-pill">#${escapeHtml(t)}</span>`).join('')}</div>`
          : '';
        const notesHtml = stamp.notes
          ? `<div class="ytstamp-row__notes">${escapeHtml(stamp.notes)}</div>`
          : '';

        const row = document.createElement('div');
        row.className = `ytstamp-row${active ? ' ytstamp-row--active' : ''}`;
        row.dataset.stampId = stamp.id;
        row.innerHTML =
          `<span class="ytstamp-row__accent" style="background:${escapeHtml(color)}"></span>` +
          '<div class="ytstamp-row__main">' +
          '  <div class="ytstamp-row__top">' +
          `    <span class="ytstamp-row__chip">${escapeHtml(formatStampRange(stamp))}</span>` +
          (isRange ? '<span class="ytstamp-row__tag">Range</span>' : '') +
          '  </div>' +
          `  <div class="ytstamp-row__label${stamp.label ? '' : ' ytstamp-row__label--empty'}">${escapeHtml(stamp.label || 'Highlighted moment')}</div>` +
          notesHtml +
          tagsHtml +
          '</div>' +
          '<div class="ytstamp-row__actions">' +
          `  <button type="button" class="ytstamp-panel__icon-btn" data-action="edit" title="Edit">${ICONS.edit}</button>` +
          `  <button type="button" class="ytstamp-panel__icon-btn" data-action="delete" title="Delete">${ICONS.trash}</button>` +
          '</div>';

        row.addEventListener('click', () => onSeek(stamp.time));
        row.querySelector('[data-action="edit"]').addEventListener('click', (e) => {
          e.stopPropagation();
          openComposer(stamp);
        });
        row.querySelector('[data-action="delete"]').addEventListener('click', (e) => {
          e.stopPropagation();
          onDeleteStamp(stamp.id);
        });

        listEl.appendChild(row);
      }
    }

    function render() {
      renderToolbarState();
      renderList();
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
