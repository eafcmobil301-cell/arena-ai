"use strict";
(() => {
  const studioState = {
    apps: [],
    prices: [],
    portfolio: null,
    analysis: null,
    busy: false
  };
  const usd = new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 2
  });
  const compactUsd = new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    notation: "compact",
    maximumFractionDigits: 2
  });
  function studioEscape(value) {
    return escapeHtml(value);
  }
  async function openStudio() {
    openModal("studio-modal");
    setTimeout(() => {
      var _a10;
      return (_a10 = $("studio-prompt")) == null ? void 0 : _a10.focus();
    }, 50);
  }
  var _a;
  (_a = $("studio-button")) == null ? void 0 : _a.addEventListener("click", openStudio);
  var _a2;
  (_a2 = $("studio-form")) == null ? void 0 : _a2.addEventListener("submit", async (event) => {
    var _a10, _b, _c, _d, _e, _f, _g, _h;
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
    button.textContent = "\u062F\u0631 \u062D\u0627\u0644 \u0633\u0627\u062E\u062A \u0641\u0627\u06CC\u0644 \u0648\u0627\u0642\u0639\u06CC\u2026";
    resultNode.innerHTML = '<div class="generation-card"><b>\u0633\u06CC\u0645\u0631\u063A \u062F\u0631 \u062D\u0627\u0644 \u0633\u0627\u062E\u062A \u062E\u0631\u0648\u062C\u06CC \u0627\u0633\u062A\u2026</b><p>\u0644\u0637\u0641\u0627\u064B \u0635\u0628\u0631 \u06A9\u0646\u061B \u062A\u0635\u0648\u06CC\u0631\u060C \u0635\u062F\u0627\u060C \u0648\u06CC\u062F\u06CC\u0648 \u06CC\u0627 \u067E\u0631\u0648\u0698\u0647 \u0631\u0648\u06CC \u0633\u0631\u0648\u0631 \u0633\u0627\u062E\u062A\u0647 \u0645\u06CC\u200C\u0634\u0648\u062F.</p></div>';
    try {
      const data = await request("/api/studio/generate", {
        method: "POST",
        json: {
          type,
          prompt,
          conversation_id: ((_a10 = state.current) == null ? void 0 : _a10.id) || ""
        }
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
      title.textContent = ((_d = (_c = (_b = data.job) == null ? void 0 : _b.result) == null ? void 0 : _c.answer) == null ? void 0 : _d.split("\n")[0]) || "\u0641\u0627\u06CC\u0644 \u0633\u0627\u062E\u062A\u0647 \u0634\u062F";
      const description = document.createElement("p");
      description.textContent = ((_f = (_e = data.job) == null ? void 0 : _e.result) == null ? void 0 : _f.summary) || "\u062E\u0631\u0648\u062C\u06CC \u0648\u0627\u0642\u0639\u06CC \u0631\u0648\u06CC \u0633\u0631\u0648\u0631 \u0633\u06CC\u0645\u0631\u063A \u0630\u062E\u06CC\u0631\u0647 \u0634\u062F.";
      card.append(title, description, filesNode([data.file]));
      const openChat = document.createElement("button");
      openChat.type = "button";
      openChat.className = "secondary-button";
      openChat.textContent = "\u0645\u0634\u0627\u0647\u062F\u0647 \u062F\u0631 \u06AF\u0641\u062A\u200C\u0648\u06AF\u0648";
      openChat.addEventListener("click", async () => {
        var _a11;
        closeModal("studio-modal");
        if ((_a11 = data.conversation) == null ? void 0 : _a11.id) await openConversation(data.conversation.id);
      });
      card.appendChild(openChat);
      resultNode.appendChild(card);
      toast("\u0641\u0627\u06CC\u0644 \u0648\u0627\u0642\u0639\u06CC \u0633\u0627\u062E\u062A\u0647 \u0634\u062F.");
      if (((_g = state.current) == null ? void 0 : _g.id) === ((_h = data.conversation) == null ? void 0 : _h.id)) {
        const refreshed = await request(`/api/conversations/${data.conversation.id}`);
        state.messages = refreshed.messages || [];
        renderMessages();
      }
    } catch (error) {
      resultNode.innerHTML = `<div class="generation-card"><b>\u062A\u0648\u0644\u06CC\u062F \u0627\u0646\u062C\u0627\u0645 \u0646\u0634\u062F</b><p>${studioEscape(error.message)}</p></div>`;
    } finally {
      studioState.busy = false;
      button.disabled = false;
      button.textContent = "\u0633\u0627\u062E\u062A \u0641\u0627\u06CC\u0644 \u0648\u0627\u0642\u0639\u06CC";
    }
  });
  async function loadApps() {
    const list = $("apps-list");
    list.innerHTML = '<div class="muted">\u062F\u0631 \u062D\u0627\u0644 \u0628\u0627\u0631\u06AF\u0630\u0627\u0631\u06CC\u2026</div>';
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
      list.innerHTML = '<div class="muted">\u0647\u0646\u0648\u0632 \u0627\u067E\u06CC \u0646\u0633\u0627\u062E\u062A\u0647\u200C\u0627\u06CC\u061B \u0641\u0631\u0645 \u0628\u0627\u0644\u0627 \u0631\u0627 \u067E\u0631 \u06A9\u0646.</div>';
      return;
    }
    studioState.apps.forEach((app) => {
      const row = document.createElement("div");
      row.className = "app-row";
      const preview = safeUrl(app.preview_url);
      const download = safeUrl(app.download_url);
      row.innerHTML = `<div class="grow"><b>${studioEscape(app.name)}</b><small>${studioEscape(app.template)} \xB7 ${dateLabel(app.created_at)}</small></div>`;
      if (preview) {
        const link = document.createElement("a");
        link.href = preview;
        link.target = "_blank";
        link.rel = "noopener";
        link.textContent = "\u067E\u06CC\u0634\u200C\u0646\u0645\u0627\u06CC\u0634";
        row.appendChild(link);
      }
      if (download) {
        const link = document.createElement("a");
        link.href = download;
        link.textContent = "\u062F\u0627\u0646\u0644\u0648\u062F ZIP";
        row.appendChild(link);
      }
      const remove = document.createElement("button");
      remove.type = "button";
      remove.textContent = "\u062D\u0630\u0641";
      remove.addEventListener("click", async () => {
        if (!confirm(`\u0627\u067E \xAB${app.name}\xBB \u062D\u0630\u0641 \u0634\u0648\u062F\u061F`)) return;
        remove.disabled = true;
        try {
          await request(`/api/apps/${app.id}`, { method: "DELETE" });
          studioState.apps = studioState.apps.filter((item) => item.id !== app.id);
          renderApps();
          toast("\u0627\u067E \u062D\u0630\u0641 \u0634\u062F.");
        } catch (error) {
          toast(error.message);
          remove.disabled = false;
        }
      });
      row.appendChild(remove);
      list.appendChild(row);
    });
  }
  var _a3;
  (_a3 = $("apps-button")) == null ? void 0 : _a3.addEventListener("click", async () => {
    openModal("apps-modal");
    await loadApps();
  });
  var _a4;
  (_a4 = $("app-form")) == null ? void 0 : _a4.addEventListener("submit", async (event) => {
    var _a10;
    event.preventDefault();
    const formNode = event.currentTarget;
    const form = new FormData(formNode);
    const button = formNode.querySelector("button[type=submit]");
    button.disabled = true;
    button.textContent = "\u062F\u0631 \u062D\u0627\u0644 \u0633\u0627\u062E\u062A \u0627\u067E\u2026";
    try {
      const data = await request("/api/apps/generate", {
        method: "POST",
        json: {
          name: form.get("name"),
          description: form.get("description"),
          template: form.get("template"),
          color: form.get("color")
        }
      });
      studioState.apps.unshift(data.app);
      renderApps();
      formNode.reset();
      formNode.querySelector('input[name="color"]').value = "#7c3aed";
      toast("\u0627\u067E \u0648 \u0641\u0627\u06CC\u0644 ZIP \u067E\u0631\u0648\u0698\u0647 \u0633\u0627\u062E\u062A\u0647 \u0634\u062F.");
      if (safeUrl((_a10 = data.app) == null ? void 0 : _a10.preview_url)) window.open(safeUrl(data.app.preview_url), "_blank", "noopener");
    } catch (error) {
      toast(error.message);
    } finally {
      button.disabled = false;
      button.textContent = "\u0633\u0627\u062E\u062A \u0627\u067E \u0648 \u067E\u0631\u0648\u0698\u0647";
    }
  });
  function renderPrices(payload) {
    const root = $("market-prices");
    root.innerHTML = "";
    ((payload == null ? void 0 : payload.prices) || []).forEach((item) => {
      const change = Number(item.change_24h || 0);
      const card = document.createElement("div");
      card.className = "market-price";
      card.innerHTML = `<b>${studioEscape(item.symbol)} \xB7 ${usd.format(Number(item.price || 0))}</b><span class="${change >= 0 ? "up" : "down"}">${change >= 0 ? "\u25B2" : "\u25BC"} ${change.toFixed(2)}% \xB7 24h</span>`;
      root.appendChild(card);
    });
    if (payload == null ? void 0 : payload.stale) toast("\u0646\u0645\u0627\u06CC\u0634 \u0622\u062E\u0631\u06CC\u0646 \u0642\u06CC\u0645\u062A \u0630\u062E\u06CC\u0631\u0647\u200C\u0634\u062F\u0647\u061B \u062F\u0627\u062F\u0647\u0654 \u062A\u0627\u0632\u0647 \u062F\u0631 \u062F\u0633\u062A\u0631\u0633 \u0646\u0628\u0648\u062F.");
  }
  function chartSvg(points, trend) {
    const values = (points || []).map(Number).filter(Number.isFinite);
    if (values.length < 2) return "";
    const min = Math.min(...values);
    const max = Math.max(...values);
    const range = max - min || 1;
    const coords = values.map((value, index) => {
      const x = index / (values.length - 1) * 600;
      const y = 116 - (value - min) / range * 96;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    }).join(" ");
    const color = trend === "\u0635\u0639\u0648\u062F\u06CC" ? "#10b981" : trend === "\u0646\u0632\u0648\u0644\u06CC" ? "#ef4444" : "#8b5cf6";
    return `<svg class="analysis-chart" viewBox="0 0 600 125" preserveAspectRatio="none" role="img" aria-label="\u0646\u0645\u0648\u062F\u0627\u0631 \u0642\u06CC\u0645\u062A"><polyline points="${coords}" fill="none" stroke="${color}" stroke-width="3" vector-effect="non-scaling-stroke"/><line x1="0" y1="116" x2="600" y2="116" stroke="currentColor" opacity=".12"/></svg>`;
  }
  function renderAnalysis(analysis) {
    const root = $("market-analysis");
    if (!analysis) {
      root.innerHTML = '<div class="muted">\u062A\u062D\u0644\u06CC\u0644 \u062F\u0631 \u062F\u0633\u062A\u0631\u0633 \u0646\u06CC\u0633\u062A.</div>';
      return;
    }
    root.innerHTML = `<div class="analysis-head"><div><b>${studioEscape(analysis.name)} \xB7 ${studioEscape(analysis.symbol)}</b><div class="muted">${studioEscape(analysis.source)} \xB7 ${dateLabel(analysis.generated_at)}</div></div><span class="status-pill ${analysis.trend === "\u0635\u0639\u0648\u062F\u06CC" ? "completed" : analysis.trend === "\u0646\u0632\u0648\u0644\u06CC" ? "failed" : "queued"}">${studioEscape(analysis.trend)}</span></div>
    <div class="analysis-grid">
      <div><b>${usd.format(Number(analysis.price || 0))}</b><small>\u0642\u06CC\u0645\u062A</small></div>
      <div><b>${Number(analysis.rsi_14 || 0).toFixed(1)}</b><small>RSI \u06F1\u06F4</small></div>
      <div><b>${usd.format(Number(analysis.sma_6h || 0))}</b><small>\u0645\u06CC\u0627\u0646\u06AF\u06CC\u0646 \u06F6 \u0633\u0627\u0639\u062A</small></div>
      <div><b>${usd.format(Number(analysis.sma_24h || 0))}</b><small>\u0645\u06CC\u0627\u0646\u06AF\u06CC\u0646 \u06F2\u06F4 \u0633\u0627\u0639\u062A</small></div>
      <div><b>${faNumber.format(Number(analysis.risk_score || 0))}</b><small>\u0631\u06CC\u0633\u06A9 \u0627\u0632 \u06F1\u06F0\u06F0</small></div>
    </div>
    ${chartSvg(analysis.points, analysis.trend)}
    <p>${studioEscape(analysis.summary)} \u0646\u0648\u0633\u0627\u0646: ${Number(analysis.volatility_percent || 0).toFixed(3)}\u066A. ${studioEscape(analysis.disclaimer)}</p>`;
  }
  function renderPortfolio(portfolio) {
    const root = $("paper-portfolio");
    studioState.portfolio = portfolio;
    if (!portfolio) {
      root.innerHTML = '<div class="muted">\u062D\u0633\u0627\u0628 \u0622\u0632\u0645\u0627\u06CC\u0634\u06CC \u062F\u0631 \u062F\u0633\u062A\u0631\u0633 \u0646\u06CC\u0633\u062A.</div>';
      return;
    }
    root.innerHTML = `<div class="portfolio-summary">
    <div><b>${usd.format(Number(portfolio.equity || 0))}</b><small>\u0627\u0631\u0632\u0634 \u06A9\u0644</small></div>
    <div><b>${usd.format(Number(portfolio.cash || 0))}</b><small>\u0646\u0642\u062F</small></div>
    <div><b class="${Number(portfolio.total_pnl || 0) >= 0 ? "up" : "down"}">${usd.format(Number(portfolio.total_pnl || 0))}</b><small>\u0633\u0648\u062F/\u0632\u06CC\u0627\u0646</small></div>
  </div>`;
    const positions = portfolio.positions || [];
    if (!positions.length) {
      const empty = document.createElement("div");
      empty.className = "muted";
      empty.textContent = "\u0647\u0646\u0648\u0632 \u0645\u0648\u0642\u0639\u06CC\u062A \u0628\u0627\u0632\u06CC \u0646\u062F\u0627\u0631\u06CC. \u0627\u0648\u0644\u06CC\u0646 \u0633\u0641\u0627\u0631\u0634 \u0622\u0632\u0645\u0627\u06CC\u0634\u06CC \u0631\u0627 \u062B\u0628\u062A \u06A9\u0646.";
      root.appendChild(empty);
    } else {
      positions.forEach((position) => {
        const row = document.createElement("div");
        row.className = "compact-item order-row";
        row.innerHTML = `<b>${studioEscape(position.symbol)} \xB7 ${Number(position.quantity).toFixed(8)}</b><small>${usd.format(Number(position.mark_price || 0))} \xB7 P/L ${usd.format(Number(position.unrealized_pnl || 0))}</small>`;
        root.appendChild(row);
      });
    }
    const orders = (portfolio.orders || []).slice(0, 5);
    orders.forEach((order) => {
      const row = document.createElement("div");
      row.className = "compact-item order-row";
      row.innerHTML = `<b>${studioEscape(order.side.toUpperCase())} ${studioEscape(order.symbol)} \xB7 ${Number(order.quantity).toFixed(8)}</b><small>${usd.format(Number(order.price || 0))} \xB7 ${dateLabel(order.created_at)}</small>`;
      root.appendChild(row);
    });
  }
  async function loadMarket() {
    const symbol = $("market-symbol").value || "BTC";
    const analysisNode = $("market-analysis");
    analysisNode.innerHTML = '<div class="muted">\u062F\u0631 \u062D\u0627\u0644 \u062F\u0631\u06CC\u0627\u0641\u062A \u0642\u06CC\u0645\u062A \u0648 \u0645\u062D\u0627\u0633\u0628\u0647\u0654 \u0627\u0646\u062F\u06CC\u06A9\u0627\u062A\u0648\u0631\u0647\u0627\u2026</div>';
    const [pricesResult, portfolioResult, analysisResult] = await Promise.allSettled([
      request("/api/market/prices"),
      request("/api/market/portfolio"),
      request(`/api/market/analysis?symbol=${encodeURIComponent(symbol)}`)
    ]);
    if (pricesResult.status === "fulfilled") renderPrices(pricesResult.value);
    else $("market-prices").innerHTML = `<div class="muted">${studioEscape(pricesResult.reason.message)}</div>`;
    if (portfolioResult.status === "fulfilled") renderPortfolio(portfolioResult.value.portfolio);
    else $("paper-portfolio").innerHTML = `<div class="muted">${studioEscape(portfolioResult.reason.message)}</div>`;
    if (analysisResult.status === "fulfilled") renderAnalysis(analysisResult.value.analysis);
    else analysisNode.innerHTML = `<div class="muted">${studioEscape(analysisResult.reason.message)}</div>`;
  }
  var _a5;
  (_a5 = $("market-button")) == null ? void 0 : _a5.addEventListener("click", async () => {
    openModal("market-modal");
    await loadMarket();
  });
  var _a6;
  (_a6 = $("market-refresh")) == null ? void 0 : _a6.addEventListener("click", loadMarket);
  var _a7;
  (_a7 = $("market-symbol")) == null ? void 0 : _a7.addEventListener("change", loadMarket);
  var _a8;
  (_a8 = $("paper-order-form")) == null ? void 0 : _a8.addEventListener("submit", async (event) => {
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
          quantity: Number(form.get("quantity"))
        }
      });
      renderPortfolio(data.portfolio);
      toast(`\u0633\u0641\u0627\u0631\u0634 \u0622\u0632\u0645\u0627\u06CC\u0634\u06CC ${data.order.side === "buy" ? "\u062E\u0631\u06CC\u062F" : "\u0641\u0631\u0648\u0634"} \u0628\u0627 \u0642\u06CC\u0645\u062A ${usd.format(Number(data.order.price))} \u0627\u0646\u062C\u0627\u0645 \u0634\u062F.`);
      event.currentTarget.querySelector('input[name="quantity"]').value = "";
    } catch (error) {
      toast(error.message);
    } finally {
      button.disabled = false;
    }
  });
  var _a9;
  (_a9 = $("paper-reset")) == null ? void 0 : _a9.addEventListener("click", async () => {
    if (!confirm("\u062D\u0633\u0627\u0628 \u0622\u0632\u0645\u0627\u06CC\u0634\u06CC \u0628\u0627 \u06F1\u06F0\u06F0\u066C\u06F0\u06F0\u06F0 \u062F\u0644\u0627\u0631 \u0627\u0639\u062A\u0628\u0627\u0631 \u0645\u062C\u0627\u0632\u06CC \u0627\u0632 \u0646\u0648 \u0633\u0627\u062E\u062A\u0647 \u0634\u0648\u062F\u061F")) return;
    try {
      const data = await request("/api/market/reset", { method: "POST", json: {} });
      renderPortfolio(data.portfolio);
      toast("\u062D\u0633\u0627\u0628 \u0622\u0632\u0645\u0627\u06CC\u0634\u06CC \u0628\u0627\u0632\u0646\u0634\u0627\u0646\u06CC \u0634\u062F.");
    } catch (error) {
      toast(error.message);
    }
  });
})();
