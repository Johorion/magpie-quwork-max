const UNIT = "积分"

export function toNumber(value) {
  if (typeof value === "number") return Number.isFinite(value) ? value : 0
  const parsed = Number(String(value ?? "").replace(/,/g, "").trim())
  return Number.isFinite(parsed) ? parsed : 0
}

export function formatPoints(value) {
  const number = toNumber(value)
  const rounded = Math.abs(number - Math.round(number)) < 1e-9 ? Math.round(number) : number
  const fixed = Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(2).replace(/\.?0+$/, "")
  const [integer, fraction] = fixed.split(".")
  const grouped = integer.replace(/\B(?=(\d{3})+(?!\d))/g, ",")
  return fraction ? `${grouped}.${fraction}` : grouped
}

function percentOf(used, total) {
  if (!(total > 0)) return 0
  const percent = (used / total) * 100
  return Math.round(Math.max(0, Math.min(100, percent)) * 100) / 100
}

export function toIsoTime(value) {
  if (value === null || value === undefined || value === "") return undefined
  if (typeof value === "number" && Number.isFinite(value)) {
    const milliseconds = value < 1e12 ? value * 1000 : value
    const date = new Date(milliseconds)
    return Number.isFinite(date.getTime()) ? date.toISOString() : undefined
  }
  const text = String(value).trim()
  if (!text) return undefined
  if (/^\d+$/u.test(text)) return toIsoTime(Number(text))
  const normalized = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/u.test(text) ? `${text.replace(" ", "T")}+08:00` : text
  const parsed = Date.parse(normalized)
  return Number.isFinite(parsed) ? new Date(parsed).toISOString() : undefined
}

function subscriptionOf(entitlement, user) {
  const value = entitlement.active_subscription
  if (value && typeof value === "object") return value
  const fallback = user.active_subscription
  return fallback && typeof fallback === "object" ? fallback : null
}

export function buildUsage(data) {
  const user = data && typeof data === "object" ? data : {}
  const entitlement = user.points_entitlement && typeof user.points_entitlement === "object" ? user.points_entitlement : {}
  const total = Math.max(0, toNumber(entitlement.total_points ?? user.total_points))
  const limited = Math.max(0, toNumber(entitlement.limited_points ?? user.limited_points))
  const subscription = subscriptionOf(entitlement, user)
  const planName = subscription && typeof subscription.plan_name === "string" ? subscription.plan_name.trim() : ""
  const windows = []
  let until

  if (subscription) {
    const subTotal = Math.max(0, toNumber(subscription.total_points))
    const subUsed = Math.max(0, toNumber(subscription.used_points))
    const subRemaining =
      subscription.remaining_points !== undefined && subscription.remaining_points !== null
        ? Math.max(0, toNumber(subscription.remaining_points))
        : Math.max(0, subTotal - subUsed)
    if (subTotal > 0) {
      const resetsAt = toIsoTime(subscription.expires_at)
      if (resetsAt) until = resetsAt
      windows.push({
        name: planName ? `${planName} 订阅` : "订阅积分",
        used: percentOf(subUsed, subTotal),
        limit: subTotal,
        amount: subRemaining,
        unit: UNIT,
        display: `${formatPoints(subRemaining)} / ${formatPoints(subTotal)} ${UNIT}`,
        ...(resetsAt ? { resetsAt } : {}),
      })
    }
  }

  if (windows.length === 0) {
    windows.push({
      name: "积分",
      used: 0,
      limit: total,
      amount: total,
      unit: UNIT,
      display: `${formatPoints(total)} ${UNIT}`,
    })
  } else if (total > 0) {
    windows.push({
      name: "积分余额",
      used: 0,
      aside: true,
      display: `${formatPoints(total)} ${UNIT}`,
    })
  }

  if (limited > 0) {
    windows.push({
      name: "限时积分",
      used: 0,
      aside: true,
      display: `${formatPoints(limited)} ${UNIT}`,
    })
  }

  const usage = {
    plan: planName || "QuWork",
    balance: `${formatPoints(total)} ${UNIT}`,
    ...(user.display_name || user.username ? { user: String(user.display_name || user.username) } : {}),
    ...(until ? { until } : {}),
    windows,
  }
  return usage
}
