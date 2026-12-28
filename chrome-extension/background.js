const DEFAULTS = {
  arenaUrl: "https://arena.ai/agent",
  healthUrl: "https://unlimited313.site/arta-studio/api/health",
  agentStatusUrl: "https://unlimited313.site/arta-studio/api/agents/status",
  commandUrl: "https://unlimited313.site/arta-studio/fleet-command.json",
  repository: "eafcmobil301-cell/arena-ai",
  branch: "arena/3b4707a6-arena-ai",
  autoReconnect: true,
  reconnectEveryMinutes: 5,
  maxReconnectAttempts: 0,
  settingsVersion: 2,
  fleet: {
    startSlot: 2,
    endSlot: 31,
    delayMs: 2500
  },
  selectors: {
    newChat: "",
    input: "textarea[name='message']",
    send: "button[aria-label='Send message']"
  }
};

let fleetBusy = false;
let broadcastBusy = false;
let commandBusy = false;

function cleanSettings(value = {}) {
  return {
    ...DEFAULTS,
    ...value,
    fleet: { ...DEFAULTS.fleet, ...(value.fleet || {}) },
    selectors: { ...DEFAULTS.selectors, ...(value.selectors || {}) }
  };
}

async function getSettings() {
  const data = await chrome.storage.local.get("settings");
  const stored = data.settings;
  if (!stored) return cleanSettings(DEFAULTS);
  if (Number(stored.settingsVersion || 1) < 2) {
    const migrated = {
      ...stored,
      autoReconnect: true,
      settingsVersion: 2,
      selectors: { ...DEFAULTS.selectors }
    };
    await chrome.storage.local.set({ settings: migrated });
    return cleanSettings(migrated);
  }
  return cleanSettings(stored);
}

async function saveSettings(value) {
  const settings = cleanSettings(value);
  await chrome.storage.local.set({ settings });
  return settings;
}

async function getSessions() {
  const data = await chrome.storage.local.get("sessions");
  return data.sessions && typeof data.sessions === "object" ? data.sessions : {};
}

async function saveSessions(sessions) {
  await chrome.storage.local.set({ sessions });
}

async function getFleet() {
  const data = await chrome.storage.local.get("fleet");
  return data.fleet || null;
}

async function saveFleet(fleet) {
  await chrome.storage.local.set({ fleet });
}

async function getBroadcast() {
  const data = await chrome.storage.local.get("broadcast");
  return data.broadcast || null;
}

async function saveBroadcast(broadcast) {
  await chrome.storage.local.set({ broadcast });
}

async function getCommandState() {
  const data = await chrome.storage.local.get("command");
  return data.command || null;
}

async function saveCommandState(command) {
  await chrome.storage.local.set({ command });
}

