/* PI Context — work panel view. Plain script, no build step. */
(() => {
  "use strict";

  const bridge = window.pluginBridge;
  const POLL_MS = 1200;
  const {
    CATEGORIES, PALETTE, CHEVRON, el, svg, fmt, signed, pct, dur, cost, color, deltaClass, occupancy, donut, legendItem, readAppearance, fillIcons,
  } = window.PiContextUI;

  const MESSAGES = {
    en: {
      stats: "Context Stats", current: "Current Context", tokenStats: "Token Stats", timingStats: "Timing Stats",
      timeline: "Context Timeline", browser: "Context Browser", total: "Total", delta: "Delta",
      toolCalls: "Tool Calls", ofContextUsed: "of context used",
      footnote: "Window and usage come from PI-Desktop and the provider; the breakdown is estimated from the request body that was actually sent.",
      turns: "Turns", requests: "Requests", messages: "Messages", tools: "Tool Schemas", input: "Input", output: "Output",
      cacheHit: (v) => `Cache Hit ${v}`, cost: "Cost", events: "Context Events", compact: "Compact", failed: "Failed",
      running: "Running", idle: "Idle", tokensOf: (w) => `/ ${w} tokens`, autoCompact: (v) => `auto compact at ${v}`, noAutoCompact: "auto compact off",
      free: (v, p) => `${v} free (${p}%)`, reserve: (v) => `${v} kept for the reply`, totalSent: "Total sent", activeTime: "Active Time", tps: (v) => `TPS ${v} tok/s`,
      ttft: "TTFT", stream: "Generation", toolRuns: "Tool runs", overhead: "Overhead",
      calls: (n) => `${n} calls`, runs: (n) => `${n} runs`, requestsN: (n) => `${n} requests`,
      noSession: "Open a conversation to see its context.", waiting: "Waiting for the first model request in this conversation…",
      noBridge: "This page must be opened inside PI-Desktop.",
      turnStep: (turn, step, steps) => `Turn ${turn} · Request ${step} of ${steps}`,
      user: "User", call: "Calls", reply: "Reply", none: "—",
      ttftShort: "TTFT", duration: "Duration", inputShort: "Input", outputShort: "Output",
      requestN: (n) => `Request #${n}`, estimated: (v) => `Estimated ≈ ${v}`, actual: (v) => `Actual ${v}`,
      latest: "Latest", items: (n) => `${n} items`, filter: "Filter by text or label", noItems: "No matching items.",
      expired: "This request is no longer kept on disk.",
      categories: { system: "System Prompt", tools: "Tool Schemas", user: "User Messages", assistant: "Assistant", reasoning: "Reasoning", toolCalls: "Tool Calls", toolResults: "Tool Results", images: "Images", other: "Other" },
    },
    zh: {
      stats: "上下文统计", current: "当前上下文", tokenStats: "Token 统计", timingStats: "耗时统计",
      timeline: "上下文时间线", browser: "上下文浏览", total: "总量", delta: "增量",
      toolCalls: "工具调用", ofContextUsed: "上下文已用",
      footnote: "窗口与用量来自 PI-Desktop 和模型服务商；分类构成按实际发出的请求体估算。",
      turns: "轮次", requests: "请求", messages: "消息", tools: "工具定义", input: "输入", output: "输出",
      cacheHit: (v) => `缓存命中 ${v}`, cost: "费用", events: "上下文事件", compact: "压缩", failed: "失败",
      running: "运行中", idle: "空闲", tokensOf: (w) => `/ ${w} tokens`, autoCompact: (v) => `${v} 时自动压缩`, noAutoCompact: "自动压缩未开启",
      free: (v, p) => `剩余 ${v}（${p}%）`, reserve: (v) => `${v} 留给回复`, totalSent: "累计发送", activeTime: "活跃时长", tps: (v) => `TPS ${v} tok/s`,
      ttft: "首字延迟", stream: "生成", toolRuns: "工具执行", overhead: "其他",
      calls: (n) => `${n} 次请求`, runs: (n) => `${n} 次执行`, requestsN: (n) => `${n} 次请求`,
      noSession: "打开一个会话后查看它的上下文。", waiting: "等待这个会话的第一次模型请求…",
      noBridge: "请在 PI-Desktop 内打开此页面。",
      turnStep: (turn, step, steps) => `第 ${turn} 轮 · 第 ${step}/${steps} 次请求`,
      user: "用户", call: "调用", reply: "回复", none: "—",
      ttftShort: "首字", duration: "耗时", inputShort: "输入", outputShort: "输出",
      requestN: (n) => `第 ${n} 次请求`, estimated: (v) => `估算 ≈ ${v}`, actual: (v) => `实际 ${v}`,
      latest: "最新", items: (n) => `${n} 项`, filter: "按内容或标签筛选", noItems: "没有匹配的内容。",
      expired: "这次请求的详情已不再保留。",
      categories: { system: "系统提示词", tools: "工具定义", user: "用户消息", assistant: "助手消息", reasoning: "思考", toolCalls: "工具调用", toolResults: "工具结果", images: "图片", other: "其他" },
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
  const clock = (at) => new Date(at).toLocaleTimeString(locale === "zh" ? "zh-CN" : "en", { hour12: false, hour: "2-digit", minute: "2-digit", second: "2-digit" });

  function applyAppearance(appearance) {
    const { base, locale: nextLocale } = readAppearance(appearance);
    document.documentElement.dataset.theme = base;
    if (nextLocale !== locale) {
      locale = nextLocale;
      t = MESSAGES[locale];
      document.documentElement.lang = locale === "zh" ? "zh-CN" : "en";
      for (const node of document.querySelectorAll("[data-i18n]")) node.textContent = t[node.dataset.i18n];
      $("filter").placeholder = t.filter;
    }
    render();
  }

  function showEmpty(message) {
    $("empty").textContent = message;
    $("empty").hidden = !message;
    $("app").hidden = Boolean(message);
  }

  // ── Context stats ───────────────────────────────────────────────────────
  function renderStats() {
    const totals = snapshot.totals ?? {};
    const compacts = (snapshot.events ?? []).filter((event) => event.type === "compact").length;
    const failed = (snapshot.events ?? []).filter((event) => event.type === "compact_failed").length;
    const tile = (value, label, tone) => el("div", { class: "tile" }, [el("b", { text: value, style: tone ? `color:${tone}` : "" }), el("span", { text: label })]);
    const events = el("div", { class: "tile wide" }, [
      el("span", { text: t.events }),
      el("div", { class: "split" }, [
        el("span", { style: "color:var(--c-toolResults)", text: `${t.compact} ${compacts}` }),
        el("em", { text: "/" }),
        el("span", { style: failed ? "color:var(--bad)" : "color:var(--faint)", text: `${t.failed} ${failed}` }),
      ]),
    ]);
    $("tiles").replaceChildren(
      tile(fmt(snapshot.turns), t.turns, "var(--c-assistant)"),
      tile(fmt(snapshot.seq), t.requests, "var(--c-reasoning)"),
      tile(fmt(snapshot.current?.messageCount), t.messages, "var(--c-user)"),
      tile(fmt(snapshot.toolCount), t.tools, "var(--c-tools)"),
      tile(fmt(totals.input + totals.cacheRead), t.input),
      tile(fmt(totals.output), t.output),
      tile(cost(totals.cost), t.cost),
      events,
    );
    const tools = Object.entries(snapshot.tools ?? {}).sort((a, b) => b[1].calls - a[1].calls);
    $("toolTotal").textContent = String(tools.reduce((sum, [, entry]) => sum + entry.calls, 0));
    $("toolChips").replaceChildren(...(tools.length ? tools.slice(0, 16).map(([name, entry], index) => el("span", { class: `chip${entry.errors ? " err" : ""}`, title: entry.errors ? `${entry.errors} failed` : "" }, [
      el("i", { style: `background:${PALETTE[index % PALETTE.length]}` }),
      el("span", { text: name }),
      el("b", { text: String(entry.calls) }),
      entry.errors ? el("em", { class: "err-count", text: `✕${entry.errors}` }) : null,
    ])) : [el("span", { class: "muted", text: t.none })]));
    $("statusMeta").replaceChildren(snapshot.running ? el("span", { class: "running-dot" }) : "", snapshot.running ? t.running : t.idle);
  }

  // ── Current context ─────────────────────────────────────────────────────
  function renderCurrent() {
    const current = snapshot.current;
    const { tokens, contextWindow, safeLimit, autoCompactAt, ratio, usedPercent } = occupancy(snapshot);
    const model = snapshot.model;
    $("modelMeta").textContent = model ? [model.name || model.id, model.provider].filter(Boolean).join(" · ") : current.model ?? "";
    $("usedTokens").textContent = fmt(tokens);
    $("windowTokens").textContent = contextWindow ? t.tokensOf(fmt(contextWindow)) : "";
    $("usedPercent").textContent = usedPercent == null ? "–" : `${usedPercent}%`;

    // Bar: the current request by category, scaled to the used share of the
    // model window; free space; the reply reserve past the safe limit, and a
    // tick where automatic compaction starts.
    const bar = $("usageBar");
    bar.replaceChildren();
    const scale = (ratio ?? 1) / (current.total || 1);
    for (const category of CATEGORIES) {
      const value = current.categories[category] ?? 0;
      if (value <= 0) continue;
      bar.append(el("div", { style: `width:${value * scale * 100}%;background:${color(category)}`, title: `${t.categories[category]} ≈${fmt(value)}` }));
    }
    if (contextWindow && safeLimit != null && safeLimit < contextWindow) {
      bar.append(el("div", { class: "reserve", style: `width:${(1 - safeLimit / contextWindow) * 100}%`, title: t.reserve(fmt(contextWindow - safeLimit)) }));
    }
    if (contextWindow && autoCompactAt != null && autoCompactAt < contextWindow) {
      bar.append(el("div", { class: "compact-tick", style: `left:${(autoCompactAt / contextWindow) * 100}%`, title: t.autoCompact(fmt(autoCompactAt)) }));
    }
    const notes = [autoCompactAt != null ? t.autoCompact(fmt(autoCompactAt)) : t.noAutoCompact];
    if (contextWindow && safeLimit != null && safeLimit < contextWindow) notes.push(t.reserve(fmt(contextWindow - safeLimit)));
    $("usageNotes").replaceChildren(
      el("span", { text: contextWindow ? t.free(fmt(Math.max(0, contextWindow - tokens)), 100 - usedPercent) : "" }),
      el("span", { text: notes.join(" · ") }),
    );
    const total = current.total || 1;
    $("currentLegend").replaceChildren(...CATEGORIES.filter((category) => (current.categories[category] ?? 0) > 0).map((category) => el("li", {
      onclick: () => {
        openGroups = new Set([category]);
        selectRequest(current.seq).then(() => $("browser").scrollIntoView({ behavior: "smooth", block: "start" }));
      },
    }, [
      el("i", { style: `background:${color(category)}` }),
      el("span", { class: "name", text: t.categories[category] }),
      el("span", { class: "val", text: `≈${fmt(current.categories[category])}` }),
      el("span", { class: "pct", text: pct(current.categories[category], total) }),
    ])));
  }

  // ── Donuts ──────────────────────────────────────────────────────────────
  function renderTokenStats() {
    const sums = Object.fromEntries(CATEGORIES.map((category) => [category, 0]));
    for (const row of snapshot.trend ?? []) for (const category of CATEGORIES) sums[category] += row.categories[category] ?? 0;
    const total = Object.values(sums).reduce((a, b) => a + b, 0);
    const used = CATEGORIES.filter((category) => sums[category] > 0);
    donut($("tokenDonut"), used.map((category) => ({ value: sums[category], color: color(category) })), fmt(total), t.totalSent);
    $("tokenLegend").replaceChildren(...used.map((category) => legendItem(color(category), t.categories[category], pct(sums[category], total), `≈${fmt(sums[category])}`)));
    const totals = snapshot.totals ?? {};
    const prompt = (totals.input ?? 0) + (totals.cacheRead ?? 0);
    $("cacheMeta").textContent = prompt > 0 ? t.cacheHit(pct(totals.cacheRead, prompt)) : "";
  }

  function renderTiming() {
    const timing = snapshot.timing ?? {};
    const live = snapshot.running && snapshot.agentStartedAt ? Date.now() - snapshot.agentStartedAt : 0;
    const active = (timing.activeMs ?? 0) + live;
    const ttft = timing.ttftMs ?? 0;
    const stream = timing.streamMs ?? 0;
    const tools = timing.toolMs ?? 0;
    const overhead = Math.max(0, active - ttft - stream - tools);
    const toolRuns = Object.values(snapshot.tools ?? {}).reduce((sum, entry) => sum + entry.calls, 0);
    const parts = [
      { key: "ttft", value: ttft, color: "var(--t-ttft)", sub: `${dur(ttft)} · ${t.calls(timing.firstTokens ?? 0)}` },
      { key: "stream", value: stream, color: "var(--t-stream)", sub: dur(stream) },
      { key: "toolRuns", value: tools, color: "var(--t-tools)", sub: `${dur(tools)} · ${t.runs(toolRuns)}` },
      { key: "overhead", value: overhead, color: "var(--t-overhead)", sub: dur(overhead) },
    ];
    const sum = Math.max(active, ttft + stream + tools) || 1;
    donut($("timeDonut"), parts, dur(active), t.activeTime);
    $("timeLegend").replaceChildren(...parts.map((part) => legendItem(part.color, t[part.key], pct(part.value, sum), part.sub)));
    const output = snapshot.totals?.output ?? 0;
    $("tpsMeta").textContent = stream >= 500 && output > 0 ? t.tps(Math.round(output / (stream / 1000))) : "";
  }

  // ── Timeline ────────────────────────────────────────────────────────────
  function renderTrend() {
    const rows = snapshot.trend ?? [];
    const host = $("trend");
    host.replaceChildren();
    host.classList.toggle("has-selection", selectedSeq != null);
    if (rows.length === 0) return;
    const left = 34;
    const right = 8;
    const top = 18;
    const plotBottom = 112;
    const bandTop = plotBottom + 4;
    const height = bandTop + 15;
    const minWidth = host.clientWidth || 320;
    const slot = Math.max(9, Math.min(28, (minWidth - left - right) / rows.length));
    const width = Math.max(minWidth, left + right + slot * rows.length);
    const bar = Math.max(4, slot * 0.72);
    const chart = svg("svg", { width, height, viewBox: `0 0 ${width} ${height}` });
    const x = (index) => left + index * slot + (slot - bar) / 2;

    const values = rows.map((row, index) => {
      if (trendMode === "total") return CATEGORIES.map((category) => row.categories[category] ?? 0);
      const prev = rows[index - 1];
      return CATEGORIES.map((category) => (row.categories[category] ?? 0) - (prev ? prev.categories[category] ?? 0 : 0));
    });
    const pos = values.map((list) => list.reduce((sum, v) => sum + Math.max(v, 0), 0));
    const neg = values.map((list) => list.reduce((sum, v) => sum + Math.min(v, 0), 0));
    const max = Math.max(...pos, 1);
    const min = trendMode === "delta" ? Math.min(...neg, 0) : 0;
    const span = max - min || 1;
    const y = (value) => top + ((max - value) / span) * (plotBottom - top);

    // Grid and axis labels.
    for (let i = 0; i <= 3; i += 1) {
      const value = min + (span * i) / 3;
      const gy = y(value);
      chart.append(svg("line", { class: "grid", x1: left, x2: width - right, y1: gy, y2: gy }));
      chart.append(svg("text", { x: left - 5, y: gy + 3, "text-anchor": "end" }, trendMode === "delta" && value > 0 ? `+${fmt(value)}` : fmt(value)));
    }
    chart.append(svg("line", { class: "axis", x1: left, x2: width - right, y1: y(0), y2: y(0) }));

    // Duration line (seconds per request), scaled to the plot height.
    const durations = rows.map((row) => row.durationMs ?? null);
    const maxDuration = Math.max(...durations.filter((v) => v != null), 0);
    if (maxDuration > 0 && rows.length > 1) {
      const points = durations.map((value, index) => (value == null ? null : `${x(index) + bar / 2},${plotBottom - (value / maxDuration) * (plotBottom - top) * 0.9}`)).filter(Boolean);
      chart.append(svg("polyline", { class: "duration", points: points.join(" ") }));
    }

    rows.forEach((row, index) => {
      const group = svg("g", { class: `bar${row.seq === selectedSeq ? " selected" : ""}` });
      let up = 0;
      let down = 0;
      values[index].forEach((value, ci) => {
        if (!value) return;
        const category = CATEGORIES[ci];
        let y1;
        let y2;
        if (value > 0) { y1 = y(up + value); y2 = y(up); up += value; } else { y1 = y(down); y2 = y(down + value); down += value; }
        group.append(svg("rect", { class: "seg", x: x(index), y: y1, width: bar, height: Math.max(y2 - y1, 0.6), fill: color(category) }));
      });
      if (row.seq === selectedSeq) {
        const yTop = y(trendMode === "total" ? pos[index] : Math.max(pos[index], 0));
        const yBottom = y(trendMode === "total" ? 0 : Math.min(neg[index], 0));
        group.append(svg("rect", { class: "sel", x: x(index) - 1.5, y: yTop - 1.5, width: bar + 3, height: Math.max(yBottom - yTop, 1) + 3, rx: 2 }));
      }
      group.append(svg("rect", { x: left + index * slot, y: top, width: slot, height: plotBottom - top, fill: "transparent" }));
      group.append(svg("title", {}, `#${row.seq} · ${fmt(row.total)} (${signed(row.delta)})${row.durationMs != null ? ` · ${dur(row.durationMs)}` : ""}`));
      group.addEventListener("click", () => selectRequest(row.seq));
      chart.append(group);
      if (row.compacted) {
        const mx = left + index * slot;
        chart.append(svg("line", { class: "marker-line", x1: mx, x2: mx, y1: top - 4, y2: plotBottom }));
        chart.append(svg("rect", { class: "marker", x: mx - 6, y: 2, width: 12, height: 11, rx: 3 }));
        chart.append(svg("text", { class: "marker-text", x: mx, y: 10.5 }, "✂"));
      }
    });

    // Turn bands.
    let start = 0;
    for (let i = 1; i <= rows.length; i += 1) {
      if (i === rows.length || rows[i].turn !== rows[start].turn) {
        const bx = left + start * slot + 1;
        const bw = (i - start) * slot - 2;
        chart.append(svg("rect", { class: "band", x: bx, y: bandTop, width: Math.max(bw, 1), height: 13, rx: 2 }));
        if (bw >= 10) chart.append(svg("text", { class: "band-text", x: bx + bw / 2, y: bandTop + 9.5 }, String(rows[start].turn)));
        start = i;
      }
    }
    host.append(chart);
    host.scrollLeft = host.scrollWidth;
  }

  // ── Selected request brief ──────────────────────────────────────────────
  function renderBrief() {
    const host = $("brief");
    const rows = snapshot.trend ?? [];
    const index = rows.findIndex((row) => row.seq === selectedSeq);
    if (index < 0) { host.replaceChildren(); return; }
    const row = rows[index];
    const prev = rows[index - 1];
    const sameTurn = rows.filter((other) => other.turn === row.turn);
    const step = sameTurn.findIndex((other) => other.seq === row.seq) + 1;
    const items = detail && detail.seq === row.seq ? detail.items : [];
    let lastUser = -1;
    items.forEach((item, i) => { if (item.category === "user") lastUser = i; });
    const userText = lastUser >= 0 ? items[lastUser].text : null;
    const calls = items.slice(lastUser + 1).filter((item) => item.category === "toolCalls").slice(-3);
    const line = (label, content) => el("div", { class: "brief-row" }, [el("span", { text: label }), el("div", {}, content)]);
    const children = [
      el("div", { class: "brief-head" }, [
        el("b", { text: t.turnStep(row.turn, step, sameTurn.length) }),
        el("span", { class: `delta ${deltaClass(row.delta)}`, text: `Δ ${signed(row.delta)}` }),
        el("time", { text: clock(row.at) }),
      ]),
    ];
    if (userText) children.push(line(t.user, [userText.replace(/\s+/g, " ").slice(0, 200)]));
    if (calls.length) children.push(line(t.call, calls.flatMap((item) => [el("span", { class: "tag", text: item.label.replace(/^call /, "") }), item.text.replace(/\s+/g, " ").slice(0, 80), " "])));
    const usage = row.usage;
    children.push(el("div", { class: "brief-meta" }, [
      el("span", {}, [`${t.ttftShort} `, el("b", { text: dur(row.ttftMs) })]),
      el("span", {}, [`${t.duration} `, el("b", { text: dur(row.durationMs) })]),
      usage ? el("span", {}, [`${t.inputShort} `, el("b", { text: fmt(usage.input + usage.cacheRead) })]) : null,
      usage ? el("span", {}, [`${t.outputShort} `, el("b", { text: fmt(usage.output) })]) : null,
    ]));
    const shown = CATEGORIES.filter((category) => (row.categories[category] ?? 0) > 0 || (prev?.categories[category] ?? 0) > 0);
    children.push(el("ul", { class: "brief-legend" }, shown.map((category) => {
      const value = trendMode === "delta" ? (row.categories[category] ?? 0) - (prev?.categories[category] ?? 0) : row.categories[category] ?? 0;
      return el("li", {}, [
        el("i", { style: `background:${color(category)}` }),
        el("span", { class: "name", text: t.categories[category] }),
        el("span", { class: `val ${trendMode === "delta" ? deltaClass(value) : ""}`, text: trendMode === "delta" ? signed(value) : fmt(value) }),
      ]);
    })));
    host.replaceChildren(...children);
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
    renderBrief();
    renderBrowser();
  }

  function renderBrowser() {
    const host = $("browser");
    host.replaceChildren();
    const rows = snapshot.trend ?? [];
    const row = rows.find((other) => other.seq === selectedSeq);
    const prev = rows[rows.indexOf(row) - 1];
    const latest = snapshot.current?.seq === selectedSeq;
    $("browserMeta").textContent = selectedSeq ? (latest ? `${t.latest} · ${t.requestN(selectedSeq)}` : t.requestN(selectedSeq)) : "";
    if (!detail) {
      $("browserTitle").textContent = "";
      $("browserTotals").textContent = "";
      $("browserBar").replaceChildren();
      if (selectedSeq) host.append(el("div", { class: "empty-line", text: t.expired }));
      return;
    }
    $("browserTitle").textContent = t.requestN(detail.seq);
    const actual = row?.usage ? row.usage.input + row.usage.cacheRead : null;
    $("browserTotals").textContent = [t.estimated(fmt(detail.total)), actual != null ? t.actual(fmt(actual)) : null].filter(Boolean).join("   ");
    $("browserBar").replaceChildren(...CATEGORIES.filter((category) => detail.categories[category] > 0).map((category) => el("div", { style: `width:${(detail.categories[category] / (detail.total || 1)) * 100}%;background:${color(category)}` })));
    const needle = filter.trim().toLowerCase();
    let shown = 0;
    for (const category of CATEGORIES) {
      const all = detail.items.filter((item) => item.category === category);
      const items = all.filter((item) => !needle || item.label.toLowerCase().includes(needle) || item.text.toLowerCase().includes(needle));
      if (items.length === 0) continue;
      shown += items.length;
      const tokens = all.reduce((sum, item) => sum + item.tokens, 0);
      const change = prev ? (row.categories[category] ?? 0) - (prev.categories[category] ?? 0) : 0;
      const group = el("details", { class: "group", style: `--cat:${color(category)}` }, [
        el("summary", {}, [
          el("span", { class: "chev", html: CHEVRON }),
          el("i"),
          el("span", { class: "name", text: t.categories[category] }),
          el("span", { class: "count", text: t.items(all.length) }),
          change ? el("span", { class: `badge ${deltaClass(change)}`, text: signed(change) }) : null,
          el("span", { class: "val", text: `≈${fmt(tokens)}` }),
          el("span", { class: "pct", text: pct(tokens, detail.total) }),
        ]),
      ]);
      group.open = Boolean(needle) || openGroups.has(category);
      const list = el("div", { class: "items" });
      for (const item of items) {
        const label = item.label;
        const snippet = item.image ? "" : item.text.slice(0, 90).replace(/\s+/g, " ");
        const entry = el("details", { class: "item" }, [
          el("summary", {}, [
            el("span", { class: "label" }, [label, snippet ? el("em", { text: ` — ${snippet}` }) : null]),
            el("span", { class: "val", text: `≈${fmt(item.tokens)}` }),
          ]),
        ]);
        entry.addEventListener("toggle", () => {
          if (entry.open && !entry.querySelector("pre")) entry.append(el("pre", { text: item.text || "(image)" }));
        });
        list.append(entry);
      }
      group.append(list);
      group.addEventListener("toggle", () => {
        if (group.open) openGroups.add(category);
        else openGroups.delete(category);
      });
      host.append(group);
    }
    if (shown === 0) host.append(el("div", { class: "empty-line", text: t.noItems }));
  }

  function render() {
    if (!bridge) return showEmpty(t.noBridge);
    if (!sessionId) return showEmpty(t.noSession);
    if (!snapshot || !snapshot.current) return showEmpty(t.waiting);
    showEmpty("");
    renderStats();
    renderCurrent();
    renderTokenStats();
    renderTiming();
    renderTrend();
    renderBrief();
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
        render();
        // Follow the newest request unless the user picked an older one.
        if (latest && (selectedSeq == null || selectedSeq === previousSeq)) await selectRequest(latest);
      } else if (snapshot?.running) renderTiming();
    } catch (error) {
      console.warn("[pi-context] snapshot read failed", error);
    } finally {
      polling = false;
    }
  }

  async function start() {
    fillIcons();
    if (!bridge) return applyAppearance(null);
    bridge.on("appearance:changed", applyAppearance);
    applyAppearance(await bridge.invoke("app.getAppearance").catch(() => null));
    if (!sessionId) {
      const active = await bridge.invoke("session.getActive").catch(() => null);
      sessionId = active?.id ?? active?.sessionId ?? null;
    }
    for (const button of $("trendMode").querySelectorAll("button")) {
      button.addEventListener("click", () => {
        trendMode = button.dataset.mode;
        for (const other of $("trendMode").querySelectorAll("button")) other.classList.toggle("active", other === button);
        renderTrend();
        renderBrief();
      });
    }
    $("filter").addEventListener("input", (event) => {
      filter = event.target.value;
      renderBrowser();
    });
    let resizeTimer = 0;
    window.addEventListener("resize", () => {
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(() => snapshot && renderTrend(), 80);
    });
    document.addEventListener("visibilitychange", poll);
    render();
    await poll();
    setInterval(poll, POLL_MS);
  }

  start();
})();
