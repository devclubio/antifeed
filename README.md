# FocusTube — YouTube Shorts & Distraction Blocker

A lightweight, cross-browser Manifest V3 extension that removes YouTube Shorts, blocks algorithmic recommendations, hides YouTube Playables, suppresses live streams, and enables distraction-free video watching so you can study without distractions.

## Supported Browsers
- **Google Chrome**
- **Microsoft Edge**
- **Brave**
- **Mozilla Firefox** (v121+)

## Features
- **Block shorts**: Hides Shorts shelves, cards, sidebar links, search filters, channel tabs, and protects `/shorts/*` navigation with Focus Screen, Normal Player, or Go Home redirection.
- **Block recommendations**: Hides the algorithmic home recommendation feed and redirects to `/feed/subscriptions` so you only see subscribed channels.
- **Block Playables**: Removes the "YouTube Playables" mini-games carousel/shelf from home/browse feeds and the sidebar navigation link.
- **Block Live Streams**: Hides live stream broadcasts and premiere badges across home, search, and feeds.
- **Distraction free mode**: Blocks sidebar recommendations and end-screens while watching a video so you can focus completely on the lesson.
- **Instant Hiding (`document_start`)**: Injected early to prevent flashing of unwanted elements.
- **Live Popup Controls & Stats**: Real-time distraction counter and independent toggles that apply immediately without tab reloads.

## Build Packages
Run:
```bash
node build.mjs
```
This generates ready-to-load folders in:
- `dist/chrome` (for Chrome, Edge, Brave)
- `dist/firefox` (for Firefox)

## Installation

### Chrome / Edge / Brave
1. Open `chrome://extensions` (or `edge://extensions` / `brave://extensions`).
2. Enable **Developer mode**.
3. Click **Load unpacked** and select `dist/chrome` (or the repository root folder).

### Firefox
1. Open `about:debugging#/runtime/this-firefox`.
2. Click **Load Temporary Add-on...**.
3. Select `dist/firefox/manifest.json`.