async function setStatus(status) {
  await chrome.storage.local.set({ status });
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function agentIdForSlot(slot) {
  return `arena-github-agent-${String(slot).padStart(2, "0")}`;
}

function handoffPrompt(slot, settings) {
  const padded = String(slot).padStart(2, "0");
  return `به مخزن ${settings.repository} دسترسی داری.
فایل agent-fleet/AGENTS.md را از برنچ ${settings.branch} کامل بخوان و دقیقاً اجرا کن.
slot تو ${padded} است؛ Agent ID تو ${agentIdForSlot(slot)} خواهد بود.
slot 01 و Relay/Monitor مدیر را دست نزن و هیچ slot دیگری نگیر.
فقط یک Relay و یک Monitor برای slot خودت اجرا کن.
اگر روی برنچ ${settings.branch} هستی، از ریشهٔ مخزن این فرمان را در یک فرایند دائمی اجرا کن:
python3 agent-fleet/run_agent.py --slot ${slot}
اگر روی برنچ دیگری هستی و نمی‌توانی برنچ را عوض کنی، برنچ را تغییر نده و شاخهٔ تازه نساز. ابتدا runtime مستقل را بساز:
mkdir -p /tmp/simorgh-fleet-bootstrap
gh api "repos/${settings.repository}/contents/agent-fleet/bootstrap.py?ref=${settings.branch}" --jq .content | base64 -d > /tmp/simorgh-fleet-bootstrap/bootstrap.py
python3 /tmp/simorgh-fleet-bootstrap/bootstrap.py --slot ${slot}
اگر Relay قبلی خودت روی همین slot مانده بود، فقط با --replace آن را جایگزین کن.
هیچ Secret یا agent-key را در چت/Git/لاگ قرار نده و مقدار کلید را گزارش نکن.
پیش از اجرا history و messages همان conversation_id را بخوان.
اگر assigned_agent_id با Agent ID تو فرق داشت، آن Job را اجرا نکن.
خروجی واقعی را با ابزارهای خودت بساز و به همان request_id/job_id/conversation_id برگردان.
پس از اتصال، slot، agent_id، branch.mode، branch.ok، github_auth_ok، agent_key.present بدون مقدار کلید، relay_run_id و relay_url و SIMORGH_FLEET_AGENT_READY و SIMORGH_MONITOR_READY را گزارش کن.
Monitor را فعال نگه دار. اگر ابزار لازم را نداری صادقانه بگو و خروجی جعلی نساز.`;
}

function reconnectPrompt(slot) {
  const padded = String(slot).padStart(2, "0");
  return `اتصال سیمرغ برای slot ${padded} قطع به نظر می‌رسد.
طبق agent-fleet/AGENTS.md وضعیت Relay و Monitor خودت را بررسی کن.
فقط اگر Relay قبلی خودت روی همین slot باقی مانده، با --replace آن را جایگزین کن؛ slot دیگری نگیر.
Monitor را دوباره فعال کن و وضعیت واقعی branch.ok، Relay و Heartbeat را بدون نمایش Secret گزارش کن.
اگر امکان اتصال نداری، دلیل واقعی را بگو و پاسخ جعلی نساز.`;
}

async function waitForTabComplete(tabId, timeoutMs = 30000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const tab = await chrome.tabs.get(tabId);
    if (tab.status === "complete") return tab;
    await sleep(400);
  }
  throw new Error("صفحهٔ Arena کامل بارگذاری نشد.");
}

async function ensureContent(tabId) {
  await waitForTabComplete(tabId);
  try {
    const pong = await chrome.tabs.sendMessage(tabId, { type: "SFE_PING" });
    if (pong?.ok) return;
  } catch (_) {
    // The content script may not be injected yet.
  }
  await chrome.scripting.executeScript({ target: { tabId }, files: ["content.js"] });
  const pong = await chrome.tabs.sendMessage(tabId, { type: "SFE_PING" });
  if (!pong?.ok) throw new Error("اسکریپت افزونه در صفحهٔ Arena فعال نشد.");
}

async function sendToSession(session, text) {
  const tab = await chrome.tabs.get(session.tabId);
  if (!tab || !String(tab.url || "").startsWith("https://arena.ai/")) {
    throw new Error("تب Arena پیدا نشد؛ ابتدا در Arena لاگین کن.");
  }
  await ensureContent(session.tabId);
  const ready = await chrome.tabs.sendMessage(session.tabId, {
    type: "SFE_WAIT_READY",
    timeoutMs: 20000
  });
  if (!ready?.ok) throw new Error(ready?.error || "کادر پیام Arena آماده نشد.");
  const result = await chrome.tabs.sendMessage(session.tabId, { type: "SFE_SEND_PROMPT", text });
  if (!result?.ok) throw new Error(result?.error || "ارسال پیام در Arena انجام نشد.");
  const updated = await chrome.tabs.get(session.tabId);
  const now = new Date().toISOString();
  const messageObserved = result?.messageObserved === true;
  return {
    ...session,
    url: updated.url || session.url,
    status: messageObserved ? "running" : "sent",
    delivery: messageObserved ? "agent_observed" : "composer_cleared",
    lastError: null,
    lastSentAt: now,
    lastReconnectAt: Date.now(),
    updatedAt: now
  };
}

async function markSessionError(slot, error) {
  const sessions = await getSessions();
  const key = String(Number(slot));
  if (!sessions[key]) return;
  sessions[key] = {
    ...sessions[key],
    status: "error",
    lastError: error?.message || String(error),
    updatedAt: new Date().toISOString()
  };
  await saveSessions(sessions);
}

