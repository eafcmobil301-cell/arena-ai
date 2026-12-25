"use strict";

const $ = (id) => document.getElementById(id);
const API_BASE = location.pathname.startsWith("/arta-studio") ? "/arta-studio" : "";
const api = (path) => `${API_BASE}${path}`;
const faNumber = new Intl.NumberFormat("fa-IR");
const admin = {
  csrf: "",
  username: "",
  setupRequired: false,
  section: "dashboard",
  dashboard: null,
  agents: [],
  commands: [],
  leaderboard: [],
  tickets: [],
  meetings: [],
  users: [],
  billing: null,
  content: [],
  settings: null,
  activeMeeting: null,
  poll: null,
};
let toastTimer = null;

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;" }[char]));
}
function toast(text) {
  const node = $("toast");
  node.textContent = text;
  node.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { node.hidden = true; }, 4200);
}
function dateLabel(value) {
  try { return new Intl.DateTimeFormat("fa-IR", { dateStyle: "short", timeStyle: "short" }).format(new Date(value)); } catch (_) { return ""; }
}
async function adminRequest(path, options = {}) {
  const method = options.method || "GET";
  const headers = { ...(options.headers || {}) };
  if (options.json !== undefined) {
    headers["Content-Type"] = "application/json";
    options.body = JSON.stringify(options.json);
  }
  if (method !== "GET" && admin.csrf) headers["X-CSRF-Token"] = admin.csrf;
  const response = await fetch(api(path), { method, headers, body: options.body, credentials: "same-origin", cache: "no-store" });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(payload.detail || `خطای ارتباط (${response.status})`);
    error.status = response.status;
    error.payload = payload;
    if (response.status === 401 && path !== "/api/admin/login") showLogin();
    throw error;
  }
  return payload;
}
function showLogin() {
  $("admin-shell").hidden = true;
  $("admin-login").hidden = false;
  clearInterval(admin.poll);
  const setup = admin.setupRequired;
  $("admin-auth-title").textContent = setup ? "راه‌اندازی مدیریت سیمرغ" : "ورود امن مدیریت";
  $("admin-auth-subtitle").textContent = setup ? "یک بار نام کاربری و رمز قوی مدیریت را بساز." : "این بخش فقط برای مدیر سیمرغ است.";
  $("admin-confirm-wrap").hidden = !setup;
  $("admin-code-wrap").hidden = !setup;
  $("admin-setup-hint").hidden = !setup;
  $("admin-login-form").elements.confirm_password.required = setup;
  $("admin-login-form").elements.setup_code.required = setup;
  $("admin-login-form").elements.password.autocomplete = setup ? "new-password" : "current-password";
  $("admin-login-form").querySelector("button[type=submit]").textContent = setup ? "ساخت حساب مدیریت" : "ورود به پنل";
}
async function loadAdminSetupState() {
  try {
    const payload = await adminRequest("/api/admin/setup-state");
    admin.setupRequired = Boolean(payload.setup_required);
  } catch (_) {
    admin.setupRequired = false;
  }
}
function showAdmin() {
  $("admin-login").hidden = true;
  $("admin-shell").hidden = false;
  $("admin-identity").textContent = admin.username || "مدیر";
}
function setTheme(theme) {
  document.documentElement.dataset.theme = theme;
  $("admin-theme").textContent = theme === "dark" ? "☾" : "☀";
  document.querySelector('meta[name="theme-color"]').content = theme === "dark" ? "#0b0d12" : "#f5f6fa";
  localStorage.setItem("simorgh-admin-theme", theme);
}
function openAdminMenu() { $("admin-sidebar").classList.add("open"); $("admin-scrim").classList.add("visible"); }
function closeAdminMenu() { $("admin-sidebar").classList.remove("open"); $("admin-scrim").classList.remove("visible"); }
function openAdminModal(id) { $(id).hidden = false; }
function closeAdminModal(id) { $(id).hidden = true; }
function switchSection(section) {
  admin.section = section;
  document.querySelectorAll(".admin-nav").forEach((button) => button.classList.toggle("active", button.dataset.section === section));
  document.querySelectorAll(".admin-section").forEach((node) => node.classList.toggle("active", node.id === `section-${section}`));
  closeAdminMenu();
  refreshSection(section);
}
async function refreshSection(section = admin.section) {
  try {
    if (section === "dashboard") await loadDashboard();
    if (section === "agents") await loadAgents();
    if (section === "meetings") await loadMeetings();
    if (section === "users") await loadUsers();
    if (section === "billing") await loadBilling();
    if (section === "content") { await loadAgents(); await loadContent(); await loadSettings(); }
    if (section === "settings") await loadSettings();
  } catch (error) { toast(error.message); }
}

