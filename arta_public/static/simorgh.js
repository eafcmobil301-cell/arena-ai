var __defProp = Object.defineProperty;
var __getOwnPropSymbols = Object.getOwnPropertySymbols;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __propIsEnum = Object.prototype.propertyIsEnumerable;
var __defNormalProp = (obj, key, value) => key in obj ? __defProp(obj, key, { enumerable: true, configurable: true, writable: true, value }) : obj[key] = value;
var __spreadValues = (a, b) => {
  for (var prop in b || (b = {}))
    if (__hasOwnProp.call(b, prop))
      __defNormalProp(a, prop, b[prop]);
  if (__getOwnPropSymbols)
    for (var prop of __getOwnPropSymbols(b)) {
      if (__propIsEnum.call(b, prop))
        __defNormalProp(a, prop, b[prop]);
    }
  return a;
};
const $ = (id) => document.getElementById(id);
const API_BASE = location.pathname === "/arta-studio" || location.pathname.startsWith("/arta-studio/") ? "/arta-studio" : "";
const api = (path) => `${API_BASE}${path}`;
const faNumber = new Intl.NumberFormat("fa-IR");
const savedFocusMode = localStorage.getItem("simorgh-focus-mode");
const state = {
  arenaMode: true,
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
  worklogSignature: "",
  agentOptions: [],
  selectedTool: "",
  toolCategory: "\u0647\u0645\u0647",
  focusMode: savedFocusMode === null ? true : savedFocusMode === "1",
  agentOnline: null,
  activeJob: null
};
let toastTimer = null;
function applyFocusMode() {
  document.body.classList.toggle("focus-mode", state.focusMode);
  const toggle = $("focus-toggle");
  if (toggle) {
    toggle.setAttribute("aria-pressed", state.focusMode ? "true" : "false");
    toggle.title = state.focusMode ? "حالت ۱۰۰٪ سیمرغ فعال است؛ برای جزئیات فنی بزن" : "حالت فنی فعال است؛ برای نمای ساده بزن";
  }
  const label = $("focus-toggle-label");
  if (label) label.textContent = state.focusMode ? "سیمرغ ۱۰۰٪" : "نمای فنی";
  const description = $("welcome-description");
  if (description) description.textContent = state.focusMode
    ? "فقط بگو چه می‌خواهی؛ سیمرغ می‌خواند، انجام می‌دهد و فایل نهایی را همین‌جا می‌آورد. بدون کد و جزئیات فنی."
    : "پیامت را بنویس؛ مسیر اجرا، ابزارها و جزئیات فنی را هم در نمای پیشرفته می‌بینی.";
  const input = $("message-input");
  if (input) input.placeholder = state.focusMode ? "فقط بگو چه می‌خواهی؛ بقیه‌اش با سیمرغ…" : "برای سیمرغ بنویس…";
  if (state.focusMode) {
    state.selectedTool = "";
    if ($("tool-context")) updateToolContext();
  }
}
function escapeHtml(value) {
  return String(value != null ? value : "").replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;" })[char]);
}
function safeUrl(value) {
  if (!value || typeof value !== "string") return "";
  if (value.startsWith("/arta-studio/api/") || value.startsWith("/api/")) return value;
  try {
    const url = new URL(value, location.origin);
    return ["https:", "http:"].includes(url.protocol) ? url.href : "";
  } catch (_) {
    return "";
  }
}
function toast(text) {
  const node = $("toast");
  node.textContent = text;
  node.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    node.hidden = true;
  }, 4500);
}
function timeLabel(value) {
  try {
    return new Intl.DateTimeFormat("fa-IR", { hour: "2-digit", minute: "2-digit" }).format(new Date(value));
  } catch (_) {
    return "";
  }
}
function dateLabel(value) {
  try {
    return new Intl.DateTimeFormat("fa-IR", { dateStyle: "medium", timeStyle: "short" }).format(new Date(value));
  } catch (_) {
    return "";
  }
}
function resetLabel(value) {
  const seconds = Math.max(0, Math.floor((new Date(value).getTime() - Date.now()) / 1e3));
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor(seconds % 3600 / 60);
  return hours ? `${faNumber.format(hours)} \u0633\u0627\u0639\u062A \u0648 ${faNumber.format(minutes)} \u062F\u0642\u06CC\u0642\u0647` : `${faNumber.format(minutes)} \u062F\u0642\u06CC\u0642\u0647`;
}
async function request(path, options = {}) {
  const method = options.method || "GET";
  const headers = __spreadValues({}, options.headers || {});
  if (options.json !== void 0) {
    headers["Content-Type"] = "application/json";
    options.body = JSON.stringify(options.json);
  }
  if (method !== "GET" && state.csrf) headers["X-CSRF-Token"] = state.csrf;
  const response = await fetch(api(path), {
    method,
    headers,
    body: options.body,
    credentials: "same-origin",
    cache: "no-store"
  });
  const contentType = response.headers.get("content-type") || "";
  const payload = contentType.includes("application/json") ? await response.json().catch(() => ({})) : await response.text();
  if (!response.ok) {
    const error = new Error((payload == null ? void 0 : payload.detail) || (payload == null ? void 0 : payload.message) || `\u062E\u0637\u0627\u06CC \u0627\u0631\u062A\u0628\u0627\u0637 (${response.status})`);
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
  $("theme-toggle").textContent = theme === "dark" ? "\u263E" : "\u2600";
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
function closeModal(id) {
  $(id).hidden = true;
}
function openModal(id) {
  $(id).hidden = false;
}
function switchAuthTab(tab) {
  document.querySelectorAll("[data-auth-tab]").forEach((button) => button.classList.toggle("active", button.dataset.authTab === tab));
  $("login-form").hidden = tab !== "login";
  $("register-form").hidden = tab !== "register";
  $("auth-title").textContent = tab === "login" ? "\u0648\u0627\u0631\u062F \u062D\u0633\u0627\u0628\u062A \u0634\u0648" : "\u062D\u0633\u0627\u0628 \u062A\u0627\u0632\u0647 \u0628\u0633\u0627\u0632";
  $("auth-subtitle").textContent = tab === "login" ? "\u0628\u0631\u0627\u06CC \u0627\u062F\u0627\u0645\u0647\u060C \u0627\u06CC\u0645\u06CC\u0644 \u0648 \u0631\u0645\u0632 \u0639\u0628\u0648\u0631\u062A \u0631\u0627 \u0648\u0627\u0631\u062F \u06A9\u0646." : "\u0686\u0646\u062F \u062B\u0627\u0646\u06CC\u0647 \u062A\u0627 \u0634\u0631\u0648\u0639 \u06AF\u0641\u062A\u200C\u0648\u06AF\u0648 \u0628\u0627 \u0633\u06CC\u0645\u0631\u063A \u0641\u0627\u0635\u0644\u0647 \u062F\u0627\u0631\u06CC.";
}
async function setupGoogle() {
  var _a, _b;
  const config = await request("/api/auth/config").catch(() => ({}));
  const clientId = String(config.google_client_id || "").trim();
  if (!clientId) return;
  $("google-fallback").hidden = true;
  $("google-note").textContent = "\u062D\u0633\u0627\u0628 \u06AF\u0648\u06AF\u0644 \u062E\u0648\u062F\u062A \u0631\u0627 \u0627\u0646\u062A\u062E\u0627\u0628 \u06A9\u0646.";
  await new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = "https://accounts.google.com/gsi/client";
    script.async = true;
    script.onload = resolve;
    script.onerror = reject;
    document.head.appendChild(script);
  }).catch(() => {
    $("google-fallback").hidden = false;
    $("google-note").textContent = "\u0628\u0627\u0631\u06AF\u0630\u0627\u0631\u06CC \u0648\u0631\u0648\u062F \u06AF\u0648\u06AF\u0644 \u0645\u0645\u06A9\u0646 \u0646\u0634\u062F\u061B \u0627\u0632 \u0627\u06CC\u0645\u06CC\u0644 \u0648 \u0631\u0645\u0632 \u0639\u0628\u0648\u0631 \u0627\u0633\u062A\u0641\u0627\u062F\u0647 \u06A9\u0646.";
  });
  if (!((_b = (_a = window.google) == null ? void 0 : _a.accounts) == null ? void 0 : _b.id)) return;
  window.google.accounts.id.initialize({
    client_id: clientId,
    callback: async (response) => {
      try {
        const payload = await request("/api/auth/google", { method: "POST", json: { credential: response.credential } });
        await enterApp(payload);
      } catch (error) {
        toast(error.message);
      }
    }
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
  state.agentOptions = data.agent_options || [];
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
  $("user-name").textContent = user.name || "\u06A9\u0627\u0631\u0628\u0631";
  $("user-email").textContent = user.email || "";
  $("user-avatar").textContent = (user.name || "\u0633").trim().charAt(0);
  $("welcome-name").textContent = (user.name || "\u062F\u0648\u0633\u062A \u0645\u0646").split(" ")[0];
  $("profile-name").value = user.name || "";
  const pro = user.plan === "pro_max";
  $("current-plan-name").textContent = pro ? "\u0633\u06CC\u0645\u0631\u063A Pro Max" : "\u062D\u0633\u0627\u0628 \u0622\u0632\u0627\u062F";
  $("plan-badge").textContent = pro ? "PRO MAX" : "FREE";
}
function renderModels() {
  var _a, _b;
  const select = $("model-select");
  const selected = ((_a = state.current) == null ? void 0 : _a.model) || select.value || ((_b = state.models[0]) == null ? void 0 : _b.id) || "simorgh-1";
  select.innerHTML = "";
  state.models.forEach((model) => {
    const option = document.createElement("option");
    option.value = model.id;
    option.disabled = !model.allowed;
    option.textContent = model.name + (model.allowed ? "" : " \xB7 \u0627\u0634\u062A\u0631\u0627\u06A9");
    select.appendChild(option);
  });
  select.value = selected;
  updateUsageLine();
}
function currentModel() {
  var _a;
  const id = ((_a = state.current) == null ? void 0 : _a.model) || $("model-select").value || "simorgh-1";
  return state.models.find((model) => model.id === id) || state.models[0];
}
function updateUsageLine() {
  const model = currentModel();
  if (!model) return;
  const usage = model.usage || { used: 0, limit: model.limit, remaining: model.limit, reset_at: new Date(Date.now() + 432e5).toISOString() };
  const percent = usage.limit ? Math.min(100, Math.round(usage.used / usage.limit * 100)) : 0;
  $("usage-line").innerHTML = `<span>${escapeHtml(model.name)} \xB7 ${faNumber.format(usage.used)} \u0627\u0632 ${faNumber.format(usage.limit)} \u067E\u06CC\u0627\u0645 <span class="usage-bar"><i style="width:${percent}%"></i></span></span><span>\u0628\u0627\u0632\u0646\u0634\u0627\u0646\u06CC: ${resetLabel(usage.reset_at)}</span>`;
}
function renderConversations() {
  const list = $("conversation-list");
  list.innerHTML = "";
  if (!state.conversations.length) {
    list.innerHTML = '<div class="muted" style="font-size:10px;padding:12px">\u0647\u0646\u0648\u0632 \u06AF\u0641\u062A\u200C\u0648\u06AF\u0648\u06CC\u06CC \u0646\u062F\u0627\u0631\u06CC.</div>';
    return;
  }
  state.conversations.forEach((conversation) => {
    var _a;
    const button = document.createElement("button");
    button.type = "button";
    button.className = `conversation-item${((_a = state.current) == null ? void 0 : _a.id) === conversation.id ? " active" : ""}`;
    const model = state.models.find((item) => item.id === conversation.model);
    button.innerHTML = `<span class="title">${escapeHtml(conversation.title || "\u06AF\u0641\u062A\u200C\u0648\u06AF\u0648")}</span><span class="model-tag">${escapeHtml((model == null ? void 0 : model.name) || "")}</span>`;
    button.addEventListener("click", () => openConversation(conversation.id));
    list.appendChild(button);
  });
}
function resetConversationView() {
  var _a;
  state.current = null;
  state.messages = [];
  $("conversation-title").textContent = "\u06AF\u0641\u062A\u200C\u0648\u06AF\u0648\u06CC \u062A\u0627\u0632\u0647";
  $("messages").innerHTML = "";
  const empty = document.createElement("div");
  empty.className = "empty-state";
  empty.id = "empty-state";
  empty.innerHTML = `<img src="static/logo-site.svg" alt="\u0633\u06CC\u0645\u0631\u063A"><p class="eyebrow">\u062F\u0633\u062A\u06CC\u0627\u0631 \u0647\u0648\u0634\u0645\u0646\u062F \u0633\u06CC\u0645\u0631\u063A</p><h1>\u0633\u0644\u0627\u0645\u060C <span>${escapeHtml((((_a = state.user) == null ? void 0 : _a.name) || "\u062F\u0648\u0633\u062A \u0645\u0646").split(" ")[0])}</span></h1><p>\u067E\u06CC\u0627\u0645\u062A \u0631\u0627 \u0628\u0646\u0648\u06CC\u0633\u061B \u067E\u0627\u0633\u062E\u060C \u0641\u0627\u06CC\u0644 \u0648 \u0646\u062A\u06CC\u062C\u0647\u0654 \u06A9\u0627\u0631 \u0631\u0627 \u0647\u0645\u06CC\u0646\u200C\u062C\u0627 \u062A\u062D\u0648\u06CC\u0644 \u0628\u06AF\u06CC\u0631.</p>`;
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
    $("conversation-title").textContent = data.conversation.title || "\u06AF\u0641\u062A\u200C\u0648\u06AF\u0648";
    renderModels();
    renderMessages();
    renderConversations();
    closeSidebar();
  } catch (error) {
    toast(error.message);
  }
}
function removeEmptyState() {
  var _a;
  (_a = $("empty-state")) == null ? void 0 : _a.remove();
}
function progressStageLabel(stage) {
  const labels = {
    received: "\u062F\u0631\u062E\u0648\u0627\u0633\u062A \u062B\u0628\u062A \u0634\u062F",
    assigned: "\u062F\u0631 \u062D\u0627\u0644 \u0627\u0646\u062A\u062E\u0627\u0628 \u0631\u0648\u0634",
    reading: "\u062F\u0631 \u062D\u0627\u0644 \u062E\u0648\u0627\u0646\u062F\u0646 \u06AF\u0641\u062A\u200C\u0648\u06AF\u0648",
    planning: "\u062F\u0631 \u062D\u0627\u0644 \u0628\u0631\u0646\u0627\u0645\u0647\u200C\u0631\u06CC\u0632\u06CC",
    searching: "\u062F\u0631 \u062D\u0627\u0644 \u062C\u0633\u062A\u200C\u0648\u062C\u0648",
    image: "\u062F\u0631 \u062D\u0627\u0644 \u0633\u0627\u062E\u062A \u062A\u0635\u0648\u06CC\u0631",
    video: "\u062F\u0631 \u062D\u0627\u0644 \u0633\u0627\u062E\u062A \u0648\u06CC\u062F\u06CC\u0648",
    audio: "\u062F\u0631 \u062D\u0627\u0644 \u067E\u0631\u062F\u0627\u0632\u0634 \u0635\u062F\u0627",
    coding: "\u062F\u0631 \u062D\u0627\u0644 \u0627\u062C\u0631\u0627 \u0648 \u0633\u0627\u062E\u062A",
    writing: "\u062F\u0631 \u062D\u0627\u0644 \u0646\u0648\u0634\u062A\u0646 \u067E\u0627\u0633\u062E",
    uploading: "\u062F\u0631 \u062D\u0627\u0644 \u0628\u0627\u0631\u06AF\u0630\u0627\u0631\u06CC \u062E\u0631\u0648\u062C\u06CC",
    finalizing: "\u062F\u0631 \u062D\u0627\u0644 \u062C\u0645\u0639\u200C\u0628\u0646\u062F\u06CC",
    delivering: "\u062F\u0631 \u062D\u0627\u0644 \u062A\u062D\u0648\u06CC\u0644 \u0628\u0647 \u06AF\u0641\u062A\u200C\u0648\u06AF\u0648",
    completed: "\u0627\u0646\u062C\u0627\u0645 \u0634\u062F"
  };
  return labels[stage] || "\u062F\u0631 \u062D\u0627\u0644 \u0627\u0646\u062C\u0627\u0645 \u062F\u0633\u062A\u0648\u0631";
}
function progressPreview(job) {
  let preview = job.preview || job.result && job.result.preview || null;
  if (!preview && job.status === "completed" && job.result) {
    preview = { primary: job.result.primary, artifacts: job.result.artifacts };
  }
  if (!preview) return [];
  const items = [];
  if (preview.primary) items.push(preview.primary);
  if (Array.isArray(preview.artifacts)) items.push(...preview.artifacts);
  const seen = /* @__PURE__ */ new Set();
  return items.filter((item) => {
    if (!item || !item.url) return false;
    const key = item.id || item.url;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
function messageNode(message) {
  var _a, _b;
  const isUser = message.role === "user";
  const article = document.createElement("article");
  article.className = `message ${isUser ? "user" : "assistant"}`;
  article.dataset.messageId = message.id;
  const avatar = document.createElement("div");
  avatar.className = "message-avatar";
  avatar.innerHTML = isUser ? escapeHtml((((_a = state.user) == null ? void 0 : _a.name) || "\u0634").charAt(0)) : '<img src="static/logo-site.svg" alt="\u0633\u06CC\u0645\u0631\u063A">';
  const body = document.createElement("div");
  body.className = "message-body";
  body.innerHTML = `<div class="message-meta"><b>${isUser ? "\u0634\u0645\u0627" : "\u0633\u06CC\u0645\u0631\u063A"}</b><span>${timeLabel(message.created_at)}</span></div><div class="bubble"></div>`;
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
    const unique = artifacts.filter((item, index) => (item == null ? void 0 : item.url) && artifacts.findIndex((other) => other.id === item.id) === index);
    if (unique.length) bubble.appendChild(filesNode(unique));
    if ((_b = result.music) == null ? void 0 : _b.source) {
      const music = document.createElement("div");
      music.className = "muted";
      music.style.cssText = "font-size:10px;margin-top:10px";
      music.textContent = `\u0645\u0648\u0633\u06CC\u0642\u06CC: ${result.music.source === "user-provided" ? "\u0641\u0627\u06CC\u0644 \u0627\u0646\u062A\u062E\u0627\u0628\u06CC" : "\u0642\u0637\u0639\u0647\u0654 \u0627\u0648\u0631\u062C\u06CC\u0646\u0627\u0644 \u0633\u06CC\u0645\u0631\u063A"}`;
      bubble.appendChild(music);
    }
    const activities = jobActivities({ result });
    if (!state.focusMode && activities.length) {
      const details = document.createElement("details");
      details.className = "activity-history";
      const summary = document.createElement("summary");
      summary.textContent = `\u0641\u0639\u0627\u0644\u06CC\u062A \u0627\u062C\u0631\u0627\u06CC\u06CC (${faNumber.format(activities.length)})`;
      const list = document.createElement("div");
      list.className = "activity-history-list";
      activities.forEach((activity) => list.appendChild(activityNode(activity, false, true)));
      details.append(summary, list);
      bubble.appendChild(details);
    }
  }
  article.append(isUser ? body : avatar, isUser ? avatar : body);
  if (!isUser) {
    const actions = document.createElement("div");
    actions.className = "message-actions";
    actions.innerHTML = '<button type="button" data-action="copy">\u06A9\u067E\u06CC</button><button type="button" data-action="pdf">PDF</button><button type="button" data-action="docx">Word</button><button type="button" data-action="xlsx">Excel</button><button type="button" data-action="pptx">PowerPoint</button><button type="button" data-action="md">Markdown</button><button type="button" data-action="txt">Text</button><button type="button" data-action="json">JSON</button>';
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
      else if (kind === "image") media.innerHTML = `<img loading="lazy" src="${escapeHtml(url)}" alt="${escapeHtml(file.name || "\u062A\u0635\u0648\u06CC\u0631")}">`;
      else media.innerHTML = `<audio controls preload="metadata" src="${escapeHtml(url)}"></audio>`;
      const caption = document.createElement("a");
      caption.className = "attachment-card";
      caption.href = url;
      caption.target = "_blank";
      caption.rel = "noopener";
      caption.innerHTML = `<span class="file-icon">${kind === "video" ? "\u25B6" : kind === "image" ? "\u25A7" : "\u266A"}</span><span><b>${escapeHtml(file.name || "\u0641\u0627\u06CC\u0644")}</b><small>${escapeHtml(kind)}</small></span><span class="download">\u062F\u0627\u0646\u0644\u0648\u062F</span>`;
      media.appendChild(caption);
      wrapper.appendChild(media);
    } else {
      const link = document.createElement("a");
      link.className = "attachment-card";
      link.href = url;
      link.target = "_blank";
      link.rel = "noopener";
      link.innerHTML = `<span class="file-icon">\u21E9</span><span><b>${escapeHtml(file.name || "\u0641\u0627\u06CC\u0644 \u062E\u0631\u0648\u062C\u06CC")}</b><small>${escapeHtml(file.size_bytes ? `${Math.ceil(file.size_bytes / 1024)} KB` : kind)}</small></span><span class="download">\u062F\u0627\u0646\u0644\u0648\u062F</span>`;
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
  if (force || distance < 260) requestAnimationFrame(() => {
    node.scrollTop = node.scrollHeight;
  });
}
const ACTIVITY_TYPES = {
  code: { glyph: "</>", label: "\u06A9\u062F \u0648 \u0627\u062C\u0631\u0627" },
  search: { glyph: "\u2315", label: "\u062C\u0633\u062A\u200C\u0648\u062C\u0648" },
  view: { glyph: "\u2197", label: "\u0645\u0634\u0627\u0647\u062F\u0647" },
  image: { glyph: "\u25A7", label: "\u062A\u0635\u0648\u06CC\u0631" },
  video: { glyph: "\u25B6", label: "\u0648\u06CC\u062F\u06CC\u0648" },
  audio: { glyph: "\u224B", label: "\u0635\u062F\u0627" },
  file: { glyph: "\u25A4", label: "\u0641\u0627\u06CC\u0644" },
  upload: { glyph: "\u2191", label: "\u0628\u0627\u0631\u06AF\u0630\u0627\u0631\u06CC" },
  local: { glyph: "\u2022", label: "\u067E\u0631\u062F\u0627\u0632\u0634 \u0645\u0633\u062A\u0642\u06CC\u0645" },
  tool: { glyph: "\u2726", label: "\u0627\u0628\u0632\u0627\u0631" }
};
function activityTypeOf(activity) {
  const value = String(activity && activity.type || "tool").toLowerCase();
  return ACTIVITY_TYPES[value] ? value : "tool";
}
function jobActivities(job) {
  const source = job && (job.activities || job.result && job.result.activities);
  if (!Array.isArray(source)) return [];
  return source.filter((item) => item && (item.message || item.title || item.code || item.command || item.query || item.url || item.path));
}
function activityRows(job) {
  // Only operations reported by the server are rendered as activities.  A
  // stage label by itself is not evidence that a tool ran.
  return jobActivities(job);
}
function activityDetailNode(activity) {
  const wrapper = document.createElement("div");
  wrapper.className = "activity-details";
  const rows = [];
  if (activity.query) rows.push(["\u0639\u0628\u0627\u0631\u062A \u062C\u0633\u062A\u200C\u0648\u062C\u0648", activity.query]);
  if (activity.url) rows.push(["\u0645\u0646\u0628\u0639", activity.url]);
  if (activity.path) rows.push(["\u0641\u0627\u06CC\u0644", activity.path]);
  if (activity.tool || activity.action) rows.push(["\u0627\u0628\u0632\u0627\u0631", [activity.tool, activity.action].filter(Boolean).join(" \xB7 ")]);
  rows.forEach(([label, value]) => {
    const row = document.createElement("div");
    row.className = "activity-fact";
    const key = document.createElement("span");
    key.textContent = label;
    const val = document.createElement("b");
    val.textContent = String(value);
    if (label === "\u0645\u0646\u0628\u0639") val.dir = "ltr";
    row.append(key, val);
    wrapper.appendChild(row);
  });
  const code = String(activity.code || activity.command || "").trim();
  if (code) {
    const terminal = document.createElement("div");
    terminal.className = "activity-terminal";
    const head = document.createElement("div");
    head.className = "activity-terminal-head";
    head.innerHTML = "<i></i><i></i><i></i><span>\u0633\u0631\u0648\u0631 \u0633\u06CC\u0645\u0631\u063A \xB7 \u0627\u062C\u0631\u0627\u06CC \u0648\u0627\u0642\u0639\u06CC</span>";
    const pre = document.createElement("pre");
    const codeNode = document.createElement("code");
    codeNode.textContent = code;
    pre.appendChild(codeNode);
    terminal.append(head, pre);
    wrapper.appendChild(terminal);
  }
  if (activity.output) {
    const output = document.createElement("pre");
    output.className = "activity-output";
    output.textContent = String(activity.output);
    wrapper.appendChild(output);
  }
  return wrapper;
}
function activityNode(activity, current = false, expand = false) {
  const type = activityTypeOf(activity);
  const meta = ACTIVITY_TYPES[type];
  const status = String(activity.status || "completed");
  const row = document.createElement("div");
  row.className = `activity-entry activity-${type} ${status}${current ? " current" : ""}`;
  const head = document.createElement("div");
  head.className = "activity-entry-head";
  const glyph = document.createElement("span");
  glyph.className = "activity-glyph";
  glyph.textContent = meta.glyph;
  const copy = document.createElement("span");
  copy.className = "activity-entry-copy";
  const title = document.createElement("b");
  title.textContent = activity.title || meta.label;
  const message = document.createElement("small");
  message.textContent = activity.message || (status === "running" ? "\u062F\u0631 \u062D\u0627\u0644 \u0627\u062C\u0631\u0627 \u0631\u0648\u06CC \u0633\u0631\u0648\u0631" : "\u0627\u0646\u062C\u0627\u0645 \u0634\u062F");
  copy.append(title, message);
  const stamp = document.createElement("time");
  stamp.textContent = status === "running" ? "\u0641\u0639\u0627\u0644" : status === "failed" ? "\u062E\u0637\u0627" : "\u0627\u0646\u062C\u0627\u0645 \u0634\u062F";
  head.append(glyph, copy, stamp);
  row.appendChild(head);
  if (current || expand || activity.code || activity.command || activity.output) {
    const details = activityDetailNode(activity);
    if (details.childNodes.length) row.appendChild(details);
  }
  return row;
}
function addWorklog(job = {}) {
  removeEmptyState();
  removeWorklog();
  state.worklogSignature = "";
  const article = document.createElement("article");
  article.className = "message assistant";
  article.id = "worklog-message";
  article.innerHTML = `<div class="message-avatar"><img src="static/logo-site.svg" alt="\u0633\u06CC\u0645\u0631\u063A"></div><div class="message-body"><div class="message-meta"><b>\u0633\u06CC\u0645\u0631\u063A</b><span id="worklog-meta">\u062f\u0631 \u062d\u0627\u0644 \u0627\u0631\u0633\u0627\u0644 \u0628\u0647 \u0633\u0631\u0648\u0631</span></div><div class="bubble worklog-bubble"><div class="worklog-head"><span class="worklog-live"><i></i><b id="worklog-title">\u062F\u0631 \u062D\u0627\u0644 \u062B\u0628\u062A \u062F\u0631\u062E\u0648\u0627\u0633\u062A</b></span><span class="worklog-badge">LIVE</span></div><p class="worklog-current" id="worklog-current">\u062F\u0633\u062A\u0648\u0631 \u062F\u0631 \u062D\u0627\u0644 \u062B\u0628\u062A \u0648 \u0622\u0645\u0627\u062F\u0647\u200C\u0633\u0627\u0632\u06CC \u0627\u062C\u0631\u0627\u0633\u062A\u2026</p><div class="worklog-progress" id="worklog-progress"><i id="worklog-progress-bar"></i></div><div class="worklog-stream" id="worklog-stream"></div></div></div>`;
  $("messages").appendChild(article);
  updateWorklog(job, true);
  scrollToEnd(true);
}
function updateWorklog(job = {}, force = false) {
  const article = $("worklog-message");
  if (!article) {
    addWorklog(job);
    return;
  }
  state.activeJob = job;
  const activities = activityRows(job);
  const stage = job.stage || job.progress_stage || (job.status === "completed" ? "completed" : "reading");
  const title = progressStageLabel(stage);
  const message = String(job.message || "").trim() || title;
  const signature = JSON.stringify([
    stage,
    message,
    job.status,
    activities.map((item) => [item.id, item.type, item.status, item.title, item.message, item.code, item.command, item.output, item.query, item.url])
  ]);
  if (!force && signature === state.worklogSignature) return;
  state.worklogSignature = signature;
  const titleNode = $("worklog-title");
  const current = $("worklog-current");
  const stream = $("worklog-stream");
  if (!titleNode || !current || !stream) return;
  titleNode.textContent = title;
  current.textContent = message;
  const activeCount = activities.filter((item) => item.status === "running").length;
  const meta = $("worklog-meta");
  if (state.focusMode) {
    titleNode.textContent = job.status === "completed"
      ? "انجام شد"
      : job.status === "failed"
        ? "انجام کار متوقف شد"
        : "سیمرغ در حال انجام کار";
    const progress = Math.max(0.06, Math.min(1, Number(job.progress) || 0.08));
    const bar = $("worklog-progress-bar");
    if (bar) bar.style.width = `${Math.round(progress * 100)}%`;
    if (meta) meta.textContent = job.status === "completed"
      ? "خروجی آماده شد"
      : job.status === "failed"
        ? "انجام کار متوقف شد"
        : "در حال انجام کار";
    stream.innerHTML = "";
    scrollToEnd();
    return;
  }
  if (meta) meta.textContent = job.status === "completed"
    ? "\u0627\u062c\u0631\u0627\u06cc \u0648\u0627\u0642\u0639\u06cc \u06a9\u0627\u0645\u0644 \u0634\u062f"
    : activeCount
      ? `${faNumber.format(activeCount)} \u0639\u0645\u0644\u06cc\u0627\u062a \u0641\u0639\u0627\u0644`
      : activities.length
        ? "\u0641\u0639\u0627\u0644\u06cc\u062a \u0648\u0627\u0642\u0639\u06cc \u0631\u0648\u06cc \u0633\u0631\u0648\u0631"
        : "\u062f\u0631 \u0627\u0646\u062a\u0638\u0627\u0631 \u06af\u0632\u0627\u0631\u0634 \u0639\u0645\u0644\u06cc\u0627\u062a \u0627\u0632 \u0633\u0631\u0648\u0631";
  stream.innerHTML = "";
  activities.slice(-7).forEach((activity, index, list) => {
    stream.appendChild(activityNode(activity, index === list.length - 1 && activity.status === "running"));
  });
  scrollToEnd();
}
function removeWorklog() {
  var _a, _b;
  state.worklogSignature = "";
  state.activeJob = null;
  (_a = $("worklog-message")) == null ? void 0 : _a.remove();
}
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
  var _a, _b, _c;
  const input = $("message-input");
  const content = input.value.trim();
  if (!content && !state.attached.length || state.busy) return;
  if (state.focusMode && state.agentOnline === false) {
    toast("سیمرغ فعلاً آفلاین است؛ درخواست در صف می‌ماند و به Worker محلی داده نمی‌شود.");
  }
  state.busy = true;
  $("send-button").disabled = true;
  try {
    const conversation = await ensureConversation();
    removeEmptyState();
    const temp = {
      id: `temp-${Date.now()}`,
      role: "user",
      content,
      created_at: (/* @__PURE__ */ new Date()).toISOString(),
      files: state.attached.map((item) => ({ id: item.id, name: item.name, kind: item.kind, url: item.url, size_bytes: item.size_bytes }))
    };
    state.messages.push(temp);
    $("messages").appendChild(messageNode(temp));
    input.value = "";
    input.style.height = "42px";
    addWorklog({
      stage: "received",
      message: "\u062F\u0631 \u062D\u0627\u0644 \u0627\u0631\u0633\u0627\u0644 \u062F\u0633\u062A\u0648\u0631 \u0628\u0647 \u0633\u0631\u0648\u0631 \u0633\u06CC\u0645\u0631\u063A\u2026"
    });
    if (state.arenaMode && !state.attached.length) {
      await sendToSimorgh(conversation, content);
      return;
    }
    const payload = await request(`/api/conversations/${conversation.id}/messages`, {
      method: "POST",
      json: {
        content,
        file_ids: state.attached.map((item) => item.id),
        tool: state.focusMode ? "" : (state.selectedTool || ""),
        route: state.focusMode ? "assistant" : "auto",
        display_mode: state.focusMode ? "clean" : "technical"
      }
    });
    state.attached = [];
    renderAttachment();
    const index = state.models.findIndex((model) => model.id === payload.model.id);
    if (index >= 0) state.models[index].usage = payload.usage;
    updateUsageLine();
    updateWorklog(payload.job);
    const immediate = Boolean(payload.fast_path) || payload.job.status === "completed";
    await waitForAnswer(payload.request_id, payload.job.id, immediate);
  } catch (error) {
    removeWorklog();
    if (error.status === 429) {
      toast(`${error.message} \u0628\u0627\u0632\u0646\u0634\u0627\u0646\u06CC: ${resetLabel(((_b = (_a = error.payload) == null ? void 0 : _a.usage) == null ? void 0 : _b.reset_at) || Date.now() + 432e5)}`);
    } else {
      toast(error.message);
    }
    const last = state.messages[state.messages.length - 1];
    if ((_c = last == null ? void 0 : last.id) == null ? void 0 : _c.startsWith("temp-")) {
      state.messages.pop();
      renderMessages();
    }
  } finally {
    state.busy = false;
    $("send-button").disabled = false;
    input.focus();
  }
}
const WORK_PHRASES = [
  "در حال بررسی درخواست شما",
  "در حال جمع‌آوری اطلاعات",
  "در حال تحلیل و سنجش",
  "در حال تهیهٔ نتیجه",
  "در حال کیفیت‌سنجی خروجی",
];

function setWorkText(text, meta) {
  const title = $("worklog-title");
  const current = $("worklog-current");
  const metaNode = $("worklog-meta");
  const stream = $("worklog-stream");
  if (title) title.textContent = "سیمرغ در حال کار";
  if (current) current.textContent = text;
  if (metaNode) metaNode.textContent = meta;
  if (stream) stream.innerHTML = "";
}

async function sendToSimorgh(conversation, content) {
  state.attached = [];
  renderAttachment();
  addWorklog({ stage: "reading" });
  let phrase = 0;
  setWorkText(WORK_PHRASES[0], "");
  const ticker = setInterval(() => {
    phrase = (phrase + 1) % WORK_PHRASES.length;
    setWorkText(WORK_PHRASES[phrase], "");
  }, 3200);
  try {
    const queued = await request(`/api/conversations/${conversation.id}/arena`, {
      method: "POST",
      json: { content }
    });
    const jobId = queued.job.id;
    for (let attempt = 0; attempt < 900; attempt += 1) {
      await new Promise((resolve) => setTimeout(resolve, attempt < 10 ? 1500 : 3000));
      const payload = await request(`/api/conversations/${conversation.id}/arena/${jobId}`);
      const job = payload.job;
      if (job.status === "done") {
        clearInterval(ticker);
        removeWorklog();
        state.messages.push({
          id: `result-${jobId}`,
          role: "assistant",
          content: job.reply || "",
          created_at: new Date().toISOString(),
          files: []
        });
        renderMessages();
        return;
      }
      if (job.status === "error") throw new Error("پاسخ کامل نشد؛ دوباره بفرست.");
    }
    throw new Error("زمان انتظار تمام شد؛ دوباره بفرست.");
  } finally {
    clearInterval(ticker);
    removeWorklog();
  }
}

async function waitForAnswer(requestId, jobId, immediate = false) {
  for (let attempt = 0; attempt < 1800; attempt += 1) {
    if (attempt > 0 || !immediate) {
      const delay = attempt < 8 ? 250 : attempt < 24 ? 500 : 900;
      await new Promise((resolve) => setTimeout(resolve, delay));
    }
    try {
      const jobPayload = await request(`/api/jobs/${jobId}`);
      const job = jobPayload.job;
      updateWorklog(job);
      if (job.status === "completed") {
        const data = await request(`/api/conversations/${state.current.id}`);
        state.current = data.conversation;
        state.messages = data.messages || [];
        const preview = progressPreview(job);
        if (preview.length) updateWorklog(job, true);
        removeWorklog();
        renderMessages();
        const latest = [...state.conversations.filter((item) => item.id !== state.current.id), state.current];
        state.conversations = latest.sort((a, b) => String(b.updated_at).localeCompare(String(a.updated_at)));
        renderConversations();
        return;
      }
      if (job.status === "failed") throw new Error(job.error || "\u067E\u0627\u0633\u062E\u200C\u06AF\u0648\u06CC\u06CC \u0627\u0646\u062C\u0627\u0645 \u0646\u0634\u062F.");
    } catch (error) {
      if (error.status === 401) throw error;
      if (attempt > 8) throw error;
    }
  }
  throw new Error("\u0632\u0645\u0627\u0646 \u0627\u0646\u062A\u0638\u0627\u0631 \u0628\u0631\u0627\u06CC \u067E\u0627\u0633\u062E \u062A\u0645\u0627\u0645 \u0634\u062F\u061B \u06A9\u0645\u06CC \u0628\u0639\u062F \u06AF\u0641\u062A\u200C\u0648\u06AF\u0648 \u0631\u0627 \u0628\u0627\u0632 \u06A9\u0646.");
}
function renderAttachment() {
  const box = $("attachment-preview");
  if (!state.attached.length) {
    box.hidden = true;
    return;
  }
  box.hidden = false;
  $("attachment-name").textContent = state.attached.map((file) => file.name).join("\u060C ");
}
async function uploadAttachment(file) {
  if (!file) return;
  const body = new FormData();
  body.append("file", file);
  $("attachment-preview").hidden = false;
  $("attachment-name").textContent = `\u062F\u0631 \u062D\u0627\u0644 \u0622\u067E\u0644\u0648\u062F ${file.name}\u2026`;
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
    toast("\u0645\u062A\u0646 \u067E\u0627\u0633\u062E \u06A9\u067E\u06CC \u0634\u062F.");
    return;
  }
  if (format === "pdf") {
    await exportPdf([{ title: "\u0633\u06CC\u0645\u0631\u063A", messages: [message] }], `simorgh-${message.id}.pdf`);
    return;
  }
  if (["docx", "xlsx", "pptx"].includes(format)) {
    await exportOffice(format, [{ title: "\u0633\u06CC\u0645\u0631\u063A", messages: [message] }], `simorgh-${message.id}.${format}`);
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
      children: [new TextRun({ text: group.title || "\u06AF\u0641\u062A\u200C\u0648\u06AF\u0648\u06CC \u0633\u06CC\u0645\u0631\u063A", bold: true, rightToLeft: true, font: "Tahoma" })]
    }));
    group.messages.forEach((message) => {
      children.push(new Paragraph({
        bidirectional: true,
        spacing: { before: 180, after: 80 },
        children: [new TextRun({
          text: message.role === "user" ? "\u0634\u0645\u0627" : "\u0633\u06CC\u0645\u0631\u063A",
          bold: true,
          color: "6256A8",
          rightToLeft: true,
          font: "Tahoma"
        })]
      }));
      String(message.content || "").split(/\n/).forEach((line) => {
        children.push(new Paragraph({
          bidirectional: true,
          spacing: { after: 70, line: 360 },
          children: [new TextRun({ text: line || " ", rightToLeft: true, font: "Tahoma", size: 22 })]
        }));
      });
    });
  });
  return children;
}
async function exportOffice(format, groups, filename) {
  var _a, _b, _c, _d;
  try {
    toast(`\u062F\u0631 \u062D\u0627\u0644 \u0633\u0627\u062E\u062A ${format.toUpperCase()}\u2026`);
    if (format === "docx") {
      if (!((_a = window.docx) == null ? void 0 : _a.Document)) throw new Error("\u06A9\u062A\u0627\u0628\u062E\u0627\u0646\u0647\u0654 Word \u0628\u0627\u0631\u06AF\u0630\u0627\u0631\u06CC \u0646\u0634\u062F\u061B \u0635\u0641\u062D\u0647 \u0631\u0627 \u062A\u0627\u0632\u0647 \u06A9\u0646.");
      const document2 = new window.docx.Document({
        creator: "Simorgh",
        title: "\u06AF\u0641\u062A\u200C\u0648\u06AF\u0648\u06CC \u0633\u06CC\u0645\u0631\u063A",
        description: "\u062E\u0631\u0648\u062C\u06CC \u0648\u0627\u0642\u0639\u06CC \u06AF\u0641\u062A\u200C\u0648\u06AF\u0648\u06CC \u0633\u06CC\u0645\u0631\u063A",
        sections: [{ properties: {}, children: officeParagraphs(groups, window.docx) }]
      });
      const blob = await window.docx.Packer.toBlob(document2);
      downloadBlob(blob, filename);
    } else if (format === "xlsx") {
      if (!((_b = window.XLSX) == null ? void 0 : _b.utils)) throw new Error("\u06A9\u062A\u0627\u0628\u062E\u0627\u0646\u0647\u0654 Excel \u0628\u0627\u0631\u06AF\u0630\u0627\u0631\u06CC \u0646\u0634\u062F\u061B \u0635\u0641\u062D\u0647 \u0631\u0627 \u062A\u0627\u0632\u0647 \u06A9\u0646.");
      const rows = [["\u06AF\u0641\u062A\u200C\u0648\u06AF\u0648", "\u0646\u0642\u0634", "\u0632\u0645\u0627\u0646", "\u0645\u062A\u0646"]];
      groups.forEach((group) => group.messages.forEach((message) => {
        rows.push([group.title || "\u06AF\u0641\u062A\u200C\u0648\u06AF\u0648\u06CC \u0633\u06CC\u0645\u0631\u063A", message.role === "user" ? "\u0634\u0645\u0627" : "\u0633\u06CC\u0645\u0631\u063A", message.created_at || "", message.content || ""]);
      }));
      const sheet = window.XLSX.utils.aoa_to_sheet(rows);
      sheet["!cols"] = [{ wch: 24 }, { wch: 12 }, { wch: 25 }, { wch: 100 }];
      sheet["!autofilter"] = { ref: `A1:D${Math.max(1, rows.length)}` };
      const workbook = window.XLSX.utils.book_new();
      window.XLSX.utils.book_append_sheet(workbook, sheet, "Simorgh");
      const data = window.XLSX.write(workbook, { bookType: "xlsx", type: "array" });
      downloadBlob(new Blob([data], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }), filename);
    } else if (format === "pptx") {
      if (!window.PptxGenJS) throw new Error("\u06A9\u062A\u0627\u0628\u062E\u0627\u0646\u0647\u0654 PowerPoint \u0628\u0627\u0631\u06AF\u0630\u0627\u0631\u06CC \u0646\u0634\u062F\u061B \u0635\u0641\u062D\u0647 \u0631\u0627 \u062A\u0627\u0632\u0647 \u06A9\u0646.");
      const pptx = new window.PptxGenJS();
      pptx.layout = "LAYOUT_WIDE";
      pptx.author = "Simorgh";
      pptx.company = "Simorgh";
      pptx.subject = "\u06AF\u0641\u062A\u200C\u0648\u06AF\u0648\u06CC \u0633\u06CC\u0645\u0631\u063A";
      pptx.title = ((_c = groups[0]) == null ? void 0 : _c.title) || "\u06AF\u0641\u062A\u200C\u0648\u06AF\u0648\u06CC \u0633\u06CC\u0645\u0631\u063A";
      pptx.lang = "fa-IR";
      const titleSlide = pptx.addSlide();
      titleSlide.background = { color: "11131A" };
      titleSlide.addText("\u0633\u06CC\u0645\u0631\u063A", { x: 0.7, y: 1.6, w: 11.9, h: 0.8, fontFace: "Tahoma", fontSize: 34, bold: true, color: "A78BFA", align: "right", rtlMode: true });
      titleSlide.addText(((_d = groups[0]) == null ? void 0 : _d.title) || "\u06AF\u0641\u062A\u200C\u0648\u06AF\u0648", { x: 0.7, y: 2.6, w: 11.9, h: 1.2, fontFace: "Tahoma", fontSize: 24, color: "FFFFFF", align: "right", rtlMode: true, fit: "shrink" });
      groups.forEach((group) => group.messages.forEach((message) => {
        const content = String(message.content || "");
        const chunks = content.match(/[\s\S]{1,1100}(?:\s|$)|[\s\S]{1,1100}/g) || [""];
        chunks.slice(0, 12).forEach((chunk, index) => {
          const slide = pptx.addSlide();
          slide.background = { color: message.role === "user" ? "F0EDFF" : "F7F8FC" };
          slide.addText(`${group.title || "\u06AF\u0641\u062A\u200C\u0648\u06AF\u0648"} \xB7 ${message.role === "user" ? "\u0634\u0645\u0627" : "\u0633\u06CC\u0645\u0631\u063A"}${chunks.length > 1 ? ` (${index + 1}/${chunks.length})` : ""}`, {
            x: 0.55,
            y: 0.35,
            w: 12.2,
            h: 0.55,
            fontFace: "Tahoma",
            fontSize: 16,
            bold: true,
            color: "6256A8",
            align: "right",
            rtlMode: true
          });
          slide.addText(chunk.trim(), {
            x: 0.55,
            y: 1.15,
            w: 12.2,
            h: 5.75,
            fontFace: "Tahoma",
            fontSize: 19,
            color: "171923",
            align: "right",
            valign: "top",
            rtlMode: true,
            fit: "shrink",
            margin: 0.08,
            breakLine: false
          });
        });
      }));
      await pptx.writeFile({ fileName: filename, compression: true });
    }
    toast("\u0641\u0627\u06CC\u0644 \u062E\u0631\u0648\u062C\u06CC \u0633\u0627\u062E\u062A\u0647 \u0634\u062F.");
  } catch (error) {
    toast(error.message || "\u0633\u0627\u062E\u062A \u0641\u0627\u06CC\u0644 \u0627\u0646\u062C\u0627\u0645 \u0646\u0634\u062F.");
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
  if (!state.current) {
    toast("\u0647\u0646\u0648\u0632 \u06AF\u0641\u062A\u200C\u0648\u06AF\u0648\u06CC\u06CC \u0628\u0631\u0627\u06CC \u062E\u0631\u0648\u062C\u06CC \u0646\u06CC\u0633\u062A.");
    return;
  }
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
  var _a;
  if (!window.html2canvas || !((_a = window.jspdf) == null ? void 0 : _a.jsPDF)) {
    toast("\u06A9\u062A\u0627\u0628\u062E\u0627\u0646\u0647\u0654 PDF \u0628\u0627\u0631\u06AF\u0630\u0627\u0631\u06CC \u0646\u0634\u062F\u061B \u0635\u0641\u062D\u0647 \u0631\u0627 \u062A\u0627\u0632\u0647 \u06A9\u0646.");
    return;
  }
  toast("\u062F\u0631 \u062D\u0627\u0644 \u0633\u0627\u062E\u062A PDF\u2026");
  const host = document.createElement("div");
  host.style.cssText = "position:fixed;left:-10000px;top:0;width:794px;background:#fff;color:#171923;padding:48px;direction:rtl;font-family:Tahoma,Arial,sans-serif;z-index:-1";
  const brand = document.createElement("div");
  brand.style.cssText = "display:flex;align-items:center;gap:12px;border-bottom:2px solid #6d5ce7;padding-bottom:18px;margin-bottom:24px";
  brand.innerHTML = '<img src="static/logo-site.svg" width="44" height="44" alt=""><div><b style="font-size:23px">\u0633\u06CC\u0645\u0631\u063A</b><div style="font-size:10px;color:#777;margin-top:4px">\u062E\u0631\u0648\u062C\u06CC \u06AF\u0641\u062A\u200C\u0648\u06AF\u0648 \xB7 ' + escapeHtml(new Intl.DateTimeFormat("fa-IR", { dateStyle: "medium" }).format(/* @__PURE__ */ new Date())) + "</div></div>";
  host.appendChild(brand);
  groups.forEach((group) => {
    const title = document.createElement("h2");
    title.textContent = group.title || "\u06AF\u0641\u062A\u200C\u0648\u06AF\u0648";
    title.style.cssText = "font-size:18px;margin:0 0 18px";
    host.appendChild(title);
    group.messages.forEach((message) => {
      const block = document.createElement("section");
      block.style.cssText = `margin:0 0 14px;padding:15px 17px;border-radius:12px;background:${message.role === "user" ? "#eeeafd" : "#f5f6f8"};border:1px solid #e3e4ea`;
      const meta = document.createElement("b");
      meta.textContent = message.role === "user" ? "\u0634\u0645\u0627" : "\u0633\u06CC\u0645\u0631\u063A";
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
      pdf.addImage(pageCanvas.toDataURL("image/jpeg", 0.94), "JPEG", 0, 0, pageWidth, height * pageWidth / canvas.width, void 0, "FAST");
      offset += height;
      page += 1;
    }
    pdf.save(filename);
    toast("\u0641\u0627\u06CC\u0644 PDF \u0633\u0627\u062E\u062A\u0647 \u0634\u062F.");
  } catch (error) {
    toast("\u0633\u0627\u062E\u062A PDF \u0627\u0646\u062C\u0627\u0645 \u0646\u0634\u062F\u061B \u0627\u0632 \u062E\u0631\u0648\u062C\u06CC Markdown \u0627\u0633\u062A\u0641\u0627\u062F\u0647 \u06A9\u0646.");
  } finally {
    host.remove();
  }
}
function renderNotifications() {
  const list = $("notifications-list");
  list.innerHTML = "";
  $("notification-dot").hidden = !state.notifications.length;
  if (!state.notifications.length) {
    list.innerHTML = '<div class="muted" style="font-size:12px">\u0627\u0639\u0644\u0627\u0646 \u062A\u0627\u0632\u0647\u200C\u0627\u06CC \u0646\u062F\u0627\u0631\u06CC.</div>';
    return;
  }
  state.notifications.forEach((item) => {
    const node = document.createElement("div");
    node.className = "notification-item";
    node.innerHTML = `<b>${escapeHtml(item.title)}</b><p>${escapeHtml(item.body)}</p>${item.url ? `<a href="${escapeHtml(safeUrl(item.url))}" target="_blank" rel="noopener">\u0628\u0627\u0632 \u06A9\u0631\u062F\u0646 \u067E\u06CC\u0648\u0633\u062A</a>` : ""}<small class="muted">${dateLabel(item.created_at)}</small>`;
    list.appendChild(node);
  });
}
async function openBilling() {
  openModal("billing-modal");
  const root = $("billing-content");
  root.innerHTML = '<div class="muted">\u062F\u0631 \u062D\u0627\u0644 \u062F\u0631\u06CC\u0627\u0641\u062A \u067E\u0644\u0646\u200C\u0647\u0627\u2026</div>';
  try {
    const data = await request("/api/billing/plans");
    $("billing-status").textContent = data.enabled ? "\u067E\u0633 \u0627\u0632 \u0627\u0646\u062A\u062E\u0627\u0628 \u067E\u0644\u0646\u060C \u0686\u0647\u0627\u0631 \u0631\u0642\u0645 \u0622\u062E\u0631 \u06A9\u0627\u0631\u062A \u0648 \u0627\u06CC\u0645\u06CC\u0644 \u0631\u0633\u06CC\u062F \u0631\u0627 \u0648\u0627\u0631\u062F \u06A9\u0646\u061B \u0627\u0634\u062A\u0631\u0627\u06A9 \u0628\u0639\u062F \u0627\u0632 \u062A\u0623\u06CC\u06CC\u062F \u0645\u062F\u06CC\u0631\u06CC\u062A \u0641\u0639\u0627\u0644 \u0645\u06CC\u200C\u0634\u0648\u062F." : "\u0628\u062E\u0634 \u062E\u0631\u06CC\u062F \u0627\u0634\u062A\u0631\u0627\u06A9 \u0641\u0639\u0644\u0627\u064B \u062A\u0648\u0633\u0637 \u0645\u062F\u06CC\u0631\u06CC\u062A \u0628\u0633\u062A\u0647 \u0634\u062F\u0647 \u0627\u0633\u062A. \u0633\u0647\u0645\u06CC\u0647\u0654 \u0622\u0632\u0627\u062F \u062D\u0633\u0627\u0628 \u062A\u0648 \u0647\u0645\u0686\u0646\u0627\u0646 \u0641\u0639\u0627\u0644 \u0627\u0633\u062A.";
    if (!data.enabled) {
      root.innerHTML = '<div class="plan-grid"><div class="plan-option"><b>\u0633\u06CC\u0645\u0631\u063A \u06F1</b><small>\u06F1\u06F8 \u067E\u06CC\u0627\u0645 \u062F\u0631 \u0647\u0631 \u06F1\u06F2 \u0633\u0627\u0639\u062A</small><div class="price">\u0622\u0632\u0627\u062F</div></div><div class="plan-option"><b>\u0633\u06CC\u0645\u0631\u063A \u06F1 Pro</b><small>\u06F1\u06F0 \u067E\u06CC\u0627\u0645 \u062F\u0631 \u0647\u0631 \u06F1\u06F2 \u0633\u0627\u0639\u062A</small><div class="price">\u0622\u0632\u0627\u062F</div></div><div class="plan-option"><b>\u0633\u06CC\u0645\u0631\u063A \u06F1 Pro Max</b><small>\u0628\u0647\u200C\u0632\u0648\u062F\u06CC \u0628\u0627 \u0627\u0634\u062A\u0631\u0627\u06A9</small><div class="price">\u0628\u0647\u200C\u0632\u0648\u062F\u06CC</div></div></div>';
      return;
    }
    const plans = Object.entries(data.plans || {});
    root.innerHTML = `<div class="plan-grid">${plans.map(([id, plan]) => `<button type="button" class="plan-option" data-plan="${escapeHtml(id)}"><b>${escapeHtml(plan.name)}</b><small>${faNumber.format(plan.days || 30)} \u0631\u0648\u0632 \u0627\u0639\u062A\u0628\u0627\u0631</small><div class="price">${faNumber.format(plan.price || 0)} \u062A\u0648\u0645\u0627\u0646</div></button>`).join("")}</div><div id="billing-step"></div>`;
    root.querySelectorAll("[data-plan]").forEach((button) => button.addEventListener("click", () => showBillingStep(button.dataset.plan, data)));
  } catch (error) {
    root.innerHTML = `<div class="muted">${escapeHtml(error.message)}</div>`;
  }
}
function showBillingStep(planId, data) {
  const step = $("billing-step");
  step.innerHTML = `<form class="stack-form" id="billing-form" style="margin-top:16px"><label>\u0686\u0647\u0627\u0631 \u0631\u0642\u0645 \u0622\u062E\u0631 \u06A9\u0627\u0631\u062A<input name="card_last4" inputmode="numeric" pattern="[0-9]{4}" maxlength="4" required dir="ltr" placeholder="1234"></label><label>\u0627\u06CC\u0645\u06CC\u0644 \u0631\u0633\u06CC\u062F<input name="receipt_email" type="email" required value="${escapeHtml(state.user.email)}" dir="ltr"></label>${data.payment_card ? `<div class="billing-status">\u0648\u0627\u0631\u06CC\u0632 \u0628\u0647 \u06A9\u0627\u0631\u062A:<br><b dir="ltr">${escapeHtml(data.payment_card)}</b><br>${escapeHtml(data.payment_card_holder || "")}</div>` : ""}<button class="primary-button" type="submit">\u062B\u0628\u062A \u0648 \u0645\u0631\u062D\u0644\u0647\u0654 \u0628\u0639\u062F</button></form>`;
  $("billing-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    const form = new FormData(event.target);
    try {
      const payload = await request("/api/billing/requests", { method: "POST", json: { plan: planId, card_last4: form.get("card_last4"), receipt_email: form.get("receipt_email") } });
      step.innerHTML = `<form class="stack-form" id="receipt-form"><label>\u062A\u0635\u0648\u06CC\u0631 \u06CC\u0627 PDF \u0631\u0633\u06CC\u062F<input name="receipt" type="file" accept=".jpg,.jpeg,.png,.webp,.pdf" required></label><button class="primary-button" type="submit">\u0627\u0631\u0633\u0627\u0644 \u0631\u0633\u06CC\u062F \u0628\u0631\u0627\u06CC \u0628\u0631\u0631\u0633\u06CC</button></form>`;
      $("receipt-form").addEventListener("submit", async (receiptEvent) => {
        receiptEvent.preventDefault();
        const receiptForm = new FormData(receiptEvent.target);
        const response = await fetch(api(`/api/billing/requests/${payload.request.id}/receipt`), {
          method: "POST",
          headers: { "X-CSRF-Token": state.csrf },
          body: receiptForm,
          credentials: "same-origin"
        });
        const result = await response.json().catch(() => ({}));
        if (!response.ok) {
          toast(result.detail || "\u0627\u0631\u0633\u0627\u0644 \u0631\u0633\u06CC\u062F \u0627\u0646\u062C\u0627\u0645 \u0646\u0634\u062F.");
          return;
        }
        step.innerHTML = '<div class="billing-status">\u0631\u0633\u06CC\u062F \u062B\u0628\u062A \u0634\u062F. \u0628\u0639\u062F \u0627\u0632 \u062A\u0623\u06CC\u06CC\u062F \u0645\u062F\u06CC\u0631\u06CC\u062A\u060C \u0627\u0634\u062A\u0631\u0627\u06A9 \u0631\u0648\u06CC \u0647\u0645\u06CC\u0646 \u062D\u0633\u0627\u0628 \u0641\u0639\u0627\u0644 \u0645\u06CC\u200C\u0634\u0648\u062F.</div>';
      });
    } catch (error) {
      toast(error.message);
    }
  });
}
function updateConnection(bridge, dispatcher) {
  const workerOnline = Number((dispatcher == null ? void 0 : dispatcher.online_workers) || 0) > 0;
  state.agentOnline = Boolean(bridge == null ? void 0 : bridge.online);
  const online = state.focusMode ? state.agentOnline : state.agentOnline || workerOnline;
  $("connection-status").classList.toggle("online", online);
  if (state.focusMode) {
    $("connection-status").textContent = state.agentOnline
      ? "آنلاین · سیمرغ آمادهٔ انجام کار"
      : "سیمرغ آفلاین · درخواست در صف می‌ماند";
    return;
  }
  $("connection-status").textContent = workerOnline ? "آنلاین · Worker آمادهٔ پاسخ" : online ? "آنلاین · دسترسی متصل" : "در انتظار اتصال ایجنت";
}
async function loadSupportTickets() {
  const data = await request("/api/support/tickets");
  state.tickets = data.tickets || [];
  renderSupportTickets();
}
function renderSupportTickets() {
  const list = $("support-list");
  list.innerHTML = state.tickets.map((ticket) => `<div class="notification-item"><b>${escapeHtml(ticket.subject)}</b><p>${escapeHtml(ticket.message)}</p>${ticket.admin_response ? `<p><b>\u067E\u0627\u0633\u062E \u067E\u0634\u062A\u06CC\u0628\u0627\u0646\u06CC:</b> ${escapeHtml(ticket.admin_response)}</p>` : ""}<small class="muted">${dateLabel(ticket.created_at)} \xB7 ${ticket.status === "open" ? "\u062F\u0631 \u0627\u0646\u062A\u0638\u0627\u0631 \u067E\u0627\u0633\u062E" : "\u067E\u0627\u0633\u062E \u062F\u0627\u062F\u0647 \u0634\u062F\u0647"}</small></div>`).join("") || '<div class="muted" style="font-size:12px">\u0647\u0646\u0648\u0632 \u062F\u0631\u062E\u0648\u0627\u0633\u062A\u06CC \u062B\u0628\u062A \u0646\u06A9\u0631\u062F\u0647\u200C\u0627\u06CC.</div>';
}
async function openSupport() {
  openModal("support-modal");
  try {
    await loadSupportTickets();
  } catch (error) {
    toast(error.message);
  }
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
  var _a;
  openModal("meeting-modal");
  $("meeting-home").hidden = false;
  $("meeting-room").hidden = true;
  $("meeting-model-select").innerHTML = state.models.map((model) => `<option value="${escapeHtml(model.id)}" ${model.allowed ? "" : "disabled"}>${escapeHtml(model.name)}${model.allowed ? "" : " \xB7 \u0627\u0634\u062A\u0631\u0627\u06A9"}</option>`).join("");
  $("meeting-model-select").value = ((_a = currentModel()) == null ? void 0 : _a.id) || "simorgh-1";
  try {
    const [meetings, agents] = await Promise.all([request("/api/meetings"), request("/api/agents/available")]);
    state.meetings = meetings.meetings || [];
    state.availableAgents = agents.agents || [];
    renderMeetingList();
    const select = $("meeting-agent-select");
    select.innerHTML = state.availableAgents.length ? state.availableAgents.map((agent) => `<option value="${escapeHtml(agent.id)}">${escapeHtml(agent.name)} \xB7 ${agent.online ? "\u0622\u0646\u0644\u0627\u06CC\u0646" : "\u0622\u0641\u0644\u0627\u06CC\u0646"}</option>`).join("") : '<option value="">\u0627\u06CC\u062C\u0646\u062A\u06CC \u0645\u062A\u0635\u0644 \u0646\u06CC\u0633\u062A</option>';
    $("start-agent-meeting").disabled = !state.availableAgents.length;
    $("start-group-meeting").disabled = !state.availableAgents.length;
  } catch (error) {
    toast(error.message);
  }
}
function renderMeetingList() {
  $("meeting-list").innerHTML = state.meetings.map((meeting) => {
    var _a;
    const last = (meeting.messages || []).slice(-1)[0];
    return `<button type="button" class="compact-item meeting-list-item" data-meeting="${meeting.id}"><span class="grow"><b>${escapeHtml(meeting.title)}</b><small>${escapeHtml(((_a = last == null ? void 0 : last.content) == null ? void 0 : _a.slice(0, 90)) || "\u0647\u0646\u0648\u0632 \u067E\u06CC\u0627\u0645\u06CC \u0646\u062F\u0627\u0631\u062F")}</small></span><span class="status-pill ${meeting.status === "active" ? "success" : ""}">${meeting.status === "active" ? "\u0641\u0639\u0627\u0644" : "\u0628\u0633\u062A\u0647"}</span></button>`;
  }).join("") || '<div class="muted" style="font-size:12px">\u0647\u0646\u0648\u0632 \u062C\u0644\u0633\u0647\u200C\u0627\u06CC \u0646\u062F\u0627\u0631\u06CC.</div>';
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
    const agent = state.availableAgents.find((item) => item.id === message.agent_id);
    const label = role === "user" ? "\u0634\u0645\u0627" : role === "assistant" ? "\u0633\u06CC\u0645\u0631\u063A" : (agent == null ? void 0 : agent.name) || "\u0627\u06CC\u062C\u0646\u062A";
    return `<div class="meeting-bubble ${escapeHtml(role)}"><small>${label} \xB7 ${timeLabel(message.created_at)}</small>${escapeHtml(message.content)}</div>`;
  }).join("") || '<div class="muted" style="text-align:center;margin:auto">\u0627\u0648\u0644\u06CC\u0646 \u067E\u06CC\u0627\u0645 \u062C\u0644\u0633\u0647 \u0631\u0627 \u0628\u0641\u0631\u0633\u062A.</div>';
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
      } catch (_) {
      }
    }, 2500);
  } catch (error) {
    toast(error.message);
  }
}
async function startUserMeeting(type) {
  const body = { type };
  if (type === "agent" || type === "group") body.agent_id = $("meeting-agent-select").value;
  if (type !== "agent") body.model = $("meeting-model-select").value;
  if ((type === "agent" || type === "group") && !body.agent_id) {
    toast("\u0627\u06CC\u062C\u0646\u062A\u06CC \u0628\u0631\u0627\u06CC \u062C\u0644\u0633\u0647 \u0627\u0646\u062A\u062E\u0627\u0628 \u0646\u0634\u062F\u0647 \u0627\u0633\u062A.");
    return;
  }
  try {
    const data = await request("/api/meetings", { method: "POST", json: body });
    await openUserMeeting(data.meeting.id);
  } catch (error) {
    toast(error.message);
  }
}
function closeMeetingRoom() {
  clearInterval(state.meetingPoll);
  state.meetingPoll = null;
  state.activeMeeting = null;
  $("meeting-room").hidden = true;
  $("meeting-home").hidden = false;
  openMeetings();
}
function selectedToolOption() {
  return state.agentOptions.find((option) => option.id === state.selectedTool) || null;
}
function toolInputHint(input) {
  const hints = {
    none: "\u062F\u0633\u062A\u0648\u0631 \u0631\u0627 \u0628\u0646\u0648\u06CC\u0633\u061B \u0627\u0628\u0632\u0627\u0631 \u0628\u0647\u200C\u0635\u0648\u0631\u062A \u062E\u0648\u062F\u06A9\u0627\u0631 \u0628\u0647 \u06A9\u0627\u0631 \u0645\u06CC\u200C\u0627\u0641\u062A\u062F.",
    image: "\u0628\u0631\u0627\u06CC \u0627\u06CC\u0646 \u0627\u0628\u0632\u0627\u0631 \u0645\u06CC\u200C\u062A\u0648\u0627\u0646\u06CC \u06CC\u06A9 \u062A\u0635\u0648\u06CC\u0631 \u0647\u0645 \u067E\u06CC\u0648\u0633\u062A \u06A9\u0646\u06CC.",
    video: "\u0628\u0631\u0627\u06CC \u0648\u06CC\u0631\u0627\u06CC\u0634\u060C \u0648\u06CC\u062F\u06CC\u0648\u06CC \u062E\u0648\u062F\u062A \u0631\u0627 \u0627\u0632 \u062F\u06A9\u0645\u0647\u0654 \u067E\u06CC\u0648\u0633\u062A \u0628\u0627\u0631\u06AF\u0630\u0627\u0631\u06CC \u06A9\u0646.",
    audio: "\u0641\u0627\u06CC\u0644 \u0635\u0648\u062A\u06CC \u06CC\u0627 \u0648\u06CC\u062F\u06CC\u0648\u06CC\u06CC \u0644\u0627\u0632\u0645 \u0627\u0633\u062A.",
    video_or_text: "\u0645\u06CC\u200C\u062A\u0648\u0627\u0646\u06CC \u0648\u06CC\u062F\u06CC\u0648 \u067E\u06CC\u0648\u0633\u062A \u06A9\u0646\u06CC \u06CC\u0627 \u0641\u0642\u0637 \u0645\u062A\u0646 \u0648 \u0632\u06CC\u0631\u0646\u0648\u06CC\u0633 \u0631\u0627 \u0628\u0646\u0648\u06CC\u0633\u06CC.",
    video_or_image: "\u0648\u06CC\u062F\u06CC\u0648 \u06CC\u0627 \u062A\u0635\u0648\u06CC\u0631 \u0645\u0648\u0631\u062F\u0646\u0638\u0631 \u0631\u0627 \u067E\u06CC\u0648\u0633\u062A \u06A9\u0646.",
    audio_or_video: "\u0641\u0627\u06CC\u0644 \u0635\u0648\u062A\u06CC \u06CC\u0627 \u0648\u06CC\u062F\u06CC\u0648\u06CC\u06CC \u0631\u0627 \u067E\u06CC\u0648\u0633\u062A \u06A9\u0646.",
    document: "\u0633\u0646\u062F \u06CC\u0627 \u062F\u0627\u062F\u0647\u0654 \u0645\u0648\u0631\u062F\u0646\u0638\u0631 \u0631\u0627 \u067E\u06CC\u0648\u0633\u062A \u06A9\u0646."
  };
  return hints[input] || hints.none;
}
function updateToolContext() {
  const option = selectedToolOption();
  const box = $("tool-context");
  const trigger = $("tools-button");
  if (!box || !trigger) return;
  trigger.classList.toggle("active", Boolean(option));
  box.hidden = !option;
  if (!option) {
    $("message-input").placeholder = "\u0628\u0631\u0627\u06CC \u0633\u06CC\u0645\u0631\u063A \u0628\u0646\u0648\u06CC\u0633\u2026";
    return;
  }
  $("tool-context-name").textContent = option.name;
  $("tool-context-hint").textContent = toolInputHint(option.input);
  $("message-input").placeholder = option.example || "\u062F\u0633\u062A\u0648\u0631 \u0627\u06CC\u0646 \u0627\u0628\u0632\u0627\u0631 \u0631\u0627 \u0628\u0646\u0648\u06CC\u0633\u2026";
}
function openDirectTool(option) {
  const target = String(option.direct || "");
  if (target === "apps") {
    $("apps-button").click();
    return;
  }
  if (target === "market") {
    $("market-button").click();
    return;
  }
  if (target.startsWith("studio:")) {
    const type = target.split(":")[1] || "image";
    $("studio-button").click();
    setTimeout(() => {
      if ($("studio-type")) $("studio-type").value = type;
      if ($("studio-prompt") && option.example) $("studio-prompt").placeholder = option.example;
      if ($("studio-prompt")) $("studio-prompt").focus();
    }, 80);
  }
}
function chooseTool(option) {
  if (!option) return;
  closeModal("tools-modal");
  if (option.direct) {
    openDirectTool(option);
    return;
  }
  state.selectedTool = option.id;
  updateToolContext();
  toast(`${option.name} \u0641\u0639\u0627\u0644 \u0634\u062F.`);
  $("message-input").focus();
}
function renderToolCategories() {
  const root = $("tool-categories");
  if (!root) return;
  root.innerHTML = "";
  const categories = ["\u0647\u0645\u0647", ...new Set(state.agentOptions.map((option) => option.category).filter(Boolean))];
  categories.forEach((category) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = category === state.toolCategory ? "active" : "";
    button.textContent = category;
    button.addEventListener("click", () => {
      state.toolCategory = category;
      renderToolCategories();
      renderToolGrid();
    });
    root.appendChild(button);
  });
}
function renderToolGrid() {
  const root = $("tool-grid");
  if (!root) return;
  root.innerHTML = "";
  const query = ($("tool-search-input") ? $("tool-search-input").value : "").trim().toLowerCase();
  const options = state.agentOptions.filter((option) => {
    const categoryMatch = state.toolCategory === "\u0647\u0645\u0647" || option.category === state.toolCategory;
    const haystack = `${option.name} ${option.description} ${option.category}`.toLowerCase();
    return categoryMatch && (!query || haystack.includes(query));
  });
  if (!options.length) {
    const empty = document.createElement("p");
    empty.className = "muted tool-empty";
    empty.textContent = "\u0627\u0628\u0632\u0627\u0631\u06CC \u0628\u0627 \u0627\u06CC\u0646 \u0645\u0634\u062E\u0635\u0627\u062A \u067E\u06CC\u062F\u0627 \u0646\u0634\u062F.";
    root.appendChild(empty);
    return;
  }
  options.forEach((option) => {
    const card = document.createElement("button");
    card.type = "button";
    card.className = "tool-card";
    const top = document.createElement("span");
    top.className = "tool-card-top";
    const category = document.createElement("small");
    category.textContent = option.category;
    const action = document.createElement("i");
    action.textContent = option.direct ? "\u0628\u062E\u0634 \u062A\u062E\u0635\u0635\u06CC \u2197" : "\u0627\u062C\u0631\u0627 \u0628\u0627 \u0627\u0628\u0632\u0627\u0631";
    top.append(category, action);
    const title = document.createElement("b");
    title.textContent = option.name;
    const description = document.createElement("span");
    description.className = "tool-card-description";
    description.textContent = option.description;
    const example = document.createElement("em");
    example.textContent = option.example;
    card.append(top, title, description, example);
    card.addEventListener("click", () => chooseTool(option));
    root.appendChild(card);
  });
}
async function openToolPicker() {
  if (!state.agentOptions.length) {
    try {
      const data = await request("/api/agent-options");
      state.agentOptions = data.options || [];
    } catch (error) {
      toast(error.message);
      return;
    }
  }
  state.toolCategory = "\u0647\u0645\u0647";
  if ($("tool-search-input")) $("tool-search-input").value = "";
  renderToolCategories();
  renderToolGrid();
  openModal("tools-modal");
}
$("tools-button").addEventListener("click", openToolPicker);
$("tool-context-clear").addEventListener("click", () => {
  state.selectedTool = "";
  updateToolContext();
});
if ($("tool-search-input")) $("tool-search-input").addEventListener("input", renderToolGrid);
$("theme-toggle").addEventListener("click", () => setTheme(document.documentElement.dataset.theme === "dark" ? "light" : "dark"));
$("focus-toggle").addEventListener("click", () => {
  state.focusMode = !state.focusMode;
  localStorage.setItem("simorgh-focus-mode", state.focusMode ? "1" : "0");
  const hadWorklog = Boolean($("worklog-message"));
  applyFocusMode();
  renderMessages();
  if (hadWorklog && state.activeJob) addWorklog(state.activeJob);
  checkHealth();
  toast(state.focusMode ? "حالت ۱۰۰٪ سیمرغ فعال شد؛ فقط نتیجه را نشان می‌دهم." : "نمای فنی فعال شد؛ جزئیات اجرا هم نمایش داده می‌شود.");
});
$("new-chat").addEventListener("click", resetConversationView);
$("menu-button").addEventListener("click", openSidebar);
$("sidebar-close").addEventListener("click", closeSidebar);
$("sidebar-scrim").addEventListener("click", closeSidebar);
$("model-select").addEventListener("change", () => {
  if (state.current) {
    toast("\u0645\u062F\u0644 \u0628\u0631\u0627\u06CC \u06AF\u0641\u062A\u200C\u0648\u06AF\u0648\u06CC \u062A\u0627\u0632\u0647 \u0627\u0639\u0645\u0627\u0644 \u0634\u062F.");
    resetConversationView();
  }
  updateUsageLine();
});
$("composer").addEventListener("submit", (event) => {
  event.preventDefault();
  sendMessage();
});
$("message-input").addEventListener("keydown", (event) => {
  if (event.key === "Enter" && !event.shiftKey) {
    event.preventDefault();
    $("composer").requestSubmit();
  }
});
$("message-input").addEventListener("input", (event) => {
  event.target.style.height = "42px";
  event.target.style.height = `${Math.min(170, event.target.scrollHeight)}px`;
});
$("attach-button").addEventListener("click", () => $("file-input").click());
$("file-input").addEventListener("change", (event) => {
  var _a;
  const file = (_a = event.target.files) == null ? void 0 : _a[0];
  event.target.value = "";
  uploadAttachment(file);
});
$("attachment-remove").addEventListener("click", () => {
  state.attached = [];
  renderAttachment();
});
$("profile-button").addEventListener("click", () => openModal("profile-modal"));
$("support-button").addEventListener("click", () => {
  closeModal("profile-modal");
  openSupport();
});
$("support-form").addEventListener("submit", async (event) => {
  var _a;
  event.preventDefault();
  const form = new FormData(event.target);
  try {
    await request("/api/support/tickets", { method: "POST", json: { subject: form.get("subject"), message: form.get("message"), conversation_id: ((_a = state.current) == null ? void 0 : _a.id) || "" } });
    event.target.reset();
    toast("\u062F\u0631\u062E\u0648\u0627\u0633\u062A \u062A\u0648 \u0628\u0631\u0627\u06CC \u0645\u062F\u06CC\u0631\u06CC\u062A \u062B\u0628\u062A \u0634\u062F.");
    await loadSupportTickets();
  } catch (error) {
    toast(error.message);
  }
});
$("plan-card").addEventListener("click", openBilling);
$("notifications-button").addEventListener("click", () => {
  renderNotifications();
  openModal("notifications-modal");
});
$("meeting-button").addEventListener("click", openMeetings);
$("start-assistant-meeting").addEventListener("click", () => startUserMeeting("assistant"));
$("start-agent-meeting").addEventListener("click", () => startUserMeeting("agent"));
$("start-group-meeting").addEventListener("click", () => startUserMeeting("group"));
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
  } catch (error) {
    toast(error.message);
  }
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
      if (model) {
        model.usage = data.usage;
        updateUsageLine();
      }
    }
  } catch (error) {
    toast(error.message);
    input.value = content;
  }
});
$("export-button").addEventListener("click", () => openModal("export-modal"));
document.querySelectorAll("[data-close-modal]").forEach((button) => button.addEventListener("click", () => button.closest(".modal").hidden = true));
document.querySelectorAll(".modal").forEach((modal) => modal.addEventListener("click", (event) => {
  if (event.target === modal) modal.hidden = true;
}));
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
  } catch (error) {
    toast(error.message);
  } finally {
    button.disabled = false;
  }
});
$("register-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = new FormData(event.target);
  const button = event.target.querySelector("button[type=submit]");
  button.disabled = true;
  try {
    const payload = await request("/api/auth/register", { method: "POST", json: { name: form.get("name"), email: form.get("email"), password: form.get("password") } });
    await enterApp(payload);
  } catch (error) {
    toast(error.message);
  } finally {
    button.disabled = false;
  }
});
$("profile-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = new FormData(event.target);
  try {
    const payload = await request("/api/auth/profile", { method: "PATCH", json: { name: form.get("name"), password: form.get("password") } });
    state.user = payload.user;
    renderUser();
    closeModal("profile-modal");
    toast("\u062A\u0646\u0638\u06CC\u0645\u0627\u062A \u062D\u0633\u0627\u0628 \u0630\u062E\u06CC\u0631\u0647 \u0634\u062F.");
  } catch (error) {
    toast(error.message);
  }
});
$("logout-button").addEventListener("click", async () => {
  try {
    await request("/api/auth/logout", { method: "POST", json: {} });
  } catch (_) {
  }
  location.reload();
});
const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
if (SpeechRecognition) {
  const recognition = new SpeechRecognition();
  recognition.lang = "fa-IR";
  recognition.interimResults = true;
  let listening = false;
  $("mic-button").addEventListener("click", () => {
    if (listening) {
      recognition.stop();
      return;
    }
    try {
      recognition.start();
    } catch (_) {
      toast("\u0645\u06CC\u06A9\u0631\u0648\u0641\u0648\u0646 \u062F\u0631 \u062F\u0633\u062A\u0631\u0633 \u0646\u06CC\u0633\u062A.");
    }
  });
  recognition.addEventListener("start", () => {
    listening = true;
  });
  recognition.addEventListener("end", () => {
    listening = false;
  });
  recognition.addEventListener("result", (event) => {
    $("message-input").value = Array.from(event.results).map((result) => {
      var _a;
      return ((_a = result[0]) == null ? void 0 : _a.transcript) || "";
    }).join("");
    $("message-input").dispatchEvent(new Event("input"));
  });
  recognition.addEventListener("error", () => toast("\u06AF\u0641\u062A\u0627\u0631 \u062F\u0631\u06CC\u0627\u0641\u062A \u0646\u0634\u062F\u061B \u0645\u06CC\u200C\u062A\u0648\u0627\u0646\u06CC \u062A\u0627\u06CC\u067E \u06A9\u0646\u06CC."));
} else {
  $("mic-button").hidden = true;
}
async function checkHealth() {
  try {
    const health = await request("/api/health");
    updateConnection(health.agent_bridge, health.dispatcher);
  } catch (_) {
    $("connection-status").classList.remove("online");
    $("connection-status").textContent = "\u0627\u0631\u062A\u0628\u0627\u0637 \u0642\u0637\u0639 \u0627\u0633\u062A";
  }
}
(async function boot() {
  const savedTheme = localStorage.getItem("simorgh-theme");
  setTheme(savedTheme || (matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark"));
  applyFocusMode();
  setupGoogle();
  try {
    const me = await request("/api/auth/me");
    if (!me.authenticated) {
      showAuth();
      return;
    }
    state.user = me.user;
    state.csrf = me.csrf;
    showApp();
    await loadBootstrap();
  } catch (_) {
    showAuth();
  }
  checkHealth();
  setInterval(checkHealth, 3e4);
})();
