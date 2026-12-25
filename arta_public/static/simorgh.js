"use strict";

const $ = (id) => document.getElementById(id);
const API_BASE = location.pathname === "/arta-studio" || location.pathname.startsWith("/arta-studio/") ? "/arta-studio" : "";
const api = (path) => `${API_BASE}${path}`;
const faNumber = new Intl.NumberFormat("fa-IR");
const state = {
  user: null,
  csrf: "",
  models: [],
  conversations: [],
  current: null,
  messages: [],
  notifications: [],
  tickets: [],
  meetings: [],
  availableAgents: [],
  activeMeeting: null,
  meetingPoll: null,
  settings: {},
  busy: false,
  attached: [],
  polling: null,
};
let toastTimer = null;

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;" }[char]));
}
function safeUrl(value) {
  if (!value || typeof value !== "string") return "";
  if (value.startsWith("/arta-studio/api/") || value.startsWith("/api/")) return value;
  try {
    const url = new URL(value, location.origin);
    return ["https:", "http:"].includes(url.protocol) ? url.href : "";
  } catch (_) { return ""; }
}
function toast(text) {
  const node = $("toast");
  node.textContent = text;
  node.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { node.hidden = true; }, 4500);
}
function timeLabel(value) {
  try { return new Intl.DateTimeFormat("fa-IR", { hour: "2-digit", minute: "2-digit" }).format(new Date(value)); } catch (_) { return ""; }
}
function dateLabel(value) {
  try { return new Intl.DateTimeFormat("fa-IR", { dateStyle: "medium", timeStyle: "short" }).format(new Date(value)); } catch (_) { return ""; }
}
function resetLabel(value) {
  const seconds = Math.max(0, Math.floor((new Date(value).getTime() - Date.now()) / 1000));
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  return hours ? `${faNumber.format(hours)} ساعت و ${faNumber.format(minutes)} دقیقه` : `${faNumber.format(minutes)} دقیقه`;
}
async function request(path, options = {}) {
  const method = options.method || "GET";
  const headers = { ...(options.headers || {}) };
  if (options.json !== undefined) {
    headers["Content-Type"] = "application/json";
    options.body = JSON.stringify(options.json);
  }
  if (method !== "GET" && state.csrf) headers["X-CSRF-Token"] = state.csrf;
  const response = await fetch(api(path), {
    method,
    headers,
    body: options.body,
    credentials: "same-origin",
    cache: "no-store",
  });
  const contentType = response.headers.get("content-type") || "";
  const payload = contentType.includes("application/json") ? await response.json().catch(() => ({})) : await response.text();
  if (!response.ok) {
    const error = new Error(payload?.detail || payload?.message || `خطای ارتباط (${response.status})`);
    error.status = response.status;
    error.payload = payload;
    if (response.status === 401 && !path.startsWith("/api/auth/")) showAuth();
    throw error;
  }
  return payload;
}
function setTheme(theme) {
  document.documentElement.dataset.theme = theme;
  document.querySelector('meta[name="theme-color"]').content = theme === "dark" ? "#0b0d12" : "#f5f6fa";
  $("theme-toggle").textContent = theme === "dark" ? "☾" : "☀";
  localStorage.setItem("simorgh-theme", theme);
}
function showAuth() {
  state.user = null;
  $("app-shell").hidden = true;
  $("auth-screen").hidden = false;
}
function showApp() {
  $("auth-screen").hidden = true;
  $("app-shell").hidden = false;
}
function closeModal(id) { $(id).hidden = true; }
function openModal(id) { $(id).hidden = false; }
function switchAuthTab(tab) {
  document.querySelectorAll("[data-auth-tab]").forEach((button) => button.classList.toggle("active", button.dataset.authTab === tab));
  $("login-form").hidden = tab !== "login";
  $("register-form").hidden = tab !== "register";
  $("auth-title").textContent = tab === "login" ? "وارد حسابت شو" : "حساب تازه بساز";
  $("auth-subtitle").textContent = tab === "login" ? "برای ادامه، ایمیل و رمز عبورت را وارد کن." : "چند ثانیه تا شروع گفت‌وگو با سیمرغ فاصله داری.";
}

async function setupGoogle() {
  const config = await request("/api/auth/config").catch(() => ({}));
  const clientId = String(config.google_client_id || "").trim();
  if (!clientId) return;
  $("google-fallback").hidden = true;
  $("google-note").textContent = "حساب گوگل خودت را انتخاب کن.";
  await new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = "https://accounts.google.com/gsi/client";
    script.async = true;
    script.onload = resolve;
    script.onerror = reject;
    document.head.appendChild(script);
  }).catch(() => {
    $("google-fallback").hidden = false;
    $("google-note").textContent = "بارگذاری ورود گوگل ممکن نشد؛ از ایمیل و رمز عبور استفاده کن.";
  });
  if (!window.google?.accounts?.id) return;
  window.google.accounts.id.initialize({
    client_id: clientId,
    callback: async (response) => {
      try {
        const payload = await request("/api/auth/google", { method: "POST", json: { credential: response.credential } });
        await enterApp(payload);
      } catch (error) { toast(error.message); }
    },
  });
  window.google.accounts.id.renderButton($("google-button"), { theme: "outline", size: "large", width: 360, text: "continue_with", locale: "fa" });
}

