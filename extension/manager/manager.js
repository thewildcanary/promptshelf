import * as core from "../lib/core.js";
import * as store from "../lib/storage.js";
import * as cfg from "../config.js";
import { verifyLicenseKey, licenseReasonMessage } from "../lib/license.js";

const $ = (id) => document.getElementById(id);
let state = await store.loadState();
let lic = await store.licenseStatus(state);
let view = "library";
let kind = "all";
let folderFilter = undefined;
let query = "";
let newFolderColor = core.FOLDER_COLORS[0];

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
let toastTimer;
function toast(msg, ms = 2600) {
  const t = $("toast");
  t.textContent = msg;
  t.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove("show"), ms);
}
function closeOverlay() { $("overlay").hidden = true; $("overlay").textContent = ""; }
function overlay(title, nodes, actions) {
  const o = $("overlay");
  o.textContent = "";
  const m = h("div", { class: "modal", role: "dialog", "aria-modal": "true" }, [h("h2", { text: title }), h("div", {}, nodes), h("div", { class: "actions" }, actions)]);
  o.appendChild(m);
  o.hidden = false;
  setTimeout(() => m.querySelector("input, textarea, select")?.focus(), 20);
  return m;
}
$("overlay").addEventListener("click", (e) => { if (e.target === $("overlay")) closeOverlay(); });
document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !$("overlay").hidden) closeOverlay(); });

function handleErr(e) {
  if (e?.name === "LimitError") upgradeModal(e); else toast(e?.message || "Something went wrong");
}

async function refresh() {
  state = await store.loadState();
  lic = await store.licenseStatus(state);
  render();
}
store.onStateChanged(() => refresh());

// ---------- Upgrade / license ----------
function checkoutLink(url, label) {
  if (cfg.isPlaceholderUrl(url)) return h("span", { class: "btn disabled", title: "Checkout opens at launch", text: label + " · coming at launch" });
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
    h("button", { class: "btn primary", type: "button", text: "Enter license key", onclick: () => { closeOverlay(); setView("settings"); } }),
  ]);
}

$("activateBtn").onclick = async () => {
  const key = $("licenseInput").value.trim();
  const r = await verifyLicenseKey(key);
  if (!r.ok) { $("licenseMsg").textContent = licenseReasonMessage(r.reason); return; }
  await store.mutate((s) => ({ ...s, license: key.replace(/\s+/g, "") }));
  $("licenseInput").value = "";
  $("licenseMsg").textContent = "";
  await refresh();
  toast("PromptShelf Pro activated. Thank you!");
};
$("removeLicense").onclick = async () => {
  if (!confirm("Remove the license from this browser? You can paste it again later.")) return;
  await store.mutate((s) => ({ ...s, license: null }));
  refresh();
};

// ---------- Navigation ----------
function setView(v) {
  view = v;
  document.querySelectorAll(".navbtn").forEach((b) => b.classList.toggle("active", b.dataset.view === v));
  for (const s of ["library", "folders", "backup", "settings"]) $("view-" + s).hidden = s !== v;
  history.replaceState(null, "", "#" + v);
  render();
}
document.querySelectorAll(".navbtn").forEach((b) => b.addEventListener("click", () => setView(b.dataset.view)));
document.querySelectorAll(".segbtn").forEach((b) => b.addEventListener("click", () => {
  kind = b.dataset.kind;
  document.querySelectorAll(".segbtn").forEach((x) => x.classList.toggle("active", x === b));
  renderLibrary();
}));
$("search").addEventListener("input", () => { query = $("search").value; renderLibrary(); });

// ---------- Library ----------
function folderSelect(value) {
  const sel = h("select", { class: "input" }, [h("option", { value: "", text: "Unfiled" })]);
  for (const f of state.folders) sel.appendChild(h("option", { value: f.id, text: f.name }));
  sel.value = value || "";
  return sel;
}

