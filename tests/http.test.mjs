import test from "node:test"
import assert from "node:assert/strict"
import { createAccountApi, QuworkApiError } from "../src/http.mjs"

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } })
}

test("wechatLoginByCode 在 success=false 但 data 带 need_bind 时仍返回绑定向导", async () => {
  const calls = []
  const api = createAccountApi({
    fetchImpl: async (url, init) => {
      calls.push([url, init])
      return jsonResponse({
        success: false,
        message: "请先绑定手机号",
        data: { bind_type: "need_bind", wechat_token: "wechat-once-token" },
      })
    },
  })
  const data = await api.wechatLoginByCode("WXCODE", "STATE")
  assert.equal(data.bind_type, "need_bind")
  assert.equal(data.wechat_token, "wechat-once-token")
  assert.match(calls[0][0], /\/api\/oauth\/wechat\?code=WXCODE&state=STATE&platform=qurvis$/u)
})

test("wechatLoginByCode 在没有 need_bind 数据时抛出服务端消息", async () => {
  const api = createAccountApi({
    fetchImpl: async () => jsonResponse({ success: false, message: "微信授权失败：invalid code" }),
  })
  await assert.rejects(() => api.wechatLoginByCode("bad", "state"), (error) => {
    assert.ok(error instanceof QuworkApiError)
    assert.match(error.message, /invalid code/u)
    return true
  })
})

test("bindWechat 用 Bearer accessToken 提交 wechat_token 并透传业务错误", async () => {
  const calls = []
  const api = createAccountApi({
    fetchImpl: async (url, init) => {
      calls.push([url, init])
      return jsonResponse({ success: false, message: "微信绑定凭证已过期，请重新扫码" })
    },
  })
  await assert.rejects(() => api.bindWechat("web-token", "wechat-once-token"), /微信绑定凭证已过期/u)
  assert.match(calls[0][0], /\/api\/user\/wechat\/bind$/u)
  assert.equal(calls[0][1].headers.Authorization, "Bearer web-token")
  assert.deepEqual(JSON.parse(calls[0][1].body), { wechat_token: "wechat-once-token" })
})
