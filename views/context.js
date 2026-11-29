/* PI Context — work panel view. Plain script, no build step. */
(() => {
  "use strict";

  const bridge = window.pluginBridge;
  const POLL_MS = 1200;
  const CATEGORIES = ["system", "tools", "user", "assistant", "reasoning", "toolCalls", "toolResults", "images", "other"];

  const MESSAGES = {
    en: {
      composition: "Current context",
      stats: "Session",
      trend: "Per request",
      total: "Total",
      delta: "Change",
      browser: "Context browser",
      events: "Compactions",
      tools: "Tools",
      footnote: "Window and usage come from PI-Desktop and the provider. The breakdown is estimated from the request body that was actually sent.",
      used: "used",
      window: (value) => `Window ${value}`,
      compactAt: (value) => `Compacts at ${value}`,
      noCompact: "Automatic compaction is off",
      running: "Running",
      idle: "Idle",
      noSession: "Open a conversation to see its context.",
      waiting: "Waiting for the first model request in this conversation…",
      noBridge: "This page must be opened inside PI-Desktop.",
      estimated: (tokens) => `≈ ${tokens} tokens, estimated`,
      requests: "Requests",
      turns: "Turns",
      input: "Input",
      output: "Output",
      cacheRead: "Cache read",
      cost: "Cost",
      toolsCount: "Tools sent",
      messages: "Messages",
      trendHint: (seq) => `Request #${seq} selected · click a bar to inspect another`,
      browserOf: (seq, total) => `Request #${seq} · ≈ ${total} tokens`,
      filter: "Filter by text or label",
      noItems: "No matching items.",
      expired: "This request is no longer kept on disk.",
      compact: "Compacted",
      compact_failed: "Compaction failed",
      tool: "Tool",
      calls: "Calls",
      errors: "Errors",
      time: "Time",
      noEvents: "No compactions yet.",
      noTools: "No tool runs yet.",
      categories: {
        system: "System prompt",
        tools: "Tool schemas",
        user: "User",
        assistant: "Assistant",
        reasoning: "Thinking",
        toolCalls: "Tool calls",
        toolResults: "Tool results",
        images: "Images",
        other: "Other",
      },
    },
    zh: {
      composition: "当前上下文",
      stats: "会话统计",
      trend: "逐次请求",
      total: "总量",
      delta: "变化",
      browser: "上下文浏览",
      events: "压缩记录",
      tools: "工具",
      footnote: "窗口与用量来自 PI-Desktop 和模型服务商；分类构成按实际发出的请求体估算。",
      used: "已用",
      window: (value) => `窗口 ${value}`,
      compactAt: (value) => `${value} 时自动压缩`,
      noCompact: "自动压缩未开启",
      running: "运行中",
      idle: "空闲",
      noSession: "打开一个会话后查看它的上下文。",
      waiting: "等待这个会话的第一次模型请求…",
      noBridge: "请在 PI-Desktop 内打开此页面。",
      estimated: (tokens) => `≈ ${tokens} tokens（估算）`,
      requests: "请求数",
      turns: "轮次",
      input: "输入",
      output: "输出",
      cacheRead: "缓存命中",
      cost: "费用",
      toolsCount: "工具数",
      messages: "消息数",
      trendHint: (seq) => `已选中第 ${seq} 次请求 · 点击柱子查看其他请求`,
      browserOf: (seq, total) => `第 ${seq} 次请求 · ≈ ${total} tokens`,
      filter: "按内容或标签筛选",
      noItems: "没有匹配的内容。",
      expired: "这次请求的详情已不再保留。",
      compact: "已压缩",
      compact_failed: "压缩失败",
      tool: "工具",
      calls: "调用",
      errors: "失败",
      time: "耗时",
      noEvents: "还没有发生压缩。",
      noTools: "还没有工具调用。",
      categories: {
        system: "系统提示词",
        tools: "工具定义",
        user: "用户",
        assistant: "助手",
        reasoning: "思考",
        toolCalls: "工具调用",
        toolResults: "工具结果",
        images: "图片",
        other: "其他",
      },
    },
  };

  let t = MESSAGES.en;
  let locale = null;
  let sessionId = new URLSearchParams(location.search).get("piSessionId") || null;
  let snapshot = null;
  let mtime = 0;
  let trendMode = "total";
  let selectedSeq = null;
  let detail = null;
  let detailSeq = null;
  let openGroups = new Set();
  let filter = "";

  const $ = (id) => document.getElementById(id);
  const el = (tag, attrs = {}, children = []) => {
    const node = document.createElement(tag);
    for (const [key, value] of Object.entries(attrs)) {
      if (key === "class") node.className = value;
      else if (key === "text") node.textContent = value;
      else if (key === "style") node.style.cssText = value;
      else if (key.startsWith("on")) node.addEventListener(key.slice(2), value);
      else node.setAttribute(key, value);
    }
    for (const child of children) if (child) node.append(child);
    return node;
  };
  const svg = (tag, attrs = {}) => {
    const node = document.createElementNS("http://www.w3.org/2000/svg", tag);
    for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, String(value));
    return node;
  };

  const fmt = (value) => {
    if (typeof value !== "number" || !Number.isFinite(value)) return "–";
    const abs = Math.abs(value);
    if (abs >= 1_000_000) return `${(value / 1_000_000).toFixed(abs >= 10_000_000 ? 0 : 1)}M`;
    if (abs >= 1000) return `${(value / 1000).toFixed(abs >= 100_000 ? 0 : 1)}k`;
    return String(Math.round(value));
  };
  const signed = (value) => (value > 0 ? `+${fmt(value)}` : fmt(value));
  const clock = (at) => new Date(at).toLocaleTimeString(locale === "zh" ? "zh-CN" : "en", { hour: "2-digit", minute: "2-digit", second: "2-digit" });
  const color = (category) => `var(--c-${category})`;

  function applyAppearance(appearance) {
    const base = appearance?.base === "light" || appearance?.base === "dark"
      ? appearance.base
      : window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
    document.documentElement.dataset.theme = base;
    const nextLocale = String(appearance?.locale ?? navigator.language ?? "en").toLowerCase().startsWith("zh") ? "zh" : "en";
    if (nextLocale !== locale || t !== MESSAGES[nextLocale]) {
      locale = nextLocale;
      t = MESSAGES[locale];
      document.documentElement.lang = locale === "zh" ? "zh-CN" : "en";
      for (const node of document.querySelectorAll("[data-i18n]")) node.textContent = t[node.dataset.i18n];
      $("filter").placeholder = t.filter;
      render();
    }
  }

  function showEmpty(message) {
    $("empty").textContent = message;
    $("empty").hidden = !message;
    $("app").hidden = Boolean(message);
  }

  // ── Overview ────────────────────────────────────────────────────────────
  function renderOverview() {
    const usage = snapshot.usage ?? {};
    const contextWindow = usage.contextWindow ?? snapshot.model?.contextWindow ?? null;
    const estimated = usage.tokens == null;
    const tokens = usage.tokens ?? snapshot.current?.total ?? null;
    const percent = usage.percent ?? (tokens != null && contextWindow ? (tokens / contextWindow) * 100 : null);
    const circumference = 2 * Math.PI * 50;
    const filled = percent == null ? 0 : Math.min(100, Math.max(0, percent)) / 100 * circumference;
    $("ringValue").style.strokeDasharray = `${filled} ${circumference}`;
    const compactAt = usage.autoCompactAt;
    $("ringValue").classList.toggle("warn", compactAt != null && tokens != null && tokens >= compactAt * 0.85);
    if (compactAt != null && contextWindow) {
      $("ringMark").style.display = "";
      $("ringMark").style.transform = `rotate(${(compactAt / contextWindow) * 360}deg)`;
    } else $("ringMark").style.display = "none";
    $("percent").textContent = percent == null ? "–" : `${percent < 10 ? percent.toFixed(1) : Math.round(percent)}%`;
    $("percentCaption").textContent = tokens == null ? "" : `${fmt(tokens)} ${t.used}${estimated ? "*" : ""}`;
    const model = snapshot.model;
    $("model").textContent = model ? (model.name || model.id || "–") + (model.provider ? ` · ${model.provider}` : "") : snapshot.current?.model ?? "–";
    $("window").textContent = contextWindow ? t.window(fmt(contextWindow)) : "";
    $("compactAt").textContent = compactAt != null ? t.compactAt(fmt(compactAt)) : t.noCompact;
    $("status").textContent = snapshot.running ? t.running : t.idle;
    $("status").classList.toggle("running", Boolean(snapshot.running));
  }

  // ── Composition ─────────────────────────────────────────────────────────
  function renderComposition() {
    const current = snapshot.current;
    const stack = $("stack");
    const legend = $("legend");
    stack.replaceChildren();
    legend.replaceChildren();
    if (!current) return;
    const total = current.total || 1;
    for (const category of CATEGORIES) {
      const value = current.categories[category] ?? 0;
      if (value <= 0) continue;
      stack.append(el("div", { style: `flex-grow:${value};background:${color(category)}`, title: `${t.categories[category]} ${fmt(value)} (${Math.round((value / total) * 100)}%)` }));
      legend.append(el("li", {
        title: `${Math.round((value / total) * 100)}%`,
        onclick: () => {
          openGroups = new Set([category]);
          selectRequest(current.seq);
          $("browser").scrollIntoView({ behavior: "smooth", block: "start" });
        },
      }, [
        el("i", { style: `background:${color(category)}` }),
        el("span", { text: t.categories[category] }),
        el("span", { class: "value", text: fmt(value) }),
      ]));
    }
    $("compositionNote").textContent = t.estimated(fmt(current.total));
  }

  // ── Stats ───────────────────────────────────────────────────────────────
  function renderStats() {
    const totals = snapshot.totals ?? {};
    const stats = [
      [t.requests, fmt(snapshot.seq)],
      [t.turns, fmt(snapshot.turns)],
      [t.messages, fmt(snapshot.current?.messageCount)],
      [t.toolsCount, fmt(snapshot.toolCount)],
      [t.input, fmt(totals.input)],
      [t.output, fmt(totals.output)],
      [t.cacheRead, totals.input + totals.cacheRead > 0 ? `${fmt(totals.cacheRead)} · ${Math.round((totals.cacheRead / (totals.input + totals.cacheRead)) * 100)}%` : "–"],
      [t.cost, totals.cost > 0 ? `$${totals.cost.toFixed(totals.cost < 1 ? 4 : 2)}` : "–"],
    ];
    $("stats").replaceChildren(...stats.map(([label, value]) => el("div", { class: "stat" }, [el("b", { text: value }), el("span", { text: label })])));
  }

  // ── Trend ───────────────────────────────────────────────────────────────
  function renderTrend() {
    const rows = snapshot.trend ?? [];
    const host = $("trend");
    host.replaceChildren();
    if (rows.length === 0) return;
    const width = Math.max(host.clientWidth || 300, rows.length * 9 + 30);
    const height = 120;
    const top = 8;
    const bottom = height - 16;
    const bar = Math.max(3, Math.min(18, (width - 30) / rows.length - 2));
    const gap = (width - 30) / rows.length;
    const chart = svg("svg", { width, height, viewBox: `0 0 ${width} ${height}` });
    const contextWindow = snapshot.usage?.contextWindow ?? snapshot.model?.contextWindow ?? null;

    if (trendMode === "total") {
      const max = Math.max(...rows.map((row) => row.total), contextWindow && rows.some((row) => row.total > contextWindow * 0.5) ? contextWindow : 0, 1);
      const scale = (value) => ((bottom - top) * value) / max;
      rows.forEach((row, index) => {
        const x = 24 + index * gap;
        const group = svg("g", { class: `bar${row.seq === selectedSeq ? " selected" : ""}` });
        let y = bottom;
        for (const category of CATEGORIES) {
          const value = row.categories[category] ?? 0;
          if (value <= 0) continue;
          const h = scale(value);
          y -= h;
          group.append(svg("rect", { x, y, width: bar, height: Math.max(h, 0.5), fill: color(category), opacity: 0.85 }));
        }
        group.append(svg("rect", { class: "hit", x: x - 1, y: top, width: bar + 2, height: bottom - top, fill: "transparent" }));
        const title = svg("title");
        title.textContent = `#${row.seq} · ${fmt(row.total)} (${signed(row.delta)})${row.usage ? ` · input ${fmt(row.usage.input + row.usage.cacheRead)}` : ""}`;
        group.append(title);
        group.addEventListener("click", () => selectRequest(row.seq));
        chart.append(group);
        if (row.compacted) chart.append(svg("line", { class: "compact", x1: x - gap / 2 + bar / 2, x2: x - gap / 2 + bar / 2, y1: top, y2: bottom }));
      });
      if (contextWindow && contextWindow <= max) {
        const y = bottom - scale(contextWindow);
        chart.append(svg("line", { class: "limit", x1: 20, x2: width, y1: y, y2: y }));
      }
      const label = svg("text", { x: 0, y: top + 8, "font-size": 9, fill: "var(--muted)" });
      label.textContent = fmt(max);
      chart.append(label);
    } else {
      const max = Math.max(...rows.map((row) => Math.abs(row.delta)), 1);
      const mid = (top + bottom) / 2;
      const scale = (value) => (((bottom - top) / 2) * value) / max;
      chart.append(svg("line", { x1: 20, x2: width, y1: mid, y2: mid, stroke: "var(--line)" }));
      rows.forEach((row, index) => {
        const x = 24 + index * gap;
        const h = scale(Math.abs(row.delta));
        const group = svg("g", { class: `bar${row.seq === selectedSeq ? " selected" : ""}` });
        group.append(svg("rect", { x, y: row.delta >= 0 ? mid - h : mid, width: bar, height: Math.max(h, 0.5), fill: row.delta >= 0 ? "var(--accent)" : "var(--warn)", opacity: 0.85 }));
        group.append(svg("rect", { class: "hit", x: x - 1, y: top, width: bar + 2, height: bottom - top, fill: "transparent" }));
        const title = svg("title");
        title.textContent = `#${row.seq} · ${signed(row.delta)}`;
        group.append(title);
        group.addEventListener("click", () => selectRequest(row.seq));
        chart.append(group);
        if (row.compacted) chart.append(svg("line", { class: "compact", x1: x - gap / 2 + bar / 2, x2: x - gap / 2 + bar / 2, y1: top, y2: bottom }));
      });
    }
    const first = svg("text", { x: 24, y: height - 3, "font-size": 9, fill: "var(--muted)" });
    first.textContent = `#${rows[0].seq}`;
    const last = svg("text", { x: width - 4, y: height - 3, "font-size": 9, fill: "var(--muted)", "text-anchor": "end" });
    last.textContent = `#${rows[rows.length - 1].seq}`;
    chart.append(first, last);
    host.append(chart);
    host.scrollLeft = host.scrollWidth;
    $("trendHint").textContent = selectedSeq ? t.trendHint(selectedSeq) : "";
  }

  // ── Browser ─────────────────────────────────────────────────────────────
  async function selectRequest(seq) {
    selectedSeq = seq;
    renderTrend();
    if (detailSeq !== seq) {
      detailSeq = seq;
      try {
        detail = await bridge.invoke("context.request", { sessionId, seq });
      } catch {
        detail = null;
      }
    }
    renderBrowser();
  }

  function renderBrowser() {
    const host = $("browser");
    host.replaceChildren();
    if (!detail) {
      $("browserTitle").textContent = selectedSeq ? `#${selectedSeq}` : "";
      if (selectedSeq) host.append(el("div", { class: "muted small", text: t.expired }));
      return;
    }
    $("browserTitle").textContent = t.browserOf(detail.seq, fmt(detail.total));
    const needle = filter.trim().toLowerCase();
    let shown = 0;
    for (const category of CATEGORIES) {
      const items = detail.items.filter((item) => item.category === category && (!needle || item.label.toLowerCase().includes(needle) || item.text.toLowerCase().includes(needle)));
      if (items.length === 0) continue;
      shown += items.length;
      const group = el("details", { class: "group" }, [
        el("summary", {}, [
          el("i", { style: `background:${color(category)}` }),
          el("span", { text: `${t.categories[category]} · ${items.length}` }),
          el("span", { class: "value", text: fmt(items.reduce((sum, item) => sum + item.tokens, 0)) }),
        ]),
      ]);
      group.open = Boolean(needle) || openGroups.has(category);
      group.addEventListener("toggle", () => {
        if (group.open) openGroups.add(category);
        else openGroups.delete(category);
      });
      for (const item of items) {
        const row = el("details", { class: "item" }, [
          el("summary", {}, [
            el("span", { class: "label", text: `${item.label}${item.text && !item.image ? ` — ${item.text.slice(0, 80).replace(/\s+/g, " ")}` : ""}` }),
            el("span", { class: "value", text: fmt(item.tokens) }),
          ]),
        ]);
        row.addEventListener("toggle", () => {
          if (row.open && !row.querySelector("pre")) row.append(el("pre", { text: item.text || "(image)" }));
        }, { once: false });
        group.append(row);
      }
      host.append(group);
    }
    if (shown === 0) host.append(el("div", { class: "muted small", text: t.noItems }));
  }

  // ── Events & tools ──────────────────────────────────────────────────────
  function renderEvents() {
    const events = (snapshot.events ?? []).filter((event) => event.type === "compact" || event.type === "compact_failed").slice(-30).reverse();
    const host = $("events");
    host.replaceChildren();
    if (events.length === 0) {
      host.append(el("li", { class: "muted", text: t.noEvents }));
      return;
    }
    for (const event of events) {
      const change = event.before != null && event.after != null ? `${fmt(event.before)} → ${fmt(event.after)}` : event.before != null ? fmt(event.before) : "";
      host.append(el("li", {}, [
        el("span", { class: `kind${event.type === "compact_failed" ? " failed" : ""}`, text: t[event.type] }),
        el("span", { text: [change, event.reason].filter(Boolean).join(" · ") }),
        el("time", { text: clock(event.at) }),
      ]));
    }
  }

  function renderTools() {
    const host = $("tools");
    host.replaceChildren();
    const rows = Object.entries(snapshot.tools ?? {}).sort((a, b) => b[1].calls - a[1].calls).slice(0, 20);
    if (rows.length === 0) {
      host.append(el("tr", {}, [el("td", { class: "muted", text: t.noTools })]));
      return;
    }
    host.append(el("tr", {}, [t.tool, t.calls, t.errors, t.time].map((text) => el("th", { text }))));
    for (const [name, entry] of rows) {
      host.append(el("tr", {}, [
        el("td", { text: name }),
        el("td", { text: String(entry.calls) }),
        el("td", { text: entry.errors ? String(entry.errors) : "–" }),
        el("td", { text: entry.ms ? `${(entry.ms / 1000).toFixed(1)}s` : "–" }),
      ]));
    }
  }

  function render() {
    if (!bridge) return showEmpty(t.noBridge);
    if (!sessionId) return showEmpty(t.noSession);
    if (!snapshot || !snapshot.current) return showEmpty(t.waiting);
    showEmpty("");
    renderOverview();
    renderComposition();
    renderStats();
    renderTrend();
    renderEvents();
    renderTools();
    renderBrowser();
  }

  // ── Data ────────────────────────────────────────────────────────────────
  let polling = false;
  async function poll() {
    if (polling || !bridge || !sessionId || document.hidden) return;
    polling = true;
    try {
      const result = await bridge.invoke("context.snapshot", { sessionId, since: mtime });
      if (result && !result.unchanged) {
        const previousSeq = snapshot?.current?.seq ?? null;
        snapshot = result.snapshot;
        mtime = result.mtime;
        const latest = snapshot?.current?.seq ?? null;
        // Follow the newest request unless the user picked an older one.
        if (latest && (selectedSeq == null || selectedSeq === previousSeq)) {
          render();
          await selectRequest(latest);
        } else render();
      }
    } catch (error) {
      console.warn("[pi-context] snapshot read failed", error);
    } finally {
      polling = false;
    }
  }

  async function start() {
    if (!bridge) return render();
    bridge.on("appearance:changed", applyAppearance);
    applyAppearance(await bridge.invoke("app.getAppearance").catch(() => null));
    if (!sessionId) {
      const active = await bridge.invoke("session.getActive").catch(() => null);
      sessionId = active?.id ?? active?.sessionId ?? null;
    }
    render();
    for (const button of $("trendMode").querySelectorAll("button")) {
      button.addEventListener("click", () => {
        trendMode = button.dataset.mode;
        for (const other of $("trendMode").querySelectorAll("button")) other.classList.toggle("active", other === button);
        renderTrend();
      });
    }
    $("filter").addEventListener("input", (event) => {
      filter = event.target.value;
      renderBrowser();
    });
    window.addEventListener("resize", () => snapshot && renderTrend());
    document.addEventListener("visibilitychange", poll);
    await poll();
    setInterval(poll, POLL_MS);
  }

  applyAppearance(null);
  start();
})();
