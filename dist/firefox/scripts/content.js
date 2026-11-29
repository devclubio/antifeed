(() => {
  const ext = globalThis.browser ?? globalThis.chrome;

  const DEFAULT_SETTINGS = {
    enabled: true,
    blockShorts: true,
    blockRecommendations: false,
    blockLiveStreams: false,
    blockPlayables: true,
    distractionFree: false,
    shortsUrlAction: "block", // "block" | "watch" | "home"
    hideHome: true,
    hideSidebar: true,
    hideSearch: true,
    hideWatch: true,
    hideChannel: true
  };

  let settings = { ...DEFAULT_SETTINGS };
  let lastCheckedUrl = location.href;
  let sweepScheduled = false;
  let pendingBlockCount = 0;
  let flushTimer = null;
  let observer = null;

  const OVERLAY_ID = "ysb-focus-overlay";

  function applyRootClasses() {
    const root = document.documentElement;
    if (!root) return;
    const isEnabled = Boolean(settings.enabled);
    root.classList.toggle("ysb-enabled", isEnabled);
    root.classList.toggle("ysb-block-shorts", isEnabled && Boolean(settings.blockShorts));
    root.classList.toggle("ysb-block-recommendations", isEnabled && Boolean(settings.blockRecommendations));
    root.classList.toggle("ysb-block-live", isEnabled && Boolean(settings.blockLiveStreams));
    root.classList.toggle("ysb-block-playables", isEnabled && Boolean(settings.blockPlayables));
    root.classList.toggle("ysb-distraction-free", isEnabled && Boolean(settings.distractionFree));
    root.classList.toggle("ysb-hide-home", Boolean(settings.hideHome));
    root.classList.toggle("ysb-hide-sidebar", Boolean(settings.hideSidebar));
    root.classList.toggle("ysb-hide-search", Boolean(settings.hideSearch));
    root.classList.toggle("ysb-hide-watch", Boolean(settings.hideWatch));
    root.classList.toggle("ysb-hide-channel", Boolean(settings.hideChannel));
  }

  function handleRecommendationsRedirect() {
    if (!settings.enabled || !settings.blockRecommendations) return;
    const path = location.pathname;
    if (path === "/" || path === "") {
      location.replace("https://www.youtube.com/feed/subscriptions");
    }
  }

  function handlePlayablesRedirect() {
    if (!settings.enabled || !settings.blockPlayables) return;
    if (location.pathname === "/playables" || location.pathname.startsWith("/playables/")) {
      location.replace("https://www.youtube.com/");
    }
  }

  function extractShortsId(pathname) {
    const match = pathname.match(/^\/shorts\/([a-zA-Z0-9_-]+)/);
    return match ? match[1] : null;
  }

  function isShortsPath(pathname = location.pathname) {
    return pathname === "/shorts" || pathname.startsWith("/shorts/");
  }

  function pauseShortsVideos() {
    const videos = document.querySelectorAll(
      "ytd-shorts video, ytd-reel-video-renderer video, ytm-shorts-player-page video"
    );
    for (const video of videos) {
      try {
        if (!video.paused) video.pause();
        video.muted = true;
      } catch {
        // Ignore media control errors
      }
    }
  }

  function removeFocusOverlay() {
    const root = document.documentElement;
    if (root) root.classList.remove("ysb-shorts-blocked");
    const existing = document.getElementById(OVERLAY_ID);
    if (existing) existing.remove();
  }

  function mountFocusOverlay(videoId) {
    const root = document.documentElement;
    if (root) root.classList.add("ysb-shorts-blocked");

    if (document.getElementById(OVERLAY_ID)) return;
    const targetParent = document.body || document.documentElement;
    if (!targetParent) return;

    const overlay = document.createElement("div");
    overlay.id = OVERLAY_ID;

    const card = document.createElement("div");
    card.className = "ysb-focus-card";

    const logo = document.createElement("img");
    logo.className = "ysb-focus-logo";
    logo.src = ext.runtime.getURL("icons/logo.svg");
    logo.alt = "FocusTube Logo";

    const badge = document.createElement("div");
    badge.className = "ysb-focus-badge";
    badge.textContent = "Study Focus Active";

    const title = document.createElement("h1");
    title.className = "ysb-focus-title";
    title.textContent = "YouTube Shorts Blocked";

    const subtitle = document.createElement("p");
    subtitle.className = "ysb-focus-subtitle";
    subtitle.textContent =
      "Short-form feeds are hidden so you can stay focused on your study session without getting pulled into a scroll loop.";

    const actions = document.createElement("div");
    actions.className = "ysb-focus-actions";

    const homeBtn = document.createElement("button");
    homeBtn.type = "button";
    homeBtn.className = "ysb-btn-primary";
    homeBtn.textContent = "Back to YouTube Home";
    homeBtn.addEventListener("click", () => {
      location.href = "https://www.youtube.com/";
    });

    actions.appendChild(homeBtn);

    if (videoId) {
      const watchBtn = document.createElement("button");
      watchBtn.type = "button";
      watchBtn.className = "ysb-btn-secondary";
      watchBtn.textContent = "Open in standard video player";
      watchBtn.addEventListener("click", () => {
        location.replace(`https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}`);
      });
      actions.appendChild(watchBtn);
    }

    card.append(logo, badge, title, subtitle, actions);
    overlay.appendChild(card);
    targetParent.appendChild(overlay);
  }

  function handleShortsNavigation() {
    if (!settings.enabled || !settings.blockShorts || !isShortsPath()) {
      removeFocusOverlay();
      return;
    }

    pauseShortsVideos();
    const videoId = extractShortsId(location.pathname);

    if (settings.shortsUrlAction === "home") {
      location.replace("https://www.youtube.com/");
      return;
    }

    if (settings.shortsUrlAction === "watch" && videoId) {
      location.replace(`https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}`);
      return;
    }

    // Default: "block" — show focus screen
    recordBlocked(1);
    mountFocusOverlay(videoId);
  }

  function recordBlocked(delta) {
    if (delta <= 0) return;
    pendingBlockCount += delta;
    if (flushTimer) return;
    flushTimer = setTimeout(async () => {
      const countToAdd = pendingBlockCount;
      pendingBlockCount = 0;
      flushTimer = null;
      try {
        const data = await ext.storage.local.get({ blockedCount: 0 });
        await ext.storage.local.set({ blockedCount: (data.blockedCount || 0) + countToAdd });
      } catch {
        // Ignore storage errors
      }
    }, 1200);
  }

  function countAndFlag(el, surface) {
    if (!el || el.dataset.ysbCounted === "1") return;
    el.dataset.ysbCounted = "1";
    if (surface && !el.dataset.ysbSurface) {
      el.dataset.ysbSurface = surface;
    }
    recordBlocked(1);
  }

  function sweepElements() {
    sweepScheduled = false;
    if (!settings.enabled) return;

    handleRecommendationsRedirect();
    handlePlayablesRedirect();

    if (settings.blockShorts) {
      if (isShortsPath()) {
        handleShortsNavigation();
      }

      // 1. Search filter chip ("Shorts")
      if (settings.hideSearch && location.pathname.startsWith("/results")) {
        const chips = document.querySelectorAll(
          "yt-chip-cloud-chip-renderer, ytm-chip-cloud-chip-renderer"
        );
        for (const chip of chips) {
          const text = chip.textContent?.trim();
          if (text === "Shorts") {
            countAndFlag(chip, "search");
          }
        }
      }

      // 2. Channel "Shorts" tab
      if (settings.hideChannel) {
        const tabs = document.querySelectorAll("yt-tab-shape, tp-yt-paper-tab");
        for (const tab of tabs) {
          const title = tab.getAttribute("tab-title") || tab.textContent?.trim();
          if (title === "Shorts") {
            countAndFlag(tab, "channel");
          }
        }
      }

      // 3. Count Shorts shelves & individual Shorts cards across surfaces
      const shortsLinks = document.querySelectorAll('a[href*="/shorts/"]');
      for (const link of shortsLinks) {
        const card = link.closest(
          [
            "ytd-rich-shelf-renderer",
            "ytd-reel-shelf-renderer",
            "grid-shelf-view-model",
            "ytd-rich-item-renderer",
            "ytd-video-renderer",
            "ytd-grid-video-renderer",
            "ytd-compact-video-renderer",
            "yt-lockup-view-model",
            "ytm-shorts-lockup-view-model",
            "ytm-shorts-lockup-view-model-v2",
            "ytm-reel-shelf-renderer",
            "ytm-rich-item-renderer",
            "ytm-video-with-context-renderer"
          ].join(", ")
        );
        if (card) {
          countAndFlag(card);
        }
      }

      // 4. Sidebar Shorts links
      if (settings.hideSidebar) {
        const navLinks = document.querySelectorAll(
          'ytd-guide-entry-renderer > a[href^="/shorts"], ytd-mini-guide-entry-renderer > a[href^="/shorts"]'
        );
        for (const nav of navLinks) {
          const entry = nav.closest("ytd-guide-entry-renderer, ytd-mini-guide-entry-renderer");
          if (entry) countAndFlag(entry, "sidebar");
        }
      }
    }

    // 5. Block Live Streams
    if (settings.blockLiveStreams) {
      const liveBadges = document.querySelectorAll(
        'ytd-thumbnail-overlay-time-status-renderer[overlay-style="LIVE"], .badge-style-type-live-now, a[href*="/live/"]'
      );
      for (const badge of liveBadges) {
        const card = badge.closest(
          [
            "ytd-rich-item-renderer",
            "ytd-video-renderer",
            "ytd-grid-video-renderer",
            "ytd-compact-video-renderer",
            "yt-lockup-view-model",
            "ytm-rich-item-renderer",
            "ytm-video-with-context-renderer"
          ].join(", ")
        );
        if (card) {
          countAndFlag(card, "live");
        }
      }
    }

    // 6. Block YouTube Playables
    if (settings.blockPlayables) {
      const playablesLinks = document.querySelectorAll(
        'a[href*="/playables"], ytd-guide-entry-renderer:has(a[title*="Playables" i]), ytd-mini-guide-entry-renderer:has(a[title*="Playables" i])'
      );
      for (const link of playablesLinks) {
        const container = link.closest(
          [
            "ytd-rich-section-renderer",
            "ytd-rich-shelf-renderer",
            "grid-shelf-view-model",
            "ytd-shelf-renderer",
            "ytd-guide-entry-renderer",
            "ytd-mini-guide-entry-renderer",
            "ytd-rich-item-renderer"
          ].join(", ")
        ) || link;
        countAndFlag(container, "playables");
      }

      const titles = document.querySelectorAll(
        "ytd-rich-shelf-renderer #title, ytd-rich-section-renderer #title, #title-text"
      );
      for (const t of titles) {
        if (t.textContent && /playables/i.test(t.textContent)) {
          const shelf = t.closest("ytd-rich-section-renderer, ytd-rich-shelf-renderer, grid-shelf-view-model");
          if (shelf) countAndFlag(shelf, "playables");
        }
      }
    }
  }

  function scheduleSweep() {
    if (sweepScheduled) return;
    sweepScheduled = true;
    requestAnimationFrame(sweepElements);
  }

  function checkUrlChange() {
    if (location.href !== lastCheckedUrl) {
      lastCheckedUrl = location.href;
      handleRecommendationsRedirect();
      handlePlayablesRedirect();
      handleShortsNavigation();
      scheduleSweep();
    }
  }

  async function loadSettings() {
    try {
      const stored = await ext.storage.sync.get(DEFAULT_SETTINGS);
      settings = { ...DEFAULT_SETTINGS, ...stored };
    } catch {
      settings = { ...DEFAULT_SETTINGS };
    }
    applyRootClasses();
    handleRecommendationsRedirect();
    handlePlayablesRedirect();
    handleShortsNavigation();
    if (settings.enabled) scheduleSweep();
  }

  // Apply defaults immediately at document_start to prevent any flash
  applyRootClasses();
  loadSettings();

  // Listen for live setting updates from the popup
  ext.storage.onChanged.addListener((changes, areaName) => {
    if (areaName !== "sync" && areaName !== "local") return;
    let changed = false;
    for (const key of Object.keys(DEFAULT_SETTINGS)) {
      if (changes[key]) {
        settings[key] = changes[key].newValue;
        changed = true;
      }
    }
    if (changed) {
      applyRootClasses();
      handleRecommendationsRedirect();
      handlePlayablesRedirect();
      handleShortsNavigation();
      if (settings.enabled) scheduleSweep();
    }
  });

  // YouTube SPA navigation events
  window.addEventListener("yt-navigate-start", () => {
    checkUrlChange();
  });
  window.addEventListener("yt-navigate-finish", () => {
    checkUrlChange();
  });
  window.addEventListener("popstate", () => {
    checkUrlChange();
  });

  // Observe DOM mutations for dynamically loaded Shorts & Live Streams & Playables
  observer = new MutationObserver(() => {
    checkUrlChange();
    if (settings.enabled) {
      if (settings.blockShorts && isShortsPath()) pauseShortsVideos();
      scheduleSweep();
    }
  });

  observer.observe(document.documentElement, {
    childList: true,
    subtree: true
  });
})();
