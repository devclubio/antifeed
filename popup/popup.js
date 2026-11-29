(() => {
  const ext = globalThis.browser ?? globalThis.chrome;

  const DEFAULT_SETTINGS = {
    enabled: true,
    blockShorts: true,
    blockRecommendations: false,
    blockLiveStreams: false,
    blockPlayables: true,
    distractionFree: false,
    shortsUrlAction: "block",
    hideHome: true,
    hideSidebar: true,
    hideSearch: true,
    hideWatch: true,
    hideChannel: true
  };

  const appEl = document.getElementById("app");
  const statusTextEl = document.getElementById("statusText");
  const enabledToggleEl = document.getElementById("enabledToggle");
  const blockedCountEl = document.getElementById("blockedCount");
  const resetStatsBtn = document.getElementById("resetStatsBtn");
  const segButtons = Array.from(document.querySelectorAll(".seg-btn"));
  const settingCheckboxes = Array.from(document.querySelectorAll("input[data-setting]"));

  function formatNumber(num) {
    return new Intl.NumberFormat().format(num || 0);
  }

  function renderState(settings, blockedCount) {
    const isEnabled = settings.enabled !== false;
    enabledToggleEl.checked = isEnabled;
    appEl.classList.toggle("is-paused", !isEnabled);
    statusTextEl.textContent = isEnabled ? "Focus Mode Active" : "Paused";

    for (const btn of segButtons) {
      btn.classList.toggle("active", btn.dataset.action === settings.shortsUrlAction);
    }

    for (const checkbox of settingCheckboxes) {
      const key = checkbox.dataset.setting;
      checkbox.checked = Boolean(settings[key]);
    }

    if (typeof blockedCount === "number") {
      blockedCountEl.textContent = formatNumber(blockedCount);
    }
  }

  async function init() {
    const [syncData, localData] = await Promise.all([
      ext.storage.sync.get(DEFAULT_SETTINGS),
      ext.storage.local.get({ blockedCount: 0 })
    ]);
    renderState({ ...DEFAULT_SETTINGS, ...syncData }, localData.blockedCount || 0);
  }

  enabledToggleEl.addEventListener("change", async () => {
    const enabled = enabledToggleEl.checked;
    appEl.classList.toggle("is-paused", !enabled);
    statusTextEl.textContent = enabled ? "Focus Mode Active" : "Paused";
    await ext.storage.sync.set({ enabled });
  });

  for (const btn of segButtons) {
    btn.addEventListener("click", async () => {
      const action = btn.dataset.action;
      for (const b of segButtons) {
        b.classList.toggle("active", b === btn);
      }
      await ext.storage.sync.set({ shortsUrlAction: action });
    });
  }

  for (const checkbox of settingCheckboxes) {
    checkbox.addEventListener("change", async () => {
      const key = checkbox.dataset.setting;
      await ext.storage.sync.set({ [key]: checkbox.checked });
    });
  }

  resetStatsBtn.addEventListener("click", async () => {
    await ext.storage.local.set({ blockedCount: 0 });
    blockedCountEl.textContent = "0";
  });

  ext.storage.onChanged.addListener((changes, areaName) => {
    if (areaName === "local" && changes.blockedCount) {
      blockedCountEl.textContent = formatNumber(changes.blockedCount.newValue || 0);
    }
  });

  init();
})();
