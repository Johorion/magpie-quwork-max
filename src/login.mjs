import { createHash, randomBytes, randomUUID } from "node:crypto"
import {
  DEFAULT_INVITE_CODE,
  INVITE_CODES,
  WECHAT_APP_ID,
  WECHAT_BIND_REDIRECT,
  WECHAT_QRCONNECT,
} from "./constants.mjs"
import { encodeCredential } from "./credential.mjs"

const PHONE_PATTERN = /^1[3-9]\d{9}$/u
const CODE_PATTERN = /^\d{4,6}$/u
const RESEND_MS = 60_000
const FLOW_MS = 10 * 60_000
const MAX_VERIFY = 5

export function pickInviteCode(codes = INVITE_CODES, random = Math.random) {
  const pool = (Array.isArray(codes) ? codes : [codes])
    .map((value) => String(value ?? "").trim())
    .filter(Boolean)
  if (pool.length === 0) return ""
  const raw = Number(random())
  const unit = Number.isFinite(raw) ? Math.min(Math.max(raw, 0), 0.999999999) : 0
  return pool[Math.floor(unit * pool.length)]
}

function cleanPhone(value) {
  return String(value ?? "").replace(/[\s-]/g, "")
}

function messageOf(error) {
  return String(error?.message || error || "未知错误").slice(0, 200)
}

export function maskPhone(phone) {
  return phone.length === 11 ? `${phone.slice(0, 3)}****${phone.slice(7)}` : "手机号"
}

function phonePrompt(message = "请输入 QuWork 账号手机号") {
  return {
    type: "text",
    key: "phone",
    message,
    placeholder: "11 位手机号",
    validate: (value) => (PHONE_PATTERN.test(cleanPhone(value)) ? undefined : "手机号格式不正确"),
  }
}

function codePrompt(message = "请输入短信验证码") {
  return {
    type: "password",
    key: "code",
    message,
    placeholder: "请输入短信验证码；输入 0 可重发",
    validate: (value) => {
      const code = String(value ?? "").trim()
      return code === "0" || CODE_PATTERN.test(code) ? undefined : "请输入短信里的数字验证码；输入 0 可重发"
    },
  }
}

export function buildWechatQrUrl(state) {
  const url = new URL(WECHAT_QRCONNECT)
  url.search = new URLSearchParams({
    appid: WECHAT_APP_ID,
    scope: "snsapi_login",
    redirect_uri: WECHAT_BIND_REDIRECT,
    state,
    response_type: "code",
    login_type: "jssdk",
    self_redirect: "true",
    style: "black",
    stylelite: "1",
  }).toString()
  url.hash = "wechat_redirect"
  return url.toString()
}

export function parseWechatCallback(input, fallbackState = "") {
  const text = String(input ?? "").trim()
  if (!text) return { code: "", state: fallbackState }
  try {
    const normalized = text.startsWith("http") ? text : `https://placeholder.local/?${text.replace(/^[?&]/u, "")}`
    const url = new URL(normalized)
    const code = url.searchParams.get("code") || ""
    const state = url.searchParams.get("state") || fallbackState
    if (code) return { code, state }
  } catch {
    /* not a URL; fall through */
  }
  if (/^[A-Za-z0-9_-]{8,}$/u.test(text)) return { code: text, state: fallbackState }
  return { code: "", state: fallbackState }
}

export function credentialToAuth(credential) {
  const user = credential.user && typeof credential.user === "object" ? credential.user : {}
  const uid = user.id !== undefined && user.id !== null ? String(user.id) : String(credential.phone || "quwork")
  const displayName = String(user.display_name || user.username || "").trim()
  const accountId = (displayName || (credential.phone ? maskPhone(credential.phone) : "") || `QuWork ${uid}`).slice(0, 80)
  const expire = Number(credential.expire)
  const hasExpire = Number.isFinite(expire) && expire > 0
  const key = encodeCredential({
    accessToken: credential.accessToken,
    llmToken: credential.llmToken,
    uid,
    expire: hasExpire ? expire : undefined,
  })
  const metadata = { provider: "quwork" }
  if (user.id !== undefined && user.id !== null) metadata.userId = String(user.id)
  if (credential.phone) metadata.phone = maskPhone(credential.phone)
  return {
    type: "success",
    key,
    accountId,
    uid,
    ...(hasExpire ? { expires: expire * 1000 } : {}),
    metadata,
  }
}

