/* Per-video keyed storage repository (ytstamp_v:<videoId> + ytstamp_index)
   Supports colors, tags, folders, multi-line notes, legacy migration & cloud merge */
(function (root) {
  'use strict';

  const ns = root.YTStamp = root.YTStamp || {};
  const { STORAGE_KEYS, MESSAGES, COLORS, DEFAULT_SETTINGS, THRESHOLDS } = ns.constants;
  const { sortStamps } = ns.time;
  const api = ns.browserApi;

  let migrationPromise = null;

  function videoKey(videoId) {
    return `${STORAGE_KEYS.VIDEO_PREFIX}${videoId}`;
  }

  function generateId() {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return crypto.randomUUID();
    }
    return `st_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 9)}`;
  }

  function roundCentiseconds(value) {
    return Math.round(value * 100) / 100;
  }

  function normalizeTags(input) {
    const rawList = typeof input === 'string'
      ? input.split(/[,\s]+/)
      : Array.isArray(input)
        ? input
        : [];

    const seen = new Set();
    const result = [];
    for (const item of rawList) {
      const tag = String(item || '')
        .trim()
        .toLowerCase()
        .replace(/^#+/, '')
        .slice(0, THRESHOLDS.MAX_TAG_LENGTH);
      if (tag && !seen.has(tag)) {
        seen.add(tag);
        result.push(tag);
        if (result.length >= THRESHOLDS.MAX_TAGS_PER_STAMP) break;
      }
    }
    return result;
  }

  function normalizeFolder(folder) {
    if (typeof folder !== 'string') return '';
    return folder.trim().slice(0, THRESHOLDS.MAX_FOLDER_LENGTH);
  }

  function normalizeStamp(raw) {
    const now = Date.now();
    const time = roundCentiseconds(Math.max(0, Number(raw?.time) || 0));
    let endTime = null;

    if (raw?.endTime !== null && raw?.endTime !== undefined && raw?.endTime !== '') {
      const parsedEnd = Number(raw.endTime);
      if (Number.isFinite(parsedEnd) && parsedEnd > time + THRESHOLDS.MIN_RANGE_SECONDS) {
        endTime = roundCentiseconds(parsedEnd);
      }
    }

    const createdAt = Number(raw?.createdAt) || now;
    const updatedAt = Number(raw?.updatedAt) || now;
    const rawThumb = typeof raw?.thumb === 'string' ? raw.thumb : '';
    const thumb =
      rawThumb.startsWith('data:image/') && rawThumb.length <= THRESHOLDS.MAX_THUMB_LENGTH
        ? rawThumb
        : '';

    return {
      id: raw?.id || generateId(),
      time,
      endTime,
      label: typeof raw?.label === 'string'
        ? raw.label.trim().slice(0, THRESHOLDS.MAX_LABEL_LENGTH)
        : '',
      notes: typeof raw?.notes === 'string'
        ? raw.notes.trim().slice(0, THRESHOLDS.MAX_NOTES_LENGTH)
        : '',
      tags: normalizeTags(raw?.tags),
      color: typeof raw?.color === 'string' && raw.color ? raw.color : COLORS.YELLOW,
      thumb,
      createdAt,
      updatedAt
    };
  }

  function buildIndexEntry(record) {
    const tagSet = new Set();
    for (const s of record.stamps || []) {
      for (const t of s.tags || []) tagSet.add(t);
    }
    return {
      videoId: record.videoId,
      title: record.title || 'YouTube Video',
      channel: record.channel || '',
      duration: Number(record.duration) || 0,
      folder: normalizeFolder(record.folder),
      stampCount: (record.stamps || []).length,
      tags: [...tagSet],
      updatedAt: Number(record.updatedAt) || Date.now()
    };
  }

  function notifyCloudMutation(mutation) {
    api.sendRuntimeMessage({ type: MESSAGES.SYNC_MUTATION, mutation });
  }

  /* -------------------- Automatic Legacy Blob Migration -------------------- */

  async function ensureMigrated() {
    if (!migrationPromise) {
      migrationPromise = (async () => {
        const legacyData = await api.storageGet(STORAGE_KEYS.LEGACY_VIDEOS);
        const legacyMap = legacyData?.[STORAGE_KEYS.LEGACY_VIDEOS];
        if (!legacyMap || typeof legacyMap !== 'object') return;

        const indexData = await api.storageGet(STORAGE_KEYS.VIDEO_INDEX);
        const index = { ...(indexData?.[STORAGE_KEYS.VIDEO_INDEX] || {}) };
        const toWrite = {};

        for (const [vid, rec] of Object.entries(legacyMap)) {
          if (!vid || !rec || !Array.isArray(rec.stamps) || rec.stamps.length === 0) continue;
          const normalizedRec = {
            videoId: vid,
            title: rec.title || 'YouTube Video',
            channel: rec.channel || '',
            duration: Number(rec.duration) || 0,
            folder: normalizeFolder(rec.folder),
            updatedAt: Number(rec.updatedAt) || Date.now(),
            stamps: sortStamps(rec.stamps.map(normalizeStamp))
          };
          toWrite[videoKey(vid)] = normalizedRec;
          index[vid] = buildIndexEntry(normalizedRec);
        }

        toWrite[STORAGE_KEYS.VIDEO_INDEX] = index;
        await api.storageSet(toWrite);
        await api.storageRemove(STORAGE_KEYS.LEGACY_VIDEOS);
      })().catch(() => {
        migrationPromise = null;
      });
    }
    return migrationPromise;
  }

  /* -------------------- Index & Per-Video Reads -------------------- */

  async function getVideoIndex() {
    await ensureMigrated();
    const data = await api.storageGet(STORAGE_KEYS.VIDEO_INDEX);
    return data?.[STORAGE_KEYS.VIDEO_INDEX] || {};
  }

  async function getVideoRecord(videoId) {
    if (!videoId) return null;
    await ensureMigrated();
    const key = videoKey(videoId);
    const data = await api.storageGet(key);
    return data?.[key] || null;
  }

  async function getAllVideos() {
    const index = await getVideoIndex();
    const ids = Object.keys(index);
    if (ids.length === 0) return {};

    const keys = ids.map(videoKey);
    const data = await api.storageGet(keys);
    const result = {};
    for (const vid of ids) {
      const rec = data?.[videoKey(vid)];
      if (rec?.stamps?.length > 0) {
        result[vid] = rec;
      }
    }
    return result;
  }

  async function getAllFolders() {
    const index = await getVideoIndex();
    const folders = new Set();
    for (const entry of Object.values(index)) {
      if (entry?.folder) folders.add(entry.folder);
    }
    return [...folders].sort((a, b) => a.localeCompare(b));
  }

  async function getAllTags() {
    const index = await getVideoIndex();
    const tags = new Set();
    for (const entry of Object.values(index)) {
      for (const t of entry?.tags || []) tags.add(t);
    }
    return [...tags].sort((a, b) => a.localeCompare(b));
  }

  /* -------------------- Per-Video Writes (O(1) Local + Cloud Mutation) -------------------- */

  async function writeVideoRecord(record, indexOverride) {
    const index = indexOverride || { ...(await getVideoIndex()) };
    const key = videoKey(record.videoId);

    if (!record.stamps || record.stamps.length === 0) {
      delete index[record.videoId];
      await api.storageSet({ [STORAGE_KEYS.VIDEO_INDEX]: index });
      await api.storageRemove(key);
      return null;
    }

    record.stamps = sortStamps(record.stamps);
    index[record.videoId] = buildIndexEntry(record);
    await api.storageSet({
      [key]: record,
      [STORAGE_KEYS.VIDEO_INDEX]: index
    });
    return record;
  }

  async function upsertStamp(videoMeta, stampInput) {
    if (!videoMeta?.videoId) return null;

    const now = Date.now();
    const existing = await getVideoRecord(videoMeta.videoId);
    const record = existing
      ? { ...existing, stamps: [...existing.stamps] }
      : {
          videoId: videoMeta.videoId,
          title: videoMeta.title || 'YouTube Video',
          channel: videoMeta.channel || '',
          duration: Number(videoMeta.duration) || 0,
          folder: normalizeFolder(videoMeta.folder),
          updatedAt: now,
          stamps: []
        };

    if (videoMeta.title) record.title = videoMeta.title;
    if (videoMeta.channel) record.channel = videoMeta.channel;
    if (Number(videoMeta.duration) > 0) record.duration = Number(videoMeta.duration);
    if (typeof videoMeta.folder === 'string') record.folder = normalizeFolder(videoMeta.folder);

    const existingIdx = stampInput?.id
      ? record.stamps.findIndex((item) => item.id === stampInput.id)
      : -1;
    const prevStamp = existingIdx >= 0 ? record.stamps[existingIdx] : null;

    const normalized = normalizeStamp({
      ...prevStamp,
      ...stampInput,
      createdAt: prevStamp?.createdAt || stampInput?.createdAt || now,
      updatedAt: now
    });

    if (existingIdx >= 0) {
      record.stamps[existingIdx] = normalized;
    } else {
      record.stamps.push(normalized);
    }

    record.updatedAt = now;
    await writeVideoRecord(record);

    notifyCloudMutation({
      kind: 'upsert_stamp',
      video: {
        videoId: record.videoId,
        title: record.title,
        channel: record.channel,
        duration: record.duration,
        folder: record.folder,
        updatedAt: record.updatedAt
      },
      stamp: normalized
    });

    return { record, stamp: normalized };
  }

  async function updateVideoFolder(videoMeta, folderName) {
    if (!videoMeta?.videoId) return null;
    const existing = await getVideoRecord(videoMeta.videoId);
    if (!existing) return null;

    const now = Date.now();
    const record = {
      ...existing,
      folder: normalizeFolder(folderName),
      updatedAt: now
    };
    await writeVideoRecord(record);

    notifyCloudMutation({
      kind: 'update_video',
      video: {
        videoId: record.videoId,
        title: record.title,
        channel: record.channel,
        duration: record.duration,
        folder: record.folder,
        updatedAt: record.updatedAt
      }
    });

    return record;
  }

  async function deleteStamp(videoId, stampId) {
    if (!videoId || !stampId) return null;
    const existing = await getVideoRecord(videoId);
    if (!existing) return null;

    const now = Date.now();
    const record = {
      ...existing,
      updatedAt: now,
      stamps: existing.stamps.filter((item) => item.id !== stampId)
    };

    const saved = await writeVideoRecord(record);
    notifyCloudMutation({ kind: 'delete_stamp', videoId, stampId, deletedAt: now });
    return saved;
  }

  async function clearVideoStamps(videoId) {
    if (!videoId) return;
    const existing = await getVideoRecord(videoId);
    if (!existing) return;

    const now = Date.now();
    await writeVideoRecord({ ...existing, stamps: [] });
    notifyCloudMutation({ kind: 'delete_video', videoId, deletedAt: now });
  }

  /* -------------------- Settings -------------------- */

  async function getSettings() {
    const data = await api.storageGet(STORAGE_KEYS.SETTINGS);
    return { ...DEFAULT_SETTINGS, ...(data?.[STORAGE_KEYS.SETTINGS] || {}) };
  }

  async function saveSettings(partial) {
    const next = { ...(await getSettings()), ...partial };
    await api.storageSet({ [STORAGE_KEYS.SETTINGS]: next });
    return next;
  }

  /* -------------------- Import & Cloud Sync Merge -------------------- */

  async function mergeImportedVideos(payload) {
    if (!payload || typeof payload !== 'object') return 0;
    const source = payload.videos && typeof payload.videos === 'object'
      ? payload.videos
      : payload;

    const index = { ...(await getVideoIndex()) };
    const toWrite = {};
    const touchedRecords = [];
    let addedCount = 0;

    for (const [vid, incoming] of Object.entries(source)) {
      if (!vid || !incoming || !Array.isArray(incoming.stamps)) continue;

      const existing = await getVideoRecord(vid);
      const target = existing
        ? { ...existing, stamps: [...existing.stamps] }
        : {
            videoId: vid,
            title: incoming.title || 'YouTube Video',
            channel: incoming.channel || '',
            duration: Number(incoming.duration) || 0,
            folder: normalizeFolder(incoming.folder),
            updatedAt: Number(incoming.updatedAt) || Date.now(),
            stamps: []
          };

      if (incoming.folder && !target.folder) target.folder = normalizeFolder(incoming.folder);

      const existingIds = new Set(target.stamps.map((s) => s.id));
      let changed = false;
      for (const rawStamp of incoming.stamps) {
        const stamp = normalizeStamp(rawStamp);
        if (!existingIds.has(stamp.id)) {
          target.stamps.push(stamp);
          existingIds.add(stamp.id);
          addedCount += 1;
          changed = true;
        }
      }

      if (changed) {
        target.stamps = sortStamps(target.stamps);
        target.updatedAt = Date.now();
        toWrite[videoKey(vid)] = target;
        index[vid] = buildIndexEntry(target);
        touchedRecords.push(target);
      }
    }

    if (touchedRecords.length > 0) {
      toWrite[STORAGE_KEYS.VIDEO_INDEX] = index;
      await api.storageSet(toWrite);
      notifyCloudMutation({ kind: 'push_videos', videos: touchedRecords });
    }
    return addedCount;
  }

  /**
   * Apply a single cloud-first video refresh from GET /api/videos/:videoId.
   */
  async function applyRemoteVideo(videoId, remoteVideo, remoteStamps = []) {
    if (!videoId) return null;
    await ensureMigrated();

    if (!remoteVideo && remoteStamps.length === 0) {
      return getVideoRecord(videoId);
    }

    const existing = await getVideoRecord(videoId);
    const activeRemote = remoteStamps.filter((s) => !s.deletedAt).map(normalizeStamp);

    if (activeRemote.length === 0) {
      if (existing) {
        await writeVideoRecord({ ...existing, stamps: [] });
      }
      return null;
    }

    const merged = {
      videoId,
      title: remoteVideo?.title || existing?.title || 'YouTube Video',
      channel: remoteVideo?.channel || existing?.channel || '',
      duration: Number(remoteVideo?.duration) || existing?.duration || 0,
      folder:
        typeof remoteVideo?.folder === 'string'
          ? normalizeFolder(remoteVideo.folder)
          : existing?.folder || '',
      updatedAt: Math.max(Number(remoteVideo?.updatedAt) || 0, existing?.updatedAt || 0, Date.now()),
      stamps: sortStamps(activeRemote)
    };

    return writeVideoRecord(merged);
  }

  /**
   * Merge full (since=0) or incremental (since>0) remote Cloudflare D1 payload.
   */
  async function applyRemoteSync({ full, videos: remoteVideos = [], stamps: remoteStamps = [] }) {
    await ensureMigrated();
    const prevIndex = await getVideoIndex();
    const current = full ? {} : await getAllVideos();

    for (const rv of remoteVideos) {
      if (!rv?.videoId) continue;
      const existing = current[rv.videoId] || {
        videoId: rv.videoId,
        title: rv.title || 'YouTube Video',
        channel: rv.channel || '',
        duration: Number(rv.duration) || 0,
        folder: normalizeFolder(rv.folder),
        updatedAt: Number(rv.updatedAt) || Date.now(),
        stamps: []
      };
      if (rv.title) existing.title = rv.title;
      if (rv.channel) existing.channel = rv.channel;
      if (Number(rv.duration) > 0) existing.duration = Number(rv.duration);
      if (typeof rv.folder === 'string' && (Number(rv.updatedAt) || 0) >= (existing.updatedAt || 0)) {
        existing.folder = normalizeFolder(rv.folder);
      }
      existing.updatedAt = Math.max(existing.updatedAt || 0, Number(rv.updatedAt) || 0);
      current[rv.videoId] = existing;
    }

    for (const rs of remoteStamps) {
      if (!rs?.id || !rs?.videoId) continue;

      if (rs.deletedAt) {
        const rec = current[rs.videoId];
        if (!rec) continue;
        rec.stamps = rec.stamps.filter((local) => {
          if (local.id !== rs.id) return true;
          return (local.updatedAt || 0) > rs.deletedAt;
        });
        continue;
      }

      const rec = current[rs.videoId] || {
        videoId: rs.videoId,
        title: 'YouTube Video',
        channel: '',
        duration: 0,
        folder: '',
        updatedAt: Number(rs.updatedAt) || Date.now(),
        stamps: []
      };

      const normalized = normalizeStamp(rs);
      const idx = rec.stamps.findIndex((s) => s.id === normalized.id);
      if (idx >= 0) {
        const localUpdated = rec.stamps[idx].updatedAt || rec.stamps[idx].createdAt || 0;
        if (normalized.updatedAt >= localUpdated) rec.stamps[idx] = normalized;
      } else {
        rec.stamps.push(normalized);
      }
      current[rs.videoId] = rec;
    }

    const nextIndex = {};
    const toWrite = {};
    const toRemove = [];

    for (const [vid, rec] of Object.entries(current)) {
      if (!rec.stamps || rec.stamps.length === 0) {
        toRemove.push(videoKey(vid));
        delete current[vid];
      } else {
        rec.stamps = sortStamps(rec.stamps);
        toWrite[videoKey(vid)] = rec;
        nextIndex[vid] = buildIndexEntry(rec);
      }
    }

    // Remove keys that vanished on full sync
    if (full) {
      for (const oldId of Object.keys(prevIndex)) {
        if (!nextIndex[oldId]) toRemove.push(videoKey(oldId));
      }
    }

    toWrite[STORAGE_KEYS.VIDEO_INDEX] = nextIndex;
    await api.storageSet(toWrite);
    if (toRemove.length > 0) {
      await api.storageRemove(toRemove);
    }

    return current;
  }

  function isVideoStorageChange(changes, videoId) {
    if (!changes) return false;
    if (videoId && changes[videoKey(videoId)]) return true;
    return Boolean(changes[STORAGE_KEYS.VIDEO_INDEX] || changes[STORAGE_KEYS.LEGACY_VIDEOS]);
  }

  ns.storage = {
    videoKey,
    generateId,
    normalizeTags,
    normalizeFolder,
    normalizeStamp,
    getVideoIndex,
    getVideoRecord,
    getAllVideos,
    getAllFolders,
    getAllTags,
    upsertStamp,
    updateVideoFolder,
    deleteStamp,
    clearVideoStamps,
    getSettings,
    saveSettings,
    mergeImportedVideos,
    applyRemoteVideo,
    applyRemoteSync,
    isVideoStorageChange
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = ns.storage;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
