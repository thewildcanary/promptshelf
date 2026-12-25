import { test } from "node:test";
import assert from "node:assert/strict";
import * as core from "../extension/lib/core.js";
import { verifyLicenseKey, b64urlEncode } from "../extension/lib/license.js";

const pro = true;

function withFolders(n, isPro = true) {
  let s = core.emptyState();
  for (let i = 0; i < n; i++) s = core.createFolder(s, { name: "Folder " + (i + 1) }, isPro).state;
  return s;
}

// ---------- Folders ----------
test("folder CRUD: create, rename, color, reorder, delete keeps items", () => {
  let s = withFolders(3);
  assert.deepEqual(s.folders.map((f) => f.name), ["Folder 1", "Folder 2", "Folder 3"]);
  const [a, b, c] = s.folders;
  s = core.renameFolder(s, a.id, "Work");
  assert.equal(s.folders[0].name, "Work");
  s = core.setFolderColor(s, a.id, "#1C7ED6");
  assert.equal(s.folders[0].color, "#1C7ED6");
  assert.throws(() => core.setFolderColor(s, a.id, "red"));
  s = core.moveFolder(s, c.id, 0);
  assert.deepEqual(s.folders.map((f) => f.name), ["Folder 3", "Work", "Folder 2"]);
  assert.deepEqual(s.folders.map((f) => f.order), [0, 1, 2]);
  s = core.moveFolder(s, c.id, 99);
  assert.equal(s.folders.at(-1).id, c.id);
  s = core.createPrompt(s, { body: "hello", folderId: b.id }, pro).state;
  s = core.saveChat(s, { url: "https://chatgpt.com/c/abc", title: "Chat", folderId: b.id }, pro).state;
  s = core.deleteFolder(s, b.id);
  assert.equal(s.folders.length, 2);
  assert.equal(s.prompts[0].folderId, null);
  assert.equal(s.chats[0].folderId, null);
  assert.throws(() => core.createFolder(s, { name: "  " }, pro));
});

// ---------- Prompts & chats ----------
test("prompt CRUD: create, edit, tags, favorite, delete", () => {
  let s = core.emptyState();
  const r = core.createPrompt(s, { title: "Outline", body: "Write an outline about {{topic}}", tags: "writing, #Blog, writing" });
  s = r.state;
  assert.deepEqual(r.prompt.tags, ["writing", "Blog"]);
  s = core.updatePrompt(s, r.prompt.id, { title: "Outline v2", body: "New body", tags: ["a"] });
  assert.equal(s.prompts[0].title, "Outline v2");
  assert.deepEqual(s.prompts[0].tags, ["a"]);
  s = core.toggleFavorite(s, r.prompt.id);
  assert.equal(s.prompts[0].favorite, true);
  s = core.toggleFavorite(s, r.prompt.id);
  assert.equal(s.prompts[0].favorite, false);
  assert.throws(() => core.updatePrompt(s, r.prompt.id, { body: "   " }));
  assert.throws(() => core.createPrompt(s, { body: "" }));
  assert.throws(() => core.createPrompt(s, { body: "x", folderId: "nope" }));
  s = core.deletePrompt(s, r.prompt.id);
  assert.equal(s.prompts.length, 0);
});

test("saving chats detects platform and updates duplicates instead of re-adding", () => {
  let s = core.emptyState();
  s = core.saveChat(s, { url: "https://claude.ai/chat/123", title: "Claude chat" }).state;
  assert.equal(s.chats[0].platform, "claude");
  const r = core.saveChat(s, { url: "https://claude.ai/chat/123?x=1", title: "Renamed" });
  assert.equal(r.updated, true);
  assert.equal(r.state.chats.length, 1);
  assert.equal(r.state.chats[0].title, "Renamed");
  assert.throws(() => core.saveChat(s, { url: "javascript:alert(1)" }));
  assert.equal(core.detectPlatform("https://chatgpt.com/c/1"), "chatgpt");
  assert.equal(core.detectPlatform("https://chat.openai.com/c/1"), "chatgpt");
  assert.equal(core.detectPlatform("https://grok.com/chat/1"), "grok");
  assert.equal(core.detectPlatform("https://x.com/i/grok?conversation=1"), "grok");
  assert.equal(core.detectPlatform("https://x.com/home"), "other");
  assert.equal(core.cleanTitle("(2) Marketing plan | ChatGPT", "chatgpt"), "Marketing plan");
  assert.equal(core.cleanTitle("Trip ideas - Claude", "claude"), "Trip ideas");
  assert.equal(core.cleanTitle("ChatGPT", "chatgpt"), "");
});

