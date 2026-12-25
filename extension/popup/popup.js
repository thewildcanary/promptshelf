import * as core from "../lib/core.js";
import * as store from "../lib/storage.js";
import * as cfg from "../config.js";

const $ = (id) => document.getElementById(id);
let state = await store.loadState();
let lic = await store.licenseStatus(state);
let view = "all";
let folderFilter = undefined;
let query = "";
let activeTab = null;
let pageInfo = null;

async function getActiveTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab || null;
}
activeTab = await getActiveTab();
if (activeTab?.id != null) {
  try { pageInfo = await chrome.tabs.sendMessage(activeTab.id, { type: "PS_PAGE_INFO" }); } catch { pageInfo = null; }
}

let toastTimer;
function toast(msg, ms = 2400) {
  const t = $("toast");
  t.textContent = msg;
  t.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove("show"), ms);
}

function h(tag, attrs = {}, children = []) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === "class") n.className = v;
    else if (k === "text") n.textContent = v;
    else if (k.startsWith("on")) n.addEventListener(k.slice(2), v);
    else if (v != null) n.setAttribute(k, v);
  }
  for (const c of [].concat(children)) if (c) n.appendChild(typeof c === "string" ? document.createTextNode(c) : c);
  return n;
}

function openManager(hash = "") {
  chrome.tabs.create({ url: chrome.runtime.getURL("manager/manager.html") + (hash ? "#" + hash : "") });
  window.close();
}

function closeOverlay() { $("overlay").hidden = true; $("overlay").textContent = ""; }
function overlay(title, nodes, actions) {
  const o = $("overlay");
  o.textContent = "";
  o.appendChild(h("div", { class: "modal", role: "dialog" }, [h("h2", { text: title }), h("div", {}, nodes), h("div", { class: "actions" }, actions)]));
  o.hidden = false;
  setTimeout(() => o.querySelector("input, textarea")?.focus(), 20);
  return o;
}
$("overlay").addEventListener("click", (e) => { if (e.target === $("overlay")) closeOverlay(); });

function checkoutLink(url, label) {
  if (cfg.isPlaceholderUrl(url)) return h("span", { class: "btn disabled", title: "Checkout opens at launch", text: label + " · soon" });
  return h("a", { class: "btn primary", href: url, target: "_blank", rel: "noopener noreferrer", text: label });
}

function upgradeModal(err) {
  overlay("Upgrade to PromptShelf Pro", [
    h("p", { text: err?.message || "Pro unlocks unlimited folders and unlimited saved chats & prompts." }),
    h("p", { class: "muted", text: "Everything you've already saved stays available on the free plan." }),
    h("p", { class: "monthly-terms", text: cfg.MONTHLY_TERMS }),
    h("div", { class: "row" }, [
      checkoutLink(cfg.PRO_MONTHLY_CHECKOUT_URL, "Pro " + cfg.PRICES.monthly),
      checkoutLink(cfg.PRO_LIFETIME_CHECKOUT_URL, "Lifetime " + cfg.PRICES.lifetime),
    ]),
    h("p", { class: "muted terms", text: cfg.REFUND_NOTICE + " " + cfg.OFFLINE_KEY_NOTICE }),
  ], [
    h("button", { class: "btn", type: "button", text: "Not now", onclick: closeOverlay }),
    h("button", { class: "btn primary", type: "button", text: "Enter license key", onclick: () => openManager("settings") }),
  ]);
}

async function refresh() {
  state = await store.loadState();
  lic = await store.licenseStatus(state);
  render();
}
store.onStateChanged(() => refresh());

