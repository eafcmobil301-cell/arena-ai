const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];

const state = {
  file: null,
  subtitle: null,
  artifacts: [],
  currentArtifact: null,
  activeJobId: null,
  pollTimer: null,
  lastInputVoice: false,
  recognition: null,
};

const viewTitles = {
  studio: "استودیو",
  director: "ویدیوساز خودکار",
  design: "تصویر و لوگو",
  search: "جست‌وجو و موسیقی",
  motion: "موشن‌گرافیک",
  tools: "ابزارهای Agent",
  history: "تاریخچه",
};

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (char) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;",
  })[char]);
}

function faNumber(value, digits = 0) {
  return Number(value || 0).toLocaleString("fa-IR", { maximumFractionDigits: digits });
}

function formatBytes(bytes) {
  const value = Number(bytes || 0);
  if (value < 1024) return `${faNumber(value)} بایت`;
  if (value < 1024 ** 2) return `${faNumber(value / 1024, 1)} KB`;
  if (value < 1024 ** 3) return `${faNumber(value / 1024 ** 2, 1)} MB`;
  return `${faNumber(value / 1024 ** 3, 2)} GB`;
}

function formatDuration(seconds) {
  const total = Math.max(0, Math.round(Number(seconds || 0)));
  const minutes = Math.floor(total / 60);
  const rest = total % 60;
  return `${faNumber(minutes)}:${String(rest).padStart(2, "0")}`;
}

function formatDate(iso) {
  if (!iso) return "";
  try { return new Intl.DateTimeFormat("fa-IR", { dateStyle: "short", timeStyle: "short" }).format(new Date(iso)); }
  catch { return iso; }
}

async function api(path, options = {}) {
  const response = await fetch(path, options);
  let data = {};
  try { data = await response.json(); } catch { data = {}; }
  if (!response.ok) {
    const detail = typeof data.detail === "string" ? data.detail : JSON.stringify(data.detail || data);
    throw new Error(detail || `خطای HTTP ${response.status}`);
  }
  return data;
}

let toastTimer;
function toast(message, error = false) {
  const element = $("#toast");
  clearTimeout(toastTimer);
  element.textContent = message;
  element.classList.toggle("error", error);
  element.hidden = false;
  toastTimer = setTimeout(() => { element.hidden = true; }, error ? 6500 : 3800);
}

function switchView(name) {
  $$(".nav-item").forEach((button) => button.classList.toggle("active", button.dataset.view === name));
  $$(".view").forEach((view) => view.classList.toggle("active", view.id === `view-${name}`));
  $("#view-title").textContent = viewTitles[name] || "آرتا";
  if (name === "history") loadJobs();
}

function addMessage(role, text, plan = null) {
  const wrapper = document.createElement("div");
  wrapper.className = `message ${role}`;
  const avatar = document.createElement("div");
  avatar.className = "avatar";
  avatar.textContent = role === "agent" ? "A" : "شما";
  const bubble = document.createElement("div");
  bubble.className = "bubble";
  const title = document.createElement("b");
  title.textContent = role === "agent" ? "آرتا" : "دستور شما";
  const body = document.createElement("p");
  body.textContent = text;
  bubble.append(title, body);
  if (plan?.steps?.length) {
    const card = document.createElement("div");
    card.className = "plan-card";
    const heading = document.createElement("b");
    heading.textContent = `برنامهٔ اجرا · ${faNumber(plan.steps.length)} مرحله`;
    const list = document.createElement("ol");
    for (const step of plan.steps) {
      const item = document.createElement("li");
      item.textContent = `${step.label} `;
      const tool = document.createElement("span");
      tool.dir = "ltr";
      tool.style.opacity = ".55";
      tool.textContent = `[${step.tool}]`;
      item.appendChild(tool);
      list.appendChild(item);
    }
    card.append(heading, list);
    bubble.appendChild(card);
  }
  wrapper.append(avatar, bubble);
  $("#messages").appendChild(wrapper);
  $("#messages").scrollTop = $("#messages").scrollHeight;
}

