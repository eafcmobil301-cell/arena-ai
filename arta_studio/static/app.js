"use strict";

const byId = (id) => document.getElementById(id);
const messages = byId("messages");
const form = byId("command-form");
const input = byId("command-input");
const sendButton = byId("send-button");
const fileInput = byId("file-input");
const attachmentBox = byId("attachment");
const serverStatus = byId("server-status");
let attachedFile = null;
let subtitleFile = null;
let busy = false;
let toastTimer = null;
let focusMode = localStorage.getItem("simorgh-focus-mode") !== "0";

const toolLabels = {
  "research.search": "جست‌وجوی موضوع",
  "research.assets": "گردآوری منابع تصویری",
  "director.storyboard": "طراحی روایت و استوری‌بورد",
  "motion.scenes": "انیمیشن و ترکیب‌بندی صحنه‌ها",
  "motion.render": "رندر موشن",
  "music.generate": "ساخت موسیقی اورجینال",
  "music.mix": "میکس موسیقی",
  "ffmpeg.encode": "رندر ویدیو",
  "search.web": "جست‌وجوی وب",
  "github.import": "دریافت امن GitHub",
  "video.edit": "ویرایش ویدیو",
};

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function safeUrl(value) {
  if (!value || typeof value !== "string") return "";
  if (value.startsWith("/api/files/") || value.startsWith("/api/jobs/")) return value;
  try {
    const url = new URL(value, window.location.origin);
    return url.protocol === "https:" || url.protocol === "http:" ? url.href : "";
  } catch (_) {
    return "";
  }
}

function toast(message) {
  const node = byId("toast");
  node.textContent = message;
  node.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { node.hidden = true; }, 4200);
}

function applyFocusMode() {
  document.body.classList.toggle("focus-mode", focusMode);
  const toggle = byId("focus-toggle");
  if (toggle) {
    toggle.setAttribute("aria-pressed", focusMode ? "true" : "false");
    toggle.title = focusMode ? "حالت ۱۰۰٪ آرنا فعال است؛ برای جزئیات فنی بزن" : "حالت فنی فعال است؛ برای نمای ساده بزن";
  }
  const label = byId("focus-toggle-label");
  if (label) label.textContent = focusMode ? "آرنا ۱۰۰٪" : "نمای فنی";
  const description = byId("welcome-description");
  if (description) description.textContent = focusMode
    ? "فقط موضوع را بنویس. انجام کار را کامل به آرنا می‌سپارم و اینجا فقط مرحلهٔ اصلی و خروجی نهایی را می‌بینی؛ بدون کد و شلوغی."
    : "موضوع را بنویس؛ برنامه، ابزارها و جزئیات اجرای واقعی را نیز در نمای فنی می‌بینی.";
  if (input) input.placeholder = focusMode ? "فقط بگو چه می‌خواهی؛ بقیه‌اش با آرنا…" : "موضوع، سبک و خروجی موردنظر را بنویس…";
}

function scrollToEnd(force = false) {
  const distance = document.documentElement.scrollHeight - window.scrollY - window.innerHeight;
  if (force || distance < 360) {
    requestAnimationFrame(() => window.scrollTo({ top: document.documentElement.scrollHeight, behavior: "smooth" }));
  }
}

function timeNow() {
  return new Intl.DateTimeFormat("fa-IR", { hour: "2-digit", minute: "2-digit" }).format(new Date());
}

function addUserMessage(text) {
  const article = document.createElement("article");
  article.className = "message user-message";
  article.innerHTML = `
    <div class="message-content">
      <div class="message-meta"><b>شما</b><span></span></div>
      <div class="bubble"></div>
    </div>`;
  article.querySelector(".bubble").textContent = text;
  messages.appendChild(article);
  scrollToEnd(true);
}

function addAgentMessage(initialText = "") {
  const article = document.createElement("article");
  article.className = "message agent-message";
  article.innerHTML = `
    <div class="message-rail" aria-hidden="true"><span class="agent-glyph">س</span></div>
    <div class="message-content">
      <div class="message-meta"><b>سیمرغ</b><span>${timeNow()}</span></div>
      <div class="bubble">
        <div class="answer"><p>${escapeHtml(initialText)}</p></div>
        <div class="tool-trace" hidden>
          <div class="trace-head"><b>اجرای ابزارها</b><span class="trace-state">در حال کار</span></div>
          <ul class="trace-list"></ul>
          <button class="trace-more" type="button" hidden>نمایش همهٔ مراحل</button>
        </div>
        <div class="clean-progress"><i></i></div>
        <div class="working" hidden></div>
        <div class="result"></div>
      </div>
    </div>`;
  messages.appendChild(article);
  scrollToEnd(true);
  const message = {
    root: article,
    bubble: article.querySelector(".bubble"),
    answer: article.querySelector(".answer"),
    trace: article.querySelector(".tool-trace"),
    traceList: article.querySelector(".trace-list"),
    traceState: article.querySelector(".trace-state"),
    traceMore: article.querySelector(".trace-more"),
    working: article.querySelector(".working"),
    progress: article.querySelector(".clean-progress"),
    progressBar: article.querySelector(".clean-progress i"),
    result: article.querySelector(".result"),
    expandedLogs: false,
    lastJob: null,
  };
  message.traceMore.addEventListener("click", () => {
    message.expandedLogs = !message.expandedLogs;
    if (message.lastJob) showJob(message, message.lastJob);
  });
  return message;
}


