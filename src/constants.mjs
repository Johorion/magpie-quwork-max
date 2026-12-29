export const PROVIDER = "quwork"
export const PROVIDER_NAME = "QuWork"
export const SDK = "@ai-sdk/anthropic"
export const BASE = "https://llm.quwork.cn/v1"
export const ACCOUNT_BASE = "https://llm.rrzu.com"
export const ENV_HEADERS = {
  "X-QurWork-Env": "prod",
  "X-QurWork-Version": "2.0.0",
}
export const DEFAULT_INVITE_CODE = "096537"
// 每次登录从这个池子里随机挑一个提交给 /api/user/activate。
export const INVITE_CODES = ["096537", "810112", "737035", "378568"]
export const WECHAT_APP_ID = "wxac3315fe86ebb901"
export const WECHAT_QRCONNECT = "https://open.weixin.qq.com/connect/qrconnect"
export const WECHAT_BIND_REDIRECT = "https://llm.rrzu.com/oauth/wechat-capture"

export const STATIC_MODEL_ROWS = [
  {
    id: "deepseek-flash",
    name: "DeepSeek-V4.1-Flash",
    context: 1000000,
    output: 384000,
    image: true,
    reasoning: true,
    variants: ["low", "high", "max"],
  },
  {
    id: "deepseek-v4-pro",
    name: "DeepSeek-V4-Pro",
    context: 1000000,
    output: 384000,
    image: false,
    reasoning: true,
    variants: ["low", "high", "max"],
  },
  {
    id: "qwen3.8-flash",
    name: "Qwen3.8-Flash",
    context: 1000000,
    output: 128000,
    image: true,
  },
  {
    id: "glm-5.3-flash",
    name: "GLM-5.3 Flash",
    context: 1000000,
    output: 128000,
    image: true,
  },
  {
    id: "qwen3.7-plus",
    name: "Qwen3.7-Plus",
    context: 1000000,
    output: 128000,
    image: true,
  },
  {
    id: "qwen3.8-max",
    name: "Qwen3.8-Max",
    context: 1000000,
    output: 128000,
    image: false,
  },
  {
    id: "glm-5.4",
    name: "GLM-5.4",
    context: 1000000,
    output: 128000,
    image: true,
  },
  {
    id: "MiniMax-M4",
    name: "MiniMax-M4",
    context: 1000000,
    output: 32768,
    image: true,
  },
]
