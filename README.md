# PI Context

A PI-Desktop plugin that shows what each conversation actually sends to the
model, in a work panel view bound to the conversation (`scope: "session"`).

![PI Context in PI-Desktop](docs/demo-app.png)

| Browsing one request | Dark theme |
| --- | --- |
| ![](docs/light-browser.png) | ![](docs/dark-top.png) |

- **Context Stats**: turns, requests, messages, tool schemas, provider input /
  output tokens, cost, compactions, and calls per tool (failures marked).
- **Current Context**: used tokens against the context window and the automatic
  compaction point (`ctx.getContextUsage()`), split into system prompt, tool
  schemas, user, assistant, thinking, tool calls, tool results and images.
- **Token Stats**: everything sent over the conversation by category, cache hit rate.
- **Timing Stats**: active time split into time to first token, generation, tool
  runs and the rest; output tokens per second.
- **Context Timeline**: one bar per model request (total or change per category),
  turns, request duration and compactions; click a bar for the request brief.
- **Context Browser**: every item of the selected request, filterable, with its text.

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