const activityTypeLabels = {
  code: ["</>", "اجرای کد"],
  search: ["⌕", "جست‌وجو"],
  view: ["↗", "مشاهده"],
  image: ["▧", "تصویر"],
  video: ["▶", "ویدیو"],
  audio: ["≋", "صدا"],
  file: ["▤", "فایل"],
  upload: ["↑", "بارگذاری"],
  local: ["•", "پردازش مستقیم"],
  tool: ["✦", "ابزار"],
};

function activityMarkup(activity) {
  const type = activityTypeLabels[activity.type] ? activity.type : "tool";
  const [glyph, label] = activityTypeLabels[type];
  const status = ["running", "completed", "failed", "pending"].includes(activity.status)
    ? activity.status
    : "completed";
  const facts = [];
  if (activity.query) facts.push(["عبارت جست‌وجو", activity.query]);
  if (activity.url) facts.push(["منبع", activity.url]);
  if (activity.path) facts.push(["فایل", activity.path]);
  if (activity.tool || activity.action) facts.push(["ابزار", [activity.tool, activity.action].filter(Boolean).join(" · ")]);
  const code = String(activity.code || activity.command || "").trim();
  const output = String(activity.output || "").trim();
  return `<li class="trace-activity activity-${type} ${status}">
    <span class="trace-icon">${glyph}</span>
    <div class="trace-activity-body">
      <div class="trace-activity-head"><b>${escapeHtml(activity.title || label)}</b><span>${label}</span></div>
      ${activity.message ? `<p>${escapeHtml(activity.message)}</p>` : ""}
      ${facts.map(([key, value]) => `<div class="trace-fact"><span>${escapeHtml(key)}</span><b>${escapeHtml(value)}</b></div>`).join("")}
      ${code ? `<pre class="trace-code"><code>${escapeHtml(code)}</code></pre>` : ""}
      ${output ? `<pre class="trace-output"><code>${escapeHtml(output)}</code></pre>` : ""}
    </div>
  </li>`;
}

function showPlan(message, plan) {
  const answer = message.answer;
  if (plan?.reply && !answer.textContent.trim()) {
    answer.innerHTML = `<p>${escapeHtml(plan.reply)}</p>`;
  }
  // Plans are not progress.  The trace is populated only when the server
  // reports an operation that actually started or completed.
}

function showJob(message, job) {
  message.lastJob = job;
  const logs = Array.isArray(job.logs) ? job.logs : [];
  const activities = Array.isArray(job.activities) ? job.activities.filter((item) => item && (item.title || item.message || item.code || item.command)) : [];
  const finished = ["completed", "failed"].includes(job.status);
  if (focusMode) {
    message.trace.hidden = true;
    message.traceMore.hidden = true;
    const failed = job.status === "failed";
    message.working.hidden = finished;
    message.working.textContent = job.message || "آرنا در حال انجام کار است…";
    if (message.progress) message.progress.style.display = finished ? "none" : "";
    const progress = Math.max(0.06, Math.min(1, Number(job.progress) || 0.08));
    if (message.progressBar) message.progressBar.style.width = `${Math.round(progress * 100)}%`;
    if (!failed) scrollToEnd();
    return;
  }
  message.trace.hidden = false;
  if (activities.length) {
    const visible = message.expandedLogs ? activities : activities.slice(-7);
    message.traceList.innerHTML = visible.map(activityMarkup).join("");
    message.traceList.hidden = job.status === "completed" && !message.expandedLogs;
    message.traceMore.hidden = !(activities.length > 7 || job.status === "completed" || job.status === "failed");
    message.traceMore.textContent = message.expandedLogs
      ? "نمایش کمتر"
      : `نمایش ${activities.length} فعالیت واقعی`;
    if (job.status === "completed") {
      message.traceState.textContent = `${activities.length} فعالیت · انجام شد`;
    } else if (job.status === "failed") {
      message.traceState.textContent = "اجرا ناموفق بود";
    } else {
      const running = activities.filter((item) => item.status === "running").length;
      message.traceState.textContent = running ? `${running} عملیات فعال` : "فعالیت واقعی روی سرور";
    }
  } else if (logs.length) {
    const visible = message.expandedLogs ? logs : logs.slice(-7);
    message.traceList.innerHTML = visible.map((entry, index) => {
      const active = index === visible.length - 1 && !finished;
      return `<li class="${active ? "active" : "done"}"><span class="dot"></span><span>${escapeHtml(entry.message || "")}</span></li>`;
    }).join("");
    message.traceList.hidden = job.status === "completed" && !message.expandedLogs;
    message.traceMore.hidden = !(logs.length > 7 || job.status === "completed" || job.status === "failed");
    message.traceMore.textContent = message.expandedLogs
      ? "نمایش کمتر"
      : `نمایش ${logs.length} مرحلهٔ اجرا`;
    message.traceState.textContent = job.status === "completed"
      ? `${logs.length} مرحله · انجام شد`
      : job.status === "failed" ? "ناموفق" : "فعالیت واقعی روی سرور";
  } else if (message.traceList.children.length === 0) {
    message.traceList.hidden = false;
    message.traceList.innerHTML = `<li class="active"><span class="dot"></span><span>${escapeHtml(job.message || "شروع اجرا")}</span></li>`;
    message.traceState.textContent = job.status === "failed" ? "ناموفق" : "فعالیت واقعی روی سرور";
  }
  if (job.status === "completed") {
    message.working.hidden = true;
    message.traceList.querySelectorAll("li").forEach((item) => {
      if (item.classList.contains("active")) item.className = "done";
    });
  } else if (job.status === "failed") {
    message.working.hidden = true;
    message.traceList.hidden = false;
  } else {
    message.traceList.hidden = false;
    message.working.hidden = false;
    message.working.textContent = job.message || "در حال اجرای عملیات روی سرور…";
    scrollToEnd();
  }
}