async function startSlot(slot, { active = true } = {}) {
  const number = Number(slot);
  if (!Number.isInteger(number) || number < 2 || number > 31) {
    throw new Error("slot باید عددی بین 02 تا 31 باشد.");
  }
  const settings = await getSettings();
  const sessions = await getSessions();
  const tab = await chrome.tabs.create({ url: settings.arenaUrl, active });
  const session = {
    slot: number,
    agentId: agentIdForSlot(number),
    tabId: tab.id,
    url: settings.arenaUrl,
    status: "starting",
    createdAt: new Date().toISOString(),
    reconnectAttempts: 0,
    lastReconnectAt: Date.now(),
    lastError: null
  };
  sessions[String(number)] = session;
  await saveSessions(sessions);
  try {
    const updated = await sendToSession(session, handoffPrompt(number, settings));
    const saved = await getSessions();
    saved[String(number)] = updated;
    await saveSessions(saved);
    return updated;
  } catch (error) {
    await markSessionError(number, error);
    throw error;
  }
}

async function reconnectSlot(slot) {
  const number = Number(slot);
  const sessions = await getSessions();
  const key = String(number);
  const session = sessions[key];
  if (!session) throw new Error("برای این slot هنوز گفتگویی ساخته نشده است.");
  const attempts = Number(session.reconnectAttempts || 0) + 1;
  const attemptedAt = Date.now();
  try {
    let updated;
    try {
      const text = ["sent", "running", "online"].includes(session.status) && session.lastSentAt
        ? reconnectPrompt(number)
        : handoffPrompt(number, await getSettings());
      updated = await sendToSession(session, text);
    } catch (error) {
      if (!String(error?.message || "").includes("تب Arena پیدا نشد")) throw error;
      updated = await startSlot(number);
    }
    updated.reconnectAttempts = attempts;
    updated.lastReconnectAt = attemptedAt;
    const saved = await getSessions();
    saved[key] = updated;
    await saveSessions(saved);
    return updated;
  } catch (error) {
    const saved = await getSessions();
    if (saved[key]) {
      saved[key] = {
        ...saved[key],
        reconnectAttempts: attempts,
        lastReconnectAt: attemptedAt,
        status: "error",
        lastError: error?.message || String(error),
        updatedAt: new Date().toISOString()
      };
      await saveSessions(saved);
    }
    throw error;
  }
}

async function fetchAgentStatuses(agentIds) {
  const ids = [...new Set(agentIds.filter(Boolean))];
  if (!ids.length) return {};
  const settings = await getSettings();
  const query = encodeURIComponent(ids.join(","));
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12000);
  try {
    const response = await fetch(`${settings.agentStatusUrl}?ids=${query}`, {
      cache: "no-store",
      signal: controller.signal
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const payload = await response.json();
    if (!Array.isArray(payload?.agents)) throw new Error("پاسخ وضعیت Agentها نامعتبر است.");
    const agents = {};
    for (const agent of payload.agents) {
      if (agent?.id) agents[String(agent.id)] = {
        online: agent.online === true,
        status: agent.status || "offline"
      };
    }
    return agents;
  } finally {
    clearTimeout(timer);
  }
}

async function checkHealth({ allowReconnect = false } = {}) {
  const settings = await getSettings();
  const sessions = await getSessions();
  const agentIds = [...new Set(Object.values(sessions).map((session) => session.agentId).filter(Boolean))];
  let online = false;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12000);
  try {
    const response = await fetch(settings.healthUrl, { cache: "no-store", signal: controller.signal });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const health = await response.json();
    online = health?.agent_bridge?.online === true;
  } catch (_) {
    online = false;
  } finally {
    clearTimeout(timer);
  }

  let agents = null;
  try {
    agents = await fetchAgentStatuses(agentIds);
  } catch (_) {
    agents = null;
  }
  const status = { online, at: new Date().toISOString(), agents };
  await setStatus(status);

  const onlineAgents = agents
    ? Object.values(agents).filter((agent) => agent.online).length
    : 0;
  await chrome.action.setBadgeBackgroundColor({
    color: agents ? (onlineAgents ? "#188038" : "#b3261e") : (online ? "#6b5f24" : "#b3261e")
  });
  await chrome.action.setBadgeText({
    text: agents ? `${onlineAgents}/${agentIds.length}` : "?"
  });

  let changed = false;
  const reconnectQueue = [];
  if (agents) {
    for (const session of Object.values(sessions)) {
      const agentOnline = agents[session.agentId]?.online === true;
      if (agentOnline) {
        if (session.reconnectAttempts || session.lastReconnectAt) {
          session.reconnectAttempts = 0;
          session.lastReconnectAt = 0;
          changed = true;
        }
        continue;
      }
      if (!allowReconnect || !settings.autoReconnect) continue;
      const attempts = Number(session.reconnectAttempts || 0);
      if (settings.maxReconnectAttempts > 0 && attempts >= settings.maxReconnectAttempts) continue;
      const elapsed = Date.now() - Number(session.lastReconnectAt || 0);
      if (elapsed < settings.reconnectEveryMinutes * 60 * 1000) continue;
      reconnectQueue.push(session.slot);
    }
  }
  if (changed) await saveSessions(sessions);
  for (const slot of reconnectQueue) {
    try {
      await reconnectSlot(slot);
    } catch (_) {
      // The next alarm retries within the configured policy.
    }
  }
  return status;
}

