const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];

const state = {
  file: null,
  subtitle: null,
  artifacts: [],
  currentArtifact: null,
  activeJobId: null,
  pollTimer: null,
  executionCards: {},
  lastInputVoice: false,
  recognition: null,
  tools: [],
};

const viewTitles = {
  studio: "میز کار Agent",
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
  } else if (file.kind === "image") {
    image.src = `${file.url}?v=${Date.now()}`;
    image.hidden = false;
  } else {
    $("#empty-preview").hidden = false;
    $("#empty-preview b").textContent = file.kind === "archive" ? "بستهٔ ZIP آماده است" : "فایل آمادهٔ دانلود است";
    $("#empty-preview p").textContent = file.name || "خروجی فایل";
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
    const label = artifact.kind === "video"
      ? "ویدیو"
      : artifact.kind === "audio"
        ? "صدا"
        : artifact.kind === "archive"
          ? "ZIP"
          : artifact.kind === "subtitle"
            ? "زیرنویس"
            : artifact.name.endsWith(".gif")
              ? "GIF"
              : "تصویر";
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

function startJob(job, plan = null) {
  stopPolling();
  state.activeJobId = job.id;
  updateJob(job);
  createExecutionCard(job, plan);
  const poll = async () => {
    try {
      const { job: current } = await api(`/api/jobs/${job.id}`);
      updateJob(current);
      updateExecutionCard(current);
      if (current.status === "completed") {
        stopPolling();
        const result = current.result || {};
        if (current.kind === "search") renderSearchResults(result);
        if (current.kind === "github") renderRepoResult(result.repo);
        if (result.artifacts?.length) {
          renderArtifacts(result.artifacts, result.primary);
          if (result.plan_url) {
            $("#plan-button").hidden = false;
            $("#plan-button").href = result.plan_url;
          }
        }
        toast("عملیات با موفقیت انجام شد.");
        if (state.lastInputVoice) speak(result.summary || "عملیات انجام شد. خروجی آماده است.");
      } else if (current.status === "failed") {
        stopPolling();
        toast("ابزار در اجرا با خطا متوقف شد.", true);
      }
    } catch (error) {
      stopPolling();
      toast(error.message, true);
    }
  };
  poll();
  state.pollTimer = setInterval(poll, 900);
}

function createExecutionCard(job, plan) {
  if (state.executionCards[job.id]) return;
  const wrapper = document.createElement("div");
  wrapper.className = "message agent execution-message";
  wrapper.dataset.executionJob = job.id;
  const avatar = document.createElement("div");
  avatar.className = "avatar";
  avatar.textContent = "A";
  const bubble = document.createElement("div");
  bubble.className = "bubble execution-bubble";
  const head = document.createElement("div");
  head.className = "execution-head";
  const title = document.createElement("b");
  title.textContent = "آرتا · اجرای خودکار";
  const status = document.createElement("span");
  status.className = "execution-status running";
  status.textContent = "در حال اجرا";
  head.append(title, status);
  const subtitle = document.createElement("p");
  subtitle.className = "execution-subtitle";
  subtitle.textContent = job.title || "در حال انجام کار";
  const steps = plan?.steps?.length ? plan.steps : [{ tool: job.kind, label: job.title || "اجرای ابزار" }];
  const stepList = document.createElement("ol");
  stepList.className = "execution-steps";
  steps.forEach((step, index) => {
    const item = document.createElement("li");
    item.dataset.step = String(index);
    const marker = document.createElement("span");
    marker.className = "step-marker";
    marker.textContent = faNumber(index + 1);
    const text = document.createElement("span");
    text.className = "step-label";
    text.textContent = step.label || step.tool;
    const tool = document.createElement("code");
    tool.textContent = step.tool;
    item.append(marker, text, tool);
    stepList.appendChild(item);
  });
  const progress = document.createElement("div");
  progress.className = "execution-progress";
  const progressBar = document.createElement("span");
  progress.appendChild(progressBar);
  const log = document.createElement("ol");
  log.className = "execution-log";
  const result = document.createElement("div");
  result.className = "execution-result";
  bubble.append(head, subtitle, stepList, progress, log, result);
  wrapper.append(avatar, bubble);
  $("#messages").appendChild(wrapper);
  $("#messages").scrollTop = $("#messages").scrollHeight;
  wrapper._steps = steps;
  wrapper._resultBox = result;
  state.executionCards[job.id] = wrapper;
}

function updateExecutionCard(job) {
  const wrapper = state.executionCards[job.id];
  if (!wrapper) return;
  const status = $(".execution-status", wrapper);
  const progressBar = $(".execution-progress span", wrapper);
  const log = $(".execution-log", wrapper);
  const steps = wrapper._steps || [];
  const logs = job.logs || [];
  const logText = logs.map((entry) => entry.message || "").join("\n");
  let activeIndex = 0;
  steps.forEach((step, index) => {
    if (step.tool && logText.includes(step.tool)) activeIndex = index;
  });
  const completed = job.status === "completed";
  const failed = job.status === "failed";
  $$(".execution-steps li", wrapper).forEach((item, index) => {
    item.classList.toggle("done", completed || index < activeIndex);
    item.classList.toggle("active", !completed && !failed && index === activeIndex);
    item.classList.toggle("failed", failed && index === activeIndex);
    const marker = $(".step-marker", item);
    if (completed || index < activeIndex) marker.textContent = "✓";
    else if (failed && index === activeIndex) marker.textContent = "×";
    else marker.textContent = faNumber(index + 1);
  });
  status.className = `execution-status ${completed ? "done" : failed ? "failed" : "running"}`;
  status.textContent = completed ? "انجام شد" : failed ? "متوقف شد" : "در حال اجرا";
  if (progressBar) progressBar.style.width = `${Math.round(Number(job.progress || 0) * 100)}%`;
  log.innerHTML = "";
  logs.slice(-5).forEach((entry) => {
    const item = document.createElement("li");
    item.textContent = entry.message || "";
    log.appendChild(item);
  });
  if (failed) {
    wrapper._resultBox.innerHTML = "";
    const error = document.createElement("div");
    error.className = "inline-error";
    error.textContent = job.error || job.message || "اجرا ناموفق بود.";
    wrapper._resultBox.appendChild(error);
  } else if (completed && !wrapper._rendered) {
    renderRichResult(job.result || {}, wrapper._resultBox);
    wrapper._rendered = true;
  }
}

function renderRichResult(result, container, nested = false) {
  if (!result) return;
  if (result.summary) {
    const summary = document.createElement("p");
    summary.className = "result-summary";
    summary.textContent = result.summary;
    container.appendChild(summary);
  }
  if (result.note) {
    const note = document.createElement("p");
    note.className = "result-note";
    note.textContent = result.note;
    container.appendChild(note);
  }
  if (Array.isArray(result.sections) && result.sections.length) {
    result.sections.forEach((section) => {
      const box = document.createElement("section");
      box.className = "agent-section";
      const heading = document.createElement("div");
      heading.className = "agent-section-title";
      heading.textContent = section.title || section.kind || "نتیجه";
      const body = document.createElement("div");
      box.append(heading, body);
      container.appendChild(box);
      renderRichResult(section, body, true);
    });
  }
  const searchItems = result.results || result.search_results || [];
  if (Array.isArray(searchItems) && searchItems.length) {
    renderInlineSearchResults(searchItems, container, result.query || "");
  }
  if (result.analysis) {
    const analysis = document.createElement("div");
    analysis.className = "analysis-grid";
    const values = [
      ["بلندی", `${result.analysis.loudness_db} dBFS`],
      ["سکوت", `${faNumber(Number(result.analysis.silence_ratio || 0) * 100)}٪`],
      ["تمپو", result.analysis.bpm ? `${faNumber(result.analysis.bpm)} BPM` : "نامشخص"],
      ["رنگ صدا", result.analysis.brightness || "—"],
    ];
    values.forEach(([label, value]) => {
      const item = document.createElement("span");
      const small = document.createElement("small");
      small.textContent = label;
      const strong = document.createElement("b");
      strong.textContent = value;
      item.append(small, strong);
      analysis.appendChild(item);
    });
    container.appendChild(analysis);
  }
  if (Array.isArray(result.storyboard) && result.storyboard.length) {
    const scenes = document.createElement("div");
    scenes.className = "scene-strip";
    result.storyboard.forEach((scene, index) => {
      const chip = document.createElement("span");
      chip.textContent = `${faNumber(index + 1)}. ${scene.title}`;
      scenes.appendChild(chip);
    });
    container.appendChild(scenes);
  }
  if (result.repo) {
    const repo = document.createElement("pre");
    repo.className = "inline-repo";
    repo.textContent = `${result.repo.url}\n${result.repo.file_count} فایل\nexecution: ${result.repo.execution}`;
    container.appendChild(repo);
  }
  if (!result.sections && Array.isArray(result.artifacts) && result.artifacts.length) {
    renderInlineArtifacts(result.artifacts, container);
  } else if (nested && Array.isArray(result.artifacts) && result.artifacts.length) {
    renderInlineArtifacts(result.artifacts, container);
  }
}

function renderInlineSearchResults(items, container, query = "") {
  const box = document.createElement("div");
  box.className = "inline-search";
  const heading = document.createElement("b");
  heading.textContent = `نتایج جست‌وجو${query ? ` · ${query}` : ""}`;
  box.appendChild(heading);
  items.slice(0, 6).forEach((item) => {
    const card = document.createElement("article");
    card.className = "inline-search-item";
    const title = document.createElement("a");
    title.textContent = item.title || "بدون عنوان";
    if (item.url) {
      title.href = item.url;
      title.target = "_blank";
      title.rel = "noopener noreferrer";
    }
    const meta = document.createElement("small");
    meta.textContent = [item.source, item.artist, item.mood, item.license].filter(Boolean).join(" · ");
    const snippet = document.createElement("p");
    snippet.textContent = item.snippet || item.artist || "";
    card.append(title, meta, snippet);
    if (item.kind === "music" || item.audio_url) {
      const action = document.createElement("button");
      action.type = "button";
      action.className = "button small primary";
      action.textContent = state.file?.kind === "video" ? "افزودن به ویدیو" : "اول ویدیو انتخاب کن";
      action.disabled = state.file?.kind !== "video";
      action.addEventListener("click", () => {
        if (item.audio_url && item.local !== true) addOnlineMusic(item.audio_url, item.title || query);
        else addMusicToVideo(item.file_id || item.id, item.title || query);
      });
      card.appendChild(action);
    }
    box.appendChild(card);
  });
  container.appendChild(box);
}

function renderInlineArtifacts(artifacts, container) {
  const gallery = document.createElement("div");
  gallery.className = "inline-artifacts";
  artifacts.slice(0, 10).forEach((artifact) => {
    const card = document.createElement("article");
    card.className = "inline-artifact";
    let media;
    if (artifact.kind === "video") {
      media = document.createElement("video");
      media.controls = true;
      media.preload = "metadata";
      media.playsInline = true;
      media.src = artifact.url;
    } else if (artifact.kind === "audio") {
      media = document.createElement("audio");
      media.controls = true;
      media.preload = "none";
      media.src = artifact.url;
    } else if (artifact.kind === "image") {
      media = document.createElement("img");
      media.loading = "lazy";
      media.alt = artifact.name;
      media.src = artifact.url;
    } else {
      media = document.createElement("div");
      media.className = "file-artifact-icon";
      media.textContent = artifact.kind === "archive" ? "ZIP" : "SRT";
    }
    media.addEventListener?.("click", () => renderMedia(artifact));
    const footer = document.createElement("div");
    footer.className = "inline-artifact-footer";
    const name = document.createElement("span");
    name.textContent = artifact.name;
    const actions = document.createElement("div");
    const preview = document.createElement("button");
    preview.type = "button";
    preview.textContent = "پیش‌نمایش";
    preview.addEventListener("click", () => renderMedia(artifact));
    const download = document.createElement("a");
    download.href = artifact.url;
    download.download = artifact.name;
    download.textContent = "دانلود";
    actions.append(preview, download);
    footer.append(name, actions);
    card.append(media, footer);
    gallery.appendChild(card);
  });
  container.appendChild(gallery);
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
    if (result.job) startJob(result.job, result.plan);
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
    state.tools = tools;
    const category = $("#tool-category");
    if (category) {
      const categories = [...new Set(tools.map((tool) => tool.category))].sort();
      category.innerHTML = '<option value="">همهٔ دسته‌ها</option>';
      categories.forEach((name) => {
        const option = document.createElement("option");
        option.value = name;
        option.textContent = name;
        category.appendChild(option);
      });
    }
    renderToolCards();
  } catch (error) {
    $("#tools-grid").innerHTML = `<p>${escapeHtml(error.message)}</p>`;
  }
}