function mediaElement(artifact, { compact = false } = {}) {
  if (!artifact) return null;
  const url = safeUrl(artifact.url);
  if (!url) return null;
  const card = document.createElement("div");
  card.className = "media-card";
  const kind = artifact.kind || "";
  if (kind === "video") {
    const video = document.createElement("video");
    video.controls = true;
    video.playsInline = true;
    video.preload = "metadata";
    video.src = url;
    const media = artifact.media || {};
    if (media.width && media.height) video.style.aspectRatio = `${media.width} / ${media.height}`;
    card.appendChild(video);
  } else if (kind === "image") {
    const image = document.createElement("img");
    image.loading = "lazy";
    image.alt = artifact.name || "خروجی تصویری سیمرغ";
    image.src = url;
    card.appendChild(image);
  } else if (kind === "audio") {
    const audio = document.createElement("audio");
    audio.controls = true;
    audio.preload = "metadata";
    audio.src = url;
    card.appendChild(audio);
  } else {
    const link = document.createElement("a");
    link.className = "download-card";
    link.href = url;
    link.download = artifact.name || "simorgh-output";
    link.innerHTML = `<b>${escapeHtml(artifact.name || "خروجی سیمرغ")}</b><span>دانلود</span>`;
    return link;
  }
  if (!compact || kind === "video" || kind === "image") {
    const caption = document.createElement("div");
    caption.className = "media-caption";
    caption.innerHTML = `<span>${escapeHtml(artifact.name || "خروجی سیمرغ")}</span><div class="media-actions"><a href="${escapeHtml(url)}" target="_blank" rel="noopener">باز کردن</a><a href="${escapeHtml(url)}" download>دانلود</a></div>`;
    card.appendChild(caption);
  }
  return card;
}