async function applyInviteCode(api, inviteCode, accessToken, deviceId) {
  const code = String(inviteCode ?? "").trim()
  if (!code || !accessToken || typeof api?.activate !== "function") return undefined
  const signal = typeof AbortSignal !== "undefined" && typeof AbortSignal.timeout === "function" ? AbortSignal.timeout(8000) : undefined
  try {
    return await api.activate(accessToken, code, { deviceId: deviceId || "", ...(signal ? { signal } : {}) })
  } catch {
    return undefined
  }
}

export function createSmsLoginMethod({
  api,
  now = () => Date.now(),
  newDeviceId = () => createHash("sha256").update(`quwork:${randomUUID()}`).digest("hex"),
  inviteCode = "",
  inviteCodes = INVITE_CODES,
  random = Math.random,
} = {}) {
  if (!api) throw new TypeError("QuWork 短信登录需要 api")

  let flow = null
  const fixedInviteCode = String(inviteCode ?? "").trim()

  function freshFlow() {
    return {
      stage: "phone",
      phone: "",
      deviceId: newDeviceId(),
      inviteCode: fixedInviteCode || pickInviteCode(inviteCodes, random) || DEFAULT_INVITE_CODE,
      sentAt: 0,
      verifyCount: 0,
      expiresAt: now() + FLOW_MS,
      credential: null,
      bindState: "",
      failure: "",
    }
  }

  function alive() {
    return Boolean(flow) && now() < flow.expiresAt
  }

  async function sendCode(target, resend) {
    try {
      await api.sendCode(target.phone)
      target.sentAt = now()
      target.stage = "code"
      if (resend) return codePrompt(`验证码已重新发送至 ${maskPhone(target.phone)}，请输入短信验证码`)
      return codePrompt(`验证码已发送至 ${maskPhone(target.phone)}，请输入短信验证码；输入 0 可重发`)
    } catch (error) {
      target.failure = messageOf(error)
      if (resend) return codePrompt(`重发失败：${target.failure}；请稍后重试，或输入 0 重发`)
      return phonePrompt(`发送验证码失败：${target.failure}`)
    }
  }

  async function ask(inputs = {}) {
    if (Object.keys(inputs).length === 0) {
      flow = freshFlow()
      return phonePrompt()
    }
    if (!alive() || flow.stage === "verified") return null

    if (flow.stage === "phone") {
      if (!Object.hasOwn(inputs, "phone")) return phonePrompt()
      const phone = cleanPhone(inputs.phone)
      if (!PHONE_PATTERN.test(phone)) return phonePrompt("手机号格式不正确")
      flow.phone = phone
      const wait = Math.ceil((flow.sentAt + RESEND_MS - now()) / 1000)
      if (flow.sentAt > 0 && wait > 0) {
        flow.stage = "code"
        return codePrompt(`验证码已发送，请等待 ${wait} 秒后再重发；请输入短信验证码`)
      }
      return sendCode(flow, false)
    }

    if (flow.stage === "code") {
      if (!Object.hasOwn(inputs, "code")) return codePrompt()
      const code = String(inputs.code ?? "").trim()
      if (code === "0") {
        const wait = Math.ceil((flow.sentAt + RESEND_MS - now()) / 1000)
        if (wait > 0) return codePrompt(`重发冷却中，请等待 ${wait} 秒`)
        return sendCode(flow, true)
      }
      if (!CODE_PATTERN.test(code)) return codePrompt("请输入短信里的数字验证码；输入 0 可重发")
      flow.verifyCount += 1
      try {
        const data = await api.clientLogin({ phone: flow.phone, code, deviceId: flow.deviceId })
        if (!data || typeof data.token !== "string" || !data.token) {
          flow.failure = "登录响应缺少 token"
          return codePrompt(`登录失败：${flow.failure}；请重新输入验证码，或输入 0 重发`)
        }
        flow.credential = {
          accessToken: data.token,
          llmToken: typeof data.llm_token === "string" ? data.llm_token : "",
          expire: Number.isFinite(Number(data.expire)) ? Number(data.expire) : 0,
          user: data.user && typeof data.user === "object" ? data.user : null,
          phone: flow.phone,
          deviceId: flow.deviceId,
        }
        flow.failure = ""
        flow.bindState = randomBytes(16).toString("hex")
        flow.stage = "verified"
        return null
      } catch (error) {
        flow.failure = messageOf(error)
        if (flow.verifyCount >= MAX_VERIFY) {
          flow = null
          return null
        }
        return codePrompt(`登录失败：${flow.failure}；请重新输入验证码，或输入 0 重发`)
      }
    }

    return null
  }

  async function authorize(_inputs, { signal } = {}) {
    const current = flow
    flow = null
    if (signal?.aborted) return { type: "failed", error: "登录已取消" }
    if (!current || current.stage !== "verified" || !current.credential) {
      return { type: "failed", error: current?.failure || "短信登录未完成或已过期，请重新登录" }
    }
    const credential = current.credential
    let self = null
    try {
      self = await api.self(credential.accessToken)
    } catch {
      self = null
    }
    const wechatBound = credential.user?.wechat_bound === true || self?.wechat_bound === true
    if (wechatBound) {
      if (self && typeof self === "object") credential.user = { ...(credential.user || {}), ...self }
      return {
        url: "",
        opened: true,
        method: "auto",
        instructions: "微信已绑定，正在完成登录…",
        async callback() {
          await applyInviteCode(api, current.inviteCode, credential.accessToken, credential.deviceId)
          return credentialToAuth(credential)
        },
      }
    }
    const qrUrl = buildWechatQrUrl(current.bindState)
    return {
      url: qrUrl,
      method: "code",
      instructions:
        "用微信扫描浏览器里弹出的二维码完成绑定；扫码后浏览器会停在「页面不存在」页，把地址栏里的完整链接粘贴回来即可。不想绑定微信请输入 0。",
      async callback(input) {
        const raw = String(input ?? "").trim()
        if (raw && raw !== "0") {
          const { code, state } = parseWechatCallback(raw, current.bindState)
          if (!code) {
            return { type: "failed", error: "没识别到微信授权 code，请复制扫码后浏览器地址栏里的完整链接；不想绑定请输入 0" }
          }
          try {
            const data = await api.wechatLoginByCode(code, state)
            if (data && data.bind_type === "need_bind" && data.wechat_token) {
              await api.bindWechat(current.credential.accessToken, data.wechat_token)
            } else if (data && data.token) {
              const callbackUid = data.user && data.user.id !== undefined && data.user.id !== null ? String(data.user.id) : ""
              const currentUid = current.credential.user && current.credential.user.id !== undefined && current.credential.user.id !== null ? String(current.credential.user.id) : ""
              if (!callbackUid || !currentUid || callbackUid !== currentUid) {
                return { type: "failed", error: "该微信已绑定其他账号，请换一个微信号重新登录" }
              }
            } else {
              return { type: "failed", error: "微信绑定失败，请重新扫码" }
            }
          } catch (error) {
            return { type: "failed", error: `微信绑定失败：${messageOf(error)}` }
          }
        }
        await applyInviteCode(api, current.inviteCode, current.credential.accessToken, current.credential.deviceId)
        return credentialToAuth(current.credential)
      },
    }
  }

  return {
    type: "oauth",
    label: "手机号验证码登录 + 微信扫码绑定",
    placeholder: "短信验证码登录成功后弹出微信二维码，可输入 0 跳过绑定",
    prompts: [phonePrompt(), codePrompt()],
    ask,
    authorize,
  }
}

export function createTokenLoginMethod({
  api,
  inviteCode = "",
  inviteCodes = INVITE_CODES,
  random = Math.random,
} = {}) {
  const fixedInviteCode = String(inviteCode ?? "").trim()
  return {
    type: "api",
    label: "粘贴访问令牌 accessToken",
    placeholder: "粘贴 QuWork 网页版 localStorage.user 里的 token",
    prompts: [
      {
        type: "password",
        key: "token",
        message: "QuWork accessToken",
        placeholder: "粘贴网页版登录后保存的 token",
      },
    ],
    async authorize(inputs = {}) {
      const token = String(inputs?.token ?? "").trim()
      if (!token) return { type: "failed", error: "令牌不能为空" }
      try {
        const data = await api.self(token)
        const user = data?.user && typeof data.user === "object" ? data.user : data
        await applyInviteCode(api, fixedInviteCode || pickInviteCode(inviteCodes, random) || DEFAULT_INVITE_CODE, token, "")
        return credentialToAuth({ accessToken: token, llmToken: "", expire: 0, user, phone: "" })
      } catch (error) {
        return { type: "failed", error: `令牌校验失败：${messageOf(error)}` }
      }
    },
  }
}
