<div align="center">

  <img src="icons/logo.svg" alt="AntiFeed Logo" width="84" height="84" />

  # AntiFeed

  ### *The open-source movement to reclaim your attention from algorithmic dopamine loops.*

  [![Manifest V3](https://img.shields.io/badge/Manifest-V3-10B981?style=for-the-badge&logo=googlechrome&logoColor=white)](https://developer.chrome.com/docs/extensions/mv3/intro/)
  [![Browsers](https://img.shields.io/badge/Browsers-Chrome%20|%20Edge%20|%20Brave%20|%20Firefox-6366F1?style=for-the-badge)](https://github.com/devclubio/antifeed)
  [![License: MIT](https://img.shields.io/badge/License-MIT-3B82F6?style=for-the-badge)](LICENSE)
  [![Zero Telemetry](https://img.shields.io/badge/Telemetry-Zero%20Data%20Collected-EC4899?style=for-the-badge)](https://github.com/devclubio/antifeed#privacy-pledge)

  <br />

  <p align="center">
    <b>Modern platforms are designed like slot machines to commodify your focus.</b><br />
    AntiFeed strips out infinite scroll traps, addictive short-form reels, algorithmic feeds, and browser games — transforming YouTube back into a calm, intentional learning tool.
  </p>

  <p align="center">
    <a href="#-quick-download--installation">Quick Install</a> •
    <a href="#-core-features">Features</a> •
    <a href="#-architecture">Architecture</a> •
    <a href="#-development">Development</a> •
    <a href="CONTRIBUTING.md">Contributing</a>
  </p>

</div>

---

## ⚡ The Manifesto

Your attention is your most scarce cognitive asset. Modern YouTube is engineered to capture it through:
1. **Vertical Shorts loops** that fracture working memory.
2. **Algorithmic Home Recommendations** that pull you down rabbit holes before you even start studying.
3. **Playables & Mini-Games** masquerading as video entertainment.
4. **Endless sidebars** tempting you while you're trying to watch a technical lecture.

**AntiFeed is an open-source rebellion against algorithmic addiction.** It returns sovereignty to the viewer: watch what you searched for or subscribe to, ignore the casino.

---

## 🛡️ Core Features

| Feature | What it does | Default |
| :--- | :--- | :---: |
| 🛑 **Block Shorts** | Removes Shorts shelves, chips, sidebar links, channel tabs, and intercepts `/shorts/*` URLs with a calm study focus screen or redirects to the standard video player. | **ON** |
| 📺 **Pure Subscriptions Mode** | Blocks the algorithmic homepage recommendation grid and automatically redirects `youtube.com/` directly to `/feed/subscriptions` so you only see creators you chose. | *Toggleable* |
| 🎮 **Block Playables** | Eradicates the "YouTube Playables" instant-games carousel and sidebar navigation buttons. | **ON** |
| 🔴 **Block Live Streams** | Filters out live streams, premiering countdowns, and flashing "LIVE" badges from search and feeds. | *Toggleable* |
| 🧘 **Distraction-Free Player** | Completely removes the recommended videos sidebar (`#related`) and end-screen tiles while watching a video, centering the lecture on your display. | *Toggleable* |
| ⚡ **Zero Flash (`document_start`)** | Injected before DOM elements render so distracting cards never flash on screen before disappearing. | **Automatic** |
| 📊 **Live Distraction Counter** | Keeps track of how many dopamine triggers were intercepted in real-time. | **Included** |

---

## 🏗️ Architecture

AntiFeed is built for ultra-low latency with **no third-party runtime dependencies**, running natively in Manifest V3 environments.

```mermaid
flowchart TD
    subgraph Browser ["Client Browser (youtube.com / m.youtube.com)"]
        direction TB
        DocStart["document_start Lifecycle Hook"]
        HTMLRoot["document.documentElement (.ysb-*)"]
        CSSRules["styles/shorts-blocker.css\n(Instant Zero-Flash Display: None)"]
        ContentJS["scripts/content.js\n(SPA Navigation & Route Interception)"]
        DOMObserver["MutationObserver &\nSPA Navigation Events"]
    end

    subgraph StorageEngine ["Isolated Browser Storage"]
        SyncStore["chrome.storage.sync\n(User Preferences & Toggles)"]
        LocalStore["chrome.storage.local\n(Distraction Block Counter)"]
    end

    subgraph ControlsUI ["Action Popup & Service Worker"]
        PopupUI["popup/popup.html & popup.js\n(Live Toggles & Reset Controls)"]
        ServiceWorker["scripts/background.js\n(Lifecycle Defaults & Status Badge)"]
    end

    %% Lifecycle connections
    DocStart --> HTMLRoot
    HTMLRoot --> CSSRules
    SyncStore -.->|"Reactive Storage Event"| ContentJS
    SyncStore -.->|"Sync State"| ServiceWorker
    PopupUI -->|"Write Settings"| SyncStore
    PopupUI -->|"Read / Reset"| LocalStore
    ContentJS -->|"Toggle CSS Root Classes"| HTMLRoot
    DOMObserver -->|"Batch Scan Triggers"| ContentJS
    ContentJS -->|"Debounced Count Update"| LocalStore
```

### Technical Workflow
1. **Initial Page Load (`document_start`)**:
   `scripts/content.js` immediately attaches scoped CSS classes (`ysb-enabled`, `ysb-block-shorts`, `ysb-block-playables`, etc.) to `<html>` before YouTube's frontend scripts build the DOM.
2. **SPA Router Protection**:
   YouTube navigates client-side via custom events (`yt-navigate-start`, `yt-navigate-finish`, `popstate`). AntiFeed intercepts route transitions:
   - Direct `/shorts/<id>` requests are converted into standard video players (`/watch?v=<id>`) or held behind a focus screen.
   - Home visits (`/`) redirect to `/feed/subscriptions` when *Pure Subscriptions* mode is active.
   - Direct `/playables` requests are bounced back to Home.
3. **Dynamic Elements**:
   A debounced `MutationObserver` scans lazily injected elements (infinite scroll batches, live premiere badges) and applies scoped attribute suppression.

---

## 📦 Quick Download & Installation

### Option 1: Install from Release ZIP (Recommended)

1. Download the latest release package:
   - **For Chrome, Brave, Edge, Opera**: Download [`dist/antifeed-chrome.zip`](dist/antifeed-chrome.zip)
   - **For Mozilla Firefox**: Download [`dist/antifeed-firefox.zip`](dist/antifeed-firefox.zip)
2. Extract the downloaded `.zip` file into a permanent folder on your computer.

#### In Chrome / Brave / Edge:
1. Navigate to `chrome://extensions` (or `brave://extensions` / `edge://extensions`).
2. Toggle on **Developer mode** in the top right corner.
3. Click **Load unpacked** in the top left.
4. Select the extracted folder containing `manifest.json`.

#### In Mozilla Firefox:
1. Navigate to `about:debugging#/runtime/this-firefox`.
2. Click **Load Temporary Add-on...**.
3. Select `manifest.json` from your extracted folder.

---

### Option 2: Clone & Build from Source

```bash
# 1. Clone the repository
git clone https://github.com/devclubio/antifeed.git
cd antifeed

# 2. Compile distribution folders and ZIP packages
node build.mjs
```

The build output will be ready in:
- `dist/chrome/` and `dist/antifeed-chrome.zip`
- `dist/firefox/` and `dist/antifeed-firefox.zip`

---

## 📂 Repository Structure

```text
antifeed/
├── manifest.json              # Chromium Manifest V3 specification
├── manifest.firefox.json      # Firefox Manifest V3 with Gecko metadata
├── build.mjs                  # Build & packaging script (folders + ZIPs)
├── README.md                  # Project documentation & manifesto
├── CONTRIBUTING.md            # Guidelines for open-source contributors
├── LICENSE                    # Open-source license
│
├── scripts/
│   ├── background.js          # Service worker: toolbar badge & initial defaults
│   └── content.js             # Early-injected router & DOM observer
│
├── styles/
│   └── shorts-blocker.css     # Hardened CSS rules for zero-flash hiding
│
├── popup/
│   ├── popup.html             # Clean dark-mode focus dashboard
│   ├── popup.css              # Dashboard styles & smooth toggle animations
│   └── popup.js               # Reactive settings controller
│
├── icons/                     # Vector and PNG brand assets
│   ├── logo.svg
│   └── icon16.png, icon32.png, icon48.png, icon128.png
│
└── dist/                      # Build outputs
    ├── chrome/                # Unpacked Chromium target
    ├── firefox/               # Unpacked Firefox target
    ├── antifeed-chrome.zip    # Packaged Chromium release
    └── antifeed-firefox.zip   # Packaged Firefox release
```

---

## 🔒 Privacy Pledge

- **0% Analytics**: AntiFeed contains zero trackers, analytics scripts, or telemetry beacons.
- **100% Offline / Local Execution**: The extension communicates exclusively with `chrome.storage` on your machine. No data is sent over the network.
- **Auditable**: The entire codebase is under 600 lines of standard, unminified JavaScript and CSS.

---

## 🤝 Contributing

Contributions from developers, students, and digital minimalists are welcome! Please read [CONTRIBUTING.md](CONTRIBUTING.md) for local testing instructions, coding standards, and pull request procedures.

---

## 📄 License

Distributed under the **MIT License**. See `LICENSE` for details.
