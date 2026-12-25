// chrome.storage.local access + license status. Everything stays on this device.

import { normalizeState, emptyState } from "./core.js";
import { verifyLicenseKey } from "./license.js";

export const STORAGE_KEY = "promptshelf_state_v1";

export async function loadState() {
  const got = await chrome.storage.local.get(STORAGE_KEY);
  return got && got[STORAGE_KEY] ? normalizeState(got[STORAGE_KEY]) : emptyState();
}

export async function saveState(state) {
  await chrome.storage.local.set({ [STORAGE_KEY]: state });
  return state;
}

/** Load, apply a pure mutation, save. mutation(state) returns new state or {state,...}. */
export async function mutate(fn) {
  const state = await loadState();
  const res = await fn(state);
  const next = res && res.state ? res.state : res;
  await saveState(next);
  return res;
}

export async function licenseStatus(state) {
  if (!state.license) return { isPro: false, reason: "none" };
  const r = await verifyLicenseKey(state.license);
  return { isPro: r.ok, reason: r.ok ? "ok" : r.reason, plan: r.payload?.plan || null, exp: r.payload?.exp ?? null };
}

export function onStateChanged(cb) {
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === "local" && changes[STORAGE_KEY]) cb(normalizeState(changes[STORAGE_KEY].newValue));
  });
}