function updateAttachment() {
  const row = $("#attachment-row");
  row.hidden = !(state.file || state.subtitle);
  if (state.file) {
    $("#attachment-name").textContent = state.file.name;
    const media = state.file.media || {};
    const facts = [state.file.kind, formatBytes(state.file.size_bytes)];
    if (media.duration) facts.push(formatDuration(media.duration));
    if (media.width) facts.push(`${media.width}×${media.height}`);
    $("#attachment-meta").textContent = facts.join(" · ");
    $(".attachment:not(.subtitle-attachment)").hidden = false;
  } else {
    $(".attachment:not(.subtitle-attachment)").hidden = true;
  }
  $("#subtitle-attachment").hidden = !state.subtitle;
  if (state.subtitle) $("#subtitle-name").textContent = state.subtitle.name;
}

async function uploadFile(file) {
  if (!file) return;
  const data = new FormData();
  data.append("file", file);
  toast(`در حال آپلود ${file.name}…`);
  try {
    const result = await api("/api/upload", { method: "POST", body: data });
    if (result.file.kind === "subtitle") {
      state.subtitle = result.file;
      toast("فایل زیرنویس آمادهٔ اتصال است.");
    } else {
      state.file = result.file;
      state.artifacts = [];
      state.currentArtifact = null;
      renderMedia(result.file, "پیش‌نمایش ورودی");
      toast("فایل آپلود شد؛ حالا دستور ویرایش را بنویس.");
    }
    updateAttachment();
  } catch (error) {
    toast(error.message, true);
  }
}

function renderMedia(file, caption = "پیش‌نمایش خروجی") {
  if (!file) return;
  state.currentArtifact = file;
  $("#empty-preview").hidden = true;
  const video = $("#video-preview");
  const audio = $("#audio-preview");
  const image = $("#image-preview");
  video.hidden = true;
  audio.hidden = true;
  image.hidden = true;
  video.pause();
  audio.pause();
  if (file.kind === "video") {
    video.src = `${file.url}?v=${Date.now()}`;
    video.hidden = false;
  } else if (file.kind === "audio") {
    audio.src = `${file.url}?v=${Date.now()}`;
    audio.hidden = false;
  } else {
    image.src = `${file.url}?v=${Date.now()}`;
    image.hidden = false;
  }
  $("#preview-caption").textContent = caption;
  $("#preview-actions").hidden = false;
  $("#download-button").href = file.url;
  $("#download-button").setAttribute("download", file.name || "arta-output");
  $("#plan-button").hidden = true;
  const media = file.media || {};
  const facts = [];
  if (media.duration) facts.push(`DURATION ${formatDuration(media.duration)}`);
  if (media.width) facts.push(`${media.width} × ${media.height}`);
  if (media.video_codec) facts.push(String(media.video_codec).toUpperCase());
  if (media.has_audio) facts.push("AUDIO");
  facts.push(formatBytes(file.size_bytes));
  $("#media-facts").innerHTML = facts.map((fact) => `<span class="fact">${escapeHtml(fact)}</span>`).join("");
  $$(".artifact-button").forEach((button) => button.classList.toggle("active", button.dataset.id === file.id));
}

function renderArtifacts(artifacts, primary) {
  state.artifacts = artifacts || [];
  const container = $("#artifacts");
  container.innerHTML = "";
  for (const artifact of state.artifacts) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "artifact-button";
    button.dataset.id = artifact.id;
    const label = artifact.kind === "video" ? "ویدیو" : artifact.kind === "audio" ? "صدا" : artifact.name.endsWith(".gif") ? "GIF" : "تصویر";
    button.textContent = `${label} · ${formatBytes(artifact.size_bytes)}`;
    button.addEventListener("click", () => renderMedia(artifact, `خروجی ${label}`));
    container.appendChild(button);
  }
  renderMedia(primary || state.artifacts[0], "خروجی Agent");
}

