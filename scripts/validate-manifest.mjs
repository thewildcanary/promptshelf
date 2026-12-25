// Strict-ish Manifest V3 validation for PromptShelf.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "extension");
const m = JSON.parse(fs.readFileSync(path.join(root, "manifest.json"), "utf8"));
const errors = [];
const warn = [];
const exists = (p) => fs.existsSync(path.join(root, p));

if (m.manifest_version !== 3) errors.push("manifest_version must be 3");
if (!m.name || m.name.length > 75) errors.push("name missing or > 75 chars");
if (!/^\d+(\.\d+){0,3}$/.test(m.version || "")) errors.push("version must be 1-4 dot-separated integers");
if (!m.description || m.description.length > 132) errors.push(`description missing or > 132 chars (${(m.description || "").length})`);
if (m.background && !m.background.service_worker) errors.push("MV3 background must use service_worker");
if (m.background?.page || m.background?.scripts) errors.push("MV2 background keys present");
if (m.browser_action || m.page_action) errors.push("MV2 action keys present");
if (typeof m.content_security_policy === "string") errors.push("MV2 CSP string form");
if (m.content_security_policy?.extension_pages && /unsafe-eval|https?:/.test(m.content_security_policy.extension_pages)) errors.push("CSP allows remote code or eval");
if (m.web_accessible_resources?.some?.((r) => typeof r === "string")) errors.push("MV2 web_accessible_resources form");

const ALLOWED_PERMS = new Set(["storage", "activeTab", "contextMenus"]);
for (const p of m.permissions || []) if (!ALLOWED_PERMS.has(p)) warn.push(`permission "${p}" is broader than expected`);
const ALLOWED_HOSTS = new Set(["https://chatgpt.com/*", "https://chat.openai.com/*", "https://claude.ai/*", "https://grok.com/*", "https://x.com/i/grok*"]);
for (const h of [...(m.host_permissions || []), ...(m.optional_host_permissions || [])]) {
  if (!ALLOWED_HOSTS.has(h)) errors.push(`unexpected host permission ${h}`);
}
if ((m.host_permissions || []).includes("<all_urls>")) errors.push("<all_urls> not allowed");

for (const [size, p] of Object.entries(m.icons || {})) if (!exists(p)) errors.push(`missing icon ${p}`);
for (const s of ["16", "48", "128"]) if (!m.icons?.[s]) errors.push(`icon ${s} not declared`);
if (m.action?.default_popup && !exists(m.action.default_popup)) errors.push("missing popup");
if (m.background?.service_worker && !exists(m.background.service_worker)) errors.push("missing service worker");
for (const cs of m.content_scripts || []) {
  for (const f of [...(cs.js || []), ...(cs.css || [])]) if (!exists(f)) errors.push(`missing content script file ${f}`);
  for (const h of cs.matches || []) if (!ALLOWED_HOSTS.has(h)) errors.push(`unexpected content script match ${h}`);
}
for (const w of m.web_accessible_resources || []) for (const h of w.matches || []) if (!ALLOWED_HOSTS.has(h) && h !== "https://x.com/*") errors.push(`unexpected WAR match ${h}`);

// Every local file referenced from HTML/JS must exist.
function walk(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((d) => (d.isDirectory() ? walk(path.join(dir, d.name)) : [path.join(dir, d.name)]));
}
const files = walk(root);
for (const f of files) {
  if (!/\.(html|js)$/.test(f)) continue;
  const src = fs.readFileSync(f, "utf8");
  for (const mm of src.matchAll(/(?:src|href)=["']([^"'#:]+.(?:js|css|png|html))["']/g)) {
    const target = path.resolve(path.dirname(f), mm[1]);
    if (!fs.existsSync(target)) errors.push(`${path.relative(root, f)} references missing ${mm[1]}`);
  }
  for (const mm of src.matchAll(/from\s+["'](\.[^"']+)["']/g)) {
    const target = path.resolve(path.dirname(f), mm[1]);
    if (!fs.existsSync(target)) errors.push(`${path.relative(root, f)} imports missing ${mm[1]}`);
  }
  // No remote code
  if (/<script[^>]+src=["']https?:/i.test(src)) errors.push(`${path.relative(root, f)} loads a remote script`);
  if (/\beval\(|new Function\(/.test(src)) errors.push(`${path.relative(root, f)} uses eval`);
  // No network calls from extension code
  if (/\bfetch\(\s*["'`]https?:/.test(src) || /XMLHttpRequest|sendBeacon/.test(src)) errors.push(`${path.relative(root, f)} makes a network request`);
}

// fetch of own packaged CSS is fine; ensure only runtime.getURL fetches exist
for (const f of files.filter((x) => x.endsWith(".js"))) {
  const src = fs.readFileSync(f, "utf8");
  for (const mm of src.matchAll(/fetch\(([^)]*)\)/g)) if (!mm[1].includes("chrome.runtime.getURL")) errors.push(`${path.relative(root, f)} fetch() not limited to extension resources`);
}

// PNG dimensions for icons
for (const s of [16, 32, 48, 128]) {
  const p = path.join(root, "icons", `icon${s}.png`);
  if (!fs.existsSync(p)) { errors.push(`missing icons/icon${s}.png`); continue; }
  const buf = fs.readFileSync(p);
  const w = buf.readUInt32BE(16), h = buf.readUInt32BE(20);
  if (w !== s || h !== s) errors.push(`icon${s}.png is ${w}x${h}`);
}

for (const w of warn) console.warn("WARN:", w);
if (errors.length) {
  for (const e of errors) console.error("ERROR:", e);
  process.exit(1);
}
console.log(`manifest.json OK (MV3) · permissions: [${(m.permissions || []).join(", ")}] · host_permissions: [${(m.host_permissions || []).join(", ")}] · ${files.length} files checked`);
