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

/* 2. Validate unified cross-browser root manifest.json */
const manifestPath = path.join(ROOT, 'manifest.json');
assert.ok(fs.existsSync(manifestPath), 'Missing root manifest.json');
const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));

assert.equal(manifest.manifest_version, 3, 'Manifest must be MV3');
assert.ok(manifest.permissions.includes('unlimitedStorage'), 'Must include unlimitedStorage');
assert.ok(manifest.background?.service_worker, 'Must include background.service_worker for Chromium');
assert.ok(Array.isArray(manifest.background?.scripts), 'Must include background.scripts for Firefox');
assert.ok(manifest.browser_specific_settings?.gecko?.id, 'Must include browser_specific_settings.gecko.id for Firefox');

const assets = [
  ...Object.values(manifest.icons || {}),
  ...Object.values(manifest.action?.default_icon || {}),
  manifest.action?.default_popup,
  manifest.background?.service_worker,
  ...(manifest.background?.scripts || []),
  ...(manifest.content_scripts || []).flatMap((cs) => [...(cs.js || []), ...(cs.css || [])]),
  'src/manager/manager.html',
  'src/manager/manager.css',
  'src/manager/manager.js',
  'config.env.example'
].filter(Boolean);

for (const rel of assets) {
  const full = path.join(ROOT, rel);
  assert.ok(fs.existsSync(full), `Missing asset: ${rel}`);
  assert.ok(fs.statSync(full).size > 0, `Empty asset: ${rel}`);
}
console.log(`✓ Validated unified Chromium + Firefox manifest.json & ${assets.length} referenced assets`);

