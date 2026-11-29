/* PI Context — global overview page. Plain script, no build step. */
(() => {
  "use strict";

  const bridge = window.pluginBridge;
  const SESSIONS_POLL_MS = 2000;
  const USAGE_POLL_MS = 30_000;
  /** A snapshot still marked running but untouched this long belongs to a run that never finished (app quit mid-turn). */
  const STALE_RUNNING_MS = 10 * 60_000;
  const {
    CATEGORIES, PALETTE, el, svg, fmt, pct, dur, cost, color, occupancy, donut, legendItem, readAppearance, fillIcons,
  } = window.PiContextUI;

  const MESSAGES = {
    en: {
      title: "Context Overview", subtitle: "Every conversation's context, token usage and compactions across PI-Desktop.",
      stats: "Overview", daily: "Token Usage", models: "By Model", fleet: "Conversations", composition: "Context Composition", tools: "Tool Calls",
      sortRecent: "Recent", sortPressure: "Fullest", sortRequests: "Busiest",
      colConversation: "Conversation", colContext: "Context", colTrend: "Trend", colRequests: "Requests", colCompactions: "Compacts", colUpdated: "Updated",
      tracked: "Tracked", running: "Running", requests: "Requests", turns: "Turns", input: "Input", output: "Output", cacheHit: "Cache Hit",
      compactions: "Compactions", activeTime: "Active Time", cost: "Cost", conversations: "Conversations",
      inRange: (days) => `last ${days} days`, trackedNote: "watched by this plugin", allNote: (n) => `${n} with usage`,
      failedN: (n) => `${n} failed`, overLimit: (n) => `${n} over 80%`,
      uncached: "Input", cacheRead: "Cache read", output2: "Output", turnsN: (n) => `${n} turns`, today: "Today",
      noUsage: "No completed turns in this range.", usageOff: "Daily usage needs the usage permission; showing conversations watched by this plugin.",
      filter: "Filter conversations", none: "—", noFleet: "No conversations yet. Send a message in any conversation and it shows up here.",
      noMatch: "No conversation matches the filter.",
      untitled: (id) => `Conversation ${id}`, noProject: "No project",
      ofWindow: (w) => `/ ${w}`, requestsN: (n) => `${n} requests`,
      composition2: "Current request", details: "Details", window: "Window", autoCompact: "Auto compact at", replyReserve: "Kept for the reply",
      totalInput: "Input sent", totalOutput: "Output", cacheHitRate: "Cache hit", ttft: "Avg TTFT", active: "Active time", tools2: "Tool calls", messages: "Messages",
      compositionMeta: (n) => `latest request of ${n} conversations`, toolsMeta: (n, e) => (e ? `${n} calls · ${e} failed` : `${n} calls`),
      failedShort: (n) => `${n} failed`, avg: (v) => `avg ${v}`,
      now: "just now", minutes: (n) => `${n}m ago`, hours: (n) => `${n}h ago`, days: (n) => `${n}d ago`,
      noBridge: "This page must be opened inside PI-Desktop.",
      footnote: "Context data comes from the PI Context agent extension and covers conversations since the plugin was installed. Daily usage comes from PI-Desktop's usage records.",
      categories: { system: "System Prompt", tools: "Tool Schemas", user: "User Messages", assistant: "Assistant", reasoning: "Reasoning", toolCalls: "Tool Calls", toolResults: "Tool Results", images: "Images", other: "Other" },
    },
    zh: {
      title: "上下文总览", subtitle: "所有会话的上下文占用、Token 用量与压缩情况。",
      stats: "总览", daily: "Token 用量", models: "按模型", fleet: "会话", composition: "上下文构成", tools: "工具调用",
      sortRecent: "最近", sortPressure: "最满", sortRequests: "最忙",
      colConversation: "会话", colContext: "上下文", colTrend: "趋势", colRequests: "请求", colCompactions: "压缩", colUpdated: "更新",
      tracked: "已追踪会话", running: "运行中", requests: "请求", turns: "轮次", input: "输入", output: "输出", cacheHit: "缓存命中",
      compactions: "压缩", activeTime: "活跃时长", cost: "费用", conversations: "会话",
      inRange: (days) => `最近 ${days} 天`, trackedNote: "由本插件记录", allNote: (n) => `${n} 个有用量`,
      failedN: (n) => `${n} 次失败`, overLimit: (n) => `${n} 个超过 80%`,
      uncached: "输入", cacheRead: "缓存读取", output2: "输出", turnsN: (n) => `${n} 轮`, today: "今天",
      noUsage: "这段时间没有已完成的轮次。", usageOff: "每日用量需要用量读取权限；当前只显示本插件记录的会话。",
      filter: "筛选会话", none: "—", noFleet: "还没有会话。在任意会话里发一条消息，它就会出现在这里。",
      noMatch: "没有匹配的会话。",
      untitled: (id) => `会话 ${id}`, noProject: "无项目",
      ofWindow: (w) => `/ ${w}`, requestsN: (n) => `${n} 次请求`,
      composition2: "当前请求", details: "详情", window: "窗口", autoCompact: "自动压缩阈值", replyReserve: "留给回复",
      totalInput: "累计输入", totalOutput: "累计输出", cacheHitRate: "缓存命中", ttft: "平均首字", active: "活跃时长", tools2: "工具调用", messages: "消息数",
      compositionMeta: (n) => `${n} 个会话的最新请求`, toolsMeta: (n, e) => (e ? `${n} 次 · ${e} 次失败` : `${n} 次`),
      failedShort: (n) => `${n} 次失败`, avg: (v) => `平均 ${v}`,
      now: "刚刚", minutes: (n) => `${n} 分钟前`, hours: (n) => `${n} 小时前`, days: (n) => `${n} 天前`,
      noBridge: "请在 PI-Desktop 内打开此页面。",
      footnote: "上下文数据来自 PI Context 的 agent 扩展，覆盖插件安装之后的会话；每日用量来自 PI-Desktop 的用量记录。",
      categories: { system: "系统提示词", tools: "工具定义", user: "用户消息", assistant: "助手消息", reasoning: "思考", toolCalls: "工具调用", toolResults: "工具结果", images: "图片", other: "其他" },
    },
  };
  const USAGE_COLORS = { input: "var(--c-assistant)", cacheRead: "color-mix(in srgb, var(--c-assistant) 35%, var(--track))", output: "var(--c-reasoning)" };

  let t = MESSAGES.en;
  let locale = null;
  let days = 14;
  let sessions = [];
  let sessionsMtime = null;
  let usage = null;
  let sort = "recent";
  let filter = "";
  const openRows = new Set();

  const $ = (id) => document.getElementById(id);

  const isRunning = (session) => session.running && Date.now() - (session.updatedAt ?? 0) < STALE_RUNNING_MS;
  const titleOf = (session) => usage?.titles?.[session.sessionId] || t.untitled(session.sessionId.slice(0, 8));
  const pressureColor = (ratio) => (ratio == null ? "var(--faint)" : ratio >= 0.8 ? "var(--bad)" : ratio >= 0.5 ? "var(--c-tools)" : "var(--good)");
  const ago = (at) => {
    if (!at) return t.none;
    const minutes = Math.floor((Date.now() - at) / 60_000);
    if (minutes < 1) return t.now;
    if (minutes < 60) return t.minutes(minutes);
    if (minutes < 48 * 60) return t.hours(Math.floor(minutes / 60));
    return t.days(Math.floor(minutes / 1440));
  };

  function applyAppearance(appearance) {
    const { base, locale: nextLocale } = readAppearance(appearance);
    document.documentElement.dataset.theme = base;
    if (nextLocale !== locale) {
      locale = nextLocale;
      t = MESSAGES[locale];
      document.documentElement.lang = locale === "zh" ? "zh-CN" : "en";
      document.title = t.title;
      for (const node of document.querySelectorAll("[data-i18n]")) node.textContent = t[node.dataset.i18n];
      $("fleetFilter").placeholder = t.filter;
    }
    render();
  }

  // ── Overview tiles ──────────────────────────────────────────────────────
  function renderTiles() {
    const sum = (pick) => sessions.reduce((total, session) => total + (pick(session) || 0), 0);
    const running = sessions.filter(isRunning).length;
    const full = sessions.filter((session) => (occupancy(session).ratio ?? 0) >= 0.8).length;
    const failed = sum((session) => session.compactFailures);
    const usageDays = usage?.available ? usage.days : null;
    const input = usageDays ? usageDays.reduce((total, day) => total + day.input, 0) : sum((session) => session.totals?.input);
    const cacheRead = usageDays ? usageDays.reduce((total, day) => total + day.cacheRead, 0) : sum((session) => session.totals?.cacheRead);
    const output = usageDays ? usageDays.reduce((total, day) => total + day.output, 0) : sum((session) => session.totals?.output);
    const turns = usageDays ? usageDays.reduce((total, day) => total + day.turns, 0) : sum((session) => session.turns);
    const rangeNote = usageDays ? t.inRange(days) : t.trackedNote;
    const tile = (value, label, note, tone) => el("div", { class: "tile" }, [
      el("b", { text: value, style: tone ? `color:${tone}` : "" }), el("span", { text: label }), note ? el("small", { text: note }) : null,
    ]);
    $("tiles").replaceChildren(
      tile(fmt(sessions.length), t.tracked, usage?.available ? t.allNote(usage.sessionCount) : t.trackedNote, "var(--c-assistant)"),
      tile(fmt(running), t.running, full ? t.overLimit(full) : null, running ? "var(--good)" : null),
      tile(fmt(sum((session) => session.requests)), t.requests, t.trackedNote, "var(--c-reasoning)"),
      tile(fmt(turns), t.turns, rangeNote),
      tile(fmt(input + cacheRead), t.input, rangeNote),
      tile(fmt(output), t.output, rangeNote),
      tile(input + cacheRead ? pct(cacheRead, input + cacheRead) : t.none, t.cacheHit, rangeNote, "var(--c-toolResults)"),
      tile(fmt(sum((session) => session.compactions)), t.compactions, failed ? t.failedN(failed) : null, failed ? "var(--bad)" : null),
      tile(dur(sum((session) => session.timing?.activeMs)), t.activeTime, t.trackedNote),
      tile(cost(sum((session) => session.totals?.cost)), t.cost, t.trackedNote),
    );
    $("statsMeta").textContent = usage?.available && usage.truncated ? "…" : "";
  }

  // ── Daily usage ─────────────────────────────────────────────────────────
  function renderDaily() {
    const host = $("daily");
    const legend = $("dailyLegend");
    if (!usage?.available) {
      host.replaceChildren(el("div", { class: "chart-empty", text: usage ? t.usageOff : "" }));
      legend.replaceChildren();
      $("dailyMeta").textContent = "";
      return;
    }
    const list = usage.days;
    const totals = list.map((day) => day.input + day.cacheRead + day.output);
    const max = Math.max(...totals, 1);
    const width = Math.max(host.clientWidth, 320);
    const height = 180;
    const pad = { l: 36, r: 6, t: 8, b: 20 };
    const plotW = width - pad.l - pad.r;
    const plotH = height - pad.t - pad.b;
    const step = plotW / list.length;
    const barW = Math.min(28, step * 0.62);
    const chart = svg("svg", { viewBox: `0 0 ${width} ${height}`, height });
    for (let index = 0; index <= 4; index += 1) {
      const y = pad.t + plotH - (plotH * index) / 4;
      chart.append(svg("line", { class: "grid", x1: pad.l, x2: width - pad.r, y1: y, y2: y }));
      chart.append(svg("text", { x: pad.l - 6, y: y + 3, "text-anchor": "end" }, fmt((max * index) / 4)));
    }
    const tip = el("div", { class: "tip", hidden: true });
    const labelEvery = Math.ceil(list.length / 15);
    list.forEach((day, index) => {
      const x = pad.l + step * index + (step - barW) / 2;
      const group = svg("g", { class: "day" });
      let y = pad.t + plotH;
      for (const key of ["input", "cacheRead", "output"]) {
        const h = (day[key] / max) * plotH;
        if (h <= 0) continue;
        y -= h;
        group.append(svg("rect", { x, y, width: barW, height: Math.max(h, 0.5), rx: 1.5, fill: USAGE_COLORS[key] }));
      }
      group.append(svg("rect", { x: pad.l + step * index, y: pad.t, width: step, height: plotH, fill: "transparent" }));
      const isToday = index === list.length - 1;
      if (index % labelEvery === 0 || isToday) {
        chart.append(svg("text", { x: x + barW / 2, y: height - 6, "text-anchor": "middle", class: isToday ? "today" : "" }, isToday ? t.today : day.date.slice(5).replace("-", "/")));
      }
      group.addEventListener("mouseenter", () => {
        tip.replaceChildren(
          el("b", { text: `${day.date} · ${t.turnsN(day.turns)}` }),
          ...[["input", t.uncached], ["cacheRead", t.cacheRead], ["output", t.output2]].map(([key, label]) => el("div", {}, [
            el("i", { style: `background:${USAGE_COLORS[key]}` }), label, el("span", { text: fmt(day[key]) }),
          ])),
        );
        tip.hidden = false;
        const left = Math.min(Math.max(x + barW / 2 - 70, 0), width - 150);
        tip.style.left = `${left}px`;
        tip.style.top = "4px";
      });
      group.addEventListener("mouseleave", () => { tip.hidden = true; });
      chart.append(group);
    });
    const any = totals.some((value) => value > 0);
    host.replaceChildren(chart, tip, any ? "" : el("div", { class: "chart-empty", text: t.noUsage }));
    const sums = list.reduce((acc, day) => ({ input: acc.input + day.input, cacheRead: acc.cacheRead + day.cacheRead, output: acc.output + day.output, turns: acc.turns + day.turns }), { input: 0, cacheRead: 0, output: 0, turns: 0 });
    legend.replaceChildren(...[["input", t.uncached], ["cacheRead", t.cacheRead], ["output", t.output2]].map(([key, label]) => el("li", {}, [
      el("i", { style: `background:${USAGE_COLORS[key]}` }), label, el("b", { text: fmt(sums[key]) }),
    ])));
    $("dailyMeta").textContent = `${t.inRange(days)} · ${t.turnsN(sums.turns)}`;
  }

  // ── Models ──────────────────────────────────────────────────────────────
  function renderModels() {
    let rows;
    if (usage?.available) {
      rows = usage.models.map((model) => ({ name: model.model, value: model.input + model.cacheRead + model.output, sub: t.turnsN(model.turns) }));
    } else {
      const byModel = new Map();
      for (const session of sessions) {
        const name = session.model?.name || session.model?.id || t.none;
        const entry = byModel.get(name) ?? { name, value: 0, count: 0 };
        entry.value += (session.totals?.input ?? 0) + (session.totals?.cacheRead ?? 0) + (session.totals?.output ?? 0);
        entry.count += 1;
        byModel.set(name, entry);
      }
      rows = [...byModel.values()].map((entry) => ({ name: entry.name, value: entry.value, sub: `${entry.count} ${t.conversations}` }));
    }
    rows.sort((a, b) => b.value - a.value);
    const top = rows.slice(0, 6);
    const rest = rows.slice(6).reduce((sum, row) => sum + row.value, 0);
    if (rest > 0) top.push({ name: "…", value: rest, sub: "" });
    const total = top.reduce((sum, row) => sum + row.value, 0);
    donut($("modelDonut"), top.map((row, index) => ({ value: row.value, color: PALETTE[index % PALETTE.length] })), fmt(total), "tokens");
    $("modelLegend").replaceChildren(...(top.length
      ? top.map((row, index) => legendItem(PALETTE[index % PALETTE.length], row.name, pct(row.value, total), fmt(row.value)))
      : [el("li", { class: "muted", text: t.none })]));
    $("modelsMeta").textContent = usage?.available ? t.inRange(days) : t.trackedNote;
  }

  // ── Fleet ───────────────────────────────────────────────────────────────
  function sparkline(points) {
    const w = 120;
    const h = 26;
    const chart = svg("svg", { class: "spark", viewBox: `0 0 ${w} ${h}`, preserveAspectRatio: "none" });
    if (points.length < 2) return chart;
    const max = Math.max(...points.map((point) => point.total), 1);
    const x = (index) => (index / (points.length - 1)) * (w - 2) + 1;
    const y = (value) => h - 2 - (value / max) * (h - 5);
    const line = points.map((point, index) => `${index ? "L" : "M"}${x(index).toFixed(1)},${y(point.total).toFixed(1)}`).join("");
    chart.append(svg("path", { class: "area", d: `${line}L${x(points.length - 1)},${h}L${x(0)},${h}Z` }));
    points.forEach((point, index) => {
      if (point.compacted) chart.append(svg("line", { class: "cut", x1: x(index), x2: x(index), y1: 0, y2: h }));
    });
    chart.append(svg("path", { class: "line", d: line }));
    return chart;
  }

  function fleetDetail(session) {
    const occ = occupancy(session);
    const current = session.current;
    const total = current?.total || 1;
    const bar = el("div", { class: "usage-bar" });
    if (current) {
      const scale = (occ.ratio ?? 1) / total;
      for (const category of CATEGORIES) {
        const value = current.categories?.[category] ?? 0;
        if (value > 0) bar.append(el("div", { style: `width:${value * scale * 100}%;background:${color(category)}`, title: `${t.categories[category]} ≈${fmt(value)}` }));
      }
      if (occ.contextWindow && occ.safeLimit != null && occ.safeLimit < occ.contextWindow) {
        bar.append(el("div", { class: "reserve", style: `width:${(1 - occ.safeLimit / occ.contextWindow) * 100}%` }));
      }
    }
    const legend = el("ul", { class: "legend" }, CATEGORIES.filter((category) => (current?.categories?.[category] ?? 0) > 0).map((category) => el("li", {}, [
      el("i", { style: `background:${color(category)}` }),
      el("span", { class: "name", text: t.categories[category] }),
      el("span", { class: "val", text: `≈${fmt(current.categories[category])}` }),
      el("span", { class: "pct", text: pct(current.categories[category], total) }),
    ])));
    const totals = session.totals ?? {};
    const sent = (totals.input ?? 0) + (totals.cacheRead ?? 0);
    const toolCalls = Object.values(session.tools ?? {}).reduce((sum, entry) => sum + entry.calls, 0);
    const requestsTimed = session.requests || 0;
    const kv = [
      [t.window, occ.contextWindow ? fmt(occ.contextWindow) : t.none],
      [t.autoCompact, occ.autoCompactAt != null ? fmt(occ.autoCompactAt) : t.none],
      [t.replyReserve, occ.contextWindow && occ.safeLimit != null ? fmt(occ.contextWindow - occ.safeLimit) : t.none],
      [t.messages, fmt(current?.messageCount)],
      [t.totalInput, fmt(sent)],
      [t.totalOutput, fmt(totals.output)],
      [t.cacheHitRate, sent ? pct(totals.cacheRead ?? 0, sent) : t.none],
      [t.ttft, session.timing?.ttftMs && requestsTimed ? dur(session.timing.ttftMs / requestsTimed) : t.none],
      [t.active, dur(session.timing?.activeMs)],
      [t.tools2, String(toolCalls)],
    ];
    return el("div", { class: "fleet-detail" }, [
      el("div", {}, [el("h3", { text: t.composition2 }), bar, legend]),
      el("div", {}, [el("h3", { text: t.details }), el("dl", { class: "kv" }, kv.flatMap(([key, value]) => [el("dt", { text: key }), el("dd", { text: value })]))]),
    ]);
  }

  function renderFleet() {
    const query = filter.trim().toLowerCase();
    let list = sessions.filter((session) => !query || [titleOf(session), session.project, session.cwd, session.model?.name, session.model?.id, session.sessionId]
      .some((value) => value && String(value).toLowerCase().includes(query)));
    if (sort === "pressure") list = [...list].sort((a, b) => (occupancy(b).ratio ?? 0) - (occupancy(a).ratio ?? 0));
    else if (sort === "requests") list = [...list].sort((a, b) => b.requests - a.requests);
    $("fleetCount").textContent = String(sessions.length);
    if (!list.length) {
      $("fleet").replaceChildren(el("div", { class: "fleet-empty", text: sessions.length ? t.noMatch : t.noFleet }));
      return;
    }
    $("fleet").replaceChildren(...list.map((session) => {
      const occ = occupancy(session);
      const tone = pressureColor(occ.ratio);
      const occBar = el("div", { class: "occ-bar" }, [el("div", { style: `width:${(occ.ratio ?? 0) * 100}%;background:${tone}` })]);
      if (occ.contextWindow && occ.autoCompactAt) occBar.append(el("div", { class: "tick", style: `left:${(occ.autoCompactAt / occ.contextWindow) * 100}%` }));
      const row = el("details", { class: "fleet-row", ...(openRows.has(session.sessionId) ? { open: "" } : {}) }, [
        el("summary", {}, [
          el("div", { class: "conv" }, [
            el("span", { class: `dot${isRunning(session) ? " on" : ""}` }),
            el("div", { class: "conv-text" }, [
              el("b", { text: titleOf(session), title: titleOf(session) }),
              el("span", { text: [session.project || t.noProject, session.model?.name || session.model?.id].filter(Boolean).join(" · "), title: session.cwd ?? "" }),
            ]),
          ]),
          el("div", { class: "occ" }, [
            el("div", { class: "occ-top" }, [
              el("span", {}, [el("b", { text: fmt(occ.tokens) }), el("span", { class: "muted", text: occ.contextWindow ? ` ${t.ofWindow(fmt(occ.contextWindow))}` : "" })]),
              el("b", { text: occ.usedPercent == null ? t.none : `${occ.usedPercent}%`, style: `color:${tone}` }),
            ]),
            occBar,
          ]),
          sparkline(session.spark ?? []),
          el("span", { class: "cell-num", text: fmt(session.requests) }),
          el("span", { class: `cell-num${session.compactions ? "" : " zero"}`, text: String(session.compactions), title: session.compactFailures ? t.failedShort(session.compactFailures) : "" }),
          el("span", { class: "cell-time", text: ago(session.updatedAt) }),
        ]),
      ]);
      row.addEventListener("toggle", () => {
        if (row.open) {
          openRows.add(session.sessionId);
          if (!row.querySelector(".fleet-detail")) row.append(fleetDetail(session));
        } else openRows.delete(session.sessionId);
      });
      if (row.open) row.append(fleetDetail(session));
      return row;
    }));
  }

  // ── Composition and tools ───────────────────────────────────────────────
  function renderComposition() {
    const sums = Object.fromEntries(CATEGORIES.map((category) => [category, 0]));
    let counted = 0;
    for (const session of sessions) {
      if (!session.current?.categories) continue;
      counted += 1;
      for (const category of CATEGORIES) sums[category] += session.current.categories[category] ?? 0;
    }
    const used = CATEGORIES.filter((category) => sums[category] > 0);
    const total = used.reduce((sum, category) => sum + sums[category], 0);
    donut($("compositionDonut"), used.map((category) => ({ value: sums[category], color: color(category) })), fmt(total), "tokens");
    $("compositionLegend").replaceChildren(...(used.length
      ? used.map((category) => legendItem(color(category), t.categories[category], pct(sums[category], total), `≈${fmt(sums[category])}`))
      : [el("li", { class: "muted", text: t.none })]));
    $("compositionMeta").textContent = t.compositionMeta(counted);
  }

  function renderTools() {
    const byTool = new Map();
    for (const session of sessions) {
      for (const [name, entry] of Object.entries(session.tools ?? {})) {
        const total = byTool.get(name) ?? { calls: 0, errors: 0, ms: 0 };
        total.calls += entry.calls ?? 0;
        total.errors += entry.errors ?? 0;
        total.ms += entry.ms ?? 0;
        byTool.set(name, total);
      }
    }
    const rows = [...byTool.entries()].sort((a, b) => b[1].calls - a[1].calls).slice(0, 12);
    const max = Math.max(...rows.map(([, entry]) => entry.calls), 1);
    const calls = [...byTool.values()].reduce((sum, entry) => sum + entry.calls, 0);
    const errors = [...byTool.values()].reduce((sum, entry) => sum + entry.errors, 0);
    $("toolsMeta").textContent = t.toolsMeta(calls, errors);
    $("tools").replaceChildren(...(rows.length ? rows.map(([name, entry], index) => {
      const ok = entry.calls - entry.errors;
      return el("div", { class: "bar-row" }, [
        el("span", { class: "name", text: name, title: name }),
        el("div", { class: "track" }, [
          el("div", { style: `width:${(ok / max) * 100}%;background:${PALETTE[index % PALETTE.length]}` }),
          entry.errors ? el("div", { style: `width:${(entry.errors / max) * 100}%;background:var(--bad)` }) : null,
        ]),
        el("span", { class: "val", text: String(entry.calls) }),
        el("span", { class: `sub${entry.errors ? " err" : ""}`, text: entry.errors ? t.failedShort(entry.errors) : t.avg(dur(entry.ms / Math.max(entry.calls, 1))) }),
      ]);
    }) : [el("div", { class: "muted", text: t.none })]));
  }

  function render() {
    renderTiles();
    renderDaily();
    renderModels();
    renderFleet();
    renderComposition();
    renderTools();
  }

  // ── Data ────────────────────────────────────────────────────────────────
  let pollingSessions = false;
  async function pollSessions() {
    if (pollingSessions || !bridge || document.hidden) return;
    pollingSessions = true;
    try {
      const result = await bridge.invoke("overview.sessions", { since: sessionsMtime });
      if (result && !result.unchanged) {
        sessions = result.sessions ?? [];
        sessionsMtime = result.mtime;
        renderTiles();
        renderFleet();
        renderComposition();
        renderTools();
        if (!usage?.available) renderModels();
      }
    } catch (error) {
      console.warn("[pi-context] overview read failed", error);
    } finally {
      pollingSessions = false;
    }
  }

  async function pollUsage() {
    if (!bridge || document.hidden) return;
    try {
      usage = await bridge.invoke("overview.usage", { days });
    } catch (error) {
      usage = { available: false, reason: String(error?.message ?? error) };
    }
    render();
  }

  async function start() {
    fillIcons();
    if (!bridge) {
      applyAppearance(null);
      $("empty").textContent = t.noBridge;
      $("empty").hidden = false;
      $("app").hidden = true;
      return;
    }
    bridge.on("appearance:changed", applyAppearance);
    applyAppearance(await bridge.invoke("app.getAppearance").catch(() => null));
    for (const button of $("range").querySelectorAll("button")) {
      button.addEventListener("click", () => {
        days = Number(button.dataset.days);
        for (const other of $("range").querySelectorAll("button")) other.classList.toggle("active", other === button);
        pollUsage();
      });
    }
    for (const button of $("fleetSort").querySelectorAll("button")) {
      button.addEventListener("click", () => {
        sort = button.dataset.sort;
        for (const other of $("fleetSort").querySelectorAll("button")) other.classList.toggle("active", other === button);
        renderFleet();
      });
    }
    $("fleetFilter").addEventListener("input", (event) => {
      filter = event.target.value;
      renderFleet();
    });
    let resizeTimer = 0;
    window.addEventListener("resize", () => {
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(renderDaily, 80);
    });
    document.addEventListener("visibilitychange", () => {
      pollSessions();
      pollUsage();
    });
    await Promise.all([pollSessions(), pollUsage()]);
    setInterval(pollSessions, SESSIONS_POLL_MS);
    setInterval(pollUsage, USAGE_POLL_MS);
  }

  start();
})();
