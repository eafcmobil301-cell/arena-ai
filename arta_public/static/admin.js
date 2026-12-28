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
const API_BASE = location.pathname.startsWith("/arta-studio") ? "/arta-studio" : "";
const api = (path) => `${API_BASE}${path}`;
const faNumber = new Intl.NumberFormat("fa-IR");
const admin = {
  csrf: "",
  username: "",
  setupRequired: false,
  authMode: "password",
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
  poll: null
};
let toastTimer = null;
function escapeHtml(value) {
  return String(value != null ? value : "").replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;" })[char]);
}
function toast(text) {
  const node = $("toast");
  node.textContent = text;
  node.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    node.hidden = true;
  }, 4200);
}
function dateLabel(value) {
  try {
    return new Intl.DateTimeFormat("fa-IR", { dateStyle: "short", timeStyle: "short" }).format(new Date(value));
  } catch (_) {
    return "";
  }
}
async function adminRequest(path, options = {}) {
  const method = options.method || "GET";
  const headers = __spreadValues({}, options.headers || {});
  if (options.json !== void 0) {
    headers["Content-Type"] = "application/json";
    options.body = JSON.stringify(options.json);
  }
  if (method !== "GET" && admin.csrf) headers["X-CSRF-Token"] = admin.csrf;
  const response = await fetch(api(path), { method, headers, body: options.body, credentials: "same-origin", cache: "no-store" });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(payload.detail || `\u062E\u0637\u0627\u06CC \u0627\u0631\u062A\u0628\u0627\u0637 (${response.status})`);
    error.status = response.status;
    error.payload = payload;
    if (response.status === 401 && path !== "/api/admin/login") showLogin();
    throw error;
  }
  return payload;
}
function applyAdminAuthMode() {
  const agentMode = admin.authMode === "agent";
  const setup = admin.setupRequired && !agentMode;
  $("admin-password-tab").classList.toggle("active", !agentMode);
  $("admin-agent-tab").classList.toggle("active", agentMode);
  $("admin-user-label").hidden = agentMode;
  $("admin-pass-label").hidden = agentMode;
  $("admin-agent-id-label").hidden = !agentMode;
  $("admin-agent-token-label").hidden = !agentMode;
  $("admin-agent-hint").hidden = !agentMode;
  $("admin-confirm-wrap").hidden = !setup;
  $("admin-code-wrap").hidden = !setup;
  $("admin-setup-hint").hidden = !setup;
  const form = $("admin-login-form");
  form.elements.username.required = !agentMode;
  form.elements.password.required = !agentMode;
  form.elements.agent_id.required = agentMode;
  form.elements.agent_token.required = agentMode;
  form.elements.confirm_password.required = setup;
  form.elements.setup_code.required = setup;
  form.elements.password.autocomplete = setup ? "new-password" : "current-password";
  $("admin-auth-title").textContent = agentMode ? "\u0648\u0631\u0648\u062F \u0627\u06CC\u062C\u0646\u062A \u0645\u062F\u06CC\u0631" : setup ? "\u0631\u0627\u0647\u200C\u0627\u0646\u062F\u0627\u0632\u06CC \u0645\u062F\u06CC\u0631\u06CC\u062A \u0633\u06CC\u0645\u0631\u063A" : "\u0648\u0631\u0648\u062F \u0627\u0645\u0646 \u0645\u062F\u06CC\u0631\u06CC\u062A";
  $("admin-auth-subtitle").textContent = agentMode ? "\u0645\u062F\u06CC\u0631 \u0627\u06CC\u062C\u0646\u062A\u200C\u0647\u0627 \u0628\u0627 \u062A\u0648\u06A9\u0646 \u0627\u062E\u062A\u0635\u0627\u0635\u06CC \u062E\u0648\u062F \u0648\u0627\u0631\u062F \u0645\u06CC\u200C\u0634\u0648\u062F." : setup ? "\u06CC\u06A9 \u0628\u0627\u0631 \u0646\u0627\u0645 \u06A9\u0627\u0631\u0628\u0631\u06CC \u0648 \u0631\u0645\u0632 \u0642\u0648\u06CC \u0645\u062F\u06CC\u0631\u06CC\u062A \u0631\u0627 \u0628\u0633\u0627\u0632." : "\u0627\u06CC\u0646 \u0628\u062E\u0634 \u0641\u0642\u0637 \u0628\u0631\u0627\u06CC \u0645\u062F\u06CC\u0631 \u0633\u06CC\u0645\u0631\u063A \u0627\u0633\u062A.";
  form.querySelector("button[type=submit]").textContent = agentMode ? "\u0648\u0631\u0648\u062F \u0627\u06CC\u062C\u0646\u062A \u0645\u062F\u06CC\u0631" : setup ? "\u0633\u0627\u062E\u062A \u062D\u0633\u0627\u0628 \u0645\u062F\u06CC\u0631\u06CC\u062A" : "\u0648\u0631\u0648\u062F \u0628\u0647 \u067E\u0646\u0644";
}
function showLogin() {
  $("admin-shell").hidden = true;
  $("admin-login").hidden = false;
  clearInterval(admin.poll);
  applyAdminAuthMode();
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
  $("admin-identity").textContent = admin.username || "\u0645\u062F\u06CC\u0631";
}
function setTheme(theme) {
  document.documentElement.dataset.theme = theme;
  $("admin-theme").textContent = theme === "dark" ? "\u263E" : "\u2600";
  document.querySelector('meta[name="theme-color"]').content = theme === "dark" ? "#0b0d12" : "#f5f6fa";
  localStorage.setItem("simorgh-admin-theme", theme);
}
function openAdminMenu() {
  $("admin-sidebar").classList.add("open");
  $("admin-scrim").classList.add("visible");
}
function closeAdminMenu() {
  $("admin-sidebar").classList.remove("open");
  $("admin-scrim").classList.remove("visible");
}
function openAdminModal(id) {
  $(id).hidden = false;
}
function closeAdminModal(id) {
  $(id).hidden = true;
}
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
    if (section === "content") {
      await loadAgents();
      await loadContent();
      await loadSettings();
    }
    if (section === "settings") await loadSettings();
  } catch (error) {
    toast(error.message);
  }
}
async function loadDashboard() {
  const data = await adminRequest("/api/admin/dashboard");
  admin.dashboard = data;
  const stats = data.stats || {};
  const cards = [
    ["\u2659", stats.users || 0, "\u06A9\u0644 \u06A9\u0627\u0631\u0628\u0631\u0627\u0646"],
    ["\u25CC", stats.messages_today || 0, "\u067E\u06CC\u0627\u0645 \u0627\u0645\u0631\u0648\u0632"],
    ["\u25C9", `${faNumber.format(stats.agents_online || 0)} / ${faNumber.format(stats.agents_total || 0)}`, "\u0627\u06CC\u062C\u0646\u062A \u0622\u0646\u0644\u0627\u06CC\u0646"],
    ["\u25A4", stats.pending_receipts || 0, "\u0631\u0633\u06CC\u062F \u062F\u0631 \u0627\u0646\u062A\u0638\u0627\u0631"],
    ["\u2667", stats.conversations || 0, "\u06AF\u0641\u062A\u200C\u0648\u06AF\u0648\u0647\u0627"],
    ["\u2726", stats.content_items || 0, "\u0645\u062D\u062A\u0648\u0627\u06CC \u0633\u0627\u062E\u062A\u0647\u200C\u0634\u062F\u0647"],
    ["\u2713", stats.active_users || 0, "\u06A9\u0627\u0631\u0628\u0631 \u0641\u0639\u0627\u0644"],
    ["\u2298", stats.blocked_users || 0, "\u06A9\u0627\u0631\u0628\u0631 \u0645\u0633\u062F\u0648\u062F"]
  ];
  $("stats-grid").innerHTML = cards.map(([icon, value, label]) => `<div class="stat-card"><span class="stat-icon">${icon}</span><b>${typeof value === "number" ? faNumber.format(value) : escapeHtml(value)}</b><span>${label}</span></div>`).join("");
  $("dashboard-agents").innerHTML = (data.agents || []).slice(0, 5).map(agentHtml).join("") || '<div class="empty-admin">\u0647\u0646\u0648\u0632 \u0627\u06CC\u062C\u0646\u062A\u06CC \u062B\u0628\u062A \u0646\u0634\u062F\u0647 \u0627\u0633\u062A.</div>';
  $("dashboard-users").innerHTML = (data.recent_users || []).slice(-6).reverse().map((user) => `<div class="compact-item"><span class="avatar">${escapeHtml((user.name || "\u0633").charAt(0))}</span><span class="grow"><b>${escapeHtml(user.name)}</b><small>${escapeHtml(user.email)}</small></span><small>${dateLabel(user.created_at)}</small></div>`).join("") || '<div class="empty-admin">\u06A9\u0627\u0631\u0628\u0631\u06CC \u062B\u0628\u062A \u0646\u0634\u062F\u0647 \u0627\u0633\u062A.</div>';
  $("agents-online-count").textContent = faNumber.format(stats.agents_online || 0);
  $("receipts-count").hidden = !(stats.pending_receipts > 0);
  $("receipts-count").textContent = faNumber.format(stats.pending_receipts || 0);
}
function agentHtml(agent) {
  const status = agent.online ? agent.active_jobs > 0 ? "busy" : "online" : "offline";
  const label = status === "online" ? "\u0622\u0646\u0644\u0627\u06CC\u0646" : status === "busy" ? "\u0645\u0634\u063A\u0648\u0644" : "\u0622\u0641\u0644\u0627\u06CC\u0646";
  const manager = agent.is_manager || agent.role === "manager";
  return `<div class="agent-row"><span class="agent-avatar">${escapeHtml((agent.name || agent.id).charAt(0))}</span><span class="agent-info"><b>${escapeHtml(agent.name || agent.id)}${manager ? ' <em class="manager-badge">\u0645\u062F\u06CC\u0631 \u0627\u06CC\u062C\u0646\u062A\u200C\u0647\u0627</em>' : ""}</b><small>${escapeHtml(agent.id)} \xB7 \u0638\u0631\u0641\u06CC\u062A ${faNumber.format(agent.capacity || 1)} \xB7 ${faNumber.format(agent.pending_commands || 0)} \u0641\u0631\u0645\u0627\u0646${agent.bridge_enabled ? " \xB7 Agent Bridge" : ""}</small></span><span class="agent-status ${status}"><i></i>${label}</span><span class="agent-actions"><button data-agent-chat="${escapeHtml(agent.id)}" data-agent-name="${escapeHtml(agent.name || agent.id)}">\u06AF\u0641\u062A\u200C\u0648\u06AF\u0648</button><button data-agent-meeting="${escapeHtml(agent.id)}">\u062C\u0644\u0633\u0647</button><button data-agent-manager="${escapeHtml(agent.id)}" data-manager="${manager ? "1" : "0"}">${manager ? "\u0628\u0631\u062F\u0627\u0634\u062A\u0646 \u0645\u062F\u06CC\u0631\u06CC\u062A" : "\u062F\u0627\u062F\u0646 \u0645\u062F\u06CC\u0631\u06CC\u062A"}</button><button data-agent-token="${escapeHtml(agent.id)}">\u062A\u0648\u06A9\u0646 \u062A\u0627\u0632\u0647</button><button class="danger" data-agent-remove="${escapeHtml(agent.id)}">\u062D\u0630\u0641</button></span></div>`;
}
async function loadAgents() {
  const [data, dispatcherData] = await Promise.all([
    adminRequest("/api/admin/agents"),
    adminRequest("/api/admin/dispatcher").catch(() => null)
  ]);
  admin.agents = data.agents || [];
  if (dispatcherData) {
    const d = dispatcherData.dispatcher || {};
    $("dispatcher-stats").innerHTML = [
      ["\u0622\u0646\u0644\u0627\u06CC\u0646", d.online_workers || 0],
      ["\u0638\u0631\u0641\u06CC\u062A \u06A9\u0644", d.capacity || 0],
      ["\u062F\u0631 \u0635\u0641", d.queued || 0],
      ["Lease \u0641\u0639\u0627\u0644", d.active_leases || 0],
      ["\u0646\u0627\u0645\u0648\u0641\u0642", d.failed || 0]
    ].map(([label, value]) => `<div class="stat-card"><b style="font-size:22px">${faNumber.format(value)}</b><span>${escapeHtml(label)}</span></div>`).join("");
    $("dispatcher-note").textContent = `Heartbeat: ${faNumber.format(dispatcherData.heartbeat_ttl || 45)} \u062B\u0627\u0646\u06CC\u0647 \xB7 Lease: ${faNumber.format(dispatcherData.lease_seconds || 180)} \u062B\u0627\u0646\u06CC\u0647 \xB7 \u062D\u062F\u0627\u06A9\u062B\u0631 \u062A\u0644\u0627\u0634: ${faNumber.format(dispatcherData.max_attempts || 3)} \xB7 \u0645\u0633\u06CC\u0631\u06CC\u0627\u0628\u06CC \u0686\u0633\u0628\u0627\u0646 \u06A9\u0627\u0631\u0628\u0631 \u0628\u0647 Worker \u0641\u0639\u0627\u0644.`;
  }
  admin.commands = data.commands || [];
  admin.leaderboard = data.leaderboard || [];
  $("agents-list").innerHTML = admin.agents.map(agentHtml).join("") || '<div class="empty-admin">\u0647\u06CC\u0686 \u0627\u06CC\u062C\u0646\u062A\u06CC \u062B\u0628\u062A \u0646\u0634\u062F\u0647 \u0627\u0633\u062A. \u0627\u0628\u062A\u062F\u0627 Connector \u0631\u0627 \u0631\u0648\u06CC Worker \u0627\u062C\u0631\u0627 \u06A9\u0646.</div>';
  const bestDay = data.best_day;
  const bestMonth = data.best_month;
  $("agent-best-cards").innerHTML = [
    ["\u2605", (bestDay == null ? void 0 : bestDay.name) || "\u0647\u0646\u0648\u0632 \u0645\u0634\u062E\u0635 \u0646\u06CC\u0633\u062A", `\u0628\u0647\u062A\u0631\u06CC\u0646 \u0627\u0645\u0631\u0648\u0632 \xB7 ${faNumber.format((bestDay == null ? void 0 : bestDay.completed_day) || 0)} \u067E\u0627\u0633\u062E`],
    ["\u265B", (bestMonth == null ? void 0 : bestMonth.name) || "\u0647\u0646\u0648\u0632 \u0645\u0634\u062E\u0635 \u0646\u06CC\u0633\u062A", `\u0628\u0647\u062A\u0631\u06CC\u0646 \u0627\u06CC\u0646 \u0645\u0627\u0647 \xB7 ${faNumber.format((bestMonth == null ? void 0 : bestMonth.completed_month) || 0)} \u067E\u0627\u0633\u062E`]
  ].map(([icon, name, label]) => `<div class="stat-card"><span class="stat-icon">${icon}</span><b style="font-size:17px">${escapeHtml(name)}</b><span>${escapeHtml(label)}</span></div>`).join("");
  $("agent-leaderboard").innerHTML = admin.leaderboard.map((agent) => `<tr><td>${escapeHtml(agent.name)}</td><td><span class="status-pill ${agent.online ? "success" : ""}">${agent.online ? "\u0622\u0646\u0644\u0627\u06CC\u0646" : "\u0622\u0641\u0644\u0627\u06CC\u0646"}</span></td><td>${faNumber.format(agent.completed_day)}</td><td>${faNumber.format(agent.completed_month)}</td><td>${faNumber.format(agent.completed_total)}</td><td>${faNumber.format(agent.meetings)}</td><td>${agent.average_response_seconds == null ? "\u2014" : faNumber.format(agent.average_response_seconds) + " \u062B\u0627\u0646\u06CC\u0647"}</td></tr>`).join("") || '<tr><td colspan="7"><div class="empty-admin">\u0622\u0645\u0627\u0631\u06CC \u062B\u0628\u062A \u0646\u0634\u062F\u0647 \u0627\u0633\u062A.</div></td></tr>';
  $("commands-list").innerHTML = admin.commands.slice(0, 20).map((command) => `<div class="compact-item"><span class="grow"><b>${escapeHtml(command.agent_id)} \xB7 ${escapeHtml(command.type)}</b><small>${escapeHtml((command.content || "").slice(0, 120))}</small></span><span class="status-pill ${command.status === "completed" ? "success" : "warning"}">${command.status === "completed" ? "\u067E\u0627\u0633\u062E \u062F\u0627\u062F\u0647 \u0634\u062F" : command.status === "claimed" ? "\u062F\u0631 \u062D\u0627\u0644 \u0627\u0646\u062C\u0627\u0645" : "\u062F\u0631 \u0635\u0641"}</span></div>`).join("") || '<div class="empty-admin">\u0641\u0631\u0645\u0627\u0646\u06CC \u062B\u0628\u062A \u0646\u0634\u062F\u0647 \u0627\u0633\u062A.</div>';
}
function openCommandModal(agentId, agentName) {
  $("command-agent-name").textContent = `\u06AF\u0641\u062A\u200C\u0648\u06AF\u0648 \u0628\u0627 ${agentName || agentId}`;
  $("command-form").elements.agent_id.value = agentId;
  $("command-form").elements.content.value = "";
  const history = admin.commands.filter((command) => command.agent_id === agentId).slice(0, 30);
  $("agent-command-history").innerHTML = history.map((command) => `<div class="command-item"><b>${escapeHtml(command.type)} \xB7 ${command.status === "completed" ? "\u067E\u0627\u0633\u062E" : "\u0627\u0631\u0633\u0627\u0644"}</b><div>${escapeHtml(command.response || command.content || "")}</div><small>${dateLabel(command.created_at)}</small></div>`).join("") || '<div class="empty-admin">\u0647\u0646\u0648\u0632 \u06AF\u0641\u062A\u200C\u0648\u06AF\u0648\u06CC\u06CC \u0628\u0627 \u0627\u06CC\u0646 \u0627\u06CC\u062C\u0646\u062A \u0646\u062F\u0627\u0631\u06CC.</div>';
  openAdminModal("command-modal");
}
async function loadMeetings() {
  const data = await adminRequest("/api/admin/meetings");
  admin.meetings = data.meetings || [];
  renderMeetingsList();
}
function renderMeetingsList() {
  $("meetings-list").innerHTML = admin.meetings.map((meeting) => `<button class="compact-item" style="width:100%;border:0;background:transparent;text-align:right;cursor:pointer" data-meeting-id="${meeting.id}"><span class="grow"><b>${escapeHtml(meeting.title)}</b><small>${meeting.type === "all" ? "\u0647\u0645\u0647\u0654 \u0627\u06CC\u062C\u0646\u062A\u200C\u0647\u0627" : "\u062A\u06A9\u200C\u0628\u0647\u200C\u062A\u06A9"} \xB7 ${faNumber.format((meeting.messages || []).length)} \u067E\u06CC\u0627\u0645</small></span><span class="status-pill ${meeting.status === "active" ? "success" : ""}">${meeting.status === "active" ? "\u0641\u0639\u0627\u0644" : "\u0628\u0633\u062A\u0647"}</span></button>`).join("") || '<div class="empty-admin">\u062C\u0644\u0633\u0647\u200C\u0627\u06CC \u0633\u0627\u062E\u062A\u0647 \u0646\u0634\u062F\u0647 \u0627\u0633\u062A.</div>';
}
function renderMeeting(meeting) {
  admin.activeMeeting = meeting;
  $("meeting-title").textContent = meeting.title;
  $("close-meeting").hidden = meeting.status !== "active";
  $("meeting-form").hidden = meeting.status !== "active";
  $("meeting-messages").innerHTML = (meeting.messages || []).map((message) => `<div class="meeting-message ${message.role === "admin" ? "admin" : "agent"}"><small>${message.role === "admin" ? "\u0645\u062F\u06CC\u0631\u06CC\u062A" : escapeHtml(message.agent_id || "\u0627\u06CC\u062C\u0646\u062A")} \xB7 ${dateLabel(message.created_at)}</small>${escapeHtml(message.content)}</div>`).join("") || '<div class="empty-admin">\u0647\u0646\u0648\u0632 \u067E\u06CC\u0627\u0645\u06CC \u062F\u0631 \u0627\u06CC\u0646 \u062C\u0644\u0633\u0647 \u0646\u06CC\u0633\u062A.</div>';
  $("meeting-messages").scrollTop = $("meeting-messages").scrollHeight;
}
async function openMeeting(id) {
  const data = await adminRequest(`/api/admin/meetings/${id}`);
  renderMeeting(data.meeting);
}
async function loadUsers() {
  const [data, ticketData] = await Promise.all([
    adminRequest("/api/admin/users"),
    adminRequest("/api/admin/tickets").catch(() => ({ tickets: [] }))
  ]);
  admin.users = data.users || [];
  admin.tickets = ticketData.tickets || [];
  renderUsers();
}
function renderUsers() {
  const query = ($("user-search").value || "").trim().toLowerCase();
  const users = admin.users.filter((user) => !query || `${user.name} ${user.email}`.toLowerCase().includes(query));
  $("users-summary").textContent = `${faNumber.format(users.length)} \u06A9\u0627\u0631\u0628\u0631`;
  $("users-table").innerHTML = users.map((user) => `<tr><td><span class="user-cell"><span class="avatar">${escapeHtml((user.name || "\u0633").charAt(0))}</span><span><b>${escapeHtml(user.name)}</b><small>${escapeHtml(user.email)}</small></span></span></td><td><span class="status-pill ${user.status === "blocked" ? "danger" : "success"}">${user.status === "blocked" ? "\u0645\u0633\u062F\u0648\u062F" : "\u0641\u0639\u0627\u0644"}</span></td><td>${user.plan === "pro_max" ? "Pro Max" : "\u0622\u0632\u0627\u062F"}</td><td>${faNumber.format(user.message_count || 0)} / ${faNumber.format(user.concurrent_messages || 0)}</td><td>${user.open_tickets ? `<span class="status-pill warning">${faNumber.format(user.open_tickets)} \u0628\u0627\u0632</span>` : faNumber.format(user.ticket_count || 0)}</td><td>${dateLabel(user.created_at)}</td><td><button class="table-action" data-user-edit="${user.id}">\u0648\u06CC\u0631\u0627\u06CC\u0634</button></td></tr>`).join("") || '<tr><td colspan="7"><div class="empty-admin">\u06A9\u0627\u0631\u0628\u0631\u06CC \u067E\u06CC\u062F\u0627 \u0646\u0634\u062F.</div></td></tr>';
}
function openUserEditor(userId) {
  var _a, _b, _c, _d, _e, _f;
  const user = admin.users.find((item) => item.id === userId);
  if (!user) return;
  $("user-modal-title").textContent = user.name;
  $("user-form").elements.id.value = user.id;
  $("user-form").elements.status.value = user.status || "active";
  $("user-form").elements.plan.value = user.plan || "free";
  $("user-form").elements.plan_expires_at.value = user.plan_expires_at ? String(user.plan_expires_at).slice(0, 16) : "";
  $("user-form").elements.override_simorgh_1.value = (_b = (_a = user.limit_overrides) == null ? void 0 : _a["simorgh-1"]) != null ? _b : "";
  $("user-form").elements.override_simorgh_1_pro.value = (_d = (_c = user.limit_overrides) == null ? void 0 : _c["simorgh-1-pro"]) != null ? _d : "";
  $("user-form").elements.override_simorgh_1_pro_max.value = (_f = (_e = user.limit_overrides) == null ? void 0 : _e["simorgh-1-pro-max"]) != null ? _f : "";
  renderUserTickets(userId);
  openAdminModal("user-modal");
}
function renderUserTickets(userId) {
  const tickets = admin.tickets.filter((ticket) => ticket.user_id === userId);
  $("user-tickets").innerHTML = tickets.map((ticket) => `<div class="command-item"><b>${escapeHtml(ticket.subject)}</b><div>${escapeHtml(ticket.message)}</div><small>${dateLabel(ticket.created_at)} \xB7 ${ticket.status === "open" ? "\u062F\u0631 \u0627\u0646\u062A\u0638\u0627\u0631 \u067E\u0627\u0633\u062E" : "\u067E\u0627\u0633\u062E \u062F\u0627\u062F\u0647 \u0634\u062F\u0647"}</small>${ticket.admin_response ? `<p>${escapeHtml(ticket.admin_response)}</p>` : ""}<button class="table-action" type="button" data-ticket-response="${ticket.id}">${ticket.admin_response ? "\u0648\u06CC\u0631\u0627\u06CC\u0634 \u067E\u0627\u0633\u062E" : "\u067E\u0627\u0633\u062E \u0628\u0647 \u062F\u0631\u062E\u0648\u0627\u0633\u062A"}</button></div>`).join("") || '<div class="empty-admin">\u062F\u0631\u062E\u0648\u0627\u0633\u062A \u06CC\u0627 \u0646\u06AF\u0631\u0627\u0646\u06CC \u062B\u0628\u062A \u0646\u0634\u062F\u0647 \u0627\u0633\u062A.</div>';
}
async function loadBilling() {
  const data = await adminRequest("/api/admin/subscriptions");
  admin.billing = data;
  const settings = data.settings || {};
  $("billing-state").textContent = settings.subscriptions_enabled ? "\u062E\u0631\u06CC\u062F \u0641\u0639\u0627\u0644 \u0627\u0633\u062A" : "\u062E\u0631\u06CC\u062F \u0628\u0633\u062A\u0647 \u0627\u0633\u062A";
  $("billing-state").className = `status-pill ${settings.subscriptions_enabled ? "success" : "warning"}`;
  $("billing-table").innerHTML = (data.requests || []).map((request) => {
    var _a, _b;
    return `<tr><td>${escapeHtml(request.user_id)}</td><td>${escapeHtml(((_b = (_a = settings.plans) == null ? void 0 : _a[request.plan]) == null ? void 0 : _b.name) || request.plan)}</td><td><span dir="ltr">\u2022\u2022\u2022\u2022 ${escapeHtml(request.card_last4)}</span><br><small>${escapeHtml(request.receipt_email)}</small></td><td>${request.receipt ? `<a class="table-action" href="${api(`/api/admin/receipts/${request.receipt.id}`)}" target="_blank">\u0645\u0634\u0627\u0647\u062F\u0647\u0654 \u0631\u0633\u06CC\u062F</a>` : "\u2014"}</td><td><span class="status-pill ${request.status === "approved" ? "success" : request.status === "rejected" ? "danger" : "warning"}">${escapeHtml(request.status)}</span></td><td>${request.status === "receipt_submitted" || request.status === "awaiting_receipt" ? `<button class="table-action approve" data-review="${request.id}" data-decision="approve">\u062A\u0623\u06CC\u06CC\u062F</button><button class="table-action reject" data-review="${request.id}" data-decision="reject">\u0631\u062F</button>` : "\u2014"}</td></tr>`;
  }).join("") || '<tr><td colspan="6"><div class="empty-admin">\u062F\u0631\u062E\u0648\u0627\u0633\u062A \u0627\u0634\u062A\u0631\u0627\u06A9\u06CC \u062B\u0628\u062A \u0646\u0634\u062F\u0647 \u0627\u0633\u062A.</div></td></tr>';
}
async function loadContent() {
  const data = await adminRequest("/api/admin/content");
  admin.content = data.items || [];
  $("content-agent-select").innerHTML = '<option value="">\u0633\u0641\u0627\u0631\u0634 \u0628\u0631\u0627\u06CC \u0647\u0645\u0647\u0654 \u0627\u06CC\u062C\u0646\u062A\u200C\u0647\u0627\u06CC \u0622\u0645\u0627\u062F\u0647</option>' + admin.agents.filter((agent) => agent.online).map((agent) => `<option value="${escapeHtml(agent.id)}">${escapeHtml(agent.name || agent.id)}</option>`).join("");
  const statusLabels = { draft: "\u067E\u06CC\u0634\u200C\u0646\u0648\u06CC\u0633", producing: "\u062F\u0631 \u062D\u0627\u0644 \u062A\u0648\u0644\u06CC\u062F", ready: "\u0622\u0645\u0627\u062F\u0647", published: "\u0645\u0646\u062A\u0634\u0631\u0634\u062F\u0647" };
  $("content-list").innerHTML = admin.content.map((item) => `<div class="content-item"><span class="content-type">${escapeHtml(item.type)}</span><h3>${escapeHtml(item.title || "\u0628\u062F\u0648\u0646 \u0639\u0646\u0648\u0627\u0646")}</h3><p>${escapeHtml(item.prompt || "")}</p><span class="status-pill ${item.status === "published" || item.status === "ready" ? "success" : "warning"}">${escapeHtml(statusLabels[item.status] || item.status)}</span>${item.assigned_agent ? `<small class="muted">\u0627\u06CC\u062C\u0646\u062A: ${escapeHtml(item.assigned_agent)}</small>` : ""}<div class="content-actions">${item.type === "poster" ? `<button class="table-action" data-generate-poster="${item.id}">\u0633\u0627\u062E\u062A \u067E\u0648\u0633\u062A\u0631</button>` : ""}<button class="table-action" data-produce-content="${item.id}">\u0633\u0641\u0627\u0631\u0634 \u062A\u0648\u0644\u06CC\u062F \u0628\u0647 \u0627\u06CC\u062C\u0646\u062A</button>${item.file_id || item.url ? `<button class="table-action" data-upload-gofile="${item.id}">\u0622\u067E\u0644\u0648\u062F \u062F\u0631 GoFile</button>` : ""}<button class="table-action" data-publish-content="${item.id}">\u0627\u0631\u0633\u0627\u0644 \u0628\u0647 \u06A9\u0627\u0631\u0628\u0631\u0627\u0646</button><button class="table-action" data-gofile-content="${item.id}">\u062B\u0628\u062A \u062F\u0633\u062A\u06CC GoFile</button>${item.gofile_url ? `<a class="table-action" href="${escapeHtml(item.gofile_url)}" target="_blank" rel="noopener">\u0628\u0627\u0632\u06A9\u0631\u062F\u0646 GoFile</a>` : ""}</div></div>`).join("") || '<div class="empty-admin">\u0645\u062D\u062A\u0648\u0627\u06CC\u06CC \u0633\u0627\u062E\u062A\u0647 \u0646\u0634\u062F\u0647 \u0627\u0633\u062A.</div>';
}
async function loadSettings() {
  var _a, _b, _c, _d, _e, _f, _g, _h, _i, _j, _k, _l;
  const data = await adminRequest("/api/admin/settings");
  admin.settings = data.settings || {};
  const settings = admin.settings;
  const form = $("settings-form");
  form.elements["limit_simorgh-1"].value = (_b = (_a = settings.limits) == null ? void 0 : _a["simorgh-1"]) != null ? _b : 18;
  form.elements["limit_simorgh-1-pro"].value = (_d = (_c = settings.limits) == null ? void 0 : _c["simorgh-1-pro"]) != null ? _d : 10;
  form.elements["limit_simorgh-1-pro-max"].value = (_f = (_e = settings.limits) == null ? void 0 : _e["simorgh-1-pro-max"]) != null ? _f : 60;
  form.elements.google_client_id.value = settings.google_client_id || "";
  form.elements.gofile_token.value = settings.gofile_token || "";
  form.elements.gofile_folder_id.value = settings.gofile_folder_id || "";
  form.elements.subscriptions_enabled.checked = Boolean(settings.subscriptions_enabled);
  form.elements.payment_card.value = settings.payment_card || "";
  form.elements.payment_card_holder.value = settings.payment_card_holder || "";
  form.elements.price_pro_max.value = (_i = (_h = (_g = settings.plans) == null ? void 0 : _g.pro_max) == null ? void 0 : _h.price) != null ? _i : 0;
  form.elements.days_pro_max.value = (_l = (_k = (_j = settings.plans) == null ? void 0 : _j.pro_max) == null ? void 0 : _k.days) != null ? _l : 30;
  const workerBrain = settings.worker_brain || {};
  form.elements.worker_brain_base_url.value = workerBrain.base_url || "https://openrouter.ai/api/v1/chat/completions";
  form.elements.worker_brain_api_key.value = "";
  form.elements.worker_brain_model.value = workerBrain.model || "openai/gpt-4o-mini";
  form.elements.worker_brain_model_pro.value = workerBrain.model_pro || workerBrain.model || "openai/gpt-4o-mini";
  form.elements.worker_brain_model_pro_max.value = workerBrain.model_pro_max || workerBrain.model_pro || workerBrain.model || "openai/gpt-4o-mini";
  $("worker-brain-state").textContent = workerBrain.api_key_configured ? "\u06A9\u0644\u06CC\u062F Brain \u0630\u062E\u06CC\u0631\u0647 \u0634\u062F\u0647 \xB7 \u062F\u0631 \u0627\u0646\u062A\u0638\u0627\u0631 Heartbeat Worker" : "Brain \u0647\u0646\u0648\u0632 \u06A9\u0644\u06CC\u062F \u0646\u062F\u0627\u0631\u062F\u061B Worker \u067E\u06CC\u0627\u0645 \u0646\u0645\u06CC\u200C\u06AF\u06CC\u0631\u062F";
  $("worker-brain-state").className = `status-pill ${workerBrain.api_key_configured ? "success" : "warning"}`;
  $("autopilot-state").textContent = settings.content_autopilot ? "\u0641\u0639\u0627\u0644" : "\u063A\u06CC\u0631\u0641\u0639\u0627\u0644";
  $("autopilot-state").className = `status-pill ${settings.content_autopilot ? "success" : "warning"}`;
}
async function saveSettings(event) {
  event == null ? void 0 : event.preventDefault();
  const form = $("settings-form");
  const payload = {
    limits: {
      "simorgh-1": Number(form.elements["limit_simorgh-1"].value),
      "simorgh-1-pro": Number(form.elements["limit_simorgh-1-pro"].value),
      "simorgh-1-pro-max": Number(form.elements["limit_simorgh-1-pro-max"].value)
    },
    google_client_id: form.elements.google_client_id.value.trim(),
    gofile_token: form.elements.gofile_token.value.trim(),
    gofile_folder_id: form.elements.gofile_folder_id.value.trim(),
    subscriptions_enabled: form.elements.subscriptions_enabled.checked,
    payment_card: form.elements.payment_card.value.replace(/[^0-9]/g, ""),
    payment_card_holder: form.elements.payment_card_holder.value.trim(),
    plans: { pro_max: { name: "\u0633\u06CC\u0645\u0631\u063A \u06F1 Pro Max", price: Number(form.elements.price_pro_max.value), days: Number(form.elements.days_pro_max.value) } },
    worker_brain: {
      provider: "openrouter",
      base_url: form.elements.worker_brain_base_url.value.trim(),
      api_key: form.elements.worker_brain_api_key.value.trim(),
      model: form.elements.worker_brain_model.value.trim(),
      model_pro: form.elements.worker_brain_model_pro.value.trim(),
      model_pro_max: form.elements.worker_brain_model_pro_max.value.trim()
    }
  };
  await adminRequest("/api/admin/settings", { method: "POST", json: payload });
  toast("\u062A\u0646\u0638\u06CC\u0645\u0627\u062A \u0630\u062E\u06CC\u0631\u0647 \u0634\u062F.");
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
  gradient.addColorStop(0.52, "#5b3db5");
  gradient.addColorStop(1, "#087f8c");
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 1080, 1350);
  ctx.globalAlpha = 0.13;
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
  await new Promise((resolve) => {
    logo.onload = resolve;
    logo.onerror = resolve;
  });
  try {
    ctx.drawImage(logo, 82, 76, 120, 120);
  } catch (_) {
  }
  ctx.fillStyle = "#fff";
  ctx.font = "bold 48px Tahoma";
  ctx.fillText("\u0633\u06CC\u0645\u0631\u063A", 228, 150);
  ctx.font = "bold 72px Tahoma";
  const words = String(item.title || "\u0633\u06CC\u0645\u0631\u063A").split(" ");
  let line = "";
  let y = 520;
  words.forEach((word) => {
    const test = line ? `${line} ${word}` : word;
    if (ctx.measureText(test).width > 880 && line) {
      ctx.fillText(line, 90, y);
      line = word;
      y += 100;
    } else line = test;
  });
  if (line) ctx.fillText(line, 90, y);
  ctx.fillStyle = "rgba(255,255,255,.82)";
  ctx.font = "34px Tahoma";
  const promptWords = String(item.prompt || "").split(" ");
  line = "";
  y += 90;
  promptWords.slice(0, 45).forEach((word) => {
    const test = line ? `${line} ${word}` : word;
    if (ctx.measureText(test).width > 880 && line) {
      ctx.fillText(line, 90, y);
      line = word;
      y += 56;
    } else line = test;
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
  toast("\u067E\u0648\u0633\u062A\u0631 \u0633\u0627\u062E\u062A\u0647 \u0648 \u062F\u0631 \u0627\u0633\u062A\u0648\u062F\u06CC\u0648 \u0630\u062E\u06CC\u0631\u0647 \u0634\u062F.");
  await loadContent();
}
document.querySelectorAll(".admin-nav").forEach((button) => button.addEventListener("click", () => switchSection(button.dataset.section)));
document.querySelectorAll("[data-go]").forEach((button) => button.addEventListener("click", () => switchSection(button.dataset.go)));
document.querySelectorAll("[data-refresh]").forEach((button) => button.addEventListener("click", () => refreshSection()));
document.querySelectorAll("[data-admin-close]").forEach((button) => button.addEventListener("click", () => button.closest(".modal").hidden = true));
document.querySelectorAll(".modal").forEach((modal) => modal.addEventListener("click", (event) => {
  if (event.target === modal) modal.hidden = true;
}));
$("admin-menu-button").addEventListener("click", openAdminMenu);
$("admin-scrim").addEventListener("click", closeAdminMenu);
$("admin-theme").addEventListener("click", () => setTheme(document.documentElement.dataset.theme === "dark" ? "light" : "dark"));
$("admin-logout").addEventListener("click", async () => {
  try {
    await adminRequest("/api/admin/logout", { method: "POST", json: {} });
  } catch (_) {
  }
  location.reload();
});
$("admin-password-tab").addEventListener("click", () => {
  admin.authMode = "password";
  applyAdminAuthMode();
});
$("admin-agent-tab").addEventListener("click", () => {
  admin.authMode = "agent";
  applyAdminAuthMode();
});
$("admin-login-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = new FormData(event.target);
  const button = event.target.querySelector("button[type=submit]");
  const agentMode = admin.authMode === "agent";
  if (!agentMode && admin.setupRequired && form.get("password") !== form.get("confirm_password")) {
    toast("\u062A\u06A9\u0631\u0627\u0631 \u0631\u0645\u0632 \u0639\u0628\u0648\u0631 \u06CC\u06A9\u0633\u0627\u0646 \u0646\u06CC\u0633\u062A.");
    return;
  }
  button.disabled = true;
  try {
    const setup = admin.setupRequired && !agentMode;
    const payload = await adminRequest(agentMode ? "/api/admin/agent-login" : setup ? "/api/admin/setup" : "/api/admin/login", {
      method: "POST",
      json: agentMode ? {
        agent_id: form.get("agent_id"),
        agent_token: form.get("agent_token")
      } : __spreadValues({
        username: form.get("username"),
        password: form.get("password")
      }, setup ? { setup_code: form.get("setup_code") } : {})
    });
    admin.csrf = payload.csrf;
    admin.username = payload.username;
    admin.setupRequired = false;
    showAdmin();
    await refreshSection();
  } catch (error) {
    toast(error.message);
  } finally {
    button.disabled = false;
  }
});
$("dispatcher-tick").addEventListener("click", async () => {
  var _a;
  try {
    const result = await adminRequest("/api/admin/dispatcher/tick", { method: "POST", json: {} });
    toast(`Dispatch \u0627\u0646\u062C\u0627\u0645 \u0634\u062F\u061B ${faNumber.format(((_a = result.dispatcher) == null ? void 0 : _a.assigned_now) || 0)} \u062A\u062E\u0635\u06CC\u0635 \u062A\u0627\u0632\u0647.`);
    await loadAgents();
  } catch (error) {
    toast(error.message);
  }
});
$("add-agent-button").addEventListener("click", () => openAdminModal("agent-modal"));
$("copy-agent-token").addEventListener("click", async () => {
  const input = $("agent-token-value");
  input.select();
  try {
    await navigator.clipboard.writeText(input.value);
    toast("\u062A\u0648\u06A9\u0646 \u06A9\u067E\u06CC \u0634\u062F.");
  } catch (_) {
    toast("\u062A\u0648\u06A9\u0646 \u0631\u0627 \u062F\u0633\u062A\u06CC \u06A9\u067E\u06CC \u06A9\u0646.");
  }
});
$("agent-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = new FormData(event.target);
  try {
    const payload = await adminRequest("/api/admin/agents", { method: "POST", json: {
      id: form.get("id"),
      name: form.get("name"),
      capacity: Number(form.get("capacity")),
      is_manager: form.get("is_manager") === "on",
      bridge_enabled: form.get("bridge_enabled") === "on"
    } });
    closeAdminModal("agent-modal");
    if (payload.agent_token) {
      $("agent-token-value").value = payload.agent_token;
      openAdminModal("agent-token-modal");
    }
    toast("\u0627\u06CC\u062C\u0646\u062A \u062B\u0628\u062A \u0634\u062F.");
    await loadAgents();
  } catch (error) {
    toast(error.message);
  }
});
$("agents-list").addEventListener("click", async (event) => {
  const chat = event.target.closest("[data-agent-chat]");
  const meeting = event.target.closest("[data-agent-meeting]");
  const manager = event.target.closest("[data-agent-manager]");
  const token = event.target.closest("[data-agent-token]");
  const remove = event.target.closest("[data-agent-remove]");
  if (chat) openCommandModal(chat.dataset.agentChat, chat.dataset.agentName);
  if (manager) {
    const enable = manager.dataset.manager !== "1";
    try {
      await adminRequest(`/api/admin/agents/${encodeURIComponent(manager.dataset.agentManager)}/access`, {
        method: "POST",
        json: { manager: enable }
      });
      toast(enable ? "\u062F\u0633\u062A\u0631\u0633\u06CC \u0645\u062F\u06CC\u0631\u06CC\u062A \u0628\u0647 \u0627\u06CC\u062C\u0646\u062A \u062F\u0627\u062F\u0647 \u0634\u062F." : "\u062F\u0633\u062A\u0631\u0633\u06CC \u0645\u062F\u06CC\u0631\u06CC\u062A \u0627\u06CC\u062C\u0646\u062A \u0628\u0631\u062F\u0627\u0634\u062A\u0647 \u0634\u062F.");
      await loadAgents();
    } catch (error) {
      toast(error.message);
    }
  }
  if (token) {
    try {
      const payload = await adminRequest(`/api/admin/agents/${encodeURIComponent(token.dataset.agentToken)}/token`, { method: "POST", json: {} });
      $("agent-token-value").value = payload.agent_token;
      openAdminModal("agent-token-modal");
    } catch (error) {
      toast(error.message);
    }
  }
  if (meeting) {
    const payload = await adminRequest("/api/admin/meetings", { method: "POST", json: { title: `\u062C\u0644\u0633\u0647 \u0628\u0627 ${meeting.dataset.agentMeeting}`, type: "single", agent_ids: [meeting.dataset.agentMeeting], message: "\u062C\u0644\u0633\u0647\u0654 \u062A\u06A9\u200C\u0628\u0647\u200C\u062A\u06A9 \u0628\u0627 \u0645\u062F\u06CC\u0631\u06CC\u062A \u0622\u063A\u0627\u0632 \u0634\u062F." } });
    switchSection("meetings");
    await openMeeting(payload.meeting.id);
  }
  if (remove && confirm("\u0627\u06CC\u0646 \u0627\u06CC\u062C\u0646\u062A \u0627\u0632 \u0634\u0628\u06A9\u0647 \u062D\u0630\u0641 \u0634\u0648\u062F\u061F")) {
    await adminRequest(`/api/admin/agents/${encodeURIComponent(remove.dataset.agentRemove)}`, { method: "DELETE" });
    toast("\u0627\u06CC\u062C\u0646\u062A \u062D\u0630\u0641 \u0634\u062F.");
    await loadAgents();
  }
});
$("command-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = new FormData(event.target);
  try {
    await adminRequest(`/api/admin/agents/${encodeURIComponent(form.get("agent_id"))}/commands`, { method: "POST", json: { type: form.get("type"), content: form.get("content") } });
    toast("\u0641\u0631\u0645\u0627\u0646 \u0628\u0631\u0627\u06CC \u0627\u06CC\u062C\u0646\u062A \u0627\u0631\u0633\u0627\u0644 \u0634\u062F.");
    closeAdminModal("command-modal");
    await loadAgents();
  } catch (error) {
    toast(error.message);
  }
});
$("urgent-meeting-button").addEventListener("click", async () => {
  try {
    const payload = await adminRequest("/api/admin/meetings", { method: "POST", json: { title: "\u062C\u0644\u0633\u0647\u0654 \u0641\u0648\u0631\u06CC \u0633\u06CC\u0645\u0631\u063A", type: "all", message: "\u062C\u0644\u0633\u0647\u0654 \u0641\u0648\u0631\u06CC \u0628\u0627 \u0645\u062F\u06CC\u0631\u06CC\u062A \u0622\u063A\u0627\u0632 \u0634\u062F\u061B \u0644\u0637\u0641\u0627\u064B \u0648\u0636\u0639\u06CC\u062A \u0641\u0639\u0644\u06CC \u0648 \u0622\u0645\u0627\u062F\u06AF\u06CC \u062E\u0648\u062F \u0631\u0627 \u0627\u0639\u0644\u0627\u0645 \u06A9\u0646\u06CC\u062F." } });
    await loadMeetings();
    await openMeeting(payload.meeting.id);
  } catch (error) {
    toast(error.message);
  }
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
  } catch (error) {
    toast(error.message);
  }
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
        "simorgh-1-pro-max": form.get("override_simorgh_1_pro_max")
      }
    } });
    closeAdminModal("user-modal");
    toast("\u0627\u0637\u0644\u0627\u0639\u0627\u062A \u06A9\u0627\u0631\u0628\u0631 \u0630\u062E\u06CC\u0631\u0647 \u0634\u062F.");
    await loadUsers();
  } catch (error) {
    toast(error.message);
  }
});
$("user-tickets").addEventListener("click", async (event) => {
  const button = event.target.closest("[data-ticket-response]");
  if (!button) return;
  const ticketId = button.dataset.ticketResponse;
  const current = admin.tickets.find((ticket) => ticket.id === ticketId);
  const response = prompt("\u067E\u0627\u0633\u062E \u067E\u0634\u062A\u06CC\u0628\u0627\u0646\u06CC:", (current == null ? void 0 : current.admin_response) || "");
  if (!response) return;
  try {
    await adminRequest(`/api/admin/tickets/${ticketId}/respond`, { method: "POST", json: { response } });
    toast("\u067E\u0627\u0633\u062E \u0628\u0631\u0627\u06CC \u06A9\u0627\u0631\u0628\u0631 \u0627\u0631\u0633\u0627\u0644 \u0634\u062F.");
    const ticketData = await adminRequest("/api/admin/tickets");
    admin.tickets = ticketData.tickets || [];
    renderUserTickets(current.user_id);
    await loadUsers();
  } catch (error) {
    toast(error.message);
  }
});
$("broadcast-button").addEventListener("click", () => openAdminModal("broadcast-modal"));
$("broadcast-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = new FormData(event.target);
  try {
    await adminRequest("/api/admin/broadcast", { method: "POST", json: { title: form.get("title"), message: form.get("message"), url: form.get("url") } });
    closeAdminModal("broadcast-modal");
    event.target.reset();
    toast("\u067E\u06CC\u0627\u0645 \u0647\u0645\u06AF\u0627\u0646\u06CC \u0627\u0631\u0633\u0627\u0644 \u0634\u062F.");
  } catch (error) {
    toast(error.message);
  }
});
$("billing-table").addEventListener("click", async (event) => {
  const button = event.target.closest("[data-review]");
  if (!button) return;
  try {
    await adminRequest(`/api/admin/subscriptions/${button.dataset.review}/review`, { method: "POST", json: { decision: button.dataset.decision } });
    toast(button.dataset.decision === "approve" ? "\u0627\u0634\u062A\u0631\u0627\u06A9 \u062A\u0623\u06CC\u06CC\u062F \u0648 \u0641\u0639\u0627\u0644 \u0634\u062F." : "\u062F\u0631\u062E\u0648\u0627\u0633\u062A \u0631\u062F \u0634\u062F.");
    await loadBilling();
  } catch (error) {
    toast(error.message);
  }
});
$("content-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = new FormData(event.target);
  const submitter = event.submitter;
  try {
    const created = await adminRequest("/api/admin/content", { method: "POST", json: { type: form.get("type"), title: form.get("title"), prompt: form.get("prompt") } });
    if ((submitter == null ? void 0 : submitter.name) === "produce" && form.get("agent_id")) {
      await adminRequest(`/api/admin/content/${created.item.id}/produce`, { method: "POST", json: { agent_id: form.get("agent_id") } });
      toast("\u0645\u062D\u062A\u0648\u0627 \u062B\u0628\u062A \u0648 \u0633\u0641\u0627\u0631\u0634 \u062A\u0648\u0644\u06CC\u062F \u0628\u0631\u0627\u06CC \u0627\u06CC\u062C\u0646\u062A \u0627\u0631\u0633\u0627\u0644 \u0634\u062F.");
    } else {
      toast("\u0645\u062D\u062A\u0648\u0627 \u062F\u0631 \u0627\u0633\u062A\u0648\u062F\u06CC\u0648 \u062B\u0628\u062A \u0634\u062F.");
    }
    event.target.reset();
    await loadContent();
  } catch (error) {
    toast(error.message);
  }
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
      if (!online.length) {
        toast("\u0647\u06CC\u0686 \u0627\u06CC\u062C\u0646\u062A \u0622\u0646\u0644\u0627\u06CC\u0646\u06CC \u0628\u0631\u0627\u06CC \u062A\u0648\u0644\u06CC\u062F \u0645\u062D\u062A\u0648\u0627 \u0645\u062A\u0635\u0644 \u0646\u06CC\u0633\u062A.");
        return;
      }
      const selected = online.length === 1 ? online[0] : online.find((agent) => agent.id === prompt(`\u0634\u0646\u0627\u0633\u0647\u0654 \u0627\u06CC\u062C\u0646\u062A:
${online.map((item) => `${item.id} \u2014 ${item.name}`).join("\n")}`, online[0].id));
      if (!selected) {
        toast("\u0627\u06CC\u062C\u0646\u062A \u0645\u0639\u062A\u0628\u0631\u06CC \u0627\u0646\u062A\u062E\u0627\u0628 \u0646\u0634\u062F.");
        return;
      }
      await adminRequest(`/api/admin/content/${produce.dataset.produceContent}/produce`, { method: "POST", json: { agent_id: selected.id } });
      toast(`\u0633\u0641\u0627\u0631\u0634 \u062A\u0648\u0644\u06CC\u062F \u0628\u0631\u0627\u06CC ${selected.name || selected.id} \u0627\u0631\u0633\u0627\u0644 \u0634\u062F.`);
      await loadContent();
    }
    if (upload) {
      const result = await adminRequest(`/api/admin/content/${upload.dataset.uploadGofile}/gofile`, { method: "POST", json: {} });
      toast("\u0622\u067E\u0644\u0648\u062F GoFile \u0627\u0646\u062C\u0627\u0645 \u0634\u062F.");
      await loadContent();
      if (result.gofile_url) window.open(result.gofile_url, "_blank", "noopener");
    }
    if (publish) {
      await adminRequest(`/api/admin/content/${publish.dataset.publishContent}/publish`, { method: "POST", json: {} });
      toast("\u0645\u062D\u062A\u0648\u0627 \u0628\u0631\u0627\u06CC \u06A9\u0627\u0631\u0628\u0631\u0627\u0646 \u0627\u0631\u0633\u0627\u0644 \u0634\u062F.");
      await loadContent();
    }
    if (gofile) {
      const url = prompt("\u0644\u06CC\u0646\u06A9 GoFile \u0631\u0627 \u0648\u0627\u0631\u062F \u06A9\u0646:", "https://gofile.io/d/");
      if (url) {
        await adminRequest(`/api/admin/content/${gofile.dataset.gofileContent}`, { method: "POST", json: { gofile_url: url, status: "ready" } });
        await loadContent();
      }
    }
  } catch (error) {
    toast(error.message);
  }
});
$("settings-form").addEventListener("submit", (event) => saveSettings(event).catch((error) => toast(error.message)));
$("autopilot-toggle").addEventListener("click", async () => {
  var _a;
  try {
    await adminRequest("/api/admin/settings", { method: "POST", json: { content_autopilot: !((_a = admin.settings) == null ? void 0 : _a.content_autopilot) } });
    await loadSettings();
  } catch (error) {
    toast(error.message);
  }
});
(async function bootAdmin() {
  setTheme(localStorage.getItem("simorgh-admin-theme") || (matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark"));
  try {
    await loadAdminSetupState();
    const me = await adminRequest("/api/admin/me");
    if (!me.authenticated) {
      showLogin();
      return;
    }
    admin.csrf = me.csrf;
    admin.username = me.username;
    showAdmin();
    await refreshSection();
    admin.poll = setInterval(async () => {
      if (admin.section === "dashboard") await loadDashboard().catch(() => {
      });
      if (admin.section === "agents") await loadAgents().catch(() => {
      });
      if (admin.section === "meetings") {
        await loadMeetings().catch(() => {
        });
        if (admin.activeMeeting) await openMeeting(admin.activeMeeting.id).catch(() => {
        });
      }
    }, 8e3);
  } catch (_) {
    showLogin();
  }
})();