/* 3. Unit tests for per-video storage, migration, rich schema & runtime config.env cloud sync */
const mockStore = {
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
    getURL(p) {
      return `chrome-extension://test-id/${p}`;
    },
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

require(path.join(ROOT, 'src/shared/browser-api.js'));
const constants = require(path.join(ROOT, 'src/shared/constants.js'));
const time = require(path.join(ROOT, 'src/shared/time.js'));
const dom = require(path.join(ROOT, 'src/shared/dom.js'));
const storage = require(path.join(ROOT, 'src/shared/storage.js'));
const storyboard = require(path.join(ROOT, 'src/shared/storyboard.js'));
const cloudSync = require(path.join(ROOT, 'src/shared/cloud-sync.js'));

// Storyboard spec extraction & exact frame math tests
const sampleHtml =
  '{"videoDetails":{"videoId":"abc123XYZ"},"storyboards":{"playerStoryboardSpecRenderer":{"spec":"https:\\/\\/i.ytimg.com\\/sb\\/abc123XYZ\\/storyboard3_L$L\\/$N.jpg?sqp=-oaymwEN\\u0026rs=1|48#27#100#10#10#0#default#SIG0|80#45#150#10#10#2000#M$M#SIG1|160#90#150#5#5#2000#M$M#SIG2"}}}';
const extractedSpec = storyboard.extractSpecFromHtml(sampleHtml, 'abc123XYZ');
assert.ok(extractedSpec && extractedSpec.startsWith('https://i.ytimg.com/sb/abc123XYZ/'));
const parsedSpec = storyboard.parseStoryboardSpec(extractedSpec);
assert.equal(parsedSpec.levels.length, 3);

// At t = 54s with 2000ms interval on L2 (160x90, 5x5=25 frames/sheet):
// frameIndex = floor(54 / 2) = 27 -> sheet 1 (M1), indexInSheet = 2 -> col 2, row 0
const frame = storyboard.getFrameAtTime(parsedSpec, 54, 300, 160);
assert.equal(frame.col, 2);
assert.equal(frame.row, 0);
assert.equal(frame.tileWidth, 160);
assert.equal(frame.tileHeight, 90);
assert.ok(frame.url.includes('/storyboard3_L2/M1.jpg'));
assert.ok(frame.url.includes('sigh=SIG2'));

// Level 0 fallback with intervalMs=0 distributes frames across video duration
const lvl0Frame = storyboard.getFrameAtTime({ baseUrl: parsedSpec.baseUrl, levels: [parsedSpec.levels[0]] }, 60, 200, 48);
assert.equal(lvl0Frame.col, 0);
assert.equal(lvl0Frame.row, 3); // frame 30 on 10x10 sheet -> row 3, col 0
assert.ok(lvl0Frame.url.includes('/storyboard3_L0/default.jpg'));

assert.equal(time.formatTime(84.9), '1:24');
assert.equal(time.formatStampRange({ time: 84, endTime: 108 }), '1:24 – 1:48');
assert.equal(time.getStampDisplayLabel({ label: '' }, 0), 'Timestamp #1');
assert.equal(time.getStampDisplayLabel({ label: '' }, 2), 'Timestamp #3');
assert.equal(time.getStampDisplayLabel({ label: 'Intro' }, 0), 'Intro');
assert.equal(time.sanitizeTimeCharacters('1a:2b::34:56'), '1:2:3456');
assert.deepEqual(time.coerceTimeSeconds('90'), { seconds: 90, formatted: '1:30' });
assert.deepEqual(time.coerceTimeSeconds('1:75'), { seconds: 135, formatted: '2:15' });
assert.deepEqual(time.coerceTimeSeconds('1:5'), { seconds: 65, formatted: '1:05' });
assert.deepEqual(time.coerceTimeSeconds('2m 15s'), { seconds: 135, formatted: '2:15' });
assert.deepEqual(time.coerceTimeSeconds('99:00', 300), { seconds: 300, formatted: '5:00' });
assert.equal(time.coerceTimeSeconds('abc'), null);
assert.equal(time.hasDuplicateStamp([{ id: 's1', time: 90.4, endTime: null }], { time: 90 }), true);
assert.equal(time.hasDuplicateStamp([{ id: 's1', time: 90.4, endTime: null }], { time: 90, ignoreId: 's1' }), false);
assert.equal(time.hasDuplicateStamp([{ id: 's1', time: 90, endTime: 120 }], { time: 90, endTime: 120 }), true);
assert.equal(time.hasDuplicateStamp([{ id: 's1', time: 90, endTime: 120 }], { time: 90, endTime: 130 }), false);
assert.equal(time.parseTime('1:01:05'), 3665);
assert.equal(time.extractVideoId('https://youtu.be/dQw4w9WgXcQ'), 'dQw4w9WgXcQ');
assert.equal(dom.escapeHtml('<a&b>'), '&lt;a&amp;b&gt;');
assert.deepEqual(storage.normalizeTags('#Quote, Code, quote,  tip '), ['quote', 'code', 'tip']);

// Verify automatic legacy migration
const migratedRec = await storage.getVideoRecord('legacyVid');
assert.equal(migratedRec.title, 'Old Format Video');
assert.equal(mockStore.ytstamp_videos, undefined);
assert.ok(mockStore['ytstamp_v:legacyVid']);
assert.ok(mockStore.ytstamp_index.legacyVid);

// Rich schema + thumbnail validation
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
const validThumb = 'data:image/jpeg;base64,/9j/4AAQSkZJRg==';
assert.equal(storage.normalizeStamp({ time: 5, thumb: validThumb }).thumb, validThumb);
assert.equal(storage.normalizeStamp({ time: 5, thumb: 'javascript:alert(1)' }).thumb, '');

await storage.updateVideoFolder({ videoId: 'vidA' }, 'Systems');
assert.deepEqual(await storage.getAllFolders(), ['Systems']);
assert.deepEqual(await storage.getAllTags(), ['architecture', 'd1']);

// Runtime config.env loader & cloud-first sync tests
let failNextFetch = false;
globalThis.fetch = async (url) => {
  if (url === 'chrome-extension://test-id/config.env') {
    return {
      ok: true,
      status: 200,
      text: async () =>
        '# comment\nYTSTAMP_CLOUD_URL=https://yt-stamp-sync.example.workers.dev/\nYTSTAMP_API_TOKEN="env-secret"\n'
    };
  }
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
        stamps: [{ id: 'cf-1', videoId: 'vidCloud', time: 55, label: 'Direct D1 fetch', notes: 'Fresh from edge', tags: ['edge'], color: '#34A853', thumb: validThumb, createdAt: 1000, updatedAt: 2000, deletedAt: null }]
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

// Test zero-build runtime config.env auto-connect
const bootRes = await cloudSync.bootstrapFromEnvFile();
assert.equal(bootRes.ok, true, 'Runtime config.env should auto-connect with zero build step');
assert.equal((await cloudSync.getSyncConfig()).endpoint, 'https://yt-stamp-sync.example.workers.dev');

// Cloud-first single video fetch with thumb
const singleFetch = await cloudSync.fetchVideoFromCloud('vidCloud');
assert.equal(singleFetch.ok, true);
const cloudVid = await storage.getVideoRecord('vidCloud');
assert.equal(cloudVid.folder, 'Cloud');
assert.equal(cloudVid.stamps[0].thumb, validThumb);

// Offline queue + flush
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

// Manual disconnect respected
await cloudSync.clearSyncConfig();
const afterDisconnect = await cloudSync.bootstrapFromEnvFile();
assert.equal(afterDisconnect.skipped, true);

// Worker auth guard
const unauthRes = await workerMod.default.fetch(
  new Request('https://yt-stamp-sync.example.workers.dev/api/health'),
  { API_TOKEN: 'secret-token', DB: {} }
);
assert.equal(unauthRes.status, 401);

console.log('✓ All zero-build runtime config.env, per-video storage, rich schema & Worker tests passed');
