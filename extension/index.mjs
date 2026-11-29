/**
 * PI Context — agent-side recorder.
 *
 * Runs inside the PI-Desktop agent sidecar as a trusted extension. It watches
 * what each conversation actually sends to the model (`before_provider_request`),
 * what the runtime reports about the window (`ctx.getContextUsage()`), the
 * provider usage of every reply, tool runs and compactions, and writes one
 * snapshot per conversation into the plugin's data directory. The work panel
 * view reads those snapshots through the plugin's own main process.
 *
 * It only observes: every handler returns nothing, so requests are never changed.
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { analyzeRequest } from "./analyze.mjs";

const SNAPSHOT_VERSION = 1;
/** Full request bodies kept per conversation (each one is its own file). */
const KEEP_REQUEST_DETAILS = 40;
/** Rows kept in the trend; older rows are dropped from the snapshot. */
const KEEP_TREND = 400;
const KEEP_EVENTS = 200;
const WRITE_DELAY_MS = 250;

/** The directory this plugin's main process sees as `pi.plugin.getDataPath()`. */
function resolveDataDir() {
  try {
    let dir = dirname(fileURLToPath(import.meta.url));
    for (let depth = 0; depth < 6; depth += 1) {
      const kind = dirname(dir);
      if (basename(dirname(kind)) === "plugins" && existsSync(join(dir, "manifest.json"))) {
        const id = JSON.parse(readFileSync(join(dir, "manifest.json"), "utf8")).id;
        if (typeof id === "string" && id) {
          return join(dirname(kind), "data", id.replace(/[^a-zA-Z0-9._-]/g, "_"));
        }
      }
      dir = dirname(dir);
    }
  } catch {
    // Fall through to the shared fallback below.
  }
  return join(tmpdir(), "pi-context-data");
}

const dataDir = resolveDataDir();
const sessionsDir = join(dataDir, "sessions");

function safeId(id) {
  return String(id).replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 160);
}

function writeJson(file, value) {
  mkdirSync(dirname(file), { recursive: true });
  const temp = `${file}.${process.pid}.tmp`;
  writeFileSync(temp, JSON.stringify(value));
  renameSync(temp, file);
}

/** One state per conversation. Module state is shared by every session's runner. */
const states = new Map();

function loadState(sessionId) {
  let state = states.get(sessionId);
  if (state) return state;
  state = {
    version: SNAPSHOT_VERSION,
    sessionId,
    createdAt: Date.now(),
    updatedAt: Date.now(),
    seq: 0,
    cwd: null,
    model: null,
    usage: null,
    systemPromptTokens: null,
    toolCount: null,
    current: null,
    trend: [],
    events: [],
    tools: {},
    turns: 0,
    running: false,
    totals: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, cost: 0, requests: 0 },
    timing: { activeMs: 0, ttftMs: 0, streamMs: 0, toolMs: 0, firstTokens: 0 },
  };
  // Resume the counters a previous app run wrote, so a restart does not reset the view.
  try {
    const file = join(sessionsDir, `${safeId(sessionId)}.json`);
    if (existsSync(file)) {
      const saved = JSON.parse(readFileSync(file, "utf8"));
      if (saved?.version === SNAPSHOT_VERSION) state = { ...state, ...saved, timing: { ...state.timing, ...saved.timing }, running: false };
    }
  } catch {
    // A damaged snapshot starts over.
  }
  states.set(sessionId, state);
  return state;
}

const pendingWrites = new Map();

function scheduleWrite(state) {
  state.updatedAt = Date.now();
  if (pendingWrites.has(state.sessionId)) return;
  pendingWrites.set(
    state.sessionId,
    setTimeout(() => {
      pendingWrites.delete(state.sessionId);
      try {
        writeJson(join(sessionsDir, `${safeId(state.sessionId)}.json`), state);
      } catch (error) {
        console.warn(`[pi-context] snapshot write failed: ${error?.message ?? error}`);
      }
    }, WRITE_DELAY_MS),
  );
}

function pruneDetails(sessionId, keepFromSeq) {
  const dir = join(sessionsDir, safeId(sessionId));
  try {
    for (const name of readdirSync(dir)) {
      const seq = Number(/^req-(\d+)\.json$/.exec(name)?.[1]);
      if (Number.isFinite(seq) && seq < keepFromSeq) rmSync(join(dir, name), { force: true });
    }
  } catch {
    // Nothing to prune yet.
  }
}

