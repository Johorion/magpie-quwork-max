import { BASE, SDK, STATIC_MODEL_ROWS } from "./constants.mjs"

export function modelEntry(row) {
  const image = row.image === true
  const entry = {
    id: row.id,
    name: row.name,
    api: { id: row.id, url: BASE, npm: SDK },
    status: "active",
    limit: { context: row.context, output: row.output },
    modalities: { input: image ? ["text", "image"] : ["text"], output: ["text"] },
    capabilities: {
      reasoning: row.reasoning === true,
      toolcall: true,
      attachment: image,
      input: { text: true, image, audio: false, video: false, pdf: false },
      output: { text: true },
    },
  }
  if (Array.isArray(row.variants) && row.variants.length > 0) {
    entry.variants = Object.fromEntries(row.variants.map((variant) => [variant, {}]))
  }
  return entry
}

export function staticModels() {
  return Object.fromEntries(STATIC_MODEL_ROWS.map((row) => [row.id, modelEntry(row)]))
}

export function allModelIds() {
  return STATIC_MODEL_ROWS.map((row) => row.id)
}
