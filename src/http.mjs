import { ACCOUNT_BASE, ENV_HEADERS } from "./constants.mjs"

export class QuworkApiError extends Error {
  constructor(message, { status = 0, payload = null, code = "" } = {}) {
    super(message)
    this.name = "QuworkApiError"
    this.status = status
    this.payload = payload
    this.code = code
  }
}

function messageOf(payload, fallback) {
  const text = typeof payload?.message === "string" ? payload.message.trim() : ""
  if (text) return text.slice(0, 300)
  const error = typeof payload?.error?.message === "string" ? payload.error.message.trim() : ""
  return error ? error.slice(0, 300) : fallback
}

async function readPayload(response) {
  const text = await response.text().catch(() => "")
  if (!text) return null
  try {
    return JSON.parse(text)
  } catch {
    return { message: text.slice(0, 300) }
  }
}

export function createAccountApi({ fetchImpl = globalThis.fetch, accountBase = ACCOUNT_BASE } = {}) {
  if (typeof fetchImpl !== "function") throw new TypeError("QuWork 账号接口需要 fetch")

  async function request(path, { method = "GET", headers = {}, body, signal } = {}) {
    let response
    try {
      response = await fetchImpl(`${accountBase}${path}`, {
        method,
        headers: { Accept: "application/json", ...headers },
        body,
        signal,
      })
    } catch (error) {
      if (error?.name === "AbortError") throw error
      throw new QuworkApiError(`网络请求失败：${error?.message || error}`, { code: "network" })
    }
    const payload = await readPayload(response)
    if (!response.ok) {
      throw new QuworkApiError(messageOf(payload, `QuWork 接口返回 ${response.status}`), {
        status: response.status,
        payload,
        code: "http",
      })
    }
    if (payload?.success === false) {
      throw new QuworkApiError(messageOf(payload, "QuWork 请求失败"), {
        status: response.status,
        payload,
        code: "business",
      })
    }
    return payload?.data ?? null
  }

  return {
    async sendCode(phone, { signal } = {}) {
      const form = new URLSearchParams({ phone, type: "login" })
      return request("/api/sendVerifyCode", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: form.toString(),
        signal,
      })
    },

    async clientLogin({ phone, code, deviceId, channelId }, { signal } = {}) {
      const payload = {
        phone,
        verification_code: code,
        platform: "qurvis",
        device_identifier: deviceId,
        device_uuid: "",
      }
      if (channelId) payload.channelId = channelId
      return request("/api/user/client/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
        signal,
      })
    },

    async self(accessToken, { signal } = {}) {
      return request("/api/user/self", {
        headers: { Authorization: `Bearer ${accessToken}`, ...ENV_HEADERS },
        signal,
      })
    },

    async refresh(accessToken, { signal } = {}) {
      return request("/api/user/refresh", {
        headers: { Authorization: `Bearer ${accessToken}`, ...ENV_HEADERS },
        signal,
      })
    },

    async activate(accessToken, inviteCode, { deviceId = "", signal } = {}) {
      return request("/api/user/activate", {
        method: "POST",
        headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json", ...ENV_HEADERS },
        body: JSON.stringify({
          invite_code: inviteCode,
          device_identifier: deviceId,
          device_uuid: "",
        }),
        signal,
      })
    },

    async wechatLoginByCode(code, state, { signal } = {}) {
      const query = new URLSearchParams({ code, state, platform: "qurvis" })
      let response
      try {
        response = await fetchImpl(`${accountBase}/api/oauth/wechat?${query.toString()}`, {
          headers: { Accept: "application/json", ...ENV_HEADERS },
          signal,
        })
      } catch (error) {
        if (error?.name === "AbortError") throw error
        throw new QuworkApiError(`网络请求失败：${error?.message || error}`, { code: "network" })
      }
      const payload = await readPayload(response)
      if (!response.ok) {
        throw new QuworkApiError(messageOf(payload, `QuWork 接口返回 ${response.status}`), {
          status: response.status,
          payload,
          code: "http",
        })
      }
      const data = payload?.data && typeof payload.data === "object" ? payload.data : null
      if (data && data.bind_type === "need_bind" && data.wechat_token) return data
      if (payload?.success === false) {
        throw new QuworkApiError(messageOf(payload, "微信授权失败"), {
          status: response.status,
          payload,
          code: "business",
        })
      }
      return data
    },

    async bindWechat(accessToken, wechatToken, { signal } = {}) {
      return request("/api/user/wechat/bind", {
        method: "POST",
        headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json", ...ENV_HEADERS },
        body: JSON.stringify({ wechat_token: wechatToken }),
        signal,
      })
    },

    async dailyRewardStatus(accessToken, { signal } = {}) {
      return request("/api/user/daily-reward/status", {
        headers: { Authorization: `Bearer ${accessToken}`, ...ENV_HEADERS },
        signal,
      })
    },

    async claimDailyReward(accessToken, { signal } = {}) {
      return request("/api/user/daily-reward/claim", {
        method: "POST",
        headers: { Authorization: `Bearer ${accessToken}`, ...ENV_HEADERS },
        signal,
      })
    },
  }
}