async function enterApp(authPayload) {
  state.user = authPayload.user;
  state.csrf = authPayload.csrf;
  showApp();
  await loadBootstrap();
}
async function loadBootstrap() {
  const data = await request("/api/bootstrap");
  state.user = data.user;
  state.models = data.models || [];
  state.conversations = data.conversations || [];
  state.notifications = data.notifications || [];
  state.settings = data.settings || {};
  renderUser();
  renderModels();
  renderConversations();
  renderNotifications();
  updateConnection(data.bridge, data.dispatcher);
  if (!state.current) resetConversationView();
}
function renderUser() {
  const user = state.user;
  if (!user) return;
  $("user-name").textContent = user.name || "کاربر";
  $("user-email").textContent = user.email || "";
  $("user-avatar").textContent = (user.name || "س").trim().charAt(0);
  $("welcome-name").textContent = (user.name || "دوست من").split(" ")[0];
  $("profile-name").value = user.name || "";
  const pro = user.plan === "pro_max";
  $("current-plan-name").textContent = pro ? "سیمرغ Pro Max" : "حساب آزاد";
  $("plan-badge").textContent = pro ? "PRO MAX" : "FREE";
}
function renderModels() {
  const select = $("model-select");
  const selected = state.current?.model || select.value || state.models[0]?.id || "simorgh-1";
  select.innerHTML = "";
  state.models.forEach((model) => {
    const option = document.createElement("option");
    option.value = model.id;
    option.disabled = !model.allowed;
    option.textContent = model.name + (model.allowed ? "" : " · اشتراک");
    select.appendChild(option);
  });
  select.value = selected;
  updateUsageLine();
}
function currentModel() {
  const id = state.current?.model || $("model-select").value || "simorgh-1";
  return state.models.find((model) => model.id === id) || state.models[0];
}
function updateUsageLine() {
  const model = currentModel();
  if (!model) return;
  const usage = model.usage || { used: 0, limit: model.limit, remaining: model.limit, reset_at: new Date(Date.now() + 43200000).toISOString() };
  const percent = usage.limit ? Math.min(100, Math.round((usage.used / usage.limit) * 100)) : 0;
  $("usage-line").innerHTML = `<span>${escapeHtml(model.name)} · ${faNumber.format(usage.used)} از ${faNumber.format(usage.limit)} پیام <span class="usage-bar"><i style="width:${percent}%"></i></span></span><span>بازنشانی: ${resetLabel(usage.reset_at)}</span>`;
}
function renderConversations() {
  const list = $("conversation-list");
  list.innerHTML = "";
  if (!state.conversations.length) {
    list.innerHTML = '<div class="muted" style="font-size:10px;padding:12px">هنوز گفت‌وگویی نداری.</div>';
    return;
  }
  state.conversations.forEach((conversation) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = `conversation-item${state.current?.id === conversation.id ? " active" : ""}`;
    const model = state.models.find((item) => item.id === conversation.model);
    button.innerHTML = `<span class="title">${escapeHtml(conversation.title || "گفت‌وگو")}</span><span class="model-tag">${escapeHtml(model?.name || "")}</span>`;
    button.addEventListener("click", () => openConversation(conversation.id));
    list.appendChild(button);
  });
}
function resetConversationView() {
  state.current = null;
  state.messages = [];
  $("conversation-title").textContent = "گفت‌وگوی تازه";
  $("messages").innerHTML = "";
  const empty = document.createElement("div");
  empty.className = "empty-state";
  empty.id = "empty-state";
  empty.innerHTML = `<img src="static/logo.svg" alt="سیمرغ"><p class="eyebrow">دستیار هوشمند سیمرغ</p><h1>سلام، <span>${escapeHtml((state.user?.name || "دوست من").split(" ")[0])}</span></h1><p>پیامت را بنویس؛ پاسخ، فایل و نتیجهٔ کار را همین‌جا تحویل بگیر.</p>`;
  $("messages").appendChild(empty);
  renderConversations();
  renderModels();
  closeSidebar();
}
async function openConversation(id) {
  try {
    const data = await request(`/api/conversations/${id}`);
    state.current = data.conversation;
    state.messages = data.messages || [];
    $("conversation-title").textContent = data.conversation.title || "گفت‌وگو";
    renderModels();
    renderMessages();
    renderConversations();
    closeSidebar();
  } catch (error) { toast(error.message); }
}
function removeEmptyState() {
  $("empty-state")?.remove();
}
function messageNode(message) {
  const isUser = message.role === "user";
  const article = document.createElement("article");
  article.className = `message ${isUser ? "user" : "assistant"}`;
  article.dataset.messageId = message.id;
  const avatar = document.createElement("div");
  avatar.className = "message-avatar";
  avatar.innerHTML = isUser ? escapeHtml((state.user?.name || "ش").charAt(0)) : '<img src="static/logo.svg" alt="سیمرغ">';
  const body = document.createElement("div");
  body.className = "message-body";
  body.innerHTML = `<div class="message-meta"><b>${isUser ? "شما" : "سیمرغ"}</b><span>${timeLabel(message.created_at)}</span></div><div class="bubble"></div>`;
  const bubble = body.querySelector(".bubble");
  bubble.textContent = message.content || "";
  const files = Array.isArray(message.files) ? message.files : [];
  if (files.length) bubble.appendChild(filesNode(files));
  if (!isUser && message.result) {
    const result = message.result;
    const artifacts = [];
    if (result.primary) artifacts.push(result.primary);
    if (Array.isArray(result.artifacts)) artifacts.push(...result.artifacts);
    if (Array.isArray(result.sections)) result.sections.forEach((section) => {
      if (section.primary) artifacts.push(section.primary);
      if (Array.isArray(section.artifacts)) artifacts.push(...section.artifacts);
    });
    const unique = artifacts.filter((item, index) => item?.url && artifacts.findIndex((other) => other.id === item.id) === index);
    if (unique.length) bubble.appendChild(filesNode(unique));
    if (result.music?.source) {
      const music = document.createElement("div");
      music.className = "muted";
      music.style.cssText = "font-size:10px;margin-top:10px";
      music.textContent = `موسیقی: ${result.music.source === "user-provided" ? "فایل انتخابی" : "قطعهٔ اورجینال سیمرغ"}`;
      bubble.appendChild(music);
    }
  }
  article.append(isUser ? body : avatar, isUser ? avatar : body);
  if (!isUser) {
    const actions = document.createElement("div");
    actions.className = "message-actions";
    actions.innerHTML = '<button type="button" data-action="copy">کپی</button><button type="button" data-action="pdf">PDF</button><button type="button" data-action="docx">Word</button><button type="button" data-action="xlsx">Excel</button><button type="button" data-action="pptx">PowerPoint</button><button type="button" data-action="md">Markdown</button><button type="button" data-action="txt">Text</button><button type="button" data-action="json">JSON</button>';
    actions.querySelectorAll("button").forEach((button) => button.addEventListener("click", () => exportMessage(message, button.dataset.action)));
    body.appendChild(actions);
  }
  return article;
}
function filesNode(files) {
  const wrapper = document.createElement("div");
  wrapper.className = "attachments";
  files.forEach((file) => {
    const url = safeUrl(file.url);
    if (!url) return;
    const kind = file.kind || "file";
    if (["video", "image", "audio"].includes(kind)) {
      const media = document.createElement("div");
      media.className = "media-result";
      if (kind === "video") media.innerHTML = `<video controls playsinline preload="metadata" src="${escapeHtml(url)}"></video>`;
      else if (kind === "image") media.innerHTML = `<img loading="lazy" src="${escapeHtml(url)}" alt="${escapeHtml(file.name || "تصویر")}">`;
      else media.innerHTML = `<audio controls preload="metadata" src="${escapeHtml(url)}"></audio>`;
      const caption = document.createElement("a");
      caption.className = "attachment-card";
      caption.href = url;
      caption.target = "_blank";
      caption.rel = "noopener";
      caption.innerHTML = `<span class="file-icon">${kind === "video" ? "▶" : kind === "image" ? "▧" : "♪"}</span><span><b>${escapeHtml(file.name || "فایل")}</b><small>${escapeHtml(kind)}</small></span><span class="download">دانلود</span>`;
      media.appendChild(caption);
      wrapper.appendChild(media);
    } else {
      const link = document.createElement("a");
      link.className = "attachment-card";
      link.href = url;
      link.target = "_blank";
      link.rel = "noopener";
      link.innerHTML = `<span class="file-icon">⇩</span><span><b>${escapeHtml(file.name || "فایل خروجی")}</b><small>${escapeHtml(file.size_bytes ? `${Math.ceil(file.size_bytes / 1024)} KB` : kind)}</small></span><span class="download">دانلود</span>`;
      wrapper.appendChild(link);
    }
  });
  return wrapper;
}
function renderMessages() {
  const container = $("messages");
  container.innerHTML = "";
  if (!state.messages.length) {
    resetConversationView();
    return;
  }
  state.messages.forEach((message) => container.appendChild(messageNode(message)));
  scrollToEnd(true);
}
function scrollToEnd(force = false) {
  const node = $("messages");
  const distance = node.scrollHeight - node.scrollTop - node.clientHeight;
  if (force || distance < 260) requestAnimationFrame(() => { node.scrollTop = node.scrollHeight; });
}
function addTyping() {
  removeEmptyState();
  const article = document.createElement("article");
  article.className = "message assistant";
  article.id = "typing-message";
  article.innerHTML = '<div class="message-avatar"><img src="static/logo.svg" alt="سیمرغ"></div><div class="message-body"><div class="message-meta"><b>سیمرغ</b><span>در حال پاسخ</span></div><div class="bubble"><span class="typing"><i></i><i></i><i></i></span></div></div>';
  $("messages").appendChild(article);
  scrollToEnd(true);
}
function removeTyping() { $("typing-message")?.remove(); }

