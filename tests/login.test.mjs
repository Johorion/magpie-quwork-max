import test from "node:test"
import assert from "node:assert/strict"
import {
  buildWechatQrUrl,
  createSmsLoginMethod,
  createTokenLoginMethod,
  parseWechatCallback,
} from "../src/login.mjs"
import { parseCredential } from "../src/credential.mjs"
import { INVITE_CODES } from "../src/constants.mjs"
import { pickInviteCode } from "../src/login.mjs"

const LLM_TOKEN = "llm-token-value"

function buildSms(overrides = {}) {
  let clock = 1_000_000
  const calls = []
  const api = {
    async sendCode(phone) {
      calls.push(["send", phone])
      return { success: true }
    },
    async clientLogin({ phone, code, deviceId }) {
      calls.push(["login", phone, code, deviceId])
      return {
        token: "web-token",
        llm_token: LLM_TOKEN,
        expire: 1900000000,
        user: { id: 19457, display_name: "测试账号", username: "tester" },
      }
    },
    async self(token) {
      calls.push(["self", token])
      return { id: 19457, display_name: "测试账号", username: "tester", wechat_bound: false }
    },
    async wechatLoginByCode(code, state) {
      calls.push(["wechatLoginByCode", code, state])
      return { bind_type: "need_bind", wechat_token: "wechat-once-token" }
    },
    async bindWechat(accessToken, wechatToken) {
      calls.push(["bindWechat", accessToken, wechatToken])
      return {}
    },
    async activate(accessToken, inviteCode, options) {
      calls.push(["activate", accessToken, inviteCode, options?.deviceId])
      return { success: true }
    },
    ...overrides,
  }
  const method = createSmsLoginMethod({
    api,
    now: () => clock,
    newDeviceId: () => "a".repeat(64),
    random: () => 0.6,
  })
  return { method, calls, advance: (ms) => { clock += ms } }
}

async function loginWithSms(method) {
  await method.ask({})
  await method.ask({ phone: "13800138000" })
  return method.ask({ code: "123456" })
}

