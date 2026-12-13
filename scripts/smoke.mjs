import assert from "node:assert/strict"
import { KeyruoPlugin } from "../src/index.mjs"

const plugin = await KeyruoPlugin({}, {})
assert.equal(plugin.provider.id, "keyruo", "provider id 必须是 keyruo")
assert.equal(typeof plugin.provider.models, "function")
assert.ok(plugin.auth, "缺少 auth")
assert.equal(plugin.auth.provider, "keyruo")
assert.equal(plugin.auth.checkin, undefined, "KEY RUO 不应有自动签到")
assert.equal(plugin.auth.methods.length, 2, "应有账号登录 + 手动 Key 两种方式")
assert.equal(plugin.auth.methods[0].type, "api")
assert.match(plugin.auth.methods[0].label, /账号密码登录/)

const config = {}
await plugin.config(config)
const provider = config.provider.keyruo
assert.ok(provider, "config.provider.keyruo 未写入")
assert.equal(provider.api, "https://api.keyruo.com/v1")
assert.equal(provider.npm, "@ai-sdk/openai")
assert.deepEqual(Object.keys(provider.models).sort(), ["claude-opus-5.5", "claude-sonnet-5", "claude-sonnet-5.5", "gpt-6.1-sol"].sort())
for (const [id, model] of Object.entries(provider.models)) {
  assert.equal(model.reasoning, true, `${id} 应声明 reasoning`)
  assert.ok(Object.keys(model.variants).length >= 5, `${id} 应有 5 档思考等级`)
  assert.equal(model.api.npm, "@ai-sdk/openai")
}

// 未填 Key：models 回落到占位模型。
const fallback = await plugin.provider.models(provider, {})
assert.equal(Object.keys(fallback).length, 4)

const realFetch = globalThis.fetch
let createdKey = false
globalThis.fetch = async (url, init = {}) => {
  const u = String(url)
  const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } })
  if (u === "https://api.keyruo.com/api/v1/auth/login") {
    const body = JSON.parse(String(init.body ?? "{}"))
    assert.equal(body.email, "user@example.com")
    assert.equal(body.password, "secret")
    return json({ code: 0, data: { access_token: "jwt-access", refresh_token: "jwt-refresh", expires_in: 3600, user: { id: 42, email: "user@example.com" } } })
  }
  if (u.startsWith("https://api.keyruo.com/api/v1/keys?page=1")) {
    assert.equal(init.headers.authorization, "Bearer jwt-access")
    return json({ code: 0, data: { items: createdKey ? [{ id: 7, name: "magpie-keyruo-test", key: "sk-live-key", status: "active" }] : [], total: createdKey ? 1 : 0, pages: 1 } })
  }
  if (u === "https://api.keyruo.com/api/v1/keys" && init.method === "POST") {
    assert.equal(init.headers.authorization, "Bearer jwt-access")
    createdKey = true
    return json({ code: 0, data: { id: 7, name: JSON.parse(String(init.body)).name, key: "sk-live-key", status: "active" } })
  }
  if (u === "https://api.keyruo.com/v1/models") {
    assert.match(init.headers.authorization, /^Bearer sk-(test|live-key)$/)
    return json({
      object: "list",
      data: [
        { id: "gpt-6.1-sol", owned_by: "upstream" },
        { id: "claude-opus-5.5", owned_by: "upstream" },
        { id: "text-embedding-3-large", owned_by: "upstream" },
        { id: "gpt-4o-mini-tts", owned_by: "upstream" },
      ],
    })
  }
  throw new Error(`unexpected fetch: ${u}`)
}
try {
  const dynamic = await plugin.provider.models(provider, { auth: { key: "sk-test" } })
  assert.deepEqual(Object.keys(dynamic).sort(), ["claude-opus-5.5", "gpt-6.1-sol"])
  assert.equal(Object.keys(dynamic).some(id => /embedding|tts/.test(id)), false)

  const loginResult = await plugin.auth.methods[0].authorize({ email: "user@example.com", password: "secret" })
  assert.equal(loginResult.type, "success", loginResult.error)
  assert.equal(loginResult.key, "sk-live-key")
  assert.equal(loginResult.metadata.email, "user@example.com")
  assert.equal(loginResult.metadata.created, true)
} finally {
  globalThis.fetch = realFetch
}

// 空凭据必须报错，而不是发出请求。
assert.equal((await plugin.auth.methods[0].authorize({ email: "", password: "" })).type, "failed")
assert.equal((await plugin.auth.methods[1].authorize({ apiKey: "" })).type, "failed")

console.log("SMOKE OK")
console.log("provider:", plugin.provider.id, "| base:", provider.api)
console.log("default models:", Object.keys(provider.models).join(", "))
console.log("methods:", plugin.auth.methods.map(method => `${method.type}:${method.label}`).join(" | "))
console.log("checkin:", plugin.auth.checkin === undefined ? "disabled（无签到）" : "enabled")