// ---------- Save current chat ----------
const supported = !!pageInfo?.ok;
$("saveChat").disabled = !supported;
if (!supported) {
  $("saveChat").textContent = "Open ChatGPT, Claude or Grok to save a chat";
} else {
  const saved = state.chats.find((c) => core.canonicalUrl(c.url) === core.canonicalUrl(pageInfo.url));
  if (saved) $("saveChat").textContent = "✓ This chat is saved — update";
}
$("saveChat").onclick = () => {
  $("saveForm").hidden = false;
  const saved = state.chats.find((c) => core.canonicalUrl(c.url) === core.canonicalUrl(pageInfo.url));
  $("chatTitle").value = saved?.title || pageInfo.title || "";
  const sel = $("chatFolder");
  sel.textContent = "";
  sel.appendChild(h("option", { value: "", text: "Unfiled" }));
  for (const f of state.folders) sel.appendChild(h("option", { value: f.id, text: f.name }));
  sel.appendChild(h("option", { value: "__new", text: "＋ New folder…" }));
  sel.value = saved?.folderId || (typeof folderFilter === "string" ? folderFilter : "");
  $("saveMsg").textContent = core.PLATFORM_LABELS[pageInfo.platform] + " · " + pageInfo.url;
  $("chatTitle").focus();
};
$("chatFolder").onchange = () => {
  if ($("chatFolder").value !== "__new") return;
  const name = prompt("New folder name");
  if (!name || !name.trim()) { $("chatFolder").value = ""; return; }
  store.mutate((s) => core.createFolder(s, { name }, lic.isPro)).then(async (r) => {
    await refresh();
    $("saveChat").onclick();
    $("chatFolder").value = r.folder.id;
  }).catch((e) => {
    $("chatFolder").value = "";
    if (e?.name === "LimitError") upgradeModal(e); else toast(e.message);
  });
};
$("cancelSave").onclick = () => { $("saveForm").hidden = true; };
$("confirmSave").onclick = async () => {
  try {
    const folderId = $("chatFolder").value && $("chatFolder").value !== "__new" ? $("chatFolder").value : null;
    const title = $("chatTitle").value.trim() || pageInfo.title || core.PLATFORM_LABELS[pageInfo.platform] + " chat";
    const r = await store.mutate((s) => core.saveChat(s, { title, url: pageInfo.url, platform: pageInfo.platform, folderId }, lic.isPro));
    $("saveForm").hidden = true;
    await refresh();
    $("saveChat").textContent = "✓ This chat is saved — update";
    toast(r.updated ? "Saved chat updated" : "Chat saved");
  } catch (e) {
    if (e?.name === "LimitError") upgradeModal(e); else toast(e.message);
  }
};
$("chatTitle").addEventListener("keydown", (e) => { if (e.key === "Enter") $("confirmSave").click(); });

// ---------- Insert prompt ----------
async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch { return false; }
}
async function insertText(text) {
  if (activeTab?.id != null && supported) {
    try {
      const r = await chrome.tabs.sendMessage(activeTab.id, { type: "PS_INSERT", text });
      if (r?.inserted) { toast("Inserted into chat"); return; }
      toast("Prompt copied — paste it into the chat");
      return;
    } catch {}
  }
  toast((await copyText(text)) ? "Prompt copied — paste it into your chat" : "Couldn't copy");
}
function usePrompt(p) {
  const vars = core.extractVariables(p.body);
  if (!vars.length) return insertText(p.body);
  const inputs = vars.map((v) => {
    const i = h("input", { class: "input", type: "text", placeholder: v });
    i.dataset.var = v;
    return [h("label", { text: v }), i];
  });
  const o = overlay("Fill in: " + p.title, inputs.flat(), [
    h("button", { class: "btn", type: "button", text: "Cancel", onclick: closeOverlay }),
    h("button", { class: "btn primary", type: "button", text: "Insert", onclick: () => {
      const values = {};
      o.querySelectorAll("input[data-var]").forEach((i) => (values[i.dataset.var] = i.value));
      closeOverlay();
      insertText(core.fillVariables(p.body, values));
    } }),
  ]);
  o.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); o.querySelector(".btn.primary")?.click(); } });
}

// ---------- Search & list ----------
$("search").addEventListener("input", () => { query = $("search").value; renderList(); });
$("search").addEventListener("keydown", (e) => {
  if (e.key === "Enter") $("list").querySelector(".item-main")?.click();
  if (e.key === "Escape") { $("search").value = ""; query = ""; renderList(); }
});
document.querySelectorAll(".tab").forEach((t) => t.addEventListener("click", () => { view = t.dataset.view; render(); }));
$("openManager").onclick = () => openManager();
$("upgrade").onclick = () => upgradeModal();