function renderToolCards() {
  const query = ($("#tool-filter")?.value || "").trim().toLowerCase();
  const category = $("#tool-category")?.value || "";
  const tools = (state.tools || []).filter((tool) => {
    const haystack = `${tool.name} ${tool.id} ${tool.description} ${tool.category}`.toLowerCase();
    return (!query || haystack.includes(query)) && (!category || tool.category === category);
  });
  const grid = $("#tools-grid");
  const count = $("#tool-count");
  if (count) count.textContent = `${faNumber(tools.length)} ابزار`;
  grid.innerHTML = "";
  const icons = {
    Agent: "AI", Video: "V", Audio: "A", Motion: "M", Voice: "◉", Code: "</>", "3D": "3D",
    Director: "D", Color: "C", Design: "Px", Caption: "CC", Brand: "B", Social: "S", Package: "ZIP",
  };
  tools.forEach((tool) => {
    const card = document.createElement("article");
    card.className = "tool-card";
    const top = document.createElement("div");
    top.className = "tool-card-top";
    const icon = document.createElement("span");
    icon.className = "tool-icon";
    icon.textContent = icons[tool.category] || "T";
    const status = document.createElement("span");
    status.className = `status ${tool.status}`;
    status.textContent = tool.status;
    top.append(icon, status);
    const title = document.createElement("h3");
    title.textContent = tool.name;
    const id = document.createElement("small");
    id.textContent = `${tool.category} / ${tool.id}`;
    const description = document.createElement("p");
    description.textContent = tool.description;
    card.append(top, title, id, description);
    const footer = document.createElement("div");
    footer.className = "tool-card-footer";
    if (tool.example) {
      const example = document.createElement("code");
      example.textContent = tool.example;
      footer.appendChild(example);
      const use = document.createElement("button");
      use.type = "button";
      use.className = "button small ghost";
      use.textContent = "استفاده در Agent";
      use.addEventListener("click", () => {
        switchView("studio");
        $("#command-input").value = tool.example;
        $("#command-input").focus();
        if (/این|روی/.test(tool.example) && !state.file) {
          toast("برای این ابزار، اول فایل مناسب را در استودیو انتخاب کن.");
        }
      });
      footer.appendChild(use);
    }
    if (DIRECT_TOOLS.has(tool.id) && tool.status === "active") {
      const run = document.createElement("button");
      run.type = "button";
      run.className = "button small primary";
      run.textContent = "اجرای مستقیم در Agent";
      run.addEventListener("click", () => startDirectTool(tool));
      footer.appendChild(run);
    } else if (!tool.example) {
      const unavailable = document.createElement("button");
      unavailable.type = "button";
      unavailable.className = "button small ghost";
      unavailable.disabled = true;
      unavailable.textContent = tool.status === "active" ? "از طریق گفت‌وگو" : "نیازمند نصب";
      footer.appendChild(unavailable);
    }
    if (footer.children.length) card.appendChild(footer);
    grid.appendChild(card);
  });
}

