/* Popup — "All videos" searchable & filterable library tab (folder, tag, color) */
(function (root) {
  'use strict';

  const ns = root.YTStamp = root.YTStamp || {};
  const { ICONS, COLORS, HIGHLIGHT_PALETTE } = ns.constants;
  const { formatStampRange, sortStamps, buildVideoUrl, getThumbnailUrl } = ns.time;
  const { escapeHtml, downloadJson } = ns.dom;
  const storage = ns.storage;
  const api = ns.browserApi;

  const MAX_CHIPS_PER_CARD = 12;

  function createLibraryView({ getState, onRefreshStorage, onNotify }) {
    let searchQuery = '';
    let selectedFolder = '';
    let selectedTag = '';
    let selectedColor = '';

    const els = {
      countBadge: document.getElementById('libraryCountBadge'),
      searchInput: document.getElementById('librarySearch'),
      folderSelect: document.getElementById('folderFilterSelect'),
      colorFilter: document.getElementById('libraryColorFilter'),
      tagFilters: document.getElementById('libraryTagFilters'),
      list: document.getElementById('libraryList'),
      exportAllBtn: document.getElementById('exportAllBtn'),
      importAllBtn: document.getElementById('importAllBtn'),
      importFileInput: document.getElementById('importFileInput')
    };

    function initColorFilters() {
      els.colorFilter.innerHTML = HIGHLIGHT_PALETTE.map(
        (c) =>
          `<button type="button" class="swatch" data-filter-color="${c.hex}" ` +
          `title="Filter: ${escapeHtml(c.name)}" aria-label="Filter by ${escapeHtml(c.name)}" ` +
          `style="background:${c.hex}"></button>`
      ).join('');

      els.colorFilter.querySelectorAll('[data-filter-color]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const hex = btn.dataset.filterColor;
          selectedColor = selectedColor === hex ? '' : hex;
          render();
        });
      });
    }

    function matchesFilters(record, query) {
      if (selectedFolder && (record.folder || '') !== selectedFolder) return false;
      if (selectedTag && !record.stamps.some((s) => (s.tags || []).includes(selectedTag))) return false;
      if (selectedColor && !record.stamps.some((s) => (s.color || COLORS.YELLOW) === selectedColor)) return false;

      if (!query) return true;
      if ((record.title || '').toLowerCase().includes(query)) return true;
      if ((record.channel || '').toLowerCase().includes(query)) return true;
      if ((record.folder || '').toLowerCase().includes(query)) return true;

      return record.stamps.some(
        (s) =>
          (s.label || '').toLowerCase().includes(query) ||
          (s.notes || '').toLowerCase().includes(query) ||
          (s.tags || []).some((t) => t.includes(query))
      );
    }

    function renderFilterControls() {
      const { folders = [], tags = [] } = getState();

      // Folder dropdown
      const options = ['<option value="">All folders</option>']
        .concat(folders.map((f) => `<option value="${escapeHtml(f)}">${escapeHtml(f)}</option>`))
        .join('');
      els.folderSelect.innerHTML = options;
      if (selectedFolder && !folders.includes(selectedFolder)) selectedFolder = '';
      els.folderSelect.value = selectedFolder;

      // Color dots
      els.colorFilter.querySelectorAll('[data-filter-color]').forEach((btn) => {
        btn.classList.toggle('is-selected', btn.dataset.filterColor === selectedColor);
      });

      // Tag filter chips
      if (selectedTag && !tags.includes(selectedTag)) selectedTag = '';
      els.tagFilters.innerHTML = tags
        .slice(0, 12)
        .map(
          (tag) =>
            `<button type="button" class="filter-chip${tag === selectedTag ? ' is-selected' : ''}" data-filter-tag="${escapeHtml(tag)}">#${escapeHtml(tag)}</button>`
        )
        .join('');

      els.tagFilters.querySelectorAll('[data-filter-tag]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const tag = btn.dataset.filterTag;
          selectedTag = selectedTag === tag ? '' : tag;
          render();
        });
      });
    }

    function render() {
      renderFilterControls();

      const { videosMap } = getState();
      const allRecords = Object.values(videosMap)
        .filter((rec) => rec?.stamps?.length > 0)
        .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));

      els.countBadge.textContent = String(allRecords.length);

      const query = searchQuery.trim().toLowerCase();
      const filtered = allRecords.filter((rec) => matchesFilters(rec, query));

      els.list.innerHTML = '';
      if (filtered.length === 0) {
        const empty = document.createElement('div');
        empty.className = 'list-empty';
        empty.textContent =
          query || selectedFolder || selectedTag || selectedColor
            ? 'No matching videos or highlights found.'
            : 'Videos you highlight on YouTube will appear here.';
        els.list.appendChild(empty);
        return;
      }

      for (const rec of filtered) {
        els.list.appendChild(buildVideoCard(rec));
      }
    }

    function buildVideoCard(rec) {
      const sorted = sortStamps(rec.stamps);
      const folderBadge = rec.folder
        ? `<span class="lib-folder-badge">${ICONS.folder}<span>${escapeHtml(rec.folder)}</span></span>`
        : '';

      const card = document.createElement('article');
      card.className = 'lib-card';
      card.innerHTML =
        '<div class="lib-card__head">' +
        `  <img class="lib-card__thumb" src="${escapeHtml(getThumbnailUrl(rec.videoId))}" alt="" />` +
        '  <div class="lib-card__info">' +
        `    <h3 class="lib-card__title">${escapeHtml(rec.title || 'YouTube Video')}</h3>` +
        `    <div class="lib-card__sub"><span>${escapeHtml(rec.channel || 'YouTube')}</span><span>·</span><span>${sorted.length}</span>${folderBadge}</div>` +
        '  </div>' +
        `  <button type="button" class="row-icon-btn" data-action="delete-video" title="Delete all stamps for this video">${ICONS.trash}</button>` +
        '</div>' +
        '<div class="lib-card__chips"></div>';

      const openAt = (seconds) => api.openTab(buildVideoUrl(rec.videoId, seconds));

      card.querySelector('.lib-card__thumb').addEventListener('click', () => openAt(0));
      card.querySelector('.lib-card__title').addEventListener('click', () => openAt(0));
      card.querySelector('[data-action="delete-video"]').addEventListener('click', async () => {
        await storage.clearVideoStamps(rec.videoId);
        await onRefreshStorage();
        onNotify('Removed video highlights');
      });

      const chipsEl = card.querySelector('.lib-card__chips');
      for (const stamp of sorted.slice(0, MAX_CHIPS_PER_CARD)) {
        const chip = document.createElement('button');
        chip.type = 'button';
        chip.className = 'lib-chip';
        const color = stamp.color || COLORS.YELLOW;
        const tooltipParts = [formatStampRange(stamp), stamp.label, stamp.notes].filter(Boolean);
        chip.title = tooltipParts.join(' — ');
        chip.innerHTML =
          `<span class="lib-chip__dot" style="background:${escapeHtml(color)}"></span>` +
          `<span class="lib-chip__time">${escapeHtml(formatStampRange(stamp))}</span>` +
          (stamp.label ? `<span class="lib-chip__note">${escapeHtml(stamp.label)}</span>` : '');
        chip.addEventListener('click', () => openAt(stamp.time));
        chipsEl.appendChild(chip);
      }

      if (sorted.length > MAX_CHIPS_PER_CARD) {
        const more = document.createElement('span');
        more.className = 'lib-chip';
        more.textContent = `+${sorted.length - MAX_CHIPS_PER_CARD} more`;
        chipsEl.appendChild(more);
      }

      return card;
    }

    /* -------------------- Event Bindings -------------------- */

    els.searchInput.addEventListener('input', (e) => {
      searchQuery = e.target.value;
      render();
    });

    els.folderSelect.addEventListener('change', (e) => {
      selectedFolder = e.target.value;
      render();
    });

    els.exportAllBtn.addEventListener('click', () => {
      const { videosMap } = getState();
      const count = Object.keys(videosMap).length;
      if (count === 0) {
        onNotify('Library is empty');
        return;
      }
      downloadJson(
        { exportedAt: new Date().toISOString(), videos: videosMap },
        `yt-stamp-library-${new Date().toISOString().slice(0, 10)}.json`
      );
      onNotify(`Exported ${count} video${count === 1 ? '' : 's'}`);
    });

    els.importAllBtn.addEventListener('click', () => els.importFileInput.click());

    els.importFileInput.addEventListener('change', async (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      try {
        const json = JSON.parse(await file.text());
        const added = await storage.mergeImportedVideos(json);
        await onRefreshStorage();
        onNotify(`Imported ${added} new highlight${added === 1 ? '' : 's'}`);
      } catch (_) {
        onNotify('Invalid JSON file');
      } finally {
        els.importFileInput.value = '';
      }
    });

    initColorFilters();

    return { render };
  }

  ns.createLibraryView = createLibraryView;
})(typeof globalThis !== 'undefined' ? globalThis : this);