async function ensureFleetSlot(slot) {
  const settings = await getSettings();
  const sessions = await getSessions();
  const key = String(slot);
  const session = sessions[key];
  if (session?.tabId) {
    const tab = await chrome.tabs.get(session.tabId).catch(() => null);
    if (tab && String(tab.url || "").startsWith("https://arena.ai/")) {
      const sentRecently = session.lastSentAt
        && Date.now() - Date.parse(session.lastSentAt) < 120000;
      if (["sent", "running", "online"].includes(session.status) && sentRecently) return session;
      const text = ["sent", "running", "online"].includes(session.status) && session.lastSentAt
        ? reconnectPrompt(slot)
        : handoffPrompt(slot, settings);
      const updated = await sendToSession(session, text);
      sessions[key] = updated;
      await saveSessions(sessions);
      return updated;
    }
  }
  return startSlot(slot, { active: true });
}

async function startFleet() {
  const existing = await getFleet();
  if (existing?.running) return existing;
  const settings = await getSettings();
  const start = Math.max(2, Number(settings.fleet.startSlot) || 2);
  const end = Math.min(31, Number(settings.fleet.endSlot) || 31);
  if (end < start) throw new Error("بازهٔ slotهای Fleet نامعتبر است.");
  const slots = [];
  for (let slot = start; slot <= end; slot += 1) slots.push(slot);
  const ids = slots.map(agentIdForSlot);
  const agents = await fetchAgentStatuses(ids);
  const queue = slots.filter((slot) => agents[agentIdForSlot(slot)]?.online !== true);
  const fleet = {
    running: true,
    stopRequested: false,
    queue,
    total: slots.length,
    processed: slots.length - queue.length,
    currentSlot: null,
    errors: [],
    startedAt: new Date().toISOString(),
    finishedAt: null,
    lastError: null
  };
  await saveFleet(fleet);
  processFleetQueue().catch(async (error) => {
    const current = await getFleet();
    if (current) await saveFleet({
      ...current,
      running: false,
      currentSlot: null,
      lastError: error?.message || String(error),
      finishedAt: new Date().toISOString()
    });
  });
  return fleet;
}

async function processFleetQueue() {
  if (fleetBusy) return;
  fleetBusy = true;
  try {
    while (true) {
      let fleet = await getFleet();
      if (!fleet?.running || fleet.stopRequested || !fleet.queue?.length) break;
      const slot = fleet.queue[0];
      fleet.currentSlot = slot;
      await saveFleet(fleet);
      try {
        await ensureFleetSlot(slot);
        fleet = await getFleet();
        if (fleet.queue?.[0] === slot) fleet.queue.shift();
        fleet.processed = Number(fleet.processed || 0) + 1;
        fleet.errors = (fleet.errors || []).filter((item) => item.slot !== slot);
        fleet.lastError = null;
        await saveFleet(fleet);
      } catch (error) {
        const message = error?.message || String(error);
        fleet = await getFleet();
        if (fleet.queue?.[0] === slot) fleet.queue.shift();
        fleet.processed = Number(fleet.processed || 0) + 1;
        fleet.errors = [
          ...(fleet.errors || []).filter((item) => item.slot !== slot),
          { slot, error: message }
        ].slice(-30);
        fleet.lastError = message;
        if (/لاگین|کادر پیام|دکمهٔ ارسال|صفحهٔ Arena کامل|بارگذاری/.test(message)) {
          fleet.running = false;
          fleet.currentSlot = null;
          fleet.finishedAt = new Date().toISOString();
          await saveFleet(fleet);
          break;
        }
        await saveFleet(fleet);
      }
      const settings = await getSettings();
      await sleep(settings.fleet.delayMs);
    }
    const fleet = await getFleet();
    if (fleet?.running && (!fleet.queue?.length || fleet.stopRequested)) {
      await saveFleet({
        ...fleet,
        running: false,
        currentSlot: null,
        finishedAt: new Date().toISOString()
      });
    }
  } finally {
    fleetBusy = false;
  }
}

