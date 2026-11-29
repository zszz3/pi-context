/**
 * Turns one provider request body into a context composition.
 *
 * Understands the request shapes pi-ai sends: OpenAI Chat Completions,
 * OpenAI Responses, Anthropic Messages and Google Generative AI. Anything
 * else is still counted, as a single "other" item.
 *
 * Token counts are estimates (the provider only reports totals): roughly four
 * ASCII characters or ~1.5 CJK characters per token.
 */

export const CATEGORIES = ["system", "tools", "user", "assistant", "reasoning", "toolCalls", "toolResults", "images", "other"];

const PREVIEW_CHARS = 6000;
const IMAGE_TOKENS = 1000;

export function estimateTokens(text) {
  if (typeof text !== "string" || text.length === 0) return 0;
  let ascii = 0;
  let wide = 0;
  for (let index = 0; index < text.length; index += 1) {
    if (text.charCodeAt(index) < 128) ascii += 1;
    else wide += 1;
  }
  return Math.ceil(ascii / 4 + wide / 1.5);
}

function stringify(value) {
  if (typeof value === "string") return value;
  if (value === undefined || value === null) return "";
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

function preview(text) {
  return text.length > PREVIEW_CHARS ? `${text.slice(0, PREVIEW_CHARS)}\n…(${text.length - PREVIEW_CHARS} more characters)` : text;
}

class Collector {
  constructor() {
    this.items = [];
    this.categories = Object.fromEntries(CATEGORIES.map((name) => [name, 0]));
    this.toolCount = 0;
    this.messageCount = 0;
  }

  add(category, label, text, extra = {}) {
    const body = stringify(text);
    const tokens = extra.tokens ?? estimateTokens(body);
    if (tokens === 0 && !body) return;
    this.categories[category] += tokens;
    this.items.push({ index: this.items.length, category, label, tokens, chars: body.length, text: preview(body), ...extra.meta });
  }

  image(label) {
    this.add("images", label, "", { tokens: IMAGE_TOKENS, meta: { image: true } });
  }

  result(format, model) {
    const total = Object.values(this.categories).reduce((sum, value) => sum + value, 0);
    return {
      format,
      model: typeof model === "string" ? model : null,
      categories: this.categories,
      total,
      toolCount: this.toolCount,
      messageCount: this.messageCount,
      items: this.items,
    };
  }
}

/** Text or image parts in the several content shapes providers use. */
function addParts(collector, category, label, content) {
  if (typeof content === "string") {
    collector.add(category, label, content);
    return;
  }
  if (!Array.isArray(content)) {
    if (content) collector.add(category, label, content);
    return;
  }
  const texts = [];
  for (const part of content) {
    if (typeof part === "string") texts.push(part);
    else if (!part || typeof part !== "object") continue;
    else if (part.type === "text" || part.type === "input_text" || part.type === "output_text") texts.push(part.text ?? "");
    else if (part.type === "image_url" || part.type === "image" || part.type === "input_image") collector.image(`${label} · image`);
    else if (part.type === "thinking" || part.type === "reasoning") collector.add("reasoning", `${label} · thinking`, part.thinking ?? part.text ?? "");
    else if (part.type === "redacted_thinking") collector.add("reasoning", `${label} · thinking (redacted)`, part.data ?? "");
    else if (part.type === "tool_use") collector.add("toolCalls", `call ${part.name ?? "tool"}`, part.input ?? {});
    else if (part.type === "tool_result") addParts(collector, "toolResults", `result ${part.tool_use_id ?? ""}`.trim(), part.content ?? "");
    else if (part.type === "input_file" || part.type === "file" || part.type === "document") collector.add(category, `${label} · file`, part.filename ?? part.title ?? "file");
    else texts.push(stringify(part));
  }
  if (texts.length > 0) collector.add(category, label, texts.join("\n"));
}

function chatCompletions(payload) {
  const collector = new Collector();
  for (const message of payload.messages) {
    collector.messageCount += 1;
    const role = message?.role;
    if (role === "system" || role === "developer") addParts(collector, "system", `${role} prompt`, message.content);
    else if (role === "user") addParts(collector, "user", "user", message.content);
    else if (role === "tool") addParts(collector, "toolResults", `result ${message.name ?? message.tool_call_id ?? ""}`.trim(), message.content);
    else if (role === "assistant") {
      const reasoning = message.reasoning_content ?? message.reasoning;
      if (typeof reasoning === "string" && reasoning) collector.add("reasoning", "assistant · thinking", reasoning);
      if (message.content) addParts(collector, "assistant", "assistant", message.content);
      for (const call of message.tool_calls ?? []) {
        collector.add("toolCalls", `call ${call?.function?.name ?? "tool"}`, call?.function?.arguments ?? "");
      }
    } else addParts(collector, "other", String(role ?? "message"), message?.content);
  }
  for (const tool of payload.tools ?? []) {
    collector.toolCount += 1;
    collector.add("tools", tool?.function?.name ?? tool?.name ?? "tool", tool);
  }
  return collector.result("openai-chat", payload.model);
}

function responses(payload) {
  const collector = new Collector();
  if (payload.instructions) collector.add("system", "instructions", payload.instructions);
  const input = typeof payload.input === "string" ? [{ role: "user", content: payload.input }] : payload.input;
  for (const item of input) {
    if (!item || typeof item !== "object") continue;
    collector.messageCount += 1;
    if (item.type === "function_call") collector.add("toolCalls", `call ${item.name ?? "tool"}`, item.arguments ?? "");
    else if (item.type === "function_call_output") addParts(collector, "toolResults", `result ${item.call_id ?? ""}`.trim(), item.output ?? "");
    else if (item.type === "reasoning") {
      const summary = Array.isArray(item.summary) ? item.summary.map((part) => part?.text ?? "").join("\n") : "";
      collector.add("reasoning", "reasoning", summary || item.encrypted_content || "");
    } else if (item.role === "system" || item.role === "developer") addParts(collector, "system", `${item.role} prompt`, item.content);
    else if (item.role === "user") addParts(collector, "user", "user", item.content);
    else if (item.role === "assistant" || item.type === "message") addParts(collector, "assistant", "assistant", item.content);
    else collector.add("other", item.type ?? "item", item);
  }
  for (const tool of payload.tools ?? []) {
    collector.toolCount += 1;
    collector.add("tools", tool?.name ?? tool?.type ?? "tool", tool);
  }
  return collector.result("openai-responses", payload.model);
}

function anthropic(payload) {
  const collector = new Collector();
  if (payload.system) addParts(collector, "system", "system prompt", payload.system);
  for (const message of payload.messages) {
    collector.messageCount += 1;
    const role = message?.role;
    if (role === "user" && Array.isArray(message.content) && message.content.every((part) => part?.type === "tool_result")) {
      addParts(collector, "toolResults", "tool results", message.content);
    } else addParts(collector, role === "assistant" ? "assistant" : "user", role ?? "message", message?.content);
  }
  for (const tool of payload.tools ?? []) {
    collector.toolCount += 1;
    collector.add("tools", tool?.name ?? "tool", tool);
  }
  return collector.result("anthropic", payload.model);
}

function google(payload) {
  const collector = new Collector();
  const system = payload.systemInstruction ?? payload.config?.systemInstruction;
  if (system) collector.add("system", "system instruction", Array.isArray(system?.parts) ? system.parts.map((part) => part?.text ?? "").join("\n") : system);
  for (const content of payload.contents) {
    collector.messageCount += 1;
    const role = content?.role === "model" ? "assistant" : "user";
    for (const part of content?.parts ?? []) {
      if (part?.functionCall) collector.add("toolCalls", `call ${part.functionCall.name ?? "tool"}`, part.functionCall.args ?? {});
      else if (part?.functionResponse) collector.add("toolResults", `result ${part.functionResponse.name ?? ""}`.trim(), part.functionResponse.response ?? {});
      else if (part?.thought && part?.text) collector.add("reasoning", "thinking", part.text);
      else if (part?.inlineData) collector.image(`${role} · image`);
      else if (typeof part?.text === "string") collector.add(role, role, part.text);
    }
  }
  const tools = payload.tools ?? payload.config?.tools ?? [];
  for (const group of tools) {
    for (const declaration of group?.functionDeclarations ?? []) {
      collector.toolCount += 1;
      collector.add("tools", declaration?.name ?? "tool", declaration);
    }
  }
  return collector.result("google", payload.model);
}

export function analyzeRequest(payload) {
  if (!payload || typeof payload !== "object") {
    const collector = new Collector();
    collector.add("other", "request", payload);
    return collector.result("unknown");
  }
  if (Array.isArray(payload.contents)) return google(payload);
  if (payload.input !== undefined && (Array.isArray(payload.input) || typeof payload.input === "string")) return responses(payload);
  if (Array.isArray(payload.messages)) {
    const anthropicShape = payload.system !== undefined || payload.messages.some((message) => Array.isArray(message?.content) && message.content.some((part) => part?.type === "tool_use" || part?.type === "tool_result"));
    return anthropicShape ? anthropic(payload) : chatCompletions(payload);
  }
  const collector = new Collector();
  collector.add("other", "request", payload);
  return collector.result("unknown", payload.model);
}