// ---------- Free tier ----------
test("free tier: max 2 folders", () => {
  let s = withFolders(2, false);
  assert.throws(() => core.createFolder(s, { name: "Third" }, false), (e) => e.name === "LimitError" && e.kind === "folders");
  s = core.createFolder(s, { name: "Third" }, true).state;
  assert.equal(s.folders.length, 3);
  // downgraded Pro user keeps folders but cannot add
  assert.throws(() => core.createFolder(s, { name: "Fourth" }, false), (e) => e.name === "LimitError");
});

test("free tier: max 10 saved prompts + chats combined", () => {
  let s = core.emptyState();
  for (let i = 0; i < 6; i++) s = core.createPrompt(s, { body: "prompt " + i }, false).state;
  for (let i = 0; i < 4; i++) s = core.saveChat(s, { url: "https://grok.com/chat/" + i, title: "c" + i }, false).state;
  assert.equal(core.itemCount(s), 10);
  assert.throws(() => core.createPrompt(s, { body: "eleven" }, false), (e) => e.name === "LimitError" && e.kind === "items");
  assert.throws(() => core.saveChat(s, { url: "https://grok.com/chat/new" }, false), (e) => e.name === "LimitError");
  // re-saving an existing chat is an update, allowed at the limit
  assert.equal(core.saveChat(s, { url: "https://grok.com/chat/0", title: "upd" }, false).updated, true);
  // deleting frees a slot
  const freed = core.deletePrompt(s, s.prompts[0].id);
  assert.equal(core.createPrompt(freed, { body: "replacement" }, false).state.prompts.length, 6);
  // pro is unlimited
  let p = s;
  for (let i = 0; i < 25; i++) p = core.createPrompt(p, { body: "p" + i }, true).state;
  assert.equal(core.itemCount(p), 35);
});

// ---------- Variables ----------
test("{{variable}} extraction and interpolation", () => {
  const body = "Write a {{tone}} email to {{ recipient }} about {{topic}}. Keep it {{tone}}. {{ tone }}";
  assert.deepEqual(core.extractVariables(body), ["tone", "recipient", "topic"]);
  assert.equal(
    core.fillVariables(body, { tone: "friendly", recipient: "Sam", topic: "launch" }),
    "Write a friendly email to Sam about launch. Keep it friendly. friendly"
  );
  assert.equal(core.fillVariables("Hi {{name}}", {}), "Hi {{name}}");
  assert.equal(core.fillVariables("Hi {{name}}", { name: "" }), "Hi ");
  assert.deepEqual(core.extractVariables("no vars { here }"), []);
  assert.deepEqual(core.extractVariables(null), []);
});

// ---------- Search ----------
test("instant search across chats, prompts, tags, folders (substring + fuzzy)", () => {
  let s = withFolders(2);
  const [work, personal] = s.folders;
  s = core.renameFolder(s, work.id, "Work");
  s = core.renameFolder(s, personal.id, "Personal");
  s = core.createPrompt(s, { title: "Cold email", body: "Write a cold outreach email", tags: ["sales"], folderId: work.id }).state;
  s = core.createPrompt(s, { title: "Recipe ideas", body: "Suggest dinner", tags: ["cooking"], folderId: personal.id }).state;
  s = core.createPrompt(s, { title: "Summarize", body: "Summarize the text", tags: [] }).state;
  s = core.saveChat(s, { url: "https://chatgpt.com/c/xyz", title: "Quarterly sales plan", folderId: work.id }).state;
  s = core.saveChat(s, { url: "https://claude.ai/chat/q", title: "Garden layout" }).state;

  let r = core.search(s, "sales");
  assert.equal(r.length, 2);
  assert.ok(r.some((x) => x.item.title === "Cold email"));
  assert.ok(r.some((x) => x.item.title === "Quarterly sales plan"));

  r = core.search(s, "cook");
  assert.equal(r[0].item.title, "Recipe ideas");

  r = core.search(s, "work");
  assert.ok(r.some((x) => x.type === "folder" && x.item.name === "Work"));
  assert.ok(r.some((x) => x.item.title === "Cold email"));

  r = core.search(s, "claude");
  assert.equal(r[0].item.title, "Garden layout");

  // fuzzy subsequence
  r = core.search(s, "smmrz");
  assert.ok(r.some((x) => x.item.title === "Summarize"));

  // multi-token AND
  r = core.search(s, "cold sales");
  assert.deepEqual(r.map((x) => x.item.title), ["Cold email"]);
  assert.equal(core.search(s, "cold garden").length, 0);

  // case/diacritics insensitive
  assert.equal(core.search(s, "COLD")[0].item.title, "Cold email");

  // empty query returns everything
  assert.equal(core.search(s, "", { includeFolders: false }).length, 5);
});