function updateJob(job) {
  const card = $("#job-card");
  card.hidden = false;
  $("#job-title").textContent = job.title || "در حال اجرا";
  $("#job-message").textContent = job.error || job.message || "";
  $("#job-percent").textContent = `${faNumber((job.progress || 0) * 100)}٪`;
  $("#job-progress").style.width = `${Math.round((job.progress || 0) * 100)}%`;
  const log = $("#job-log");
  log.innerHTML = "";
  for (const entry of job.logs || []) {
    const item = document.createElement("li");
    item.textContent = entry.message;
    log.appendChild(item);
  }
  log.scrollTop = log.scrollHeight;
  if (job.status === "failed") {
    $("#job-progress").style.background = "var(--danger)";
  } else {
    $("#job-progress").style.background = "";
  }
}

function stopPolling() {
  if (state.pollTimer) clearInterval(state.pollTimer);
  state.pollTimer = null;
}

function startJob(job) {
  stopPolling();
  state.activeJobId = job.id;
  updateJob(job);
  const poll = async () => {
    try {
      const { job: current } = await api(`/api/jobs/${job.id}`);
      updateJob(current);
      if (current.status === "completed") {
        stopPolling();
        if (current.kind === "github") {
          const repo = current.result?.repo;
          const text = repo
            ? `${current.result.summary}\n${repo.file_count} فایل · Python: ${repo.markers.python ? "بله" : "خیر"} · Node: ${repo.markers.node ? "بله" : "خیر"}\nاجرا/نصب خودکار: غیرفعال`
            : current.result?.summary || "انجام شد.";
          addMessage("agent", text);
          renderRepoResult(repo);
        } else if (current.kind === "search") {
          const result = current.result || {};
          renderSearchResults(result);
          const top = (result.results || []).slice(0, 3).map((item) => `• ${item.title}`).join("\n");
          addMessage("agent", `${result.summary || "جست‌وجو انجام شد"}${top ? `\n${top}` : ""}${result.note ? `\n${result.note}` : ""}`);
        } else {
          if (current.result?.artifacts?.length) {
            renderArtifacts(current.result.artifacts, current.result.primary);
            if (current.result.plan_url) {
              $("#plan-button").hidden = false;
              $("#plan-button").href = current.result.plan_url;
            }
          }
          if (current.kind === "listen" && current.result?.analysis) {
            const a = current.result.analysis;
            addMessage("agent", `${current.result.summary}\nBPM: ${a.bpm || "نامشخص"} · بلندی: ${a.loudness_db} dBFS · سکوت: ${faNumber(a.silence_ratio * 100)}٪\nشکل موج در پیش‌نمایش باز شد.`);
          } else if (current.kind === "director" && current.result?.storyboard) {
            addMessage("agent", `${current.result.summary}\n${current.result.storyboard.map((scene, index) => `${faNumber(index + 1)}. ${scene.title}`).join("\n")}`);
          } else {
            addMessage("agent", `${current.result?.summary || "خروجی آماده شد"}؛ پیش‌نمایش و دانلود فعال است.`);
          }
        }
        toast("عملیات با موفقیت انجام شد.");
        if (state.lastInputVoice) speak("عملیات انجام شد. خروجی آماده است.");
      } else if (current.status === "failed") {
        stopPolling();
        addMessage("agent", `اجرا ناموفق بود:\n${current.error || current.message}`);
        toast("ابزار در اجرا با خطا متوقف شد.", true);
      }
    } catch (error) {
      stopPolling();
      toast(error.message, true);
    }
  };
  poll();
  state.pollTimer = setInterval(poll, 1100);
}

