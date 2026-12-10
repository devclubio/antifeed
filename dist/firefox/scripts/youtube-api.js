(() => {
  if (globalThis.AntiFeedYT) return;

  function normalizeUrl(url, origin = "https://www.youtube.com") {
    if (!url || typeof url !== "string") return "";
    if (url.startsWith("//")) return "https:" + url;
    if (url.startsWith("/")) return origin + url;
    return url;
  }

  function getText(node) {
    if (!node) return "";
    if (typeof node === "string") return node.trim();
    if (typeof node.simpleText === "string") return node.simpleText.trim();
    if (typeof node.content === "string") return node.content.trim();
    if (Array.isArray(node.runs)) {
      return node.runs
        .map((r) => (r && typeof r.text === "string" ? r.text : ""))
        .join("")
        .trim();
    }
    return "";
  }

  function pickBestThumbnail(thumbnails, origin = "https://www.youtube.com") {
    if (!Array.isArray(thumbnails) || thumbnails.length === 0) return "";
    let best = thumbnails[0];
    for (const item of thumbnails) {
      if (item && item.url && (!best || (item.width || 0) >= (best.width || 0))) {
        best = item;
      }
    }
    return best && best.url ? normalizeUrl(best.url, origin) : "";
  }

  function extractBalancedJson(text, startIndex) {
    if (!text || startIndex < 0 || text[startIndex] !== "{") return null;
    let depth = 0;
    let inString = false;
    let escape = false;

    for (let i = startIndex; i < text.length; i++) {
      const ch = text[i];
      if (inString) {
        if (escape) {
          escape = false;
        } else if (ch === "\\") {
          escape = true;
        } else if (ch === '"') {
          inString = false;
        }
        continue;
      }

      if (ch === '"') {
        inString = true;
      } else if (ch === "{") {
        depth++;
      } else if (ch === "}") {
        depth--;
        if (depth === 0) {
          const slice = text.slice(startIndex, i + 1);
          try {
            return JSON.parse(slice);
          } catch {
            return null;
          }
        }
      }
    }
    return null;
  }

  function extractYtInitialData(html) {
    if (!html || typeof html !== "string") return null;
    const markers = [
      "var ytInitialData =",
      'window["ytInitialData"] =',
      "window.ytInitialData =",
      "ytInitialData ="
    ];

    for (const marker of markers) {
      let searchFrom = 0;
      while (searchFrom < html.length) {
        const idx = html.indexOf(marker, searchFrom);
        if (idx === -1) break;
        let braceIdx = idx + marker.length;
        while (braceIdx < html.length && /\s/.test(html[braceIdx])) {
          braceIdx++;
        }
        if (html[braceIdx] === "{") {
          const parsed = extractBalancedJson(html, braceIdx);
          if (parsed) return parsed;
        }
        searchFrom = idx + marker.length;
      }
    }
    return null;
  }

  function extractYtCfg(html) {
    if (!html || typeof html !== "string") {
      return { apiKey: "", context: null, loggedIn: true };
    }

    const keyMatch = html.match(/"INNERTUBE_API_KEY"\s*:\s*"([^"]+)"/);
    const apiKey = keyMatch ? keyMatch[1] : "";

    const loggedInMatch = html.match(/"LOGGED_IN"\s*:\s*(true|false)/);
    const loggedIn = loggedInMatch ? loggedInMatch[1] === "true" : true;

    let context = null;
    const ctxMarker = '"INNERTUBE_CONTEXT":';
    const ctxIdx = html.indexOf(ctxMarker);
    if (ctxIdx !== -1) {
      let braceIdx = ctxIdx + ctxMarker.length;
      while (braceIdx < html.length && /\s/.test(html[braceIdx])) {
        braceIdx++;
      }
      if (html[braceIdx] === "{") {
        context = extractBalancedJson(html, braceIdx);
      }
    }

    return { apiKey, context, loggedIn };
  }

  function collectByKeys(root, keySet, visitor) {
    if (!root || typeof root !== "object") return;
    const stack = [{ key: null, val: root }];
    while (stack.length > 0) {
      const { key, val } = stack.pop();
      if (!val || typeof val !== "object") continue;

      if (key !== null && keySet.has(key)) {
        visitor(key, val);
      }

      if (Array.isArray(val)) {
        for (let i = val.length - 1; i >= 0; i--) {
          const item = val[i];
          if (item && typeof item === "object") {
            stack.push({ key: null, val: item });
          }
        }
      } else {
        const keys = Object.keys(val);
        for (let i = keys.length - 1; i >= 0; i--) {
          const childKey = keys[i];
          const childVal = val[childKey];
          if (childVal && typeof childVal === "object") {
            stack.push({ key: childKey, val: childVal });
          }
        }
      }
    }
  }

  function extractChannelsFromData(data, origin = "https://www.youtube.com") {
    const channels = [];
    const seenIds = new Set();
    const continuationTokens = [];
    const seenTokens = new Set();

    const channelKeys = new Set([
      "channelRenderer",
      "gridChannelRenderer",
      "compactChannelRenderer",
      "channelListItemRenderer",
      "continuationItemRenderer"
    ]);

    collectByKeys(data, channelKeys, (key, val) => {
      if (key === "continuationItemRenderer") {
        const token =
          val?.continuationEndpoint?.continuationCommand?.token ||
          val?.continuationEndpoint?.commandExecutorCommand?.commands?.find(
            (c) => c?.continuationCommand?.token
          )?.continuationCommand?.token;
        if (token && !seenTokens.has(token)) {
          seenTokens.add(token);
          continuationTokens.push(token);
        }
        return;
      }

      const channelId =
        val.channelId ||
        val.navigationEndpoint?.browseEndpoint?.browseId ||
        "";
      const title = getText(val.title);
      if (!channelId || !title || seenIds.has(channelId)) return;

      seenIds.add(channelId);
      const rawUrl =
        val.navigationEndpoint?.browseEndpoint?.canonicalBaseUrl ||
        val.navigationEndpoint?.commandMetadata?.webCommandMetadata?.url ||
        `/channel/${channelId}`;

      const avatar = pickBestThumbnail(val.thumbnail?.thumbnails, origin);

      channels.push({
        channelId,
        title,
        url: normalizeUrl(rawUrl, origin),
        avatar
      });
    });

    return { channels, continuationTokens };
  }

  async function fetchSubscribedChannels(origin = "https://www.youtube.com") {
    const targetUrl = `${origin}/feed/channels`;
    const res = await fetch(targetUrl, {
      credentials: "include",
      headers: {
        Accept: "text/html,application/xhtml+xml"
      }
    });

    if (!res.ok) {
      throw new Error(`HTTP ${res.status} fetching subscriptions`);
    }

    const html = await res.text();
    const cfg = extractYtCfg(html);
    const initialData = extractYtInitialData(html);

    if (!initialData) {
      return {
        ok: false,
        loggedIn: cfg.loggedIn,
        reason: cfg.loggedIn ? "parse_error" : "not_logged_in",
        channels: []
      };
    }

    const channelMap = new Map();
    const firstPage = extractChannelsFromData(initialData, origin);
    for (const ch of firstPage.channels) {
      channelMap.set(ch.channelId, ch);
    }

    // Paginate if user has many subscriptions (> ~100)
    const queue = [...firstPage.continuationTokens];
    const visitedTokens = new Set(queue);
    let pages = 0;

    while (queue.length > 0 && pages < 15 && cfg.apiKey && cfg.context) {
      const token = queue.shift();
      pages++;
      try {
        const contRes = await fetch(
          `${origin}/youtubei/v1/browse?key=${encodeURIComponent(cfg.apiKey)}`,
          {
            method: "POST",
            credentials: "include",
            headers: {
              "Content-Type": "application/json"
            },
            body: JSON.stringify({
              context: cfg.context,
              continuation: token
            })
          }
        );
        if (!contRes.ok) break;
        const contJson = await contRes.json();
        const page = extractChannelsFromData(contJson, origin);
        for (const ch of page.channels) {
          if (!channelMap.has(ch.channelId)) {
            channelMap.set(ch.channelId, ch);
          }
        }
        for (const nextToken of page.continuationTokens) {
          if (!visitedTokens.has(nextToken)) {
            visitedTokens.add(nextToken);
            queue.push(nextToken);
          }
        }
      } catch {
        break;
      }
    }

    const channels = Array.from(channelMap.values()).sort((a, b) =>
      a.title.localeCompare(b.title, undefined, { sensitivity: "base" })
    );

    if (channels.length === 0 && !cfg.loggedIn) {
      return {
        ok: false,
        loggedIn: false,
        reason: "not_logged_in",
        channels: []
      };
    }

    return {
      ok: true,
      loggedIn: cfg.loggedIn,
      channels
    };
  }

  function parseRelativeTimeToMinutes(text) {
    if (!text || typeof text !== "string") return Number.MAX_SAFE_INTEGER;
    const lower = text.toLowerCase().trim();
    if (lower.includes("just now") || lower.includes("second")) return 0;

    const match = lower.match(/(\d+)\s+(minute|hour|day|week|month|year)s?/);
    if (!match) return Number.MAX_SAFE_INTEGER;
    const value = Number(match[1]);
    const unit = match[2];

    switch (unit) {
      case "minute":
        return value;
      case "hour":
        return value * 60;
      case "day":
        return value * 60 * 24;
      case "week":
        return value * 60 * 24 * 7;
      case "month":
        return value * 60 * 24 * 30;
      case "year":
        return value * 60 * 24 * 365;
      default:
        return Number.MAX_SAFE_INTEGER;
    }
  }

  function isLiveVideoRenderer(obj) {
    if (!obj || typeof obj !== "object") return false;
    if (obj.upcomingEventData) return true;

    const overlays = obj.thumbnailOverlays;
    if (Array.isArray(overlays)) {
      for (const ov of overlays) {
        const status = ov?.thumbnailOverlayTimeStatusRenderer;
        if (status?.style === "LIVE" || status?.style === "UPCOMING") return true;
        if (getText(status?.text).toUpperCase() === "LIVE") return true;
      }
    }

    const badges = obj.badges;
    if (Array.isArray(badges)) {
      for (const b of badges) {
        const style = b?.metadataBadgeRenderer?.style || "";
        const label = b?.metadataBadgeRenderer?.label || "";
        if (style.includes("LIVE") || /^LIVE$/i.test(label.trim())) return true;
      }
    }
    return false;
  }

  function extractVideosFromData(data, channelMeta, origin = "https://www.youtube.com") {
    const videos = [];
    const seen = new Set();
    const keys = new Set(["videoRenderer", "gridVideoRenderer", "videoWithContextRenderer"]);

    collectByKeys(data, keys, (_key, obj) => {
      const videoId = obj.videoId;
      if (!videoId || seen.has(videoId)) return;

      const rawUrl =
        obj.navigationEndpoint?.commandMetadata?.webCommandMetadata?.url ||
        `/watch?v=${videoId}`;
      const isShort = rawUrl.includes("/shorts/");

      const title = getText(obj.title) || getText(obj.headline);
      if (!title) return;

      seen.add(videoId);

      let duration = getText(obj.lengthText);
      if (!duration && Array.isArray(obj.thumbnailOverlays)) {
        for (const ov of obj.thumbnailOverlays) {
          const text = getText(ov?.thumbnailOverlayTimeStatusRenderer?.text);
          if (text) {
            duration = text;
            break;
          }
        }
      }

      const publishedTime = getText(obj.publishedTimeText);
      const viewCount =
        getText(obj.shortViewCountText) || getText(obj.viewCountText);
      const thumbnail =
        pickBestThumbnail(obj.thumbnail?.thumbnails, origin) ||
        `https://i.ytimg.com/vi/${encodeURIComponent(videoId)}/mqdefault.jpg`;

      videos.push({
        kind: "video",
        id: videoId,
        title,
        url: `${origin}/watch?v=${encodeURIComponent(videoId)}`,
        thumbnail,
        duration,
        publishedTime,
        viewCount,
        isLive: isLiveVideoRenderer(obj),
        isShort,
        ageMinutes: parseRelativeTimeToMinutes(publishedTime),
        channelId: channelMeta.channelId,
        channelTitle: channelMeta.title,
        channelUrl: channelMeta.url,
        channelAvatar: channelMeta.avatar
      });
    });

    return videos;
  }

  function extractBadgeTextFromLockup(lockup) {
    const overlays =
      lockup?.contentImage?.collectionThumbnailViewModel?.primaryThumbnail
        ?.thumbnailViewModel?.overlays;
    if (!Array.isArray(overlays)) return "";
    for (const ov of overlays) {
      const badges = ov?.thumbnailOverlayBadgeViewModel?.thumbnailBadges;
      if (Array.isArray(badges)) {
        for (const b of badges) {
          const text = b?.thumbnailBadgeViewModel?.text;
          if (text) return String(text).trim();
        }
      }
    }
    return "";
  }

  function extractPlaylistsFromData(data, channelMeta, origin = "https://www.youtube.com") {
    const playlists = [];
    const seen = new Set();
    const keys = new Set([
      "gridPlaylistRenderer",
      "playlistRenderer",
      "compactPlaylistRenderer",
      "lockupViewModel"
    ]);

    collectByKeys(data, keys, (key, obj) => {
      if (key === "lockupViewModel") {
        const contentType = obj.contentType || "";
        const playlistId = obj.contentId || "";
        const hasCollectionThumb = Boolean(
          obj.contentImage?.collectionThumbnailViewModel
        );
        if (
          !playlistId ||
          (contentType !== "LOCKUP_CONTENT_TYPE_PLAYLIST" && !hasCollectionThumb)
        ) {
          return;
        }
        if (seen.has(playlistId)) return;

        const title = getText(obj.metadata?.lockupMetadataViewModel?.title);
        if (!title) return;

        seen.add(playlistId);
        const thumbnail = pickBestThumbnail(
          obj.contentImage?.collectionThumbnailViewModel?.primaryThumbnail
            ?.thumbnailViewModel?.image?.sources,
          origin
        );
        const videoCount = extractBadgeTextFromLockup(obj);

        playlists.push({
          kind: "playlist",
          id: playlistId,
          title,
          url: `${origin}/playlist?list=${encodeURIComponent(playlistId)}`,
          thumbnail,
          videoCount,
          channelId: channelMeta.channelId,
          channelTitle: channelMeta.title,
          channelUrl: channelMeta.url,
          channelAvatar: channelMeta.avatar
        });
        return;
      }

      const playlistId = obj.playlistId;
      if (!playlistId || seen.has(playlistId)) return;
      const title = getText(obj.title);
      if (!title) return;

      seen.add(playlistId);
      const thumbnail = pickBestThumbnail(
        obj.thumbnail?.thumbnails || obj.thumbnails?.[0]?.thumbnails,
        origin
      );
      const videoCount =
        getText(obj.videoCountShortText) ||
        getText(obj.videoCountText) ||
        getText(obj.videoCount);

      playlists.push({
        kind: "playlist",
        id: playlistId,
        title,
        url: `${origin}/playlist?list=${encodeURIComponent(playlistId)}`,
        thumbnail,
        videoCount,
        channelId: channelMeta.channelId,
        channelTitle: channelMeta.title,
        channelUrl: channelMeta.url,
        channelAvatar: channelMeta.avatar
      });
    });

    return playlists;
  }

  function getChannelBasePath(channelMeta, origin = "https://www.youtube.com") {
    if (channelMeta.channelId && /^UC[a-zA-Z0-9_-]+$/.test(channelMeta.channelId)) {
      return `${origin}/channel/${encodeURIComponent(channelMeta.channelId)}`;
    }
    const raw = normalizeUrl(channelMeta.url || "", origin);
    return raw.replace(/\/+$/, "");
  }

  async function fetchChannelContent(channelMeta, origin = "https://www.youtube.com") {
    const base = getChannelBasePath(channelMeta, origin);
    if (!base) return { videos: [], playlists: [] };

    const [videosRes, playlistsRes] = await Promise.allSettled([
      fetch(`${base}/videos`, { credentials: "include" }),
      fetch(`${base}/playlists`, { credentials: "include" })
    ]);

    let videos = [];
    let playlists = [];

    if (videosRes.status === "fulfilled" && videosRes.value.ok) {
      const html = await videosRes.value.text();
      const data = extractYtInitialData(html);
      if (data) {
        videos = extractVideosFromData(data, channelMeta, origin).slice(0, 24);
      }
    }

    if (playlistsRes.status === "fulfilled" && playlistsRes.value.ok) {
      const html = await playlistsRes.value.text();
      const data = extractYtInitialData(html);
      if (data) {
        playlists = extractPlaylistsFromData(data, channelMeta, origin).slice(0, 16);
      }
    }

    return { videos, playlists };
  }

  globalThis.AntiFeedYT = {
    fetchSubscribedChannels,
    fetchChannelContent,
    extractYtInitialData,
    extractChannelsFromData,
    parseRelativeTimeToMinutes
  };
})();
