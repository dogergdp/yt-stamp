/* Shared constants, highlight color palette, message contracts, and SVG icons */
(function (root) {
  'use strict';

  const ns = root.YTStamp = root.YTStamp || {};

  const STORAGE_KEYS = Object.freeze({
    LEGACY_VIDEOS: 'ytstamp_videos',
    VIDEO_INDEX: 'ytstamp_index',
    VIDEO_PREFIX: 'ytstamp_v:',
    SETTINGS: 'ytstamp_settings',
    SYNC_CONFIG: 'ytstamp_sync_config',
    SYNC_QUEUE: 'ytstamp_sync_queue'
  });

  const MESSAGES = Object.freeze({
    GET_STATE: 'YTSTAMP_GET_STATE',
    CAPTURE_FRAME: 'YTSTAMP_CAPTURE_FRAME',
    SEEK: 'YTSTAMP_SEEK',
    START_RANGE: 'YTSTAMP_START_RANGE',
    FINISH_RANGE: 'YTSTAMP_FINISH_RANGE',
    CANCEL_RANGE: 'YTSTAMP_CANCEL_RANGE',
    OPEN_POPOVER: 'YTSTAMP_OPEN_POPOVER',
    OPEN_MANAGER: 'YTSTAMP_OPEN_MANAGER',
    SYNC_MUTATION: 'YTSTAMP_SYNC_MUTATION',
    SYNC_NOW: 'YTSTAMP_SYNC_NOW',
    SYNC_FETCH_VIDEO: 'YTSTAMP_SYNC_FETCH_VIDEO',
    SYNC_CONNECT: 'YTSTAMP_SYNC_CONNECT',
    SYNC_TEST: 'YTSTAMP_SYNC_TEST',
    SYNC_DISCONNECT: 'YTSTAMP_SYNC_DISCONNECT'
  });

  const COLORS = Object.freeze({
    YELLOW: '#FFD600',
    RED: '#FF4E45',
    BLUE: '#3EA6FF',
    GREEN: '#34A853',
    PURPLE: '#B388FF',
    BADGE_TEXT: '#0F0F0F'
  });

  const HIGHLIGHT_PALETTE = Object.freeze([
    { id: 'yellow', name: 'Yellow', hex: COLORS.YELLOW },
    { id: 'red', name: 'Important', hex: COLORS.RED },
    { id: 'blue', name: 'Reference', hex: COLORS.BLUE },
    { id: 'green', name: 'Takeaway', hex: COLORS.GREEN },
    { id: 'purple', name: 'Idea', hex: COLORS.PURPLE }
  ]);

  const DEFAULT_SETTINGS = Object.freeze({
    showSidePanel: true,
    panelCollapsed: false,
    theme: 'auto', // 'auto' | 'light' | 'dark'
    defaultColor: COLORS.YELLOW
  });

  const DEFAULT_SYNC_CONFIG = Object.freeze({
    enabled: false,
    endpoint: '',
    token: '',
    lastSyncedAt: 0,
    lastError: '',
    manuallyDisconnected: false
  });

  const THRESHOLDS = Object.freeze({
    MIN_RANGE_SECONDS: 0.5,
    ACTIVE_POINT_WINDOW: 1.25,
    MAX_LABEL_LENGTH: 240,
    MAX_NOTES_LENGTH: 2000,
    MAX_THUMB_LENGTH: 32000,
    MAX_FOLDER_LENGTH: 60,
    MAX_TAG_LENGTH: 32,
    MAX_TAGS_PER_STAMP: 10,
    DRAG_CLICK_PX: 5
  });

  const ICONS = Object.freeze({
    stamp:
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 4h12a1 1 0 0 1 1 1v15l-7-4-7 4V5a1 1 0 0 1 1-1z"/><line x1="9" y1="9.5" x2="15" y2="9.5"/></svg>',
    stampFilled:
      '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M6 3h12a1.5 1.5 0 0 1 1.5 1.5v16.1a.6.6 0 0 1-.9.52L12 17.2l-6.6 3.92a.6.6 0 0 1-.9-.52V4.5A1.5 1.5 0 0 1 6 3z"/></svg>',
    plus:
      '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>',
    range:
      '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7v10"/><path d="M20 7v10"/><path d="M4 12h16"/></svg>',
    copy:
      '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>',
    download:
      '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3v12"/><path d="m7 10 5 5 5-5"/><path d="M5 20h14"/></svg>',
    chevronDown:
      '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>',
    close:
      '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>',
    edit:
      '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 1 1 3 3L7 19l-4 1 1-4Z"/></svg>',
    trash:
      '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/></svg>',
    folder:
      '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z"/></svg>',
    external:
      '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 3h7v7"/><path d="M10 14 21 3"/><path d="M21 14v5a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5"/></svg>',
    arrowLeft:
      '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M19 12H5"/><path d="m12 19-7-7 7-7"/></svg>',
    arrowRight:
      '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14"/><path d="m12 5 7 7-7 7"/></svg>'
  });

  ns.constants = {
    STORAGE_KEYS,
    MESSAGES,
    COLORS,
    HIGHLIGHT_PALETTE,
    DEFAULT_SETTINGS,
    DEFAULT_SYNC_CONFIG,
    THRESHOLDS,
    ICONS
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = ns.constants;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