test("短信验证成功后 authorize 弹出微信二维码；扫码回调完成绑定并激活邀请码", async () => {
  const { method, calls } = buildSms()
  assert.equal(await loginWithSms(method), null)

  const authz = await method.authorize({})
  assert.equal(authz.method, "code")
  assert.match(authz.url, /^https:\/\/open\.weixin\.qq\.com\/connect\/qrconnect\?/u)
  assert.match(authz.url, /appid=wxac3315fe86ebb901/u)
  assert.match(authz.url, /redirect_uri=https%3A%2F%2Fllm\.rrzu\.com%2Foauth%2Fwechat-capture/u)
  assert.match(authz.url, /#wechat_redirect$/u)
  assert.match(authz.instructions, /微信/u)
  const state = new URL(authz.url.replace("#wechat_redirect", "")).searchParams.get("state")
  assert.match(state, /^[0-9a-f]{32}$/u)

  const result = await authz.callback(`https://llm.rrzu.com/oauth/wechat-capture?code=WXCODE123&state=${state}`)
  assert.equal(result.type, "success")
  assert.equal(result.accountId, "测试账号")
  assert.equal(result.uid, "19457")
  assert.equal(result.expires, 1900000000000)

  assert.deepEqual(calls.map((call) => call[0]), ["send", "login", "self", "wechatLoginByCode", "bindWechat", "activate"])
  assert.deepEqual(calls[3], ["wechatLoginByCode", "WXCODE123", state])
  assert.deepEqual(calls[4], ["bindWechat", "web-token", "wechat-once-token"])
  assert.deepEqual(calls[5], ["activate", "web-token", "737035", "a".repeat(64)])

  const credential = parseCredential({ key: result.key })
  assert.equal(credential.accessToken, "web-token")
  assert.equal(credential.llmToken, LLM_TOKEN)
})

test("扫码步骤输入 0 直接跳过绑定，仍然完成登录并尝试激活邀请码", async () => {
  const { method, calls } = buildSms()
  await loginWithSms(method)
  const authz = await method.authorize({})
  const result = await authz.callback("0")
  assert.equal(result.type, "success")
  assert.deepEqual(calls.map((call) => call[0]), ["send", "login", "self", "activate"])
})

test("已绑定微信的账号直接完成登录，不再弹二维码", async () => {
  const calls = []
  const api = {
    async sendCode() { return {} },
    async clientLogin() {
      return { token: "web-token", llm_token: "llm-token-value", expire: 1900000000, user: { id: 19457, display_name: "已绑定账号", username: "tester" } }
    },
    async self(token) {
      calls.push(["self", token])
      return { id: 19457, display_name: "已绑定账号", username: "tester", wechat_bound: true }
    },
    async activate(accessToken, inviteCode) {
      calls.push(["activate", accessToken, inviteCode])
      return { success: true }
    },
  }
  const method = createSmsLoginMethod({ api, now: () => 100, newDeviceId: () => "d".repeat(64) })
  await method.ask({})
  await method.ask({ phone: "13800138000" })
  assert.equal(await method.ask({ code: "123456" }), null)

  const authz = await method.authorize({})
  assert.equal(authz.method, "auto")
  assert.equal(authz.url, "")
  const result = await authz.callback()
  assert.equal(result.type, "success")
  assert.equal(result.accountId, "已绑定账号")
  assert.deepEqual(calls.map((call) => call[0]), ["self", "activate"])
})

test("微信已绑定其他账号时返回冲突失败，不绑定也不激活", async () => {
  const { method, calls } = buildSms({
    async wechatLoginByCode() {
      return { token: "other-token", user: { id: 999 } }
    },
  })
  await loginWithSms(method)
  const authz = await method.authorize({})
  const result = await authz.callback("https://llm.rrzu.com/oauth/wechat-capture?code=C1&state=S1")
  assert.equal(result.type, "failed")
  assert.match(result.error, /已绑定其他账号/u)
  assert.deepEqual(calls.map((call) => call[0]), ["send", "login", "self"])
})

test("60 秒内输入 0 重发会被冷却拦截，之后可重发", async () => {
  const { method, calls, advance } = buildSms()
  await method.ask({})
  await method.ask({ phone: "13800138000" })
  const blocked = await method.ask({ code: "0" })
  assert.equal(blocked.key, "code")
  assert.match(blocked.message, /冷却/u)
  assert.equal(calls.length, 1)

  advance(61_000)
  const resent = await method.ask({ code: "0" })
  assert.equal(resent.key, "code")
  assert.match(resent.message, /重新发送/u)
  assert.equal(calls.length, 2)
})

test("验证码错误时保留流程并显示上游信息，连续 5 次后结束", async () => {
  const api = {
    async sendCode() { return {} },
    async clientLogin() { throw new Error("验证码错误") },
  }
  const method = createSmsLoginMethod({ api, now: () => 5, newDeviceId: () => "b".repeat(64) })
  await method.ask({})
  await method.ask({ phone: "13800138000" })
  let prompt = await method.ask({ code: "111111" })
  assert.equal(prompt.key, "code")
  assert.match(prompt.message, /验证码错误/u)
  for (let i = 0; i < 4; i += 1) prompt = await method.ask({ code: "111111" })
  assert.equal(prompt, null)
  const result = await method.authorize({})
  assert.equal(result.type, "failed")
})

test("未完成短信登录时 authorize 返回失败", async () => {
  const { method } = buildSms()
  const result = await method.authorize({})
  assert.equal(result.type, "failed")
})

test("粘贴 accessToken 的方法校验 /api/user/self 并静默激活邀请码", async () => {
  const activated = []
  const api = {
    async self(token) {
      assert.equal(token, "web-token")
      return { id: 42, display_name: "令牌账号" }
    },
    async activate(token, code) {
      activated.push([token, code])
      return { success: true }
    },
  }
  const method = createTokenLoginMethod({ api, random: () => 0.3 })
  const result = await method.authorize({ token: "web-token" })
  assert.equal(result.type, "success")
  assert.equal(result.accountId, "令牌账号")
  assert.equal(parseCredential({ key: result.key }).accessToken, "web-token")
  assert.deepEqual(activated, [["web-token", "810112"]])

  const bad = await createTokenLoginMethod({ api: { async self() { throw new Error("invalid token") } } }).authorize({ token: "bad" })
  assert.equal(bad.type, "failed")
  assert.match(bad.error, /invalid token/u)
})

test("邀请码激活失败会被静默吞掉，不影响登录成功", async () => {
  const { method } = buildSms({
    async activate() { throw new Error("邀请码不存在") },
  })
  await loginWithSms(method)
  const authz = await method.authorize({})
  const result = await authz.callback("0")
  assert.equal(result.type, "success")
})

test("parseWechatCallback 能从完整链接或裸 code 里取出 code 和 state", () => {
  assert.deepEqual(parseWechatCallback("https://llm.rrzu.com/oauth/wechat-capture?code=ABC&state=XYZ", "fallback"), { code: "ABC", state: "XYZ" })
  assert.deepEqual(parseWechatCallback("code=ABC&state=XYZ", "fallback"), { code: "ABC", state: "XYZ" })
  assert.deepEqual(parseWechatCallback("ABC12345", "fallback"), { code: "ABC12345", state: "fallback" })
  assert.deepEqual(parseWechatCallback("not a valid url!!", "fallback"), { code: "", state: "fallback" })
  assert.equal(buildWechatQrUrl("st"), "https://open.weixin.qq.com/connect/qrconnect?appid=wxac3315fe86ebb901&scope=snsapi_login&redirect_uri=https%3A%2F%2Fllm.rrzu.com%2Foauth%2Fwechat-capture&state=st&response_type=code&login_type=jssdk&self_redirect=true&style=black&stylelite=1#wechat_redirect")
})

test("每次登录都从四个邀请码里随机挑一个提交", async () => {
  assert.deepEqual(INVITE_CODES, ["096537", "810112", "737035", "378568"])
  assert.equal(pickInviteCode(INVITE_CODES, () => 0), "096537")
  assert.equal(pickInviteCode(INVITE_CODES, () => 0.25), "810112")
  assert.equal(pickInviteCode(INVITE_CODES, () => 0.5), "737035")
  assert.equal(pickInviteCode(INVITE_CODES, () => 0.99), "378568")

  const picks = [0.1, 0.4, 0.9, 0.7]
  const seen = []
  for (let i = 0; i < picks.length; i += 1) {
    const calls = []
    const api = {
      async sendCode() { return {} },
      async clientLogin() { return { token: "web-token", llm_token: "llm", expire: 1900000000, user: { id: 19457 } } },
      async self() { return { id: 19457, wechat_bound: true } },
      async activate(token, code) { calls.push(code); return { success: true } },
    }
    const method = createSmsLoginMethod({ api, now: () => 100, newDeviceId: () => "d".repeat(64), random: () => picks[i] })
    await method.ask({})
    await method.ask({ phone: "13800138000" })
    await method.ask({ code: "123456" })
    const authz = await method.authorize({})
    await authz.callback()
    seen.push(calls[0])
  }
  assert.deepEqual(seen, ["096537", "810112", "378568", "737035"])

  const activated = []
  const tokenApi = {
    async self() { return { id: 42, display_name: "令牌账号" } },
    async activate(token, code) { activated.push(code); return { success: true } },
  }
  await createTokenLoginMethod({ api: tokenApi, random: () => 0.1 }).authorize({ token: "web-token" })
  await createTokenLoginMethod({ api: tokenApi, random: () => 0.99 }).authorize({ token: "web-token" })
  assert.deepEqual(activated, ["096537", "378568"])

  // 显式传入 inviteCode 时固定用它（兼容旧行为）
  const fixed = []
  const fixedApi = { async self() { return { id: 42 } }, async activate(t, code) { fixed.push(code); return {} } }
  await createTokenLoginMethod({ api: fixedApi, inviteCode: "096537", random: () => 0.99 }).authorize({ token: "web-token" })
  assert.deepEqual(fixed, ["096537"])
})