async function ensureConversation() {
  if (state.current) return state.current;
  const model = $("model-select").value || "simorgh-1";
  const data = await request("/api/conversations", { method: "POST", json: { model } });
  state.current = data.conversation;
  state.conversations.unshift(data.conversation);
  $("conversation-title").textContent = data.conversation.title;
  renderConversations();
  return state.current;
}
async function sendMessage() {
  const input = $("message-input");
  const content = input.value.trim();
  if ((!content && !state.attached.length) || state.busy) return;
  state.busy = true;
  $("send-button").disabled = true;
  try {
    const conversation = await ensureConversation();
    removeEmptyState();
    const temp = {
      id: `temp-${Date.now()}`, role: "user", content, created_at: new Date().toISOString(),
      files: state.attached.map((item) => ({ id: item.id, name: item.name, kind: item.kind, url: item.url, size_bytes: item.size_bytes })),
    };
    state.messages.push(temp);
    $("messages").appendChild(messageNode(temp));
    input.value = "";
    input.style.height = "42px";
    addTyping();
    const payload = await request(`/api/conversations/${conversation.id}/messages`, {
      method: "POST",
      json: { content, file_ids: state.attached.map((item) => item.id) },
    });
    state.attached = [];
    renderAttachment();
    const index = state.models.findIndex((model) => model.id === payload.model.id);
    if (index >= 0) state.models[index].usage = payload.usage;
    updateUsageLine();
    await waitForAnswer(payload.request_id, payload.job.id);
  } catch (error) {
    removeTyping();
    if (error.status === 429) {
      toast(`${error.message} بازنشانی: ${resetLabel(error.payload?.usage?.reset_at || Date.now() + 43200000)}`);
    } else {
      toast(error.message);
    }
    const last = state.messages[state.messages.length - 1];
    if (last?.id?.startsWith("temp-")) {
      state.messages.pop();
      renderMessages();
    }
  } finally {
    state.busy = false;
    $("send-button").disabled = false;
    input.focus();
  }
}
async function waitForAnswer(requestId, jobId) {
  for (let attempt = 0; attempt < 1800; attempt += 1) {
    await new Promise((resolve) => setTimeout(resolve, attempt < 5 ? 600 : 1200));
    try {
      const jobPayload = await request(`/api/jobs/${jobId}`);
      const job = jobPayload.job;
      if (job.status === "completed") {
        const data = await request(`/api/conversations/${state.current.id}`);
        state.current = data.conversation;
        state.messages = data.messages || [];
        removeTyping();
        renderMessages();
        const latest = [...state.conversations.filter((item) => item.id !== state.current.id), state.current];
        state.conversations = latest.sort((a, b) => String(b.updated_at).localeCompare(String(a.updated_at)));
        renderConversations();
        return;
      }
      if (job.status === "failed") throw new Error(job.error || "پاسخ‌گویی انجام نشد.");
    } catch (error) {
      if (error.status === 401) throw error;
      if (attempt > 8) throw error;
    }
  }
  throw new Error("زمان انتظار برای پاسخ تمام شد؛ کمی بعد گفت‌وگو را باز کن.");
}
function renderAttachment() {
  const box = $("attachment-preview");
  if (!state.attached.length) { box.hidden = true; return; }
  box.hidden = false;
  $("attachment-name").textContent = state.attached.map((file) => file.name).join("، ");
}
async function uploadAttachment(file) {
  if (!file) return;
  const body = new FormData();
  body.append("file", file);
  $("attachment-preview").hidden = false;
  $("attachment-name").textContent = `در حال آپلود ${file.name}…`;
  try {
    const payload = await request("/api/upload", { method: "POST", body });
    state.attached.push(payload.file);
    renderAttachment();
  } catch (error) {
    renderAttachment();
    toast(error.message);
  }
}

