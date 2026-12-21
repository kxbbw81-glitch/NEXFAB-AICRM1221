# Muse 侧 HTTP 推送接入指南（方式 1 · 实时白盒闭环）

本目录的 [`muse-crm-bridge.mjs`](./muse-crm-bridge.mjs) 用于在 **Muse 读信 / 跑规则 / 回信** 时，实时与 GoodJob / nexfab CRM 双向联动：

1. **回信前查一次策略（防乱回刹车）**：业务员在 CRM 点过「人工接管」或亲自回信后，返回 `allowAutoReply: false`，Muse 立刻刹车不插嘴；
2. **收信/回信实时推送（带规则名）**：自动按客户串联 1~N 封往来邮件、白盒展示 Muse 命中的规则名与判断理由、并自动触发多封邮件 AI 客户分析。

---

## 一、获取连接参数

登录 `https://crm.shaoyuai.cn`（管理员/主管账号）→ 左侧 **「06 沟通中心 → 邮件协同」** → 点右上角 **「⚙ 管理员接入」**，复制 **`X-Muse-Token`**。

---

## 二、如果 Muse 支持 HTTP 请求节点（可视化工作流直接配）

### 节点 A：Muse 准备自动回复前 → 查刹车策略（GET）
- **URL**：`https://crm.shaoyuai.cn/api/muse/policy?customerEmail={{客户邮箱}}&mailbox={{公司邮箱}}`
- **Header**：`X-Muse-Token: <你的密钥>`
- **判断条件**：仅当返回 JSON 中 `allowAutoReply == true` 时继续执行自动回复；为 `false` 则跳过发信（已人工接管）。

### 节点 B：Muse 读到客户新信 / 发出自动回复后 → 推送给 CRM（POST）
- **URL**：`https://crm.shaoyuai.cn/api/muse/events`
- **Headers**：
  - `X-Muse-Token: <你的密钥>`
  - `Content-Type: application/json`
- **Body（JSON）**：
```json
{
  "mailbox": "sales@nexfab3d.com",
  "direction": "outbound_muse",
  "externalMessageId": "邮件唯一Message-ID（用于自动去重）",
  "customerEmail": "buyer@client.com",
  "customerName": "John Smith",
  "company": "Client Trading Ltd",
  "subject": "Re: PLA+ 1.75mm Inquiry",
  "bodyText": "邮件正文内容...",
  "museRuleName": "新询盘首响·标准报价规则",
  "museDecision": "命中常规型号询盘规则，自动回复参考价与免费样品政策",
  "sentAt": "2026-12-22T02:20:00.000Z"
}
```
> `direction` 取值：`inbound`（客户来信）、`outbound_muse`（Muse 自动回复）、`outbound_human`（业务员人工回复）。也支持批量传 `{ "events": [ ... ] }`。

---

## 三、如果 Muse 通过脚本 / 命令行调用（使用本项目脚本）

```bash
export CRM_BASE_URL="https://crm.shaoyuai.cn"
export MUSE_WEBHOOK_TOKEN="muse_你的密钥"

# 1. 回信前刹车检查（若已人工接管，--strict-exit 会返回退出码 2）
node scripts/muse-crm-bridge.mjs policy --email buyer@client.com --mailbox sales@nexfab3d.com --strict-exit

# 2. 推送客户来信或 Muse 自动回复（带命中规则名）
node scripts/muse-crm-bridge.mjs push \
  --direction outbound_muse \
  --mailbox sales@nexfab3d.com \
  --email buyer@client.com \
  --company "Client Trading Ltd" \
  --subject "Re: PLA+ Inquiry" \
  --body "Dear John, indicative FOB price is $6.10/spool..." \
  --rule "新询盘首响规则" \
  --decision "常规询盘自动回复参考价" \
  --msg-id "msg_20261222_001"
```

### Node.js 代码内直接引用
```js
import { checkMusePolicy, pushMuseEvent } from "./scripts/muse-crm-bridge.mjs";

const policy = await checkMusePolicy({ customerEmail: "buyer@client.com", mailbox: "sales@nexfab3d.com" });
if (!policy.allowAutoReply) {
  console.log("业务员已人工接管，停止自动回复:", policy.takeoverReason);
} else {
  // ...执行 Muse 发信...
  await pushMuseEvent({
    mailbox: "sales@nexfab3d.com",
    direction: "outbound_muse",
    externalMessageId: "msg_001",
    customerEmail: "buyer@client.com",
    subject: "Re: Inquiry",
    bodyText: "...",
    museRuleName: "新询盘首响规则"
  });
}
```
