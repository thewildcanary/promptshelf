// PromptShelf core data logic. Pure functions over a plain state object,
// so the same code runs in the extension and in Node tests.

import { FREE_LIMITS } from "../config.js";

export const SCHEMA_VERSION = 1;
export const FOLDER_COLORS = ["#F2C230", "#E8622C", "#D6336C", "#7048E8", "#1C7ED6", "#0CA678", "#66A80F", "#868E96"];
export const PLATFORMS = ["chatgpt", "claude", "grok", "other"];

export class LimitError extends Error {
  constructor(kind, message) {
    super(message);
    this.name = "LimitError";
    this.kind = kind; // "folders" | "items"
  }
}

export function uid(prefix = "id") {
  const r = crypto.getRandomValues(new Uint8Array(8));
  return prefix + "_" + Array.from(r, (b) => b.toString(16).padStart(2, "0")).join("");
}

export function emptyState() {
  return { schema: SCHEMA_VERSION, folders: [], chats: [], prompts: [], license: null, settings: { drawerEnabled: true } };
}

const str = (v, max = 20000) => (typeof v === "string" ? v.slice(0, max) : "");
const num = (v, d = 0) => (typeof v === "number" && Number.isFinite(v) ? v : d);

export function normalizeTags(tags) {
  const list = Array.isArray(tags) ? tags : typeof tags === "string" ? tags.split(",") : [];
  const out = [];
  for (const t of list) {
    const s = str(t, 40).trim().replace(/^#/, "");
    if (s && !out.some((x) => x.toLowerCase() === s.toLowerCase())) out.push(s);
  }
  return out.slice(0, 20);
}

/** Coerce arbitrary (imported / stored) data into a valid state. Drops junk, never throws. */
export function normalizeState(raw) {
  const s = emptyState();
  if (!raw || typeof raw !== "object") return s;
  const folderIds = new Set();
  if (Array.isArray(raw.folders)) {
    raw.folders.forEach((f, i) => {
      if (!f || typeof f !== "object") return;
      const id = str(f.id, 64) || uid("f");
      if (folderIds.has(id)) return;
      folderIds.add(id);
      s.folders.push({
        id,
        name: str(f.name, 80).trim() || "Untitled folder",
        color: /^#[0-9a-fA-F]{6}$/.test(f.color) ? f.color : FOLDER_COLORS[i % FOLDER_COLORS.length],
        order: num(f.order, i),
        createdAt: num(f.createdAt, Date.now()),
      });
    });
  }
  s.folders.sort((a, b) => a.order - b.order);
  s.folders.forEach((f, i) => (f.order = i));
  const fid = (v) => (typeof v === "string" && folderIds.has(v) ? v : null);

  const ids = new Set();
  if (Array.isArray(raw.chats)) {
    for (const c of raw.chats) {
      if (!c || typeof c !== "object") continue;
      const url = str(c.url, 2000).trim();
      if (!/^https:\/\//i.test(url)) continue;
      const id = str(c.id, 64) || uid("c");
      if (ids.has(id)) continue;
      ids.add(id);
      s.chats.push({
        id,
        folderId: fid(c.folderId),
        title: str(c.title, 300).trim() || url,
        url,
        platform: PLATFORMS.includes(c.platform) ? c.platform : detectPlatform(url),
        createdAt: num(c.createdAt, Date.now()),
        updatedAt: num(c.updatedAt, num(c.createdAt, Date.now())),
      });
    }
  }
  if (Array.isArray(raw.prompts)) {
    for (const p of raw.prompts) {
      if (!p || typeof p !== "object") continue;
      const body = str(p.body, 50000);
      if (!body.trim()) continue;
      const id = str(p.id, 64) || uid("p");
      if (ids.has(id)) continue;
      ids.add(id);
      s.prompts.push({
        id,
        folderId: fid(p.folderId),
        title: str(p.title, 300).trim() || body.trim().slice(0, 60),
        body,
        tags: normalizeTags(p.tags),
        favorite: !!p.favorite,
        uses: num(p.uses, 0),
        createdAt: num(p.createdAt, Date.now()),
        updatedAt: num(p.updatedAt, num(p.createdAt, Date.now())),
      });
    }
  }
  if (typeof raw.license === "string" && raw.license.length < 4096) s.license = raw.license;
  else if (raw.license && typeof raw.license.key === "string") s.license = raw.license.key;
  if (raw.settings && typeof raw.settings === "object") {
    s.settings.drawerEnabled = raw.settings.drawerEnabled !== false;
  }
  return s;
}

export function detectPlatform(url) {
  let host = "", path = "";
  try {
    const u = new URL(url);
    host = u.hostname.toLowerCase();
    path = u.pathname.toLowerCase();
  } catch {
    return "other";
  }
  if (host === "chatgpt.com" || host.endsWith(".chatgpt.com") || host === "chat.openai.com") return "chatgpt";
  if (host === "claude.ai" || host.endsWith(".claude.ai")) return "claude";
  if (host === "grok.com" || host.endsWith(".grok.com")) return "grok";
  if ((host === "x.com" || host === "twitter.com") && path.startsWith("/i/grok")) return "grok";
  return "other";
}

export const PLATFORM_LABELS = { chatgpt: "ChatGPT", claude: "Claude", grok: "Grok", other: "Web" };

/** Clean a browser tab title into a chat title. */
export function cleanTitle(title, platform) {
  let t = str(title, 300).trim();
  t = t.replace(/^\(\d+\)\s*/, "");
  const suffixes = {
    chatgpt: [/\s*[|\-–—]\s*ChatGPT\s*$/i],
    claude: [/\s*[|\-–—]\s*Claude\s*$/i],
    grok: [/\s*[|\/\-–—]\s*(Grok|X)\s*$/i],
  };
  for (const re of suffixes[platform] || []) t = t.replace(re, "");
  if (/^(chatgpt|claude|grok|x)$/i.test(t) || !t) return "";
  return t.trim();
}

/** Normalize a chat URL for duplicate detection (strip query/hash/trailing slash). */
export function canonicalUrl(url) {
  try {
    const u = new URL(url);
    return (u.origin + u.pathname).replace(/\/+$/, "").toLowerCase();
  } catch {
    return String(url || "");
  }
}

export function itemCount(state) {
  return state.chats.length + state.prompts.length;
}

export function usage(state, isPro) {
  return {
    folders: state.folders.length,
    items: itemCount(state),
    limits: isPro ? null : { ...FREE_LIMITS },
    isPro: !!isPro,
  };
}

function assertFolderRoom(state, isPro) {
  if (!isPro && state.folders.length >= FREE_LIMITS.folders) {
    throw new LimitError("folders", `The free plan includes ${FREE_LIMITS.folders} folders. Upgrade to Pro for unlimited folders.`);
  }
}
function assertItemRoom(state, isPro) {
  if (!isPro && itemCount(state) >= FREE_LIMITS.items) {
    throw new LimitError("items", `The free plan includes ${FREE_LIMITS.items} saved chats and prompts. Upgrade to Pro for unlimited saves.`);
  }
}

function clone(state) {
  return JSON.parse(JSON.stringify(state));
}

function requireFolder(state, folderId) {
  if (folderId == null || folderId === "") return null;
  if (!state.folders.some((f) => f.id === folderId)) throw new Error("Folder not found");
  return folderId;
}

// ---------- Folders ----------
export function createFolder(state, { name, color } = {}, isPro = false) {
  const n = str(name, 80).trim();
  if (!n) throw new Error("Folder name is required");
  assertFolderRoom(state, isPro);
  const s = clone(state);
  const folder = {
    id: uid("f"),
    name: n,
    color: /^#[0-9a-fA-F]{6}$/.test(color) ? color : FOLDER_COLORS[s.folders.length % FOLDER_COLORS.length],
    order: s.folders.length,
    createdAt: Date.now(),
  };
  s.folders.push(folder);
  return { state: s, folder };
}

export function renameFolder(state, id, name) {
  const n = str(name, 80).trim();
  if (!n) throw new Error("Folder name is required");
  const s = clone(state);
  const f = s.folders.find((x) => x.id === id);
  if (!f) throw new Error("Folder not found");
  f.name = n;
  return s;
}

export function setFolderColor(state, id, color) {
  if (!/^#[0-9a-fA-F]{6}$/.test(color)) throw new Error("Invalid color");
  const s = clone(state);
  const f = s.folders.find((x) => x.id === id);
  if (!f) throw new Error("Folder not found");
  f.color = color;
  return s;
}

/** Move folder to a new index (0-based) among folders. */
export function moveFolder(state, id, toIndex) {
  const s = clone(state);
  const from = s.folders.findIndex((x) => x.id === id);
  if (from < 0) throw new Error("Folder not found");
  const [f] = s.folders.splice(from, 1);
  const idx = Math.max(0, Math.min(s.folders.length, toIndex | 0));
  s.folders.splice(idx, 0, f);
  s.folders.forEach((x, i) => (x.order = i));
  return s;
}

/** Delete a folder. Its chats/prompts are kept and moved to "Unfiled" (never silently deleted). */
export function deleteFolder(state, id) {
  const s = clone(state);
  if (!s.folders.some((x) => x.id === id)) throw new Error("Folder not found");
  s.folders = s.folders.filter((x) => x.id !== id);
  s.folders.forEach((x, i) => (x.order = i));
  for (const c of s.chats) if (c.folderId === id) c.folderId = null;
  for (const p of s.prompts) if (p.folderId === id) p.folderId = null;
  return s;
}

// ---------- Chats ----------
/** Save (bookmark) a chat. If the same chat URL is already saved, update it instead (no limit hit). */
export function saveChat(state, { title, url, platform, folderId } = {}, isPro = false) {
  const u = str(url, 2000).trim();
  if (!/^https:\/\//i.test(u)) throw new Error("Only https:// chat links can be saved");
  const plat = PLATFORMS.includes(platform) && platform !== "other" ? platform : detectPlatform(u);
  const fid = requireFolder(state, folderId);
  const existing = state.chats.find((c) => canonicalUrl(c.url) === canonicalUrl(u));
  const s = clone(state);
  if (existing) {
    const c = s.chats.find((x) => x.id === existing.id);
    if (str(title, 300).trim()) c.title = str(title, 300).trim();
    c.url = u;
    c.platform = plat;
    if (folderId !== undefined) c.folderId = fid;
    c.updatedAt = Date.now();
    return { state: s, chat: c, updated: true };
  }
  assertItemRoom(state, isPro);
  const now = Date.now();
  const chat = { id: uid("c"), folderId: fid, title: str(title, 300).trim() || cleanTitle("", plat) || u, url: u, platform: plat, createdAt: now, updatedAt: now };
  s.chats.push(chat);
  return { state: s, chat, updated: false };
}

export function updateChat(state, id, patch = {}) {
  const s = clone(state);
  const c = s.chats.find((x) => x.id === id);
  if (!c) throw new Error("Chat not found");
  if (patch.title !== undefined) c.title = str(patch.title, 300).trim() || c.title;
  if (patch.folderId !== undefined) c.folderId = requireFolder(state, patch.folderId);
  c.updatedAt = Date.now();
  return s;
}

export function deleteChat(state, id) {
  const s = clone(state);
  s.chats = s.chats.filter((x) => x.id !== id);
  return s;
}

// ---------- Prompts ----------
export function createPrompt(state, { title, body, tags, folderId, favorite } = {}, isPro = false) {
  const b = str(body, 50000);
  if (!b.trim()) throw new Error("Prompt text is required");
  const fid = requireFolder(state, folderId);
  assertItemRoom(state, isPro);
  const s = clone(state);
  const now = Date.now();
  const prompt = {
    id: uid("p"),
    folderId: fid,
    title: str(title, 300).trim() || b.trim().split("\n")[0].slice(0, 60),
    body: b,
    tags: normalizeTags(tags),
    favorite: !!favorite,
    uses: 0,
    createdAt: now,
    updatedAt: now,
  };
  s.prompts.push(prompt);
  return { state: s, prompt };
}

export function updatePrompt(state, id, patch = {}) {
  const s = clone(state);
  const p = s.prompts.find((x) => x.id === id);
  if (!p) throw new Error("Prompt not found");
  if (patch.body !== undefined) {
    const b = str(patch.body, 50000);
    if (!b.trim()) throw new Error("Prompt text is required");
    p.body = b;
  }
  if (patch.title !== undefined) p.title = str(patch.title, 300).trim() || p.title;
  if (patch.tags !== undefined) p.tags = normalizeTags(patch.tags);
  if (patch.favorite !== undefined) p.favorite = !!patch.favorite;
  if (patch.folderId !== undefined) p.folderId = requireFolder(state, patch.folderId);
  p.updatedAt = Date.now();
  return s;
}

export function toggleFavorite(state, id) {
  const p = state.prompts.find((x) => x.id === id);
  if (!p) throw new Error("Prompt not found");
  return updatePrompt(state, id, { favorite: !p.favorite });
}

export function deletePrompt(state, id) {
  const s = clone(state);
  s.prompts = s.prompts.filter((x) => x.id !== id);
  return s;
}

export function recordUse(state, id) {
  const s = clone(state);
  const p = s.prompts.find((x) => x.id === id);
  if (p) p.uses = (p.uses || 0) + 1;
  return s;
}

// ---------- Variables ----------
const VAR_RE = /\{\{\s*([^{}\n]{1,60}?)\s*\}\}/g;

/** Unique {{variable}} names in order of appearance. */
export function extractVariables(body) {
  const out = [];
  for (const m of String(body || "").matchAll(VAR_RE)) {
    if (!out.includes(m[1])) out.push(m[1]);
  }
  return out;
}

/** Replace {{name}} with values[name]; unknown variables are left as-is. */
export function fillVariables(body, values = {}) {
  return String(body || "").replace(VAR_RE, (whole, name) =>
    Object.prototype.hasOwnProperty.call(values, name) && values[name] != null ? String(values[name]) : whole
  );
}

// ---------- Search ----------
export function normalizeText(s) {
  return String(s || "")
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "");
}

function isSubsequence(needle, hay) {
  let i = 0;
  for (let j = 0; j < hay.length && i < needle.length; j++) if (hay[j] === needle[i]) i++;
  return i === needle.length;
}

/** Score one token against a field. 0 = no match. */
function tokenScore(token, field, weight) {
  if (!field) return 0;
  const idx = field.indexOf(token);
  if (idx === 0) return 100 * weight;
  if (idx > 0) return (field[idx - 1] === " " ? 85 : 70) * weight;
  if (token.length >= 3 && isSubsequence(token, field)) return 30 * weight;
  return 0;
}

/**
 * Instant search across folders, saved chats and prompts (titles, bodies, tags, URLs, folder names, platforms).
 * Every query token must match something. Returns ranked results: {type, id, item, score}.
 */
export function search(state, query, opts = {}) {
  const q = normalizeText(query).trim();
  const tokens = q.split(/\s+/).filter(Boolean);
  const folderName = (id) => state.folders.find((f) => f.id === id)?.name || "";
  const results = [];

  const consider = (type, item, fields) => {
    let score = 0;
    for (const t of tokens) {
      let best = 0;
      for (const [text, weight] of fields) best = Math.max(best, tokenScore(t, normalizeText(text), weight));
      if (best === 0) return;
      score += best;
    }
    results.push({ type, id: item.id, item, score });
  };

  if (opts.includeFolders !== false) {
    for (const f of state.folders) if (tokens.length) consider("folder", f, [[f.name, 1.2]]);
  }
  for (const c of state.chats) {
    if (!tokens.length) results.push({ type: "chat", id: c.id, item: c, score: c.updatedAt / 1e13 });
    else consider("chat", c, [[c.title, 1.2], [folderName(c.folderId), 0.8], [PLATFORM_LABELS[c.platform], 0.7], [c.url, 0.4]]);
  }
  for (const p of state.prompts) {
    const favBoost = p.favorite ? 8 : 0;
    if (!tokens.length) results.push({ type: "prompt", id: p.id, item: p, score: (p.favorite ? 1 : 0) + p.updatedAt / 1e13 });
    else {
      const before = results.length;
      consider("prompt", p, [[p.title, 1.2], [p.tags.join(" "), 1.0], [folderName(p.folderId), 0.8], [p.body, 0.5]]);
      if (results.length > before) results[results.length - 1].score += favBoost;
    }
  }
  results.sort((a, b) => b.score - a.score);
  return opts.limit ? results.slice(0, opts.limit) : results;
}

// ---------- Import / export ----------
export function exportJSON(state) {
  return JSON.stringify(
    {
      app: "PromptShelf",
      schema: SCHEMA_VERSION,
      exportedAt: new Date().toISOString(),
      folders: state.folders,
      chats: state.chats,
      prompts: state.prompts,
    },
    null,
    2
  );
}

/**
 * Import a backup. mode "merge" (default) adds new folders/items and skips duplicates;
 * mode "replace" swaps everything (license is always kept from the current state).
 * Items beyond free limits are still imported (data is never destroyed); the limits
 * only block NEW saves afterwards.
 */
export function importJSON(state, text, mode = "merge") {
  let data;
  try {
    data = typeof text === "string" ? JSON.parse(text) : text;
  } catch {
    throw new Error("That file isn't valid JSON.");
  }
  if (!data || typeof data !== "object" || !(Array.isArray(data.folders) || Array.isArray(data.prompts) || Array.isArray(data.chats))) {
    throw new Error("That file isn't a PromptShelf backup.");
  }
  const incoming = normalizeState(data);
  if (mode === "replace") {
    const s = clone(incoming);
    s.license = state.license;
    s.settings = { ...state.settings };
    return { state: s, added: { folders: s.folders.length, chats: s.chats.length, prompts: s.prompts.length } };
  }
  const s = clone(state);
  const folderMap = new Map();
  let addedFolders = 0;
  for (const f of incoming.folders) {
    const same = s.folders.find((x) => x.id === f.id || x.name.toLowerCase() === f.name.toLowerCase());
    if (same) {
      folderMap.set(f.id, same.id);
    } else {
      const nf = { ...f, order: s.folders.length };
      s.folders.push(nf);
      folderMap.set(f.id, nf.id);
      addedFolders++;
    }
  }
  const remap = (fid) => (fid && folderMap.has(fid) ? folderMap.get(fid) : null);
  let addedChats = 0, addedPrompts = 0;
  for (const c of incoming.chats) {
    if (s.chats.some((x) => x.id === c.id || canonicalUrl(x.url) === canonicalUrl(c.url))) continue;
    s.chats.push({ ...c, folderId: remap(c.folderId) });
    addedChats++;
  }
  for (const p of incoming.prompts) {
    if (s.prompts.some((x) => x.id === p.id || (x.title === p.title && x.body === p.body))) continue;
    s.prompts.push({ ...p, folderId: remap(p.folderId) });
    addedPrompts++;
  }
  return { state: s, added: { folders: addedFolders, chats: addedChats, prompts: addedPrompts } };
}
