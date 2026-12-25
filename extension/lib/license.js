// WC1 offline license verification (Ed25519 via Web Crypto).
//
// Key format:  WC1.<payload_b64url>.<sig_b64url>
// Signature:   Ed25519 over the UTF-8 bytes of "WC1.<payload_b64url>"
// Payload:     { v:1, product:"promptshelf", plan:"pro_monthly"|"pro_lifetime",
//                email_hash, session_id, iat, exp:number|null }

import { LICENSE_PUBLIC_KEY_B64URL, PRODUCT_ID } from "../config.js";

export const VALID_PLANS = ["pro_monthly", "pro_lifetime"];

export function b64urlDecode(str) {
  if (typeof str !== "string" || !/^[A-Za-z0-9_-]*$/.test(str)) throw new Error("bad base64url");
  let s = str.replace(/-/g, "+").replace(/_/g, "/");
  while (s.length % 4) s += "=";
  const bin = atob(s);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export function b64urlEncode(bytes) {
  const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let bin = "";
  for (const b of arr) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function isPlaceholderPublicKey(k) {
  return !k || typeof k !== "string" || k.startsWith("REPLACE_ME");
}

/**
 * Verify a WC1 license key entirely offline.
 * @returns {Promise<{ok:boolean, reason?:string, payload?:object}>}
 */
export async function verifyLicenseKey(key, opts = {}) {
  const publicKey = opts.publicKey ?? LICENSE_PUBLIC_KEY_B64URL;
  const product = opts.product ?? PRODUCT_ID;
  const now = opts.now ?? Math.floor(Date.now() / 1000);

  if (typeof key !== "string") return { ok: false, reason: "malformed" };
  const trimmed = key.trim().replace(/\s+/g, "");
  if (!trimmed) return { ok: false, reason: "empty" };
  if (trimmed.length > 4096) return { ok: false, reason: "malformed" };
  const parts = trimmed.split(".");
  if (parts.length !== 3 || parts[0] !== "WC1" || !parts[1] || !parts[2]) {
    return { ok: false, reason: "malformed" };
  }
  if (isPlaceholderPublicKey(publicKey)) return { ok: false, reason: "not_configured" };

  let pubBytes, sigBytes, payloadBytes;
  try {
    pubBytes = b64urlDecode(publicKey);
    sigBytes = b64urlDecode(parts[2]);
    payloadBytes = b64urlDecode(parts[1]);
  } catch {
    return { ok: false, reason: "malformed" };
  }
  if (pubBytes.length !== 32 || sigBytes.length !== 64) return { ok: false, reason: "malformed" };

  let valid = false;
  try {
    const cryptoKey = await crypto.subtle.importKey("raw", pubBytes, { name: "Ed25519" }, false, ["verify"]);
    const signed = new TextEncoder().encode("WC1." + parts[1]);
    valid = await crypto.subtle.verify({ name: "Ed25519" }, cryptoKey, sigBytes, signed);
  } catch {
    return { ok: false, reason: "unsupported" };
  }
  if (!valid) return { ok: false, reason: "bad_signature" };

  let payload;
  try {
    payload = JSON.parse(new TextDecoder().decode(payloadBytes));
  } catch {
    return { ok: false, reason: "malformed" };
  }
  if (!payload || typeof payload !== "object" || payload.v !== 1) return { ok: false, reason: "bad_version" };
  if (payload.product !== product) return { ok: false, reason: "wrong_product" };
  if (!VALID_PLANS.includes(payload.plan)) return { ok: false, reason: "bad_plan" };
  if (payload.exp !== null && payload.exp !== undefined) {
    if (typeof payload.exp !== "number" || !Number.isFinite(payload.exp)) return { ok: false, reason: "malformed" };
    if (now >= payload.exp) return { ok: false, reason: "expired", payload };
  } else if (payload.plan === "pro_monthly") {
    // A monthly plan must carry an expiry; a monthly key with no expiry is not accepted.
    return { ok: false, reason: "bad_plan" };
  }
  return { ok: true, payload };
}

export function licenseReasonMessage(reason) {
  switch (reason) {
    case "empty": return "Paste your license key first.";
    case "expired": return "This license has expired. Renew your monthly plan to get a new key.";
    case "wrong_product": return "This key is for a different Wild Canary product.";
    case "not_configured": return "License activation isn't enabled in this build yet.";
    case "unsupported": return "This browser can't verify license keys. Please update Chrome.";
    default: return "That license key isn't valid. Check that you copied the whole key.";
  }
}
