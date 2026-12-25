// PromptShelf background service worker. No network requests are ever made.
import { loadState, saveState, licenseStatus } from "./lib/storage.js";

chrome.runtime.onInstalled.addListener(async () => {
  const state = await loadState();
  await saveState(state);
});

// Ctrl+Shift+P / Cmd+Shift+P: open the drawer search on supported sites, otherwise the popup.
chrome.commands.onCommand.addListener(async (command) => {
  if (command !== "open-search") return;
  const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  if (tab?.id != null) {
    try {
      await chrome.tabs.sendMessage(tab.id, { type: "PS_OPEN_SEARCH" });
      return;
    } catch {
      /* not a supported AI site */
    }
  }
  try {
    await chrome.action.openPopup();
  } catch {
    /* openPopup unavailable: user can click the toolbar icon */
  }
});

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg?.type === "PS_OPEN_MANAGER") {
    const hash = msg.view ? "#" + String(msg.view).replace(/[^a-z]/g, "") : "";
    chrome.tabs.create({ url: chrome.runtime.getURL("manager/manager.html") + hash }).then(() => sendResponse({ ok: true }));
    return true;
  }
  if (msg?.type === "PS_GET_STATUS") {
    loadState()
      .then(async (s) => sendResponse({ ok: true, license: await licenseStatus(s) }))
      .catch((e) => sendResponse({ ok: false, error: String(e?.message || e) }));
    return true;
  }
  return false;
});
