import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const MANIFESTS_DIR = path.join(ROOT, 'manifests');
const DIST_DIR = path.join(ROOT, 'dist');

const TARGETS = ['chromium', 'firefox'];

function readJson(filePath) {
  return JSON.parse(fs.readFileSync(filePath, 'utf8'));
}

function parseDotEnv(filePath) {
  if (!fs.existsSync(filePath)) return {};
  const result = {};
  const lines = fs.readFileSync(filePath, 'utf8').split(/\r?\n/);
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eqIndex = line.indexOf('=');
    if (eqIndex <= 0) continue;
    const key = line.slice(0, eqIndex).trim();
    let val = line.slice(eqIndex + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    result[key] = val;
  }
  return result;
}

function deepMerge(base, override) {
  const result = { ...base };
  for (const [key, value] of Object.entries(override)) {
    if (
      value &&
      typeof value === 'object' &&
      !Array.isArray(value) &&
      result[key] &&
      typeof result[key] === 'object' &&
      !Array.isArray(result[key])
    ) {
      result[key] = deepMerge(result[key], value);
    } else {
      result[key] = value;
    }
  }
  return result;
}

function copyDirectory(src, dest) {
  fs.mkdirSync(dest, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const srcPath = path.join(src, entry.name);
    const destPath = path.join(dest, entry.name);
    if (entry.isDirectory()) {
      copyDirectory(srcPath, destPath);
    } else {
      fs.copyFileSync(srcPath, destPath);
    }
  }
}

function writeEnvConfig(outDir, env) {
  const endpoint = (env.YTSTAMP_CLOUD_URL || '').trim().replace(/\/+$/, '');
  const token = (env.YTSTAMP_API_TOKEN || '').trim();
  const content = `/* Generated at build time by scripts/build.mjs */
(function (root) {
  'use strict';
  const ns = root.YTStamp = root.YTStamp || {};
  ns.envDefaults = Object.freeze({
    endpoint: ${JSON.stringify(endpoint)},
    token: ${JSON.stringify(token)}
  });
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = ns.envDefaults;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
`;
  fs.writeFileSync(path.join(outDir, 'src/shared/env-config.js'), content, 'utf8');
  return Boolean(endpoint && token);
}

function buildTarget(target, env) {
  const baseManifest = readJson(path.join(MANIFESTS_DIR, 'base.json'));
  const targetManifest = readJson(path.join(MANIFESTS_DIR, `${target}.json`));
  const mergedManifest = deepMerge(baseManifest, targetManifest);

  const outDir = path.join(DIST_DIR, target);
  fs.rmSync(outDir, { recursive: true, force: true });
  fs.mkdirSync(outDir, { recursive: true });

  copyDirectory(path.join(ROOT, 'src'), path.join(outDir, 'src'));
  copyDirectory(path.join(ROOT, 'icons'), path.join(outDir, 'icons'));

  const hasEnvDefaults = writeEnvConfig(outDir, env);

  fs.writeFileSync(
    path.join(outDir, 'manifest.json'),
    JSON.stringify(mergedManifest, null, 2) + '\n',
    'utf8'
  );

  const suffix = hasEnvDefaults ? ' (with .env cloud defaults)' : '';
  console.log(`Built ${target} extension -> ${path.relative(ROOT, outDir)}${suffix}`);
}

const dotEnv = parseDotEnv(path.join(ROOT, '.env'));
const buildEnv = {
  YTSTAMP_CLOUD_URL: process.env.YTSTAMP_CLOUD_URL || dotEnv.YTSTAMP_CLOUD_URL || '',
  YTSTAMP_API_TOKEN: process.env.YTSTAMP_API_TOKEN || dotEnv.YTSTAMP_API_TOKEN || ''
};

const requested = (process.argv[2] || 'all').toLowerCase();
const targetsToBuild = requested === 'all' ? TARGETS : [requested];

for (const target of targetsToBuild) {
  if (!TARGETS.includes(target)) {
    console.error(`Unknown target "${target}". Use: all | chromium | firefox`);
    process.exit(1);
  }
  buildTarget(target, buildEnv);
}