function researchElement(research, { open = false } = {}) {
  if (!research) return null;
  const wrapper = document.createElement("details");
  wrapper.className = "research-card";
  wrapper.open = open;
  const facts = Array.isArray(research.facts) ? research.facts.filter(Boolean).slice(0, 5) : [];
  const sources = Array.isArray(research.sources) ? research.sources.filter((item) => safeUrl(item.url)).slice(0, 12) : [];
  const provider = research.provider || "منابع موضوعی";
  const usedImages = (Array.isArray(research.images) ? research.images : []).map((item) => ({
    src: item.url,
    href: item.source_url || item.page_url || item.url,
    title: item.title || "تصویر مورداستفاده",
    used: true,
  }));
  const discoveryImages = (Array.isArray(research.image_references) ? research.image_references : []).map((item) => ({
    src: item.thumbnail || item.image_url,
    href: item.url || item.image_url,
    title: item.title || "مرجع تصویری",
    used: false,
  }));
  const imageRefs = [...usedImages, ...discoveryImages]
    .filter((item) => safeUrl(item.src))
    .slice(0, 8);
  const videoRefs = (Array.isArray(research.reference_videos) ? research.reference_videos : [])
    .filter((item) => safeUrl(item.url) || safeUrl(item.download_url))
    .slice(0, 4);
  const googleStatus = research.google_direct_results || research.google_direct_image_results || research.google_direct_video_results
    ? "جست‌وجوی مستقیم Google"
    : research.google_configured
      ? "Google API · بدون نتیجهٔ مستقیم"
      : "Google بررسی شد · پاسخ مستقیم در دسترس نبود";
  const brainStatus = research.brain?.used
    ? `${research.brain.provider || "LLM"}${research.brain.model ? ` · ${research.brain.model}` : ""}`
    : research.brain?.error
      ? "مغز API پاسخ نداد"
      : "برنامه‌ریز محلی";
  wrapper.innerHTML = `
    <summary>پژوهش و منابع · ${escapeHtml(provider)}</summary>
    <div class="research-content">
      <div class="research-status">${escapeHtml(googleStatus)} · مغز: ${escapeHtml(brainStatus)} · ${escapeHtml(research.search_query || research.query || "موضوع")}</div>
      <p>${(research.images || []).length} تصویر مورداستفاده · ${(research.reference_videos || []).length} ویدیوی مرجع · ${facts.length} یافته</p>
      ${imageRefs.length ? `<div class="reference-grid">${imageRefs.map((item) => `<a class="reference-image" href="${escapeHtml(safeUrl(item.href))}" target="_blank" rel="noopener noreferrer" title="${escapeHtml(item.title)}"><img src="${escapeHtml(safeUrl(item.src))}" alt="${escapeHtml(item.title)}" loading="lazy" /><span>${item.used ? "در فیلم" : "مرجع"}</span></a>`).join("")}</div>` : ""}
      ${videoRefs.length ? `<div class="reference-videos">${videoRefs.map((item, index) => {
        const local = String(item.url || "").startsWith("/api/files/");
        const href = safeUrl(item.url || item.download_url);
        const thumb = safeUrl(item.thumbnail);
        return `<article class="reference-video">
          ${local
            ? `<video src="${escapeHtml(safeUrl(item.url))}" controls playsinline preload="metadata"></video>`
            : `<a class="reference-video-preview" href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer">${thumb ? `<img src="${escapeHtml(thumb)}" alt="${escapeHtml(item.title || "ویدیوی مرتبط")}" loading="lazy" />` : "<span>ویدیوی مرتبط</span>"}<b>▶</b></a>`}
          <div class="reference-video-meta"><b>${escapeHtml(item.title || "ویدیوی مرتبط")}</b><small>${escapeHtml([item.source, item.license].filter(Boolean).join(" · "))}</small></div>
          <div class="reference-video-actions">${href ? `<a href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer">${local ? "باز کردن" : "منبع"}</a>` : ""}${local ? `<a href="${escapeHtml(safeUrl(item.url))}" download>دانلود</a>` : (item.download_url ? `<button type="button" data-video-download="${index}">دانلود</button>` : "")}</div>
        </article>`;
      }).join("")}</div>` : ""}
      ${facts.length ? `<ul class="facts">${facts.map((fact) => `<li>${escapeHtml(fact)}</li>`).join("")}</ul>` : ""}
      ${sources.length ? `<div class="sources">${sources.map((source) => `<a href="${escapeHtml(safeUrl(source.url))}" target="_blank" rel="noopener noreferrer">${escapeHtml(source.title || source.source || "منبع")}</a>`).join("")}</div>` : ""}
      ${research.note ? `<div class="source-note">${escapeHtml(research.note)}</div>` : ""}
      ${research.music?.source ? `<div class="source-note">موسیقی: ${escapeHtml(research.music.source)}${research.music.start !== undefined ? ` · از ${escapeHtml(research.music.start)} تا ${escapeHtml(research.music.end)} ثانیه` : ""}</div>` : ""}
    </div>`;
  wrapper.querySelectorAll("[data-video-download]").forEach((button) => {
    button.addEventListener("click", () => {
      const item = videoRefs[Number(button.dataset.videoDownload)];
      if (item) downloadMediaItem({ ...item, kind: "video" }, button, wrapper);
    });
  });
  return wrapper;
}

function mediaSearchElement(result) {
  const items = Array.isArray(result.results) ? result.results : [];
  const wrapper = document.createElement("div");
  wrapper.className = "media-search-results";
  const status = result.status || {};
  const providerNote = document.createElement("div");
  providerNote.className = "source-note";
  providerNote.textContent = [
    result.provider && result.provider !== "none" ? `منبع: ${result.provider}` : "منبع رسانه متصل نتیجه‌ای نداد",
    status.stock_video_api ? "جست‌وجوی ویدیوی استوک فعال" : "جست‌وجوی ویدیوی Internet Archive فعال؛ برای استوک PEXELS_API_KEY یا PIXABAY_API_KEY لازم است",
    "هیچ تصویر پیش‌فرض یا نامرتبط جایگزین نمی‌شود",
  ].filter(Boolean).join(" · ");
  wrapper.appendChild(providerNote);
  if (!items.length) return wrapper;
  const grid = document.createElement("div");
  grid.className = "media-search-grid";
  items.slice(0, 12).forEach((item) => {
    const card = document.createElement("article");
    card.className = "media-search-card";
    const kind = item.kind || item.media_type || result.media_type;
    const previewUrl = safeUrl(item.thumbnail || item.url);
    const sourceUrl = safeUrl(item.page_url || item.url);
    const downloadUrl = safeUrl(item.download_url || item.url || (item.needs_resolution ? item.page_url : ""));
    if (previewUrl) {
      const preview = document.createElement(sourceUrl ? "a" : "div");
      preview.className = `media-search-preview ${kind === "video" ? "is-video" : ""}`;
      if (sourceUrl) {
        preview.href = sourceUrl;
        preview.target = "_blank";
        preview.rel = "noopener noreferrer";
      }
      const image = document.createElement("img");
      image.loading = "lazy";
      image.src = previewUrl;
      image.alt = item.title || "رسانه";
      preview.appendChild(image);
      if (kind === "video") {
        const badge = document.createElement("span");
        badge.className = "play-badge";
        badge.textContent = "▶ ویدیو";
        preview.appendChild(badge);
      }
      card.appendChild(preview);
    }
    const body = document.createElement("div");
    body.className = "media-search-body";
    body.innerHTML = `<b>${escapeHtml(item.title || "رسانه مرتبط")}</b><small>${escapeHtml([item.source, item.license, item.duration ? `${Number(item.duration).toFixed(1)}s` : ""].filter(Boolean).join(" · "))}</small>`;
    const actions = document.createElement("div");
    actions.className = "media-search-actions";
    if (sourceUrl) actions.innerHTML += `<a href="${escapeHtml(sourceUrl)}" target="_blank" rel="noopener noreferrer">منبع</a>`;
    if (downloadUrl) {
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = "دانلود";
      button.addEventListener("click", () => downloadMediaItem(item, button, wrapper));
      actions.appendChild(button);
    }
    body.appendChild(actions);
    card.appendChild(body);
    grid.appendChild(card);
  });
  wrapper.appendChild(grid);
  return wrapper;
}

async function waitForJob(jobId) {
  for (let attempt = 0; attempt < 1800; attempt += 1) {
    await new Promise((resolve) => setTimeout(resolve, attempt < 4 ? 400 : 750));
    const response = await fetch(`/api/jobs/${encodeURIComponent(jobId)}`, { cache: "no-store" });
    if (!response.ok) throw new Error("وضعیت دانلود دریافت نشد.");
    const job = (await response.json()).job;
    if (job.status === "completed") return job;
    if (job.status === "failed") throw new Error(job.error || "دانلود انجام نشد.");
  }
  throw new Error("زمان دانلود به پایان رسید.");
}

async function downloadMediaItem(item, button, container) {
  const url = item.download_url || item.url || (item.needs_resolution ? item.page_url : "");
  if (!url || button.disabled) return;
  const original = button.textContent;
  button.disabled = true;
  button.textContent = "در حال دانلود…";
  try {
    const response = await fetch("/api/media/download", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        url,
        media_type: item.kind || item.media_type || "image",
        title: item.title || "Simorgh media",
      }),
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(payload.detail || "دانلود پذیرفته نشد.");
    const job = await waitForJob(payload.job.id);
    const artifact = job.result?.primary;
    const node = mediaElement(artifact);
    if (node) {
      const downloaded = document.createElement("div");
      downloaded.className = "downloaded-media";
      downloaded.appendChild(node);
      container.appendChild(downloaded);
    }
    button.textContent = "دانلود شد";
    scrollToEnd();
  } catch (error) {
    button.disabled = false;
    button.textContent = original;
    toast(error.message || "دانلود انجام نشد.");
  }
}

function searchElement(result) {
  const items = Array.isArray(result.results) ? result.results : [];
  if (result.media_type) return mediaSearchElement(result);
  if (!items.length) return null;
  const wrapper = document.createElement("div");
  wrapper.className = "search-results";
  items.slice(0, 8).forEach((item) => {
    const url = safeUrl(item.url || item.page_url);
    const node = document.createElement(url ? "a" : "div");
    node.className = "search-item";
    if (url) {
      node.href = url;
      node.target = "_blank";
      node.rel = "noopener noreferrer";
    }
    node.innerHTML = `<b>${escapeHtml(item.title || item.name || "نتیجه")}</b>${item.snippet || item.description ? `<p>${escapeHtml(item.snippet || item.description)}</p>` : ""}${item.source || url ? `<small>${escapeHtml(item.source || "")}${item.source && url ? " · " : ""}${escapeHtml(url)}</small>` : ""}`;
    wrapper.appendChild(node);
  });
  return wrapper;
}

function mediaDescriptor(artifact) {
  const media = artifact?.media || {};
  const parts = [];
  if (media.width && media.height) parts.push(`${media.width}×${media.height}`);
  if (media.duration) parts.push(`${Number(media.duration).toFixed(1)}s`);
  if (media.video_codec) parts.push("H.264");
  return parts.join(" · ");
}

function artifactGroup(primary, artifacts, rendered) {
  const fragment = document.createDocumentFragment();
  const usable = [];
  if (primary) usable.push(primary);
  (artifacts || []).forEach((item) => {
    if (!item?.id || usable.some((existing) => existing.id === item.id)) return;
    usable.push(item);
  });
  const shown = usable.filter((item) => item?.id && !rendered.has(item.id));
  if (!shown.length) return fragment;
  const main = shown[0];
  rendered.add(main.id);
  const delivery = document.createElement("section");
  delivery.className = "delivery";
  const heading = document.createElement("div");
  heading.className = "delivery-head";
  const title = main.kind === "video" ? "ویدیوی نهایی · داخل همین پیام" : main.kind === "audio" ? "خروجی صوتی" : "خروجی نهایی";
  heading.innerHTML = `<b>${title}</b><span>${escapeHtml(mediaDescriptor(main))}</span>`;
  delivery.appendChild(heading);
  const media = mediaElement(main);
  if (media) delivery.appendChild(media);
  fragment.appendChild(delivery);

  const rest = shown.slice(1).filter((item) => {
    if (main.kind !== "video" || item.kind !== "image") return true;
    const stem = String(main.name || "").replace(/\.[^.]+$/, "");
    return !stem || !String(item.name || "").startsWith(stem);
  });
  if (rest.length) {
    const grid = document.createElement("div");
    grid.className = "artifact-grid";
    rest.forEach((artifact) => {
      rendered.add(artifact.id);
      const node = mediaElement(artifact, { compact: true });
      if (node) grid.appendChild(node);
    });
    if (grid.children.length) fragment.appendChild(grid);
  }
  return fragment;
}

function renderResult(message, result, { nested = false, openResearch = false } = {}) {
  if (!result) return;
  const container = nested ? document.createElement("div") : message.result;
  if (nested) {
    container.className = "result";
    message.result.appendChild(container);
  }
  if (focusMode && !nested) {
    const answer = String(result.answer || "").trim();
    if (answer) {
      const answerNode = document.createElement("div");
      answerNode.className = "agent-answer";
      answerNode.textContent = answer;
      container.appendChild(answerNode);
    }
    const candidates = [];
    const seen = new Set();
    const collect = (item) => {
      if (!item || typeof item !== "object") return;
      const key = item.id || item.url;
      if (!key || seen.has(key)) return;
      seen.add(key);
      // Bridge deliveries normally carry a file id.  Keep an external or
      // hand-built deliverable visible even when only its URL is available.
      candidates.push(item.id ? item : { ...item, id: `deliverable-${candidates.length}` });
    };
    collect(result.primary);
    (Array.isArray(result.artifacts) ? result.artifacts : []).forEach(collect);
    (Array.isArray(result.sections) ? result.sections : []).forEach((section) => {
      collect(section?.primary);
      (Array.isArray(section?.artifacts) ? section.artifacts : []).forEach(collect);
    });
    if (candidates.length) {
      const primary = result.primary && candidates.includes(result.primary) ? result.primary : candidates[0];
      container.appendChild(artifactGroup(primary, candidates, new Set()));
    } else if (!answer && result.summary) {
      const summaryNode = document.createElement("div");
      summaryNode.className = "result-summary";
      summaryNode.textContent = String(result.summary);
      container.appendChild(summaryNode);
    }
    requestAnimationFrame(() => {
      const top = message.result.getBoundingClientRect().top + window.scrollY - 86;
      window.scrollTo({ top: Math.max(0, top), behavior: "smooth" });
    });
    return;
  }
  if (result.answer) {
    const answer = document.createElement("div");
    answer.className = "agent-answer";
    answer.textContent = result.answer;
    container.appendChild(answer);
  }
  if (result.summary) {
    const summary = document.createElement("div");
    summary.className = "result-summary";
    summary.textContent = result.summary + (result.art_direction && !String(result.summary).includes(result.art_direction) ? ` · سبک ${result.art_direction}` : "");
    container.appendChild(summary);
  }
  if (result.music?.source) {
    const music = document.createElement("div");
    music.className = "music-note";
    const excerpt = result.music.start !== undefined
      ? ` · بازهٔ ${Number(result.music.start).toFixed(1)} تا ${Number(result.music.end).toFixed(1)} ثانیه`
      : "";
    music.textContent = `موسیقی: ${result.music.source === "user-provided" ? "منبع انتخاب‌شده" : "قطعهٔ اورجینال سیمرغ"}${excerpt}`;
    container.appendChild(music);
  }
  const rendered = new Set();
  if (Array.isArray(result.sections) && result.sections.length) {
    // A compound request has one final deliverable.  Put that video directly
    // in this agent message before the evidence and auxiliary logo files.
    if (result.primary?.kind === "video") {
      container.appendChild(artifactGroup(result.primary, [result.primary], rendered));
    }
    result.sections.forEach((section) => {
      const sectionBox = document.createElement("section");
      sectionBox.className = "result";
      if (section.title) {
        const title = document.createElement("div");
        title.className = "result-summary";
        title.textContent = section.title;
        sectionBox.appendChild(title);
      }
      if (section.summary) {
        const summary = document.createElement("div");
        summary.className = "result-summary";
        summary.textContent = section.summary;
        sectionBox.appendChild(summary);
      }
      if (section.research) {
        const researchNode = researchElement(section.research);
        if (researchNode) sectionBox.appendChild(researchNode);
      }
      const sectionArtifacts = [];
      if (section.primary) sectionArtifacts.push(section.primary);
      (section.artifacts || []).forEach((item) => {
        if (!sectionArtifacts.some((existing) => existing.id === item.id)) sectionArtifacts.push(item);
      });
      sectionBox.appendChild(artifactGroup(section.primary, sectionArtifacts, rendered));
      const searchNode = searchElement(section);
      if (searchNode) sectionBox.appendChild(searchNode);
      if (sectionBox.children.length) container.appendChild(sectionBox);
    });
    const leftovers = (result.artifacts || []).filter((item) => item?.id && !rendered.has(item.id));
    if (leftovers.length) container.appendChild(artifactGroup(null, leftovers, rendered));
  } else {
    container.appendChild(artifactGroup(result.primary, result.artifacts, rendered));
    const research = researchElement(result.research, { open: openResearch });
    if (research) container.appendChild(research);
    const searchNode = searchElement(result);
    if (searchNode) container.appendChild(searchNode);
  }
  if (!nested) {
    requestAnimationFrame(() => {
      const top = message.result.getBoundingClientRect().top + window.scrollY - 86;
      window.scrollTo({ top: Math.max(0, top), behavior: "smooth" });
    });
  }
}

function showError(message, text) {
  message.working.hidden = true;
  const error = document.createElement("div");
  error.className = "error-message";
  error.textContent = text || "اجرا ناموفق بود.";
  message.result.appendChild(error);
  scrollToEnd(true);
}

async function pollJob(jobId, message) {
  for (let attempt = 0; attempt < 1800; attempt += 1) {
    await new Promise((resolve) => setTimeout(resolve, attempt < 8 ? 250 : attempt < 24 ? 500 : 850));
    const response = await fetch(`/api/jobs/${encodeURIComponent(jobId)}`, { cache: "no-store" });
    if (!response.ok) throw new Error("وضعیت اجرا از سرور دریافت نشد.");
    const job = (await response.json()).job;
    showJob(message, job);
    if (job.status === "completed") {
      renderResult(message, job.result || {});
      return job;
    }
    if (job.status === "failed") throw new Error(job.error || "ابزارها نتوانستند این کار را کامل کنند.");
  }
  throw new Error("زمان انتظار برای پایان اجرا به پایان رسید.");
}

function clearAttachment() {
  attachedFile = null;
  subtitleFile = null;
  fileInput.value = "";
  attachmentBox.hidden = true;
}

function updateAttachment(file, record) {
  if (record.kind === "subtitle") {
    subtitleFile = record;
  } else {
    attachedFile = record;
  }
  byId("attachment-name").textContent = record.name || file.name;
  const media = record.media || {};
  const size = record.size_bytes ? `${(record.size_bytes / 1024 / 1024).toFixed(1)} MB` : "";
  byId("attachment-meta").textContent = [record.kind === "subtitle" ? "زیرنویس SRT" : "پیوست برای اجرا", size].filter(Boolean).join(" · ");
  byId("attachment-icon").textContent = record.kind === "video" ? "▶" : record.kind === "image" ? "▧" : record.kind === "audio" ? "♪" : "CC";
  attachmentBox.hidden = false;
}

async function uploadFile(file) {
  if (!file) return;
  const body = new FormData();
  body.append("file", file);
  byId("attachment-name").textContent = file.name;
  byId("attachment-meta").textContent = "در حال آپلود…";
  attachmentBox.hidden = false;
  try {
    const response = await fetch("/api/upload", { method: "POST", body });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(payload.detail || "آپلود فایل انجام نشد.");
    updateAttachment(file, payload.file);
    toast("فایل برای دستور بعدی آماده است.");
  } catch (error) {
    clearAttachment();
    toast(error.message || "آپلود فایل انجام نشد.");
  }
}

async function submitCommand(rawText) {
  const text = String(rawText || "").trim();
  if (!text || busy) return;
  busy = true;
  sendButton.disabled = true;
  addUserMessage(text);
  input.value = "";
  input.style.height = "42px";
  const message = addAgentMessage(focusMode
    ? "انجام کار را کامل به آرنا سپردم؛ اینجا فقط مرحلهٔ اصلی و خروجی نهایی را می‌بینی."
    : "دستور برای اجرا به سرور سیمرغ ارسال شد.");
  try {
    const response = await fetch("/api/agent/command", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        message: text,
        file_id: attachedFile?.id || null,
        subtitle_file_id: subtitleFile?.id || null,
        agent_mode: focusMode,
        display_mode: focusMode ? "clean" : "technical",
      }),
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(payload.detail || "دستور برای اجرا پذیرفته نشد.");
    if (payload.plan) showPlan(message, payload.plan);
    if (payload.reply && ["دستور برای اجرا به سرور سیمرغ ارسال شد.", "انجام کار را کامل به آرنا سپردم؛ اینجا فقط مرحلهٔ اصلی و خروجی نهایی را می‌بینی."].includes(message.answer.querySelector("p")?.textContent)) {
      message.answer.innerHTML = `<p>${escapeHtml(payload.reply)}</p>`;
    }
    if (payload.fast_path) {
      showJob(message, {
        status: "completed",
        activities: Array.isArray(payload.activities) ? payload.activities : [],
        logs: [],
      });
    }
    if (payload.job) {
      showJob(message, payload.job);
      await pollJob(payload.job.id, message);
    } else if (!payload.reply) {
      message.answer.innerHTML = "<p>این دستور به اجرای بیشتری نیاز ندارد.</p>";
    }
  } catch (error) {
    if (!message.trace.hidden) message.traceState.textContent = "متوقف شد";
    showError(message, error.message || "خطای ارتباط با سیمرغ.");
  } finally {
    busy = false;
    sendButton.disabled = false;
    clearAttachment();
    input.focus();
  }
}

form.addEventListener("submit", (event) => {
  event.preventDefault();
  submitCommand(input.value);
});

input.addEventListener("keydown", (event) => {
  if (event.key === "Enter" && !event.shiftKey) {
    event.preventDefault();
    form.requestSubmit();
  }
});

input.addEventListener("input", () => {
  input.style.height = "42px";
  input.style.height = `${Math.min(150, input.scrollHeight)}px`;
});

byId("attach-button").addEventListener("click", () => fileInput.click());
fileInput.addEventListener("change", () => uploadFile(fileInput.files?.[0]));
byId("remove-attachment").addEventListener("click", clearAttachment);

document.querySelectorAll("[data-prompt]").forEach((button) => {
  button.addEventListener("click", () => submitCommand(button.dataset.prompt || ""));
});

const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
if (SpeechRecognition) {
  const recognition = new SpeechRecognition();
  recognition.lang = "fa-IR";
  recognition.interimResults = true;
  recognition.continuous = false;
  let listening = false;
  const mic = byId("mic-button");
  mic.addEventListener("click", () => {
    if (listening) {
      recognition.stop();
      return;
    }
    try { recognition.start(); } catch (_) { toast("میکروفون در حال حاضر در دسترس نیست."); }
  });
  recognition.addEventListener("start", () => {
    listening = true;
    mic.classList.add("listening");
    mic.setAttribute("aria-label", "توقف گوش دادن");
  });
  recognition.addEventListener("result", (event) => {
    const text = Array.from(event.results).map((result) => result[0]?.transcript || "").join("");
    input.value = text;
    input.dispatchEvent(new Event("input"));
  });
  recognition.addEventListener("end", () => {
    listening = false;
    mic.classList.remove("listening");
    mic.setAttribute("aria-label", "شروع فرمان صوتی");
  });
  recognition.addEventListener("error", () => toast("فرمان صوتی دریافت نشد؛ می‌توانی دستور را بنویسی."));
} else {
  byId("mic-button").hidden = true;
}

async function checkHealth() {
  try {
    const response = await fetch("/api/health", { cache: "no-store" });
    if (!response.ok) throw new Error();
    const health = await response.json();
    const online = Boolean(health.ok && (!focusMode || health.agent_bridge?.online));
    serverStatus.classList.toggle("offline", !online);
    serverStatus.querySelector("span:last-child").textContent = !health.ok
      ? "آفلاین"
      : focusMode
        ? health.agent_bridge?.online
          ? "آنلاین · آرنا آمادهٔ انجام کار"
          : "آرنا آفلاین · درخواست در صف می‌ماند"
        : health.agent_bridge?.online
          ? "آنلاین · پل Agent فعال"
          : "آنلاین · آمادهٔ کار";
  } catch (_) {
    serverStatus.classList.add("offline");
    serverStatus.querySelector("span:last-child").textContent = "ارتباط قطع است";
  }
}

byId("focus-toggle").addEventListener("click", () => {
  focusMode = !focusMode;
  localStorage.setItem("simorgh-focus-mode", focusMode ? "1" : "0");
  applyFocusMode();
  toast(focusMode
    ? "حالت ۱۰۰٪ آرنا فعال شد؛ درخواست بعدی کامل با آرنا انجام می‌شود."
    : "نمای فنی فعال شد؛ جزئیات اجرا برای درخواست‌های بعدی نمایش داده می‌شود.");
});

applyFocusMode();
checkHealth();
setInterval(checkHealth, 30000);
