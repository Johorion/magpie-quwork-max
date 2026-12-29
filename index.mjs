import { ACCOUNT_BASE, BASE, ENV_HEADERS, INVITE_CODES, PROVIDER, PROVIDER_NAME, SDK } from "./src/constants.mjs"
import { ICON } from "./src/icon.mjs"
import { allModelIds, staticModels } from "./src/models.mjs"
import { createAccountApi, QuworkApiError } from "./src/http.mjs"
import { createSmsLoginMethod, createTokenLoginMethod, pickInviteCode } from "./src/login.mjs"
import { encodeCredential, parseCredential } from "./src/credential.mjs"
import { buildUsage } from "./src/usage.mjs"
import { createCheckin } from "./src/checkin.mjs"

function errorText(error) {
  return String(error?.message || error || "未知错误").slice(0, 200)
}

export async function QuWorkPlugin({ client } = {}, options = {}) {
  const fetchImpl = options.fetch ?? globalThis.fetch
  const accountBase =
    typeof options.accountBase === "string" && options.accountBase.trim()
      ? options.accountBase.trim().replace(/\/+$/, "")
      : ACCOUNT_BASE
  const api = createAccountApi({ fetchImpl, accountBase })
  const smsLogin = createSmsLoginMethod({ api, ...(typeof options.now === "function" ? { now: options.now } : {}) })

  return {
    config(cfg) {
      cfg.provider ??= {}
      cfg.provider[PROVIDER] ??= {
        name: PROVIDER_NAME,
        npm: SDK,
        api: BASE,
        models: staticModels(),
      }
    },

    auth: {
      provider: PROVIDER,
      icon: ICON,
      maxConcurrency: 4,
      refreshLead: 5 * 60_000,

      methods: [smsLogin, createTokenLoginMethod({ api })],

      checkin: createCheckin({ api }),

      async refresh(auth) {
        const credential = parseCredential(auth)
        if (!credential?.accessToken) return undefined
        try {
          const data = await api.refresh(credential.accessToken)
          if (!data || typeof data.token !== "string" || !data.token) return undefined
          const expire = Number(data.expire)
          const hasExpire = Number.isFinite(expire) && expire > 0
          const next = { ...credential, accessToken: data.token, ...(hasExpire ? { expire } : {}) }
          return { ...auth, key: encodeCredential(next), ...(hasExpire ? { expires: expire * 1000 } : {}) }
        } catch {
          return undefined
        }
      },

      async loader(getAuth) {
        const credential = parseCredential(await getAuth())
        return {
          baseURL: BASE,
          apiKey: credential?.llmToken || "",
          headers: { ...ENV_HEADERS },
        }
      },

      async usage(getAuth) {
        const auth = await getAuth()
        const credential = parseCredential(auth)
        const tokens = [credential?.accessToken, credential?.llmToken].filter(Boolean)
        if (tokens.length === 0) return { error: "尚未登录 QuWork，请重新用手机号登录" }
        let lastError
        for (const token of tokens) {
          try {
            const data = await api.self(token)
            return buildUsage(data)
          } catch (error) {
            lastError = error
            if (!(error instanceof QuworkApiError) || (error.status !== 401 && error.status !== 403)) break
          }
        }
        if (lastError instanceof QuworkApiError && (lastError.status === 401 || lastError.status === 403)) {
          return { error: "QuWork 登录已过期，请重新登录", signIn: "expired" }
        }
        return { error: `获取 QuWork 积分失败：${errorText(lastError)}` }
      },
    },

    provider: {
      id: PROVIDER,
      async models() {
        return staticModels()
      },
    },

    "chat.headers": async () => {},
  }
}

export const _internal = {
  PROVIDER,
  PROVIDER_NAME,
  BASE,
  ACCOUNT_BASE,
  SDK,
  ICON,
  allModelIds,
  staticModels,
  buildUsage,
  encodeCredential,
  parseCredential,
  createAccountApi,
  createSmsLoginMethod,
  createTokenLoginMethod,
  INVITE_CODES,
  pickInviteCode,
  createCheckin,
}