async function submitCommand(message) {
  if (!message.trim()) return;
  addMessage("user", message);
  const input = $("#command-input");
  input.value = "";
  input.style.height = "auto";
  $("#send-button").disabled = true;
  try {
    const result = await api("/api/agent/command", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        message,
        file_id: state.file?.id || null,
        subtitle_file_id: state.subtitle?.id || null,
      }),
    });
    addMessage("agent", result.reply, result.plan);
    if (result.job) startJob(result.job);
    if (result.plan?.intent === "needs_media") $("#upload-zone").classList.add("dragging");
    else $("#upload-zone").classList.remove("dragging");
    if (state.lastInputVoice) speak(result.reply);
  } catch (error) {
    addMessage("agent", `خطا: ${error.message}`);
    toast(error.message, true);
  } finally {
    $("#send-button").disabled = false;
    state.lastInputVoice = false;
    input.focus();
  }
}

function speak(text) {
  if (!("speechSynthesis" in window)) return;
  window.speechSynthesis.cancel();
  const utterance = new SpeechSynthesisUtterance(String(text).replace(/https?:\S+/g, "").slice(0, 450));
  utterance.lang = "fa-IR";
  utterance.rate = 1.03;
  const voice = window.speechSynthesis.getVoices().find((item) => item.lang.toLowerCase().startsWith("fa"));
  if (voice) utterance.voice = voice;
  window.speechSynthesis.speak(utterance);
}

function setupSpeech() {
  const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  const button = $("#mic-button");
  if (!SpeechRecognition) {
    button.title = "مرورگر از Web Speech API پشتیبانی نمی‌کند؛ از Chrome/Edge استفاده کن";
    button.addEventListener("click", () => toast("برای دستور صوتی از Chrome یا Edge استفاده کن.", true));
    return;
  }
  const recognition = new SpeechRecognition();
  recognition.lang = "fa-IR";
  recognition.interimResults = true;
  recognition.continuous = false;
  let finalText = "";
  recognition.onstart = () => {
    finalText = "";
    button.classList.add("recording");
    button.textContent = "■";
    toast("در حال شنیدن… فارسی صحبت کن.");
  };
  recognition.onresult = (event) => {
    let interim = "";
    for (let index = event.resultIndex; index < event.results.length; index += 1) {
      const text = event.results[index][0].transcript;
      if (event.results[index].isFinal) finalText += text;
      else interim += text;
    }
    $("#command-input").value = (finalText || interim).trim();
  };
  recognition.onerror = (event) => {
    const message = event.error === "not-allowed" ? "دسترسی میکروفون داده نشد." : `خطای تشخیص گفتار: ${event.error}`;
    toast(message, true);
  };
  recognition.onend = () => {
    button.classList.remove("recording");
    button.textContent = "●";
    const text = finalText.trim();
    if (text) {
      state.lastInputVoice = true;
      submitCommand(text);
    }
  };
  button.addEventListener("click", () => {
    if (button.classList.contains("recording")) recognition.stop();
    else {
      try { recognition.start(); } catch { /* already started */ }
    }
  });
  state.recognition = recognition;
}

async function loadHealth() {
  try {
    const health = await api("/api/health");
    $("#engine-status").textContent = `FFmpeg · v${health.version}`;
    $("#server-pill").classList.remove("offline");
    $("#server-pill").innerHTML = "<span></span> آنلاین";
  } catch {
    $("#engine-status").textContent = "سرور در دسترس نیست";
    $("#server-pill").classList.add("offline");
    $("#server-pill").innerHTML = "<span></span> آفلاین";
  }
}

async function loadTools() {
  try {
    const { tools } = await api("/api/tools");
    const icons = { Agent: "AI", Video: "V", Audio: "A", Motion: "M", Voice: "◉", Code: "</>", "3D": "3D" };
    $("#tools-grid").innerHTML = tools.map((tool) => `
      <article class="tool-card">
        <div class="tool-card-top"><span class="tool-icon">${escapeHtml(icons[tool.category] || "T")}</span><span class="status ${escapeHtml(tool.status)}">${escapeHtml(tool.status)}</span></div>
        <h3>${escapeHtml(tool.name)}</h3><small>${escapeHtml(tool.category)} / ${escapeHtml(tool.id)}</small>
        <p>${escapeHtml(tool.description)}</p>
      </article>`).join("");
  } catch (error) {
    $("#tools-grid").innerHTML = `<p>${escapeHtml(error.message)}</p>`;
  }
}