async function exportMessage(message, format) {
  if (format === "copy") {
    await navigator.clipboard.writeText(message.content || "");
    toast("متن پاسخ کپی شد.");
    return;
  }
  if (format === "pdf") {
    await exportPdf([{ title: "سیمرغ", messages: [message] }], `simorgh-${message.id}.pdf`);
    return;
  }
  if (["docx", "xlsx", "pptx"].includes(format)) {
    await exportOffice(format, [{ title: "سیمرغ", messages: [message] }], `simorgh-${message.id}.${format}`);
    return;
  }
  const content = format === "json" ? JSON.stringify(message, null, 2) : message.content || "";
  const mime = format === "json" ? "application/json;charset=utf-8" : format === "md" ? "text/markdown;charset=utf-8" : "text/plain;charset=utf-8";
  downloadBlob(new Blob([content], { type: mime }), `simorgh-${message.id}.${format}`);
}

function officeParagraphs(groups, docxLib) {
  const { Paragraph, TextRun, HeadingLevel } = docxLib;
  const children = [];
  groups.forEach((group) => {
    children.push(new Paragraph({
      heading: HeadingLevel.HEADING_1,
      bidirectional: true,
      spacing: { after: 220 },
      children: [new TextRun({ text: group.title || "گفت‌وگوی سیمرغ", bold: true, rightToLeft: true, font: "Tahoma" })],
    }));
    group.messages.forEach((message) => {
      children.push(new Paragraph({
        bidirectional: true,
        spacing: { before: 180, after: 80 },
        children: [new TextRun({
          text: message.role === "user" ? "شما" : "سیمرغ",
          bold: true,
          color: "6256A8",
          rightToLeft: true,
          font: "Tahoma",
        })],
      }));
      String(message.content || "").split(/\n/).forEach((line) => {
        children.push(new Paragraph({
          bidirectional: true,
          spacing: { after: 70, line: 360 },
          children: [new TextRun({ text: line || " ", rightToLeft: true, font: "Tahoma", size: 22 })],
        }));
      });
    });
  });
  return children;
}

