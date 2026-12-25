"use strict";

// Simorgh Studio: real generated artifacts, installable apps, and paper trading.
const studioState = {
  apps: [],
  prices: [],
  portfolio: null,
  analysis: null,
  busy: false,
};

const usd = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  maximumFractionDigits: 2,
});
const compactUsd = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  notation: "compact",
  maximumFractionDigits: 2,
});

function studioEscape(value) {
  return escapeHtml(value);
}

function studioFileLabel(file) {
  return file?.name || "فایل تولیدشده";
}

async function openStudio() {
  openModal("studio-modal");
  setTimeout(() => $("studio-prompt")?.focus(), 50);
}

$("studio-button")?.addEventListener("click", openStudio);
$("studio-form")?.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (studioState.busy) return;
  const form = new FormData(event.currentTarget);
  const type = String(form.get("type") || "image");
  const prompt = String(form.get("prompt") || "").trim();
  if (!prompt) return;
  const button = $("studio-submit");
  const resultNode = $("studio-result");
  studioState.busy = true;
  button.disabled = true;
  button.textContent = "در حال ساخت فایل واقعی…";
  resultNode.innerHTML = '<div class="generation-card"><b>سیمرغ در حال ساخت خروجی است…</b><p>لطفاً صبر کن؛ تصویر، صدا، ویدیو یا پروژه روی سرور ساخته می‌شود.</p></div>';
  try {
    const data = await request("/api/studio/generate", {
      method: "POST",
      json: {
        type,
        prompt,
        conversation_id: state.current?.id || "",
      },
    });
    const conversation = data.conversation;
    if (conversation) {
      const existing = state.conversations.findIndex((item) => item.id === conversation.id);
      if (existing >= 0) state.conversations[existing] = conversation;
      else state.conversations.unshift(conversation);
      renderConversations();
    }
    resultNode.innerHTML = "";
    const card = document.createElement("div");
    card.className = "generation-card";
    const title = document.createElement("b");
    title.textContent = data.job?.result?.answer?.split("\n")[0] || "فایل ساخته شد";
    const description = document.createElement("p");
    description.textContent = data.job?.result?.summary || "خروجی واقعی روی سرور سیمرغ ذخیره شد.";
    card.append(title, description, filesNode([data.file]));
    const openChat = document.createElement("button");
    openChat.type = "button";
    openChat.className = "secondary-button";
    openChat.textContent = "مشاهده در گفت‌وگو";
    openChat.addEventListener("click", async () => {
      closeModal("studio-modal");
      if (data.conversation?.id) await openConversation(data.conversation.id);
    });
    card.appendChild(openChat);
    resultNode.appendChild(card);
    toast("فایل واقعی ساخته شد.");
    if (state.current?.id === data.conversation?.id) {
      const refreshed = await request(`/api/conversations/${data.conversation.id}`);
      state.messages = refreshed.messages || [];
      renderMessages();
    }
  } catch (error) {
    resultNode.innerHTML = `<div class="generation-card"><b>تولید انجام نشد</b><p>${studioEscape(error.message)}</p></div>`;
  } finally {
    studioState.busy = false;
    button.disabled = false;
    button.textContent = "ساخت فایل واقعی";
  }
});

async function loadApps() {
  const list = $("apps-list");
  list.innerHTML = '<div class="muted">در حال بارگذاری…</div>';
  try {
    const data = await request("/api/apps");
    studioState.apps = data.apps || [];
    renderApps();
  } catch (error) {
    list.innerHTML = `<div class="muted">${studioEscape(error.message)}</div>`;
  }
}

function renderApps() {
  const list = $("apps-list");
  list.innerHTML = "";
  if (!studioState.apps.length) {
    list.innerHTML = '<div class="muted">هنوز اپی نساخته‌ای؛ فرم بالا را پر کن.</div>';
    return;
  }
  studioState.apps.forEach((app) => {
    const row = document.createElement("div");
    row.className = "app-row";
    const preview = safeUrl(app.preview_url);
    const download = safeUrl(app.download_url);
    row.innerHTML = `<div class="grow"><b>${studioEscape(app.name)}</b><small>${studioEscape(app.template)} · ${dateLabel(app.created_at)}</small></div>`;
    if (preview) {
      const link = document.createElement("a");
      link.href = preview;
      link.target = "_blank";
      link.rel = "noopener";
      link.textContent = "پیش‌نمایش";
      row.appendChild(link);
    }
    if (download) {
      const link = document.createElement("a");
      link.href = download;
      link.textContent = "دانلود ZIP";
      row.appendChild(link);
    }
    const remove = document.createElement("button");
    remove.type = "button";
    remove.textContent = "حذف";
    remove.addEventListener("click", async () => {
      if (!confirm(`اپ «${app.name}» حذف شود؟`)) return;
      remove.disabled = true;
      try {
        await request(`/api/apps/${app.id}`, { method: "DELETE" });
        studioState.apps = studioState.apps.filter((item) => item.id !== app.id);
        renderApps();
        toast("اپ حذف شد.");
      } catch (error) {
        toast(error.message);
        remove.disabled = false;
      }
    });
    row.appendChild(remove);
    list.appendChild(row);
  });
}

