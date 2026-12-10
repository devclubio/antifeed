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

  const channelsSectionEl = document.getElementById("channelsSection");
  const selectedCountBadgeEl = document.getElementById("selectedCountBadge");
  const clearChannelsBtn = document.getElementById("clearChannelsBtn");
  const refreshChannelsBtn = document.getElementById("refreshChannelsBtn");
  const channelSearchInputEl = document.getElementById("channelSearchInput");
  const channelsStatusEl = document.getElementById("channelsStatus");
  const channelsListEl = document.getElementById("channelsList");

  let subscribedChannels = [];
  let selectedChannelSet = new Set();
  let searchQuery = "";
  let isLoadingChannels = false;
  let channelsLoadedOnce = false;

  function formatNumber(num) {
    return new Intl.NumberFormat().format(num || 0);
  }

  function sendRuntimeMessage(payload) {
    if (globalThis.browser?.runtime?.sendMessage) {
      return globalThis.browser.runtime.sendMessage(payload).catch((err) => ({
        ok: false,
        reason: err?.message || "message_error",
        channels: []
      }));
    }
    return new Promise((resolve) => {
      try {
        chrome.runtime.sendMessage(payload, (res) => {
          if (chrome.runtime.lastError) {
            resolve({
              ok: false,
              reason: chrome.runtime.lastError.message,
              channels: []
            });
          } else {
            resolve(res || { ok: false, channels: [] });
          }
        });
      } catch (err) {
        resolve({ ok: false, reason: err?.message || "message_error", channels: [] });
      }
    });
  }

  function updateSelectedBadge() {
    const count = selectedChannelSet.size;
    const total = subscribedChannels.length;
    selectedCountBadgeEl.textContent =
      total > 0 ? `${count} / ${total} selected` : `${count} selected`;
    clearChannelsBtn.disabled = count === 0;
  }

  function setChannelsStatus(message, actionLabel = "", onAction = null) {
    channelsStatusEl.replaceChildren();
    if (!message) {
      channelsStatusEl.hidden = true;
      return;
    }
    channelsStatusEl.hidden = false;
    const text = document.createElement("span");
    text.textContent = message;
    channelsStatusEl.appendChild(text);

    if (actionLabel && onAction) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "channels-status-btn";
      btn.textContent = actionLabel;
      btn.addEventListener("click", onAction);
      channelsStatusEl.appendChild(btn);
    }
  }

  function renderChannelsList() {
    channelsListEl.replaceChildren();
    updateSelectedBadge();

    if (isLoadingChannels && subscribedChannels.length === 0) {
      setChannelsStatus("Loading your subscribed channels...");
      return;
    }

    if (subscribedChannels.length === 0) {
      return;
    }

    const q = searchQuery.trim().toLowerCase();
    const filtered = q
      ? subscribedChannels.filter((ch) => (ch.title || "").toLowerCase().includes(q))
      : subscribedChannels;

    if (filtered.length === 0) {
      setChannelsStatus(`No channels match "${searchQuery.trim()}".`);
      return;
    }

    setChannelsStatus("");

    const fragment = document.createDocumentFragment();
    for (const ch of filtered) {
      const row = document.createElement("label");
      row.className = "channel-row";

      const checkbox = document.createElement("input");
      checkbox.type = "checkbox";
      checkbox.className = "channel-checkbox";
      checkbox.value = ch.channelId;
      checkbox.checked = selectedChannelSet.has(ch.channelId);

      checkbox.addEventListener("change", async () => {
        if (checkbox.checked) {
          selectedChannelSet.add(ch.channelId);
        } else {
          selectedChannelSet.delete(ch.channelId);
        }
        updateSelectedBadge();
        await ext.storage.local.set({
          selectedChannelIds: Array.from(selectedChannelSet)
        });
      });

      const avatar = document.createElement("img");
      avatar.className = "channel-avatar";
      avatar.alt = "";
      avatar.src = ch.avatar || "../icons/logo.svg";

      const name = document.createElement("span");
      name.className = "channel-name";
      name.textContent = ch.title;

      row.append(checkbox, avatar, name);
      fragment.appendChild(row);
    }

    channelsListEl.appendChild(fragment);
  }

  async function loadSubscribedChannels(forceRefresh = false) {
    if (isLoadingChannels) return;
    isLoadingChannels = true;
    refreshChannelsBtn.disabled = true;
    refreshChannelsBtn.textContent = "...";
    renderChannelsList();

    const res = await sendRuntimeMessage({
      type: "GET_SUBSCRIBED_CHANNELS",
      forceRefresh
    });

    isLoadingChannels = false;
    refreshChannelsBtn.disabled = false;
    refreshChannelsBtn.textContent = "Refresh";

    if (Array.isArray(res?.channels) && res.channels.length > 0) {
      subscribedChannels = res.channels;
      channelsLoadedOnce = true;
      renderChannelsList();
      return;
    }

    if (res?.reason === "not_logged_in") {
      setChannelsStatus(
        "Sign in to YouTube in your browser to load your subscribed channels.",
        "Retry",
        () => loadSubscribedChannels(true)
      );
      return;
    }

    setChannelsStatus(
      "Could not load subscribed channels. Make sure you are signed into YouTube.",
      "Retry",
      () => loadSubscribedChannels(true)
    );
  }

  function updateChannelsVisibility(show) {
    channelsSectionEl.hidden = !show;
    if (show && (!channelsLoadedOnce || subscribedChannels.length === 0)) {
      loadSubscribedChannels(false);
    } else if (show) {
      renderChannelsList();
    }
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

    updateChannelsVisibility(Boolean(settings.selectedChannelsOnly));
  }

  async function init() {
    const [syncData, localData] = await Promise.all([
      ext.storage.sync.get(DEFAULT_SETTINGS),
      ext.storage.local.get({
        blockedCount: 0,
        selectedChannelIds: [],
        subscribedChannels: []
      })
    ]);

    selectedChannelSet = new Set(
      Array.isArray(localData.selectedChannelIds) ? localData.selectedChannelIds : []
    );
    subscribedChannels = Array.isArray(localData.subscribedChannels)
      ? localData.subscribedChannels
      : [];
    if (subscribedChannels.length > 0) {
      channelsLoadedOnce = true;
    }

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
      const checked = checkbox.checked;
      const updates = { [key]: checked };

      // Selected channels mode and full homepage redirect are mutually exclusive homepage modes
      if (key === "selectedChannelsOnly" && checked) {
        updates.blockRecommendations = false;
        const recBox = document.querySelector('input[data-setting="blockRecommendations"]');
        if (recBox) recBox.checked = false;
      } else if (key === "blockRecommendations" && checked) {
        updates.selectedChannelsOnly = false;
        const selBox = document.querySelector('input[data-setting="selectedChannelsOnly"]');
        if (selBox) selBox.checked = false;
      }

      await ext.storage.sync.set(updates);

      if (key === "selectedChannelsOnly" || key === "blockRecommendations") {
        const selBox = document.querySelector('input[data-setting="selectedChannelsOnly"]');
        updateChannelsVisibility(Boolean(selBox?.checked));
      }
    });
  }

  channelSearchInputEl.addEventListener("input", () => {
    searchQuery = channelSearchInputEl.value;
    renderChannelsList();
  });

  clearChannelsBtn.addEventListener("click", async () => {
    selectedChannelSet.clear();
    await ext.storage.local.set({ selectedChannelIds: [] });
    renderChannelsList();
  });

  refreshChannelsBtn.addEventListener("click", () => {
    loadSubscribedChannels(true);
  });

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
