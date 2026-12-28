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

  const relay = state.relay || {};
  const relayState = relay.state || {};
  $("relay-worker").value = relay.worker || "phone-1";
  let relayText = relay.configured ? "کلید ذخیره شده" : "کلید هنوز وارد نشده";
  if (relayState.active?.length) relayText += ` · در حال اجرا: ${relayState.active.length}`;
  if (relayState.lastJob) relayText += ` · آخرین: ${relayState.lastJob.status}`;
  if (relayState.lastError) relayText += ` · خطا: ${relayState.lastError}`;
  $("relay-status").textContent = `وضعیت صف: ${relayText}`;

  const fleet = state.fleet;
  $("fleet-start").disabled = Boolean(fleet?.running);
  $("fleet-stop").disabled = !fleet?.running;
  $("fleet-start").textContent = fleet?.running ? "در حال اتصال…" : "اتصال ۳۰ Agent";
  if (fleet?.running) {
    const current = fleet.currentSlot ? ` · slot ${String(fleet.currentSlot).padStart(2, "0")}` : "";
    $("fleet-progress").textContent = `پیشرفت ${fleet.processed || 0}/${fleet.total}${current}`;
  } else if (fleet?.finishedAt) {
    $("fleet-progress").textContent = `پایان مرحلهٔ اتصال: ${fleet.processed || 0}/${fleet.total}`;
  } else {
    $("fleet-progress").textContent = "آمادهٔ شروع";
  }
  const errors = (fleet?.errors || []).slice(-3);
  $("fleet-errors").textContent = errors
    .map((item) => `slot ${String(item.slot).padStart(2, "0")}: ${item.error}`)
    .join("\n");
  $("bridge-status").textContent = state.command
    ? `پل فرمان: ${state.command.action} · ${state.command.status || "ثبت شد"}`
    : "پل فرمان: فعال";

  const broadcast = state.broadcast;
  $("broadcast").disabled = Boolean(broadcast?.running);
  $("broadcast").textContent = broadcast?.running ? "در حال ارسال فرمان…" : "ارسال به همه";
  $("broadcast-progress").textContent = broadcast
    ? `ارسال ${broadcast.sent || 0} از ${broadcast.total || 0}${broadcast.failed?.length ? ` · خطا ${broadcast.failed.length}` : ""}`
    : "";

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
    const deliveryLabel = session.status === "error"
      ? " · خطا در ارسال"
      : session.delivery === "agent_observed"
        ? " · دستور در گفتگو"
        : session.status === "sent" || session.status === "running"
          ? " · فقط ارسال"
          : "";
    title.textContent = `slot ${String(session.slot).padStart(2, "0")} · ${liveLabel}${deliveryLabel}`;
    const agent = document.createElement("small");
    agent.textContent = session.agentId;
    copy.append(title, agent);
    if (session.lastError) {
      const error = document.createElement("small");
      error.className = "session-error";
      error.textContent = session.lastError;
      copy.appendChild(error);
    }
    const button = document.createElement("button");
    button.textContent = session.status === "error" ? "تلاش دوباره" : "وصل شو";
    button.addEventListener("click", () => reconnect(session.slot));
    row.append(copy, button);
    list.appendChild(row);
  }
}

async function refresh() {
  const state = await call("GET_STATE");
  render(state);
}

async function startFleet() {
  $("fleet-start").disabled = true;
  showMessage("Fleet شروع شد؛ گفتگوها و دستورها پشت‌سرهم ساخته می‌شوند.", false);
  try {
    await call("START_FLEET");
    await refresh();
  } catch (error) {
    showMessage(error.message);
  }
}

async function stopFleet() {
  try {
    await call("STOP_FLEET");
    showMessage("Fleet متوقف شد.", false);
    await refresh();
  } catch (error) {
    showMessage(error.message);
  }
}

async function broadcast() {
  const text = $("broadcast-text").value;
  $("broadcast").disabled = true;
  try {
    await call("BROADCAST", { text });
    showMessage("فرمان گروهی در حال ارسال است.", false);
    await refresh();
  } catch (error) {
    showMessage(error.message);
  }
}

async function start() {
  const slot = Number($("slot").value);
  $("start").disabled = true;
  showMessage("در حال ساخت گفتگو و ارسال دستور اتصال…", false);
  try {
    await call("START_SLOT", { slot });
    showMessage("دستور اتصال ارسال شد.", false);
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

$("fleet-start").addEventListener("click", startFleet);
$("fleet-stop").addEventListener("click", stopFleet);
$("broadcast").addEventListener("click", broadcast);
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
$("relay-save").addEventListener("click", async () => {
  try {
    await call("SAVE_RELAY_CONFIG", {
      config: { key: $("relay-key").value, worker: $("relay-worker").value }
    });
    $("relay-key").value = "";
    await call("RELAY_TICK");
    showMessage("صف پیام سیمرغ فعال شد.", false);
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
setInterval(() => {
  refresh().catch(() => {});
}, 2000);