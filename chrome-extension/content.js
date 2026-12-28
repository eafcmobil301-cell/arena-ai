(() => {
  if (window.__simorghFleetPilotLoaded) return;
  window.__simorghFleetPilotLoaded = true;

  const PICKER_TIMEOUT_MS = 45000;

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

  function findConfigured(selector, label) {
    if (!selector) throw new Error(`اول «${label}» را در تنظیمات افزونه معرفی کن.`);
    const element = document.querySelector(selector);
    if (!element) throw new Error(`«${label}» در صفحه پیدا نشد؛ Selector را دوباره معرفی کن.`);
    return element;
  }

  function insertText(element, text) {
    element.focus();
    if (element instanceof HTMLTextAreaElement || element instanceof HTMLInputElement) {
      const prototype = element instanceof HTMLTextAreaElement
        ? HTMLTextAreaElement.prototype
        : HTMLInputElement.prototype;
      const setter = Object.getOwnPropertyDescriptor(prototype, "value")?.set;
      if (setter) setter.call(element, text);
      else element.value = text;
      element.dispatchEvent(new Event("input", { bubbles: true }));
      element.dispatchEvent(new Event("change", { bubbles: true }));
      return;
    }
    const selection = window.getSelection();
    const range = document.createRange();
    range.selectNodeContents(element);
    selection.removeAllRanges();
    selection.addRange(range);
    let inserted = false;
    try {
      inserted = document.execCommand("insertText", false, text);
    } catch (_) {
      inserted = false;
    }
    if (!inserted) {
      const data = new DataTransfer();
      data.setData("text/plain", text);
      const pasted = element.dispatchEvent(new ClipboardEvent("paste", {
        clipboardData: data,
        bubbles: true,
        cancelable: true
      }));
      if (!pasted && !String(element.textContent || "").includes(text.slice(0, 30))) {
        element.textContent = text;
        element.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertText", data: text }));
      }
    }
  }

  async function clickNewChat() {
    const settings = await chrome.storage.local.get("settings");
    const selector = settings?.settings?.selectors?.newChat;
    if (!selector) return { ok: true, skipped: true };
    const button = findConfigured(selector, "دکمهٔ گفتگوی جدید");
    button.click();
    return { ok: true };
  }

  async function sendPrompt(text) {
    const settings = (await chrome.storage.local.get("settings")).settings || {};
    const selectors = settings.selectors || {};
    const input = findConfigured(selectors.input, "کادر پیام");
    insertText(input, text);
    await new Promise((resolve) => setTimeout(resolve, 450));
    const send = findConfigured(selectors.send, "دکمهٔ ارسال");
    if (send.disabled || send.getAttribute("aria-disabled") === "true") {
      throw new Error("دکمهٔ ارسال فعال نشد؛ کادر پیام و Selector را دوباره بررسی کن.");
    }
    send.click();
    return { ok: true, url: location.href };
  }

  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (message?.type === "PING") {
      sendResponse({ ok: true });
      return false;
    }
    if (message?.type === "PICK_ELEMENT") {
      pickElement(message.kind).then(sendResponse).catch((error) => {
        sendResponse({ error: error?.message || String(error) });
      });
      return true;
    }
    if (message?.type === "CLICK_NEW_CHAT") {
      clickNewChat().then(sendResponse).catch((error) => {
        sendResponse({ error: error?.message || String(error) });
      });
      return true;
    }
    if (message?.type === "SEND_PROMPT") {
      sendPrompt(String(message.text || "")).then(sendResponse).catch((error) => {
        sendResponse({ error: error?.message || String(error) });
      });
      return true;
    }
    return false;
  });
})();