/* YouTube DOM adapter — single place for all YouTube-specific selectors & playback controls */
(function (root) {
  'use strict';

  const ns = root.YTStamp = root.YTStamp || {};

  const SELECTORS = Object.freeze({
    player: '#movie_player, .html5-video-player',
    video: 'video.html5-main-video, video',
    progressBar: '.ytp-progress-bar',
    progressContainer: '.ytp-progress-bar-container',
    rightControls: '.ytp-right-controls',
    settingsButton: '.ytp-settings-button',
    secondaryInner: '#secondary #secondary-inner, #secondary-inner',
    title: 'h1.ytd-watch-metadata yt-formatted-string, h1.title yt-formatted-string, meta[name="title"]',
    channel: '#owner #channel-name a, ytd-channel-name a, #upload-info #channel-name yt-formatted-string'
  });

  function getPlayerEl() {
    return document.querySelector(SELECTORS.player);
  }

  function getVideoEl() {
    const player = getPlayerEl();
    if (player) {
      const video = player.querySelector(SELECTORS.video);
      if (video) return video;
    }
    return document.querySelector(SELECTORS.video);
  }

  function getProgressBarEl() {
    return getPlayerEl()?.querySelector(SELECTORS.progressBar) || null;
  }

  function getProgressContainerEl() {
    return getPlayerEl()?.querySelector(SELECTORS.progressContainer) || null;
  }

  function getRightControlsEl() {
    return getPlayerEl()?.querySelector(SELECTORS.rightControls) || null;
  }

  function getSettingsButtonEl() {
    return getRightControlsEl()?.querySelector(SELECTORS.settingsButton) || null;
  }

  function getSecondaryContainerEl() {
    return document.querySelector(SELECTORS.secondaryInner);
  }

  function isWatchPage() {
    return location.pathname === '/watch';
  }

  function getCurrentTime() {
    const video = getVideoEl();
    return video && Number.isFinite(video.currentTime) ? video.currentTime : 0;
  }

  function getDuration() {
    const video = getVideoEl();
    return video && Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 0;
  }

  function isPaused() {
    const video = getVideoEl();
    return video ? video.paused : true;
  }

  function seekTo(seconds) {
    const video = getVideoEl();
    if (!video || !Number.isFinite(seconds)) return;
    const duration = getDuration();
    const clamped = duration > 0 ? Math.min(seconds, duration) : seconds;
    video.currentTime = Math.max(0, clamped);
  }

  /**
   * Capture a compact 16:9 JPEG frame thumbnail of the current video frame.
   * Returns '' safely if video isn't ready or canvas is CORS-tainted.
   */
  function captureFrameThumbnail() {
    try {
      const video = getVideoEl();
      if (!video || video.readyState < 2 || !video.videoWidth || !video.videoHeight) {
        return '';
      }
      const width = 160;
      const height = 90;
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) return '';

      // Center-crop to 16:9
      const videoRatio = video.videoWidth / video.videoHeight;
      const targetRatio = width / height;
      let sx = 0, sy = 0, sw = video.videoWidth, sh = video.videoHeight;
      if (videoRatio > targetRatio) {
        sw = video.videoHeight * targetRatio;
        sx = (video.videoWidth - sw) / 2;
      } else if (videoRatio < targetRatio) {
        sh = video.videoWidth / targetRatio;
        sy = (video.videoHeight - sh) / 2;
      }

      ctx.drawImage(video, sx, sy, sw, sh, 0, 0, width, height);
      const dataUrl = canvas.toDataURL('image/jpeg', 0.68);
      return dataUrl && dataUrl.length <= 32000 ? dataUrl : '';
    } catch (_) {
      return '';
    }
  }

  function getVideoMeta(videoId) {
    const titleEl = document.querySelector(SELECTORS.title);
    const channelEl = document.querySelector(SELECTORS.channel);

    let title = '';
    if (titleEl) {
      title = titleEl.textContent
        ? titleEl.textContent.trim()
        : titleEl.getAttribute('content') || '';
    }
    if (!title) {
      title = (document.title || '').replace(/\s*-\s*YouTube\s*$/i, '').trim() || 'YouTube Video';
    }

    return {
      videoId,
      title,
      channel: channelEl?.textContent?.trim() || '',
      duration: getDuration()
    };
  }

  ns.youtube = {
    getPlayerEl,
    getVideoEl,
    getProgressBarEl,
    getProgressContainerEl,
    getRightControlsEl,
    getSettingsButtonEl,
    getSecondaryContainerEl,
    isWatchPage,
    getCurrentTime,
    getDuration,
    isPaused,
    seekTo,
    captureFrameThumbnail,
    getVideoMeta
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
