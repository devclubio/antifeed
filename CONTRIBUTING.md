# Contributing to AntiFeed

Thank you for your interest in contributing to **AntiFeed**! We are an open-source community dedicated to building lightweight, transparent tools that protect human attention against algorithmic exploitation.

---

## 🧭 Philosophy & Guardrails

To keep AntiFeed fast, safe, and maintainable, every pull request must respect three core tenets:

1. **Zero Runtime Dependencies**: No heavy frontend frameworks, bundlers, or analytics packages. Plain vanilla JavaScript and modern CSS only.
2. **Zero Telemetry / Privacy by Design**: AntiFeed will never track users, inject ads, or make network calls.
3. **Surgical Changes**: Write the minimal amount of code needed to solve a bug or add a feature.

---

## 🛠️ Local Development Setup

### 1. Prerequisites
- **Node.js** (v18 or higher) — only used for executing the build script `build.mjs`.
- Any modern browser: **Chrome, Brave, Edge**, or **Firefox**.

### 2. Clone the Repository
```bash
git clone https://github.com/devclubio/antifeed.git
cd antifeed
```

### 3. Build Distribution Packages
Run the build script to generate the unpackaged distribution folders and `.zip` archives:
```bash
node build.mjs
```

This will populate:
- `dist/chrome/` and `dist/antifeed-chrome.zip`
- `dist/firefox/` and `dist/antifeed-firefox.zip`

---

## 🧪 Testing Your Changes

### Testing in Chromium (Chrome / Brave / Edge)
1. Open `chrome://extensions` in your browser.
2. Enable **Developer mode** (toggle in the top-right corner).
3. Click **Load unpacked** and select `dist/chrome/` (or the repository root folder during rapid development).
4. After making changes to `scripts/`, `styles/`, or `popup/`, run `node build.mjs` and click the **Reload icon** on the extension card in `chrome://extensions`.

### Testing in Firefox
1. Open `about:debugging#/runtime/this-firefox`.
2. Click **Load Temporary Add-on...**.
3. Select `dist/firefox/manifest.json`.

---

## 🎯 How to Contribute

### 1. Fixing Broken YouTube Selectors
YouTube frequently changes or obfuscates its internal DOM elements (e.g., custom element names like `ytd-rich-shelf-renderer`, attribute flags, or CSS classes).
- If you notice a Shorts shelf or Playables widget slipping through, inspect the element in DevTools.
- Add the selector to `styles/shorts-blocker.css` and the query filter in `scripts/content.js`.

### 2. Enhancing Distraction Filters
Features that help users study more effectively (such as hiding comment sections, suppressing live chat, or filtering clickbait) are welcome additions.

### 3. Reporting Bugs & Suggesting Features
- Open an issue on GitHub describing what broke, including:
  - Your browser and browser version.
  - The URL on YouTube where the bug occurs.
  - Screenshots or DevTools console logs.

---

## 📝 Pull Request Guidelines

1. **Create a Feature Branch**:
   ```bash
   git checkout -b feature/my-new-filter
   ```
2. **Follow Code Conventions**:
   - Use clean, standard ES6+ JavaScript.
   - Keep comments concise and informative.
   - Ensure `styles/shorts-blocker.css` classes are scoped under `html.ysb-enabled.<feature-class>`.
3. **Verify the Build**:
   ```bash
   node build.mjs
   ```
   Ensure both `dist/chrome` and `dist/firefox` compile without errors.
4. **Commit and Push**:
   Use clear, conventional commit messages:
   ```bash
   git commit -m "fix: update search shorts shelf selector"
   git push origin feature/my-new-filter
   ```
5. **Open a Pull Request** on GitHub against the `main` branch.

---

## ⚖️ Code of Conduct
Please be respectful, collaborative, and constructive when engaging in issues and discussions. We are here to help people build healthier relationships with technology.
