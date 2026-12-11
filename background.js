// SwitchDeck — MV3 Service Worker
chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => {});

function isRestrictedUrl(url = "") {
  return !url || /^(chrome|chrome-extension|edge|about|devtools|view-source):/i.test(url);
}

let menuQueue = Promise.resolve();
function rebuildTeleportMenus() {
  menuQueue = menuQueue.then(async () => {
    try {
      await chrome.contextMenus.removeAll();
      const { workspaces = [] } = await chrome.storage.local.get("workspaces");
      if (!workspaces.length) return;
      chrome.contextMenus.create({
        id: "sd_root",
        title: "Teleport Tab to SwitchDeck",
        contexts: ["page"],
        documentUrlPatterns: ["http://*/*", "https://*/*"]
      });
      for (const ws of workspaces.slice(0, 12)) {
        chrome.contextMenus.create({
          id: `sd_tp_${ws.id}`,
          parentId: "sd_root",
          title: `${ws.emoji || "📁"} ${ws.name || "Workspace"}`,
          contexts: ["page"]
        });
      }
    } catch {
      // Ignore transient context menu creation races
    }
  });
  return menuQueue;
}

chrome.runtime.onInstalled.addListener(() => {
  rebuildTeleportMenus();
});

chrome.runtime.onStartup.addListener(() => {
  rebuildTeleportMenus();
});

chrome.storage.onChanged.addListener((changes, areaName) => {
  if (areaName === "local" && changes.workspaces) {
    rebuildTeleportMenus();
  }
});

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  if (typeof info.menuItemId !== "string" || !info.menuItemId.startsWith("sd_tp_")) return;
  if (!tab?.id || !tab?.url || isRestrictedUrl(tab.url)) return;

  const wsId = info.menuItemId.slice("sd_tp_".length);
  const { workspaces = [] } = await chrome.storage.local.get("workspaces");
  const ws = workspaces.find((w) => w.id === wsId);
  if (!ws) return;

  ws.tabs = Array.isArray(ws.tabs) ? ws.tabs : [];
  if (!ws.tabs.some((t) => t.url === tab.url)) {
    ws.tabs.push({
      url: tab.url,
      title: tab.title || tab.url,
      pinned: Boolean(tab.pinned),
      groupKey: "",
      groupTitle: "",
      groupColor: ""
    });
    ws.updatedAt = Date.now();
    await chrome.storage.local.set({ workspaces });
  }

  const winTabs = await chrome.tabs.query({ windowId: tab.windowId });
  if (winTabs.length > 1) {
    await chrome.tabs.remove(tab.id).catch(() => {});
  }
});