$("apps-button")?.addEventListener("click", async () => {
  openModal("apps-modal");
  await loadApps();
});
$("app-form")?.addEventListener("submit", async (event) => {
  event.preventDefault();
  const formNode = event.currentTarget;
  const form = new FormData(formNode);
  const button = formNode.querySelector("button[type=submit]");
  button.disabled = true;
  button.textContent = "در حال ساخت اپ…";
  try {
    const data = await request("/api/apps/generate", {
      method: "POST",
      json: {
        name: form.get("name"),
        description: form.get("description"),
        template: form.get("template"),
        color: form.get("color"),
      },
    });
    studioState.apps.unshift(data.app);
    renderApps();
    formNode.reset();
    formNode.querySelector('input[name="color"]').value = "#7c3aed";
    toast("اپ و فایل ZIP پروژه ساخته شد.");
    if (safeUrl(data.app?.preview_url)) window.open(safeUrl(data.app.preview_url), "_blank", "noopener");
  } catch (error) {
    toast(error.message);
  } finally {
    button.disabled = false;
    button.textContent = "ساخت اپ و پروژه";
  }
});

function renderPrices(payload) {
  const root = $("market-prices");
  root.innerHTML = "";
  (payload?.prices || []).forEach((item) => {
    const change = Number(item.change_24h || 0);
    const card = document.createElement("div");
    card.className = "market-price";
    card.innerHTML = `<b>${studioEscape(item.symbol)} · ${usd.format(Number(item.price || 0))}</b><span class="${change >= 0 ? "up" : "down"}">${change >= 0 ? "▲" : "▼"} ${change.toFixed(2)}% · 24h</span>`;
    root.appendChild(card);
  });
  if (payload?.stale) toast("نمایش آخرین قیمت ذخیره‌شده؛ دادهٔ تازه در دسترس نبود.");
}

function chartSvg(points, trend) {
  const values = (points || []).map(Number).filter(Number.isFinite);
  if (values.length < 2) return "";
  const min = Math.min(...values);
  const max = Math.max(...values);
  const range = max - min || 1;
  const coords = values.map((value, index) => {
    const x = (index / (values.length - 1)) * 600;
    const y = 116 - ((value - min) / range) * 96;
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  }).join(" ");
  const color = trend === "صعودی" ? "#10b981" : trend === "نزولی" ? "#ef4444" : "#8b5cf6";
  return `<svg class="analysis-chart" viewBox="0 0 600 125" preserveAspectRatio="none" role="img" aria-label="نمودار قیمت"><polyline points="${coords}" fill="none" stroke="${color}" stroke-width="3" vector-effect="non-scaling-stroke"/><line x1="0" y1="116" x2="600" y2="116" stroke="currentColor" opacity=".12"/></svg>`;
}

function renderAnalysis(analysis) {
  const root = $("market-analysis");
  if (!analysis) {
    root.innerHTML = '<div class="muted">تحلیل در دسترس نیست.</div>';
    return;
  }
  root.innerHTML = `<div class="analysis-head"><div><b>${studioEscape(analysis.name)} · ${studioEscape(analysis.symbol)}</b><div class="muted">${studioEscape(analysis.source)} · ${dateLabel(analysis.generated_at)}</div></div><span class="status-pill ${analysis.trend === "صعودی" ? "completed" : analysis.trend === "نزولی" ? "failed" : "queued"}">${studioEscape(analysis.trend)}</span></div>
    <div class="analysis-grid">
      <div><b>${usd.format(Number(analysis.price || 0))}</b><small>قیمت</small></div>
      <div><b>${Number(analysis.rsi_14 || 0).toFixed(1)}</b><small>RSI ۱۴</small></div>
      <div><b>${usd.format(Number(analysis.sma_6h || 0))}</b><small>میانگین ۶ ساعت</small></div>
      <div><b>${usd.format(Number(analysis.sma_24h || 0))}</b><small>میانگین ۲۴ ساعت</small></div>
      <div><b>${faNumber.format(Number(analysis.risk_score || 0))}</b><small>ریسک از ۱۰۰</small></div>
    </div>
    ${chartSvg(analysis.points, analysis.trend)}
    <p>${studioEscape(analysis.summary)} نوسان: ${Number(analysis.volatility_percent || 0).toFixed(3)}٪. ${studioEscape(analysis.disclaimer)}</p>`;
}

