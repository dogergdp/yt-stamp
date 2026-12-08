# YT Stamp

Browser extension for marking timestamps and highlighting sections directly on the YouTube timeline. Works on Chrome/Chromium and Firefox straight from this folder — no build step or terminal needed.

## What it does

- Mark single timestamps or start-to-end ranges directly on YouTube's progress bar
- Loads frame thumbnails at runtime from YouTube's storyboards for each timestamp (with a gray placeholder while loading)
- Color-coded timeline highlights (yellow by default, plus red, blue, green, purple)
- Optional labels, tags, folders, and notes tucked under a **More** toggle to keep marking simple
- Player bar button + lightweight Chapters-style sidebar panel on watch pages
- Extension popup + full-page Timestamps Manager to browse, filter, edit, and export/import everything
- Optional Cloudflare Workers + D1 sync with offline queuing

## Shortcuts

- `Alt + M` — open/close the quick stamp popover in the player
- `Alt + Shift + M` — quick-stamp the current timestamp
- `Alt + [` / `Alt + ]` — jump to previous / next stamp

## Load in Your Browser (No Build Step)

1. *(Optional, for Cloud Sync)* Copy `config.env.example` to `config.env` and paste your Cloudflare Worker URL and API token.
2. Load this folder directly:
   - **Chrome / Edge / Brave:** open `chrome://extensions`, enable Developer mode, click **Load unpacked**, and select the `YT Stamp` folder.
   - **Firefox:** open `about:debugging#/runtime/this-firefox`, click **Load Temporary Add-on**, and select `manifest.json`.

If `config.env` is present, the extension reads it automatically and restores your timestamps from Cloudflare D1 — no terminal commands required. You can also enter your Worker URL and token manually in the popup's **Cloud** tab.

## Cloudflare D1 Sync Setup (optional, one-time)

If you want to host your own free Cloudflare D1 backend:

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

Then put the deployed Worker URL and `API_TOKEN` in `config.env` (or in the **Cloud** tab).

For local Worker testing, copy `cloud/.dev.vars.example` to `cloud/.dev.vars` and run `npm run db:init:local` + `npm run dev` inside `cloud/`.
