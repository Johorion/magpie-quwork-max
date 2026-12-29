import test from "node:test"
import assert from "node:assert/strict"
import { QuWorkPlugin } from "../index.mjs"

const AUTH = { key: JSON.stringify({ v: 1, accessToken: "access-token", llmToken: "llm-token-value", uid: "19457" }) }

function json(body, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } })
}

async function pluginWith(fetchImpl) {
  return QuWorkPlugin({}, { fetch: fetchImpl })
}

test("每日签到：可领取时调 claim 并返回 claimed/credit/streak", async () => {
  const calls = []
  const plugin = await pluginWith(async (url, init) => {
    calls.push([String(url), init])
    if (String(url).endsWith("/api/user/daily-reward/status")) {
      return json({ success: true, data: { can_claim: true, claimed: false, points: 100, consecutive_days: 3 } })
    }
    if (String(url).endsWith("/api/user/daily-reward/claim")) {
      return json({ success: true, data: { granted: true, points: 100, consecutive_days: 4 } })
    }
    return json({ success: false, message: "not found" }, 404)
  })
  const result = await plugin.auth.checkin(async () => AUTH)
  assert.equal(result.outcome, "claimed")
  assert.equal(result.credit, 100)
  assert.equal(result.streak, 4)
  assert.equal(calls.length, 2)
  assert.equal(calls[0][0], "https://llm.rrzu.com/api/user/daily-reward/status")
  assert.equal(calls[0][1].headers.Authorization, "Bearer access-token")
  assert.equal(calls[1][0], "https://llm.rrzu.com/api/user/daily-reward/claim")
  assert.equal(calls[1][1].method, "POST")
})

test("每日签到：今天已签到返回 done，不再调 claim", async () => {
  let claimCalls = 0
  const plugin = await pluginWith(async (url) => {
    if (String(url).endsWith("/daily-reward/status")) {
      return json({ success: true, data: { can_claim: false, claimed: true, points: 100, consecutive_days: 5 } })
    }
    claimCalls += 1
    return json({ success: true, data: { granted: true, points: 100, consecutive_days: 6 } })
  })
  const result = await plugin.auth.checkin(async () => AUTH)
  assert.equal(result.outcome, "done")
  assert.equal(result.streak, 5)
  assert.equal(claimCalls, 0)
})

test("每日签到：需要绑定微信时返回 ineligible", async () => {
  const plugin = await pluginWith(async () => json({ success: true, data: { can_claim: false, claimed: false, points: 100, consecutive_days: 0, wechat_required: true } }))
  const result = await plugin.auth.checkin(async () => AUTH)
  assert.equal(result.outcome, "ineligible")
  assert.match(result.message, /微信/u)
})

test("每日签到：没有凭据返回 inactive，401 返回 failed", async () => {
  const anonymous = await pluginWith(async () => json({ success: false }, 200))
  const none = await anonymous.auth.checkin(async () => ({ key: "" }))
  assert.equal(none.outcome, "inactive")

  const expired = await pluginWith(async () => json({ success: false, message: "unauthorized" }, 401))
  const result = await expired.auth.checkin(async () => AUTH)
  assert.equal(result.outcome, "failed")
  assert.match(result.message, /过期/u)
})
