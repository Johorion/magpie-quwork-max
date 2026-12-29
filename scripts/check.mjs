import { readFileSync, existsSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { QuWorkPlugin, _internal } from "../index.mjs"
import { buildUsage } from "../src/usage.mjs"

const root = dirname(dirname(fileURLToPath(import.meta.url)))
const failures = []
const check = (condition, message) => {
  if (!condition) failures.push(message)
}

const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8"))
check(pkg.name === "magpie-quwork-max", "package name")
check(pkg.type === "module", "package type")
check(pkg.main === "./index.mjs", "package main")
check(pkg.exports === "./index.mjs", "package exports")
check(typeof pkg.magpie?.icon === "string" && pkg.magpie.icon.startsWith("data:image/"), "magpie.icon")
check(pkg.magpie.icon.length <= 1_000_000, "magpie.icon size")
check(pkg.magpie.icon === _internal.ICON, "magpie.icon must equal src/icon.mjs ICON")
check(typeof pkg.magpie.name === "string" && Buffer.byteLength(pkg.magpie.name) <= 80, "magpie.name")
check(pkg.magpie.maxConcurrency >= 1 && pkg.magpie.maxConcurrency <= 1000, "magpie.maxConcurrency")
for (const lang of ["zh", "en"]) {
  const summary = pkg.magpie.summary?.[lang]
  check(typeof summary === "string" && Buffer.byteLength(summary) <= 300, `summary ${lang}`)
}
check(Boolean(pkg.magpie.providers?.quwork?.name), "providers.quwork.name")
for (const file of ["README.md", "CHANGELOG.md", "LICENSE", "registry-entry.json", "index.mjs"]) {
  check(existsSync(join(root, file)), `missing ${file}`)
}
const changelog = readFileSync(join(root, "CHANGELOG.md"), "utf8")
check(changelog.includes(`## ${pkg.version}`), "CHANGELOG version heading")

const pluginInstance = await QuWorkPlugin({})
const models = await pluginInstance.provider.models({}, {})
const ids = Object.keys(models)
check(ids.length === _internal.allModelIds().length, "model table id count")
for (const id of _internal.allModelIds()) {
  const model = models[id]
  check(Boolean(model), `model missing ${id}`)
  if (!model) continue
  check(model.api?.npm === "@ai-sdk/anthropic", `${id} api.npm`)
  check(model.limit?.context > 0 && model.limit?.output > 0, `${id} limit`)
  check(typeof model.capabilities?.input?.image === "boolean", `${id} input.image boolean`)
  check(Array.isArray(model.modalities?.input) && Array.isArray(model.modalities?.output), `${id} modalities`)
}

const usage = buildUsage({
  points_entitlement: { total_points: "10.5", limited_points: "0", permanent_points: "10.5", active_subscription: null },
})
check(usage.windows?.[0]?.used === 0 && usage.windows?.[0]?.limit === 10.5, "usage window shape")
check(typeof usage.balance === "string" && usage.balance.includes("积分"), "usage balance")

check(typeof pluginInstance.config === "function", "config hook")
check(typeof pluginInstance.auth?.loader === "function", "auth.loader")
check(typeof pluginInstance.auth?.usage === "function", "auth.usage")
check(typeof pluginInstance.auth?.refresh === "function", "auth.refresh")
check(typeof pluginInstance.auth?.checkin === "function", "auth.checkin")
check(Array.isArray(pluginInstance.auth?.methods) && pluginInstance.auth.methods.length >= 1, "auth.methods")
check(typeof pluginInstance.provider?.models === "function", "provider.models")

if (failures.length > 0) {
  console.error(`FAIL\n- ${failures.join("\n- ")}`)
  process.exitCode = 1
} else {
  console.log(`OK ${ids.length} models, ${pkg.magpie.name} v${pkg.version}`)
}
