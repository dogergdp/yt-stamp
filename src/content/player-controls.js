/* YouTube player toolbar button, live range banner & simplified in-player popover */
(function (root) {
  'use strict';

  const ns = root.YTStamp = root.YTStamp || {};
  const { ICONS, COLORS, HIGHLIGHT_PALETTE } = ns.constants;
  const { formatTime, formatStampRange, getStampDisplayLabel, coerceTimeSeconds, hasDuplicateStamp, isRangeStamp, getThumbnailUrl } = ns.time;
  const { escapeHtml, bindDeleteConfirm, bindTimeInput } = ns.dom;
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

  function createPlayerControls({
    getState,
    onSaveStamp,
    onDeleteStamp,
    onSeek,
    onToggleLiveRange,
    onFinishRange,
    onCancelRange
  }) {
    let buttonEl = null;
    let bannerEl = null;
    let popoverEl = null;
    let isOpen = false;
    let moreOpen = false;
    let mode = 'point';
    let selectedColor = COLORS.YELLOW;
    let editingStampId = null;
    let warningText = '';
    let warningTimer = null;

    function ensureButtonAndBanner() {
      const player = yt.getPlayerEl();
      const rightControls = yt.getRightControlsEl();
      if (!player) return;

      if (rightControls && (!buttonEl || !rightControls.contains(buttonEl))) {
        rightControls.querySelector('.ytstamp-player-btn')?.remove();
        buttonEl = document.createElement('button');
        buttonEl.type = 'button';
        buttonEl.className = 'ytp-button ytstamp-player-btn';
        buttonEl.setAttribute('aria-label', 'YT Stamp — Mark timeline moment (Alt+M)');
        buttonEl.setAttribute('title', 'Mark timeline moment (Alt+M)');
        buttonEl.innerHTML = ICONS.stamp;
        buttonEl.addEventListener('click', (e) => {
          e.stopPropagation();
          togglePopover();
        });

        const settingsBtn = yt.getSettingsButtonEl();
        if (settingsBtn && settingsBtn.parentElement === rightControls) {
          rightControls.insertBefore(buttonEl, settingsBtn);
        } else {
          rightControls.prepend(buttonEl);
        }
      }

      if (!bannerEl || !player.contains(bannerEl)) {
        player.querySelector('.ytstamp-range-banner')?.remove();
        bannerEl = document.createElement('div');
        bannerEl.className = 'ytstamp-range-banner';
        bannerEl.innerHTML =
          '<span class="ytstamp-range-banner__text"></span>' +
          '<button type="button" class="ytstamp-range-banner__btn ytstamp-range-banner__btn--primary" data-action="finish">Set end</button>' +
          '<button type="button" class="ytstamp-range-banner__btn ytstamp-range-banner__btn--ghost" data-action="cancel">Cancel</button>';

        bannerEl.addEventListener('click', (e) => {
          e.stopPropagation();
          const action = e.target.closest('[data-action]')?.dataset.action;
          if (action === 'finish') onFinishRange();
          if (action === 'cancel') onCancelRange();
        });
        player.appendChild(bannerEl);
      }

      syncIndicators();
    }

    function ensurePopover() {
      const player = yt.getPlayerEl();
      if (!player) return null;
      if (popoverEl && player.contains(popoverEl)) return popoverEl;

      player.querySelector('.ytstamp-popover')?.remove();
      popoverEl = document.createElement('div');
      popoverEl.className = 'ytstamp-popover';
      popoverEl.setAttribute('role', 'dialog');
      popoverEl.setAttribute('aria-label', 'YT Stamp');
      popoverEl.innerHTML =
        '<div class="ytstamp-popover__header">' +
        '  <div class="ytstamp-popover__brand">' +
        `    <span class="ytstamp-popover__icon">${ICONS.stamp}</span>` +
        '    <span class="ytstamp-popover__title">YT Stamp</span>' +
        '    <span class="ytstamp-popover__time-pill" data-role="live-time">0:00</span>' +
        '  </div>' +
        `  <button type="button" class="ytstamp-icon-btn" data-action="close" aria-label="Close">${ICONS.close}</button>` +
        '</div>' +
        '<form class="ytstamp-popover__body" data-role="form">' +
        '  <div class="ytstamp-segmented" role="tablist">' +
        '    <button type="button" class="ytstamp-segmented__btn is-selected" data-mode="point">Moment</button>' +
        '    <button type="button" class="ytstamp-segmented__btn" data-mode="range">Range</button>' +
        '  </div>' +
        '  <div class="ytstamp-time-row">' +
        '    <label class="ytstamp-field">' +
        '      <span class="ytstamp-field__label" data-role="start-label">Timestamp</span>' +
        '      <div class="ytstamp-input-wrap">' +
        '        <input type="text" class="ytstamp-input" data-role="start-input" placeholder="0:00" autocomplete="off" />' +
        '        <button type="button" class="ytstamp-mini-pill" data-action="sync-start">Now</button>' +
        '      </div>' +
        '    </label>' +
        '    <label class="ytstamp-field" data-role="end-field" hidden>' +
        '      <span class="ytstamp-field__label">End time</span>' +
        '      <div class="ytstamp-input-wrap">' +
        '        <input type="text" class="ytstamp-input" data-role="end-input" placeholder="0:15" autocomplete="off" />' +
        '        <button type="button" class="ytstamp-mini-pill" data-action="sync-end">Now</button>' +
        '      </div>' +
        '    </label>' +
        '  </div>' +
        '  <div class="ytstamp-popover__notice" data-role="notice" aria-live="polite"></div>' +
        '  <button type="button" class="ytstamp-popover__more-btn" data-action="toggle-more">More options ▾</button>' +
        '  <div class="ytstamp-popover__more" data-role="more-section" hidden>' +
        '    <label class="ytstamp-field">' +
        '      <span class="ytstamp-field__label">Label</span>' +
        '      <div class="ytstamp-input-wrap">' +
        '        <input type="text" class="ytstamp-input" data-role="note-input" placeholder="Short title..." maxlength="240" autocomplete="off" />' +
        '      </div>' +
        '    </label>' +
        '    <div class="ytstamp-field">' +
        '      <span class="ytstamp-field__label">Timeline color</span>' +
        `      <div class="ytstamp-swatches" data-role="swatches">${renderSwatchesHtml(COLORS.YELLOW)}</div>` +
        '    </div>' +
        '    <label class="ytstamp-field">' +
        '      <span class="ytstamp-field__label">Tags</span>' +
        '      <div class="ytstamp-input-wrap">' +
        '        <input type="text" class="ytstamp-input" data-role="tags-input" placeholder="quote, code..." autocomplete="off" />' +
        '      </div>' +
        '    </label>' +
        '    <label class="ytstamp-field">' +
        '      <span class="ytstamp-field__label">Notes</span>' +
        '      <div class="ytstamp-input-wrap">' +
        '        <textarea class="ytstamp-textarea" data-role="details-input" placeholder="Additional notes..." maxlength="2000"></textarea>' +
        '      </div>' +
        '    </label>' +
        '  </div>' +
        '  <div class="ytstamp-popover__actions">' +
        '    <button type="button" class="ytstamp-btn ytstamp-btn--subtle" data-action="live-range">In → Out</button>' +
        '    <button type="button" class="ytstamp-btn ytstamp-btn--primary" data-role="submit-btn">Highlight</button>' +
        '  </div>' +
        '</form>' +
        '<div class="ytstamp-popover__list-section">' +
        '  <div class="ytstamp-popover__list-header">' +
        '    <span>Saved moments</span>' +
        '    <span data-role="count">0</span>' +
        '  </div>' +
        '  <div data-role="list"></div>' +
        '</div>';

      bindPopoverEvents(popoverEl);
      player.appendChild(popoverEl);
      return popoverEl;
    }

    function setMoreOpen(open) {
      moreOpen = Boolean(open);
      if (!popoverEl) return;
      popoverEl.querySelector('[data-role="more-section"]').hidden = !moreOpen;
      popoverEl.querySelector('[data-action="toggle-more"]').textContent = moreOpen
        ? 'Less options ▴'
        : 'More options ▾';
    }

    function setSelectedColor(hex) {
      selectedColor = hex || COLORS.YELLOW;
      if (!popoverEl) return;
      popoverEl.querySelectorAll('[data-color]').forEach((btn) => {
        btn.classList.toggle('is-selected', btn.dataset.color === selectedColor);
      });
    }

    function closeYouTubeSettingsIfOpen() {
      const player = yt.getPlayerEl();
      const settingsBtn = yt.getSettingsButtonEl();
      if (!settingsBtn) return;
      const expanded = settingsBtn.getAttribute('aria-expanded') === 'true';
      const settingsMenu = player?.querySelector('.ytp-settings-menu');
      const menuVisible = settingsMenu && settingsMenu.style.display !== 'none' && settingsMenu.offsetParent !== null;
      if (expanded || menuVisible) {
        settingsBtn.click();
      }
    }

    function getNextPlaceholder() {
      const count = getState().stamps?.length || 0;
      return `Timestamp #${count + 1}`;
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

    function evaluateFormState() {
      if (!popoverEl) return { valid: false, error: '' };
      const startRaw = popoverEl.querySelector('[data-role="start-input"]').value;
      const endRaw = popoverEl.querySelector('[data-role="end-input"]').value;
      const maxDur = yt.getDuration();

      const startParsed = coerceTimeSeconds(startRaw, maxDur);
      if (!startParsed) {
        return { valid: false, error: startRaw.trim() ? 'Invalid timestamp' : 'Enter a timestamp' };
      }

      let startSec = startParsed.seconds;
      let endSec = null;
      if (mode === 'range') {
        const endParsed = coerceTimeSeconds(endRaw, maxDur);
        if (!endParsed) {
          return { valid: false, error: endRaw.trim() ? 'Invalid end time' : 'Enter end time' };
        }
        if (Math.abs(endParsed.seconds - startSec) <= 0.5) {
          return { valid: false, error: 'Range too short' };
        }
        if (endParsed.seconds < startSec) {
          [startSec, endSec] = [endParsed.seconds, startSec];
        } else {
          endSec = endParsed.seconds;
        }
      }

      if (hasDuplicateStamp(getState().stamps, { time: startSec, endTime: endSec, ignoreId: editingStampId })) {
        return { valid: false, error: 'Already exists' };
      }

      return { valid: true, error: '', startSec, endSec };
    }

    function renderValidationState() {
      if (!popoverEl) return;
      const check = evaluateFormState();
      const noticeEl = popoverEl.querySelector('[data-role="notice"]');
      const submitBtn = popoverEl.querySelector('[data-role="submit-btn"]');

      // Transient input warnings (e.g. blocked letters) take brief priority; blocking errors stay visible
      noticeEl.textContent = warningText || check.error || '';
      submitBtn.disabled = !check.valid;
    }

    function resetFormForNewStamp() {
      if (!popoverEl) return;
      editingStampId = null;
      warningText = '';
      clearTimeout(warningTimer);
      const now = yt.getCurrentTime();
      popoverEl.querySelector('[data-role="start-input"]').value = formatTime(now);
      popoverEl.querySelector('[data-role="end-input"]').value = '';
      const noteInput = popoverEl.querySelector('[data-role="note-input"]');
      noteInput.value = '';
      noteInput.placeholder = getNextPlaceholder();
      popoverEl.querySelector('[data-role="tags-input"]').value = '';
      popoverEl.querySelector('[data-role="details-input"]').value = '';
      setSelectedColor(getState().settings?.defaultColor || COLORS.YELLOW);
      popoverEl.querySelector('[data-role="submit-btn"]').textContent = 'Highlight';
      setMode('point');
      renderValidationState();
    }

    function bindPopoverEvents(pop) {
      pop.addEventListener('click', (e) => e.stopPropagation());
      pop.addEventListener('mousedown', (e) => e.stopPropagation());
      pop.addEventListener('keydown', (e) => {
        e.stopPropagation();
        if (e.key === 'Escape') closePopover();
      });

      // Trap wheel & touch scrolling inside the popover so YouTube fullscreen recommendations never scroll
      pop.addEventListener(
        'wheel',
        (e) => {
          e.stopPropagation();
          const list = pop.querySelector('.ytstamp-popover__list-section');
          const insideList = list && list.contains(e.target);
          if (!insideList || list.scrollHeight <= list.clientHeight) {
            e.preventDefault();
            return;
          }
          const atTop = list.scrollTop <= 0 && e.deltaY < 0;
          const atBottom = list.scrollTop + list.clientHeight >= list.scrollHeight - 1 && e.deltaY > 0;
          if (atTop || atBottom) {
            e.preventDefault();
          }
        },
        { passive: false }
      );

      pop.addEventListener('touchmove', (e) => e.stopPropagation(), { passive: true });

      pop.querySelector('[data-action="close"]').addEventListener('click', closePopover);
      pop.querySelector('[data-action="toggle-more"]').addEventListener('click', () => setMoreOpen(!moreOpen));
      pop.querySelectorAll('[data-mode]').forEach((btn) => {
        btn.addEventListener('click', () => setMode(btn.dataset.mode));
      });
      pop.querySelectorAll('[data-color]').forEach((btn) => {
        btn.addEventListener('click', () => setSelectedColor(btn.dataset.color));
      });

      pop.querySelector('[data-action="sync-start"]').addEventListener('click', () => {
        pop.querySelector('[data-role="start-input"]').value = formatTime(yt.getCurrentTime());
        renderValidationState();
      });
      pop.querySelector('[data-action="sync-end"]').addEventListener('click', () => {
        pop.querySelector('[data-role="end-input"]').value = formatTime(yt.getCurrentTime());
        renderValidationState();
      });

      pop.querySelector('[data-action="live-range"]').addEventListener('click', () => {
        closePopover();
        onToggleLiveRange();
      });

      const startInputEl = pop.querySelector('[data-role="start-input"]');
      const endInputEl = pop.querySelector('[data-role="end-input"]');
      const tagsInputEl = pop.querySelector('[data-role="tags-input"]');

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

      // Never auto-add via Enter/form submit — only clicking Highlight adds the timestamp
      pop.querySelector('[data-role="form"]').addEventListener('submit', (e) => {
        e.preventDefault();
      });

      pop.querySelector('[data-role="submit-btn"]').addEventListener('click', async () => {
        const check = evaluateFormState();
        if (!check.valid) {
          renderValidationState();
          return;
        }

        startInputEl.value = formatTime(check.startSec);
        if (check.endSec !== null) endInputEl.value = formatTime(check.endSec);

        const label = pop.querySelector('[data-role="note-input"]').value;
        const notes = pop.querySelector('[data-role="details-input"]').value;
        const tags = storage.normalizeTags(tagsInputEl.value);
        const color = selectedColor;
        const editId = editingStampId;

        await onSaveStamp(
          { id: editId || undefined, time: check.startSec, endTime: check.endSec, label, notes, tags, color },
          Boolean(editId)
        );

        resetFormForNewStamp();
        renderPopoverList();
      });
    }

    function setMode(nextMode) {
      mode = nextMode === 'range' ? 'range' : 'point';
      if (!popoverEl) return;

      popoverEl.querySelectorAll('[data-mode]').forEach((btn) => {
        btn.classList.toggle('is-selected', btn.dataset.mode === mode);
      });

      const endField = popoverEl.querySelector('[data-role="end-field"]');
      const startLabel = popoverEl.querySelector('[data-role="start-label"]');
      const endInput = popoverEl.querySelector('[data-role="end-input"]');
      const startInput = popoverEl.querySelector('[data-role="start-input"]');

      const isRange = mode === 'range';
      endField.hidden = !isRange;
      startLabel.textContent = isRange ? 'Start time' : 'Timestamp';

      if (isRange && !endInput.value.trim()) {
        const startSec = coerceTimeSeconds(startInput.value, yt.getDuration())?.seconds ?? yt.getCurrentTime();
        const duration = yt.getDuration();
        endInput.value = formatTime(duration > 0 ? Math.min(startSec + 15, duration) : startSec + 15);
      }
      renderValidationState();
    }

    function openPopover(options = {}) {
      const pop = ensurePopover();
      if (!pop) return;

      closeYouTubeSettingsIfOpen();

      isOpen = true;
      editingStampId = options.editStamp ? options.editStamp.id : null;

      const now = yt.getCurrentTime();
      const startInput = pop.querySelector('[data-role="start-input"]');
      const endInput = pop.querySelector('[data-role="end-input"]');
      const noteInput = pop.querySelector('[data-role="note-input"]');
      const tagsInput = pop.querySelector('[data-role="tags-input"]');
      const detailsInput = pop.querySelector('[data-role="details-input"]');
      const submitBtn = pop.querySelector('[data-role="submit-btn"]');
      const liveRangeBtn = pop.querySelector('[data-action="live-range"]');

      if (options.editStamp) {
        const stamp = options.editStamp;
        const idx = getState().stamps.findIndex((s) => s.id === stamp.id);
        const isRange = isRangeStamp(stamp);
        startInput.value = formatTime(stamp.time);
        endInput.value = isRange ? formatTime(stamp.endTime) : '';
        noteInput.value = stamp.label || '';
        noteInput.placeholder = `Timestamp #${idx >= 0 ? idx + 1 : 1}`;
        tagsInput.value = (stamp.tags || []).join(', ');
        detailsInput.value = stamp.notes || '';
        setSelectedColor(stamp.color || COLORS.YELLOW);
        setMoreOpen(true);
        submitBtn.textContent = 'Save';
        setMode(isRange ? 'range' : 'point');
      } else {
        startInput.value = formatTime(now);
        endInput.value = '';
        noteInput.value = '';
        noteInput.placeholder = getNextPlaceholder();
        tagsInput.value = '';
        detailsInput.value = '';
        setSelectedColor(getState().settings?.defaultColor || COLORS.YELLOW);
        setMoreOpen(false);
        submitBtn.textContent = 'Highlight';
        setMode(options.mode || 'point');
      }

      const { activeRangeStart } = getState();
      liveRangeBtn.textContent = activeRangeStart === null ? 'In → Out' : 'Finish range';
      pop.querySelector('[data-role="live-time"]').textContent = formatTime(now);

      renderPopoverList();
      renderValidationState();
      pop.classList.add('is-open');
      syncIndicators();
      setTimeout(() => (options.editStamp ? noteInput : submitBtn).focus(), 30);
    }

    function closePopover() {
      isOpen = false;
      editingStampId = null;
      popoverEl?.classList.remove('is-open');
      syncIndicators();
    }

    function togglePopover() {
      if (isOpen) closePopover();
      else openPopover();
    }

    function renderPopoverList() {
      if (!popoverEl) return;
      const { videoId, stamps } = getState();
      const listEl = popoverEl.querySelector('[data-role="list"]');
      popoverEl.querySelector('[data-role="count"]').textContent = String(stamps.length);
      listEl.innerHTML = '';

      if (stamps.length === 0) {
        const empty = document.createElement('div');
        empty.className = 'ytstamp-popover__empty';
        empty.textContent = 'No highlights on this video yet.';
        listEl.appendChild(empty);
        return;
      }

      const duration = yt.getDuration();
      const fallbackUrl = videoId ? getThumbnailUrl(videoId) : '';
      stamps.forEach((stamp, index) => {
        const row = document.createElement('div');
        row.className = 'ytstamp-popover-item';
        const displayLabel = getStampDisplayLabel(stamp, index);
        row.innerHTML =
          '<div class="ytstamp-popover-item__thumb ytstamp-thumb--loading" aria-hidden="true"></div>' +
          '<div class="ytstamp-popover-item__meta">' +
          `  <span class="ytstamp-popover-item__time">${escapeHtml(formatStampRange(stamp))}</span>` +
          `  <span class="ytstamp-popover-item__label${stamp.label ? '' : ' ytstamp-popover-item__label--muted'}">${escapeHtml(displayLabel)}</span>` +
          '</div>' +
          `<button type="button" class="ytstamp-icon-btn ytstamp-popover-item__del" title="Delete" aria-label="Delete">${ICONS.trash}</button>`;

        storyboard?.applyTimestampThumbnail(row.querySelector('.ytstamp-popover-item__thumb'), {
          videoId,
          time: stamp.time,
          duration,
          minWidth: 160,
          fallbackUrl
        });

        row.addEventListener('click', () => onSeek(stamp.time));
        bindDeleteConfirm(row.querySelector('.ytstamp-popover-item__del'), () => onDeleteStamp(stamp.id));
        listEl.appendChild(row);
      });
      renderValidationState();
    }

    function syncIndicators() {
      const { stamps, activeRangeStart } = getState();
      if (buttonEl) {
        buttonEl.classList.toggle('has-stamps', stamps.length > 0);
        buttonEl.classList.toggle('is-active', isOpen);
        buttonEl.classList.toggle('is-recording', activeRangeStart !== null);
      }
      if (bannerEl) {
        const recording = activeRangeStart !== null;
        bannerEl.classList.toggle('is-visible', recording);
        if (recording) {
          const now = yt.getCurrentTime();
          bannerEl.querySelector('.ytstamp-range-banner__text').textContent =
            `Range ${formatTime(Math.min(activeRangeStart, now))} – ${formatTime(Math.max(activeRangeStart, now))}`;
        }
      }
    }

    function updateLiveTime(formattedTime) {
      if (popoverEl && isOpen) {
        const el = popoverEl.querySelector('[data-role="live-time"]');
        if (el && el.textContent !== formattedTime) el.textContent = formattedTime;
      }
      syncIndicators();
    }

    function containsTarget(target) {
      return Boolean(
        (popoverEl && popoverEl.contains(target)) ||
        (buttonEl && buttonEl.contains(target))
      );
    }

    function isMounted() {
      return Boolean(buttonEl && document.contains(buttonEl));
    }

    return {
      ensureMounted: ensureButtonAndBanner,
      openPopover,
      closePopover,
      togglePopover,
      renderPopoverList,
      syncIndicators,
      updateLiveTime,
      containsTarget,
      isMounted,
      get isOpen() {
        return isOpen;
      }
    };
  }

  ns.createPlayerControls = createPlayerControls;
})(typeof globalThis !== 'undefined' ? globalThis : this);
