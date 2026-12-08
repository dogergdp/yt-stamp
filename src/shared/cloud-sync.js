/* Cloudflare Workers + D1 Cloud-First Sync Client (runs in background worker) */
(function (root) {
  'use strict';

  const ns = root.YTStamp = root.YTStamp || {};
  const { STORAGE_KEYS, DEFAULT_SYNC_CONFIG } = ns.constants;
  const storage = ns.storage;
  const api = ns.browserApi;

  function normalizeEndpoint(raw) {
    if (typeof raw !== 'string') return '';
    let url = raw.trim().replace(/\/+$/, '');
    if (url && !/^https?:\/\//i.test(url)) {
      url = `https://${url}`;
    }
    return url;
  }

  async function getSyncConfig() {
    const data = await api.storageGet(STORAGE_KEYS.SYNC_CONFIG);
    return { ...DEFAULT_SYNC_CONFIG, ...(data?.[STORAGE_KEYS.SYNC_CONFIG] || {}) };
  }

  async function saveSyncConfig(partial) {
    const next = { ...(await getSyncConfig()), ...partial };
    if (typeof next.endpoint === 'string') {
      next.endpoint = normalizeEndpoint(next.endpoint);
    }
    await api.storageSet({ [STORAGE_KEYS.SYNC_CONFIG]: next });
    return next;
  }

  async function clearSyncConfig() {
    const next = { ...DEFAULT_SYNC_CONFIG, manuallyDisconnected: true };
    await api.storageSet({
      [STORAGE_KEYS.SYNC_CONFIG]: next,
      [STORAGE_KEYS.SYNC_QUEUE]: []
    });
    return next;
  }

  async function getQueue() {
    const data = await api.storageGet(STORAGE_KEYS.SYNC_QUEUE);
    return Array.isArray(data?.[STORAGE_KEYS.SYNC_QUEUE]) ? data[STORAGE_KEYS.SYNC_QUEUE] : [];
  }

  async function saveQueue(queue) {
    await api.storageSet({ [STORAGE_KEYS.SYNC_QUEUE]: queue });
  }

  async function enqueueMutation(mutation) {
    const queue = await getQueue();
    queue.push(mutation);
    await saveQueue(queue);
  }

  async function requestJson(endpoint, token, path, options = {}) {
    const base = normalizeEndpoint(endpoint);
    if (!base) throw new Error('Cloudflare Worker URL is required');
    if (!token) throw new Error('API token is required');

    const response = await fetch(`${base}${path}`, {
      method: options.method || 'GET',
      headers: {
        Authorization: `Bearer ${token}`,
        ...(options.body ? { 'Content-Type': 'application/json' } : {})
      },
      body: options.body ? JSON.stringify(options.body) : undefined
    });

    let payload = null;
    try {
      payload = await response.json();
    } catch (_) {}

    if (!response.ok || (payload && payload.ok === false)) {
      throw new Error(payload?.error || `HTTP ${response.status}`);
    }
    return payload || { ok: true };
  }

  async function testConnection(endpoint, token) {
    return requestJson(endpoint, token, '/api/health', { method: 'GET' });
  }

  async function sendSingleMutation(config, mutation) {
    switch (mutation.kind) {
      case 'upsert_stamp':
        await requestJson(
          config.endpoint,
          config.token,
          `/api/stamps/${encodeURIComponent(mutation.stamp.id)}`,
          {
            method: 'PUT',
            body: { video: mutation.video, stamp: mutation.stamp }
          }
        );
        return;

      case 'update_video':
        await requestJson(
          config.endpoint,
          config.token,
          `/api/videos/${encodeURIComponent(mutation.video.videoId)}`,
          {
            method: 'PATCH',
            body: mutation.video
          }
        );
        return;

      case 'delete_stamp':
        await requestJson(
          config.endpoint,
          config.token,
          `/api/stamps/${encodeURIComponent(mutation.stampId)}`,
          {
            method: 'DELETE',
            body: { deletedAt: mutation.deletedAt }
          }
        );
        return;

      case 'delete_video':
        await requestJson(
          config.endpoint,
          config.token,
          `/api/videos/${encodeURIComponent(mutation.videoId)}`,
          {
            method: 'DELETE',
            body: { deletedAt: mutation.deletedAt }
          }
        );
        return;

      case 'push_videos':
        await requestJson(config.endpoint, config.token, '/api/sync/push', {
          method: 'POST',
          body: { videos: mutation.videos }
        });
        return;

      default:
        return;
    }
  }

  async function flushQueue(configOverride) {
    const config = configOverride || (await getSyncConfig());
    if (!config.enabled || !config.endpoint || !config.token) return 0;

    const queue = await getQueue();
    if (queue.length === 0) return 0;

    const videosById = {};
    const deletedStamps = [];
    const deletedVideos = [];

    for (const item of queue) {
      if (item.kind === 'upsert_stamp' && item.video?.videoId && item.stamp?.id) {
        const rec = videosById[item.video.videoId] || { ...item.video, stamps: [] };
        rec.stamps.push(item.stamp);
        videosById[item.video.videoId] = rec;
      } else if (item.kind === 'update_video' && item.video?.videoId) {
        const existing = videosById[item.video.videoId];
        videosById[item.video.videoId] = existing
          ? { ...existing, ...item.video, stamps: existing.stamps }
          : { ...item.video, stamps: [] };
      } else if (item.kind === 'push_videos' && Array.isArray(item.videos)) {
        for (const rec of item.videos) {
          if (!rec?.videoId) continue;
          const existing = videosById[rec.videoId] || { ...rec, stamps: [] };
          existing.stamps.push(...(rec.stamps || []));
          videosById[rec.videoId] = existing;
        }
      } else if (item.kind === 'delete_stamp' && item.stampId) {
        deletedStamps.push({ id: item.stampId, deletedAt: item.deletedAt });
      } else if (item.kind === 'delete_video' && item.videoId) {
        deletedVideos.push({ videoId: item.videoId, deletedAt: item.deletedAt });
      }
    }

    await requestJson(config.endpoint, config.token, '/api/sync/push', {
      method: 'POST',
      body: {
        videos: Object.values(videosById),
        deletedStamps,
        deletedVideos
      }
    });

    await saveQueue([]);
    return queue.length;
  }

  async function handleMutation(mutation) {
    const config = await getSyncConfig();
    if (!config.enabled || !config.endpoint || !config.token) {
      return { skipped: true };
    }

    try {
      await flushQueue(config);
      await sendSingleMutation(config, mutation);
      await saveSyncConfig({ lastSyncedAt: Date.now(), lastError: '' });
      return { ok: true };
    } catch (err) {
      await enqueueMutation(mutation);
      const error = err instanceof Error ? err.message : 'Sync failed';
      await saveSyncConfig({ lastError: error });
      return { ok: false, queued: true, error };
    }
  }

  /**
   * Cloud-first single-video fetch: refreshes just one video from Cloudflare D1.
   */
  async function fetchVideoFromCloud(videoId) {
    if (!videoId) return { skipped: true };
    const config = await getSyncConfig();
    if (!config.enabled || !config.endpoint || !config.token) {
      return { skipped: true };
    }

    try {
      await flushQueue(config);
      const data = await requestJson(
        config.endpoint,
        config.token,
        `/api/videos/${encodeURIComponent(videoId)}`,
        { method: 'GET' }
      );
      const record = await storage.applyRemoteVideo(videoId, data.video, data.stamps || []);
      return { ok: true, record };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : 'Fetch failed' };
    }
  }

  async function syncNow(options = {}) {
    const config = await getSyncConfig();
    if (!config.enabled || !config.endpoint || !config.token) {
      return { ok: false, error: 'Cloud sync is not configured' };
    }

    try {
      await flushQueue(config);

      const full = Boolean(options.full) || !config.lastSyncedAt;
      const since = full ? 0 : Math.max(0, config.lastSyncedAt - 5000);
      const data = await requestJson(config.endpoint, config.token, `/api/sync?since=${since}`, {
        method: 'GET'
      });

      const merged = await storage.applyRemoteSync({
        full,
        videos: data.videos || [],
        stamps: data.stamps || []
      });

      const syncedAt = Number(data.serverTime) || Date.now();
      await saveSyncConfig({ lastSyncedAt: syncedAt, lastError: '' });

      return {
        ok: true,
        full,
        videosCount: Object.keys(merged).length,
        lastSyncedAt: syncedAt
      };
    } catch (err) {
      const error = err instanceof Error ? err.message : 'Sync failed';
      await saveSyncConfig({ lastError: error });
      return { ok: false, error };
    }
  }

  async function connectAndSync(endpoint, token) {
    const cleanEndpoint = normalizeEndpoint(endpoint);
    const cleanToken = String(token || '').trim();

    await testConnection(cleanEndpoint, cleanToken);

    const config = await saveSyncConfig({
      enabled: true,
      endpoint: cleanEndpoint,
      token: cleanToken,
      lastError: '',
      manuallyDisconnected: false
    });

    const localVideos = await storage.getAllVideos();
    const localList = Object.values(localVideos).filter((rec) => rec?.stamps?.length > 0);
    if (localList.length > 0) {
      await requestJson(config.endpoint, config.token, '/api/sync/push', {
        method: 'POST',
        body: { videos: localList }
      });
    }

    return syncNow({ full: true });
  }

  function parseEnvText(text) {
    const result = {};
    if (typeof text !== 'string') return result;
    for (const rawLine of text.split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line || line.startsWith('#')) continue;
      const eq = line.indexOf('=');
      if (eq <= 0) continue;
      const key = line.slice(0, eq).trim();
      let val = line.slice(eq + 1).trim();
      if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
        val = val.slice(1, -1);
      }
      result[key] = val;
    }
    return result;
  }

  function isPlaceholderValue(value) {
    if (!value) return true;
    const lower = value.toLowerCase();
    return (
      lower.includes('your-subdomain') ||
      lower.includes('replace-with-your') ||
      lower.includes('yourname.workers.dev')
    );
  }

  /**
   * Read local config.env (or .env) directly from the extension folder at runtime — zero build step.
   */
  async function loadRuntimeEnv() {
    for (const filename of ['config.env', '.env']) {
      try {
        const url = api.getExtensionUrl(filename);
        if (!url) continue;
        const res = await fetch(url);
        if (!res.ok) continue;
        const parsed = parseEnvText(await res.text());
        const endpoint = normalizeEndpoint(parsed.YTSTAMP_CLOUD_URL || '');
        const token = String(parsed.YTSTAMP_API_TOKEN || '').trim();
        if (endpoint && token && !isPlaceholderValue(endpoint) && !isPlaceholderValue(token)) {
          return { endpoint, token, source: filename };
        }
      } catch (_) {
        // File doesn't exist — normal when using local-only mode or manual UI setup
      }
    }
    return { endpoint: '', token: '', source: '' };
  }

  /**
   * Auto-connect using local config.env on fresh install (unless user manually disconnected).
   */
  async function bootstrapFromEnvFile() {
    const env = await loadRuntimeEnv();
    if (!env.endpoint || !env.token) return { skipped: true };

    const config = await getSyncConfig();
    if (config.manuallyDisconnected) return { skipped: true };

    if (!config.enabled || !config.endpoint || !config.token) {
      try {
        return await connectAndSync(env.endpoint, env.token);
      } catch (err) {
        return { ok: false, error: err instanceof Error ? err.message : 'Auto-connect failed' };
      }
    }

    return syncNow({ full: false });
  }

  ns.cloudSync = {
    normalizeEndpoint,
    parseEnvText,
    loadRuntimeEnv,
    getSyncConfig,
    saveSyncConfig,
    clearSyncConfig,
    testConnection,
    handleMutation,
    flushQueue,
    fetchVideoFromCloud,
    syncNow,
    connectAndSync,
    bootstrapFromEnvFile
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = ns.cloudSync;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