// ---------- Import / export ----------
test("JSON export/import round trip, merge and replace", () => {
  let s = withFolders(2);
  s = core.createPrompt(s, { title: "A", body: "aaa", tags: ["x"], folderId: s.folders[0].id, favorite: true }).state;
  s = core.saveChat(s, { url: "https://chatgpt.com/c/1", title: "One", folderId: s.folders[1].id }).state;
  s = { ...s, license: "WC1.keep.me" };
  const json = core.exportJSON(s);
  const parsed = JSON.parse(json);
  assert.equal(parsed.app, "PromptShelf");
  assert.equal(parsed.license, undefined);

  const fresh = core.importJSON(core.emptyState(), json);
  assert.equal(fresh.state.folders.length, 2);
  assert.equal(fresh.state.prompts.length, 1);
  assert.equal(fresh.state.chats.length, 1);
  assert.equal(fresh.state.prompts[0].favorite, true);
  assert.equal(fresh.state.prompts[0].folderId, fresh.state.folders[0].id);

  // merge into itself: no duplicates
  const again = core.importJSON(s, json, "merge");
  assert.deepEqual(again.added, { folders: 0, chats: 0, prompts: 0 });

  // merge new data with a same-named folder maps into it
  const other = { folders: [{ id: "f_other", name: s.folders[0].name.toUpperCase() }], prompts: [{ id: "p_o", title: "B", body: "bbb", folderId: "f_other" }], chats: [] };
  const merged = core.importJSON(s, other, "merge");
  assert.equal(merged.state.folders.length, 2);
  assert.equal(merged.state.prompts.find((p) => p.title === "B").folderId, s.folders[0].id);

  // replace keeps license
  const replaced = core.importJSON(s, JSON.stringify(other), "replace");
  assert.equal(replaced.state.prompts.length, 1);
  assert.equal(replaced.state.license, "WC1.keep.me");

  assert.throws(() => core.importJSON(s, "{not json"));
  assert.throws(() => core.importJSON(s, JSON.stringify({ foo: 1 })));

  // junk is sanitized
  const junk = core.normalizeState({ folders: [{ id: "f1", color: "nope" }], chats: [{ url: "ftp://x" }, { url: "https://ok.com", folderId: "missing" }], prompts: [null, { body: "" }] });
  assert.equal(junk.chats.length, 1);
  assert.equal(junk.chats[0].folderId, null);
  assert.equal(junk.prompts.length, 0);
});

// ---------- License ----------
async function makeKeypair() {
  const kp = await crypto.subtle.generateKey({ name: "Ed25519" }, true, ["sign", "verify"]);
  const pub = b64urlEncode(new Uint8Array(await crypto.subtle.exportKey("raw", kp.publicKey)));
  return { kp, pub };
}
async function signKey(kp, payload, { tamperPayload = false } = {}) {
  let p = b64urlEncode(new TextEncoder().encode(JSON.stringify(payload)));
  const sig = new Uint8Array(await crypto.subtle.sign({ name: "Ed25519" }, kp.privateKey, new TextEncoder().encode("WC1." + p)));
  if (tamperPayload) {
    const obj = { ...payload, plan: "pro_lifetime" };
    p = b64urlEncode(new TextEncoder().encode(JSON.stringify(obj)));
  }
  return "WC1." + p + "." + b64urlEncode(sig);
}
const now = 1_800_000_000;
const basePayload = { v: 1, product: "promptshelf", plan: "pro_lifetime", email_hash: "abc123", session_id: "cs_test_123", iat: now - 10, exp: null };

