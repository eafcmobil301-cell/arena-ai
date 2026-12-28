(() => {
  const VERSION = "0.4.0";
  if (window.__simorghFleetPilotVersion === VERSION) return;
  window.__simorghFleetPilotVersion = VERSION;
  window.__simorghFleetPilotLoaded = true;

  const PICKER_TIMEOUT_MS = 45000;

  function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  function escapeAttr(value) {
    return String(value).replace(/\\/g, "\\\\").replace(/"/g, '\\"');
  }

  function unique(selector) {
    try {
      return document.querySelectorAll(selector).length === 1;
    } catch (_) {
      return false;
    }
  }

  function selectorFor(element) {
    if (!(element instanceof Element)) return "";
    if (element.id) {
      const byId = `#${CSS.escape(element.id)}`;
      if (unique(byId)) return byId;
    }
    const tag = element.tagName.toLowerCase();
    for (const attr of ["data-testid", "data-test", "data-qa", "aria-label", "name", "placeholder"]) {
      const value = element.getAttribute(attr);
      if (!value || value.length > 100) continue;
      const candidate = `${tag}[${attr}="${escapeAttr(value)}"]`;
      if (unique(candidate)) return candidate;
    }
    const parts = [];
    let node = element;
    while (node && node.nodeType === Node.ELEMENT_NODE && parts.length < 7) {
      let part = node.tagName.toLowerCase();
      const role = node.getAttribute("role");
      if (role) part += `[role="${escapeAttr(role)}"]`;
      const parent = node.parentElement;
      if (parent) {
        const sameTag = Array.from(parent.children).filter((child) => child.tagName === node.tagName);
        if (sameTag.length > 1) part += `:nth-of-type(${sameTag.indexOf(node) + 1})`;
      }
      parts.unshift(part);
      const candidate = parts.join(" > ");
      if (unique(candidate)) return candidate;
      node = parent;
    }
    return parts.join(" > ");
  }

  function isVisible(element) {
    if (!(element instanceof Element)) return false;
    const style = window.getComputedStyle(element);
    if (style.display === "none" || style.visibility === "hidden" || Number(style.opacity) === 0) {
      return false;
    }
    const rect = element.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  }

  function describe(element) {
    return [
      element.getAttribute("placeholder"),
      element.getAttribute("aria-label"),
      element.getAttribute("title"),
      element.getAttribute("data-testid"),
      element.getAttribute("name"),
      element.textContent
    ].filter(Boolean).join(" ").toLowerCase();
  }

  function findInput(configuredSelector = "") {
    if (configuredSelector) {
      try {
        const selected = document.querySelector(configuredSelector);
        const configured = selected?.closest?.(
          "textarea, input, [contenteditable='true'], [role='textbox']"
        ) || selected;
        if (configured && isVisible(configured)) return configured;
      } catch (_) {
        // Fall through to automatic detection.
      }
    }
    const selector = [
      "div.tiptap.ProseMirror[contenteditable='true']",
      ".ProseMirror[contenteditable='true']",
      "div[contenteditable='true'][role='textbox']",
      "textarea[name='message']",
      "form textarea",
      "textarea[placeholder*='Ask']",
      "textarea",
      "input[type='text']",
      "input:not([type])",
      "[role='textbox'][contenteditable='true']",
      "[contenteditable='true']",
      "[role='textbox']"
    ].join(",");
    const candidates = Array.from(document.querySelectorAll(selector))
      .filter((element) => isVisible(element) && !element.disabled && !element.readOnly);
    let best = null;
    let bestScore = -1;
    for (const element of candidates) {
      const text = describe(element);
      const rect = element.getBoundingClientRect();
      let score = 0;
      if (element.matches?.("div.tiptap.ProseMirror[contenteditable='true']")) score += 45;
      if (element.matches?.(".ProseMirror[contenteditable='true']")) score += 35;
      if (element.tagName === "TEXTAREA") score += 8;
      if (element.getAttribute("contenteditable") === "true") score += 7;
      if (element.getAttribute("role") === "textbox") score += 5;
      if (/ask|anything|message|prompt|chat|پیام|سوال|بپرس/.test(text)) score += 12;
      if (/search|جستجو/.test(text)) score -= 12;
      score += Math.max(0, rect.top) / Math.max(1, window.innerHeight) * 4;
      score += Math.min(4, (rect.width * rect.height) / 50000);
      if (score > bestScore) {
        best = element;
        bestScore = score;
      }
    }
    return best;
  }

  function findSend(configuredSelector = "", input = null) {
    if (configuredSelector) {
      try {
        const selected = document.querySelector(configuredSelector);
        const configured = selected?.closest?.(
          "button, [role='button'], input[type='submit']"
        ) || selected;
        if (configured && isVisible(configured)) return configured;
      } catch (_) {
        // Fall through to automatic detection.
      }
    }
    const roots = [];
    let node = input;
    for (let depth = 0; node && depth < 7; depth += 1) {
      roots.push(node);
      node = node.parentElement;
    }
    const form = input?.closest?.("form");
    if (form) roots.unshift(form);
    const candidates = new Set();
    for (const root of roots) {
      for (const button of root.querySelectorAll("button, [role='button'], input[type='submit']")) {
        if (isVisible(button)) candidates.add(button);
      }
    }
    if (!candidates.size) {
      for (const button of document.querySelectorAll("button, [role='button'], input[type='submit']")) {
        if (isVisible(button)) candidates.add(button);
      }
    }
    const inputRect = input?.getBoundingClientRect?.();
    let best = null;
    let bestScore = 0;
    for (const button of candidates) {
      const text = describe(button);
      let score = 0;
      if (button.matches?.('button[aria-label="Send message"]')) score += 60;
      if (/send|submit|ارسال|فرستادن|ask|run/.test(text)) score += 20;
      if (/send|submit/.test(String(button.getAttribute("data-testid") || "").toLowerCase())) score += 12;
      if (button.getAttribute("type") === "submit") score += 10;
      if (button.querySelector?.("svg")) score += 3;
      if (button.disabled || button.getAttribute("aria-disabled") === "true") score -= 40;
      if (inputRect) {
        const rect = button.getBoundingClientRect();
        const dx = rect.left - inputRect.right;
        const dy = rect.top - inputRect.top;
        score -= Math.min(12, Math.hypot(dx, dy) / 100);
      }
      if (score > bestScore) {
        best = button;
        bestScore = score;
      }
    }
    return best;
  }

  async function insertText(element, text) {
    element.focus();
    if (element instanceof HTMLTextAreaElement || element instanceof HTMLInputElement) {
      const prototype = element instanceof HTMLTextAreaElement
        ? HTMLTextAreaElement.prototype
        : HTMLInputElement.prototype;
      const setter = Object.getOwnPropertyDescriptor(prototype, "value")?.set;
      // React tracks the previous value internally. Reset that tracker so the
      // native setter below is observed as a real user edit.
      if (element._valueTracker) element._valueTracker.setValue("");
      if (setter) setter.call(element, text);
      else element.value = text;
      element.dispatchEvent(new InputEvent("input", {
        bubbles: true,
        cancelable: true,
        inputType: "insertText",
        data: text
      }));
      element.dispatchEvent(new Event("change", { bubbles: true }));
      element.focus();
      try {
        element.setSelectionRange(text.length, text.length);
      } catch (_) {
        // Some input types do not expose selection ranges.
      }
      return;
    }

    try {
      element.click();
    } catch (_) {
      // Focus below is enough for most contenteditable implementations.
    }
    element.focus();
    const selectAll = () => {
      const selection = window.getSelection();
      const range = document.createRange();
      range.selectNodeContents(element);
      selection.removeAllRanges();
      selection.addRange(range);
    };
    selectAll();

    // Tiptap/ProseMirror (used by Arena Agent) understands a real paste
    // event and converts the plain text into its own document model.
    if (typeof DataTransfer !== "undefined" && typeof ClipboardEvent !== "undefined") {
      const data = new DataTransfer();
      data.setData("text/plain", text);
      element.dispatchEvent(new ClipboardEvent("paste", {
        clipboardData: data,
        bubbles: true,
        cancelable: true
      }));
      await sleep(350);
      if (String(element.textContent || "").includes(text.slice(0, 30))) return;
    }

    selectAll();
    let inserted = false;
    try {
      inserted = document.execCommand("insertText", false, text);
    } catch (_) {
      inserted = false;
    }
    if (!inserted || !String(element.textContent || "").includes(text.slice(0, 30))) {
      element.textContent = text;
      element.dispatchEvent(new InputEvent("input", {
        bubbles: true,
        inputType: "insertText",
        data: text
      }));
    }
  }

  function dispatchEnter(element) {
    for (const type of ["keydown", "keypress", "keyup"]) {
      element.dispatchEvent(new KeyboardEvent(type, {
        key: "Enter",
        code: "Enter",
        keyCode: 13,
        which: 13,
        bubbles: true,
        cancelable: true
      }));
    }
  }

  function currentText(element) {
    if (element instanceof HTMLTextAreaElement || element instanceof HTMLInputElement) {
      return String(element.value || "");
    }
    return String(element.textContent || "");
  }

  async function waitReady(timeoutMs = 20000) {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      const settings = (await chrome.storage.local.get("settings")).settings || {};
      const input = findInput(settings.selectors?.input || "");
      if (input) {
        // Arena can render the editor before React/Tiptap attaches its
        // handlers. Sending during that window is silently ignored.
        await sleep(1800);
        const latest = (await chrome.storage.local.get("settings")).settings || {};
        if (findInput(latest.selectors?.input || "")) return { ok: true };
      }
      await sleep(500);
    }
    throw new Error("کادر پیام پیدا نشد؛ ابتدا در Arena لاگین کن و صفحهٔ Agent Mode را کامل باز کن.");
  }

  function promptVisibleInTranscript(text) {
    const needle = String(text || "").trim().slice(0, 48);
    if (!needle) return false;
    const rows = document.querySelectorAll(
      "[data-agent-transcript-message], [data-user-message-body-row]"
    );
    return Array.from(rows).some((row) => String(row.textContent || "").includes(needle));
  }

  async function sendPrompt(text) {
    const settings = (await chrome.storage.local.get("settings")).settings || {};
    const selectors = settings.selectors || {};
    const input = findInput(selectors.input || "");
    if (!input) throw new Error("کادر پیام Arena پیدا نشد؛ صفحه را تازه‌سازی کن.");
    const startUrl = location.href;
    const transcriptBefore = document.querySelectorAll(
      "[data-agent-transcript-message], [data-user-message-body-row]"
    ).length;
    await insertText(input, text);
    await sleep(700);

    let send = findSend(selectors.send || "", input);
    const deadline = Date.now() + 8000;
    while (send && Date.now() < deadline) {
      const disabled = send.disabled || send.getAttribute("aria-disabled") === "true";
      if (!disabled) break;
      await sleep(250);
      send = findSend(selectors.send || "", input);
    }
    if (send && (send.disabled || send.getAttribute("aria-disabled") === "true")) {
      const automatic = findSend("", input);
      if (automatic) send = automatic;
    }

    let method = "button";
    if (send && !send.disabled && send.getAttribute("aria-disabled") !== "true") {
      send.scrollIntoView?.({ block: "center", inline: "center" });
      send.click();
    } else {
      const form = input.closest?.("form");
      if (form && typeof form.requestSubmit === "function") {
        method = "form";
        form.requestSubmit();
      } else {
        method = "enter";
        dispatchEnter(input);
      }
    }

    await sleep(1400);
    let remaining = currentText(input);
    if (remaining.includes(text.slice(0, 40)) && location.href === startUrl) {
      dispatchEnter(input);
      await sleep(1200);
      remaining = currentText(input);
    }
    if (remaining.includes(text.slice(0, 40)) && location.href === startUrl) {
      throw new Error("متن هنوز در کادر مانده و ارسال تأیید نشد؛ Selector دکمهٔ ارسال را دوباره معرفی کن.");
    }

    const observeDeadline = Date.now() + 10000;
    let messageObserved = promptVisibleInTranscript(text);
    let transcriptGrew = document.querySelectorAll(
      "[data-agent-transcript-message], [data-user-message-body-row]"
    ).length > transcriptBefore;
    while (!messageObserved && !transcriptGrew && Date.now() < observeDeadline) {
      await sleep(400);
      messageObserved = promptVisibleInTranscript(text);
      transcriptGrew = document.querySelectorAll(
        "[data-agent-transcript-message], [data-user-message-body-row]"
      ).length > transcriptBefore;
    }
    return {
      ok: true,
      method,
      url: location.href,
      messageObserved: messageObserved || transcriptGrew
    };
  }

  // Reads the Agent's replies in this conversation. `count` is the number of
  // non-user transcript rows; `busy` is true while Arena shows a Stop control.
  function readReply() {
    const rows = Array.from(document.querySelectorAll(
      "[data-agent-transcript-message], [data-user-message-body-row]"
    ));
    const agentRows = rows.filter((row) =>
      row.matches?.("[data-agent-transcript-message]") &&
      !row.closest?.("[data-user-message-body-row]")
    );
    const last = agentRows[agentRows.length - 1];
    const stop = Array.from(document.querySelectorAll("button, [role='button']")).some((button) =>
      /stop/i.test(button.getAttribute("aria-label") || "") && isVisible(button)
    );
    return {
      ok: true,
      count: agentRows.length,
      reply: last ? String(last.innerText || last.textContent || "").trim() : "",
      busy: stop,
      url: location.href
    };
  }

  function pickElement(kind) {
    return new Promise((resolve, reject) => {
      const labels = {
        newChat: "دکمهٔ گفتگوی جدید",
        input: "کادر نوشتن پیام",
        send: "دکمهٔ ارسال"
      };
      const banner = document.createElement("div");
      banner.textContent = `Simorgh Fleet: روی ${labels[kind] || "عنصر موردنظر"} کلیک کن`;
      banner.style.cssText = [
        "position:fixed",
        "top:16px",
        "left:50%",
        "transform:translateX(-50%)",
        "z-index:2147483647",
        "background:#111",
        "color:#fff",
        "padding:12px 18px",
        "border-radius:12px",
        "font:14px/1.8 Tahoma,Arial",
        "direction:rtl",
        "box-shadow:0 8px 30px #0005",
        "pointer-events:none"
      ].join(";");
      document.documentElement.appendChild(banner);
      const oldCursor = document.documentElement.style.cursor;
      document.documentElement.style.cursor = "crosshair";
      let highlighted = null;
      let oldOutline = "";

      const cleanup = () => {
        document.removeEventListener("mousemove", onMove, true);
        document.removeEventListener("click", onClick, true);
        document.removeEventListener("keydown", onKey, true);
        clearTimeout(timer);
        banner.remove();
        document.documentElement.style.cursor = oldCursor;
        if (highlighted) highlighted.style.outline = oldOutline;
      };
      const onMove = (event) => {
        if (highlighted) highlighted.style.outline = oldOutline;
        highlighted = event.target instanceof Element ? event.target : null;
        if (highlighted) {
          oldOutline = highlighted.style.outline;
          highlighted.style.outline = "3px solid #7c3aed";
        }
      };
      const onClick = (event) => {
        event.preventDefault();
        event.stopPropagation();
        event.stopImmediatePropagation();
        const selector = selectorFor(event.target);
        cleanup();
        if (!selector) {
          reject(new Error("Selector ساخته نشد؛ دوباره تلاش کن."));
          return;
        }
        resolve({ selector });
      };
      const onKey = (event) => {
        if (event.key === "Escape") {
          cleanup();
          reject(new Error("انتخاب عنصر لغو شد."));
        }
      };
      const timer = setTimeout(() => {
        cleanup();
        reject(new Error("زمان انتخاب عنصر تمام شد."));
      }, PICKER_TIMEOUT_MS);

      document.addEventListener("mousemove", onMove, true);
      document.addEventListener("click", onClick, true);
      document.addEventListener("keydown", onKey, true);
    });
  }

  function clickNewChat() {
    const settingsPromise = chrome.storage.local.get("settings");
    return settingsPromise.then((data) => {
      const selector = data?.settings?.selectors?.newChat;
      if (!selector) return { ok: true, skipped: true };
      const button = document.querySelector(selector);
      if (!button) throw new Error("دکمهٔ گفتگوی جدید پیدا نشد.");
      button.click();
      return { ok: true };
    });
  }

  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (message?.type === "SFE_PING") {
      sendResponse({ ok: true, version: VERSION });
      return false;
    }
    if (message?.type === "SFE_WAIT_READY") {
      waitReady(Number(message.timeoutMs) || 20000)
        .then(sendResponse)
        .catch((error) => sendResponse({ error: error?.message || String(error) }));
      return true;
    }
    if (message?.type === "SFE_SEND_PROMPT") {
      sendPrompt(String(message.text || ""))
        .then(sendResponse)
        .catch((error) => sendResponse({ error: error?.message || String(error) }));
      return true;
    }
    if (message?.type === "SFE_READ_REPLY") {
      try {
        sendResponse(readReply());
      } catch (error) {
        sendResponse({ error: error?.message || String(error) });
      }
      return false;
    }
    if (message?.type === "SFE_PICK_ELEMENT") {
      pickElement(message.kind)
        .then(sendResponse)
        .catch((error) => sendResponse({ error: error?.message || String(error) }));
      return true;
    }
    if (message?.type === "SFE_CLICK_NEW_CHAT") {
      clickNewChat()
        .then(sendResponse)
        .catch((error) => sendResponse({ error: error?.message || String(error) }));
      return true;
    }
    return false;
  });
})();