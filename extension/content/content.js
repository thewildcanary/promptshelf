// PromptShelf content script: floating quick-save button + side drawer on ChatGPT, Claude and Grok.
// Runs in an isolated world inside a closed Shadow DOM so site styles don't leak in.
(async () => {
  if (window.__promptShelfLoaded) return;
  window.__promptShelfLoaded = true;

  const core = await import(chrome.runtime.getURL("lib/core.js"));
  const store = await import(chrome.runtime.getURL("lib/storage.js"));
  const cfg = await import(chrome.runtime.getURL("config.js"));

  const platform = core.detectPlatform(location.href);
  if (platform === "other") return;

  // ---------------- UI shell ----------------
  const host = document.createElement("div");
  host.id = "promptshelf-root";
  host.style.cssText = "all:initial;position:fixed;z-index:2147483646;top:0;right:0;width:0;height:0;";
  const root = host.attachShadow({ mode: "closed" });
  const css = await fetch(chrome.runtime.getURL("content/content.css")).then((r) => r.text()).catch(() => "");
  const style = document.createElement("style");
  style.textContent = css;
  root.appendChild(style);
  const wrap = document.createElement("div");
  wrap.className = "ps-wrap";
  root.appendChild(wrap);
  (document.body || document.documentElement).appendChild(host);

  const el = (tag, attrs = {}, children = []) => {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (k === "class") n.className = v;
      else if (k === "text") n.textContent = v;
      else if (k.startsWith("on")) n.addEventListener(k.slice(2), v);
      else if (v !== null && v !== undefined) n.setAttribute(k, v);
    }
    for (const c of [].concat(children)) if (c) n.appendChild(typeof c === "string" ? document.createTextNode(c) : c);
    return n;
  };

  let state = await store.loadState();
  let isPro = (await store.licenseStatus(state)).isPro;
  let view = "all"; // all | chats | prompts
  let folderFilter = undefined; // undefined = all, null = unfiled, id
  let query = "";

  const fab = el("button", { class: "ps-fab", title: "PromptShelf (Ctrl+Shift+P)", "aria-label": "Open PromptShelf", type: "button" });
  fab.innerHTML = '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path fill="currentColor" d="M4 5.5A2.5 2.5 0 0 1 6.5 3H10l2 2h5.5A2.5 2.5 0 0 1 20 7.5v9a2.5 2.5 0 0 1-2.5 2.5h-11A2.5 2.5 0 0 1 4 16.5v-11Z"/><path fill="#1d1a12" d="M12 8.2l1.1 2.4 2.6.3-1.9 1.8.5 2.6-2.3-1.3-2.3 1.3.5-2.6-1.9-1.8 2.6-.3L12 8.2Z"/></svg>';
  const drawer = el("aside", { class: "ps-drawer", role: "dialog", "aria-label": "PromptShelf" });
  const toast = el("div", { class: "ps-toast", role: "status" });
  wrap.append(fab, drawer, toast);

  let toastTimer;
  function showToast(msg, ms = 2600) {
    toast.textContent = msg;
    toast.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toast.classList.remove("show"), ms);
  }

  function openDrawer(focusSearch = false) {
    drawer.classList.add("open");
    fab.classList.add("hidden");
    render();
    if (focusSearch) setTimeout(() => root.querySelector(".ps-search")?.focus(), 50);
  }
  function closeDrawer() {
    drawer.classList.remove("open");
    fab.classList.remove("hidden");
    closeModal();
  }
  fab.addEventListener("click", () => openDrawer(false));

  // ---------------- Modal (inside drawer) ----------------
  let modal = null;
  function closeModal() {
    if (modal) modal.remove();
    modal = null;
  }
  function showModal(title, bodyNodes, actions = []) {
    closeModal();
    modal = el("div", { class: "ps-modal-bg", onclick: (e) => { if (e.target === modal) closeModal(); } }, [
      el("div", { class: "ps-modal", role: "dialog", "aria-modal": "true" }, [
        el("div", { class: "ps-modal-title", text: title }),
        el("div", { class: "ps-modal-body" }, bodyNodes),
        el("div", { class: "ps-modal-actions" }, actions),
      ]),
    ]);
    drawer.appendChild(modal);
    setTimeout(() => modal?.querySelector("input, textarea, button")?.focus(), 30);
    return modal;
  }

  function upgradeModal(err) {
    const monthly = cfg.isPlaceholderUrl(cfg.PRO_MONTHLY_CHECKOUT_URL);
    const lifetime = cfg.isPlaceholderUrl(cfg.PRO_LIFETIME_CHECKOUT_URL);
    const link = (url, label, ph) =>
      ph
        ? el("span", { class: "ps-btn disabled", title: "Checkout opens at launch", text: label + " · soon" })
        : el("a", { class: "ps-btn primary", href: url, target: "_blank", rel: "noopener noreferrer", text: label });
    showModal(
      "Upgrade to PromptShelf Pro",
      [
        el("p", { text: err?.message || "Pro unlocks unlimited folders and saved prompts & chats." }),
        el("p", { class: "ps-muted", text: "Everything you've already saved stays available on the free plan." }),
        el("p", { class: "ps-monthly-terms", text: cfg.MONTHLY_TERMS }),
        el("div", { class: "ps-row" }, [
          link(cfg.PRO_MONTHLY_CHECKOUT_URL, "Pro " + cfg.PRICES.monthly, monthly),
          link(cfg.PRO_LIFETIME_CHECKOUT_URL, "Lifetime " + cfg.PRICES.lifetime, lifetime),
        ]),
        el("p", { class: "ps-muted ps-terms", text: cfg.REFUND_NOTICE + " " + cfg.OFFLINE_KEY_NOTICE }),
      ],
      [
        el("button", { class: "ps-btn", type: "button", text: "Not now", onclick: closeModal }),
        el("button", { class: "ps-btn primary", type: "button", text: "I have a license key", onclick: () => { closeDrawer(); chrome.runtime.sendMessage({ type: "PS_OPEN_MANAGER", view: "settings" }).catch(() => window.open(chrome.runtime.getURL("manager/manager.html#settings"))); } }),
      ]
    );
  }

  async function refresh() {
    state = await store.loadState();
    isPro = (await store.licenseStatus(state)).isPro;
    if (drawer.classList.contains("open")) render();
    fab.style.display = state.settings.drawerEnabled ? "" : "none";
  }
  store.onStateChanged(() => refresh());

  // ---------------- Chat detection ----------------
  function currentChat() {
    const title = core.cleanTitle(document.title, platform);
    return { url: location.href, platform, title };
  }
  function isSavedHere() {
    const c = core.canonicalUrl(location.href);
    return state.chats.find((x) => core.canonicalUrl(x.url) === c);
  }

  function saveDialog() {
    const cur = currentChat();
    const existing = isSavedHere();
    const titleInput = el("input", { class: "ps-input", type: "text", placeholder: "Chat title", maxlength: "300" });
    titleInput.value = existing?.title || cur.title || "";
    const sel = el("select", { class: "ps-input" }, [el("option", { value: "", text: "Unfiled" })]);
    for (const f of state.folders) sel.appendChild(el("option", { value: f.id, text: f.name }));
    sel.value = existing?.folderId || (folderFilter ? folderFilter : "");
    const newFolder = el("input", { class: "ps-input", type: "text", placeholder: "+ New folder (optional)", maxlength: "80" });
    showModal(
      existing ? "Update saved chat" : "Save this chat",
      [
        el("label", { class: "ps-label", text: "Title" }), titleInput,
        el("label", { class: "ps-label", text: "Folder" }), sel,
        newFolder,
        el("p", { class: "ps-muted", text: core.PLATFORM_LABELS[platform] + " · " + cur.url }),
      ],
      [
        el("button", { class: "ps-btn", type: "button", text: "Cancel", onclick: closeModal }),
        el("button", {
          class: "ps-btn primary", type: "button", text: existing ? "Update" : "Save",
          onclick: async () => {
            try {
              let folderId = sel.value || null;
              const nf = newFolder.value.trim();
              if (nf) {
                const r = await store.mutate((s) => core.createFolder(s, { name: nf }, isPro));
                folderId = r.folder.id;
              }
              const title = titleInput.value.trim() || cur.title || core.PLATFORM_LABELS[platform] + " chat";
              await store.mutate((s) => core.saveChat(s, { title, url: cur.url, platform, folderId }, isPro));
              closeModal();
              await refresh();
              showToast(existing ? "Saved chat updated" : "Chat saved to PromptShelf");
            } catch (e) {
              if (e instanceof core.LimitError || e?.name === "LimitError") upgradeModal(e);
              else showToast(e.message || "Couldn't save");
            }
          },
        }),
      ]
    );
  }

  // ---------------- Composer insertion ----------------
  function visible(n) {
    if (!n) return false;
    const r = n.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  }
  function findComposer() {
    const selectors = {
      chatgpt: ["#prompt-textarea", 'div[contenteditable="true"].ProseMirror', 'form textarea', 'div[contenteditable="true"]'],
      claude: ['div[contenteditable="true"].ProseMirror', 'fieldset div[contenteditable="true"]', 'div[contenteditable="true"]', "textarea"],
      grok: ["textarea", 'div[contenteditable="true"]', '[role="textbox"]'],
    };
    for (const s of selectors[platform] || []) {
      const nodes = [...document.querySelectorAll(s)].filter((n) => visible(n) && !host.contains(n) && !n.closest("#promptshelf-root"));
      if (nodes.length) return nodes[nodes.length - 1];
    }
    return null;
  }

  async function copyText(text) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      try {
        const ta = document.createElement("textarea");
        ta.value = text;
        ta.style.cssText = "position:fixed;opacity:0;top:0;left:0;";
        document.body.appendChild(ta);
        ta.select();
        const ok = document.execCommand("copy");
        ta.remove();
        return ok;
      } catch {
        return false;
      }
    }
  }

  function insertInto(node, text) {
    node.focus();
    if (node instanceof HTMLTextAreaElement || node instanceof HTMLInputElement) {
      const proto = node instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
      const setter = Object.getOwnPropertyDescriptor(proto, "value")?.set;
      const start = node.selectionStart ?? node.value.length;
      const end = node.selectionEnd ?? node.value.length;
      const next = node.value.slice(0, start) + text + node.value.slice(end);
      if (setter) setter.call(node, next); else node.value = next;
      node.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertText", data: text }));
      node.dispatchEvent(new Event("change", { bubbles: true }));
      const pos = start + text.length;
      try { node.setSelectionRange(pos, pos); } catch {}
      return node.value.includes(text);
    }
    // contenteditable (ProseMirror / Lexical / plain)
    const sel = window.getSelection();
    if (!node.contains(sel?.anchorNode)) {
      const range = document.createRange();
      range.selectNodeContents(node);
      range.collapse(false);
      sel.removeAllRanges();
      sel.addRange(range);
    }
    const before = node.innerText;
    let ok = false;
    try { ok = document.execCommand("insertText", false, text); } catch { ok = false; }
    if (!ok || node.innerText === before) {
      node.dispatchEvent(new InputEvent("beforeinput", { bubbles: true, cancelable: true, inputType: "insertText", data: text }));
      if (node.innerText === before) {
        try {
          const range = sel.getRangeAt(0);
          range.deleteContents();
          const tn = document.createTextNode(text);
          range.insertNode(tn);
          range.setStartAfter(tn);
          range.collapse(true);
          sel.removeAllRanges();
          sel.addRange(range);
          node.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertText", data: text }));
        } catch {}
      }
    }
    const probe = text.trim().slice(0, 24);
    return !probe || node.innerText.includes(probe) || node.textContent.includes(probe);
  }

  async function insertPrompt(text) {
    const composer = findComposer();
    if (composer && insertInto(composer, text)) {
      showToast("Inserted into chat");
      return true;
    }
    const copied = await copyText(text);
    showToast(copied ? "Couldn't reach the message box — prompt copied, paste it in." : "Couldn't insert or copy the prompt.", 4000);
    return false;
  }

  function usePrompt(p) {
    const vars = core.extractVariables(p.body);
    const finish = async (text) => {
      await insertPrompt(text);
      store.mutate((s) => core.recordUse(s, p.id)).catch(() => {});
    };
    if (!vars.length) return finish(p.body);
    const inputs = vars.map((v) => {
      const i = el("input", { class: "ps-input", type: "text", placeholder: v, "data-var": v });
      return [el("label", { class: "ps-label", text: v }), i];
    });
    const m = showModal(
      "Fill in: " + p.title,
      inputs.flat(),
      [
        el("button", { class: "ps-btn", type: "button", text: "Cancel", onclick: closeModal }),
        el("button", {
          class: "ps-btn primary", type: "button", text: "Insert",
          onclick: () => {
            const values = {};
            m.querySelectorAll("input[data-var]").forEach((i) => (values[i.getAttribute("data-var")] = i.value));
            closeModal();
            finish(core.fillVariables(p.body, values));
          },
        }),
      ]
    );
    m.addEventListener("keydown", (e) => {
      if (e.key === "Enter") { e.preventDefault(); m.querySelector(".ps-btn.primary")?.click(); }
    });
  }

  // ---------------- Render ----------------
  function folderDot(fid) {
    const f = state.folders.find((x) => x.id === fid);
    return el("span", { class: "ps-dot", style: "background:" + (f ? f.color : "#9a9486"), title: f ? f.name : "Unfiled" });
  }

  function render() {
    drawer.textContent = "";
    const header = el("div", { class: "ps-head" }, [
      el("div", { class: "ps-brand" }, [el("span", { class: "ps-logo", text: "▮" }), "PromptShelf"]),
      el("button", { class: "ps-icon", type: "button", title: "Open full manager", text: "⤢", onclick: () => chrome.runtime.sendMessage({ type: "PS_OPEN_MANAGER" }).catch(() => window.open(chrome.runtime.getURL("manager/manager.html"))) }),
      el("button", { class: "ps-icon", type: "button", title: "Close", "aria-label": "Close", text: "✕", onclick: closeDrawer }),
    ]);
    const saveBtn = el("button", { class: "ps-save", type: "button", onclick: saveDialog }, [
      el("span", { text: isSavedHere() ? "✓ This chat is saved — update" : "＋ Save this chat" }),
    ]);
    const search = el("input", { class: "ps-search", type: "search", placeholder: "Search chats, prompts, tags…", "aria-label": "Search PromptShelf" });
    search.value = query;
    search.addEventListener("input", () => { query = search.value; renderList(); });
    search.addEventListener("keydown", (e) => {
      if (e.key === "Escape") closeDrawer();
      if (e.key === "Enter") list.querySelector("button.ps-item-main")?.click();
    });

    const tabs = el("div", { class: "ps-tabs" });
    for (const [k, label] of [["all", "All"], ["chats", "Chats"], ["prompts", "Prompts"]]) {
      tabs.appendChild(el("button", { class: "ps-tab" + (view === k ? " active" : ""), type: "button", text: label, onclick: () => { view = k; render(); } }));
    }

    const chips = el("div", { class: "ps-chips" });
    const chip = (label, val, color) =>
      chips.appendChild(el("button", {
        class: "ps-chip" + (folderFilter === val ? " active" : ""), type: "button", onclick: () => { folderFilter = val; render(); },
      }, [color ? el("span", { class: "ps-dot", style: "background:" + color }) : null, label]));
    chip("All", undefined);
    for (const f of state.folders) chip(f.name, f.id, f.color);
    chip("Unfiled", null);

    const list = el("div", { class: "ps-list" });
    const u = core.usage(state, isPro);
    const foot = el("div", { class: "ps-foot" }, [
      el("span", { class: "ps-muted", text: isPro ? "Pro · unlimited" : `Free · ${u.folders}/${u.limits.folders} folders · ${u.items}/${u.limits.items} saved` }),
      isPro ? null : el("button", { class: "ps-link", type: "button", text: "Upgrade", onclick: () => upgradeModal() }),
    ]);
    drawer.append(header, saveBtn, search, tabs, chips, list, foot);

    function inFolder(item) {
      if (folderFilter === undefined) return true;
      return (item.folderId || null) === folderFilter;
    }
    function renderList() {
      list.textContent = "";
      let results = core.search(state, query, { includeFolders: false }).filter((r) => inFolder(r.item));
      if (view === "chats") results = results.filter((r) => r.type === "chat");
      if (view === "prompts") results = results.filter((r) => r.type === "prompt");
      if (!results.length) {
        list.appendChild(el("div", { class: "ps-empty", text: query ? "No matches." : "Nothing here yet. Save this chat or add prompts in the manager." }));
        return;
      }
      for (const r of results) {
        const it = r.item;
        const main =
          r.type === "chat"
            ? el("button", { class: "ps-item-main", type: "button", title: it.url, onclick: () => { location.href = it.url; } }, [
                el("div", { class: "ps-item-title" }, [folderDot(it.folderId), it.title]),
                el("div", { class: "ps-item-sub", text: core.PLATFORM_LABELS[it.platform] + " chat" }),
              ])
            : el("button", { class: "ps-item-main", type: "button", title: "Insert into chat", onclick: () => usePrompt(it) }, [
                el("div", { class: "ps-item-title" }, [folderDot(it.folderId), (it.favorite ? "★ " : "") + it.title]),
                el("div", { class: "ps-item-sub", text: it.body.replace(/\s+/g, " ").slice(0, 90) }),
              ]);
        const actions = el("div", { class: "ps-item-actions" });
        if (r.type === "prompt") {
          actions.appendChild(el("button", { class: "ps-mini", type: "button", title: "Copy", text: "⧉", onclick: async () => showToast((await copyText(core.fillVariables(it.body, {}))) ? "Copied" : "Copy failed") }));
        } else {
          actions.appendChild(el("button", { class: "ps-mini", type: "button", title: "Open in new tab", text: "↗", onclick: () => window.open(it.url, "_blank", "noopener") }));
        }
        list.appendChild(el("div", { class: "ps-item" }, [main, actions]));
      }
    }
    renderList();
  }

  fab.style.display = state.settings.drawerEnabled ? "" : "none";

  // ---------------- Messages ----------------
  function pageInfo() {
    const cur = currentChat();
    return { ok: true, url: cur.url, title: cur.title, rawTitle: document.title, platform };
  }
  chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (!msg || typeof msg.type !== "string") return false;
    switch (msg.type) {
      case "PS_PAGE_INFO":
        sendResponse(pageInfo());
        return false;
      case "PS_OPEN_SEARCH":
        openDrawer(true);
        sendResponse({ ok: true });
        return false;
      case "PS_OPEN_SAVE":
        openDrawer(false);
        saveDialog();
        sendResponse({ ok: true });
        return false;
      case "PS_INSERT":
        insertPrompt(String(msg.text || "")).then((inserted) => sendResponse({ ok: true, inserted }));
        return true;
      default:
        return false;
    }
  });

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && drawer.classList.contains("open")) {
      if (modal) closeModal(); else closeDrawer();
    }
  }, true);
})();
