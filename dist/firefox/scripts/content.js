(() => {
  const ext = globalThis.browser ?? globalThis.chrome;

  const DEFAULT_SETTINGS = {
    enabled: true,
    blockShorts: true,
    blockRecommendations: false,
    selectedChannelsOnly: false,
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
  let selectedChannelIds = [];
  let subscribedChannels = [];

  let lastCheckedUrl = location.href;
  let sweepScheduled = false;
  let pendingBlockCount = 0;
  let flushTimer = null;
  let observer = null;

  const OVERLAY_ID = "ysb-focus-overlay";
  const CURATED_HOME_ID = "ysb-curated-home";
  const FEED_CACHE_TTL_MS = 5 * 60 * 1000;

  const channelFeedCache = new Map();
  let homeFilterKind = "all"; // "all" | "videos" | "playlists"
  let homeFilterChannelId = "all";
  let homeRenderSeq = 0;
  let lastRenderedSignature = "";
  let homeFeedInFlight = false;

  function isHomePath(pathname = location.pathname) {
    return pathname === "/" || pathname === "";
  }

  function applyRootClasses() {
    const root = document.documentElement;
    if (!root) return;
    const isEnabled = Boolean(settings.enabled);
    root.classList.toggle("ysb-enabled", isEnabled);
    root.classList.toggle("ysb-block-shorts", isEnabled && Boolean(settings.blockShorts));
    root.classList.toggle(
      "ysb-block-recommendations",
      isEnabled && Boolean(settings.blockRecommendations)
    );
    root.classList.toggle(
      "ysb-selected-channels-only",
      isEnabled && Boolean(settings.selectedChannelsOnly)
    );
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
    if (!settings.enabled || !settings.blockRecommendations || settings.selectedChannelsOnly) {
      return;
    }
    if (isHomePath()) {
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
    logo.alt = "AntiFeed Logo";

    const badge = document.createElement("div");
    badge.className = "ysb-focus-badge";
    badge.textContent = "Focus Active";

    const title = document.createElement("h1");
    title.className = "ysb-focus-title";
    title.textContent = "YouTube Shorts Blocked";

    const subtitle = document.createElement("p");
    subtitle.className = "ysb-focus-subtitle";
    subtitle.textContent =
      "Short-form feeds are hidden so you can stay focused on your learning session without getting pulled into a scroll loop.";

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

  /* =========================================================
     Curated Selected-Channels Homepage Recommendations
     ========================================================= */

  function removeCuratedHome() {
    const existing = document.getElementById(CURATED_HOME_ID);
    if (existing) existing.remove();
    lastRenderedSignature = "";
  }

  function findHomeMountTarget() {
    return (
      document.querySelector('ytd-browse[page-subtype="home"] #primary') ||
      document.querySelector('ytd-browse[page-subtype="home"]') ||
      document.querySelector('ytm-browse[page-subtype="home"] .tab-content') ||
      document.querySelector('ytm-browse[page-subtype="home"]')
    );
  }

  function getSelectedChannelMetas() {
    const byId = new Map();
    for (const ch of subscribedChannels) {
      if (ch && ch.channelId) {
        byId.set(ch.channelId, ch);
      }
    }

    const metas = [];
    for (const id of selectedChannelIds) {
      if (byId.has(id)) {
        metas.push(byId.get(id));
      } else if (id) {
        metas.push({
          channelId: id,
          title: id,
          url: `${location.origin}/channel/${encodeURIComponent(id)}`,
          avatar: ""
        });
      }
    }
    return metas;
  }

  async function fetchChannelsWithPool(channelMetas, forceRefresh) {
    const results = new Map();
    const toFetch = [];

    for (const meta of channelMetas) {
      const cached = channelFeedCache.get(meta.channelId);
      if (!forceRefresh && cached && Date.now() - cached.fetchedAt < FEED_CACHE_TTL_MS) {
        results.set(meta.channelId, cached);
      } else {
        toFetch.push(meta);
      }
    }

    const concurrency = 4;
    let cursor = 0;

    async function worker() {
      while (cursor < toFetch.length) {
        const meta = toFetch[cursor++];
        try {
          const data = await globalThis.AntiFeedYT.fetchChannelContent(meta, location.origin);
          const entry = {
            videos: data.videos || [],
            playlists: data.playlists || [],
            fetchedAt: Date.now()
          };
          channelFeedCache.set(meta.channelId, entry);
          results.set(meta.channelId, entry);
        } catch {
          results.set(meta.channelId, {
            videos: [],
            playlists: [],
            fetchedAt: Date.now()
          });
        }
      }
    }

    if (toFetch.length > 0 && globalThis.AntiFeedYT) {
      const workers = [];
      for (let i = 0; i < Math.min(concurrency, toFetch.length); i++) {
        workers.push(worker());
      }
      await Promise.all(workers);
    }

    return results;
  }

  function interleaveItems(videos, playlists) {
    if (playlists.length === 0) return videos;
    if (videos.length === 0) return playlists;

    const mixed = [];
    let vIdx = 0;
    let pIdx = 0;

    while (vIdx < videos.length || pIdx < playlists.length) {
      for (let i = 0; i < 3 && vIdx < videos.length; i++) {
        mixed.push(videos[vIdx++]);
      }
      if (pIdx < playlists.length) {
        mixed.push(playlists[pIdx++]);
      } else if (vIdx >= videos.length) {
        break;
      }
    }
    return mixed;
  }

  function buildInterleavedPlaylists(channelMetas, feedMap) {
    const queues = [];
    for (const meta of channelMetas) {
      if (homeFilterChannelId !== "all" && meta.channelId !== homeFilterChannelId) {
        continue;
      }
      const feed = feedMap.get(meta.channelId);
      if (feed && feed.playlists.length > 0) {
        queues.push([...feed.playlists]);
      }
    }

    const combined = [];
    let added = true;
    while (added) {
      added = false;
      for (const q of queues) {
        if (q.length > 0) {
          combined.push(q.shift());
          added = true;
        }
      }
    }
    return combined;
  }

  function buildFeedItems(channelMetas, feedMap) {
    const allVideos = [];
    const seenVideos = new Set();

    for (const meta of channelMetas) {
      if (homeFilterChannelId !== "all" && meta.channelId !== homeFilterChannelId) {
        continue;
      }
      const feed = feedMap.get(meta.channelId);
      if (!feed) continue;

      for (const v of feed.videos) {
        if (seenVideos.has(v.id)) continue;
        if (settings.blockShorts && v.isShort) continue;
        if (settings.blockLiveStreams && v.isLive) continue;
        seenVideos.add(v.id);
        allVideos.push(v);
      }
    }

    allVideos.sort((a, b) => a.ageMinutes - b.ageMinutes);
    const allPlaylists = buildInterleavedPlaylists(channelMetas, feedMap);

    if (homeFilterKind === "videos") return allVideos;
    if (homeFilterKind === "playlists") return allPlaylists;
    return interleaveItems(allVideos, allPlaylists);
  }

  function createCardElement(item) {
    const isPlaylist = item.kind === "playlist";
    const card = document.createElement("div");
    card.className = isPlaylist ? "ysb-card is-playlist" : "ysb-card is-video";

    const thumbLink = document.createElement("a");
    thumbLink.className = "ysb-thumb-wrap";
    thumbLink.href = item.url;

    if (item.thumbnail) {
      const img = document.createElement("img");
      img.className = "ysb-thumb-img";
      img.src = item.thumbnail;
      img.alt = item.title;
      img.loading = "lazy";
      thumbLink.appendChild(img);
    }

    if (isPlaylist) {
      const kindBadge = document.createElement("span");
      kindBadge.className = "ysb-kind-badge";
      kindBadge.textContent = "Playlist";
      thumbLink.appendChild(kindBadge);

      if (item.videoCount) {
        const countBadge = document.createElement("span");
        countBadge.className = "ysb-thumb-badge";
        countBadge.textContent = item.videoCount;
        thumbLink.appendChild(countBadge);
      }
    } else if (item.duration) {
      const durBadge = document.createElement("span");
      durBadge.className = "ysb-thumb-badge";
      durBadge.textContent = item.duration;
      thumbLink.appendChild(durBadge);
    }

    const body = document.createElement("div");
    body.className = "ysb-card-body";

    const avatarLink = document.createElement("a");
    avatarLink.className = "ysb-card-avatar-link";
    avatarLink.href = item.channelUrl || "#";

    const avatarImg = document.createElement("img");
    avatarImg.className = "ysb-card-avatar";
    avatarImg.alt = item.channelTitle || "";
    avatarImg.loading = "lazy";
    if (item.channelAvatar) {
      avatarImg.src = item.channelAvatar;
    } else {
      avatarImg.src = ext.runtime.getURL("icons/logo.svg");
    }
    avatarLink.appendChild(avatarImg);

    const meta = document.createElement("div");
    meta.className = "ysb-card-meta";

    const titleLink = document.createElement("a");
    titleLink.className = "ysb-card-title";
    titleLink.href = item.url;
    titleLink.textContent = item.title;

    const channelLink = document.createElement("a");
    channelLink.className = "ysb-card-channel";
    channelLink.href = item.channelUrl || "#";
    channelLink.textContent = item.channelTitle || "";

    const sub = document.createElement("div");
    sub.className = "ysb-card-sub";
    if (isPlaylist) {
      sub.textContent = item.videoCount
        ? `Playlist • ${item.videoCount}`
        : "Playlist • View full playlist";
    } else {
      const parts = [];
      if (item.viewCount) parts.push(item.viewCount);
      if (item.publishedTime) parts.push(item.publishedTime);
      sub.textContent = parts.join(" • ");
    }

    meta.append(titleLink, channelLink, sub);
    body.append(avatarLink, meta);
    card.append(thumbLink, body);
    return card;
  }

  function buildHeaderElement(container, channelMetas, onRefresh) {
    const header = document.createElement("div");
    header.className = "ysb-home-header";

    const titleGroup = document.createElement("div");
    titleGroup.className = "ysb-home-title-group";

    const logo = document.createElement("img");
    logo.className = "ysb-home-logo";
    logo.src = ext.runtime.getURL("icons/logo.svg");
    logo.alt = "AntiFeed";

    const title = document.createElement("h2");
    title.className = "ysb-home-title";
    title.textContent = "Selected Channels";

    const badge = document.createElement("span");
    badge.className = "ysb-home-badge";
    badge.textContent = `${channelMetas.length} channel${channelMetas.length === 1 ? "" : "s"}`;

    titleGroup.append(logo, title, badge);

    const controls = document.createElement("div");
    controls.className = "ysb-home-controls";

    const tabs = document.createElement("div");
    tabs.className = "ysb-home-tabs";

    const tabDefs = [
      { id: "all", label: "All" },
      { id: "videos", label: "Videos" },
      { id: "playlists", label: "Playlists" }
    ];

    for (const def of tabDefs) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "ysb-chip-btn" + (homeFilterKind === def.id ? " is-active" : "");
      btn.textContent = def.label;
      btn.addEventListener("click", () => {
        homeFilterKind = def.id;
        renderCuratedHome(false, true);
      });
      tabs.appendChild(btn);
    }

    const refreshBtn = document.createElement("button");
    refreshBtn.type = "button";
    refreshBtn.className = "ysb-chip-btn";
    refreshBtn.textContent = "Refresh";
    refreshBtn.addEventListener("click", onRefresh);

    controls.append(tabs, refreshBtn);
    header.append(titleGroup, controls);
    container.appendChild(header);

    if (channelMetas.length > 1) {
      const filterBar = document.createElement("div");
      filterBar.className = "ysb-channel-filter-bar";

      const allPill = document.createElement("button");
      allPill.type = "button";
      allPill.className =
        "ysb-channel-pill" + (homeFilterChannelId === "all" ? " is-active" : "");
      allPill.textContent = "All Selected";
      allPill.addEventListener("click", () => {
        homeFilterChannelId = "all";
        renderCuratedHome(false, true);
      });
      filterBar.appendChild(allPill);

      for (const ch of channelMetas) {
        const pill = document.createElement("button");
        pill.type = "button";
        pill.className =
          "ysb-channel-pill" + (homeFilterChannelId === ch.channelId ? " is-active" : "");
        if (ch.avatar) {
          const av = document.createElement("img");
          av.className = "ysb-channel-pill-avatar";
          av.src = ch.avatar;
          av.alt = "";
          pill.appendChild(av);
        }
        const label = document.createElement("span");
        label.textContent = ch.title;
        pill.appendChild(label);

        pill.addEventListener("click", () => {
          homeFilterChannelId = ch.channelId;
          renderCuratedHome(false, true);
        });
        filterBar.appendChild(pill);
      }

      container.appendChild(filterBar);
    }
  }

  function renderStateBox(container, titleText, descText, actions = []) {
    const box = document.createElement("div");
    box.className = "ysb-home-state";

    const logo = document.createElement("img");
    logo.className = "ysb-home-logo";
    logo.src = ext.runtime.getURL("icons/logo.svg");
    logo.alt = "AntiFeed";

    const title = document.createElement("h3");
    title.className = "ysb-home-state-title";
    title.textContent = titleText;

    const desc = document.createElement("p");
    desc.className = "ysb-home-state-desc";
    desc.textContent = descText;

    box.append(logo, title, desc);

    if (actions.length > 0) {
      const actionWrap = document.createElement("div");
      actionWrap.className = "ysb-home-state-actions";
      for (const act of actions) {
        actionWrap.appendChild(act);
      }
      box.appendChild(actionWrap);
    }

    container.appendChild(box);
  }

  async function renderCuratedHome(forceRefresh = false, forceRerender = false) {
    if (!settings.enabled || !settings.selectedChannelsOnly || !isHomePath()) {
      removeCuratedHome();
      return;
    }

    const mountTarget = findHomeMountTarget();
    if (!mountTarget) return;

    const signature = [
      selectedChannelIds.join(","),
      homeFilterKind,
      homeFilterChannelId,
      settings.blockShorts ? "1" : "0",
      settings.blockLiveStreams ? "1" : "0"
    ].join("|");

    const existing = document.getElementById(CURATED_HOME_ID);
    if (
      existing &&
      mountTarget.contains(existing) &&
      !forceRefresh &&
      !forceRerender &&
      lastRenderedSignature === signature
    ) {
      return;
    }

    if (homeFeedInFlight && !forceRefresh && !forceRerender) return;

    const renderSeq = ++homeRenderSeq;
    lastRenderedSignature = signature;

    let root = existing;
    if (!root || !mountTarget.contains(root)) {
      if (existing) existing.remove();
      root = document.createElement("section");
      root.id = CURATED_HOME_ID;
      mountTarget.prepend(root);
    }

    // Ensure selected channel metadata is resolved if subscribedChannels wasn't cached yet
    if (
      selectedChannelIds.length > 0 &&
      subscribedChannels.length === 0 &&
      globalThis.AntiFeedYT
    ) {
      try {
        const subRes = await globalThis.AntiFeedYT.fetchSubscribedChannels(location.origin);
        if (subRes && subRes.ok && subRes.channels.length > 0) {
          subscribedChannels = subRes.channels;
          ext.storage.local.set({
            subscribedChannels: subRes.channels,
            subscribedChannelsUpdatedAt: Date.now()
          }).catch(() => {});
        }
      } catch {
        // Proceed with ID-based channel meta fallback
      }
    }

    if (renderSeq !== homeRenderSeq) return;

    const channelMetas = getSelectedChannelMetas();
    if (
      homeFilterChannelId !== "all" &&
      !channelMetas.some((c) => c.channelId === homeFilterChannelId)
    ) {
      homeFilterChannelId = "all";
    }

    root.replaceChildren();
    buildHeaderElement(root, channelMetas, () => {
      renderCuratedHome(true, true);
    });

    if (channelMetas.length === 0) {
      const subsLink = document.createElement("a");
      subsLink.className = "ysb-home-primary-btn";
      subsLink.href = `${location.origin}/feed/subscriptions`;
      subsLink.textContent = "Open Subscriptions";

      renderStateBox(
        root,
        "No channels selected yet",
        "Open the AntiFeed popup and tick the checkboxes for the subscribed channels whose videos and playlists you want to see here.",
        [subsLink]
      );
      return;
    }

    // Show loading message while fetching uncached channels
    const needsFetch =
      forceRefresh ||
      channelMetas.some((m) => {
        const cached = channelFeedCache.get(m.channelId);
        return !cached || Date.now() - cached.fetchedAt >= FEED_CACHE_TTL_MS;
      });

    if (needsFetch) {
      renderStateBox(
        root,
        "Loading selected channels...",
        `Fetching latest videos and playlists from ${channelMetas.length} channel${channelMetas.length === 1 ? "" : "s"}.`
      );
    }

    homeFeedInFlight = true;
    let feedMap;
    try {
      feedMap = await fetchChannelsWithPool(channelMetas, forceRefresh);
    } finally {
      homeFeedInFlight = false;
    }

    if (renderSeq !== homeRenderSeq) return;
    if (!settings.enabled || !settings.selectedChannelsOnly || !isHomePath()) {
      removeCuratedHome();
      return;
    }

    const items = buildFeedItems(channelMetas, feedMap);

    root.replaceChildren();
    buildHeaderElement(root, channelMetas, () => {
      renderCuratedHome(true, true);
    });

    if (items.length === 0) {
      const retryBtn = document.createElement("button");
      retryBtn.type = "button";
      retryBtn.className = "ysb-home-primary-btn";
      retryBtn.textContent = "Retry";
      retryBtn.addEventListener("click", () => renderCuratedHome(true, true));

      renderStateBox(
        root,
        "No matching videos or playlists found",
        "Try switching between All, Videos, and Playlists, or refresh to check again.",
        [retryBtn]
      );
      return;
    }

    const grid = document.createElement("div");
    grid.className = "ysb-feed-grid";
    for (const item of items) {
      grid.appendChild(createCardElement(item));
    }
    root.appendChild(grid);
  }

  function sweepElements() {
    sweepScheduled = false;
    if (!settings.enabled) {
      removeCuratedHome();
      return;
    }

    handleRecommendationsRedirect();
    handlePlayablesRedirect();

    if (settings.selectedChannelsOnly && isHomePath()) {
      renderCuratedHome(false, false);
    } else {
      removeCuratedHome();
    }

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
        if (link.closest(`#${CURATED_HOME_ID}`)) continue;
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
        if (badge.closest(`#${CURATED_HOME_ID}`)) continue;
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
        const container =
          link.closest(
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
          const shelf = t.closest(
            "ytd-rich-section-renderer, ytd-rich-shelf-renderer, grid-shelf-view-model"
          );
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
      if (!isHomePath() || !settings.selectedChannelsOnly || !settings.enabled) {
        removeCuratedHome();
      }
      scheduleSweep();
    }
  }

  async function loadSettings() {
    try {
      const [syncStored, localStored] = await Promise.all([
        ext.storage.sync.get(DEFAULT_SETTINGS),
        ext.storage.local.get({
          selectedChannelIds: [],
          subscribedChannels: []
        })
      ]);
      settings = { ...DEFAULT_SETTINGS, ...syncStored };
      selectedChannelIds = Array.isArray(localStored.selectedChannelIds)
        ? localStored.selectedChannelIds
        : [];
      subscribedChannels = Array.isArray(localStored.subscribedChannels)
        ? localStored.subscribedChannels
        : [];
    } catch {
      settings = { ...DEFAULT_SETTINGS };
      selectedChannelIds = [];
      subscribedChannels = [];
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

  // Listen for live setting & channel selection updates from the popup
  ext.storage.onChanged.addListener((changes, areaName) => {
    if (areaName === "sync") {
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
        if (settings.enabled && settings.selectedChannelsOnly && isHomePath()) {
          renderCuratedHome(false, true);
        } else {
          removeCuratedHome();
        }
        if (settings.enabled) scheduleSweep();
      }
    } else if (areaName === "local") {
      let channelsChanged = false;
      if (changes.selectedChannelIds) {
        selectedChannelIds = Array.isArray(changes.selectedChannelIds.newValue)
          ? changes.selectedChannelIds.newValue
          : [];
        channelsChanged = true;
      }
      if (changes.subscribedChannels) {
        subscribedChannels = Array.isArray(changes.subscribedChannels.newValue)
          ? changes.subscribedChannels.newValue
          : [];
        channelsChanged = true;
      }
      if (channelsChanged && settings.enabled && settings.selectedChannelsOnly && isHomePath()) {
        renderCuratedHome(false, true);
      }
    }
  });

  // Allow background service worker to ask an open YouTube tab to scrape subscriptions
  ext.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (!message || message.type !== "ANTIFEED_FETCH_SUBSCRIPTIONS") return false;
    if (!globalThis.AntiFeedYT) {
      sendResponse({ ok: false, reason: "parser_missing", channels: [] });
      return false;
    }
    globalThis.AntiFeedYT.fetchSubscribedChannels(location.origin)
      .then((res) => sendResponse(res))
      .catch((err) =>
        sendResponse({ ok: false, reason: err?.message || "fetch_failed", channels: [] })
      );
    return true;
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
