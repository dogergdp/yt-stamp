/* Runtime YouTube Storyboard Thumbnail Resolver
   Parses YouTube's playerStoryboardSpecRenderer spec and renders exact frame crops at runtime
   with a temporary neutral gray placeholder while loading. */
(function (root) {
  'use strict';

  const ns = root.YTStamp = root.YTStamp || {};

  const specCache = new Map(); // videoId -> Promise<parsedSpec | null>
  const imageCache = new Map(); // sheetUrl -> Promise<HTMLImageElement | null>

  function unescapeJsonString(raw) {
    if (typeof raw !== 'string') return '';
    return raw
      .replace(/\\u0026/g, '&')
      .replace(/\\\//g, '/')
      .replace(/\\"/g, '"');
  }

  /**
   * Extract playerStoryboardSpecRenderer.spec from YouTube HTML or script text.
   */
  function extractSpecFromHtml(text, expectedVideoId) {
    if (typeof text !== 'string' || !text.includes('playerStoryboardSpecRenderer')) {
      return null;
    }

    if (expectedVideoId) {
      const idMarker = `"videoId":"${expectedVideoId}"`;
      if (!text.includes(idMarker)) return null;
    }

    const match = text.match(/"playerStoryboardSpecRenderer"\s*:\s*\{[^{}]*"spec"\s*:\s*"([^"]+)"/);
    if (!match || !match[1]) return null;
    return unescapeJsonString(match[1]);
  }

  /**
   * Parse YouTube storyboard spec:
   *   baseUrl | w#h#count#cols#rows#intervalMs#nameFormat#sigh | ...
   */
  function parseStoryboardSpec(specString) {
    if (typeof specString !== 'string' || !specString.includes('|')) return null;

    const parts = specString.split('|');
    const baseUrl = parts[0];
    if (!baseUrl || !baseUrl.startsWith('http')) return null;

    const levels = [];
    for (let i = 1; i < parts.length; i++) {
      const seg = parts[i].split('#');
      if (seg.length < 8) continue;

      const width = Number(seg[0]);
      const height = Number(seg[1]);
      const count = Number(seg[2]);
      const cols = Number(seg[3]);
      const rows = Number(seg[4]);
      const intervalMs = Number(seg[5]);
      const nameFormat = seg[6];
      const sigh = seg[7];

      if (!width || !height || !count || !cols || !rows || !nameFormat || !sigh) continue;

      levels.push({
        level: i - 1,
        width,
        height,
        count,
        cols,
        rows,
        intervalMs: Number.isFinite(intervalMs) && intervalMs >= 0 ? intervalMs : 0,
        nameFormat,
        sigh
      });
    }

    return levels.length > 0 ? { baseUrl, levels } : null;
  }

  /**
   * Pick the best storyboard resolution level for a target display width.
   */
  function selectLevel(levels, minWidth = 80) {
    if (!Array.isArray(levels) || levels.length === 0) return null;
    const sorted = [...levels].sort((a, b) => a.width - b.width);
    const match = sorted.find((lvl) => lvl.width >= minWidth);
    return match || sorted[sorted.length - 1];
  }

  /**
   * Compute sprite sheet URL and tile coordinates for a specific timestamp (seconds).
   */
  function getFrameAtTime(parsedSpec, timeSec, durationSec, minWidth = 80) {
    if (!parsedSpec?.levels?.length) return null;
    const lvl = selectLevel(parsedSpec.levels, minWidth);
    if (!lvl) return null;

    const safeTime = Math.max(0, Number(timeSec) || 0);
    const intervalSec =
      lvl.intervalMs > 0
        ? lvl.intervalMs / 1000
        : durationSec > 0 && lvl.count > 0
          ? durationSec / lvl.count
          : 2;

    const frameIndex = Math.max(
      0,
      Math.min(lvl.count - 1, Math.floor(safeTime / Math.max(intervalSec, 0.1)))
    );

    const framesPerSheet = lvl.cols * lvl.rows;
    const sheetIndex = Math.floor(frameIndex / framesPerSheet);
    const indexInSheet = frameIndex % framesPerSheet;
    const col = indexInSheet % lvl.cols;
    const row = Math.floor(indexInSheet / lvl.cols);

    const sheetName = lvl.nameFormat.replace('$M', String(sheetIndex));
    let url = parsedSpec.baseUrl
      .replace('$L', String(lvl.level))
      .replace('$N', sheetName);

    const sep = url.includes('?') ? '&' : '?';
    url = `${url}${sep}sigh=${encodeURIComponent(lvl.sigh)}`;

    return {
      url,
      col,
      row,
      cols: lvl.cols,
      rows: lvl.rows,
      tileWidth: lvl.width,
      tileHeight: lvl.height
    };
  }

  function findSpecInCurrentDocument(videoId) {
    if (typeof document === 'undefined' || !document.scripts) return null;
    for (const script of document.scripts) {
      const text = script.textContent;
      if (!text || !text.includes('playerStoryboardSpecRenderer')) continue;
      const spec = extractSpecFromHtml(text, videoId);
      if (spec) return spec;
    }
    return null;
  }

  async function fetchSpecForVideo(videoId) {
    if (!videoId) return null;

    // 1. Instant zero-network lookup if already embedded on the current YouTube watch page
    const inlineSpec = findSpecInCurrentDocument(videoId);
    if (inlineSpec) {
      const parsed = parseStoryboardSpec(inlineSpec);
      if (parsed) return parsed;
    }

    // 2. Runtime fetch (same-origin on YouTube, host-permitted in popup & manager)
    try {
      const res = await fetch(`https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}`, {
        credentials: 'same-origin'
      });
      if (!res.ok) return null;
      const html = await res.text();
      const spec = extractSpecFromHtml(html, videoId) || extractSpecFromHtml(html, null);
      return spec ? parseStoryboardSpec(spec) : null;
    } catch (_) {
      return null;
    }
  }

  function getStoryboardForVideo(videoId) {
    if (!videoId) return Promise.resolve(null);
    if (!specCache.has(videoId)) {
      const promise = fetchSpecForVideo(videoId).then((parsed) => {
        if (!parsed) specCache.delete(videoId);
        return parsed;
      });
      specCache.set(videoId, promise);
    }
    return specCache.get(videoId);
  }

  function loadImage(url) {
    if (!url || typeof Image === 'undefined') return Promise.resolve(null);
    if (!imageCache.has(url)) {
      const promise = new Promise((resolve) => {
        const img = new Image();
        img.decoding = 'async';
        img.onload = () => resolve(img);
        img.onerror = () => {
          imageCache.delete(url);
          resolve(null);
        };
        img.src = url;
      });
      imageCache.set(url, promise);
    }
    return imageCache.get(url);
  }

  /**
   * Render an exact timestamp frame into a thumbnail container element at runtime.
   * Displays a neutral gray loading state until the frame sprite sheet is ready.
   */
  async function applyTimestampThumbnail(el, { videoId, time, duration = 0, width, height, minWidth = 80, fallbackUrl = '' }) {
    if (!el) return;

    const reqToken = `${videoId}:${time}:${Date.now()}:${Math.random()}`;
    el.dataset.thumbReq = reqToken;
    el.classList.add('ytstamp-thumb--loading');
    el.style.backgroundImage = '';
    el.style.backgroundPosition = '';
    el.style.backgroundSize = '';

    const applyFallback = () => {
      if (el.dataset.thumbReq !== reqToken) return;
      el.classList.remove('ytstamp-thumb--loading');
      if (fallbackUrl) {
        el.style.backgroundImage = `url("${fallbackUrl}")`;
        el.style.backgroundSize = 'cover';
        el.style.backgroundPosition = 'center';
      }
    };

    try {
      const spec = await getStoryboardForVideo(videoId);
      if (el.dataset.thumbReq !== reqToken) return;
      if (!spec) {
        applyFallback();
        return;
      }

      const frame = getFrameAtTime(spec, time, duration, minWidth);
      if (!frame) {
        applyFallback();
        return;
      }

      const img = await loadImage(frame.url);
      if (el.dataset.thumbReq !== reqToken) return;
      if (!img || !img.naturalWidth || !img.naturalHeight) {
        applyFallback();
        return;
      }

      // Use exact natural grid dimensions so partial last sheets & responsive containers never distort
      const actualCols = Math.max(1, Math.round(img.naturalWidth / frame.tileWidth));
      const actualRows = Math.max(1, Math.round(img.naturalHeight / frame.tileHeight));
      const clampedCol = Math.min(frame.col, actualCols - 1);
      const clampedRow = Math.min(frame.row, actualRows - 1);

      const posX = actualCols > 1 ? (clampedCol / (actualCols - 1)) * 100 : 0;
      const posY = actualRows > 1 ? (clampedRow / (actualRows - 1)) * 100 : 0;

      el.style.backgroundImage = `url("${frame.url}")`;
      el.style.backgroundSize = `${actualCols * 100}% ${actualRows * 100}%`;
      el.style.backgroundPosition = `${posX}% ${posY}%`;
      el.style.backgroundRepeat = 'no-repeat';
      el.classList.remove('ytstamp-thumb--loading');
    } catch (_) {
      applyFallback();
    }
  }

  ns.storyboard = {
    extractSpecFromHtml,
    parseStoryboardSpec,
    selectLevel,
    getFrameAtTime,
    getStoryboardForVideo,
    applyTimestampThumbnail
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = ns.storyboard;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