function sessionIdOf(ctx) {
  try {
    const id = ctx?.sessionManager?.getSessionId?.();
    return typeof id === "string" && id ? id : null;
  } catch {
    return null;
  }
}

function readUsage(ctx) {
  try {
    const usage = ctx?.getContextUsage?.();
    if (!usage) return null;
    return {
      tokens: typeof usage.tokens === "number" ? usage.tokens : null,
      // PI-Desktop reports its safe request limit here (window minus the
      // reply reserve); the model window itself comes from `ctx.model`.
      safeLimit: typeof usage.contextWindow === "number" ? usage.contextWindow : null,
      autoCompactAt: typeof usage.autoCompactAt === "number" ? usage.autoCompactAt : null,
    };
  } catch {
    return null;
  }
}

function modelOf(ctx) {
  try {
    const model = ctx?.model;
    if (!model || typeof model !== "object") return null;
    return {
      provider: typeof model.provider === "string" ? model.provider : null,
      id: typeof model.id === "string" ? model.id : null,
      name: typeof model.name === "string" ? model.name : null,
      contextWindow: typeof model.contextWindow === "number" ? model.contextWindow : null,
      maxTokens: typeof model.maxTokens === "number" ? model.maxTokens : null,
      cost: model.cost && typeof model.cost === "object" ? model.cost : null,
    };
  } catch {
    return null;
  }
}

function refresh(state, ctx) {
  if (typeof ctx?.cwd === "string" && ctx.cwd) state.cwd = ctx.cwd;
  const usage = readUsage(ctx);
  if (usage) state.usage = usage;
  const model = modelOf(ctx);
  if (model) state.model = model;
}

function pushEvent(state, event) {
  state.events.push({ at: Date.now(), seq: state.seq, ...event });
  if (state.events.length > KEEP_EVENTS) state.events.splice(0, state.events.length - KEEP_EVENTS);
}

