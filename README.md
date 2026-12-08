# YT Stamp — Timeline Highlighter for YouTube

A cross-browser (Chromium + Firefox) Manifest V3 extension that lets you mark moments and highlight ranges on the YouTube timeline with **colors** (yellow default), **tags**, **folders**, **rich notes**, **per-video scalable storage**, and **Cloudflare Workers + D1** cloud-first sync — designed in YouTube & Google's Material Design 3 language.

## Architecture

```text
YT Stamp/
├── .env.example           # Optional build-time cloud defaults for personal builds
├── manifests/
│   ├── base.json          # Shared MV3 manifest (storage + unlimitedStorage)
│   ├── chromium.json      # Chromium service_worker override
│   └── firefox.json       # Firefox background.scripts + gecko ID override
├── cloud/
│   ├── .dev.vars.example  # Local Wrangler dev secret template
│   ├── wrangler.toml      # Cloudflare Worker + D1 binding config
│   ├── schema.sql         # D1 SQLite v2 schema (videos + folder, stamps + notes/tags/color/tombstones)
│   ├── migration-002.sql  # Upgrade script for existing v1 D1 databases
│   └── src/worker.js      # Cloudflare Worker REST API (per-video fetch, search, atomic sync)
├── scripts/
│   └── build.mjs          # Zero-dependency builder -> dist/chromium & dist/firefox (+ .env injection)
├── src/
│   ├── shared/            # env-config, browser-api, constants, time, dom, per-video storage, cloud-sync
│   ├── background/        # Badge counter + cloud-first sync & offline mutation queue
│   ├── content/           # YouTube adapter, multi-color timeline overlay, player popover, watch panel, toast
│   └── popup/             # Current video (folder/colors/tags/notes), filterable library, Cloud Sync tab
├── icons/                 # Anti-aliased PNG icons (16, 32, 48, 128)
└── tests/
    └── run-tests.mjs      # Syntax, manifests, migration, per-video storage, cloud-first & Worker tests
```

## Build & Test

Requires Node.js (zero external dependencies for the extension):

```bash
npm run build           # Builds dist/chromium and dist/firefox
npm run build:chromium  # Builds dist/chromium only
npm run build:firefox   # Builds dist/firefox only
npm test                # Runs full verification suite
```

## Personal `.env` Auto-Connect (Optional)

If you want fresh installs of your personal build to connect to Cloudflare D1 automatically without typing your URL or token:

1. Copy `.env.example` to `.env` (already gitignored).
2. Set `YTSTAMP_CLOUD_URL` and `YTSTAMP_API_TOKEN`.
3. Run `npm run build` — `scripts/build.mjs` injects defaults only into `dist/` (never into `src/` or git).

## Load the Extension

### Chrome / Edge / Brave (Chromium)
1. Run `npm run build`.
2. Open `chrome://extensions` (or `edge://extensions` / `brave://extensions`).
3. Enable **Developer mode** → **Load unpacked** → select `dist/chromium`.

### Firefox
1. Run `npm run build`.
2. Open `about:debugging#/runtime/this-firefox`.
3. Click **Load Temporary Add-on…** → select `dist/firefox/manifest.json`.

## Cloudflare Workers + D1 Setup (One-Time, Free Tier)

```bash
cd cloud
npx wrangler login
npx wrangler d1 create yt-stamp-db
```

1. Copy the printed `database_id` into `cloud/wrangler.toml`.
2. Initialize the D1 tables, set your production secret, and deploy:

```bash
npx wrangler d1 execute yt-stamp-db --remote --file=./schema.sql
npx wrangler secret put API_TOKEN
npx wrangler deploy
```

*(For local testing with `npx wrangler dev`, copy `cloud/.dev.vars.example` to `cloud/.dev.vars` and run `npm run db:init:local` inside `cloud/`.)*

## Keyboard Shortcuts (on YouTube)

| Shortcut | Action |
| --- | --- |
| `Alt + M` | Open / close the in-player quick stamp popover |
| `Alt + Shift + M` | Instantly highlight the current second |
| `Alt + [` | Jump to previous highlight |
| `Alt + ]` | Jump to next highlight |
