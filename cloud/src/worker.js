/**
 * YT Stamp v2 — Cloudflare Worker + D1 Cloud-First Sync API
 *
 * Authentication:
 *   Authorization: Bearer <API_TOKEN>
 *   Set via: npx wrangler secret put API_TOKEN  (or cloud/.dev.vars locally)
 *
 * Endpoints:
 *   GET    /api/health                  Verify auth & return library stats
 *   GET    /api/videos/:videoId         Fetch single video + active stamps (cloud-first)
 *   PATCH  /api/videos/:videoId         Update video metadata / folder
 *   DELETE /api/videos/:videoId         Soft-delete all stamps for a video
 *   GET    /api/videos?q=&folder=&tag=  Search/filter videos & stamps in D1
 *   GET    /api/sync?since=<ms>         Full (since=0) or incremental sync pull
 *   PUT    /api/stamps/:id              Atomic upsert of one video + one stamp
 *   DELETE /api/stamps/:id              Soft-delete one stamp (tombstone)
 *   POST   /api/sync/push               Chunked batch upsert of videos, stamps & tombstones
 */

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, PUT, PATCH, POST, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Authorization, Content-Type',
  'Access-Control-Max-Age': '86400'
};

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      ...CORS_HEADERS
    }
  });
}

function timingSafeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const enc = new TextEncoder();
  const bufA = enc.encode(a);
  const bufB = enc.encode(b);
  if (bufA.length !== bufB.length) return false;
  let diff = 0;
  for (let i = 0; i < bufA.length; i++) {
    diff |= bufA[i] ^ bufB[i];
  }
  return diff === 0;
}

function isAuthorized(request, env) {
  const expected = env.API_TOKEN;
  if (!expected) return false;
  const header = request.headers.get('Authorization') || '';
  if (!header.startsWith('Bearer ')) return false;
  return timingSafeEqual(header.slice(7).trim(), expected);
}

