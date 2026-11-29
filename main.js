/**
 * PI Context — plugin main process.
 *
 * Serves the snapshots the agent extension writes to the two views: the
 * per-conversation work panel view and the global overview page. Host injects
 * global `pi`.
 */
const { existsSync, readFileSync, readdirSync, statSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { basename, join } = require("node:path");

const SPARK_POINTS = 40;
const USAGE_CACHE_MS = 15_000;
const USAGE_MAX_PAGES = 20;

let dataDirs = [];

function safeId(id) {
  return String(id).replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 160);
}

function sessionFile(sessionId) {
  for (const dir of dataDirs) {
    const file = join(dir, "sessions", `${safeId(sessionId)}.json`);
    if (existsSync(file)) return { dir, file };
  }
  return null;
}

function readJson(file) {
  return JSON.parse(readFileSync(file, "utf8"));
}

function invalid(message) {
  return Object.assign(new Error(message), { code: "INVALID_ARGUMENT" });
}

/** Every snapshot file across the data directories, newest copy of each session. */
function snapshotFiles() {
  const files = new Map();
  for (const dir of dataDirs) {
    const sessions = join(dir, "sessions");
    let names = [];
    try {
      names = readdirSync(sessions);
    } catch {
      continue;
    }
    for (const name of names) {
      if (!name.endsWith(".json")) continue;
      const file = join(sessions, name);
      let mtime = 0;
      try {
        mtime = statSync(file).mtimeMs;
      } catch {
        continue;
      }
      const previous = files.get(name);
      if (!previous || previous.mtime < mtime) files.set(name, { file, mtime });
    }
  }
  return [...files.values()];
}

/** The part of a snapshot the overview needs; full request rows stay on disk. */
function summarize(snapshot) {
  const trend = Array.isArray(snapshot.trend) ? snapshot.trend : [];
  const events = Array.isArray(snapshot.events) ? snapshot.events : [];
  return {
    sessionId: snapshot.sessionId,
    cwd: snapshot.cwd ?? null,
    project: snapshot.cwd ? basename(snapshot.cwd) : null,
    model: snapshot.model ?? null,
    usage: snapshot.usage ?? null,
    current: snapshot.current
      ? {
          seq: snapshot.current.seq,
          at: snapshot.current.at,
          total: snapshot.current.total,
          categories: snapshot.current.categories,
          messageCount: snapshot.current.messageCount,
        }
      : null,
    toolCount: snapshot.toolCount ?? null,
    running: Boolean(snapshot.running),
    agentStartedAt: snapshot.agentStartedAt ?? null,
    turns: snapshot.turns ?? 0,
    requests: snapshot.seq ?? 0,
    totals: snapshot.totals ?? null,
    timing: snapshot.timing ?? null,
    tools: snapshot.tools ?? {},
    compactions: events.filter((event) => event.type === "compact").length,
    compactFailures: events.filter((event) => event.type === "compact_failed").length,
    spark: trend.slice(-SPARK_POINTS).map((row) => ({ seq: row.seq, total: row.total, compacted: Boolean(row.compacted) })),
    createdAt: snapshot.createdAt ?? null,
    updatedAt: snapshot.updatedAt ?? null,
  };
}

function readOverview(since) {
  const files = snapshotFiles();
  const mtime = files.reduce((max, entry) => Math.max(max, entry.mtime), 0) + files.length;
  if (typeof since === "number" && since === mtime) return { unchanged: true, mtime };
  const sessions = [];
  for (const entry of files) {
    try {
      const snapshot = readJson(entry.file);
      if (snapshot && typeof snapshot.sessionId === "string") sessions.push(summarize(snapshot));
    } catch {
      // A snapshot being replaced right now is picked up on the next poll.
    }
  }
  sessions.sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0));
  return { sessions, mtime };
}

