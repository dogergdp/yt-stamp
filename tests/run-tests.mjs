import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const require = createRequire(import.meta.url);

/* 1. Syntax-check every JS file under src/ and import cloud/src/worker.js */
function collectJsFiles(dir) {
  const files = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) files.push(...collectJsFiles(full));
    else if (entry.name.endsWith('.js')) files.push(full);
  }
  return files;
}

const jsFiles = collectJsFiles(path.join(ROOT, 'src'));
for (const file of jsFiles) {
  const code = fs.readFileSync(file, 'utf8');
  new vm.Script(code, { filename: path.relative(ROOT, file) });
}
const workerMod = await import(pathToFileURL(path.join(ROOT, 'cloud/src/worker.js')).href);
assert.equal(typeof workerMod.default?.fetch, 'function', 'Worker must export default.fetch');
console.log(`✓ Syntax-checked ${jsFiles.length} extension JS files + cloud/src/worker.js`);

/* 2. Validate built Chromium & Firefox dist packages */
for (const target of ['chromium', 'firefox']) {
  const distDir = path.join(ROOT, 'dist', target);
  const manifestPath = path.join(distDir, 'manifest.json');
  assert.ok(fs.existsSync(manifestPath), `Missing built manifest for ${target}. Run "npm run build" first.`);

  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  assert.equal(manifest.manifest_version, 3, `${target} must be MV3`);
  assert.ok(manifest.permissions.includes('unlimitedStorage'), `${target} must include unlimitedStorage`);

  if (target === 'chromium') {
    assert.ok(manifest.background?.service_worker, 'Chromium manifest must define background.service_worker');
    assert.equal(manifest.browser_specific_settings, undefined, 'Chromium manifest should not include Gecko settings');
  } else {
    assert.ok(Array.isArray(manifest.background?.scripts), 'Firefox manifest must define background.scripts');
    assert.ok(manifest.browser_specific_settings?.gecko?.id, 'Firefox manifest must include gecko.id');
  }

  const assets = [
    ...Object.values(manifest.icons || {}),
    ...Object.values(manifest.action?.default_icon || {}),
    manifest.action?.default_popup,
    manifest.background?.service_worker,
    ...(manifest.background?.scripts || []),
    ...(manifest.content_scripts || []).flatMap((cs) => [...(cs.js || []), ...(cs.css || [])])
  ].filter(Boolean);

  for (const rel of assets) {
    const full = path.join(distDir, rel);
    assert.ok(fs.existsSync(full), `[${target}] Missing asset: ${rel}`);
    assert.ok(fs.statSync(full).size > 0, `[${target}] Empty asset: ${rel}`);
  }
  console.log(`✓ Validated dist/${target} manifest & ${assets.length} referenced assets`);
}

/* 3. Unit tests for per-video storage, legacy migration, rich schema & cloud-first sync */
const mockStore = {
  // Seed legacy v1 blob to verify automatic migration to per-video keys
  ytstamp_videos: {
    legacyVid: {
      videoId: 'legacyVid',
      title: 'Old Format Video',
      channel: 'Legacy Channel',
      duration: 240,
      updatedAt: 1000,
      stamps: [{ id: 'leg-1', time: 12, label: 'Migrated moment', createdAt: 1000 }]
    }
  }
};

globalThis.chrome = {
  runtime: {
    onMessage: { addListener() {} },
    async sendMessage() {
      return null;
    }
  },
  storage: {
    local: {
      async get(keys) {
        if (Array.isArray(keys)) {
          const out = {};
          for (const k of keys) out[k] = mockStore[k];
          return out;
        }
        return { [keys]: mockStore[keys] };
      },
      async set(obj) {
        Object.assign(mockStore, obj);
      },
      async remove(keys) {
        const list = Array.isArray(keys) ? keys : [keys];
        for (const k of list) delete mockStore[k];
      }
    },
    onChanged: { addListener() {} }
  }
};

require(path.join(ROOT, 'src/shared/env-config.js'));
require(path.join(ROOT, 'src/shared/browser-api.js'));
const constants = require(path.join(ROOT, 'src/shared/constants.js'));
const time = require(path.join(ROOT, 'src/shared/time.js'));
const dom = require(path.join(ROOT, 'src/shared/dom.js'));
const storage = require(path.join(ROOT, 'src/shared/storage.js'));
const cloudSync = require(path.join(ROOT, 'src/shared/cloud-sync.js'));

// Pure helpers
assert.equal(time.formatTime(84.9), '1:24');
assert.equal(time.formatStampRange({ time: 84, endTime: 108 }), '1:24 – 1:48');
assert.equal(time.parseTime('1:01:05'), 3665);
assert.equal(time.extractVideoId('https://youtu.be/dQw4w9WgXcQ'), 'dQw4w9WgXcQ');
assert.equal(dom.escapeHtml('<a&b>'), '&lt;a&amp;b&gt;');
assert.deepEqual(storage.normalizeTags('#Quote, Code, quote,  tip '), ['quote', 'code', 'tip']);

// Verify automatic legacy migration to per-video keys
const migratedRec = await storage.getVideoRecord('legacyVid');
assert.equal(migratedRec.title, 'Old Format Video');
assert.equal(mockStore.ytstamp_videos, undefined, 'Legacy blob key should be removed after migration');
assert.ok(mockStore['ytstamp_v:legacyVid'], 'Per-video key should exist');
assert.ok(mockStore.ytstamp_index.legacyVid, 'Index entry should exist');

