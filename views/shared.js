/* PI Context — helpers shared by the conversation view and the overview page. */
(() => {
  "use strict";

  const CATEGORIES = ["system", "tools", "user", "assistant", "reasoning", "toolCalls", "toolResults", "images", "other"];
  const PALETTE = ["#14b8a6", "#3b82f6", "#a855f7", "#f59e0b", "#22c55e", "#ec4899", "#6366f1", "#f97316", "#0ea5e9", "#84cc16"];

  const ICONS = {
    stats: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><ellipse cx="12" cy="5" rx="9" ry="3"/><path d="M3 5v14a9 3 0 0 0 18 0V5"/><path d="M3 12a9 3 0 0 0 18 0"/></svg>',
    gauge: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m12 14 4-4"/><path d="M3.34 19a10 10 0 1 1 17.32 0"/></svg>',
    pie: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12c.552 0 1.005-.449.95-.998a10 10 0 0 0-8.953-8.951c-.55-.055-.998.398-.998.95v8a1 1 0 0 0 1 1z"/><path d="M21.21 15.89A10 10 0 1 1 8 2.83"/></svg>',
    clock: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/></svg>',
    timeline: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 3v16a2 2 0 0 0 2 2h16"/><path d="M7 16V9"/><path d="M12 16V5"/><path d="M17 16v-3"/></svg>',
    layers: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m12.83 2.18a2 2 0 0 0-1.66 0L2.6 6.08a1 1 0 0 0 0 1.83l8.58 3.91a2 2 0 0 0 1.66 0l8.58-3.9a1 1 0 0 0 0-1.83Z"/><path d="m22 17.65-9.17 4.16a2 2 0 0 1-1.66 0L2 17.65"/><path d="m22 12.65-9.17 4.16a2 2 0 0 1-1.66 0L2 12.65"/></svg>',
    chats: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 9a2 2 0 0 1-2 2H6l-4 4V4a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2z"/><path d="M18 9h2a2 2 0 0 1 2 2v11l-4-4h-6a2 2 0 0 1-2-2v-1"/></svg>',
    cpu: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="4" width="16" height="16" rx="2"/><rect x="9" y="9" width="6" height="6"/><path d="M15 2v2M15 20v2M2 15h2M2 9h2M20 15h2M20 9h2M9 2v2M9 20v2"/></svg>',
    wrench: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z"/></svg>',
  };
  const CHEVRON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="m9 18 6-6-6-6"/></svg>';

  const el = (tag, attrs = {}, children = []) => {
    const node = document.createElement(tag);
    for (const [key, value] of Object.entries(attrs)) {
      if (value === undefined || value === null || value === false) continue;
      if (key === "class") node.className = value;
      else if (key === "text") node.textContent = value;
      else if (key === "html") node.innerHTML = value;
      else if (key === "style") node.style.cssText = value;
      else if (key.startsWith("on")) node.addEventListener(key.slice(2), value);
      else node.setAttribute(key, value);
    }
    for (const child of children) if (child !== null && child !== undefined && child !== false) node.append(child);
    return node;
  };
  const svg = (tag, attrs = {}, text) => {
    const node = document.createElementNS("http://www.w3.org/2000/svg", tag);
    for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, String(value));
    if (text !== undefined) node.textContent = text;
    return node;
  };

  const fmt = (value) => {
    if (typeof value !== "number" || !Number.isFinite(value)) return "–";
    const abs = Math.abs(value);
    if (abs >= 1_000_000_000) return `${(value / 1_000_000_000).toFixed(1)}B`;
    if (abs >= 1_000_000) return `${(value / 1_000_000).toFixed(abs >= 10_000_000 ? 0 : 1)}M`;
    if (abs >= 1000) return `${(value / 1000).toFixed(abs >= 100_000 ? 0 : 1)}k`;
    return String(Math.round(value));
  };
  const signed = (value) => (value > 0 ? `+${fmt(value)}` : value < 0 ? `−${fmt(-value)}` : "0");
  const pct = (value, total) => {
    if (!total) return "0%";
    const p = (value / total) * 100;
    if (p > 0 && p < 0.1) return "<0.1%";
    return `${p < 10 ? p.toFixed(1) : Math.round(p)}%`;
  };
  const dur = (ms) => {
    if (typeof ms !== "number" || !Number.isFinite(ms)) return "–";
    if (ms < 1000) return `${Math.round(ms)}ms`;
    const s = ms / 1000;
    if (s < 60) return `${s.toFixed(s < 10 ? 1 : 0)}s`;
    const m = Math.floor(s / 60);
    if (m < 60) return `${m}m${String(Math.round(s % 60)).padStart(2, "0")}s`;
    return `${Math.floor(m / 60)}h${String(m % 60).padStart(2, "0")}m`;
  };
  const cost = (value) => (value > 0 ? `$${value.toFixed(value < 1 ? 3 : 2)}` : "–");
  const color = (category) => `var(--c-${category})`;
  const deltaClass = (value) => (value > 0 ? "up" : value < 0 ? "down" : "");

  /**
   * How full a conversation's context is. The window is the model's own window
   * (what the composer ring uses); `safeLimit` is the point past which PI-Desktop
   * will not send a request, the rest is kept for the reply. Snapshots written
   * before `safeLimit` existed stored that limit as `usage.contextWindow`.
   */
  function occupancy(snapshot) {
    const usage = snapshot?.usage ?? {};
    const modelWindow = snapshot?.model?.contextWindow ?? null;
    const legacyLimit = usage.safeLimit == null ? usage.contextWindow ?? null : null;
    const contextWindow = modelWindow ?? legacyLimit;
    const safeLimit = usage.safeLimit ?? (modelWindow && legacyLimit && legacyLimit < modelWindow ? legacyLimit : null);
    const tokens = usage.tokens ?? snapshot?.current?.total ?? 0;
    const ratio = contextWindow ? Math.min(1, tokens / contextWindow) : null;
    return {
      tokens,
      contextWindow,
      safeLimit,
      autoCompactAt: usage.autoCompactAt ?? null,
      ratio,
      usedPercent: ratio == null ? null : Math.round(ratio * 100),
    };
  }

  function donut(host, segments, centerValue, centerLabel) {
    const r = 15.5;
    const c = 2 * Math.PI * r;
    const total = segments.reduce((sum, segment) => sum + segment.value, 0) || 1;
    const chart = svg("svg", { viewBox: "0 0 40 40" });
    chart.append(svg("circle", { cx: 20, cy: 20, r, fill: "none", stroke: "var(--track)", "stroke-width": 5 }));
    let offset = 0;
    const gap = segments.filter((segment) => segment.value > 0).length > 1 ? 0.6 : 0;
    for (const segment of segments) {
      if (segment.value <= 0) continue;
      const len = (segment.value / total) * c;
      chart.append(svg("circle", {
        cx: 20, cy: 20, r, fill: "none", stroke: segment.color, "stroke-width": 5,
        "stroke-dasharray": `${Math.max(len - gap, 0.3)} ${c}`, "stroke-dashoffset": -offset,
      }));
      offset += len;
    }
    host.replaceChildren(chart, el("div", { class: "center" }, [el("b", { text: centerValue }), el("span", { text: centerLabel })]));
  }
  const legendItem = (colorValue, name, percentText, sub) => el("li", {}, [
    el("i", { style: `background:${colorValue}` }), el("span", { class: "name", text: name, title: name }), el("span", { class: "pct", text: percentText }), el("span", { class: "sub", text: sub }),
  ]);

  /** Theme and language from the host appearance payload. */
  function readAppearance(appearance) {
    const base = appearance?.base === "light" || appearance?.base === "dark"
      ? appearance.base
      : window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
    const locale = String(appearance?.locale ?? navigator.language ?? "en").toLowerCase().startsWith("zh") ? "zh" : "en";
    return { base, locale };
  }

  function fillIcons(root = document) {
    for (const node of root.querySelectorAll("[data-icon]")) node.innerHTML = ICONS[node.dataset.icon] ?? "";
  }

  window.PiContextUI = {
    CATEGORIES, PALETTE, ICONS, CHEVRON,
    el, svg, fmt, signed, pct, dur, cost, color, deltaClass, occupancy, donut, legendItem, readAppearance, fillIcons,
  };
})();
