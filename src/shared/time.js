/* Pure timestamp, range, and YouTube URL helpers */
(function (root) {
  'use strict';

  const ns = root.YTStamp = root.YTStamp || {};
  const { THRESHOLDS } = ns.constants || {
    THRESHOLDS: { MIN_RANGE_SECONDS: 0.5, ACTIVE_POINT_WINDOW: 1.25 }
  };

  function isRangeStamp(stamp) {
    return Boolean(
      stamp &&
      typeof stamp.endTime === 'number' &&
      Number.isFinite(stamp.endTime) &&
      stamp.endTime > stamp.time + THRESHOLDS.MIN_RANGE_SECONDS
    );
  }

  function isStampActiveAt(stamp, currentTime) {
    if (!stamp || !Number.isFinite(currentTime)) return false;
    if (isRangeStamp(stamp)) {
      return currentTime >= stamp.time && currentTime <= stamp.endTime;
    }
    return Math.abs(currentTime - stamp.time) <= THRESHOLDS.ACTIVE_POINT_WINDOW;
  }

  function formatTime(seconds) {
    if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
    const total = Math.floor(seconds);
    const hrs = Math.floor(total / 3600);
    const mins = Math.floor((total % 3600) / 60);
    const secs = total % 60;
    const secStr = String(secs).padStart(2, '0');
    return hrs > 0
      ? `${hrs}:${String(mins).padStart(2, '0')}:${secStr}`
      : `${mins}:${secStr}`;
  }

  function formatStampRange(stamp) {
    if (!stamp) return '0:00';
    const start = formatTime(stamp.time);
    return isRangeStamp(stamp) ? `${start} – ${formatTime(stamp.endTime)}` : start;
  }

  function parseTime(input) {
    if (typeof input === 'number' && Number.isFinite(input) && input >= 0) {
      return input;
    }
    if (typeof input !== 'string') return null;

    const trimmed = input.trim();
    if (!trimmed) return null;
    if (/^\d+(\.\d+)?$/.test(trimmed)) return parseFloat(trimmed);

    const parts = trimmed.split(':').map((p) => p.trim());
    if (parts.length < 2 || parts.length > 3) return null;
    if (parts.some((p) => !/^\d+(\.\d+)?$/.test(p))) return null;

    const nums = parts.map(Number);
    if (parts.length === 2) {
      const [mins, secs] = nums;
      return secs < 60 ? mins * 60 + secs : null;
    }

    const [hrs, mins, secs] = nums;
    return mins < 60 && secs < 60 ? hrs * 3600 + mins * 60 + secs : null;
  }

  function extractVideoId(urlString) {
    if (!urlString) return null;
    try {
      const url = new URL(urlString);
      if (url.hostname === 'youtu.be') {
        return url.pathname.slice(1).split('/')[0] || null;
      }
      if (!url.hostname.includes('youtube.com')) return null;

      if (url.pathname === '/watch') {
        return url.searchParams.get('v') || null;
      }
      const match = url.pathname.match(/^\/(?:shorts|live|embed)\/([A-Za-z0-9_-]{6,})/);
      return match ? match[1] : null;
    } catch (_) {
      return null;
    }
  }

  function buildVideoUrl(videoId, seconds) {
    const base = `https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}`;
    if (typeof seconds === 'number' && Number.isFinite(seconds) && seconds > 0) {
      return `${base}&t=${Math.floor(seconds)}s`;
    }
    return base;
  }

  function getThumbnailUrl(videoId) {
    return `https://i.ytimg.com/vi/${encodeURIComponent(videoId)}/mqdefault.jpg`;
  }

  function sortStamps(stamps) {
    return [...(stamps || [])].sort((a, b) => {
      if (a.time !== b.time) return a.time - b.time;
      return (a.createdAt || 0) - (b.createdAt || 0);
    });
  }

  function getStampDisplayLabel(stamp, index = 0) {
    const label = (stamp?.label || '').trim();
    if (label) return label;
    return `Timestamp #${index + 1}`;
  }

  function formatStampsForCopy(stamps, videoTitle) {
    const lines = sortStamps(stamps).map((stamp, idx) => {
      const range = formatStampRange(stamp);
      const label = getStampDisplayLabel(stamp, idx);
      return `${range} ${label}`;
    });
    return videoTitle ? `${videoTitle}\n${lines.join('\n')}` : lines.join('\n');
  }

  ns.time = {
    isRangeStamp,
    isStampActiveAt,
    formatTime,
    formatStampRange,
    getStampDisplayLabel,
    parseTime,
    extractVideoId,
    buildVideoUrl,
    getThumbnailUrl,
    sortStamps,
    formatStampsForCopy
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = ns.time;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