function renderSearchResults(result) {
  const container = $("#search-results");
  const items = result.results || [];
  $("#search-provider").textContent = String(result.provider || "local").toUpperCase();
  if (result.note) $("#search-provider-note").textContent = result.note;
  if (!items.length) {
    container.innerHTML = `<div class="empty-jobs">${escapeHtml(result.note || result.error || "نتیجه‌ای پیدا نشد.")}</div>`;
    return;
  }
  container.innerHTML = "";
  for (const item of items) {
    const card = document.createElement("article");
    card.className = "search-result";
    const top = document.createElement("div");
    top.className = "search-result-top";
    const heading = document.createElement("h3");
    if (item.url) {
      const link = document.createElement("a");
      link.href = item.url;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      link.textContent = item.title || "بدون عنوان";
      heading.appendChild(link);
    } else {
      heading.textContent = item.title || "بدون عنوان";
    }
    const source = document.createElement("span");
    source.className = "source";
    source.textContent = item.source || result.provider || "local";
    top.append(heading, source);
    const snippet = document.createElement("p");
    snippet.textContent = item.snippet || [item.artist, item.mood, item.bpm ? `${item.bpm} BPM` : "", item.license].filter(Boolean).join(" · ");
    card.append(top, snippet);
    if (item.kind === "music" || item.audio_url) {
      if (item.url && item.local !== false) {
        const audio = document.createElement("audio");
        audio.controls = true;
        audio.preload = "none";
        audio.src = item.url;
        card.appendChild(audio);
      }
      const actions = document.createElement("div");
      actions.className = "result-actions";
      const add = document.createElement("button");
      add.type = "button";
      add.className = "button small primary";
      add.textContent = state.file?.kind === "video" ? "افزودن به ویدیو" : "اول یک ویدیو انتخاب کن";
      add.disabled = state.file?.kind !== "video";
      if (item.audio_url && item.local !== true) {
        add.addEventListener("click", () => addOnlineMusic(item.audio_url, item.title || result.query));
      } else {
        add.addEventListener("click", () => addMusicToVideo(item.id, item.title || result.query));
      }
      actions.appendChild(add);
      if (item.license) {
        const license = document.createElement("small");
        license.style.color = "var(--muted)";
        license.textContent = `license: ${item.license}`;
        actions.appendChild(license);
      }
      card.appendChild(actions);
    }
    container.appendChild(card);
  }
}

async function addMusicToVideo(musicId, query) {
  if (!state.file || state.file.kind !== "video") {
    toast("اول یک ویدیو آپلود یا انتخاب کن.", true);
    return;
  }
  try {
    const result = await api("/api/music/add", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ file_id: state.file.id, query, music_id: musicId || null }),
    });
    switchView("studio");
    addMessage("user", `موسیقی «${query}» را به ویدیو اضافه کن.`);
    addMessage("agent", result.reply);
    startJob(result.job);
  } catch (error) {
    toast(error.message, true);
  }
}

async function addOnlineMusic(url, title) {
  if (!state.file || state.file.kind !== "video") {
    toast("اول یک ویدیو آپلود یا انتخاب کن.", true);
    return;
  }
  try {
    const result = await api("/api/music/import-url", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ file_id: state.file.id, url, title: title || "Online audio" }),
    });
    switchView("studio");
    addMessage("user", `این موسیقی را از منبع آنلاین به ویدیو اضافه کن: ${title || url}`);
    addMessage("agent", result.reply);
    startJob(result.job);
  } catch (error) {
    toast(error.message, true);
  }
}

async function loadSearchStatus() {
  try {
    const status = await api("/api/search/status");
    $("#search-provider").textContent = String(status.provider || "local").toUpperCase();
    $("#search-provider-note").textContent = status.note || "جست‌وجوی وب پیکربندی شده است.";
  } catch {
    $("#search-provider-note").textContent = "وضعیت موتور جست‌وجو قابل خواندن نیست.";
  }
}

