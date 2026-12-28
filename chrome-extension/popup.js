const $ = (id) => document.getElementById(id);
let currentState = null;

function call(type, payload = {}) {
  return new Promise((resolve, reject) => {
    chrome.runtime.sendMessage({ type, ...payload }, (response) => {
      if (chrome.runtime.lastError) {
        reject(new Error(chrome.runtime.lastError.message));
        return;
      }
      if (response?.error) {
        reject(new Error(response.error));
        return;
      }
      resolve(response || {});
    });
  });
}

function showMessage(text, error = true) {
  $("message").style.color = error ? "#a1261b" : "#188038";
  $("message").textContent = text || "";
}

function render(state) {
  currentState = state;
  const health = $("health");
  health.className = "badge";
  const agentStates = Object.values(state.status?.agents || {});
  if (agentStates.length) {
    const onlineCount = agentStates.filter((agent) => agent.online).length;
    health.textContent = `${onlineCount}/${agentStates.length} Worker آنلاین`;
    health.classList.add(onlineCount ? "online" : "offline");
  } else if (state.status?.online === true) {
    health.textContent = "سیمرغ آنلاین";
    health.classList.add("online");
  } else if (state.status?.online === false) {
    health.textContent = "سیمرغ آفلاین";
    health.classList.add("offline");
  } else {
    health.textContent = "نامشخص";
  }
  $("auto").checked = Boolean(state.settings.autoReconnect);
  for (const kind of ["newChat", "input", "send"]) {
    $(`pick-${kind}`).textContent = state.settings.selectors[kind] ? "✓" : "○";
  }
  const list = $("sessions");
  list.textContent = "";
  const sessions = Object.values(state.sessions || {}).sort((a, b) => a.slot - b.slot);
  if (!sessions.length) {
    list.textContent = "هنوز Workerی ساخته نشده است.";
    return;
  }
  for (const session of sessions) {
    const row = document.createElement("div");
    row.className = "session";
    const copy = document.createElement("div");
    const title = document.createElement("b");
    const live = state.status?.agents?.[session.agentId];
    const liveLabel = live ? (live.online ? "آنلاین" : "آفلاین") : "وضعیت نامشخص";
    title.textContent = `slot ${String(session.slot).padStart(2, "0")} · ${liveLabel}`;
    const agent = document.createElement("small");
    agent.textContent = session.agentId;
    copy.append(title, agent);
    const button = document.createElement("button");
    button.textContent = "وصل شو";
    button.addEventListener("click", () => reconnect(session.slot));
    row.append(copy, button);
    list.appendChild(row);
  }
}

async function refresh() {
  const state = await call("GET_STATE");
  render(state);
}

async function start() {
  const slot = Number($("slot").value);
  $("start").disabled = true;
  showMessage("در حال ساخت گفتگو و ارسال دستور اتصال…", false);
  try {
    await call("START_SLOT", { slot });
    showMessage("دستور اتصال ارسال شد. وضعیت را در پنل مدیریت سیمرغ بررسی کن.", false);
    await refresh();
  } catch (error) {
    showMessage(error.message);
  } finally {
    $("start").disabled = false;
  }
}

async function reconnect(slot) {
  showMessage("در حال ارسال پیام وصل‌شدن…", false);
  try {
    await call("RECONNECT_SLOT", { slot: Number(slot) });
    showMessage("پیام وصل‌شدن ارسال شد.", false);
    await refresh();
  } catch (error) {
    showMessage(error.message);
  }
}

for (const button of document.querySelectorAll("[data-pick]")) {
  button.addEventListener("click", async () => {
    const kind = button.dataset.pick;
    showMessage("حالا در صفحهٔ Arena روی عنصر موردنظر کلیک کن؛ Esc برای لغو.", false);
    try {
      await call("BEGIN_PICK", { kind });
      showMessage("عنصر معرفی شد.", false);
      await refresh();
    } catch (error) {
      showMessage(error.message);
    }
  });
}

$("start").addEventListener("click", start);
$("reconnect").addEventListener("click", () => reconnect($("slot").value));
$("refresh").addEventListener("click", async () => {
  try {
    await call("CHECK_HEALTH");
    await refresh();
  } catch (error) {
    showMessage(error.message);
  }
});
$("auto").addEventListener("change", async (event) => {
  if (!currentState) return;
  try {
    await call("SAVE_SETTINGS", {
      settings: { ...currentState.settings, autoReconnect: event.target.checked }
    });
    showMessage("تنظیم ذخیره شد.", false);
    await refresh();
  } catch (error) {
    showMessage(error.message);
  }
});

refresh().catch((error) => showMessage(error.message));