// Rich schema CRUD: colors, tags, folders, multi-line notes
const r1 = await storage.upsertStamp(
  { videoId: 'vidA', title: 'Architecture Talk', channel: 'Google', duration: 600, folder: 'Engineering' },
  {
    time: 120,
    endTime: 145,
    label: 'Core diagram',
    notes: 'Explains the sharding layout\nin detail.',
    tags: ['#Architecture', 'D1', 'architecture'],
    color: constants.COLORS.BLUE
  }
);
assert.equal(r1.stamp.color, constants.COLORS.BLUE);
assert.deepEqual(r1.stamp.tags, ['architecture', 'd1']);
assert.equal(r1.stamp.notes, 'Explains the sharding layout\nin detail.');
assert.equal(r1.record.folder, 'Engineering');

await storage.updateVideoFolder({ videoId: 'vidA' }, 'Systems');
assert.deepEqual(await storage.getAllFolders(), ['Systems']);
assert.deepEqual(await storage.getAllTags(), ['architecture', 'd1']);

// Cloud-first single-video fetch & .env bootstrap tests
let failNextFetch = false;
globalThis.fetch = async (url) => {
  if (failNextFetch) {
    failNextFetch = false;
    throw new Error('Network offline');
  }
  if (url.endsWith('/api/health')) {
    return { ok: true, status: 200, json: async () => ({ ok: true, version: 2, videosCount: 1, stampsCount: 1 }) };
  }
  if (url.endsWith('/api/sync/push')) {
    return { ok: true, status: 200, json: async () => ({ ok: true, processed: 3, serverTime: Date.now() }) };
  }
  if (url.includes('/api/videos/vidCloud')) {
    return {
      ok: true,
      status: 200,
      json: async () => ({
        ok: true,
        serverTime: Date.now(),
        video: { videoId: 'vidCloud', title: 'Cloud-First Video', channel: 'CF', duration: 300, folder: 'Cloud', updatedAt: Date.now() },
        stamps: [{ id: 'cf-1', videoId: 'vidCloud', time: 55, label: 'Direct D1 fetch', notes: 'Fresh from edge', tags: ['edge'], color: '#34A853', createdAt: 1000, updatedAt: 2000, deletedAt: null }]
      })
    };
  }
  if (url.includes('/api/sync?since=')) {
    return {
      ok: true,
      status: 200,
      json: async () => ({
        ok: true,
        full: url.includes('since=0'),
        serverTime: Date.now(),
        videos: [{ videoId: 'vidA', title: 'Architecture Talk', channel: 'Google', duration: 600, folder: 'Systems', updatedAt: Date.now() }],
        stamps: [{ id: r1.stamp.id, videoId: 'vidA', time: 120, endTime: 145, label: 'Core diagram', notes: 'Explains the sharding layout\nin detail.', tags: ['architecture', 'd1'], color: '#3EA6FF', createdAt: 1000, updatedAt: Date.now(), deletedAt: null }]
      })
    };
  }
  return { ok: true, status: 200, json: async () => ({ ok: true, serverTime: Date.now() }) };
};

// Test .env build-time auto-connect
globalThis.YTStamp.envDefaults = { endpoint: 'https://yt-stamp-sync.example.workers.dev', token: 'env-secret' };
const bootRes = await cloudSync.bootstrapFromEnvDefaults();
assert.equal(bootRes.ok, true, '.env defaults should auto-connect on fresh install');

// Cloud-first single video refresh
const singleFetch = await cloudSync.fetchVideoFromCloud('vidCloud');
assert.equal(singleFetch.ok, true);
const cloudVid = await storage.getVideoRecord('vidCloud');
assert.equal(cloudVid.folder, 'Cloud');
assert.equal(cloudVid.stamps[0].color, '#34A853');
assert.deepEqual(cloudVid.stamps[0].tags, ['edge']);

// Offline mutation queueing + flush
failNextFetch = true;
const queuedRes = await cloudSync.handleMutation({
  kind: 'update_video',
  video: { videoId: 'vidCloud', title: 'Cloud-First Video', channel: 'CF', duration: 300, folder: 'Renamed', updatedAt: Date.now() }
});
assert.equal(queuedRes.queued, true);
assert.equal(mockStore[constants.STORAGE_KEYS.SYNC_QUEUE].length, 1);
const flushed = await cloudSync.syncNow();
assert.equal(flushed.ok, true);
assert.equal(mockStore[constants.STORAGE_KEYS.SYNC_QUEUE].length, 0);

// Disconnect respects manuallyDisconnected on future env bootstrap
await cloudSync.clearSyncConfig();
const afterDisconnect = await cloudSync.bootstrapFromEnvDefaults();
assert.equal(afterDisconnect.skipped, true, 'Manual disconnect must prevent forced auto-reconnect');

// Worker auth guard
const unauthRes = await workerMod.default.fetch(
  new Request('https://yt-stamp-sync.example.workers.dev/api/health'),
  { API_TOKEN: 'secret-token', DB: {} }
);
assert.equal(unauthRes.status, 401);

console.log('✓ All v2 per-video storage, migration, rich schema, cloud-first & .env tests passed');