test("WC1 license: valid lifetime and monthly keys", async () => {
  const { kp, pub } = await makeKeypair();
  let r = await verifyLicenseKey(await signKey(kp, basePayload), { publicKey: pub, now });
  assert.equal(r.ok, true);
  assert.equal(r.payload.plan, "pro_lifetime");
  r = await verifyLicenseKey(await signKey(kp, { ...basePayload, plan: "pro_monthly", exp: now + 86400 * 30 }), { publicKey: pub, now });
  assert.equal(r.ok, true);
  // whitespace from copy/paste tolerated
  const k = await signKey(kp, basePayload);
  r = await verifyLicenseKey("  " + k.slice(0, 20) + "\n" + k.slice(20) + " ", { publicKey: pub, now });
  assert.equal(r.ok, true);
});

test("WC1 license: expired key rejected", async () => {
  const { kp, pub } = await makeKeypair();
  const r = await verifyLicenseKey(await signKey(kp, { ...basePayload, plan: "pro_monthly", exp: now - 1 }), { publicKey: pub, now });
  assert.equal(r.ok, false);
  assert.equal(r.reason, "expired");
  const m = await verifyLicenseKey(await signKey(kp, { ...basePayload, plan: "pro_monthly", exp: null }), { publicKey: pub, now });
  assert.equal(m.ok, false);
});

test("WC1 license: wrong product rejected", async () => {
  const { kp, pub } = await makeKeypair();
  const r = await verifyLicenseKey(await signKey(kp, { ...basePayload, product: "browsertools" }), { publicKey: pub, now });
  assert.equal(r.ok, false);
  assert.equal(r.reason, "wrong_product");
});

test("WC1 license: tampered payload or signature rejected; other signer rejected", async () => {
  const { kp, pub } = await makeKeypair();
  let r = await verifyLicenseKey(await signKey(kp, { ...basePayload, plan: "pro_monthly", exp: now + 5 }, { tamperPayload: true }), { publicKey: pub, now });
  assert.equal(r.ok, false);
  assert.equal(r.reason, "bad_signature");
  const k = await signKey(kp, basePayload);
  const parts = k.split(".");
  const sig = parts[2];
  const flipped = (sig[10] === "A" ? "B" : "A") ;
  r = await verifyLicenseKey(parts[0] + "." + parts[1] + "." + sig.slice(0, 10) + flipped + sig.slice(11), { publicKey: pub, now });
  assert.equal(r.ok, false);
  const other = await makeKeypair();
  r = await verifyLicenseKey(await signKey(other.kp, basePayload), { publicKey: pub, now });
  assert.equal(r.ok, false);
  assert.equal(r.reason, "bad_signature");
});

test("WC1 license: malformed keys and unconfigured placeholder key fail closed", async () => {
  const { kp, pub } = await makeKeypair();
  for (const bad of ["", "hello", "WC1.abc", "WC2.a.b", "WC1.$$$.###", null, 42]) {
    assert.equal((await verifyLicenseKey(bad, { publicKey: pub, now })).ok, false);
  }
  const r = await verifyLicenseKey(await signKey(kp, basePayload), { publicKey: "REPLACE_ME_PLACEHOLDER", now });
  assert.equal(r.ok, false);
  assert.equal(r.reason, "not_configured");
  const rLive = await verifyLicenseKey(await signKey(kp, basePayload), { now });
  assert.equal(rLive.ok, false);
  assert.equal(rLive.reason, "bad_signature");
  const v = await verifyLicenseKey(await signKey(kp, { ...basePayload, v: 2 }), { publicKey: pub, now });
  assert.equal(v.ok, false);
  const plan = await verifyLicenseKey(await signKey(kp, { ...basePayload, plan: "enterprise" }), { publicKey: pub, now });
  assert.equal(plan.ok, false);
});
