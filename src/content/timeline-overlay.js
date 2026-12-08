/* Multi-color timeline highlight markers & hover tooltip layer on YouTube's progress bar */
(function (root) {
  'use strict';

  const ns = root.YTStamp = root.YTStamp || {};
  const { COLORS, THRESHOLDS } = ns.constants;
  const { isRangeStamp, isStampActiveAt, formatStampRange } = ns.time;
  const yt = ns.youtube;

  function createTimelineOverlay({ onSeek }) {
    let layerEl = null;
    let tooltipEl = null;

    function ensureMounted() {
      const progressBar = yt.getProgressBarEl();
      const progressContainer = yt.getProgressContainerEl();
      if (!progressBar || !progressContainer) return false;

      if (!layerEl || !progressBar.contains(layerEl)) {
        progressBar.querySelector('.ytstamp-timeline-layer')?.remove();
        layerEl = document.createElement('div');
        layerEl.className = 'ytstamp-timeline-layer';
        progressBar.appendChild(layerEl);
      }

      if (!tooltipEl || !progressContainer.contains(tooltipEl)) {
        progressContainer.querySelector('.ytstamp-timeline-tooltip')?.remove();
        tooltipEl = document.createElement('div');
        tooltipEl.className = 'ytstamp-timeline-tooltip';
        tooltipEl.innerHTML =
          '<div class="ytstamp-timeline-tooltip__row">' +
          '  <span class="ytstamp-timeline-tooltip__dot"></span>' +
          '  <span class="ytstamp-timeline-tooltip__time"></span>' +
          '  <span class="ytstamp-timeline-tooltip__label"></span>' +
          '</div>';
        progressContainer.appendChild(tooltipEl);
      }

      return true;
    }

    function showTooltip(stamp, anchorPercent) {
      if (!tooltipEl) return;
      const color = stamp.color || COLORS.YELLOW;
      const dotEl = tooltipEl.querySelector('.ytstamp-timeline-tooltip__dot');
      const timeEl = tooltipEl.querySelector('.ytstamp-timeline-tooltip__time');
      const labelEl = tooltipEl.querySelector('.ytstamp-timeline-tooltip__label');

      dotEl.style.backgroundColor = color;
      dotEl.style.boxShadow = `0 0 6px ${color}`;
      timeEl.style.color = color;
      timeEl.textContent = formatStampRange(stamp);

      const tagText = stamp.tags?.length ? ` · ${stamp.tags.map((t) => `#${t}`).join(' ')}` : '';
      labelEl.textContent = ((stamp.label || '').trim() || 'Highlighted moment') + tagText;

      tooltipEl.style.left = `${Math.max(8, Math.min(92, anchorPercent))}%`;
      tooltipEl.classList.add('is-visible');
    }

    function hideTooltip() {
      tooltipEl?.classList.remove('is-visible');
    }

    function buildMarkerElement(stamp, duration, currentTime) {
      const isRange = isRangeStamp(stamp);
      const color = stamp.color || COLORS.YELLOW;
      const startPct = Math.max(0, Math.min(100, (stamp.time / duration) * 100));
      let anchorPct = startPct;

      const marker = document.createElement('div');
      marker.className = `ytstamp-marker ${isRange ? 'ytstamp-marker--range' : 'ytstamp-marker--point'}`;
      marker.dataset.stampId = stamp.id;
      marker.style.left = `${startPct}%`;
      marker.style.setProperty('--marker-color', color);

      if (isRange) {
        const endPct = Math.max(startPct, Math.min(100, (stamp.endTime / duration) * 100));
        const widthPct = Math.max(endPct - startPct, 0.5);
        marker.style.width = `${widthPct}%`;
        anchorPct = startPct + widthPct / 2;
      }

      if (isStampActiveAt(stamp, currentTime)) {
        marker.classList.add('ytstamp-marker--active');
      }

      marker.addEventListener('mouseenter', () => showTooltip(stamp, anchorPct));
      marker.addEventListener('mouseleave', hideTooltip);

      let pointerDownX = 0;
      marker.addEventListener('mousedown', (e) => {
        pointerDownX = e.clientX;
      });
      marker.addEventListener('click', (e) => {
        if (Math.abs(e.clientX - pointerDownX) < THRESHOLDS.DRAG_CLICK_PX) {
          e.stopPropagation();
          e.preventDefault();
          onSeek(stamp.time);
        }
      });

      return marker;
    }

    function renderLivePreview(activeRangeStart, durationOverride) {
      if (!layerEl) return;
      layerEl.querySelector('.ytstamp-marker--preview')?.remove();
      if (activeRangeStart === null) return;

      const duration = durationOverride || yt.getDuration();
      if (!duration) return;

      const now = yt.getCurrentTime();
      const start = Math.min(activeRangeStart, now);
      const end = Math.max(activeRangeStart, now);
      const startPct = Math.max(0, Math.min(100, (start / duration) * 100));
      const endPct = Math.max(startPct, Math.min(100, (end / duration) * 100));

      const preview = document.createElement('div');
      preview.className = 'ytstamp-marker ytstamp-marker--preview';
      preview.style.left = `${startPct}%`;
      preview.style.width = `${Math.max(endPct - startPct, 0.6)}%`;
      layerEl.appendChild(preview);
    }

    function render(stamps, activeRangeStart) {
      if (!ensureMounted()) return;
      layerEl.innerHTML = '';

      const duration = yt.getDuration();
      if (!duration) return;

      const currentTime = yt.getCurrentTime();
      for (const stamp of stamps) {
        layerEl.appendChild(buildMarkerElement(stamp, duration, currentTime));
      }
      renderLivePreview(activeRangeStart, duration);
    }

    function setActiveStamp(activeId) {
      if (!layerEl) return;
      layerEl.querySelectorAll('.ytstamp-marker[data-stamp-id]').forEach((el) => {
        el.classList.toggle('ytstamp-marker--active', el.dataset.stampId === activeId);
      });
    }

    function isMounted() {
      return Boolean(layerEl && document.contains(layerEl));
    }

    return { render, renderLivePreview, setActiveStamp, isMounted };
  }

  ns.createTimelineOverlay = createTimelineOverlay;
})(typeof globalThis !== 'undefined' ? globalThis : this);