async function loadMusicCatalog() {
  try {
    const { tracks } = await api("/api/music/catalog");
    const container = $("#music-list");
    container.innerHTML = "";
    for (const track of tracks) {
      const card = document.createElement("article");
      card.className = "music-card";
      card.innerHTML = `<div class="music-card-head"><span class="music-cover">♫</span><div><h3>${escapeHtml(track.title)}</h3><small>${escapeHtml(track.mood)} · ${faNumber(track.bpm)} BPM · ${faNumber(track.duration)} ثانیه</small></div></div>`;
      if (track.url) {
        const audio = document.createElement("audio");
        audio.controls = true;
        audio.preload = "none";
        audio.src = track.url;
        card.appendChild(audio);
      }
      const button = document.createElement("button");
      button.type = "button";
      button.className = "button small";
      button.textContent = "افزودن به ویدیوی انتخاب‌شده";
      button.addEventListener("click", () => addMusicToVideo(track.id, track.title));
      card.appendChild(button);
      container.appendChild(card);
    }
  } catch (error) {
    $("#music-list").innerHTML = `<div class="empty-jobs">${escapeHtml(error.message)}</div>`;
  }
}

function renderRepoResult(repo) {
  const box = $("#repo-result");
  if (!repo) return;
  box.hidden = false;
  box.textContent = `${repo.url}\nfiles: ${repo.file_count} | python: ${repo.markers.python} | node: ${repo.markers.node}\nexecution: ${repo.execution}\n\n${repo.files.slice(0, 35).join("\n")}`;
}

async function loadJobs() {
  try {
    const { jobs } = await api("/api/jobs");
    const container = $("#jobs-list");
    if (!jobs.length) {
      container.innerHTML = '<div class="empty-jobs">هنوز هیچ اجرایی ثبت نشده است.</div>';
      return;
    }
    container.innerHTML = "";
    for (const job of jobs) {
      const row = document.createElement("div");
      row.className = "job-row";
      const info = document.createElement("div");
      const title = document.createElement("b");
      title.textContent = job.title;
      const meta = document.createElement("small");
      meta.textContent = `${job.id} · ${formatDate(job.created_at)}`;
      info.append(title, meta);
      const status = document.createElement("span");
      const labels = { queued: "در صف", running: "در حال اجرا", completed: "تکمیل", failed: "خطا" };
      status.className = `job-status ${job.status}`;
      status.textContent = labels[job.status] || job.status;
      row.append(info, status);
      if (job.result?.primary) {
        const open = document.createElement("button");
        open.className = "button small ghost";
        open.type = "button";
        open.textContent = "مشاهده";
        open.addEventListener("click", () => {
          switchView("studio");
          renderArtifacts(job.result.artifacts, job.result.primary);
          if (job.result.plan_url) {
            $("#plan-button").hidden = false;
            $("#plan-button").href = job.result.plan_url;
          }
        });
        row.appendChild(open);
      }
      container.appendChild(row);
    }
  } catch (error) {
    $("#jobs-list").innerHTML = `<div class="empty-jobs">${escapeHtml(error.message)}</div>`;
  }
}

$$(".nav-item").forEach((button) => button.addEventListener("click", () => {
  switchView(button.dataset.view);
  if (button.dataset.view === "search") {
    loadSearchStatus();
    loadMusicCatalog();
  }
}));
$$("[data-prompt]").forEach((button) => button.addEventListener("click", () => {
  $("#command-input").value = button.dataset.prompt;
  $("#command-input").focus();
}));