async function loadDashboard() {
  const data = await adminRequest("/api/admin/dashboard");
  admin.dashboard = data;
  const stats = data.stats || {};
  const cards = [
    ["♙", stats.users || 0, "کل کاربران"],
    ["◌", stats.messages_today || 0, "پیام امروز"],
    ["◉", `${faNumber.format(stats.agents_online || 0)} / ${faNumber.format(stats.agents_total || 0)}`, "ایجنت آنلاین"],
    ["▤", stats.pending_receipts || 0, "رسید در انتظار"],
    ["♧", stats.conversations || 0, "گفت‌وگوها"],
    ["✦", stats.content_items || 0, "محتوای ساخته‌شده"],
    ["✓", stats.active_users || 0, "کاربر فعال"],
    ["⊘", stats.blocked_users || 0, "کاربر مسدود"],
  ];
  $("stats-grid").innerHTML = cards.map(([icon, value, label]) => `<div class="stat-card"><span class="stat-icon">${icon}</span><b>${typeof value === "number" ? faNumber.format(value) : escapeHtml(value)}</b><span>${label}</span></div>`).join("");
  $("dashboard-agents").innerHTML = (data.agents || []).slice(0, 5).map(agentHtml).join("") || '<div class="empty-admin">هنوز ایجنتی ثبت نشده است.</div>';
  $("dashboard-users").innerHTML = (data.recent_users || []).slice(-6).reverse().map((user) => `<div class="compact-item"><span class="avatar">${escapeHtml((user.name || "س").charAt(0))}</span><span class="grow"><b>${escapeHtml(user.name)}</b><small>${escapeHtml(user.email)}</small></span><small>${dateLabel(user.created_at)}</small></div>`).join("") || '<div class="empty-admin">کاربری ثبت نشده است.</div>';
  $("agents-online-count").textContent = faNumber.format(stats.agents_online || 0);
  $("receipts-count").hidden = !(stats.pending_receipts > 0);
  $("receipts-count").textContent = faNumber.format(stats.pending_receipts || 0);
}
function agentHtml(agent) {
  const status = agent.online ? (agent.active_jobs > 0 ? "busy" : "online") : "offline";
  const label = status === "online" ? "آنلاین" : status === "busy" ? "مشغول" : "آفلاین";
  return `<div class="agent-row"><span class="agent-avatar">${escapeHtml((agent.name || agent.id).charAt(0))}</span><span class="agent-info"><b>${escapeHtml(agent.name || agent.id)}</b><small>${escapeHtml(agent.id)} · ظرفیت ${faNumber.format(agent.capacity || 1)} · ${faNumber.format(agent.pending_commands || 0)} فرمان</small></span><span class="agent-status ${status}"><i></i>${label}</span><span class="agent-actions"><button data-agent-chat="${escapeHtml(agent.id)}" data-agent-name="${escapeHtml(agent.name || agent.id)}">گفت‌وگو</button><button data-agent-meeting="${escapeHtml(agent.id)}">جلسه</button><button class="danger" data-agent-remove="${escapeHtml(agent.id)}">حذف</button></span></div>`;
}
async function loadAgents() {
  const [data, dispatcherData] = await Promise.all([
    adminRequest("/api/admin/agents"),
    adminRequest("/api/admin/dispatcher").catch(() => null),
  ]);
  admin.agents = data.agents || [];
  if (dispatcherData) {
    const d = dispatcherData.dispatcher || {};
    $("dispatcher-stats").innerHTML = [
      ["آنلاین", d.online_workers || 0],
      ["ظرفیت کل", d.capacity || 0],
      ["در صف", d.queued || 0],
      ["Lease فعال", d.active_leases || 0],
      ["ناموفق", d.failed || 0],
    ].map(([label, value]) => `<div class="stat-card"><b style="font-size:22px">${faNumber.format(value)}</b><span>${escapeHtml(label)}</span></div>`).join("");
    $("dispatcher-note").textContent = `Heartbeat: ${faNumber.format(dispatcherData.heartbeat_ttl || 45)} ثانیه · Lease: ${faNumber.format(dispatcherData.lease_seconds || 180)} ثانیه · حداکثر تلاش: ${faNumber.format(dispatcherData.max_attempts || 3)} · مسیریابی چسبان کاربر به Worker فعال.`;
  }
  admin.commands = data.commands || [];
  admin.leaderboard = data.leaderboard || [];
  $("agents-list").innerHTML = admin.agents.map(agentHtml).join("") || '<div class="empty-admin">هیچ ایجنتی ثبت نشده است. ابتدا Connector را روی Worker اجرا کن.</div>';
  const bestDay = data.best_day;
  const bestMonth = data.best_month;
  $("agent-best-cards").innerHTML = [
    ["★", bestDay?.name || "هنوز مشخص نیست", `بهترین امروز · ${faNumber.format(bestDay?.completed_day || 0)} پاسخ`],
    ["♛", bestMonth?.name || "هنوز مشخص نیست", `بهترین این ماه · ${faNumber.format(bestMonth?.completed_month || 0)} پاسخ`],
  ].map(([icon, name, label]) => `<div class="stat-card"><span class="stat-icon">${icon}</span><b style="font-size:17px">${escapeHtml(name)}</b><span>${escapeHtml(label)}</span></div>`).join("");
  $("agent-leaderboard").innerHTML = admin.leaderboard.map((agent) => `<tr><td>${escapeHtml(agent.name)}</td><td><span class="status-pill ${agent.online ? "success" : ""}">${agent.online ? "آنلاین" : "آفلاین"}</span></td><td>${faNumber.format(agent.completed_day)}</td><td>${faNumber.format(agent.completed_month)}</td><td>${faNumber.format(agent.completed_total)}</td><td>${faNumber.format(agent.meetings)}</td><td>${agent.average_response_seconds == null ? "—" : faNumber.format(agent.average_response_seconds) + " ثانیه"}</td></tr>`).join("") || '<tr><td colspan="7"><div class="empty-admin">آماری ثبت نشده است.</div></td></tr>';
  $("commands-list").innerHTML = admin.commands.slice(0, 20).map((command) => `<div class="compact-item"><span class="grow"><b>${escapeHtml(command.agent_id)} · ${escapeHtml(command.type)}</b><small>${escapeHtml((command.content || "").slice(0, 120))}</small></span><span class="status-pill ${command.status === "completed" ? "success" : "warning"}">${command.status === "completed" ? "پاسخ داده شد" : command.status === "claimed" ? "در حال انجام" : "در صف"}</span></div>`).join("") || '<div class="empty-admin">فرمانی ثبت نشده است.</div>';
}
function openCommandModal(agentId, agentName) {
  $("command-agent-name").textContent = `گفت‌وگو با ${agentName || agentId}`;
  $("command-form").elements.agent_id.value = agentId;
  $("command-form").elements.content.value = "";
  const history = admin.commands.filter((command) => command.agent_id === agentId).slice(0, 30);
  $("agent-command-history").innerHTML = history.map((command) => `<div class="command-item"><b>${escapeHtml(command.type)} · ${command.status === "completed" ? "پاسخ" : "ارسال"}</b><div>${escapeHtml(command.response || command.content || "")}</div><small>${dateLabel(command.created_at)}</small></div>`).join("") || '<div class="empty-admin">هنوز گفت‌وگویی با این ایجنت نداری.</div>';
  openAdminModal("command-modal");
}
async function loadMeetings() {
  const data = await adminRequest("/api/admin/meetings");
  admin.meetings = data.meetings || [];
  renderMeetingsList();
}
function renderMeetingsList() {
  $("meetings-list").innerHTML = admin.meetings.map((meeting) => `<button class="compact-item" style="width:100%;border:0;background:transparent;text-align:right;cursor:pointer" data-meeting-id="${meeting.id}"><span class="grow"><b>${escapeHtml(meeting.title)}</b><small>${meeting.type === "all" ? "همهٔ ایجنت‌ها" : "تک‌به‌تک"} · ${faNumber.format((meeting.messages || []).length)} پیام</small></span><span class="status-pill ${meeting.status === "active" ? "success" : ""}">${meeting.status === "active" ? "فعال" : "بسته"}</span></button>`).join("") || '<div class="empty-admin">جلسه‌ای ساخته نشده است.</div>';
}
function renderMeeting(meeting) {
  admin.activeMeeting = meeting;
  $("meeting-title").textContent = meeting.title;
  $("close-meeting").hidden = meeting.status !== "active";
  $("meeting-form").hidden = meeting.status !== "active";
  $("meeting-messages").innerHTML = (meeting.messages || []).map((message) => `<div class="meeting-message ${message.role === "admin" ? "admin" : "agent"}"><small>${message.role === "admin" ? "مدیریت" : escapeHtml(message.agent_id || "ایجنت")} · ${dateLabel(message.created_at)}</small>${escapeHtml(message.content)}</div>`).join("") || '<div class="empty-admin">هنوز پیامی در این جلسه نیست.</div>';
  $("meeting-messages").scrollTop = $("meeting-messages").scrollHeight;
}
async function openMeeting(id) {
  const data = await adminRequest(`/api/admin/meetings/${id}`);
  renderMeeting(data.meeting);
}
async function loadUsers() {
  const [data, ticketData] = await Promise.all([
    adminRequest("/api/admin/users"),
    adminRequest("/api/admin/tickets").catch(() => ({ tickets: [] })),
  ]);
  admin.users = data.users || [];
  admin.tickets = ticketData.tickets || [];
  renderUsers();
}
function renderUsers() {
  const query = ($("user-search").value || "").trim().toLowerCase();
  const users = admin.users.filter((user) => !query || `${user.name} ${user.email}`.toLowerCase().includes(query));
  $("users-summary").textContent = `${faNumber.format(users.length)} کاربر`;
  $("users-table").innerHTML = users.map((user) => `<tr><td><span class="user-cell"><span class="avatar">${escapeHtml((user.name || "س").charAt(0))}</span><span><b>${escapeHtml(user.name)}</b><small>${escapeHtml(user.email)}</small></span></span></td><td><span class="status-pill ${user.status === "blocked" ? "danger" : "success"}">${user.status === "blocked" ? "مسدود" : "فعال"}</span></td><td>${user.plan === "pro_max" ? "Pro Max" : "آزاد"}</td><td>${faNumber.format(user.message_count || 0)} / ${faNumber.format(user.concurrent_messages || 0)}</td><td>${user.open_tickets ? `<span class="status-pill warning">${faNumber.format(user.open_tickets)} باز</span>` : faNumber.format(user.ticket_count || 0)}</td><td>${dateLabel(user.created_at)}</td><td><button class="table-action" data-user-edit="${user.id}">ویرایش</button></td></tr>`).join("") || '<tr><td colspan="7"><div class="empty-admin">کاربری پیدا نشد.</div></td></tr>';
}
function openUserEditor(userId) {
  const user = admin.users.find((item) => item.id === userId);
  if (!user) return;
  $("user-modal-title").textContent = user.name;
  $("user-form").elements.id.value = user.id;
  $("user-form").elements.status.value = user.status || "active";
  $("user-form").elements.plan.value = user.plan || "free";
  $("user-form").elements.plan_expires_at.value = user.plan_expires_at ? String(user.plan_expires_at).slice(0, 16) : "";
  $("user-form").elements.override_simorgh_1.value = user.limit_overrides?.["simorgh-1"] ?? "";
  $("user-form").elements.override_simorgh_1_pro.value = user.limit_overrides?.["simorgh-1-pro"] ?? "";
  $("user-form").elements.override_simorgh_1_pro_max.value = user.limit_overrides?.["simorgh-1-pro-max"] ?? "";
  renderUserTickets(userId);
  openAdminModal("user-modal");
}
function renderUserTickets(userId) {
  const tickets = admin.tickets.filter((ticket) => ticket.user_id === userId);
  $("user-tickets").innerHTML = tickets.map((ticket) => `<div class="command-item"><b>${escapeHtml(ticket.subject)}</b><div>${escapeHtml(ticket.message)}</div><small>${dateLabel(ticket.created_at)} · ${ticket.status === "open" ? "در انتظار پاسخ" : "پاسخ داده شده"}</small>${ticket.admin_response ? `<p>${escapeHtml(ticket.admin_response)}</p>` : ""}<button class="table-action" type="button" data-ticket-response="${ticket.id}">${ticket.admin_response ? "ویرایش پاسخ" : "پاسخ به درخواست"}</button></div>`).join("") || '<div class="empty-admin">درخواست یا نگرانی ثبت نشده است.</div>';
}
async function loadBilling() {
  const data = await adminRequest("/api/admin/subscriptions");
  admin.billing = data;
  const settings = data.settings || {};
  $("billing-state").textContent = settings.subscriptions_enabled ? "خرید فعال است" : "خرید بسته است";
  $("billing-state").className = `status-pill ${settings.subscriptions_enabled ? "success" : "warning"}`;
  $("billing-table").innerHTML = (data.requests || []).map((request) => `<tr><td>${escapeHtml(request.user_id)}</td><td>${escapeHtml(settings.plans?.[request.plan]?.name || request.plan)}</td><td><span dir="ltr">•••• ${escapeHtml(request.card_last4)}</span><br><small>${escapeHtml(request.receipt_email)}</small></td><td>${request.receipt ? `<a class="table-action" href="${api(`/api/admin/receipts/${request.receipt.id}`)}" target="_blank">مشاهدهٔ رسید</a>` : "—"}</td><td><span class="status-pill ${request.status === "approved" ? "success" : request.status === "rejected" ? "danger" : "warning"}">${escapeHtml(request.status)}</span></td><td>${request.status === "receipt_submitted" || request.status === "awaiting_receipt" ? `<button class="table-action approve" data-review="${request.id}" data-decision="approve">تأیید</button><button class="table-action reject" data-review="${request.id}" data-decision="reject">رد</button>` : "—"}</td></tr>`).join("") || '<tr><td colspan="6"><div class="empty-admin">درخواست اشتراکی ثبت نشده است.</div></td></tr>';
}
async function loadContent() {
  const data = await adminRequest("/api/admin/content");
  admin.content = data.items || [];
  $("content-agent-select").innerHTML = '<option value="">سفارش برای همهٔ ایجنت‌های آماده</option>' + admin.agents.filter((agent) => agent.online).map((agent) => `<option value="${escapeHtml(agent.id)}">${escapeHtml(agent.name || agent.id)}</option>`).join("");
  const statusLabels = { draft: "پیش‌نویس", producing: "در حال تولید", ready: "آماده", published: "منتشرشده" };
  $("content-list").innerHTML = admin.content.map((item) => `<div class="content-item"><span class="content-type">${escapeHtml(item.type)}</span><h3>${escapeHtml(item.title || "بدون عنوان")}</h3><p>${escapeHtml(item.prompt || "")}</p><span class="status-pill ${item.status === "published" || item.status === "ready" ? "success" : "warning"}">${escapeHtml(statusLabels[item.status] || item.status)}</span>${item.assigned_agent ? `<small class="muted">ایجنت: ${escapeHtml(item.assigned_agent)}</small>` : ""}<div class="content-actions">${item.type === "poster" ? `<button class="table-action" data-generate-poster="${item.id}">ساخت پوستر</button>` : ""}<button class="table-action" data-produce-content="${item.id}">سفارش تولید به ایجنت</button>${item.file_id || item.url ? `<button class="table-action" data-upload-gofile="${item.id}">آپلود در GoFile</button>` : ""}<button class="table-action" data-publish-content="${item.id}">ارسال به کاربران</button><button class="table-action" data-gofile-content="${item.id}">ثبت دستی GoFile</button>${item.gofile_url ? `<a class="table-action" href="${escapeHtml(item.gofile_url)}" target="_blank" rel="noopener">بازکردن GoFile</a>` : ""}</div></div>`).join("") || '<div class="empty-admin">محتوایی ساخته نشده است.</div>';
}
async function loadSettings() {
  const data = await adminRequest("/api/admin/settings");
  admin.settings = data.settings || {};
  const settings = admin.settings;
  const form = $("settings-form");
  form.elements["limit_simorgh-1"].value = settings.limits?.["simorgh-1"] ?? 18;
  form.elements["limit_simorgh-1-pro"].value = settings.limits?.["simorgh-1-pro"] ?? 10;
  form.elements["limit_simorgh-1-pro-max"].value = settings.limits?.["simorgh-1-pro-max"] ?? 60;
  form.elements.google_client_id.value = settings.google_client_id || "";
  form.elements.gofile_token.value = settings.gofile_token || "";
  form.elements.gofile_folder_id.value = settings.gofile_folder_id || "";
  form.elements.subscriptions_enabled.checked = Boolean(settings.subscriptions_enabled);
  form.elements.payment_card.value = settings.payment_card || "";
  form.elements.payment_card_holder.value = settings.payment_card_holder || "";
  form.elements.price_pro_max.value = settings.plans?.pro_max?.price ?? 0;
  form.elements.days_pro_max.value = settings.plans?.pro_max?.days ?? 30;
  const workerBrain = settings.worker_brain || {};
  form.elements.worker_brain_base_url.value = workerBrain.base_url || "https://openrouter.ai/api/v1/chat/completions";
  form.elements.worker_brain_api_key.value = "";
  form.elements.worker_brain_model.value = workerBrain.model || "openai/gpt-4o-mini";
  form.elements.worker_brain_model_pro.value = workerBrain.model_pro || workerBrain.model || "openai/gpt-4o-mini";
  form.elements.worker_brain_model_pro_max.value = workerBrain.model_pro_max || workerBrain.model_pro || workerBrain.model || "openai/gpt-4o-mini";
  $("worker-brain-state").textContent = workerBrain.api_key_configured ? "کلید Brain ذخیره شده · در انتظار Heartbeat Worker" : "Brain هنوز کلید ندارد؛ Worker پیام نمی‌گیرد";
  $("worker-brain-state").className = `status-pill ${workerBrain.api_key_configured ? "success" : "warning"}`;
  $("autopilot-state").textContent = settings.content_autopilot ? "فعال" : "غیرفعال";
  $("autopilot-state").className = `status-pill ${settings.content_autopilot ? "success" : "warning"}`;
}
async function saveSettings(event) {
  event?.preventDefault();
  const form = $("settings-form");
  const payload = {
    limits: {
      "simorgh-1": Number(form.elements["limit_simorgh-1"].value),
      "simorgh-1-pro": Number(form.elements["limit_simorgh-1-pro"].value),
      "simorgh-1-pro-max": Number(form.elements["limit_simorgh-1-pro-max"].value),
    },
    google_client_id: form.elements.google_client_id.value.trim(),
    gofile_token: form.elements.gofile_token.value.trim(),
    gofile_folder_id: form.elements.gofile_folder_id.value.trim(),
    subscriptions_enabled: form.elements.subscriptions_enabled.checked,
    payment_card: form.elements.payment_card.value.replace(/[^0-9]/g, ""),
    payment_card_holder: form.elements.payment_card_holder.value.trim(),
    plans: { pro_max: { name: "سیمرغ ۱ Pro Max", price: Number(form.elements.price_pro_max.value), days: Number(form.elements.days_pro_max.value) } },
    worker_brain: {
      provider: "openrouter",
      base_url: form.elements.worker_brain_base_url.value.trim(),
      api_key: form.elements.worker_brain_api_key.value.trim(),
      model: form.elements.worker_brain_model.value.trim(),
      model_pro: form.elements.worker_brain_model_pro.value.trim(),
      model_pro_max: form.elements.worker_brain_model_pro_max.value.trim(),
    },
  };
  await adminRequest("/api/admin/settings", { method: "POST", json: payload });
  toast("تنظیمات ذخیره شد.");
  await loadSettings();
}
async function generatePoster(itemId) {
  const item = admin.content.find((entry) => entry.id === itemId);
  if (!item) return;
  const canvas = document.createElement("canvas");
  canvas.width = 1080;
  canvas.height = 1350;
  const ctx = canvas.getContext("2d");
  const gradient = ctx.createLinearGradient(0, 0, 1080, 1350);
  gradient.addColorStop(0, "#11152a");
  gradient.addColorStop(.52, "#5b3db5");
  gradient.addColorStop(1, "#087f8c");
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 1080, 1350);
  ctx.globalAlpha = .13;
  for (let i = 0; i < 12; i += 1) {
    ctx.strokeStyle = "#fff";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(540, 500, 120 + i * 48, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
  const logo = new Image();
  logo.src = api("/static/logo.svg");
  await new Promise((resolve) => { logo.onload = resolve; logo.onerror = resolve; });
  try { ctx.drawImage(logo, 82, 76, 120, 120); } catch (_) {}
  ctx.fillStyle = "#fff";
  ctx.font = "bold 48px Tahoma";
  ctx.fillText("سیمرغ", 228, 150);
  ctx.font = "bold 72px Tahoma";
  const words = String(item.title || "سیمرغ").split(" ");
  let line = "";
  let y = 520;
  words.forEach((word) => {
    const test = line ? `${line} ${word}` : word;
    if (ctx.measureText(test).width > 880 && line) { ctx.fillText(line, 90, y); line = word; y += 100; } else line = test;
  });
  if (line) ctx.fillText(line, 90, y);
  ctx.fillStyle = "rgba(255,255,255,.82)";
  ctx.font = "34px Tahoma";
  const promptWords = String(item.prompt || "").split(" ");
  line = "";
  y += 90;
  promptWords.slice(0, 45).forEach((word) => {
    const test = line ? `${line} ${word}` : word;
    if (ctx.measureText(test).width > 880 && line) { ctx.fillText(line, 90, y); line = word; y += 56; } else line = test;
  });
  if (line) ctx.fillText(line, 90, y);
  ctx.fillStyle = "rgba(255,255,255,.72)";
  ctx.font = "26px Tahoma";
  ctx.fillText("simorgh intelligence", 90, 1240);
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
  const body = new FormData();
  body.append("file", new File([blob], `simorgh-poster-${item.id}.png`, { type: "image/png" }));
  const upload = await adminRequest("/api/upload", { method: "POST", body });
  await adminRequest(`/api/admin/content/${item.id}`, { method: "POST", json: { file_id: upload.file.id, url: upload.file.url, status: "ready" } });
  toast("پوستر ساخته و در استودیو ذخیره شد.");
  await loadContent();
}

// Navigation and global events.
document.querySelectorAll(".admin-nav").forEach((button) => button.addEventListener("click", () => switchSection(button.dataset.section)));
document.querySelectorAll("[data-go]").forEach((button) => button.addEventListener("click", () => switchSection(button.dataset.go)));
document.querySelectorAll("[data-refresh]").forEach((button) => button.addEventListener("click", () => refreshSection()));
document.querySelectorAll("[data-admin-close]").forEach((button) => button.addEventListener("click", () => button.closest(".modal").hidden = true));
document.querySelectorAll(".modal").forEach((modal) => modal.addEventListener("click", (event) => { if (event.target === modal) modal.hidden = true; }));
$("admin-menu-button").addEventListener("click", openAdminMenu);
$("admin-scrim").addEventListener("click", closeAdminMenu);
$("admin-theme").addEventListener("click", () => setTheme(document.documentElement.dataset.theme === "dark" ? "light" : "dark"));
$("admin-logout").addEventListener("click", async () => {
  try { await adminRequest("/api/admin/logout", { method: "POST", json: {} }); } catch (_) {}
  location.reload();
});
$("admin-login-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = new FormData(event.target);
  const button = event.target.querySelector("button[type=submit]");
  if (admin.setupRequired && form.get("password") !== form.get("confirm_password")) {
    toast("تکرار رمز عبور یکسان نیست.");
    return;
  }
  button.disabled = true;
  try {
    const setup = admin.setupRequired;
    const payload = await adminRequest(setup ? "/api/admin/setup" : "/api/admin/login", {
      method: "POST",
      json: {
        username: form.get("username"),
        password: form.get("password"),
        ...(setup ? { setup_code: form.get("setup_code") } : {}),
      },
    });
    admin.csrf = payload.csrf;
    admin.username = payload.username;
    admin.setupRequired = false;
    showAdmin();
    await refreshSection();
  } catch (error) { toast(error.message); } finally { button.disabled = false; }
});
$("dispatcher-tick").addEventListener("click", async () => {
  try {
    const result = await adminRequest("/api/admin/dispatcher/tick", { method: "POST", json: {} });
    toast(`Dispatch انجام شد؛ ${faNumber.format(result.dispatcher?.assigned_now || 0)} تخصیص تازه.`);
    await loadAgents();
  } catch (error) { toast(error.message); }
});
$("add-agent-button").addEventListener("click", () => openAdminModal("agent-modal"));
$("copy-agent-token").addEventListener("click", async () => {
  const input = $("agent-token-value");
  input.select();
  try { await navigator.clipboard.writeText(input.value); toast("توکن کپی شد."); } catch (_) { toast("توکن را دستی کپی کن."); }
});
$("agent-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = new FormData(event.target);
  try {
    const payload = await adminRequest("/api/admin/agents", { method: "POST", json: { id: form.get("id"), name: form.get("name"), capacity: Number(form.get("capacity")) } });
    closeAdminModal("agent-modal");
    if (payload.agent_token) {
      $("agent-token-value").value = payload.agent_token;
      openAdminModal("agent-token-modal");
    }
    toast("ایجنت ثبت شد.");
    await loadAgents();
  } catch (error) { toast(error.message); }
});
$("agents-list").addEventListener("click", async (event) => {
  const chat = event.target.closest("[data-agent-chat]");
  const meeting = event.target.closest("[data-agent-meeting]");
  const remove = event.target.closest("[data-agent-remove]");
  if (chat) openCommandModal(chat.dataset.agentChat, chat.dataset.agentName);
  if (meeting) {
    const payload = await adminRequest("/api/admin/meetings", { method: "POST", json: { title: `جلسه با ${meeting.dataset.agentMeeting}`, type: "single", agent_ids: [meeting.dataset.agentMeeting], message: "جلسهٔ تک‌به‌تک با مدیریت آغاز شد." } });
    switchSection("meetings");
    await openMeeting(payload.meeting.id);
  }
  if (remove && confirm("این ایجنت از شبکه حذف شود؟")) {
    await adminRequest(`/api/admin/agents/${encodeURIComponent(remove.dataset.agentRemove)}`, { method: "DELETE" });
    toast("ایجنت حذف شد.");
    await loadAgents();
  }
});
$("command-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = new FormData(event.target);
  try {
    await adminRequest(`/api/admin/agents/${encodeURIComponent(form.get("agent_id"))}/commands`, { method: "POST", json: { type: form.get("type"), content: form.get("content") } });
    toast("فرمان برای ایجنت ارسال شد.");
    closeAdminModal("command-modal");
    await loadAgents();
  } catch (error) { toast(error.message); }
});
$("urgent-meeting-button").addEventListener("click", async () => {
  try {
    const payload = await adminRequest("/api/admin/meetings", { method: "POST", json: { title: "جلسهٔ فوری سیمرغ", type: "all", message: "جلسهٔ فوری با مدیریت آغاز شد؛ لطفاً وضعیت فعلی و آمادگی خود را اعلام کنید." } });
    await loadMeetings();
    await openMeeting(payload.meeting.id);
  } catch (error) { toast(error.message); }
});
$("meetings-list").addEventListener("click", (event) => {
  const item = event.target.closest("[data-meeting-id]");
  if (item) openMeeting(item.dataset.meetingId).catch((error) => toast(error.message));
});
$("meeting-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!admin.activeMeeting) return;
  const content = $("meeting-input").value.trim();
  if (!content) return;
  try {
    await adminRequest(`/api/admin/meetings/${admin.activeMeeting.id}/messages`, { method: "POST", json: { content } });
    $("meeting-input").value = "";
    await openMeeting(admin.activeMeeting.id);
  } catch (error) { toast(error.message); }
});
$("close-meeting").addEventListener("click", async () => {
  if (!admin.activeMeeting) return;
  await adminRequest(`/api/admin/meetings/${admin.activeMeeting.id}/close`, { method: "POST", json: {} });
  await loadMeetings();
  await openMeeting(admin.activeMeeting.id);
});
$("user-search").addEventListener("input", renderUsers);
$("users-table").addEventListener("click", (event) => {
  const button = event.target.closest("[data-user-edit]");
  if (button) openUserEditor(button.dataset.userEdit);
});
$("user-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = new FormData(event.target);
  const id = form.get("id");
  try {
    await adminRequest(`/api/admin/users/${id}`, { method: "PATCH", json: {
      status: form.get("status"),
      plan: form.get("plan"),
      plan_expires_at: form.get("plan_expires_at") || null,
      limit_overrides: {
        "simorgh-1": form.get("override_simorgh_1"),
        "simorgh-1-pro": form.get("override_simorgh_1_pro"),
        "simorgh-1-pro-max": form.get("override_simorgh_1_pro_max"),
      },
    } });
    closeAdminModal("user-modal");
    toast("اطلاعات کاربر ذخیره شد.");
    await loadUsers();
  } catch (error) { toast(error.message); }
});
$("user-tickets").addEventListener("click", async (event) => {
  const button = event.target.closest("[data-ticket-response]");
  if (!button) return;
  const ticketId = button.dataset.ticketResponse;
  const current = admin.tickets.find((ticket) => ticket.id === ticketId);
  const response = prompt("پاسخ پشتیبانی:", current?.admin_response || "");
  if (!response) return;
  try {
    await adminRequest(`/api/admin/tickets/${ticketId}/respond`, { method: "POST", json: { response } });
    toast("پاسخ برای کاربر ارسال شد.");
    const ticketData = await adminRequest("/api/admin/tickets");
    admin.tickets = ticketData.tickets || [];
    renderUserTickets(current.user_id);
    await loadUsers();
  } catch (error) { toast(error.message); }
});
$("broadcast-button").addEventListener("click", () => openAdminModal("broadcast-modal"));
$("broadcast-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = new FormData(event.target);
  try {
    await adminRequest("/api/admin/broadcast", { method: "POST", json: { title: form.get("title"), message: form.get("message"), url: form.get("url") } });
    closeAdminModal("broadcast-modal");
    event.target.reset();
    toast("پیام همگانی ارسال شد.");
  } catch (error) { toast(error.message); }
});
$("billing-table").addEventListener("click", async (event) => {
  const button = event.target.closest("[data-review]");
  if (!button) return;
  try {
    await adminRequest(`/api/admin/subscriptions/${button.dataset.review}/review`, { method: "POST", json: { decision: button.dataset.decision } });
    toast(button.dataset.decision === "approve" ? "اشتراک تأیید و فعال شد." : "درخواست رد شد.");
    await loadBilling();
  } catch (error) { toast(error.message); }
});
$("content-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = new FormData(event.target);
  const submitter = event.submitter;
  try {
    const created = await adminRequest("/api/admin/content", { method: "POST", json: { type: form.get("type"), title: form.get("title"), prompt: form.get("prompt") } });
    if (submitter?.name === "produce" && form.get("agent_id")) {
      await adminRequest(`/api/admin/content/${created.item.id}/produce`, { method: "POST", json: { agent_id: form.get("agent_id") } });
      toast("محتوا ثبت و سفارش تولید برای ایجنت ارسال شد.");
    } else {
      toast("محتوا در استودیو ثبت شد.");
    }
    event.target.reset();
    await loadContent();
  } catch (error) { toast(error.message); }
});
$("content-list").addEventListener("click", async (event) => {
  const poster = event.target.closest("[data-generate-poster]");
  const produce = event.target.closest("[data-produce-content]");
  const upload = event.target.closest("[data-upload-gofile]");
  const publish = event.target.closest("[data-publish-content]");
  const gofile = event.target.closest("[data-gofile-content]");
  try {
    if (poster) await generatePoster(poster.dataset.generatePoster);
    if (produce) {
      const online = admin.agents.filter((agent) => agent.online);
      if (!online.length) { toast("هیچ ایجنت آنلاینی برای تولید محتوا متصل نیست."); return; }
      const selected = online.length === 1 ? online[0] : online.find((agent) => agent.id === prompt(`شناسهٔ ایجنت:
${online.map((item) => `${item.id} — ${item.name}`).join("\n")}`, online[0].id));
      if (!selected) { toast("ایجنت معتبری انتخاب نشد."); return; }
      await adminRequest(`/api/admin/content/${produce.dataset.produceContent}/produce`, { method: "POST", json: { agent_id: selected.id } });
      toast(`سفارش تولید برای ${selected.name || selected.id} ارسال شد.`);
      await loadContent();
    }
    if (upload) {
      const result = await adminRequest(`/api/admin/content/${upload.dataset.uploadGofile}/gofile`, { method: "POST", json: {} });
      toast("آپلود GoFile انجام شد.");
      await loadContent();
      if (result.gofile_url) window.open(result.gofile_url, "_blank", "noopener");
    }
    if (publish) {
      await adminRequest(`/api/admin/content/${publish.dataset.publishContent}/publish`, { method: "POST", json: {} });
      toast("محتوا برای کاربران ارسال شد.");
      await loadContent();
    }
    if (gofile) {
      const url = prompt("لینک GoFile را وارد کن:", "https://gofile.io/d/");
      if (url) {
        await adminRequest(`/api/admin/content/${gofile.dataset.gofileContent}`, { method: "POST", json: { gofile_url: url, status: "ready" } });
        await loadContent();
      }
    }
  } catch (error) { toast(error.message); }
});
$("settings-form").addEventListener("submit", (event) => saveSettings(event).catch((error) => toast(error.message)));
$("autopilot-toggle").addEventListener("click", async () => {
  try {
    await adminRequest("/api/admin/settings", { method: "POST", json: { content_autopilot: !admin.settings?.content_autopilot } });
    await loadSettings();
  } catch (error) { toast(error.message); }
});

(async function bootAdmin() {
  setTheme(localStorage.getItem("simorgh-admin-theme") || (matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark"));
  try {
    await loadAdminSetupState();
    const me = await adminRequest("/api/admin/me");
    if (!me.authenticated) { showLogin(); return; }
    admin.csrf = me.csrf;
    admin.username = me.username;
    showAdmin();
    await refreshSection();
    admin.poll = setInterval(async () => {
      if (admin.section === "dashboard") await loadDashboard().catch(() => {});
      if (admin.section === "agents") await loadAgents().catch(() => {});
      if (admin.section === "meetings") {
        await loadMeetings().catch(() => {});
        if (admin.activeMeeting) await openMeeting(admin.activeMeeting.id).catch(() => {});
      }
    }, 8000);
  } catch (_) { showLogin(); }
})();