async function stopFleet() {
  const fleet = await getFleet();
  if (!fleet) return null;
  const stopped = {
    ...fleet,
    running: false,
    stopRequested: true,
    currentSlot: null,
    finishedAt: new Date().toISOString()
  };
  await saveFleet(stopped);
  return stopped;
}

async function runBroadcast(text) {
  if (broadcastBusy) throw new Error("یک فرمان گروهی هنوز در حال ارسال است.");
  const clean = String(text || "").trim();
  if (!clean) throw new Error("متن فرمان گروهی خالی است.");
  const sessions = Object.values(await getSessions()).filter((session) => session.tabId);
  if (!sessions.length) throw new Error("هنوز Workerی برای ارسال فرمان وجود ندارد.");
  broadcastBusy = true;
  const state = {
    running: true,
    total: sessions.length,
    processed: 0,
    sent: 0,
    failed: [],
    startedAt: new Date().toISOString(),
    finishedAt: null
  };
  await saveBroadcast(state);
  (async () => {
    try {
      for (const session of sessions) {
        try {
          const updated = await sendToSession(session, clean);
          const saved = await getSessions();
          saved[String(session.slot)] = updated;
          await saveSessions(saved);
          state.sent += 1;
        } catch (error) {
          state.failed.push({
            slot: session.slot,
            error: error?.message || String(error)
          });
        }
        state.processed += 1;
        await saveBroadcast({ ...state });
        await sleep(1500);
      }
      await saveBroadcast({
        ...state,
        running: false,
        finishedAt: new Date().toISOString()
      });
    } catch (error) {
      await saveBroadcast({
        ...state,
        running: false,
        lastError: error?.message || String(error),
        finishedAt: new Date().toISOString()
      });
    } finally {
      broadcastBusy = false;
    }
  })().catch(() => {
    broadcastBusy = false;
  });
  return state;
}

