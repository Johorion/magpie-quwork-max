export function encodeCredential(credential) {
  const payload = {
    v: 1,
    accessToken: credential.accessToken || "",
    llmToken: credential.llmToken || "",
  }
  if (credential.uid !== undefined && credential.uid !== null && credential.uid !== "") payload.uid = String(credential.uid)
  const expire = Number(credential.expire)
  if (Number.isFinite(expire) && expire > 0) payload.expire = expire
  return JSON.stringify(payload)
}

export function parseCredential(auth) {
  const raw = typeof auth?.key === "string" ? auth.key.trim() : ""
  if (!raw) return null
  if (raw.startsWith("{")) {
    try {
      const value = JSON.parse(raw)
      if (!value || typeof value !== "object") return null
      const accessToken = typeof value.accessToken === "string" ? value.accessToken.trim() : ""
      const llmToken = typeof value.llmToken === "string" ? value.llmToken.trim() : ""
      if (!accessToken && !llmToken) return null
      return {
        ...value,
        accessToken,
        llmToken,
      }
    } catch {
      return null
    }
  }
  if (raw.startsWith("sk-")) return { accessToken: "", llmToken: raw }
  return { accessToken: raw, llmToken: "" }
}
