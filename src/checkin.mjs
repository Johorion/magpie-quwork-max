import { parseCredential } from "./credential.mjs"

function messageOf(error) {
  return String(error?.message || error || "未知错误").slice(0, 200)
}

export function createCheckin({ api } = {}) {
  return async function checkin(getAuth) {
    const auth = await getAuth()
    const credential = parseCredential(auth)
    if (!credential?.accessToken) return { outcome: "inactive", message: "尚未登录 QuWork，请使用手机号登录" }
    let status
    try {
      status = await api.dailyRewardStatus(credential.accessToken)
    } catch (error) {
      if (error?.status === 401 || error?.status === 403) {
        return { outcome: "failed", message: "QuWork 登录已过期，请重新登录" }
      }
      return { outcome: "failed", message: `读取签到状态失败：${messageOf(error)}` }
    }
    if (status?.claimed === true) {
      return {
        outcome: "done",
        ...(Number.isFinite(Number(status.consecutive_days)) ? { streak: Number(status.consecutive_days) } : {}),
        message: "今日已签到",
      }
    }
    if (status?.wechat_required === true) return { outcome: "ineligible", message: "需先绑定微信后才能签到" }
    if (status?.can_claim !== true) return { outcome: "ineligible", message: "今日暂不可签到" }
    try {
      const result = await api.claimDailyReward(credential.accessToken)
      if (result?.granted === true) {
        const credit = Number(result.points ?? status.points)
        const streak = Number(result.consecutive_days ?? status.consecutive_days)
        return {
          outcome: "claimed",
          ...(Number.isFinite(credit) ? { credit } : {}),
          ...(Number.isFinite(streak) ? { streak } : {}),
          message: `签到成功，+${Number.isFinite(credit) ? credit : 0} 积分`,
        }
      }
      return { outcome: "failed", message: "签到失败，请稍后再试" }
    } catch (error) {
      if (error?.status === 401 || error?.status === 403) {
        return { outcome: "failed", message: "QuWork 登录已过期，请重新登录" }
      }
      return { outcome: "failed", message: `签到失败：${messageOf(error)}` }
    }
  }
}