const uploadZone = $("#upload-zone");
const fileInput = $("#file-input");
uploadZone.addEventListener("click", () => fileInput.click());
uploadZone.addEventListener("keydown", (event) => { if (event.key === "Enter" || event.key === " ") fileInput.click(); });
uploadZone.setAttribute("tabindex", "0");
fileInput.addEventListener("change", async () => {
  for (const file of [...fileInput.files]) await uploadFile(file);
  fileInput.value = "";
});
["dragenter", "dragover"].forEach((name) => uploadZone.addEventListener(name, (event) => {
  event.preventDefault();
  uploadZone.classList.add("dragging");
}));
["dragleave", "drop"].forEach((name) => uploadZone.addEventListener(name, (event) => {
  event.preventDefault();
  uploadZone.classList.remove("dragging");
}));
uploadZone.addEventListener("drop", async (event) => {
  for (const file of [...event.dataTransfer.files]) await uploadFile(file);
});

$("#remove-attachment").addEventListener("click", () => {
  state.file = null;
  state.artifacts = [];
  updateAttachment();
});
$("#remove-subtitle").addEventListener("click", () => {
  state.subtitle = null;
  updateAttachment();
});

$("#command-form").addEventListener("submit", (event) => {
  event.preventDefault();
  submitCommand($("#command-input").value);
});
$("#command-input").addEventListener("keydown", (event) => {
  if (event.key === "Enter" && !event.shiftKey) {
    event.preventDefault();
    $("#command-form").requestSubmit();
  }
});
$("#command-input").addEventListener("input", (event) => {
  event.target.style.height = "auto";
  event.target.style.height = `${Math.min(event.target.scrollHeight, 120)}px`;
});

$("#demo-button").addEventListener("click", async () => {
  const button = $("#demo-button");
  button.disabled = true;
  try {
    const result = await api("/api/demo", { method: "POST" });
    switchView("studio");
    addMessage("user", "یک ویدیوی آزمایشی برای تست بساز.");
    addMessage("agent", result.reply);
    startJob(result.job);
  } catch (error) {
    toast(error.message, true);
  } finally {
    button.disabled = false;
  }
});

$$("[data-director-prompt]").forEach((button) => button.addEventListener("click", () => {
  $("#director-prompt").value = button.dataset.directorPrompt;
  $("#director-prompt").focus();
}));

$("#director-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const button = $("button[type='submit']", event.target);
  button.disabled = true;
  const payload = {
    prompt: $("#director-prompt").value,
    aspect: $("#director-aspect").value,
    total_duration: $("#director-duration").value ? Number($("#director-duration").value) : null,
    sound: $("#director-sound").checked,
  };
  try {
    const result = await api("/api/director", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    switchView("studio");
    addMessage("user", payload.prompt);
    addMessage("agent", result.reply);
    startJob(result.job);
  } catch (error) {
    toast(error.message, true);
  } finally {
    button.disabled = false;
  }
});

$("#image-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const button = $("button[type='submit']", event.target);
  button.disabled = true;
  const payload = {
    prompt: $("#image-prompt").value,
    aspect: $("#image-aspect").value,
    style: $("#image-style").value,
    palette: $("#image-palette").value,
    count: 2,
  };
  try {
    const result = await api("/api/image/generate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    switchView("studio");
    addMessage("user", `تصویر بساز: ${payload.prompt}`);
    addMessage("agent", result.reply);
    startJob(result.job);
  } catch (error) {
    toast(error.message, true);
  } finally {
    button.disabled = false;
  }
});

$("#logo-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const button = $("button[type='submit']", event.target);
  button.disabled = true;
  const payload = {
    name: $("#logo-name").value,
    slogan: $("#logo-slogan").value,
    palette: $("#logo-palette").value,
    symbol: $("#logo-symbol").value,
  };
  try {
    const result = await api("/api/logo/generate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    switchView("studio");
    addMessage("user", `برای «${payload.name}» لوگو بساز.`);
    addMessage("agent", result.reply);
    startJob(result.job);
  } catch (error) {
    toast(error.message, true);
  } finally {
    button.disabled = false;
  }
});

["#logo-name", "#logo-slogan"].forEach((selector) => $(selector).addEventListener("input", () => {
  $("#logo-live-name").textContent = $("#logo-name").value || "آرتا";
  $("#logo-live-slogan").textContent = $("#logo-slogan").value;
}));