function normalizeTags(raw) {
  if (!Array.isArray(raw)) return [];
  const seen = new Set();
  const clean = [];
  for (const item of raw) {
    const tag = String(item || '').trim().toLowerCase().replace(/^#+/, '').slice(0, 32);
    if (tag && !seen.has(tag)) {
      seen.add(tag);
      clean.push(tag);
      if (clean.length >= 10) break;
    }
  }
  return clean;
}

function parseTagsJson(raw) {
  try {
    return normalizeTags(JSON.parse(raw || '[]'));
  } catch (_) {
    return [];
  }
}

function mapVideoRow(row) {
  return {
    videoId: row.video_id,
    title: row.title || '',
    channel: row.channel || '',
    duration: Number(row.duration) || 0,
    folder: row.folder || '',
    updatedAt: Number(row.updated_at) || 0
  };
}

function mapStampRow(row) {
  return {
    id: row.id,
    videoId: row.video_id,
    time: Number(row.time) || 0,
    endTime: row.end_time !== null && row.end_time !== undefined ? Number(row.end_time) : null,
    label: row.label || '',
    notes: row.notes || '',
    tags: parseTagsJson(row.tags_json),
    color: row.color || '#FFD600',
    thumb: row.thumb || '',
    createdAt: Number(row.created_at) || 0,
    updatedAt: Number(row.updated_at) || 0,
    deletedAt: row.deleted_at ? Number(row.deleted_at) : null
  };
}

function prepareUpsertVideoStmt(db, video) {
  const now = Number(video.updatedAt) || Date.now();
  const folder = typeof video.folder === 'string' ? video.folder.trim().slice(0, 60) : null;

  return db
    .prepare(
      `INSERT INTO videos (video_id, title, channel, duration, folder, updated_at)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6)
       ON CONFLICT(video_id) DO UPDATE SET
         title      = CASE WHEN excluded.title != '' THEN excluded.title ELSE videos.title END,
         channel    = CASE WHEN excluded.channel != '' THEN excluded.channel ELSE videos.channel END,
         duration   = CASE WHEN excluded.duration > 0 THEN excluded.duration ELSE videos.duration END,
         folder     = CASE WHEN ?7 = 1 AND excluded.updated_at >= videos.updated_at THEN excluded.folder ELSE videos.folder END,
         updated_at = MAX(videos.updated_at, excluded.updated_at)`
    )
    .bind(
      String(video.videoId),
      String(video.title || ''),
      String(video.channel || ''),
      Number(video.duration) || 0,
      folder ?? '',
      now,
      folder !== null ? 1 : 0
    );
}

function prepareUpsertStampStmt(db, videoId, stamp) {
  const now = Date.now();
  const createdAt = Number(stamp.createdAt) || now;
  const updatedAt = Number(stamp.updatedAt) || createdAt;
  const deletedAt = stamp.deletedAt ? Number(stamp.deletedAt) : null;
  const endTime =
    stamp.endTime !== null && stamp.endTime !== undefined && Number.isFinite(Number(stamp.endTime))
      ? Number(stamp.endTime)
      : null;
  const tagsJson = JSON.stringify(normalizeTags(stamp.tags));
  const rawThumb = typeof stamp.thumb === 'string' && stamp.thumb.startsWith('data:image/') ? stamp.thumb.slice(0, 32000) : '';

  return db
    .prepare(
      `INSERT INTO stamps (id, video_id, time, end_time, label, notes, tags_json, color, thumb, created_at, updated_at, deleted_at)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12)
       ON CONFLICT(id) DO UPDATE SET
         time       = CASE WHEN excluded.updated_at >= stamps.updated_at THEN excluded.time ELSE stamps.time END,
         end_time   = CASE WHEN excluded.updated_at >= stamps.updated_at THEN excluded.end_time ELSE stamps.end_time END,
         label      = CASE WHEN excluded.updated_at >= stamps.updated_at THEN excluded.label ELSE stamps.label END,
         notes      = CASE WHEN excluded.updated_at >= stamps.updated_at THEN excluded.notes ELSE stamps.notes END,
         tags_json  = CASE WHEN excluded.updated_at >= stamps.updated_at THEN excluded.tags_json ELSE stamps.tags_json END,
         color      = CASE WHEN excluded.updated_at >= stamps.updated_at THEN excluded.color ELSE stamps.color END,
         thumb      = CASE WHEN excluded.thumb != '' AND excluded.updated_at >= stamps.updated_at THEN excluded.thumb ELSE stamps.thumb END,
         deleted_at = CASE WHEN excluded.updated_at >= stamps.updated_at THEN excluded.deleted_at ELSE stamps.deleted_at END,
         updated_at = MAX(stamps.updated_at, excluded.updated_at)`
    )
    .bind(
      String(stamp.id),
      String(videoId),
      Math.max(0, Number(stamp.time) || 0),
      endTime,
      String(stamp.label || '').slice(0, 240),
      String(stamp.notes || '').slice(0, 2000),
      tagsJson,
      String(stamp.color || '#FFD600'),
      rawThumb,
      createdAt,
      updatedAt,
      deletedAt
    );
}

async function handleHealth(env) {
  const counts = await env.DB.prepare(
    `SELECT
       (SELECT COUNT(DISTINCT video_id) FROM stamps WHERE deleted_at IS NULL) AS videosCount,
       (SELECT COUNT(*) FROM stamps WHERE deleted_at IS NULL) AS stampsCount`
  ).first();

  return jsonResponse({
    ok: true,
    version: 2,
    videosCount: Number(counts?.videosCount) || 0,
    stampsCount: Number(counts?.stampsCount) || 0,
    serverTime: Date.now()
  });
}

async function handleGetVideo(videoId, env) {
  const [videoRes, stampsRes] = await env.DB.batch([
    env.DB.prepare('SELECT video_id, title, channel, duration, folder, updated_at FROM videos WHERE video_id = ?1').bind(videoId),
    env.DB.prepare(
      `SELECT id, video_id, time, end_time, label, notes, tags_json, color, thumb, created_at, updated_at, deleted_at
       FROM stamps WHERE video_id = ?1 AND deleted_at IS NULL ORDER BY time ASC, created_at ASC`
    ).bind(videoId)
  ]);

  const videoRow = videoRes.results?.[0];
  const stamps = (stampsRes.results || []).map(mapStampRow);

  return jsonResponse({
    ok: true,
    serverTime: Date.now(),
    video: videoRow ? mapVideoRow(videoRow) : null,
    stamps
  });
}

async function handlePatchVideo(videoId, request, env) {
  const body = await request.json();
  const updatedAt = Number(body?.updatedAt) || Date.now();
  await prepareUpsertVideoStmt(env.DB, {
    videoId,
    title: body?.title || '',
    channel: body?.channel || '',
    duration: body?.duration || 0,
    folder: typeof body?.folder === 'string' ? body.folder : '',
    updatedAt
  }).run();

  return jsonResponse({ ok: true, videoId, updatedAt, serverTime: Date.now() });
}

async function handleListVideos(request, env) {
  const url = new URL(request.url);
  const q = (url.searchParams.get('q') || '').trim().toLowerCase();
  const folder = (url.searchParams.get('folder') || '').trim();
  const tag = (url.searchParams.get('tag') || '').trim().toLowerCase();
  const color = (url.searchParams.get('color') || '').trim().toUpperCase();
  const limit = Math.min(200, Math.max(1, Number(url.searchParams.get('limit')) || 100));

  const [videosRes, stampsRes] = await env.DB.batch([
    env.DB.prepare('SELECT video_id, title, channel, duration, folder, updated_at FROM videos ORDER BY updated_at DESC'),
    env.DB.prepare(
      `SELECT id, video_id, time, end_time, label, notes, tags_json, color, thumb, created_at, updated_at, deleted_at
       FROM stamps WHERE deleted_at IS NULL ORDER BY time ASC, created_at ASC`
    )
  ]);

  const stampsByVideo = new Map();
  for (const row of stampsRes.results || []) {
    const stamp = mapStampRow(row);
    if (!stampsByVideo.has(stamp.videoId)) stampsByVideo.set(stamp.videoId, []);
    stampsByVideo.get(stamp.videoId).push(stamp);
  }

  const results = [];
  for (const row of videosRes.results || []) {
    const video = mapVideoRow(row);
    const stamps = stampsByVideo.get(video.videoId) || [];
    if (stamps.length === 0) continue;

    if (folder && video.folder !== folder) continue;
    if (tag && !stamps.some((s) => s.tags.includes(tag))) continue;
    if (color && !stamps.some((s) => (s.color || '').toUpperCase() === color)) continue;
    if (q) {
      const textHit =
        video.title.toLowerCase().includes(q) ||
        video.channel.toLowerCase().includes(q) ||
        video.folder.toLowerCase().includes(q) ||
        stamps.some(
          (s) =>
            s.label.toLowerCase().includes(q) ||
            s.notes.toLowerCase().includes(q) ||
            s.tags.some((t) => t.includes(q))
        );
      if (!textHit) continue;
    }

    results.push({ ...video, stamps });
    if (results.length >= limit) break;
  }

  return jsonResponse({ ok: true, serverTime: Date.now(), videos: results });
}

async function handleSyncPull(request, env) {
  const url = new URL(request.url);
  const since = Math.max(0, Number(url.searchParams.get('since')) || 0);
  const serverTime = Date.now();

  const videosQuery = since > 0
    ? env.DB.prepare('SELECT video_id, title, channel, duration, folder, updated_at FROM videos WHERE updated_at >= ?1').bind(since)
    : env.DB.prepare('SELECT video_id, title, channel, duration, folder, updated_at FROM videos');

  const stampsQuery = since > 0
    ? env.DB.prepare(
        `SELECT id, video_id, time, end_time, label, notes, tags_json, color, thumb, created_at, updated_at, deleted_at
         FROM stamps WHERE updated_at >= ?1`
      ).bind(since)
    : env.DB.prepare(
        `SELECT id, video_id, time, end_time, label, notes, tags_json, color, thumb, created_at, updated_at, deleted_at
         FROM stamps WHERE deleted_at IS NULL`
      );

  const [videosRes, stampsRes] = await env.DB.batch([videosQuery, stampsQuery]);

  return jsonResponse({
    ok: true,
    full: since === 0,
    serverTime,
    videos: (videosRes.results || []).map(mapVideoRow),
    stamps: (stampsRes.results || []).map(mapStampRow)
  });
}

async function handleUpsertStamp(stampId, request, env) {
  const body = await request.json();
  if (!body?.video?.videoId || !body?.stamp) {
    return jsonResponse({ ok: false, error: 'Missing video or stamp payload' }, 400);
  }

  const stamp = { ...body.stamp, id: stampId };
  await env.DB.batch([
    prepareUpsertVideoStmt(env.DB, body.video),
    prepareUpsertStampStmt(env.DB, body.video.videoId, stamp)
  ]);

  return jsonResponse({ ok: true, id: stampId, serverTime: Date.now() });
}

async function handleDeleteStamp(stampId, request, env) {
  let deletedAt = Date.now();
  try {
    const body = await request.json();
    if (body?.deletedAt) deletedAt = Number(body.deletedAt) || deletedAt;
  } catch (_) {}

  await env.DB.prepare(
    `UPDATE stamps
     SET deleted_at = ?2, updated_at = MAX(updated_at, ?2)
     WHERE id = ?1`
  )
    .bind(stampId, deletedAt)
    .run();

  return jsonResponse({ ok: true, id: stampId, deletedAt, serverTime: Date.now() });
}

async function handleDeleteVideo(videoId, request, env) {
  let deletedAt = Date.now();
  try {
    const body = await request.json();
    if (body?.deletedAt) deletedAt = Number(body.deletedAt) || deletedAt;
  } catch (_) {}

  await env.DB.batch([
    env.DB.prepare(
      `UPDATE stamps
       SET deleted_at = ?2, updated_at = MAX(updated_at, ?2)
       WHERE video_id = ?1 AND deleted_at IS NULL`
    ).bind(videoId, deletedAt),
    env.DB.prepare(
      `UPDATE videos
       SET updated_at = MAX(updated_at, ?2)
       WHERE video_id = ?1`
    ).bind(videoId, deletedAt)
  ]);

  return jsonResponse({ ok: true, videoId, deletedAt, serverTime: Date.now() });
}

async function handleBatchPush(request, env) {
  const body = await request.json();
  const statements = [];

  if (body?.videos && typeof body.videos === 'object') {
    const records = Array.isArray(body.videos) ? body.videos : Object.values(body.videos);
    for (const rec of records) {
      if (!rec?.videoId) continue;
      statements.push(prepareUpsertVideoStmt(env.DB, rec));
      for (const stamp of rec.stamps || []) {
        if (stamp?.id) {
          statements.push(prepareUpsertStampStmt(env.DB, rec.videoId, stamp));
        }
      }
    }
  }

  for (const del of body?.deletedStamps || []) {
    if (!del?.id) continue;
    const deletedAt = Number(del.deletedAt) || Date.now();
    statements.push(
      env.DB.prepare(
        `UPDATE stamps
         SET deleted_at = ?2, updated_at = MAX(updated_at, ?2)
         WHERE id = ?1`
      ).bind(String(del.id), deletedAt)
    );
  }

  for (const delVid of body?.deletedVideos || []) {
    if (!delVid?.videoId) continue;
    const deletedAt = Number(delVid.deletedAt) || Date.now();
    statements.push(
      env.DB.prepare(
        `UPDATE stamps
         SET deleted_at = ?2, updated_at = MAX(updated_at, ?2)
         WHERE video_id = ?1 AND deleted_at IS NULL`
      ).bind(String(delVid.videoId), deletedAt)
    );
  }

  const CHUNK_SIZE = 80;
  for (let i = 0; i < statements.length; i += CHUNK_SIZE) {
    await env.DB.batch(statements.slice(i, i + CHUNK_SIZE));
  }

  return jsonResponse({
    ok: true,
    processed: statements.length,
    serverTime: Date.now()
  });
}

export default {
  async fetch(request, env) {
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }

    if (!env.API_TOKEN) {
      return jsonResponse({ ok: false, error: 'Server misconfigured: API_TOKEN secret not set' }, 500);
    }

    if (!isAuthorized(request, env)) {
      return jsonResponse({ ok: false, error: 'Unauthorized' }, 401);
    }

    const { pathname } = new URL(request.url);

    try {
      if (request.method === 'GET' && pathname === '/api/health') {
        return await handleHealth(env);
      }

      if (request.method === 'GET' && pathname === '/api/sync') {
        return await handleSyncPull(request, env);
      }

      if (request.method === 'POST' && pathname === '/api/sync/push') {
        return await handleBatchPush(request, env);
      }

      if (request.method === 'GET' && pathname === '/api/videos') {
        return await handleListVideos(request, env);
      }

      const stampMatch = pathname.match(/^\/api\/stamps\/([^/]+)$/);
      if (stampMatch) {
        const stampId = decodeURIComponent(stampMatch[1]);
        if (request.method === 'PUT') return await handleUpsertStamp(stampId, request, env);
        if (request.method === 'DELETE') return await handleDeleteStamp(stampId, request, env);
      }

      const videoMatch = pathname.match(/^\/api\/videos\/([^/]+)$/);
      if (videoMatch) {
        const videoId = decodeURIComponent(videoMatch[1]);
        if (request.method === 'GET') return await handleGetVideo(videoId, env);
        if (request.method === 'PATCH') return await handlePatchVideo(videoId, request, env);
        if (request.method === 'DELETE') return await handleDeleteVideo(videoId, request, env);
      }

      return jsonResponse({ ok: false, error: 'Not found' }, 404);
    } catch (err) {
      return jsonResponse(
        { ok: false, error: err instanceof Error ? err.message : 'Internal server error' },
        500
      );
    }
  }
};