const DIRECT_TOOLS = new Set([
  "video.grade", "video.freeze", "video.reverse", "audio.denoise",
  "audio.normalize", "video.watermark", "image.cutout", "image.upscale",
  "caption.srt", "brand.kit", "social.pack", "project.bundle",
]);

function fileMatchesTool(file, input) {
  if (!file || !input || input === "none") return true;
  if (input === "audio_or_video") return file.kind === "audio" || file.kind === "video";
  if (input === "video_or_image") return file.kind === "video" || file.kind === "image";
  return file.kind === input;
}

async function ensureToolFile(tool) {
  if (!tool.input || tool.input === "none") return null;
  if (fileMatchesTool(state.file, tool.input)) return state.file;
  const { files } = await api("/api/files?limit=100");
  const candidate = files.find((file) => fileMatchesTool(file, tool.input));
  if (!candidate) {
    throw new Error("فایل مناسب این ابزار پیدا نشد؛ اول یک فایل آپلود کن.");
  }
  state.file = candidate;
  updateAttachment();
  renderMedia(candidate, "ورودی ابزار از کتابخانه");
  return candidate;
}

async function directToolOptions(tool) {
  if (tool.id === "video.grade") {
    const preset = window.prompt("Look: cinematic, warm, cool, noir, vivid", "cinematic");
    if (preset === null) return null;
    return { preset: preset.trim() || "cinematic" };
  }
  if (tool.id === "video.freeze") {
    const seconds = window.prompt("مدت توقف فریم پایانی (ثانیه)", "2");
    if (seconds === null) return null;
    return { seconds: Math.max(0.5, Math.min(8, Number(seconds) || 2)) };
  }
  if (tool.id === "image.upscale") {
    const scale = window.prompt("ضریب بزرگ‌نمایی: 2 یا 4", "2");
    if (scale === null) return null;
    return { scale: Number(scale) === 4 ? 4 : 2 };
  }
  if (tool.id === "caption.srt") {
    const text = window.prompt("متن زیرنویس؛ بخش‌ها را با || جدا کن", "سلام آرتا||خوش آمدی");
    if (text === null || !text.trim()) return null;
    const duration = window.prompt("مدت کلی زیرنویس (ثانیه)", "30");
    if (duration === null) return null;
    return { text: text.trim(), duration: Math.max(2, Math.min(300, Number(duration) || 30)) };
  }
  if (tool.id === "brand.kit") {
    const name = window.prompt("نام برند", "آرتا");
    if (name === null || !name.trim()) return null;
    const slogan = window.prompt("شعار یا متن کوتاه (اختیاری)", "");
    if (slogan === null) return null;
    return { name: name.trim(), slogan: slogan.trim() };
  }
  return {};
}

async function startDirectTool(tool) {
  try {
    const file = await ensureToolFile(tool);
    const options = await directToolOptions(tool);
    if (options === null) return;
    switchView("studio");
    addMessage("user", `ابزار «${tool.name}» را روی ورودی مناسب اجرا کن.`);
    const result = await api("/api/tools/run", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ tool: tool.id, file_id: file?.id || null, options }),
    });
    addMessage("agent", result.reply);
    startJob(result.job, { steps: [{ tool: tool.id, label: tool.description || tool.name }] });
  } catch (error) {
    toast(error.message, true);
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

$("#tool-filter")?.addEventListener("input", renderToolCards);
$("#tool-category")?.addEventListener("change", renderToolCards);

loadHealth();
loadTools();
loadLatestFile();
loadSearchStatus();
loadMusicCatalog();
setupSpeech();
setInterval(loadHealth, 30000);
