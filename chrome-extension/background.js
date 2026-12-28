const DEFAULTS = {
  arenaUrl: "https://arena.ai/agent",
  healthUrl: "https://unlimited313.site/arta-studio/api/health",
  agentStatusUrl: "https://unlimited313.site/arta-studio/api/agents/status",
  repository: "eafcmobil301-cell/arena-ai",
  branch: "arena/3b4707a6-arena-ai",
  autoReconnect: false,
  reconnectEveryMinutes: 10,
  maxReconnectAttempts: 3,
  selectors: {
    newChat: "",
    input: "",
    send: ""
  }
};

function cleanSettings(value = {}) {
  return {
    ...DEFAULTS,
    ...value,
    selectors: { ...DEFAULTS.selectors, ...(value.selectors || {}) }
  };
}

async function getSettings() {
  const data = await chrome.storage.local.get("settings");
  return cleanSettings(data.settings || {});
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

async function setStatus(status) {
  await chrome.storage.local.set({ status });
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

function waitForTabComplete(tabId, timeoutMs = 30000) {
  return new Promise(async (resolve, reject) => {
    let done = false;
    const finish = (error) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      chrome.tabs.onUpdated.removeListener(listener);
      error ? reject(error) : resolve();
    };
    const listener = (updatedId, info) => {
      if (updatedId === tabId && info.status === "complete") finish();
    };
    const timer = setTimeout(() => finish(new Error("صفحهٔ Arena کامل بارگذاری نشد.")), timeoutMs);
    chrome.tabs.onUpdated.addListener(listener);
    try {
      const tab = await chrome.tabs.get(tabId);
      if (tab.status === "complete") finish();
    } catch (error) {
      finish(error);
    }
  });
}

async function ensureContent(tabId) {
  await waitForTabComplete(tabId);
  try {
    await chrome.tabs.sendMessage(tabId, { type: "PING" });
  } catch (_) {
    await chrome.scripting.executeScript({ target: { tabId }, files: ["content.js"] });
    await chrome.tabs.sendMessage(tabId, { type: "PING" });
  }
}

async function sendToSession(session, text, { newChat = false } = {}) {
  const tab = await chrome.tabs.get(session.tabId);
  if (!tab || !String(tab.url || "").startsWith("https://arena.ai/")) {
    throw new Error("تب Arena پیدا نشد؛ ابتدا در Arena لاگین کن.");
  }
  await ensureContent(session.tabId);
  if (newChat) {
    const settings = await getSettings();
    if (settings.selectors.newChat) {
      await chrome.tabs.sendMessage(session.tabId, { type: "CLICK_NEW_CHAT" });
      await new Promise((resolve) => setTimeout(resolve, 1200));
    }
  }
  const result = await chrome.tabs.sendMessage(session.tabId, { type: "SEND_PROMPT", text });
  if (!result?.ok) throw new Error(result?.error || "ارسال پیام در Arena انجام نشد.");
  const updated = await chrome.tabs.get(session.tabId);
  return { ...session, url: updated.url || session.url, status: "sent", updatedAt: new Date().toISOString() };
}

async function startSlot(slot) {
  const number = Number(slot);
  if (!Number.isInteger(number) || number < 2 || number > 31) {
    throw new Error("slot باید عددی بین 02 تا 31 باشد.");
  }
  const settings = await getSettings();
  const sessions = await getSessions();
  const tab = await chrome.tabs.create({ url: settings.arenaUrl, active: true });
  const session = {
    slot: number,
    agentId: agentIdForSlot(number),
    tabId: tab.id,
    url: settings.arenaUrl,
    status: "starting",
    createdAt: new Date().toISOString(),
    reconnectAttempts: 0,
    lastReconnectAt: 0
  };
  sessions[String(number)] = session;
  await saveSessions(sessions);
  const updated = await sendToSession(session, handoffPrompt(number, settings), { newChat: true });
  sessions[String(number)] = updated;
  await saveSessions(sessions);
  try {
    await chrome.notifications.create(`simorgh-start-${number}`, {
      type: "basic",
      iconUrl: "icon.png",
      title: "سیمرغ Fleet",
      message: `گفتگوی slot ${String(number).padStart(2, "0")} ساخته و دستور اتصال ارسال شد.`
    });
  } catch (_) {
    // Notifications are optional; the session itself was already created.
  }
  return updated;
}

async function reconnectSlot(slot) {
  const sessions = await getSessions();
  const key = String(Number(slot));
  const session = sessions[key];
  if (!session) throw new Error("برای این slot هنوز گفتگویی ساخته نشده است.");
  let updated;
  try {
    updated = await sendToSession(session, reconnectPrompt(session.slot));
  } catch (_) {
    updated = await startSlot(session.slot);
  }
  updated.reconnectAttempts = Number(session.reconnectAttempts || 0) + 1;
  updated.lastReconnectAt = Date.now();
  sessions[key] = updated;
  await saveSessions(sessions);
  return updated;
}

async function checkHealth({ allowReconnect = false } = {}) {
  const settings = await getSettings();
  const sessions = await getSessions();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12000);
  let online = false;
  let agents = null;
  try {
    const response = await fetch(settings.healthUrl, { cache: "no-store", signal: controller.signal });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const health = await response.json();
    online = health?.agent_bridge?.online === true;
  } catch (_) {
    online = false;
  }
  const agentIds = [...new Set(Object.values(sessions).map((session) => session.agentId).filter(Boolean))];
  if (agentIds.length) {
    try {
      const query = encodeURIComponent(agentIds.join(","));
      const response = await fetch(`${settings.agentStatusUrl}?ids=${query}`, {
        cache: "no-store",
        signal: controller.signal
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const payload = await response.json();
      if (Array.isArray(payload?.agents)) {
        agents = {};
        for (const agent of payload.agents) {
          if (agent?.id) agents[String(agent.id)] = { online: agent.online === true, status: agent.status };
        }
      }
    } catch (_) {
      agents = null;
    }
  }
  clearTimeout(timer);
  const status = { online, at: new Date().toISOString(), agents };
  await setStatus(status);
  const onlineAgents = agents
    ? Object.values(agents).filter((agent) => agent.online).length
    : 0;
  await chrome.action.setBadgeBackgroundColor({
    color: agents ? (onlineAgents ? "#188038" : "#b3261e") : (online ? "#188038" : "#b3261e")
  });
  await chrome.action.setBadgeText({
    text: agents ? `${onlineAgents}/${agentIds.length}` : (online ? "ON" : "OFF")
  });

  let changed = false;
  const reconnectQueue = [];
  for (const session of Object.values(sessions)) {
    const agentOnline = agents
      ? agents[session.agentId]?.online === true
      : online;
    if (agentOnline) {
      if (session.reconnectAttempts || session.lastReconnectAt) {
        session.reconnectAttempts = 0;
        session.lastReconnectAt = 0;
        changed = true;
      }
      continue;
    }
    if (!allowReconnect || !settings.autoReconnect || (!agents && online)) continue;
    const attempts = Number(session.reconnectAttempts || 0);
    const elapsed = Date.now() - Number(session.lastReconnectAt || 0);
    if (attempts >= settings.maxReconnectAttempts) continue;
    if (elapsed < settings.reconnectEveryMinutes * 60 * 1000) continue;
    reconnectQueue.push(session.slot);
  }
  if (changed) await saveSessions(sessions);
  for (const slot of reconnectQueue) {
    try {
      await reconnectSlot(slot);
    } catch (_) {
      // The next alarm will retry within the configured attempt limit.
    }
  }
  return status;
}

chrome.runtime.onInstalled.addListener(async () => {
  const data = await chrome.storage.local.get("settings");
  if (!data.settings) await saveSettings(DEFAULTS);
  chrome.alarms.create("simorgh-health", { periodInMinutes: 1 });
  await checkHealth();
});

chrome.runtime.onStartup.addListener(() => {
  chrome.alarms.create("simorgh-health", { periodInMinutes: 1 });
  checkHealth();
});

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === "simorgh-health") checkHealth({ allowReconnect: true });
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (sender.id !== chrome.runtime.id) return false;
  (async () => {
    switch (message?.type) {
      case "GET_STATE": {
        const [settings, sessions, status] = await Promise.all([
          getSettings(),
          getSessions(),
          chrome.storage.local.get("status").then((data) => data.status || null)
        ]);
        return { settings, sessions, status };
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
          type: "PICK_ELEMENT",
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