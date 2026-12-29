import test from "node:test"
import assert from "node:assert/strict"
import { buildUsage, formatPoints, toIsoTime } from "../src/usage.mjs"

test("无订阅时用总积分作为唯一的额度窗口", () => {
  const usage = buildUsage({
    display_name: "tester",
    points_entitlement: {
      total_points: "1099.99",
      limited_points: "0.00",
      permanent_points: "1099.99",
      active_subscription: null,
    },
  })
  assert.equal(usage.plan, "QuWork")
  assert.equal(usage.balance, "1,099.99 积分")
  assert.equal(usage.user, "tester")
  assert.equal(usage.windows.length, 1)
  const main = usage.windows[0]
  assert.equal(main.name, "积分")
  assert.equal(main.used, 0)
  assert.equal(main.limit, 1099.99)
  assert.equal(main.amount, 1099.99)
  assert.equal(main.aside, undefined)
  assert.equal(main.display, "1,099.99 积分")
})

test("订阅积分按真实占比画条并带 ISO 到期时间", () => {
  const usage = buildUsage({
    points_entitlement: {
      total_points: "500",
      limited_points: "100",
      permanent_points: "400",
      active_subscription: {
        plan_name: "Pro",
        total_points: "1000",
        used_points: "250",
        remaining_points: "750",
        expires_at: "2026-12-31 23:59:59",
      },
    },
  })
  const subscription = usage.windows.find((item) => item.name === "Pro 订阅")
  assert.ok(subscription)
  assert.equal(subscription.used, 25)
  assert.equal(subscription.limit, 1000)
  assert.equal(subscription.amount, 750)
  assert.equal(subscription.resetsAt, "2026-12-31T15:59:59.000Z")
  assert.equal(usage.until, "2026-12-31T15:59:59.000Z")
  assert.equal(usage.plan, "Pro")

  const balance = usage.windows.find((item) => item.name === "积分余额")
  assert.ok(balance)
  assert.equal(balance.aside, true)
  assert.equal(balance.limit, undefined)
  assert.equal(balance.amount, undefined)

  const limited = usage.windows.find((item) => item.name === "限时积分")
  assert.ok(limited)
  assert.equal(limited.aside, true)
  assert.equal(limited.display, "100 积分")
})

test("缺失字段时给出 0 积分窗口而不是抛错", () => {
  const usage = buildUsage({})
  assert.equal(usage.balance, "0 积分")
  assert.equal(usage.windows.length, 1)
  assert.equal(usage.windows[0].limit, 0)
})

test("toIsoTime 把北京时间字符串转成 UTC ISO", () => {
  assert.equal(toIsoTime("2026-12-31 23:59:59"), "2026-12-31T15:59:59.000Z")
  assert.equal(toIsoTime("2027-01-15T00:00:00Z"), "2027-01-15T00:00:00.000Z")
  assert.equal(toIsoTime(1800000000), "2027-01-15T08:00:00.000Z")
  assert.equal(toIsoTime(""), undefined)
  assert.equal(toIsoTime("not a date"), undefined)
})

test("formatPoints 保留小数并加千位分隔", () => {
  assert.equal(formatPoints("1234567.5"), "1,234,567.5")
  assert.equal(formatPoints(1000), "1,000")
  assert.equal(formatPoints("0.00"), "0")
  assert.equal(formatPoints("12.345"), "12.35")
})
