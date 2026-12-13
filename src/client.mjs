// KEY RUO（api.keyruo.com）网关客户端。
// 站点是 Sub2API：OpenAI 兼容口在 /v1（本站已停用 chat/completions，只支持
// /v1/responses），Anthropic 兼容口在根路径的 /v1/messages。
// 网关认证用 Authorization: Bearer <API Key>（也接受 x-api-key / x-goog-api-key）。
// 面板认证用 JWT：POST /api/v1/auth/login → access_token，再以 Bearer 调 /api/v1/keys。

export const SITE = "https://api.keyruo.com"
export const PANEL = `${SITE}/api/v1`

export class KeyruoError extends Error {
  constructor(message, status, code) {
    super(message)
    this.name = "KeyruoError"
    this.status = status
    this.code = code
  }
}

export const keyOf = auth => auth?.key ?? auth?.apiKey ?? ""

function errorOf(data, status) {
  const message = data?.error?.message ?? data?.message ?? data?.error ?? `HTTP ${status}`
  const code = data?.error?.code ?? data?.code ?? ""
  return new KeyruoError(String(message), status, code)
}

function headers(key, userAgent) {
  return {
    authorization: `Bearer ${key}`,
    accept: "application/json",
    ...(userAgent ? { "user-agent": userAgent } : {}),
  }
}

// listModels 调 OpenAI 兼容的 GET /v1/models；返回统一为 [{id, ...}]。
export async function listModels(key, { baseUrl, userAgent, signal } = {}) {
  const url = `${baseUrl.replace(/\/+$/, "")}/models`
  const response = await fetch(url, { headers: headers(key, userAgent), signal: signal ?? AbortSignal.timeout(20000) })
  const data = await response.json().catch(() => ({}))
  if (!response.ok) throw errorOf(data, response.status)
  const list = Array.isArray(data?.data) ? data.data : Array.isArray(data?.models) ? data.models : []
  return list
    .map(model => (typeof model === "string" ? { id: model } : model))
    .filter(model => model && typeof model.id === "string" && model.id.trim())
    .map(model => ({ ...model, id: model.id.trim() }))
}

// ---------- 面板（账号）API ----------

function panelHeaders(token, userAgent) {
  return {
    authorization: `Bearer ${token}`,
    accept: "application/json",
    ...(userAgent ? { "user-agent": userAgent } : {}),
  }
}

async function panelRequest(path, { token, method = "GET", body, userAgent, signal } = {}) {
  const response = await fetch(`${PANEL}${path}`, {
    method,
    headers: {
      ...panelHeaders(token, userAgent),
      ...(body === undefined ? {} : { "content-type": "application/json" }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: signal ?? AbortSignal.timeout(30000),
  })
  const data = await response.json().catch(() => ({}))
  if (!response.ok) throw errorOf(data, response.status)
  return data?.data ?? data
}

// login 走 Sub2API 的邮箱+密码登录，返回 access_token / refresh_token / expires_at。
export async function login(email, password, { userAgent, signal } = {}) {
  const response = await fetch(`${PANEL}/auth/login`, {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json", ...(userAgent ? { "user-agent": userAgent } : {}) },
    body: JSON.stringify({ email, password }),
    signal: signal ?? AbortSignal.timeout(30000),
  })
  const data = await response.json().catch(() => ({}))
  if (!response.ok) throw errorOf(data, response.status)
  const payload = data?.data ?? data
  if (!payload?.access_token) throw new KeyruoError("登录成功但没有返回 access_token", response.status)
  return {
    access_token: String(payload.access_token),
    refresh_token: String(payload.refresh_token ?? ""),
    expires_at: Number(payload.expires_in) > 0 ? Date.now() + Number(payload.expires_in) * 1000 : 0,
    user: payload.user ?? null,
  }
}

export async function profile(accessToken, { userAgent, signal } = {}) {
  return panelRequest("/auth/me", { token: accessToken, userAgent, signal })
}

// listKeys 返回账号下所有 API Key；Sub2API 的 dto.APIKey 含完整明文 key 字段。
export async function listKeys(accessToken, { userAgent, signal } = {}) {
  const data = await panelRequest("/keys?page=1&page_size=100", { token: accessToken, userAgent, signal })
  const items = Array.isArray(data?.items) ? data.items : Array.isArray(data?.keys) ? data.keys : Array.isArray(data) ? data : []
  return items
}

// createKey 新建一个 Key；若响应没有明文 key，则回读列表按 name 找。
// 有些站点要求显式 group_id，先按默认分组创建，失败时从 /groups/available 取第一个分组重试。
export async function createKey(accessToken, name, { userAgent, signal } = {}) {
  let data
  try {
    data = await panelRequest("/keys", { token: accessToken, method: "POST", body: { name }, userAgent, signal })
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    if (!/group|分组/i.test(message)) throw error
    const groups = await listGroups(accessToken, { userAgent, signal })
    const groupId = groups[0]?.id
    if (groupId == null) throw error
    data = await panelRequest("/keys", { token: accessToken, method: "POST", body: { name, group_id: groupId }, userAgent, signal })
  }
  if (typeof data?.key === "string" && data.key) return data
  const keys = await listKeys(accessToken, { userAgent, signal })
  const match = keys.find(item => item?.name === name && typeof item?.key === "string" && item.key) ??
    keys.find(item => typeof item?.key === "string" && item.key)
  if (!match) throw new KeyruoError("创建 API Key 后没有返回明文 key", 200)
  return match
}

export async function listGroups(accessToken, { userAgent, signal } = {}) {
  const data = await panelRequest("/groups/available", { token: accessToken, userAgent, signal })
  if (Array.isArray(data)) return data
  if (Array.isArray(data?.groups)) return data.groups
  if (Array.isArray(data?.items)) return data.items
  return []
}

export function usableKey(item) {
  if (!item || typeof item.key !== "string" || !item.key) return false
  if (item.status && item.status !== "active") return false
  if (item.expires_at && Date.parse(item.expires_at) <= Date.now()) return false
  if (item.quota && Number(item.quota) > 0 && Number(item.quota_used ?? 0) >= Number(item.quota)) return false
  return true
}

export async function findUsableKey(accessToken, { userAgent, signal } = {}) {
  const keys = await listKeys(accessToken, { userAgent, signal })
  return keys.find(usableKey) ?? null
}

// chat 只用于本地诊断/冒烟；生产请求由 magpie 的 OpenAI 兼容客户端直接发。
export async function chat(key, body, { baseUrl, userAgent, signal } = {}) {
  const url = `${baseUrl.replace(/\/+$/, "")}/chat/completions`
  const response = await fetch(url, {
    method: "POST",
    headers: { ...headers(key, userAgent), "content-type": "application/json" },
    body: JSON.stringify(body),
    signal: signal ?? AbortSignal.timeout(120000),
  })
  const data = await response.json().catch(() => ({}))
  if (!response.ok) throw errorOf(data, response.status)
  return data
}
