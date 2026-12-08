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

  /**
   * Strip disallowed characters while typing (digits and at most 2 colons).
   */
  function sanitizeTimeCharacters(raw) {
    if (typeof raw !== 'string') return '';
    let cleaned = raw.replace(/[^\d:]/g, '');
    cleaned = cleaned.replace(/:{2,}/g, ':');

    // Keep at most 2 colons (H:MM:SS)
    let colons = 0;
    let out = '';
    for (const ch of cleaned) {
      if (ch === ':') {
        if (colons >= 2) continue;
        colons += 1;
      }
      out += ch;
    }
    return out.slice(0, 8);
  }

  /**
   * Forgiving error-correcting timestamp parser & formatter.
   * Handles: "90" -> 1:30, "1:75" -> 2:15, "1:5" -> 1:05, "2m 10s" -> 2:10,
   * and clamps to [0, maxSeconds] when maxSeconds > 0.
   */
  function coerceTimeSeconds(input, maxSeconds = 0) {
    if (typeof input === 'number' && Number.isFinite(input)) {
      const clamped = clampSeconds(input, maxSeconds);
      return { seconds: clamped, formatted: formatTime(clamped) };
    }
    if (typeof input !== 'string') return null;

    const trimmed = input.trim();
    if (!trimmed) return null;

    // Support shorthand pastes like "1h 2m 3s", "2m30s", "45s"
    const hmsMatch = trimmed.match(/^(?:(\d+)\s*h)?\s*(?:(\d+)\s*m)?\s*(?:(\d+)\s*s)?$/i);
    if (hmsMatch && (hmsMatch[1] || hmsMatch[2] || hmsMatch[3])) {
      const total =
        (Number(hmsMatch[1]) || 0) * 3600 +
        (Number(hmsMatch[2]) || 0) * 60 +
        (Number(hmsMatch[3]) || 0);
      const clamped = clampSeconds(total, maxSeconds);
      return { seconds: clamped, formatted: formatTime(clamped) };
    }

    const cleaned = sanitizeTimeCharacters(trimmed);
    if (!/\d/.test(cleaned)) return null;

    const parts = cleaned.split(':').map((p) => (p === '' ? 0 : parseInt(p, 10)));
    let total = 0;
    if (parts.length === 1) {
      total = parts[0];
    } else if (parts.length === 2) {
      total = parts[0] * 60 + parts[1];
    } else {
      total = parts[0] * 3600 + parts[1] * 60 + parts[2];
    }

    if (!Number.isFinite(total)) return null;
    const clamped = clampSeconds(total, maxSeconds);
    return { seconds: clamped, formatted: formatTime(clamped) };
  }

  function clampSeconds(seconds, maxSeconds) {
    let val = Math.max(0, Math.floor(seconds));
    if (Number.isFinite(maxSeconds) && maxSeconds > 0) {
      val = Math.min(val, Math.floor(maxSeconds));
    }
    return val;
  }

  function parseTime(input) {
    const coerced = coerceTimeSeconds(input);
    return coerced ? coerced.seconds : null;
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

  /**
   * Check whether a stamp at the same start (and end, if range) already exists.
   */
  function hasDuplicateStamp(stamps, { time, endTime = null, ignoreId = null }) {
    if (!Array.isArray(stamps) || !Number.isFinite(time)) return false;
    const targetStart = Math.floor(time);
    const targetEnd =
      typeof endTime === 'number' && Number.isFinite(endTime) && endTime > time + THRESHOLDS.MIN_RANGE_SECONDS
        ? Math.floor(endTime)
        : null;

    return stamps.some((s) => {
      if (!s || (ignoreId && s.id === ignoreId)) return false;
      const sStart = Math.floor(s.time);
      const sEnd = isRangeStamp(s) ? Math.floor(s.endTime) : null;
      return sStart === targetStart && sEnd === targetEnd;
    });
  }

  ns.time = {
    isRangeStamp,
    isStampActiveAt,
    formatTime,
    formatStampRange,
    getStampDisplayLabel,
    sanitizeTimeCharacters,
    coerceTimeSeconds,
    hasDuplicateStamp,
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
