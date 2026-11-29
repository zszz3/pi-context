# PI Context

A PI-Desktop plugin that shows what each conversation actually sends to the
model, in a work panel view bound to the conversation (`scope: "session"`).

![PI Context in PI-Desktop](docs/demo-app.png)

| Browsing one request | Dark theme |
| --- | --- |
| ![](docs/light-browser.png) | ![](docs/dark-top.png) |

- **Window**: used tokens, context window and the automatic compaction point,
  as reported by PI-Desktop (`ctx.getContextUsage()`).
- **Current context**: the last request split into system prompt, tool schemas,
  user, assistant, thinking, tool calls, tool results and images.
- **Session**: requests, turns, provider input/output/cache-read tokens, cost.
- **Per request**: a bar per model request (total or change), compactions marked.
- **Context browser**: every item of a selected request, filterable, with its text.
- **Compactions** and **tools** (calls, failures, time).

## How it works

```text
agent sidecar                       plugin main process          work panel view
extension/index.mjs  ──writes──▶  <data>/sessions/<id>.json  ◀──reads── main.js  ◀──invoke── views/context.js
 (before_provider_request,          <data>/sessions/<id>/req-N.json
  message_end, tool_*, compact…)
```

The agent extension only observes; it never changes a request. Token counts per
category are estimates from the request body; the totals in the window ring and
the session stats come from PI-Desktop and the provider.

## Requirements

- PI-Desktop with plugin view `scope` support (session-scoped views).
- Permissions `ui.view` and `agent.extension`. Agent extensions are trusted code,
  so the plugin is installed from a local folder (Settings → Plugins → install
  from folder), not from the marketplace.

## Layout

| Path | Role |
| --- | --- |
| `manifest.json` | Plugin manifest |
| `extension/index.mjs` | Agent extension: records snapshots per conversation |
| `extension/analyze.mjs` | Splits a provider request (OpenAI Chat/Responses, Anthropic, Google) into categories |
| `main.js` | Plugin main process: serves snapshots to the view |
| `views/context.{html,css,js}` | The view (no build step; English and Chinese) |