async function exportOffice(format, groups, filename) {
  try {
    toast(`در حال ساخت ${format.toUpperCase()}…`);
    if (format === "docx") {
      if (!window.docx?.Document) throw new Error("کتابخانهٔ Word بارگذاری نشد؛ صفحه را تازه کن.");
      const document = new window.docx.Document({
        creator: "Simorgh",
        title: "گفت‌وگوی سیمرغ",
        description: "خروجی واقعی گفت‌وگوی سیمرغ",
        sections: [{ properties: {}, children: officeParagraphs(groups, window.docx) }],
      });
      const blob = await window.docx.Packer.toBlob(document);
      downloadBlob(blob, filename);
    } else if (format === "xlsx") {
      if (!window.XLSX?.utils) throw new Error("کتابخانهٔ Excel بارگذاری نشد؛ صفحه را تازه کن.");
      const rows = [["گفت‌وگو", "نقش", "زمان", "متن"]];
      groups.forEach((group) => group.messages.forEach((message) => {
        rows.push([group.title || "گفت‌وگوی سیمرغ", message.role === "user" ? "شما" : "سیمرغ", message.created_at || "", message.content || ""]);
      }));
      const sheet = window.XLSX.utils.aoa_to_sheet(rows);
      sheet["!cols"] = [{ wch: 24 }, { wch: 12 }, { wch: 25 }, { wch: 100 }];
      sheet["!autofilter"] = { ref: `A1:D${Math.max(1, rows.length)}` };
      const workbook = window.XLSX.utils.book_new();
      window.XLSX.utils.book_append_sheet(workbook, sheet, "Simorgh");
      const data = window.XLSX.write(workbook, { bookType: "xlsx", type: "array" });
      downloadBlob(new Blob([data], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }), filename);
    } else if (format === "pptx") {
      if (!window.PptxGenJS) throw new Error("کتابخانهٔ PowerPoint بارگذاری نشد؛ صفحه را تازه کن.");
      const pptx = new window.PptxGenJS();
      pptx.layout = "LAYOUT_WIDE";
      pptx.author = "Simorgh";
      pptx.company = "Simorgh";
      pptx.subject = "گفت‌وگوی سیمرغ";
      pptx.title = groups[0]?.title || "گفت‌وگوی سیمرغ";
      pptx.lang = "fa-IR";
      const titleSlide = pptx.addSlide();
      titleSlide.background = { color: "11131A" };
      titleSlide.addText("سیمرغ", { x: 0.7, y: 1.6, w: 11.9, h: 0.8, fontFace: "Tahoma", fontSize: 34, bold: true, color: "A78BFA", align: "right", rtlMode: true });
      titleSlide.addText(groups[0]?.title || "گفت‌وگو", { x: 0.7, y: 2.6, w: 11.9, h: 1.2, fontFace: "Tahoma", fontSize: 24, color: "FFFFFF", align: "right", rtlMode: true, fit: "shrink" });
      groups.forEach((group) => group.messages.forEach((message) => {
        const content = String(message.content || "");
        const chunks = content.match(/[\s\S]{1,1100}(?:\s|$)|[\s\S]{1,1100}/g) || [""];
        chunks.slice(0, 12).forEach((chunk, index) => {
          const slide = pptx.addSlide();
          slide.background = { color: message.role === "user" ? "F0EDFF" : "F7F8FC" };
          slide.addText(`${group.title || "گفت‌وگو"} · ${message.role === "user" ? "شما" : "سیمرغ"}${chunks.length > 1 ? ` (${index + 1}/${chunks.length})` : ""}`, {
            x: 0.55, y: 0.35, w: 12.2, h: 0.55, fontFace: "Tahoma", fontSize: 16, bold: true,
            color: "6256A8", align: "right", rtlMode: true,
          });
          slide.addText(chunk.trim(), {
            x: 0.55, y: 1.15, w: 12.2, h: 5.75, fontFace: "Tahoma", fontSize: 19,
            color: "171923", align: "right", valign: "top", rtlMode: true, fit: "shrink", margin: 0.08,
            breakLine: false,
          });
        });
      }));
      await pptx.writeFile({ fileName: filename, compression: true });
    }
    toast("فایل خروجی ساخته شد.");
  } catch (error) {
    toast(error.message || "ساخت فایل انجام نشد.");
  }
}
function downloadBlob(blob, name) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = name;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}
async function exportConversation(format) {
  if (!state.current) { toast("هنوز گفت‌وگویی برای خروجی نیست."); return; }
  if (format === "pdf") {
    await exportPdf([{ title: state.current.title, messages: state.messages }], `simorgh-${state.current.id}.pdf`);
  } else if (["docx", "xlsx", "pptx"].includes(format)) {
    await exportOffice(format, [{ title: state.current.title, messages: state.messages }], `simorgh-${state.current.id}.${format}`);
  } else {
    const anchor = document.createElement("a");
    anchor.href = api(`/api/conversations/${state.current.id}/export?format=${format}`);
    anchor.download = `simorgh-${state.current.id}.${format}`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
  }
  closeModal("export-modal");
}
async function exportPdf(groups, filename) {
  if (!window.html2canvas || !window.jspdf?.jsPDF) {
    toast("کتابخانهٔ PDF بارگذاری نشد؛ صفحه را تازه کن.");
    return;
  }
  toast("در حال ساخت PDF…");
  const host = document.createElement("div");
  host.style.cssText = "position:fixed;left:-10000px;top:0;width:794px;background:#fff;color:#171923;padding:48px;direction:rtl;font-family:Tahoma,Arial,sans-serif;z-index:-1";
  const brand = document.createElement("div");
  brand.style.cssText = "display:flex;align-items:center;gap:12px;border-bottom:2px solid #6d5ce7;padding-bottom:18px;margin-bottom:24px";
  brand.innerHTML = '<img src="static/logo.svg" width="44" height="44" alt=""><div><b style="font-size:23px">سیمرغ</b><div style="font-size:10px;color:#777;margin-top:4px">خروجی گفت‌وگو · ' + escapeHtml(new Intl.DateTimeFormat("fa-IR", { dateStyle: "medium" }).format(new Date())) + "</div></div>";
  host.appendChild(brand);
  groups.forEach((group) => {
    const title = document.createElement("h2");
    title.textContent = group.title || "گفت‌وگو";
    title.style.cssText = "font-size:18px;margin:0 0 18px";
    host.appendChild(title);
    group.messages.forEach((message) => {
      const block = document.createElement("section");
      block.style.cssText = `margin:0 0 14px;padding:15px 17px;border-radius:12px;background:${message.role === "user" ? "#eeeafd" : "#f5f6f8"};border:1px solid #e3e4ea`;
      const meta = document.createElement("b");
      meta.textContent = message.role === "user" ? "شما" : "سیمرغ";
      meta.style.cssText = "display:block;font-size:11px;color:#6256a8;margin-bottom:7px";
      const content = document.createElement("div");
      content.textContent = message.content || "";
      content.style.cssText = "font-size:13px;line-height:2;white-space:pre-wrap;overflow-wrap:anywhere";
      block.append(meta, content);
      host.appendChild(block);
    });
  });
  document.body.appendChild(host);
  try {
    const canvas = await window.html2canvas(host, { scale: 2, backgroundColor: "#ffffff", useCORS: true, logging: false });
    const { jsPDF } = window.jspdf;
    const pdf = new jsPDF({ unit: "pt", format: "a4", compress: true });
    const pageWidth = 595.28;
    const pageHeight = 841.89;
    const sliceHeight = Math.floor(canvas.width * pageHeight / pageWidth);
    let offset = 0;
    let page = 0;
    while (offset < canvas.height) {
      const height = Math.min(sliceHeight, canvas.height - offset);
      const pageCanvas = document.createElement("canvas");
      pageCanvas.width = canvas.width;
      pageCanvas.height = height;
      const context = pageCanvas.getContext("2d");
      context.fillStyle = "#fff";
      context.fillRect(0, 0, pageCanvas.width, pageCanvas.height);
      context.drawImage(canvas, 0, offset, canvas.width, height, 0, 0, canvas.width, height);
      if (page > 0) pdf.addPage();
      pdf.addImage(pageCanvas.toDataURL("image/jpeg", 0.94), "JPEG", 0, 0, pageWidth, height * pageWidth / canvas.width, undefined, "FAST");
      offset += height;
      page += 1;
    }
    pdf.save(filename);
    toast("فایل PDF ساخته شد.");
  } catch (error) {
    toast("ساخت PDF انجام نشد؛ از خروجی Markdown استفاده کن.");
  } finally {
    host.remove();
  }
}