function promptEditor(p = null) {
  const title = h("input", { class: "input", type: "text", maxlength: "300", placeholder: "e.g. Blog post outline" });
  title.value = p?.title || "";
  const body = h("textarea", { class: "input", rows: "9", placeholder: "Write your prompt. Use {{variable}} for parts you fill in each time." });
  body.value = p?.body || "";
  const tags = h("input", { class: "input", type: "text", placeholder: "writing, marketing" });
  tags.value = (p?.tags || []).join(", ");
  const folder = folderSelect(p ? p.folderId : typeof folderFilter === "string" ? folderFilter : "");
  const fav = h("input", { type: "checkbox" });
  fav.checked = !!p?.favorite;
  const varNote = h("div", { class: "muted" });
  const updateVars = () => {
    const v = core.extractVariables(body.value);
    varNote.textContent = v.length ? "Variables: " + v.map((x) => "{{" + x + "}}").join(", ") : "Tip: add {{variable}} placeholders to fill in before inserting.";
  };
  body.addEventListener("input", updateVars);
  updateVars();
  overlay(p ? "Edit prompt" : "New prompt", [
    h("label", { text: "Title" }), title,
    h("label", { text: "Prompt" }), body, varNote,
    h("label", { text: "Tags (comma separated)" }), tags,
    h("label", { text: "Folder" }), folder,
    h("label", {}, [fav, " Favorite"]),
  ], [
    h("button", { class: "btn", type: "button", text: "Cancel", onclick: closeOverlay }),
    h("button", { class: "btn primary", type: "button", text: "Save", onclick: async () => {
      try {
        if (p) await store.mutate((s) => core.updatePrompt(s, p.id, { title: title.value, body: body.value, tags: tags.value, folderId: folder.value || null, favorite: fav.checked }));
        else await store.mutate((s) => core.createPrompt(s, { title: title.value, body: body.value, tags: tags.value, folderId: folder.value || null, favorite: fav.checked }, lic.isPro));
        closeOverlay();
        await refresh();
        toast(p ? "Prompt updated" : "Prompt saved");
      } catch (e) { handleErr(e); }
    } }),
  ]);
}
$("newPrompt").onclick = () => promptEditor();

function chatEditor(c) {
  const title = h("input", { class: "input", type: "text", maxlength: "300" });
  title.value = c.title;
  const folder = folderSelect(c.folderId);
  overlay("Edit saved chat", [h("label", { text: "Title" }), title, h("label", { text: "Folder" }), folder, h("p", { class: "muted", text: c.url })], [
    h("button", { class: "btn", type: "button", text: "Cancel", onclick: closeOverlay }),
    h("button", { class: "btn primary", type: "button", text: "Save", onclick: async () => {
      try {
        await store.mutate((s) => core.updateChat(s, c.id, { title: title.value, folderId: folder.value || null }));
        closeOverlay(); refresh();
      } catch (e) { handleErr(e); }
    } }),
  ]);
}

async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch { return false; }
}

function bodyPreview(body) {
  const frag = document.createDocumentFragment();
  const re = /\{\{\s*([^{}\n]{1,60}?)\s*\}\}/g;
  let last = 0;
  for (const m of body.matchAll(re)) {
    frag.appendChild(document.createTextNode(body.slice(last, m.index)));
    frag.appendChild(h("span", { class: "var", text: m[0] }));
    last = m.index + m[0].length;
  }
  frag.appendChild(document.createTextNode(body.slice(last)));
  return frag;
}

function folderColor(fid) {
  return state.folders.find((f) => f.id === fid)?.color || "#d8d2c2";
}
function folderName(fid) {
  return state.folders.find((f) => f.id === fid)?.name || "Unfiled";
}

function renderLibrary() {
  const cards = $("cards");
  cards.textContent = "";
  $("filterNote").textContent = folderFilter === undefined ? "" : "Showing folder: " + (folderFilter === null ? "Unfiled" : folderName(folderFilter));
  const inFolder = (it) => folderFilter === undefined || (it.folderId || null) === folderFilter;
  let results = core.search(state, query, { includeFolders: false }).filter((r) => inFolder(r.item));
  if (kind === "prompts") results = results.filter((r) => r.type === "prompt");
  if (kind === "chats") results = results.filter((r) => r.type === "chat");
  if (kind === "favorites") results = results.filter((r) => r.type === "prompt" && r.item.favorite);
  if (!results.length) {
    cards.appendChild(h("div", { class: "empty", text: query ? "No matches." : "Nothing here yet. Click “＋ New prompt” to add a reusable prompt, or save chats from ChatGPT, Claude or Grok." }));
    return;
  }
  for (const r of results) {
    const it = r.item;
    const card = h("div", { class: "card", style: "border-top-color:" + folderColor(it.folderId) });
    if (r.type === "prompt") {
      card.append(
        h("div", { class: "card-head" }, [
          h("div", { class: "card-title", text: it.title }),
          h("button", { class: "star" + (it.favorite ? " on" : ""), type: "button", title: it.favorite ? "Unfavorite" : "Favorite", text: it.favorite ? "★" : "☆", onclick: async () => { await store.mutate((s) => core.toggleFavorite(s, it.id)); refresh(); } }),
        ]),
        h("div", { class: "card-body" }, [bodyPreview(it.body)]),
        h("div", { class: "card-meta" }, [h("span", { class: "badge", text: "Prompt" }), h("span", { class: "badge", text: folderName(it.folderId) }), ...it.tags.map((t) => h("span", { class: "tag", text: "#" + t }))]),
        h("div", { class: "card-actions" }, [
          h("button", { class: "btn small primary", type: "button", text: "Copy", onclick: async () => toast((await copyText(it.body)) ? "Prompt copied" : "Copy failed") }),
          h("button", { class: "btn small", type: "button", text: "Edit", onclick: () => promptEditor(it) }),
          h("button", { class: "btn small danger", type: "button", text: "Delete", onclick: async () => { if (confirm("Delete this prompt?")) { await store.mutate((s) => core.deletePrompt(s, it.id)); refresh(); } } }),
        ])
      );
    } else {
      card.append(
        h("div", { class: "card-head" }, [h("div", { class: "card-title", text: it.title })]),
        h("div", { class: "card-body", text: it.url }),
        h("div", { class: "card-meta" }, [h("span", { class: "badge", text: core.PLATFORM_LABELS[it.platform] + " chat" }), h("span", { class: "badge", text: folderName(it.folderId) })]),
        h("div", { class: "card-actions" }, [
          h("button", { class: "btn small primary", type: "button", text: "Open", onclick: () => window.open(it.url, "_blank", "noopener") }),
          h("button", { class: "btn small", type: "button", text: "Edit", onclick: () => chatEditor(it) }),
          h("button", { class: "btn small danger", type: "button", text: "Remove", onclick: async () => { if (confirm("Remove this saved chat?")) { await store.mutate((s) => core.deleteChat(s, it.id)); refresh(); } } }),
        ])
      );
    }
    cards.appendChild(card);
  }
}