function localDay(ms) {
  const date = new Date(ms);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

const usageCache = new Map();

/**
 * Completed-turn usage from PI-Desktop (`usage.read`), including conversations
 * from before this plugin was installed. Counters and titles only.
 */
async function readUsage(days) {
  const span = Math.min(Math.max(Math.round(days) || 14, 1), 90);
  const cached = usageCache.get(span);
  if (cached && Date.now() - cached.at < USAGE_CACHE_MS) return cached.value;
  if (typeof pi?.usage?.listTurns !== "function") return { available: false };
  const start = new Date();
  start.setHours(0, 0, 0, 0);
  start.setDate(start.getDate() - (span - 1));
  const fromMs = start.getTime();
  const byDay = new Map();
  for (let index = 0; index < span; index += 1) {
    const day = new Date(fromMs);
    day.setDate(day.getDate() + index);
    byDay.set(localDay(day.getTime()), { date: localDay(day.getTime()), turns: 0, input: 0, output: 0, cacheRead: 0, cacheWrite: 0 });
  }
  const models = new Map();
  const titles = {};
  const sessions = new Map();
  let cursor;
  let truncated = false;
  try {
    for (let page = 0; page < USAGE_MAX_PAGES; page += 1) {
      const result = await pi.usage.listTurns({ fromMs, toMs: Date.now(), limit: 500, ...(cursor ? { cursor } : {}) });
      for (const turn of result?.turns ?? []) {
        const day = byDay.get(localDay(turn.endedAt));
        if (day) {
          day.turns += 1;
          day.input += turn.inputTokens;
          day.output += turn.outputTokens;
          day.cacheRead += turn.cacheReadTokens;
          day.cacheWrite += turn.cacheWriteTokens;
        }
        const key = turn.modelId ?? "unknown";
        const model = models.get(key) ?? { model: key, provider: turn.providerId, turns: 0, input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };
        model.turns += 1;
        model.input += turn.inputTokens;
        model.output += turn.outputTokens;
        model.cacheRead += turn.cacheReadTokens;
        model.cacheWrite += turn.cacheWriteTokens;
        models.set(key, model);
        if (turn.sessionTitle) titles[turn.sessionId] = turn.sessionTitle;
        sessions.set(turn.sessionId, (sessions.get(turn.sessionId) ?? 0) + 1);
      }
      cursor = result?.nextCursor ?? null;
      if (!cursor) break;
      if (page === USAGE_MAX_PAGES - 1) truncated = true;
    }
  } catch (error) {
    return { available: false, reason: error?.code ?? error?.message ?? String(error) };
  }
  const value = {
    available: true,
    days: [...byDay.values()],
    models: [...models.values()].sort((a, b) => b.input + b.cacheRead + b.output - (a.input + a.cacheRead + a.output)),
    titles,
    sessionCount: sessions.size,
    truncated,
  };
  usageCache.set(span, { at: Date.now(), value });
  return value;
}

async function onLoad() {
  const own = await pi.plugin.getDataPath();
  // The extension falls back to a temp directory when it cannot locate the
  // plugin's data directory (e.g. a development load from a source checkout).
  dataDirs = [own, join(tmpdir(), "pi-context-data")];
}

async function onPanelInvoke(channel, payload) {
  if (channel === "overview.sessions") return readOverview(payload?.since);
  if (channel === "overview.usage") return readUsage(Number(payload?.days));

  const sessionId = typeof payload?.sessionId === "string" ? payload.sessionId : "";
  if (!sessionId) throw invalid("sessionId is required");
  if (channel === "context.snapshot") {
    const found = sessionFile(sessionId);
    if (!found) return { snapshot: null, mtime: 0 };
    const mtime = statSync(found.file).mtimeMs;
    if (typeof payload.since === "number" && payload.since >= mtime) return { unchanged: true, mtime };
    return { snapshot: readJson(found.file), mtime };
  }
  if (channel === "context.request") {
    const seq = Number(payload.seq);
    if (!Number.isInteger(seq) || seq < 1) throw invalid("seq must be a positive integer");
    const found = sessionFile(sessionId);
    if (!found) return null;
    const file = join(found.dir, "sessions", safeId(sessionId), `req-${seq}.json`);
    return existsSync(file) ? readJson(file) : null;
  }
  throw Object.assign(new Error(`unknown channel: ${channel}`), { code: "UNSUPPORTED" });
}

module.exports = { onLoad, onPanelInvoke };
