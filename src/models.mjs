// KEY RUO 的模型条目。站点不公开模型广场，登录前用占位清单；
// 填了 API Key 后由 provider.models() 从 /v1/models 拉真实清单覆盖。

export const DEFAULT_MODELS = [
  "gpt-6.1-sol",
  "claude-opus-5.5",
  "claude-sonnet-5",
  "claude-sonnet-5.5",
]

export const EFFORT_LEVELS = ["low", "medium", "high", "xhigh", "max"]

// 非对话模型不放进供应商列表，避免 Codex 里选到 embedding / tts / 生图模型。
export function isChatModel(id) {
  return !/(embedding|embed-|^text-embedding|tts|whisper|transcrib|moderation|rerank|dall-e|image-|gpt-image|sora|video)/i.test(id)
}

function pretty(id) {
  return id
    .replace(/[-_]/g, " ")
    .replace(/\b(\w)/g, ch => ch.toUpperCase())
    .replace(/\bGpt\b/g, "GPT")
    .replace(/\bClaude\b/g, "Claude")
}

export function modelEntry(value, baseUrl) {
  const id = String(value.id)
  const claude = /claude/i.test(id)
  const reasoning = value.reasoning !== false
  const declared = Array.isArray(value.reasoning_levels) ? value.reasoning_levels : Array.isArray(value.supported_reasoning_levels) ? value.supported_reasoning_levels : []
  const levels = declared.map(level => (typeof level === "string" ? level : level?.effort)).filter(level => EFFORT_LEVELS.includes(level))
  const efforts = levels.length ? [...new Set(levels)] : EFFORT_LEVELS
  const context = Number(value.context_length ?? value.context ?? (claude ? 200000 : 128000))
  const output = Number(value.max_output_tokens ?? (claude ? 64000 : 32768))
  const name = typeof value.display_name === "string" && value.display_name.trim() ? value.display_name.trim() : pretty(id)
  return {
    id,
    name,
    api: { id, url: baseUrl, npm: "@ai-sdk/openai" },
    limit: {
      context: Number.isFinite(context) && context > 0 ? context : 128000,
      output: Number.isFinite(output) && output > 0 ? output : 32768,
    },
    reasoning,
    tool_call: value.tool_call !== false,
    modalities: { input: ["text"], output: ["text"] },
    capabilities: {
      reasoning,
      temperature: !reasoning,
      attachment: false,
      toolcall: value.tool_call !== false,
      input: { text: true },
      output: { text: true },
    },
    variants: reasoning ? Object.fromEntries(efforts.map(effort => [effort, { reasoningEffort: effort }])) : {},
  }
}