// ---------- Folders ----------
function renderSideFolders() {
  const box = $("sideFolders");
  box.textContent = "";
  const mk = (label, val, color, count) => h("button", {
    class: "sidefolder" + (view === "library" && folderFilter === val ? " active" : ""), type: "button",
    onclick: () => { folderFilter = val; setView("library"); },
  }, [h("span", { class: "dot", style: "background:" + color }), h("span", { text: label, style: "flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap" }), h("span", { class: "muted", text: String(count) })]);
  box.appendChild(mk("All items", undefined, "#9a937f", core.itemCount(state)));
  for (const f of state.folders) {
    const n = state.chats.filter((c) => c.folderId === f.id).length + state.prompts.filter((p) => p.folderId === f.id).length;
    box.appendChild(mk(f.name, f.id, f.color, n));
  }
  box.appendChild(mk("Unfiled", null, "#6b6557", state.chats.filter((c) => !c.folderId).length + state.prompts.filter((p) => !p.folderId).length));
}

function renderFolderColors() {
  const box = $("folderColors");
  box.textContent = "";
  for (const c of core.FOLDER_COLORS) {
    box.appendChild(h("button", { class: "swatch" + (c === newFolderColor ? " active" : ""), type: "button", style: "background:" + c, title: c, "aria-label": "Color " + c, onclick: () => { newFolderColor = c; renderFolderColors(); } }));
  }
}
$("folderForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  try {
    await store.mutate((s) => core.createFolder(s, { name: $("folderName").value, color: newFolderColor }, lic.isPro));
    $("folderName").value = "";
    await refresh();
    toast("Folder created");
  } catch (err) { handleErr(err); }
});

function renderFolders() {
  renderFolderColors();
  const list = $("folderList");
  list.textContent = "";
  if (!state.folders.length) list.appendChild(h("div", { class: "empty", text: "No folders yet. Create one above." }));
  state.folders.forEach((f, i) => {
    const n = state.chats.filter((c) => c.folderId === f.id).length + state.prompts.filter((p) => p.folderId === f.id).length;
    const swatches = h("div", { class: "colors" }, core.FOLDER_COLORS.map((c) => h("button", {
      class: "swatch" + (c.toLowerCase() === f.color.toLowerCase() ? " active" : ""), type: "button", style: "background:" + c + ";width:16px;height:16px", title: "Color " + c,
      onclick: async () => { await store.mutate((s) => core.setFolderColor(s, f.id, c)); refresh(); },
    })));
    list.appendChild(h("div", { class: "folder-row" }, [
      h("span", { class: "dot", style: "background:" + f.color + ";width:14px;height:14px" }),
      h("span", { class: "name", text: f.name }),
      h("span", { class: "muted", text: n + (n === 1 ? " item" : " items") }),
      swatches,
      h("button", { class: "btn small", type: "button", text: "↑", title: "Move up", disabled: i === 0 ? "" : null, onclick: async () => { await store.mutate((s) => core.moveFolder(s, f.id, i - 1)); refresh(); } }),
      h("button", { class: "btn small", type: "button", text: "↓", title: "Move down", disabled: i === state.folders.length - 1 ? "" : null, onclick: async () => { await store.mutate((s) => core.moveFolder(s, f.id, i + 1)); refresh(); } }),
      h("button", { class: "btn small", type: "button", text: "Rename", onclick: async () => {
        const name = prompt("Rename folder", f.name);
        if (name == null) return;
        try { await store.mutate((s) => core.renameFolder(s, f.id, name)); refresh(); } catch (e) { handleErr(e); }
      } }),
      h("button", { class: "btn small danger", type: "button", text: "Delete", onclick: async () => {
        if (!confirm(`Delete folder “${f.name}”? Its ${n} item(s) will move to Unfiled.`)) return;
        if (folderFilter === f.id) folderFilter = undefined;
        await store.mutate((s) => core.deleteFolder(s, f.id));
        refresh();
      } }),
    ]));
  });
}

