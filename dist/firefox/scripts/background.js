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