function renderNotifications() {
  const list = $("notifications-list");
  list.innerHTML = "";
  $("notification-dot").hidden = !state.notifications.length;
  if (!state.notifications.length) {
    list.innerHTML = '<div class="muted" style="font-size:12px">اعلان تازه‌ای نداری.</div>';
    return;
  }
  state.notifications.forEach((item) => {
    const node = document.createElement("div");
    node.className = "notification-item";
    node.innerHTML = `<b>${escapeHtml(item.title)}</b><p>${escapeHtml(item.body)}</p>${item.url ? `<a href="${escapeHtml(safeUrl(item.url))}" target="_blank" rel="noopener">باز کردن پیوست</a>` : ""}<small class="muted">${dateLabel(item.created_at)}</small>`;
    list.appendChild(node);
  });
}
async function openBilling() {
  openModal("billing-modal");
  const root = $("billing-content");
  root.innerHTML = '<div class="muted">در حال دریافت پلن‌ها…</div>';
  try {
    const data = await request("/api/billing/plans");
    $("billing-status").textContent = data.enabled
      ? "پس از انتخاب پلن، چهار رقم آخر کارت و ایمیل رسید را وارد کن؛ اشتراک بعد از تأیید مدیریت فعال می‌شود."
      : "بخش خرید اشتراک فعلاً توسط مدیریت بسته شده است. سهمیهٔ آزاد حساب تو همچنان فعال است.";
    if (!data.enabled) {
      root.innerHTML = '<div class="plan-grid"><div class="plan-option"><b>سیمرغ ۱</b><small>۱۸ پیام در هر ۱۲ ساعت</small><div class="price">آزاد</div></div><div class="plan-option"><b>سیمرغ ۱ Pro</b><small>۱۰ پیام در هر ۱۲ ساعت</small><div class="price">آزاد</div></div><div class="plan-option"><b>سیمرغ ۱ Pro Max</b><small>به‌زودی با اشتراک</small><div class="price">به‌زودی</div></div></div>';
      return;
    }
    const plans = Object.entries(data.plans || {});
    root.innerHTML = `<div class="plan-grid">${plans.map(([id, plan]) => `<button type="button" class="plan-option" data-plan="${escapeHtml(id)}"><b>${escapeHtml(plan.name)}</b><small>${faNumber.format(plan.days || 30)} روز اعتبار</small><div class="price">${faNumber.format(plan.price || 0)} تومان</div></button>`).join("")}</div><div id="billing-step"></div>`;
    root.querySelectorAll("[data-plan]").forEach((button) => button.addEventListener("click", () => showBillingStep(button.dataset.plan, data)));
  } catch (error) {
    root.innerHTML = `<div class="muted">${escapeHtml(error.message)}</div>`;
  }
}
function showBillingStep(planId, data) {
  const step = $("billing-step");
  step.innerHTML = `<form class="stack-form" id="billing-form" style="margin-top:16px"><label>چهار رقم آخر کارت<input name="card_last4" inputmode="numeric" pattern="[0-9]{4}" maxlength="4" required dir="ltr" placeholder="1234"></label><label>ایمیل رسید<input name="receipt_email" type="email" required value="${escapeHtml(state.user.email)}" dir="ltr"></label>${data.payment_card ? `<div class="billing-status">واریز به کارت:<br><b dir="ltr">${escapeHtml(data.payment_card)}</b><br>${escapeHtml(data.payment_card_holder || "")}</div>` : ""}<button class="primary-button" type="submit">ثبت و مرحلهٔ بعد</button></form>`;
  $("billing-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    const form = new FormData(event.target);
    try {
      const payload = await request("/api/billing/requests", { method: "POST", json: { plan: planId, card_last4: form.get("card_last4"), receipt_email: form.get("receipt_email") } });
      step.innerHTML = `<form class="stack-form" id="receipt-form"><label>تصویر یا PDF رسید<input name="receipt" type="file" accept=".jpg,.jpeg,.png,.webp,.pdf" required></label><button class="primary-button" type="submit">ارسال رسید برای بررسی</button></form>`;
      $("receipt-form").addEventListener("submit", async (receiptEvent) => {
        receiptEvent.preventDefault();
        const receiptForm = new FormData(receiptEvent.target);
        const response = await fetch(api(`/api/billing/requests/${payload.request.id}/receipt`), {
          method: "POST", headers: { "X-CSRF-Token": state.csrf }, body: receiptForm, credentials: "same-origin",
        });
        const result = await response.json().catch(() => ({}));
        if (!response.ok) { toast(result.detail || "ارسال رسید انجام نشد."); return; }
        step.innerHTML = '<div class="billing-status">رسید ثبت شد. بعد از تأیید مدیریت، اشتراک روی همین حساب فعال می‌شود.</div>';
      });
    } catch (error) { toast(error.message); }
  });
}
function updateConnection(bridge, dispatcher) {
  const workerOnline = Number(dispatcher?.online_workers || 0) > 0;
  const online = Boolean(bridge?.online) || workerOnline;
  $("connection-status").classList.toggle("online", online);
  $("connection-status").textContent = workerOnline
    ? "آنلاین · Worker آمادهٔ پاسخ"
    : online
      ? "آنلاین · دستیار متصل"
      : "در انتظار اتصال ایجنت";
}
async function loadSupportTickets() {
  const data = await request("/api/support/tickets");
  state.tickets = data.tickets || [];
  renderSupportTickets();
}
function renderSupportTickets() {
  const list = $("support-list");
  list.innerHTML = state.tickets.map((ticket) => `<div class="notification-item"><b>${escapeHtml(ticket.subject)}</b><p>${escapeHtml(ticket.message)}</p>${ticket.admin_response ? `<p><b>پاسخ پشتیبانی:</b> ${escapeHtml(ticket.admin_response)}</p>` : ""}<small class="muted">${dateLabel(ticket.created_at)} · ${ticket.status === "open" ? "در انتظار پاسخ" : "پاسخ داده شده"}</small></div>`).join("") || '<div class="muted" style="font-size:12px">هنوز درخواستی ثبت نکرده‌ای.</div>';
}
async function openSupport() {
  openModal("support-modal");
  try { await loadSupportTickets(); } catch (error) { toast(error.message); }
}
function closeSidebar() {
  $("sidebar").classList.remove("open");
  $("sidebar-scrim").classList.remove("visible");
}
function openSidebar() {
  $("sidebar").classList.add("open");
  $("sidebar-scrim").classList.add("visible");
}

