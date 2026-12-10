if (typeof globalThis.AntiFeedYT === "undefined" && typeof importScripts === "function") {
  try {
    importScripts("/scripts/youtube-api.js");
  } catch {
    // Loaded via manifest background.scripts in Firefox
  }
}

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

const SUBSCRIPTIONS_CACHE_TTL_MS = 10 * 60 * 1000;

async function ensureDefaults() {
  try {
    const stored = await ext.storage.sync.get(DEFAULT_SETTINGS);
    const missing = {};
    for (const [key, value] of Object.entries(DEFAULT_SETTINGS)) {
      if (stored[key] === undefined) {
        missing[key] = value;
      }
    }
    if (Object.keys(missing).length > 0) {
      await ext.storage.sync.set(missing);
    }
    await updateBadge(stored.enabled !== false);
  } catch {
    // Fallback if storage.sync is unavailable in restricted contexts
    const localStored = await ext.storage.local.get(DEFAULT_SETTINGS);
    await updateBadge(localStored.enabled !== false);
  }

  try {
    const localState = await ext.storage.local.get({
      selectedChannelIds: undefined,
      subscribedChannels: undefined
    });
    const localMissing = {};
    if (!Array.isArray(localState.selectedChannelIds)) {
      localMissing.selectedChannelIds = [];
    }
    if (!Array.isArray(localState.subscribedChannels)) {
      localMissing.subscribedChannels = [];
    }
    if (Object.keys(localMissing).length > 0) {
      await ext.storage.local.set(localMissing);
    }
  } catch {
    // Ignore local storage initialization errors
  }
}

async function updateBadge(enabled) {
  if (!ext.action) return;
  try {
    if (enabled) {
      await ext.action.setBadgeText({ text: "ON" });
      await ext.action.setBadgeBackgroundColor({ color: "#10B981" });
    } else {
      await ext.action.setBadgeText({ text: "OFF" });
      await ext.action.setBadgeBackgroundColor({ color: "#64748B" });
    }
  } catch {
    // Ignore badge errors on unsupported platforms
  }
}

async function tryFetchViaYouTubeTab() {
  if (!ext.tabs?.query) return null;
  try {
    const tabs = await ext.tabs.query({ url: "*://*.youtube.com/*" });
    if (!Array.isArray(tabs) || tabs.length === 0) return null;
    // Prefer an active tab first
    tabs.sort((a, b) => Number(Boolean(b.active)) - Number(Boolean(a.active)));
    for (const tab of tabs) {
      if (!tab.id) continue;
      try {
        const response = await new Promise((resolve, reject) => {
          ext.tabs.sendMessage(
            tab.id,
            { type: "ANTIFEED_FETCH_SUBSCRIPTIONS" },
            (res) => {
              const err = ext.runtime.lastError;
              if (err) reject(err);
              else resolve(res);
            }
          );
        });
        if (response && response.ok && Array.isArray(response.channels)) {
          return response;
        }
      } catch {
        // Try next tab
      }
    }
  } catch {
    // Ignore tabs query errors
  }
  return null;
}

async function getSubscribedChannels(forceRefresh = false) {
  const cachedData = await ext.storage.local.get({
    subscribedChannels: [],
    subscribedChannelsUpdatedAt: 0
  });

  const cachedChannels = Array.isArray(cachedData.subscribedChannels)
    ? cachedData.subscribedChannels
    : [];
  const age = Date.now() - (cachedData.subscribedChannelsUpdatedAt || 0);

  if (!forceRefresh && cachedChannels.length > 0 && age < SUBSCRIPTIONS_CACHE_TTL_MS) {
    return {
      ok: true,
      channels: cachedChannels,
      fromCache: true,
      loggedIn: true
    };
  }

  let result = null;
  if (globalThis.AntiFeedYT) {
    try {
      result = await globalThis.AntiFeedYT.fetchSubscribedChannels("https://www.youtube.com");
    } catch {
      result = null;
    }
  }

  if (!result || !result.ok || result.channels.length === 0) {
    const tabResult = await tryFetchViaYouTubeTab();
    if (tabResult && tabResult.ok) {
      result = tabResult;
    }
  }

  if (result && result.ok) {
    await ext.storage.local.set({
      subscribedChannels: result.channels,
      subscribedChannelsUpdatedAt: Date.now()
    });
    return {
      ok: true,
      channels: result.channels,
      loggedIn: result.loggedIn !== false
    };
  }

  return {
    ok: false,
    reason: result?.reason || "fetch_failed",
    loggedIn: result?.loggedIn ?? false,
    channels: cachedChannels
  };
}

ext.runtime.onInstalled.addListener(() => {
  ensureDefaults();
});

if (ext.runtime.onStartup) {
  ext.runtime.onStartup.addListener(() => {
    ensureDefaults();
  });
}

ext.storage.onChanged.addListener((changes, areaName) => {
  if (areaName !== "sync" && areaName !== "local") return;
  if (changes.enabled) {
    updateBadge(Boolean(changes.enabled.newValue));
  }
});

ext.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (!message || typeof message !== "object") return false;

  if (message.type === "GET_SUBSCRIBED_CHANNELS") {
    getSubscribedChannels(Boolean(message.forceRefresh))
      .then((res) => sendResponse(res))
      .catch((err) =>
        sendResponse({
          ok: false,
          reason: err?.message || "unknown_error",
          channels: []
        })
      );
    return true;
  }

  return false;
});
