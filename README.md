# YT Stamp

Browser extension for marking timestamps and highlighting sections directly on the YouTube timeline. Works on Chrome/Chromium and Firefox, with optional Cloudflare D1 sync so I don't have to migrate data between browsers or machines.

## What it does

- Mark single timestamps or start-to-end ranges directly on YouTube's progress bar
- Color-coded highlights (yellow by default, plus red, blue, green, purple)
- Titles, tags, folders, and multi-line notes per timestamp
- Player bar button + collapsible sidebar panel on watch pages
- Popup to manage the current video, search/filter all saved videos, and export/import JSON
- Optional Cloudflare Workers + D1 sync with offline queuing

## Shortcuts

- `Alt + M` — open/close the quick stamp popover in the player
- `Alt + Shift + M` — quick-stamp the current timestamp
- `Alt + [` / `Alt + ]` — jump to previous / next stamp

## Build & Load

Requires Node.js.

```bash
npm run build
npm test
```

This generates `dist/chromium` and `dist/firefox`.

- **Chrome / Edge / Brave:** open `chrome://extensions`, enable Developer mode, click **Load unpacked**, and pick `dist/chromium`.
- **Firefox:** open `about:debugging#/runtime/this-firefox`, click **Load Temporary Add-on**, and pick `dist/firefox/manifest.json`.

## Cloudflare D1 Sync (optional)

If you want your highlights synced to the cloud:

```bash
cd cloud
npx wrangler login
npx wrangler d1 create yt-stamp-db
```

Put the returned `database_id` into `cloud/wrangler.toml`, then initialize the schema, set an API token, and deploy:

```bash
npx wrangler d1 execute yt-stamp-db --remote --file=./schema.sql
npx wrangler secret put API_TOKEN
npx wrangler deploy
```

Then open the extension popup, go to the **Cloud** tab, and enter your Worker URL and `API_TOKEN`.

### Auto-connect via `.env`

If you don't want to type your Worker URL and token on every fresh install, copy `.env.example` to `.env`, fill in `YTSTAMP_CLOUD_URL` and `YTSTAMP_API_TOKEN`, and run `npm run build`. Those values only get written into `dist/` and stay out of Git.

For local Worker testing, copy `cloud/.dev.vars.example` to `cloud/.dev.vars` and run `npm run db:init:local` + `npm run dev` inside `cloud/`.