async function openMeetings() {
  openModal("meeting-modal");
  $("meeting-home").hidden = false;
  $("meeting-room").hidden = true;
  $("meeting-model-select").innerHTML = state.models.map((model) => `<option value="${escapeHtml(model.id)}" ${model.allowed ? "" : "disabled"}>${escapeHtml(model.name)}${model.allowed ? "" : " · اشتراک"}</option>`).join("");
  $("meeting-model-select").value = currentModel()?.id || "simorgh-1";
  try {
    const [meetings, agents] = await Promise.all([request("/api/meetings"), request("/api/agents/available")]);
    state.meetings = meetings.meetings || [];
    state.availableAgents = agents.agents || [];
    renderMeetingList();
    const select = $("meeting-agent-select");
    select.innerHTML = state.availableAgents.length
      ? state.availableAgents.map((agent) => `<option value="${escapeHtml(agent.id)}">${escapeHtml(agent.name)} · ${agent.online ? "آنلاین" : "آفلاین"}</option>`).join("")
      : '<option value="">ایجنتی متصل نیست</option>';
    $("start-agent-meeting").disabled = !state.availableAgents.length;
  } catch (error) { toast(error.message); }
}
function renderMeetingList() {
  $("meeting-list").innerHTML = state.meetings.map((meeting) => {
    const last = (meeting.messages || []).slice(-1)[0];
    return `<button type="button" class="compact-item meeting-list-item" data-meeting="${meeting.id}"><span class="grow"><b>${escapeHtml(meeting.title)}</b><small>${escapeHtml(last?.content?.slice(0, 90) || "هنوز پیامی ندارد")}</small></span><span class="status-pill ${meeting.status === "active" ? "success" : ""}">${meeting.status === "active" ? "فعال" : "بسته"}</span></button>`;
  }).join("") || '<div class="muted" style="font-size:12px">هنوز جلسه‌ای نداری.</div>';
}
function renderMeetingRoom(meeting) {
  state.activeMeeting = meeting;
  $("meeting-home").hidden = true;
  $("meeting-room").hidden = false;
  $("meeting-room-title").textContent = meeting.title;
  $("meeting-room-form").hidden = meeting.status !== "active";
  $("end-meeting-button").hidden = meeting.status !== "active";
  const root = $("meeting-room-messages");
  root.innerHTML = (meeting.messages || []).map((message) => {
    const role = message.role || "agent";
    const label = role === "user" ? "شما" : role === "assistant" ? "سیمرغ" : "ایجنت";
    return `<div class="meeting-bubble ${escapeHtml(role)}"><small>${label} · ${timeLabel(message.created_at)}</small>${escapeHtml(message.content)}</div>`;
  }).join("") || '<div class="muted" style="text-align:center;margin:auto">اولین پیام جلسه را بفرست.</div>';
  root.scrollTop = root.scrollHeight;
}
async function openUserMeeting(id) {
  try {
    const data = await request(`/api/meetings/${id}`);
    renderMeetingRoom(data.meeting);
    clearInterval(state.meetingPoll);
    state.meetingPoll = setInterval(async () => {
      if (!state.activeMeeting || $("meeting-modal").hidden) return;
      try {
        const latest = await request(`/api/meetings/${state.activeMeeting.id}`);
        renderMeetingRoom(latest.meeting);
      } catch (_) {}
    }, 2500);
  } catch (error) { toast(error.message); }
}
async function startUserMeeting(type) {
  const body = { type };
  if (type === "agent") body.agent_id = $("meeting-agent-select").value;
  else body.model = $("meeting-model-select").value;
  if (type === "agent" && !body.agent_id) { toast("ایجنتی برای جلسه انتخاب نشده است."); return; }
  try {
    const data = await request("/api/meetings", { method: "POST", json: body });
    await openUserMeeting(data.meeting.id);
  } catch (error) { toast(error.message); }
}
function closeMeetingRoom() {
  clearInterval(state.meetingPoll);
  state.meetingPoll = null;
  state.activeMeeting = null;
  $("meeting-room").hidden = true;
  $("meeting-home").hidden = false;
  openMeetings();
}

