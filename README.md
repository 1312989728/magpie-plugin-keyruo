# magpie-plugin-keyruo

把 **KEY RUO**（[api.keyruo.com](https://api.keyruo.com)）当成 magpie / OpenCode 供应商的插件。支持**邮箱密码登录**（自动复用或创建 API Key），也支持手动填 API Key；**没有自动签到**。

## 站点事实

- 站点：`https://www.keyruo.com`（面板），API：`https://api.keyruo.com`
- 程序：Sub2API（面板版本 0.2.27）
- **对话接口：`POST https://api.keyruo.com/v1/responses`（Responses API）。站点已停用 `/v1/chat/completions`，调用它会返回 `400 chat_completions_disabled`。**
- Anthropic 兼容：`https://api.keyruo.com`（`POST /v1/messages`）
- 网关认证：`Authorization: Bearer <API Key>`
- 面板认证：`POST /api/v1/auth/login`（`email` + `password`）→ `access_token`，再用 `Authorization: Bearer <access_token>` 调 `/api/v1/keys`
- 模型广场未开放，完整模型清单以 `/v1/models` 返回为准；未登录时插件显示 4 个已知占位模型。

## 安装

从 GitHub 安装（推荐，公开仓库）：

```powershell
magpie plugin add github:1312989728/magpie-plugin-keyruo
```

或从本地目录安装：

```powershell
& "D:\Program Files (x86)\magpie\magpie.exe" plugin add "I:\02AIing\magpie-plugin-keyruo"
```

然后在 magpie 的供应商列表里选 **KEY RUO** → **KEY RUO 账号密码登录（自动创建 Key）**。

## 登录流程

1. 输入 `keyruo.com` 的登录邮箱和密码（与网页登录相同）。
2. 插件调用 `/api/v1/auth/login` 获取 JWT。
3. 读取 `/api/v1/keys`，优先复用状态为 active、未过期、未超额的 Key。
4. 没有可用 Key 时自动创建 `magpie-keyruo-<随机后缀>`。
5. 用该 Key 请求 `/v1/models` 验证并缓存模型清单。

> 账号若开启了两步验证（2FA），登录会失败并提示；请先在网页关闭 2FA，或用「手动填写 API Key」方式。

## 为什么必须是 Responses API

站点对普通用户停用了 Chat Completions：

```json
{"error":{"type":"invalid_request_error","code":"chat_completions_disabled","message":"本站已停用 /v1/chat/completions 接口，请改用 /v1/responses（Responses API）"}}
```

所以插件的模型条目使用 `@ai-sdk/openai`（默认 Responses API），Base URL 仍为 `https://api.keyruo.com/v1`。

## 文件结构

| 文件 | 作用 |
| --- | --- |
| `src/index.mjs` | 插件工厂：注册 `keyruo` provider、账号登录与手动 Key 两种方式 |
| `src/client.mjs` | `/api/v1/auth/login`、`/api/v1/keys`、`/v1/models` 请求与错误解析 |
| `src/models.mjs` | 模型条目（reasoning / variants / 上下文长度）与占位模型 |
| `scripts/smoke.mjs` | 离线冒烟测试（mock fetch，不访问网络） |
| `src/icon.png` | 插件图标 |

## 说明

- **无签到**：KEY RUO 的每日额度由 TG 群机器人发放兑换码，不在站点 API 里，所以插件不注册 `checkin`。
- 登录只保存拿到的 API Key，不保存邮箱密码；Key 长期有效，掉登录态不影响使用。
- 模型清单动态获取；embedding、TTS、生图、视频模型会被过滤，避免在 Codex 里误选。
- 所有模型默认声明 5 档思考等级（low / medium / high / xhigh / max）。上游若不支持，会忽略该参数。
