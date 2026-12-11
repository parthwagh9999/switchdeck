// SwitchDeck Side Panel Controller
const $ = (id) => document.getElementById(id);
const EMOJIS = ["🚀", "📚", "🎨", "💼", "🧪", "🧭", "⚡", "🌿"];
let expandedId = null;
let pendingDeleteId = null;
let pendingRender = false;
let toastTimer = null;

function toast(msg) {
  const t = $("toast");
  t.textContent = msg;
  t.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove("show"), 1900);
}

function isRestrictedUrl(url = "") {
  return !url || /^(chrome|chrome-extension|edge|about|devtools|view-source|javascript):/i.test(url);
}

function isValidOpenableUrl(url = "") {
  if (!url || /^(javascript|data|vbscript):/i.test(url)) return false;
  try {
    const u = new URL(url);
    return u.protocol === "http:" || u.protocol === "https:" || u.protocol === "file:";
  } catch {
    return false;
  }
}

function isEditingWorkspaceField() {
  const el = document.activeElement;
  if (!el) return false;
  return Boolean(el.closest && el.closest("#wsList") && (el.tagName === "INPUT" || el.tagName === "TEXTAREA"));
}

async function captureCurrentWindow(name) {
  const win = await chrome.windows.getCurrent();
  const tabs = await chrome.tabs.query({ windowId: win.id });
  const groups = await chrome.tabGroups.query({ windowId: win.id }).catch(() => []);
  const gMap = Object.fromEntries(groups.map((g) => [g.id, { title: g.title || "", color: g.color || "blue" }]));
  const seen = new Set();
  const cleanTabs = [];
  for (const t of tabs) {
    if (!t.url || (t.url === "chrome://newtab/" && tabs.length > 1) || seen.has(t.url)) continue;
    seen.add(t.url);
    const hasGroup = typeof t.groupId === "number" && t.groupId >= 0 && gMap[t.groupId];
    const g = hasGroup ? gMap[t.groupId] : { title: "", color: "" };
    cleanTabs.push({
      url: t.url,
      title: t.title || t.url,
      pinned: Boolean(t.pinned),
      groupKey: hasGroup ? `g_${t.groupId}` : "",
      groupTitle: g.title,
      groupColor: g.color
    });
  }
  return {
    id: "ws_" + Date.now(),
    name: name.trim() || `Workspace ${new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`,
    emoji: EMOJIS[Math.floor(Math.random() * EMOJIS.length)],
    contextNote: "",
    tabs: cleanTabs,
    updatedAt: Date.now()
  };
}

async function applyTabGroups(createdByGroup) {
  for (const group of Object.values(createdByGroup)) {
    if (!group.tabIds.length) continue;
    try {
      const gid = await chrome.tabs.group({ tabIds: group.tabIds });
      await chrome.tabGroups.update(gid, { title: group.title || "", color: group.color || "blue" });
    } catch {}
  }
}

function groupBucketFor(item, fallbackIdx) {
  if (item.groupKey) return item.groupKey;
  if (item.groupTitle) return `${item.groupTitle}::${item.groupColor || "blue"}::${fallbackIdx ? "single" : "named"}`;
  return "";
}

async function autoBackupBeforeSwitch(targetWsId) {
  const { workspaces = [], activeWsId = "" } = await chrome.storage.local.get(["workspaces", "activeWsId"]);
  const fresh = await captureCurrentWindow("Auto-Backup Before Switch");
  const restorable = fresh.tabs.filter((t) => isValidOpenableUrl(t.url));
  if (!restorable.length) return;

  if (activeWsId && activeWsId !== targetWsId) {
    const activeWs = workspaces.find((w) => w.id === activeWsId);
    if (activeWs) {
      activeWs.tabs = fresh.tabs;
      activeWs.updatedAt = Date.now();
      await chrome.storage.local.set({ workspaces });
      return;
    }
  }

  if (!activeWsId) {
    const idx = workspaces.findIndex((w) => w.id === "ws_auto_backup");
    const backupWs = {
      id: "ws_auto_backup",
      name: "Auto-Backup Before Switch",
      emoji: "🛟",
      contextNote: "Automatically saved before switching workspaces.",
      tabs: fresh.tabs,
      updatedAt: Date.now()
    };
    if (idx >= 0) workspaces[idx] = backupWs;
    else workspaces.push(backupWs);
    await chrome.storage.local.set({ workspaces });
  }
}