// Events
$("theme-toggle").addEventListener("click", () => setTheme(document.documentElement.dataset.theme === "dark" ? "light" : "dark"));
$("new-chat").addEventListener("click", resetConversationView);
$("menu-button").addEventListener("click", openSidebar);
$("sidebar-close").addEventListener("click", closeSidebar);
$("sidebar-scrim").addEventListener("click", closeSidebar);
$("model-select").addEventListener("change", () => {
  if (state.current) {
    toast("مدل برای گفت‌وگوی تازه اعمال شد.");
    resetConversationView();
  }
  updateUsageLine();
});
$("composer").addEventListener("submit", (event) => { event.preventDefault(); sendMessage(); });
$("message-input").addEventListener("keydown", (event) => {
  if (event.key === "Enter" && !event.shiftKey) { event.preventDefault(); $("composer").requestSubmit(); }
});
$("message-input").addEventListener("input", (event) => {
  event.target.style.height = "42px";
  event.target.style.height = `${Math.min(170, event.target.scrollHeight)}px`;
});
$("attach-button").addEventListener("click", () => $("file-input").click());
$("file-input").addEventListener("change", (event) => {
  const file = event.target.files?.[0];
  event.target.value = "";
  uploadAttachment(file);
});
$("attachment-remove").addEventListener("click", () => { state.attached = []; renderAttachment(); });
$("profile-button").addEventListener("click", () => openModal("profile-modal"));
$("support-button").addEventListener("click", () => { closeModal("profile-modal"); openSupport(); });
$("support-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = new FormData(event.target);
  try {
    await request("/api/support/tickets", { method: "POST", json: { subject: form.get("subject"), message: form.get("message"), conversation_id: state.current?.id || "" } });
    event.target.reset();
    toast("درخواست تو برای مدیریت ثبت شد.");
    await loadSupportTickets();
  } catch (error) { toast(error.message); }
});
$("plan-card").addEventListener("click", openBilling);
$("notifications-button").addEventListener("click", () => { renderNotifications(); openModal("notifications-modal"); });
$("meeting-button").addEventListener("click", openMeetings);
$("start-assistant-meeting").addEventListener("click", () => startUserMeeting("assistant"));
$("start-agent-meeting").addEventListener("click", () => startUserMeeting("agent"));
$("back-to-meetings").addEventListener("click", closeMeetingRoom);
$("meeting-list").addEventListener("click", (event) => {
  const item = event.target.closest("[data-meeting]");
  if (item) openUserMeeting(item.dataset.meeting);
});
$("end-meeting-button").addEventListener("click", async () => {
  if (!state.activeMeeting) return;
  try {
    const data = await request(`/api/meetings/${state.activeMeeting.id}/close`, { method: "POST", json: {} });
    renderMeetingRoom(data.meeting);
  } catch (error) { toast(error.message); }
});
$("meeting-room-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!state.activeMeeting) return;
  const input = $("meeting-room-input");
  const content = input.value.trim();
  if (!content) return;
  input.value = "";
  try {
    const data = await request(`/api/meetings/${state.activeMeeting.id}/messages`, { method: "POST", json: { content } });
    renderMeetingRoom(data.meeting);
    if (data.usage) {
      const model = state.models.find((item) => item.id === state.activeMeeting.model);
      if (model) { model.usage = data.usage; updateUsageLine(); }
    }
  } catch (error) { toast(error.message); input.value = content; }
});
$("export-button").addEventListener("click", () => openModal("export-modal"));
document.querySelectorAll("[data-close-modal]").forEach((button) => button.addEventListener("click", () => button.closest(".modal").hidden = true));
document.querySelectorAll(".modal").forEach((modal) => modal.addEventListener("click", (event) => { if (event.target === modal) modal.hidden = true; }));
document.querySelectorAll("[data-export]").forEach((button) => button.addEventListener("click", () => exportConversation(button.dataset.export)));
document.querySelectorAll("[data-auth-tab]").forEach((button) => button.addEventListener("click", () => switchAuthTab(button.dataset.authTab)));
$("login-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = new FormData(event.target);
  const button = event.target.querySelector("button[type=submit]");
  button.disabled = true;
  try {
    const payload = await request("/api/auth/login", { method: "POST", json: { email: form.get("email"), password: form.get("password") } });
    await enterApp(payload);
  } catch (error) { toast(error.message); } finally { button.disabled = false; }
});
$("register-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = new FormData(event.target);
  const button = event.target.querySelector("button[type=submit]");
  button.disabled = true;
  try {
    const payload = await request("/api/auth/register", { method: "POST", json: { name: form.get("name"), email: form.get("email"), password: form.get("password") } });
    await enterApp(payload);
  } catch (error) { toast(error.message); } finally { button.disabled = false; }
});
$("profile-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = new FormData(event.target);
  try {
    const payload = await request("/api/auth/profile", { method: "PATCH", json: { name: form.get("name"), password: form.get("password") } });
    state.user = payload.user;
    renderUser();
    closeModal("profile-modal");
    toast("تنظیمات حساب ذخیره شد.");
  } catch (error) { toast(error.message); }
});
$("logout-button").addEventListener("click", async () => {
  try { await request("/api/auth/logout", { method: "POST", json: {} }); } catch (_) {}
  location.reload();
});
const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
if (SpeechRecognition) {
  const recognition = new SpeechRecognition();
  recognition.lang = "fa-IR";
  recognition.interimResults = true;
  let listening = false;
  $("mic-button").addEventListener("click", () => {
    if (listening) { recognition.stop(); return; }
    try { recognition.start(); } catch (_) { toast("میکروفون در دسترس نیست."); }
  });
  recognition.addEventListener("start", () => { listening = true; });
  recognition.addEventListener("end", () => { listening = false; });
  recognition.addEventListener("result", (event) => {
    $("message-input").value = Array.from(event.results).map((result) => result[0]?.transcript || "").join("");
    $("message-input").dispatchEvent(new Event("input"));
  });
  recognition.addEventListener("error", () => toast("گفتار دریافت نشد؛ می‌توانی تایپ کنی."));
} else {
  $("mic-button").hidden = true;
}

async function checkHealth() {
  try {
    const health = await request("/api/health");
    updateConnection(health.agent_bridge, health.dispatcher);
  } catch (_) {
    $("connection-status").classList.remove("online");
    $("connection-status").textContent = "ارتباط قطع است";
  }
}
(async function boot() {
  const savedTheme = localStorage.getItem("simorgh-theme");
  setTheme(savedTheme || (matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark"));
  setupGoogle();
  try {
    const me = await request("/api/auth/me");
    if (!me.authenticated) { showAuth(); return; }
    state.user = me.user;
    state.csrf = me.csrf;
    showApp();
    await loadBootstrap();
  } catch (_) {
    showAuth();
  }
  checkHealth();
  setInterval(checkHealth, 30000);
})();
