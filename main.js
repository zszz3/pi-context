/**
 * PI Context — plugin main process.
 *
 * Serves the snapshots the agent extension writes to the work panel view.
 * Host injects global `pi`.
 */
const { existsSync, readFileSync, statSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { join } = require("node:path");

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

async function onLoad() {
  const own = await pi.plugin.getDataPath();
  // The extension falls back to a temp directory when it cannot locate the
  // plugin's data directory (e.g. a development load from a source checkout).
  dataDirs = [own, join(tmpdir(), "pi-context-data")];
}

async function onPanelInvoke(channel, payload) {
  const sessionId = typeof payload?.sessionId === "string" ? payload.sessionId : "";
  if (!sessionId) throw Object.assign(new Error("sessionId is required"), { code: "INVALID_ARGUMENT" });
  if (channel === "context.snapshot") {
    const found = sessionFile(sessionId);
    if (!found) return { snapshot: null, mtime: 0 };
    const mtime = statSync(found.file).mtimeMs;
    if (typeof payload.since === "number" && payload.since >= mtime) return { unchanged: true, mtime };
    return { snapshot: readJson(found.file), mtime };
  }
  if (channel === "context.request") {
    const seq = Number(payload.seq);
    if (!Number.isInteger(seq) || seq < 1) throw Object.assign(new Error("seq must be a positive integer"), { code: "INVALID_ARGUMENT" });
    const found = sessionFile(sessionId);
    if (!found) return null;
    const file = join(found.dir, "sessions", safeId(sessionId), `req-${seq}.json`);
    return existsSync(file) ? readJson(file) : null;
  }
  throw Object.assign(new Error(`unknown channel: ${channel}`), { code: "UNSUPPORTED" });
}

module.exports = { onLoad, onPanelInvoke };