async function pollCommandBridge() {
  if (commandBusy) return null;
  commandBusy = true;
  try {
    const settings = await getSettings();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 12000);
    let command;
    try {
      const response = await fetch(settings.commandUrl, {
        cache: "no-store",
        signal: controller.signal
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      command = await response.json();
    } finally {
      clearTimeout(timer);
    }
    const id = String(command?.id || "");
    const action = String(command?.action || "none");
    if (!id || !/^[a-zA-Z0-9_.:-]{1,100}$/.test(id)) return null;
    const previous = await getCommandState();
    if (previous?.id === id) {
      const currentFleet = action === "start_fleet" ? await getFleet() : null;
      const loginBlocked = currentFleet && !currentFleet.running
        && /لاگین|کادر پیام|Arena|بارگذاری|ارسال/.test(String(currentFleet.lastError || ""));
      if (previous.status !== "error" && !loginBlocked) return previous;
      const retryAt = Date.parse(previous.completedAt || previous.at || "") + 5 * 60 * 1000;
      if (Number.isFinite(retryAt) && Date.now() < retryAt) return previous;
    }
    const expiresAt = Date.parse(String(command?.expiresAt || ""));
    if (Number.isFinite(expiresAt) && Date.now() > expiresAt) {
      const ignored = { id, action: "expired", at: new Date().toISOString() };
      await saveCommandState(ignored);
      return ignored;
    }
    if (!["start_fleet", "reconnect_all", "stop_fleet", "none"].includes(action)) {
      throw new Error("فرمان پل نامعتبر است.");
    }
    const record = { id, action, at: new Date().toISOString(), status: "running" };
    await saveCommandState(record);
    if (action === "start_fleet") {
      await startFleet();
    } else if (action === "reconnect_all") {
      const sessions = Object.values(await getSessions());
      for (const session of sessions) {
        try {
          await reconnectSlot(session.slot);
        } catch (_) {
          // Individual errors are visible in the Worker list.
        }
      }
    } else if (action === "stop_fleet") {
      await stopFleet();
    }
    const completed = { ...record, status: "done", completedAt: new Date().toISOString() };
    await saveCommandState(completed);
    return completed;
  } catch (error) {
    const failed = {
      id: String((await getCommandState())?.id || ""),
      status: "error",
      error: error?.message || String(error),
      at: new Date().toISOString()
    };
    await saveCommandState(failed);
    return failed;
  } finally {
    commandBusy = false;
  }
}


// ---- Simorgh thread relay -------------------------------------------------
// Each Simorgh thread maps to one Arena conversation. Jobs of the same thread
// run in order (enforced by the server); different threads run in parallel,
// up to RELAY_MAX_PARALLEL tabs at once.
const RELAY_BASE = "https://unlimited313.site/arta-studio/api/relay";
const RELAY_MAX_PARALLEL = 3;
const RELAY_POLL_MS = 3000;
const RELAY_REPLY_TIMEOUT_MS = 15 * 60 * 1000;
const RELAY_STABLE_MS = 3000;
const RELAY_READ_EVERY_MS = 1500;
const RELAY_PREPARE_ATTEMPTS = 3;

const relayActive = new Map(); // jobId -> threadId, jobs running in this worker
let relayTicking = false;

async function getRelayConfig() {
  const data = await chrome.storage.local.get("relayConfig");
  return data.relayConfig || { key: "", worker: "phone-1" };
}

async function saveRelayConfig(config) {
  const clean = {
    key: String(config.key || "").trim(),
    worker: String(config.worker || "phone-1").replace(/[^a-zA-Z0-9_.:-]/g, "").slice(0, 60) || "phone-1"
  };
  await chrome.storage.local.set({ relayConfig: clean });
  return clean;
}

async function setRelayState(patch) {
  const data = await chrome.storage.local.get("relayState");
  const next = { ...(data.relayState || {}), ...patch, updatedAt: new Date().toISOString() };
  await chrome.storage.local.set({ relayState: next });
  return next;
}

async function relayFetch(path, { method = "GET", body, key } = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);
  try {
    const response = await fetch(`${RELAY_BASE}${path}`, {
      method,
      cache: "no-store",
      signal: controller.signal,
      headers: {
        "X-Simorgh-Agent-Key": key,
        ...(body ? { "Content-Type": "application/json" } : {})
      },
      body: body ? JSON.stringify(body) : undefined
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(payload.detail || payload.error || `HTTP ${response.status}`);
    return payload;
  } finally {
    clearTimeout(timer);
  }
}

async function getRelayTabs() {
  const data = await chrome.storage.local.get("relayTabs");
  return data.relayTabs && typeof data.relayTabs === "object" ? data.relayTabs : {};
}

async function saveRelayTab(threadId, tabId) {
  const tabs = await getRelayTabs();
  tabs[threadId] = tabId;
  await chrome.storage.local.set({ relayTabs: tabs });
}

// Returns the Arena tab that belongs to this thread, opening it when needed.
// A thread keeps its tab (and therefore its conversation) between messages.
async function arenaTabForThread(threadId, arenaUrl) {
  const tabs = await getRelayTabs();
  const known = tabs[threadId];
  if (known) {
    try {
      const tab = await chrome.tabs.get(known);
      if (tab && String(tab.url || "").startsWith("https://arena.ai/")) return tab.id;
    } catch (_) {
      // Tab was closed; open it again below.
    }
  }
  const tab = await chrome.tabs.create({
    url: arenaUrl || DEFAULTS.arenaUrl,
    active: true
  });
  await saveRelayTab(threadId, tab.id);
  return tab.id;
}

async function readArenaReply(tabId) {
  await ensureContent(tabId);
  const reply = await chrome.tabs.sendMessage(tabId, { type: "SFE_READ_REPLY" });
  if (!reply || reply.error) throw new Error(reply?.error || "خواندن پاسخ Arena انجام نشد.");
  return reply;
}

// Mobile browsers throttle timers in background tabs, which made replies slow
// and flaky. Keep the job tab in front while it works.
async function focusArenaTab(tabId) {
  try {
    await chrome.tabs.update(tabId, { active: true });
  } catch (_) {
    // The tab may have been closed; the caller reports the real error.
  }
}

// Everything before the prompt is sent can be retried safely.
async function prepareArenaTab(tabId) {
  let lastError = null;
  for (let attempt = 1; attempt <= RELAY_PREPARE_ATTEMPTS; attempt += 1) {
    try {
      await focusArenaTab(tabId);
      await ensureContent(tabId);
      const ready = await chrome.tabs.sendMessage(tabId, { type: "SFE_WAIT_READY", timeoutMs: 20000 });
      if (!ready?.ok) throw new Error(ready?.error || "کادر پیام Arena آماده نشد.");
      return;
    } catch (error) {
      lastError = error;
      await sleep(1500 * attempt);
    }
  }
  throw lastError || new Error("صفحهٔ Arena آماده نشد.");
}

async function runRelayJob(job) {
  const tabId = await arenaTabForThread(job.thread_id, job.arena_url);
  await prepareArenaTab(tabId);

  const before = await readArenaReply(tabId);
  await focusArenaTab(tabId);
  await ensureContent(tabId);
  const sent = await chrome.tabs.sendMessage(tabId, { type: "SFE_SEND_PROMPT", text: job.text });
  if (!sent?.ok) throw new Error(sent?.error || "ارسال پیام در Arena انجام نشد.");

  // The prompt is out. Wait for a new Agent reply that stops changing.
  // A reply counts as new when the Agent row count grows or its text changes,
  // so a selector mismatch on one of them does not stall the job.
  const deadline = Date.now() + RELAY_REPLY_TIMEOUT_MS;
  let lastText = null;
  let stableSince = 0;
  let current = null;
  let consecutiveErrors = 0;
  while (Date.now() < deadline) {
    await sleep(RELAY_READ_EVERY_MS);
    try {
      current = await readArenaReply(tabId);
      consecutiveErrors = 0;
    } catch (error) {
      consecutiveErrors += 1;
      if (consecutiveErrors > 6) throw error;
      continue;
    }
    const changed = current.count > before.count || (current.reply && current.reply !== before.reply);
    const newReply = changed && current.reply && !current.busy;
    if (newReply && current.reply === lastText) {
      if (Date.now() - stableSince >= RELAY_STABLE_MS) break;
    } else if (newReply) {
      lastText = current.reply;
      stableSince = Date.now();
    }
  }
  if (!current || !lastText) {
    throw new Error("Agent در مهلت مقرر پاسخی نداد.");
  }
  if (current.url) await saveRelayTab(job.thread_id, tabId);
  return { reply: lastText, arenaUrl: current.url || null };
}

async function executeRelayJob(job, config) {
  relayActive.set(job.id, job.thread_id);
  await setRelayState({ active: [...relayActive.values()], lastError: null });
  let report;
  try {
    const outcome = await runRelayJob(job);
    report = { worker: config.worker, status: "done", reply: outcome.reply, arena_url: outcome.arenaUrl };
  } catch (error) {
    report = { worker: config.worker, status: "error", error: error?.message || String(error) };
  }
  try {
    await relayFetch(`/jobs/${job.id}/result`, { method: "POST", body: report, key: config.key });
  } catch (error) {
    report.reportError = error?.message || String(error);
  }
  relayActive.delete(job.id);
  await setRelayState({
    active: [...relayActive.values()],
    lastError: report.status === "error" ? report.error : report.reportError || null,
    lastJob: { id: job.id, thread_id: job.thread_id, status: report.status, at: new Date().toISOString() }
  });
}

async function processRelay() {
  if (relayTicking) return;
  relayTicking = true;
  try {
    const config = await getRelayConfig();
    if (!config.key) {
      await setRelayState({ configured: false });
      return;
    }
    const free = RELAY_MAX_PARALLEL - relayActive.size;
    if (free > 0) {
      const claimed = await relayFetch(
        `/claim?worker=${encodeURIComponent(config.worker)}&max=${RELAY_MAX_PARALLEL}`,
        { key: config.key }
      );
      await setRelayState({ configured: true, lastPollAt: new Date().toISOString(), lastError: null });
      for (const job of (claimed.jobs || []).slice(0, free)) {
        executeRelayJob(job, config);
      }
    }
  } catch (error) {
    await setRelayState({ configured: true, lastError: error?.message || String(error) });
  } finally {
    relayTicking = false;
  }
  // While jobs are running keep checking often; the alarm covers idle periods
  // and service-worker restarts.
  if (relayActive.size > 0) {
    setTimeout(() => processRelay(), RELAY_POLL_MS);
  }
}

chrome.runtime.onInstalled.addListener(async () => {
  const data = await chrome.storage.local.get("settings");
  if (!data.settings) {
    await saveSettings(DEFAULTS);
  } else {
    const oldVersion = Number(data.settings.settingsVersion || 1);
    await saveSettings({
      ...data.settings,
      autoReconnect: true,
      settingsVersion: 2,
      selectors: oldVersion < 2 ? { ...DEFAULTS.selectors } : data.settings.selectors
    });
  }
  chrome.alarms.create("simorgh-health", { periodInMinutes: 1 });
  chrome.alarms.create("simorgh-relay", { periodInMinutes: 0.5 });
  await checkHealth();
  await pollCommandBridge();
});

chrome.runtime.onStartup.addListener(() => {
  chrome.alarms.create("simorgh-health", { periodInMinutes: 1 });
  checkHealth();
  pollCommandBridge();
  getFleet().then((fleet) => {
    if (fleet?.running) processFleetQueue();
  });
});

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === "simorgh-relay") {
    processRelay();
    return;
  }
  if (alarm.name === "simorgh-health") {
    checkHealth({ allowReconnect: true });
    pollCommandBridge();
    getFleet().then((fleet) => {
      if (fleet?.running && !fleetBusy) processFleetQueue();
    });
  }
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (sender.id !== chrome.runtime.id) return false;
  (async () => {
    switch (message?.type) {
      case "GET_STATE": {
        const [settings, sessions, status, fleet, broadcast, command, relayConfig, relayState] = await Promise.all([
          getSettings(),
          getSessions(),
          chrome.storage.local.get("status").then((data) => data.status || null),
          getFleet(),
          getBroadcast(),
          getCommandState(),
          getRelayConfig(),
          chrome.storage.local.get("relayState").then((data) => data.relayState || null)
        ]);
        return {
          settings, sessions, status, fleet, broadcast, command,
          relay: { configured: Boolean(relayConfig.key), worker: relayConfig.worker, state: relayState }
        };
      }
      case "SAVE_SETTINGS":
        return { settings: await saveSettings(message.settings || {}) };
      case "BEGIN_PICK": {
        const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
        if (!tab?.id || !String(tab.url || "").startsWith("https://arena.ai/")) {
          throw new Error("اول تب Agent Mode در arena.ai را فعال کن.");
        }
        await ensureContent(tab.id);
        const result = await chrome.tabs.sendMessage(tab.id, {
          type: "SFE_PICK_ELEMENT",
          kind: message.kind
        });
        if (!result?.selector) throw new Error("عنصری انتخاب نشد.");
        const settings = await getSettings();
        settings.selectors[message.kind] = result.selector;
        await saveSettings(settings);
        return { selector: result.selector };
      }
      case "START_SLOT":
        return { session: await startSlot(message.slot) };
      case "RECONNECT_SLOT":
        return { session: await reconnectSlot(message.slot) };
      case "START_FLEET":
        return { fleet: await startFleet() };
      case "STOP_FLEET":
        return { fleet: await stopFleet() };
      case "BROADCAST":
        return { broadcast: await runBroadcast(message.text) };
      case "SAVE_RELAY_CONFIG":
        return { relayConfig: await saveRelayConfig(message.config || {}) };
      case "RELAY_TICK":
        processRelay();
        return { ok: true };
      case "CHECK_HEALTH":
        return { status: await checkHealth() };
      default:
        return { ok: false };
    }
  })().then(sendResponse).catch((error) => {
    sendResponse({ error: error?.message || String(error) });
  });
  return true;
});
// MV3 service workers also restart on an unpacked Reload. Polling here makes
// the command bridge active immediately, even when no browser startup event
// is emitted after the reload.
pollCommandBridge().catch(() => {});
processRelay().catch(() => {});
getFleet().then((fleet) => {
  if (fleet?.running && !fleetBusy) processFleetQueue();
}).catch(() => {});