$("#search-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const button = $("button[type='submit']", event.target);
  button.disabled = true;
  $("#search-results").innerHTML = '<div class="empty-jobs">در حال جست‌وجو…</div>';
  try {
    const result = await api("/api/search", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ query: $("#search-query").value, type: $("#search-type").value }),
    });
    const timer = setInterval(async () => {
      try {
        const { job } = await api(`/api/jobs/${result.job.id}`);
        if (job.status === "completed") {
          clearInterval(timer);
          renderSearchResults(job.result);
          button.disabled = false;
        } else if (job.status === "failed") {
          clearInterval(timer);
          $("#search-results").innerHTML = `<div class="empty-jobs">${escapeHtml(job.error || "جست‌وجو ناموفق بود.")}</div>`;
          button.disabled = false;
        }
      } catch (error) {
        clearInterval(timer);
        $("#search-results").innerHTML = `<div class="empty-jobs">${escapeHtml(error.message)}</div>`;
        button.disabled = false;
      }
    }, 900);
  } catch (error) {
    $("#search-results").innerHTML = `<div class="empty-jobs">${escapeHtml(error.message)}</div>`;
    button.disabled = false;
  }
});
$("#refresh-music").addEventListener("click", loadMusicCatalog);

$("#motion-duration").addEventListener("input", (event) => {
  $("#duration-output").textContent = `${faNumber(event.target.value)} ثانیه`;
});
$("#motion-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const button = $("button[type='submit']", event.target);
  button.disabled = true;
  const payload = {
    title: $("#motion-title").value,
    subtitle: $("#motion-subtitle").value,
    aspect: $("#motion-aspect").value,
    duration: Number($("#motion-duration").value),
    palette: $("input[name='palette']:checked").value,
    sound: $("#motion-sound").checked,
  };
  try {
    const result = await api("/api/motion", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    switchView("studio");
    addMessage("user", `موشن «${payload.title}» را با نسبت ${payload.aspect} بساز.`);
    addMessage("agent", result.reply);
    startJob(result.job);
  } catch (error) {
    toast(error.message, true);
  } finally {
    button.disabled = false;
  }
});

$("#github-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const button = $("button[type='submit']", event.target);
  button.disabled = true;
  $("#repo-result").hidden = false;
  $("#repo-result").textContent = "در حال دریافت مخزن…";
  try {
    const result = await api("/api/github/import", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ url: $("#github-url").value }),
    });
    const timer = setInterval(async () => {
      try {
        const { job } = await api(`/api/jobs/${result.job.id}`);
        if (job.status === "completed") {
          clearInterval(timer);
          renderRepoResult(job.result.repo);
          button.disabled = false;
          toast("مخزن دریافت و بررسی شد؛ هیچ کدی اجرا نشد.");
        } else if (job.status === "failed") {
          clearInterval(timer);
          $("#repo-result").textContent = job.error || "دریافت ناموفق بود.";
          button.disabled = false;
        }
      } catch (error) {
        clearInterval(timer);
        $("#repo-result").textContent = error.message;
        button.disabled = false;
      }
    }, 1200);
  } catch (error) {
    $("#repo-result").textContent = error.message;
    button.disabled = false;
  }
});
$("#refresh-jobs").addEventListener("click", loadJobs);

async function loadLatestFile() {
  if (state.file) return;
  try {
    const { files } = await api("/api/files?limit=20");
    const candidate = files.find((file) => file.kind === "video" || file.kind === "image");
    if (!candidate) return;
    state.file = candidate;
    updateAttachment();
    renderMedia(candidate, candidate.source === "demo" ? "ویدیوی آزمایشی آمادهٔ تست" : "آخرین فایل رسانه");
  } catch {
    // Health check surfaces connection problems.
  }
}

loadHealth();
loadTools();
loadLatestFile();
loadSearchStatus();
loadMusicCatalog();
setupSpeech();
setInterval(loadHealth, 30000);
