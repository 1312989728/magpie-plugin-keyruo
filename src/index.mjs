import { readFileSync } from "node:fs"
import { KeyruoError, SITE, keyOf, listModels, login, findUsableKey, createKey } from "./client.mjs"
import { DEFAULT_MODELS, isChatModel, modelEntry } from "./models.mjs"

const PROVIDER = "keyruo"
const BASE = `${SITE}/v1`

// KEY RUO（api.keyruo.com）→ magpie / OpenCode 供应商插件。
// 站点是 Sub2API：OpenAI 兼容（/v1）+ Anthropic 兼容（/v1/messages），
// 只要 API Key，没有签到；模型清单登录后从 /v1/models 动态拉取。
export const KeyruoPlugin = async (input = {}, options = {}) => {
  const baseUrl = String(options.baseUrl ?? BASE).replace(/\/+$/, "")
  const userAgent = options.userAgent

  async function models(provider, { auth, signal } = {}) {
    const key = keyOf(auth)
    if (!key) return provider.models
    try {
      const list = await listModels(key, { baseUrl, userAgent, signal })
      const result = {}
      for (const model of list) {
        if (!isChatModel(model.id)) continue
        result[model.id] = modelEntry(model, baseUrl)
      }
      return Object.keys(result).length ? result : provider.models
    } catch {
      return provider.models
    }
  }

  const defaults = Object.fromEntries(DEFAULT_MODELS.map(id => [id, modelEntry({ id }, baseUrl)]))

  return {
    async config(config) {
      config.provider ??= {}
      config.provider[PROVIDER] = {
        ...config.provider[PROVIDER],
        name: "KEY RUO",
        npm: "@ai-sdk/openai",
        api: baseUrl,
        models: defaults,
      }
    },
    auth: {
      provider: PROVIDER,
      icon: `data:image/png;base64,${readFileSync(new URL("./icon.png", import.meta.url)).toString("base64")}`,
      methods: [
        {
          type: "api",
          label: "KEY RUO 账号密码登录（自动创建 Key）",
          prompts: [
            { type: "text", key: "email", message: "登录邮箱", placeholder: "you@example.com" },
            { type: "password", key: "password", message: "密码" },
          ],
          async authorize(values, { signal } = {}) {
            try {
              const email = String(values.email ?? "").trim()
              const password = String(values.password ?? "")
              if (!email || !password) throw new Error("请填写邮箱和密码")
              const session = await login(email, password, { userAgent, signal })
              let record = await findUsableKey(session.access_token, { userAgent, signal }).catch(() => null)
              let created = false
              if (!record) {
                record = await createKey(session.access_token, `magpie-keyruo-${Date.now().toString(36)}`, { userAgent, signal })
                created = true
              }
              const key = String(record?.key ?? "").trim()
              if (!key) throw new Error("账号登录成功，但没能取得 API Key")
              const list = await listModels(key, { baseUrl, userAgent, signal })
              if (!list.length) throw new Error("API Key 有效，但站点没有返回任何模型")
              return {
                type: "success",
                key,
                metadata: {
                  email,
                  userId: session.user?.id ?? session.user?.email ?? "",
                  keyId: record.id ?? null,
                  created,
                  models: list.length,
                },
              }
            } catch (error) {
              if (error instanceof KeyruoError && error.status === 401) return { type: "failed", error: "邮箱或密码错误，或账号未启用" }
              if (error instanceof KeyruoError && error.status === 400) return { type: "failed", error: `登录失败：${error.message}` }
              return { type: "failed", error: error.message }
            }
          },
        },
        {
          type: "api",
          label: "KEY RUO API Key（手动填写）",
          prompts: [{ type: "password", key: "apiKey", message: "API Key", placeholder: "sk-…" }],
          async authorize(values, { signal } = {}) {
            try {
              const key = String(values.apiKey ?? "").trim()
              if (!key) throw new Error("请填写 KEY RUO API Key")
              const list = await listModels(key, { baseUrl, userAgent, signal })
              if (!list.length) throw new Error("API Key 有效，但站点没有返回任何模型")
              return { type: "success", key, metadata: { models: list.length } }
            } catch (error) {
              if (error instanceof KeyruoError && error.status === 401) return { type: "failed", error: "API Key 无效或已失效" }
              return { type: "failed", error: error.message }
            }
          },
        },
      ],
    },
    provider: { id: PROVIDER, models },
  }
}