async function switchWorkspace(ws, inNewWindow = false) {
  if (!ws.tabs.length) return toast("Workspace has no tabs");
  const validTabs = ws.tabs.filter((t) => isValidOpenableUrl(t.url));
  const skipped = ws.tabs.length - validTabs.length;
  if (!validTabs.length) return toast("No openable web tabs in this workspace");

  const createdByGroup = {};
  const trackGroup = (item, tabId) => {
    const bucket = groupBucketFor(item, false);
    if (!bucket) return;
    if (!createdByGroup[bucket]) {
      createdByGroup[bucket] = { title: item.groupTitle || "", color: item.groupColor || "blue", tabIds: [] };
    }
    createdByGroup[bucket].tabIds.push(tabId);
  };

  if (inNewWindow) {
    let win;
    try {
      win = await chrome.windows.create({ url: validTabs[0].url });
    } catch {
      return toast("Could not create new window");
    }
    const firstTab = (await chrome.tabs.query({ windowId: win.id }))[0];
    if (firstTab && validTabs[0].pinned) {
      await chrome.tabs.update(firstTab.id, { pinned: true }).catch(() => {});
    }
    if (firstTab) trackGroup(validTabs[0], firstTab.id);

    for (let i = 1; i < validTabs.length; i++) {
      const item = validTabs[i];
      try {
        const nt = await chrome.tabs.create({ windowId: win.id, url: item.url, pinned: Boolean(item.pinned), active: false });
        trackGroup(item, nt.id);
      } catch {}
    }
    await applyTabGroups(createdByGroup);
    toast(skipped ? `Opened "${ws.name}" (${skipped} internal skipped)` : `Opened "${ws.name}" in new window`);
    return;
  }

  await autoBackupBeforeSwitch(ws.id);

  const win = await chrome.windows.getCurrent();
  const oldTabs = await chrome.tabs.query({ windowId: win.id });
  let createdCount = 0;

  for (let i = 0; i < validTabs.length; i++) {
    const item = validTabs[i];
    try {
      const nt = await chrome.tabs.create({
        windowId: win.id,
        url: item.url,
        pinned: Boolean(item.pinned),
        active: createdCount === 0
      });
      createdCount++;
      trackGroup(item, nt.id);
    } catch {}
  }

  if (!createdCount) {
    return toast("Could not open workspace tabs");
  }

  await applyTabGroups(createdByGroup);
  await chrome.tabs.remove(oldTabs.map((t) => t.id)).catch(() => {});
  await chrome.storage.local.set({ activeWsId: ws.id });
  toast(skipped ? `Switched to "${ws.name}" (${skipped} skipped)` : `Switched to "${ws.name}"`);
  render();
}

async function addCurrentTabToWorkspace(wsId) {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.url || isRestrictedUrl(tab.url)) {
    return toast("Cannot add Chrome internal page");
  }
  const { workspaces = [] } = await chrome.storage.local.get("workspaces");
  const ws = workspaces.find((w) => w.id === wsId);
  if (!ws) return;
  if (ws.tabs.some((t) => t.url === tab.url)) {
    return toast("Tab already in workspace");
  }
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
  toast(`Added tab to "${ws.name}"`);
  render();
}

async function saveNewWorkspace() {
  const ws = await captureCurrentWindow($("wsNameInput").value);
  const { workspaces = [] } = await chrome.storage.local.get("workspaces");
  workspaces.unshift(ws);
  await chrome.storage.local.set({ workspaces, activeWsId: ws.id });
  $("wsNameInput").value = "";
  toast(`Saved "${ws.name}"`);
  render();
}