function num(value) {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

export default function piContext(pi) {
  pi.on("session_start", (_event, ctx) => {
    const id = sessionIdOf(ctx);
    if (!id) return;
    const state = loadState(id);
    refresh(state, ctx);
    scheduleWrite(state);
  });

  pi.on("agent_start", (_event, ctx) => {
    const id = sessionIdOf(ctx);
    if (!id) return;
    const state = loadState(id);
    state.running = true;
    state.turns += 1;
    state.agentStartedAt = Date.now();
    refresh(state, ctx);
    scheduleWrite(state);
  });

  pi.on("before_provider_request", (event, ctx) => {
    const id = sessionIdOf(ctx);
    if (!id) return;
    const state = loadState(id);
    refresh(state, ctx);
    let analysis;
    try {
      analysis = analyzeRequest(event?.payload);
    } catch (error) {
      console.warn(`[pi-context] could not read a request: ${error?.message ?? error}`);
      return;
    }
    state.seq += 1;
    const previous = state.current;
    const compactedSince = state.events.some((item) => item.type === "compact" && item.seq === state.seq - 1 && !item.consumed);
    for (const item of state.events) if (item.type === "compact" && item.seq === state.seq - 1) item.consumed = true;
    const row = {
      seq: state.seq,
      at: Date.now(),
      turn: state.turns,
      format: analysis.format,
      model: analysis.model ?? state.model?.id ?? null,
      categories: analysis.categories,
      total: analysis.total,
      messageCount: analysis.messageCount,
      delta: previous ? analysis.total - previous.total : analysis.total,
      compacted: compactedSince,
      usage: null,
      ttftMs: null,
      durationMs: null,
    };
    state.requestStartedAt = row.at;
    state.firstTokenAt = null;
    state.current = row;
    state.systemPromptTokens = analysis.categories.system;
    state.toolCount = analysis.toolCount;
    state.trend.push(row);
    if (state.trend.length > KEEP_TREND) state.trend.splice(0, state.trend.length - KEEP_TREND);
    try {
      writeJson(join(sessionsDir, safeId(id), `req-${state.seq}.json`), {
        seq: state.seq,
        at: row.at,
        format: analysis.format,
        model: row.model,
        categories: analysis.categories,
        total: analysis.total,
        items: analysis.items,
      });
      if (state.seq % 10 === 0) pruneDetails(id, state.seq - KEEP_REQUEST_DETAILS + 1);
    } catch (error) {
      console.warn(`[pi-context] request write failed: ${error?.message ?? error}`);
    }
    scheduleWrite(state);
  });

  pi.on("message_update", (event, ctx) => {
    if (event?.message?.role !== "assistant") return;
    const id = sessionIdOf(ctx);
    if (!id) return;
    const state = states.get(id);
    if (!state || state.firstTokenAt || !state.requestStartedAt) return;
    state.firstTokenAt = Date.now();
    if (state.current && state.current.ttftMs == null) {
      state.current.ttftMs = state.firstTokenAt - state.requestStartedAt;
      state.timing.ttftMs += state.current.ttftMs;
      state.timing.firstTokens += 1;
    }
  });

  pi.on("message_end", (event, ctx) => {
    const message = event?.message;
    if (!message || message.role !== "assistant") return;
    const id = sessionIdOf(ctx);
    if (!id) return;
    const state = loadState(id);
    refresh(state, ctx);
    if (state.requestStartedAt && state.current && state.current.durationMs == null) {
      const now = Date.now();
      state.current.durationMs = now - state.requestStartedAt;
      const first = state.firstTokenAt ?? state.requestStartedAt;
      if (state.current.ttftMs == null) {
        state.current.ttftMs = first - state.requestStartedAt;
        state.timing.ttftMs += state.current.ttftMs;
        state.timing.firstTokens += 1;
      }
      state.timing.streamMs += now - first;
      state.requestStartedAt = null;
    }
    const usage = message.usage;
    if (usage && typeof usage === "object") {
      const row = {
        input: num(usage.input),
        output: num(usage.output),
        cacheRead: num(usage.cacheRead),
        cacheWrite: num(usage.cacheWrite),
        cost: num(usage.cost?.total),
      };
      if (state.current && !state.current.usage) state.current.usage = row;
      state.totals.input += row.input;
      state.totals.output += row.output;
      state.totals.cacheRead += row.cacheRead;
      state.totals.cacheWrite += row.cacheWrite;
      state.totals.cost += row.cost;
      state.totals.requests += 1;
    }
    scheduleWrite(state);
  });

  const started = new Map();
  pi.on("tool_execution_start", (event) => {
    if (event?.toolCallId) started.set(event.toolCallId, Date.now());
  });
  pi.on("tool_execution_end", (event, ctx) => {
    const id = sessionIdOf(ctx);
    if (!id) return;
    const state = loadState(id);
    const name = typeof event?.toolName === "string" ? event.toolName : "tool";
    const entry = state.tools[name] ?? { calls: 0, errors: 0, ms: 0 };
    entry.calls += 1;
    if (event?.isError) entry.errors += 1;
    const begin = event?.toolCallId ? started.get(event.toolCallId) : undefined;
    if (begin) {
      entry.ms += Date.now() - begin;
      state.timing.toolMs += Date.now() - begin;
      started.delete(event.toolCallId);
    }
    state.tools[name] = entry;
    scheduleWrite(state);
  });

  pi.on("session_before_compact", (event, ctx) => {
    const id = sessionIdOf(ctx);
    if (!id) return;
    const state = loadState(id);
    state.compactingFrom = readUsage(ctx)?.tokens ?? state.current?.total ?? null;
    state.compactReason = typeof event?.reason === "string" ? event.reason : null;
  });

  const onCompact = (type) => (event, ctx) => {
    const id = sessionIdOf(ctx);
    if (!id) return;
    const state = loadState(id);
    refresh(state, ctx);
    pushEvent(state, {
      type,
      reason: typeof event?.reason === "string" ? event.reason : state.compactReason ?? null,
      before: state.compactingFrom ?? null,
      after: type === "compact" ? state.usage?.tokens ?? null : null,
    });
    state.compactingFrom = undefined;
    state.compactReason = undefined;
    scheduleWrite(state);
  };
  pi.on("session_compact", onCompact("compact"));
  pi.on("session_compact_failed", onCompact("compact_failed"));

  const settle = (_event, ctx) => {
    const id = sessionIdOf(ctx);
    if (!id) return;
    const state = loadState(id);
    if (state.running && state.agentStartedAt) state.timing.activeMs += Date.now() - state.agentStartedAt;
    state.agentStartedAt = null;
    state.running = false;
    refresh(state, ctx);
    scheduleWrite(state);
  };
  pi.on("turn_end", (_event, ctx) => {
    const id = sessionIdOf(ctx);
    if (!id) return;
    const state = loadState(id);
    refresh(state, ctx);
    scheduleWrite(state);
  });
  pi.on("agent_end", settle);
  pi.on("session_shutdown", settle);
}