function renderPortfolio(portfolio) {
  const root = $("paper-portfolio");
  studioState.portfolio = portfolio;
  if (!portfolio) {
    root.innerHTML = '<div class="muted">حساب آزمایشی در دسترس نیست.</div>';
    return;
  }
  root.innerHTML = `<div class="portfolio-summary">
    <div><b>${usd.format(Number(portfolio.equity || 0))}</b><small>ارزش کل</small></div>
    <div><b>${usd.format(Number(portfolio.cash || 0))}</b><small>نقد</small></div>
    <div><b class="${Number(portfolio.total_pnl || 0) >= 0 ? "up" : "down"}">${usd.format(Number(portfolio.total_pnl || 0))}</b><small>سود/زیان</small></div>
  </div>`;
  const positions = portfolio.positions || [];
  if (!positions.length) {
    const empty = document.createElement("div");
    empty.className = "muted";
    empty.textContent = "هنوز موقعیت بازی نداری. اولین سفارش آزمایشی را ثبت کن.";
    root.appendChild(empty);
  } else {
    positions.forEach((position) => {
      const row = document.createElement("div");
      row.className = "compact-item order-row";
      row.innerHTML = `<b>${studioEscape(position.symbol)} · ${Number(position.quantity).toFixed(8)}</b><small>${usd.format(Number(position.mark_price || 0))} · P/L ${usd.format(Number(position.unrealized_pnl || 0))}</small>`;
      root.appendChild(row);
    });
  }
  const orders = (portfolio.orders || []).slice(0, 5);
  orders.forEach((order) => {
    const row = document.createElement("div");
    row.className = "compact-item order-row";
    row.innerHTML = `<b>${studioEscape(order.side.toUpperCase())} ${studioEscape(order.symbol)} · ${Number(order.quantity).toFixed(8)}</b><small>${usd.format(Number(order.price || 0))} · ${dateLabel(order.created_at)}</small>`;
    root.appendChild(row);
  });
}

async function loadMarket() {
  const symbol = $("market-symbol").value || "BTC";
  const analysisNode = $("market-analysis");
  analysisNode.innerHTML = '<div class="muted">در حال دریافت قیمت و محاسبهٔ اندیکاتورها…</div>';
  const [pricesResult, portfolioResult, analysisResult] = await Promise.allSettled([
    request("/api/market/prices"),
    request("/api/market/portfolio"),
    request(`/api/market/analysis?symbol=${encodeURIComponent(symbol)}`),
  ]);
  if (pricesResult.status === "fulfilled") renderPrices(pricesResult.value);
  else $("market-prices").innerHTML = `<div class="muted">${studioEscape(pricesResult.reason.message)}</div>`;
  if (portfolioResult.status === "fulfilled") renderPortfolio(portfolioResult.value.portfolio);
  else $("paper-portfolio").innerHTML = `<div class="muted">${studioEscape(portfolioResult.reason.message)}</div>`;
  if (analysisResult.status === "fulfilled") renderAnalysis(analysisResult.value.analysis);
  else analysisNode.innerHTML = `<div class="muted">${studioEscape(analysisResult.reason.message)}</div>`;
}

$("market-button")?.addEventListener("click", async () => {
  openModal("market-modal");
  await loadMarket();
});
$("market-refresh")?.addEventListener("click", loadMarket);
$("market-symbol")?.addEventListener("change", loadMarket);
$("paper-order-form")?.addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = new FormData(event.currentTarget);
  const button = event.currentTarget.querySelector("button[type=submit]");
  button.disabled = true;
  try {
    const data = await request("/api/market/orders", {
      method: "POST",
      json: {
        symbol: $("market-symbol").value,
        side: form.get("side"),
        quantity: Number(form.get("quantity")),
      },
    });
    renderPortfolio(data.portfolio);
    toast(`سفارش آزمایشی ${data.order.side === "buy" ? "خرید" : "فروش"} با قیمت ${usd.format(Number(data.order.price))} انجام شد.`);
    event.currentTarget.querySelector('input[name="quantity"]').value = "";
  } catch (error) {
    toast(error.message);
  } finally {
    button.disabled = false;
  }
});
$("paper-reset")?.addEventListener("click", async () => {
  if (!confirm("حساب آزمایشی با ۱۰۰٬۰۰۰ دلار اعتبار مجازی از نو ساخته شود؟")) return;
  try {
    const data = await request("/api/market/reset", { method: "POST", json: {} });
    renderPortfolio(data.portfolio);
    toast("حساب آزمایشی بازنشانی شد.");
  } catch (error) {
    toast(error.message);
  }
});