async function render() {
  const { workspaces = [], activeWsId = "", theme = "auto" } = await chrome.storage.local.get(["workspaces", "activeWsId", "theme"]);
  document.documentElement.dataset.theme = theme;
  const q = $("searchInput").value.trim().toLowerCase();
  $("clearSearchBtn").classList.toggle("hidden", !q);

  const list = $("wsList");
  list.textContent = "";

  const filtered = workspaces.filter((ws) =>
    !q ||
    (ws.name || "").toLowerCase().includes(q) ||
    (ws.contextNote || "").toLowerCase().includes(q) ||
    (ws.tabs || []).some((t) => ((t.title || "") + " " + (t.url || "")).toLowerCase().includes(q))
  );

  if (!filtered.length) {
    const em = document.createElement("div");
    em.className = "card empty";
    em.textContent = q ? "No matching workspaces or tabs." : "Save your current window above to create your first workspace.";
    list.appendChild(em);
    return;
  }

  for (const ws of filtered) {
    const card = document.createElement("div");
    card.className = "ws-card" + (ws.id === activeWsId ? " active" : "");

    const top = document.createElement("div");
    top.className = "row";
    const title = document.createElement("strong");
    title.className = "truncate";
    title.textContent = `${ws.emoji || "📁"} ${ws.name}`;
    const count = document.createElement("span");
    count.className = "pill tabular";
    count.textContent = `${ws.tabs.length} tabs`;
    top.append(title, count);

    const actions = document.createElement("div");
    actions.className = "row-wrap";

    const swBtn = document.createElement("button");
    swBtn.className = "btn btn-primary btn-xs";
    swBtn.textContent = "Switch";
    swBtn.addEventListener("click", () => switchWorkspace(ws, false));

    const nwBtn = document.createElement("button");
    nwBtn.className = "btn btn-xs";
    nwBtn.textContent = "New Win";
    nwBtn.addEventListener("click", () => switchWorkspace(ws, true));

    const addTabBtn = document.createElement("button");
    addTabBtn.className = "btn btn-xs";
    addTabBtn.textContent = "+ Tab";
    addTabBtn.title = "Add current active tab to this workspace";
    addTabBtn.addEventListener("click", () => addCurrentTabToWorkspace(ws.id));

    const updBtn = document.createElement("button");
    updBtn.className = "btn btn-xs";
    updBtn.textContent = "Update";
    updBtn.title = "Overwrite with current window tabs";
    updBtn.addEventListener("click", async () => {
      const fresh = await captureCurrentWindow(ws.name);
      const { workspaces: latest = [] } = await chrome.storage.local.get("workspaces");
      const target = latest.find((w) => w.id === ws.id);
      if (!target) return;
      target.tabs = fresh.tabs;
      target.updatedAt = Date.now();
      await chrome.storage.local.set({ workspaces: latest });
      toast(`Updated "${target.name}"`);
      render();
    });

    const expBtn = document.createElement("button");
    expBtn.className = "btn btn-ghost btn-xs";
    expBtn.textContent = expandedId === ws.id ? "Hide" : "Inspect";
    expBtn.addEventListener("click", () => {
      expandedId = expandedId === ws.id ? null : ws.id;
      render();
    });

    const delBtn = document.createElement("button");
    delBtn.className = "btn btn-ghost btn-xs";
    delBtn.textContent = "×";
    delBtn.setAttribute("aria-label", `Delete ${ws.name}`);
    delBtn.addEventListener("click", () => {
      pendingDeleteId = pendingDeleteId === ws.id ? null : ws.id;
      render();
    });

    actions.append(swBtn, nwBtn, addTabBtn, updBtn, expBtn, delBtn);
    card.append(top, actions);

    if (pendingDeleteId === ws.id) {
      const confirmRow = document.createElement("div");
      confirmRow.className = "confirm-bar";
      const msg = document.createElement("span");
      msg.textContent = `Delete "${ws.name}"?`;
      const btns = document.createElement("div");
      btns.className = "row";
      btns.style.gap = "4px";
      const yesBtn = document.createElement("button");
      yesBtn.className = "btn btn-danger btn-xs";
      yesBtn.textContent = "Confirm";
      yesBtn.addEventListener("click", async () => {
        const { workspaces: latest = [] } = await chrome.storage.local.get("workspaces");
        const next = latest.filter((w) => w.id !== ws.id);
        pendingDeleteId = null;
        if (expandedId === ws.id) expandedId = null;
        await chrome.storage.local.set({ workspaces: next });
        toast(`Deleted "${ws.name}"`);
        render();
      });
      const noBtn = document.createElement("button");
      noBtn.className = "btn btn-xs";
      noBtn.textContent = "Cancel";
      noBtn.addEventListener("click", () => {
        pendingDeleteId = null;
        render();
      });
      btns.append(yesBtn, noBtn);
      confirmRow.append(msg, btns);
      card.appendChild(confirmRow);
    }

    if (expandedId === ws.id) {
      const renRow = document.createElement("div");
      renRow.className = "row";
      const renInp = document.createElement("input");
      renInp.id = "renInp";
      renInp.className = "input";
      renInp.value = ws.name;
      renInp.style.padding = "5px 9px";
      renInp.style.fontSize = "12px";

      const saveRename = async () => {
        const nextName = renInp.value.trim();
        if (!nextName) return;
        const { workspaces: latest = [] } = await chrome.storage.local.get("workspaces");
        const target = latest.find((w) => w.id === ws.id);
        if (!target) return;
        target.name = nextName;
        target.updatedAt = Date.now();
        await chrome.storage.local.set({ workspaces: latest });
        toast("Workspace renamed");
        render();
      };

      const renBtn = document.createElement("button");
      renBtn.className = "btn btn-xs";
      renBtn.textContent = "Rename";
      renBtn.addEventListener("click", saveRename);
      renInp.addEventListener("keydown", (e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          saveRename();
        }
      });
      renInp.addEventListener("blur", () => {
        if (pendingRender && !isEditingWorkspaceField()) {
          pendingRender = false;
          render();
        }
      });
      renRow.append(renInp, renBtn);
      card.appendChild(renRow);

      const note = document.createElement("textarea");
      note.className = "note-box";
      note.placeholder = "Where I left off... (auto-saved locally)";
      note.value = ws.contextNote || "";

      let noteTimer = null;
      const persistNote = async (showSavedToast) => {
        const { workspaces: latest = [] } = await chrome.storage.local.get("workspaces");
        const target = latest.find((w) => w.id === ws.id);
        if (!target) return;
        if (target.contextNote === note.value) return;
        target.contextNote = note.value;
        target.updatedAt = Date.now();
        await chrome.storage.local.set({ workspaces: latest });
        if (showSavedToast) toast("Context note saved");
      };

      note.addEventListener("input", () => {
        clearTimeout(noteTimer);
        noteTimer = setTimeout(() => persistNote(false), 450);
      });
      note.addEventListener("blur", async () => {
        clearTimeout(noteTimer);
        await persistNote(true);
        if (pendingRender && !isEditingWorkspaceField()) {
          pendingRender = false;
          render();
        }
      });
      card.appendChild(note);

      const tList = document.createElement("div");
      tList.className = "ws-tabs";
      ws.tabs.forEach((t, idx) => {
        const row = document.createElement("div");
        row.className = "ws-tab-row";
        const link = document.createElement("span");
        link.className = "truncate";
        link.style.cursor = "pointer";
        link.textContent = t.title || t.url;
        link.title = t.url;
        link.addEventListener("click", () => {
          if (!isValidOpenableUrl(t.url)) return toast("Cannot open internal URL");
          chrome.tabs.create({ url: t.url }).catch(() => toast("Could not open tab"));
        });
        const rm = document.createElement("button");
        rm.className = "btn btn-ghost";
        rm.textContent = "×";
        rm.style.padding = "2px 6px";
        rm.addEventListener("click", async () => {
          const { workspaces: latest = [] } = await chrome.storage.local.get("workspaces");
          const target = latest.find((w) => w.id === ws.id);
          if (!target) return;
          target.tabs.splice(idx, 1);
          target.updatedAt = Date.now();
          await chrome.storage.local.set({ workspaces: latest });
          render();
        });
        row.append(link, rm);
        tList.appendChild(row);
      });
      card.appendChild(tList);
    }
    list.appendChild(card);
  }
}

