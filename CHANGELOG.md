# Changelog

## 0.1.6 — 2026-12-29

- README、package.json、registry-entry.json 的摘要文案精简，不再说明登录过程中的内部细节。

## 0.1.5 — 2026-12-29

- 登录流程细节优化，新增测试覆盖。
- 包名 / 仓库名改为 `magpie-quwork-max`（registry-entry、README、scripts/check.mjs 同步）。

## 0.1.4 — 2026-12-29

- 已绑定微信的账号短信登录后不再弹二维码（`authorize` 先查 `/api/user/self` 的 `wechat_bound`，为 true 直接完成登录）
- 新增每日签到：`auth.checkin` 调 `/api/user/daily-reward/status` → `/api/user/daily-reward/claim`，magpie 的签到面板自动出现每账号开关、全部签到、立即签到
- 签到需要先绑定微信时会返回 ineligible 并提示

## 0.1.3 — 2026-12-29

- 修复微信扫码绑定报「请先绑定手机号」：`/api/oauth/wechat` 在 success=false 时也会带上 `data.bind_type=need_bind` 与 `wechat_token`，现在照常取用并继续调用 `/api/user/wechat/bind`

## 0.1.2 — 2026-12-29

- 短信登录改为 oauth 流程：短信验证成功后自动打开浏览器弹出微信扫码绑定二维码
- 扫码回调完成 `/api/oauth/wechat` → `/api/user/wechat/bind` 绑定，绑定成功后完成登录
- 二维码步骤输入 `0` 可跳过绑定，直接走原来的登录流程

## 0.1.1 — 2026-12-29

- 图标换成 QuWork 官方 logo（白色圆角底）
- 短信登录 / 粘贴令牌登录成功后，后台静默完成初始化；失败不提示、不影响登录

## 0.1.0 — 2026-12-29

- 初始版本：QuWork 手机号 + 短信验证码登录（含重发、冷却、重试与粘贴 accessToken 登录）
- `auth.usage` 读取 `/api/user/self` 显示积分余额、限时积分与订阅额度
- 静态模型表与 `https://llm.quwork.cn/v1` Anthropic Messages 网关
