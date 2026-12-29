import test from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { QuWorkPlugin, _internal } from "../index.mjs"

const SELF_PAYLOAD = {
  success: true,
  message: "",
  data: {
    id: 19457,
    username: "tester",
    display_name: "测试账号",
    points_entitlement: {
      total_points: "50",
      limited_points: "0",
      permanent_points: "50",
      active_subscription: null,
    },
  },
}

const LLM_TOKEN = "llm-token-value"

async function buildPlugin(handler, options = {}) {
  const calls = []
  const fetchImpl = async (url, init) => {
    calls.push([String(url), init])
    return handler(String(url), init)
  }
  return { plugin: await QuWorkPlugin({}, { fetch: fetchImpl, ...options }), calls }
}

const AUTH = { key: JSON.stringify({ v: 1, accessToken: "access-token", llmToken: LLM_TOKEN, uid: "19457" }) }

test("config 注册 quwork provider 并带上全部静态模型", async () => {
  const { plugin } = await buildPlugin(() => new Response("{}", { status: 500 }))
  const cfg = {}
  plugin.config(cfg)
  assert.equal(cfg.provider.quwork.name, "QuWork")
  assert.equal(cfg.provider.quwork.npm, "@ai-sdk/anthropic")
  assert.equal(cfg.provider.quwork.api, "https://llm.quwork.cn/v1")
  assert.deepEqual(Object.keys(cfg.provider.quwork.models), [..._internal.allModelIds()])
})

test("loader 使用 llmToken 并带 QuWork 环境头", async () => {
  const { plugin } = await buildPlugin(() => new Response("{}", { status: 500 }))
  const loader = await plugin.auth.loader(async () => AUTH)
  assert.equal(loader.baseURL, "https://llm.quwork.cn/v1")
  assert.equal(loader.apiKey, LLM_TOKEN)
  assert.equal(loader.headers["X-QurWork-Env"], "prod")
  assert.equal(loader.headers["X-QurWork-Version"], "2.0.0")
})

test("usage 用 accessToken 调 /api/user/self 并返回积分窗口", async () => {
  const { plugin, calls } = await buildPlugin(
    () => new Response(JSON.stringify(SELF_PAYLOAD), { status: 200, headers: { "content-type": "application/json" } }),
  )
  const usage = await plugin.auth.usage(async () => AUTH)
  assert.equal(usage.balance, "50 积分")
  assert.equal(usage.windows[0].limit, 50)
  assert.equal(usage.windows[0].amount, 50)
  assert.equal(calls.length, 1)
  assert.equal(calls[0][0], "https://llm.rrzu.com/api/user/self")
  assert.equal(calls[0][1].headers.Authorization, "Bearer access-token")
})

test("usage 遇到 401 返回过期标记", async () => {
  const { plugin } = await buildPlugin(
    () => new Response(JSON.stringify({ success: false, message: "unauthorized" }), { status: 401 }),
  )
  const usage = await plugin.auth.usage(async () => AUTH)
  assert.equal(usage.signIn, "expired")
  assert.match(usage.error, /过期/)
})

test("usage 无凭据时给出错误文案", async () => {
  const { plugin } = await buildPlugin(() => new Response("{}", { status: 200 }))
  const usage = await plugin.auth.usage(async () => ({ key: "" }))
  assert.match(usage.error, /登录/)
  assert.equal(usage.windows, undefined)
})

test("provider.models 返回带限制与能力位的模型表", async () => {
  const { plugin } = await buildPlugin(() => new Response("{}", { status: 500 }))
  const models = await plugin.provider.models({}, {})
  assert.deepEqual(Object.keys(models).sort(), [..._internal.allModelIds()].sort())
  for (const model of Object.values(models)) {
    assert.ok(model.limit.context > 0)
    assert.ok(model.limit.output > 0)
    assert.equal(typeof model.capabilities.input.image, "boolean")
    assert.equal(model.capabilities.toolcall, true)
  }
  assert.equal(models["deepseek-v4-pro"].capabilities.input.image, false)
  assert.equal(models["deepseek-flash"].capabilities.input.image, true)
  assert.ok(models["deepseek-flash"].variants.high)
})

test("图标与 package.json magpie.icon 一致", () => {
  const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"))
  assert.equal(pkg.magpie.icon, _internal.ICON)
})

test("短信登录方式是 oauth 类型并带二维码绑定步骤", async () => {
  const { plugin } = await buildPlugin(() => new Response("{}", { status: 500 }))
  const sms = plugin.auth.methods.find((method) => method.label.includes("手机号"))
  assert.ok(sms)
  assert.equal(sms.type, "oauth")
  assert.equal(typeof sms.ask, "function")
  assert.equal(typeof sms.authorize, "function")
})