$("saveWsBtn").addEventListener("click", saveNewWorkspace);
$("wsNameInput").addEventListener("keydown", (e) => {
  if (e.key === "Enter") {
    e.preventDefault();
    saveNewWorkspace();
  }
});

$("searchInput").addEventListener("input", render);
$("clearSearchBtn").addEventListener("click", () => {
  $("searchInput").value = "";
  $("searchInput").focus();
  render();
});

$("clearAllBtn").addEventListener("click", () => {
  $("clearAllConfirm").classList.remove("hidden");
});
$("cancelClearAllBtn").addEventListener("click", () => {
  $("clearAllConfirm").classList.add("hidden");
});
$("confirmClearAllBtn").addEventListener("click", async () => {
  $("clearAllConfirm").classList.add("hidden");
  expandedId = null;
  pendingDeleteId = null;
  await chrome.storage.local.set({ workspaces: [], activeWsId: "" });
  toast("All workspaces cleared");
  render();
});

$("exportMdBtn").addEventListener("click", async () => {
  const { workspaces = [] } = await chrome.storage.local.get("workspaces");
  const md = workspaces
    .map((w) => `## ${w.emoji} ${w.name}\n` + (w.contextNote ? `> ${w.contextNote}\n\n` : "") + w.tabs.map((t) => `- [${t.title}](${t.url})`).join("\n"))
    .join("\n\n");
  const url = URL.createObjectURL(new Blob([md], { type: "text/markdown" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = "switchdeck-workspaces.md";
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  toast("Markdown exported");
});

$("exportJsonBtn").addEventListener("click", async () => {
  const data = await chrome.storage.local.get(null);
  const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = "switchdeck-backup.json";
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  toast("Backup exported");
});

$("themeBtn").addEventListener("click", async () => {
  const { theme = "auto" } = await chrome.storage.local.get("theme");
  const next = theme === "dark" ? "light" : theme === "light" ? "auto" : "dark";
  await chrome.storage.local.set({ theme: next });
  render();
});

$("importJsonBtn").addEventListener("click", () => $("importJsonFile").click());
$("importJsonFile").addEventListener("change", async (e) => {
  const file = e.target.files?.[0];
  if (!file) return;
  try {
    const parsed = JSON.parse(await file.text());
    if (!Array.isArray(parsed.workspaces)) {
      toast("No workspaces array in JSON");
      e.target.value = "";
      return;
    }
    const validIncoming = parsed.workspaces
      .filter((w) => w && typeof w === "object" && typeof w.name === "string" && Array.isArray(w.tabs))
      .map((w, idx) => ({
        id: typeof w.id === "string" && w.id ? w.id : `ws_imp_${Date.now()}_${idx}`,
        name: w.name.trim() || "Imported Workspace",
        emoji: typeof w.emoji === "string" ? w.emoji : "📁",
        contextNote: typeof w.contextNote === "string" ? w.contextNote : "",
        tabs: w.tabs.filter((t) => t && typeof t.url === "string" && t.url.trim()),
        updatedAt: Number(w.updatedAt) || Date.now()
      }));

    if (!validIncoming.length) {
      toast("No valid workspaces found");
      e.target.value = "";
      return;
    }

    const mode = $("importMode").value;
    if (mode === "replace") {
      await chrome.storage.local.set({ workspaces: validIncoming, activeWsId: "" });
      toast(`Replaced with ${validIncoming.length} workspace(s)`);
    } else {
      const { workspaces: existing = [] } = await chrome.storage.local.get("workspaces");
      const existingIds = new Set(existing.map((w) => w.id));
      const merged = [...existing];
      let added = 0;
      for (const w of validIncoming) {
        if (existingIds.has(w.id)) {
          w.id = `${w.id}_${Date.now()}_${added}`;
        }
        existingIds.add(w.id);
        merged.push(w);
        added++;
      }
      await chrome.storage.local.set({ workspaces: merged });
      toast(`Merged ${added} workspace(s)`);
    }
    render();
  } catch {
    toast("Invalid JSON file");
  }
  e.target.value = "";
});

chrome.storage.onChanged.addListener(() => {
  if (isEditingWorkspaceField()) {
    pendingRender = true;
    return;
  }
  render();
});

render();