// ---------- Backup ----------
$("exportBtn").onclick = () => {
  const blob = new Blob([core.exportJSON(state)], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = "promptshelf-backup-" + new Date().toISOString().slice(0, 10) + ".json";
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  toast("Backup exported");
};
$("importBtn").onclick = async () => {
  const file = $("importFile").files[0];
  if (!file) { $("importMsg").textContent = "Choose a JSON backup file first."; return; }
  const mode = document.querySelector('input[name="importMode"]:checked').value;
  if (mode === "replace" && !confirm("Replace your current library with this backup? Export a backup first if unsure.")) return;
  try {
    const text = await file.text();
    const r = await store.mutate((s) => core.importJSON(s, text, mode));
    $("importMsg").textContent = `Imported ${r.added.folders} folder(s), ${r.added.chats} chat(s), ${r.added.prompts} prompt(s).`;
    await refresh();
  } catch (e) { $("importMsg").textContent = e.message; }
};

// ---------- Settings ----------
$("drawerToggle").onchange = async () => {
  const on = $("drawerToggle").checked;
  await store.mutate((s) => ({ ...s, settings: { ...s.settings, drawerEnabled: on } }));
};
$("wipeBtn").onclick = async () => {
  if (!confirm("Delete ALL folders, saved chats and prompts? This can't be undone.")) return;
  await store.mutate((s) => ({ ...core.emptyState(), license: s.license, settings: s.settings }));
  refresh();
  toast("All data deleted");
};

function renderSettings() {
  $("drawerToggle").checked = state.settings.drawerEnabled;
  if (lic.isPro) {
    $("planTitle").textContent = lic.plan === "pro_lifetime" ? "PromptShelf Pro · Lifetime" : "PromptShelf Pro · Monthly";
    $("planDetail").textContent = lic.exp ? "Renews / expires " + new Date(lic.exp * 1000).toLocaleDateString() + ". Unlimited folders and saves." : "Unlimited folders and saves.";
    $("upgradeBox").hidden = true;
    $("proBox").hidden = false;
  } else {
    const u = core.usage(state, false);
    $("planTitle").textContent = "Free plan";
    $("planDetail").textContent = `${u.folders} of ${u.limits.folders} folders and ${u.items} of ${u.limits.items} saved chats & prompts used.` +
      (lic.reason === "expired" ? " Your Pro license has expired." : "") + " Pro (" + cfg.PRICES.monthly + " or " + cfg.PRICES.lifetime + ") removes the limits.";
    $("planMonthlyTerms").textContent = cfg.MONTHLY_TERMS;
    $("planTerms").textContent = cfg.REFUND_NOTICE + " " + cfg.OFFLINE_KEY_NOTICE;
    $("upgradeBox").hidden = false;
    $("proBox").hidden = true;
    const links = $("checkoutLinks");
    links.textContent = "";
    links.append(checkoutLink(cfg.PRO_MONTHLY_CHECKOUT_URL, "Pro " + cfg.PRICES.monthly), checkoutLink(cfg.PRO_LIFETIME_CHECKOUT_URL, "Lifetime " + cfg.PRICES.lifetime));
    if (cfg.LICENSE_CLAIM_URL_TEMPLATE) { $("claimLink").hidden = false; $("claimLink").href = cfg.LICENSE_CLAIM_URL_TEMPLATE; }
  }
}

function render() {
  renderSideFolders();
  const u = core.usage(state, lic.isPro);
  $("sideUsage").textContent = lic.isPro ? `Pro · ${u.folders} folders · ${u.items} saved` : `Free · ${u.folders}/${u.limits.folders} folders · ${u.items}/${u.limits.items} saved`;
  if (view === "library") renderLibrary();
  if (view === "folders") renderFolders();
  if (view === "settings") renderSettings();
}

const initial = (location.hash || "").replace("#", "");
setView(["library", "folders", "backup", "settings"].includes(initial) ? initial : "library");