function folderDot(fid) {
  const f = state.folders.find((x) => x.id === fid);
  return h("span", { class: "dot", style: "background:" + (f ? f.color : "#9a9486"), title: f ? f.name : "Unfiled" });
}

function render() {
  $("plan").textContent = lic.isPro ? (lic.plan === "pro_lifetime" ? "Pro · Lifetime" : "Pro") : "Free";
  $("plan").className = "plan" + (lic.isPro ? " pro" : "");
  const u = core.usage(state, lic.isPro);
  $("usage").textContent = lic.isPro ? `${u.folders} folders · ${u.items} saved` : `Free · ${u.folders}/${u.limits.folders} folders · ${u.items}/${u.limits.items} saved`;
  $("upgrade").hidden = lic.isPro;
  document.querySelectorAll(".tab").forEach((t) => t.classList.toggle("active", t.dataset.view === view));

  const chips = $("chips");
  chips.textContent = "";
  if (view !== "folders") {
    const chip = (label, val, color) => chips.appendChild(h("button", {
      class: "chip" + (folderFilter === val ? " active" : ""), type: "button", onclick: () => { folderFilter = val; render(); },
    }, [color ? h("span", { class: "dot", style: "background:" + color }) : null, label]));
    chip("All folders", undefined);
    for (const f of state.folders) chip(f.name, f.id, f.color);
    if (state.folders.length) chip("Unfiled", null);
  }
  renderList();
}

function renderList() {
  const list = $("list");
  list.textContent = "";
  if (view === "folders") {
    if (!state.folders.length) list.appendChild(h("div", { class: "empty", text: "No folders yet." }));
    for (const f of state.folders) {
      const n = state.chats.filter((c) => c.folderId === f.id).length + state.prompts.filter((p) => p.folderId === f.id).length;
      list.appendChild(h("div", { class: "item" }, [h("button", { class: "item-main", type: "button", onclick: () => { folderFilter = f.id; view = "all"; render(); } }, [
        h("div", { class: "item-title" }, [h("span", { class: "dot", style: "background:" + f.color }), f.name]),
        h("div", { class: "item-sub", text: n + (n === 1 ? " item" : " items") }),
      ])]));
    }
    list.appendChild(h("div", { class: "actions" }, [h("button", { class: "btn", type: "button", text: "Manage folders", onclick: () => openManager("folders") })]));
    return;
  }
  const inFolder = (it) => folderFilter === undefined || (it.folderId || null) === folderFilter;
  let results = core.search(state, query, { includeFolders: false }).filter((r) => inFolder(r.item));
  if (view === "chats") results = results.filter((r) => r.type === "chat");
  if (view === "prompts") results = results.filter((r) => r.type === "prompt");
  if (!results.length) {
    list.appendChild(h("div", { class: "empty", text: query ? "No matches." : "Nothing saved yet. Save this chat, or add reusable prompts in the manager (⤢)." }));
    return;
  }
  for (const r of results) {
    const it = r.item;
    let main, action;
    if (r.type === "chat") {
      main = h("button", { class: "item-main", type: "button", title: it.url, onclick: () => chrome.tabs.create({ url: it.url }) }, [
        h("div", { class: "item-title" }, [folderDot(it.folderId), it.title]),
        h("div", { class: "item-sub", text: core.PLATFORM_LABELS[it.platform] + " chat" }),
      ]);
      action = h("button", { class: "mini", type: "button", title: "Remove", text: "🗑", onclick: async () => { await store.mutate((s) => core.deleteChat(s, it.id)); refresh(); } });
    } else {
      main = h("button", { class: "item-main", type: "button", title: "Insert into chat", onclick: () => usePrompt(it) }, [
        h("div", { class: "item-title" }, [folderDot(it.folderId), (it.favorite ? "★ " : "") + it.title]),
        h("div", { class: "item-sub", text: it.body.replace(/\s+/g, " ").slice(0, 100) }),
      ]);
      action = h("button", { class: "mini", type: "button", title: "Copy", text: "⧉", onclick: async () => toast((await copyText(it.body)) ? "Copied" : "Copy failed") });
    }
    list.appendChild(h("div", { class: "item" }, [main, action]));
  }
}

render();
$("search").focus();
