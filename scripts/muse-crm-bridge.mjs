#!/usr/bin/env node
/**
 * Muse 侧 -> GoodJob / nexfab CRM 双向 HTTP 桥接脚本（零第三方依赖，Node 18+）
 *
 * 支持两种用法：
 * 1) 作为 CLI 命令供 Muse 规则 / 脚本节点调用：
 *    - 回信前刹车检查：
 *      node scripts/muse-crm-bridge.mjs policy --email buyer@client.com [--mailbox sales@nexfab3d.com] [--strict-exit]
 *    - 上报单封收信 / Muse 自动回信 / 人工回信：
 *      node scripts/muse-crm-bridge.mjs push --direction outbound_muse --email buyer@client.com --subject "Re: PLA+" --body "..." --rule "新询盘首响" --msg-id "msg_001"
 *    - 批量上报 JSON 文件（数组或 { events: [...] }）：
 *      node scripts/muse-crm-bridge.mjs push-file ./events.json
 *
 * 2) 作为 ES Module 被 Muse Node.js 脚本直接 import：
 *    import { checkMusePolicy, pushMuseEvent, pushMuseEventsBatch } from "./scripts/muse-crm-bridge.mjs";
 *
 * 环境变量（也可用 --url / --token 覆盖）：
 *   CRM_BASE_URL        默认 https://crm.shaoyuai.cn
 *   MUSE_WEBHOOK_TOKEN  在 CRM「06 沟通中心 -> 邮件协同 -> 管理员接入」复制
 */

import { readFileSync } from "node:fs";
import process from "node:process";
import { fileURLToPath } from "node:url";

const DEFAULT_CRM_URL = (process.env.CRM_BASE_URL || "https://crm.shaoyuai.cn").replace(/\/+$/, "");
const DEFAULT_TOKEN = (process.env.MUSE_WEBHOOK_TOKEN || process.env.MUSE_WEBHOOK_SECRET || "").trim();

async function fetchJsonWithRetry(url, options, { retries = 2, timeoutMs = 12_000 } = {}) {
  let lastError;
  for (let attempt = 0; attempt <= retries; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const resp = await fetch(url, { ...options, signal: controller.signal });
      const text = await resp.text();
      let data = null;
      try {
        data = JSON.parse(text);
      } catch {
        data = { raw: text };
      }
      if (resp.ok) return { ok: true, status: resp.status, data };
      // 4xx 鉴权/参数错误不重试，直接返回
      if (resp.status >= 400 && resp.status < 500) {
        return { ok: false, status: resp.status, data };
      }
      lastError = new Error(`HTTP ${resp.status}: ${text.slice(0, 300)}`);
    } catch (err) {
      lastError = err;
    } finally {
      clearTimeout(timer);
    }
    if (attempt < retries) {
      await new Promise((r) => setTimeout(r, 400 * (attempt + 1)));
    }
  }
  throw lastError || new Error("CRM HTTP request failed");
}

function resolveAuth({ baseUrl, token } = {}) {
  const url = String(baseUrl || DEFAULT_CRM_URL).replace(/\/+$/, "");
  const sec = String(token || DEFAULT_TOKEN).trim();
  if (!sec) {
    throw new Error("缺少 MUSE_WEBHOOK_TOKEN（请设置环境变量或传入 --token）");
  }
  return { baseUrl: url, token: sec };
}

/**
 * 1) 回信前查询 CRM 防乱回策略
 * 返回 { ok, allowAutoReply, takeoverStatus, takeoverReason, customerContext }
 */
export async function checkMusePolicy({ customerEmail, mailbox = "", baseUrl, token } = {}) {
  if (!customerEmail) throw new Error("checkMusePolicy 缺少 customerEmail");
  const cfg = resolveAuth({ baseUrl, token });
  const qs = new URLSearchParams({ customerEmail: String(customerEmail).trim() });
  if (mailbox) qs.set("mailbox", String(mailbox).trim());
  const res = await fetchJsonWithRetry(`${cfg.baseUrl}/api/muse/policy?${qs.toString()}`, {
    method: "GET",
    headers: {
      "X-Muse-Token": cfg.token,
      Accept: "application/json"
    }
  });
  if (!res.ok) {
    throw new Error(`策略查询失败 (HTTP ${res.status}): ${JSON.stringify(res.data)}`);
  }
  return res.data;
}

/**
 * 2) 上报单封邮件事件（客户来信 / Muse 自动回复 / 人工回复）
 */
export async function pushMuseEvent(event, { baseUrl, token } = {}) {
  return pushMuseEventsBatch([event], { baseUrl, token });
}

/**
 * 3) 批量上报邮件事件（自动按 externalMessageId 去重）
 */
export async function pushMuseEventsBatch(events, { baseUrl, token } = {}) {
  if (!Array.isArray(events) || !events.length) {
    throw new Error("pushMuseEventsBatch 需要非空事件数组");
  }
  const cfg = resolveAuth({ baseUrl, token });
  const res = await fetchJsonWithRetry(`${cfg.baseUrl}/api/muse/events`, {
    method: "POST",
    headers: {
      "X-Muse-Token": cfg.token,
      "Content-Type": "application/json",
      Accept: "application/json"
    },
    body: JSON.stringify({ events })
  });
  if (!res.ok) {
    throw new Error(`事件推送失败 (HTTP ${res.status}): ${JSON.stringify(res.data)}`);
  }
  return res.data;
}

function parseCliArgs(argv) {
  const flags = {};
  const positionals = [];
  for (let i = 0; i < argv.length; i++) {
    const cur = argv[i];
    if (cur.startsWith("--")) {
      const key = cur.slice(2);
      const next = argv[i + 1];
      if (!next || next.startsWith("--")) {
        flags[key] = true;
      } else {
        flags[key] = next;
        i++;
      }
    } else {
      positionals.push(cur);
    }
  }
  return { command: positionals[0] || "help", rest: positionals.slice(1), flags };
}

function printHelp() {
  console.log(`Muse -> CRM HTTP 桥接工具

用法：
  1. 查询防乱回策略（Muse 回复前调用）：
     node scripts/muse-crm-bridge.mjs policy --email buyer@client.com [--mailbox sales@nexfab3d.com] [--strict-exit]
     (--strict-exit：当 allowAutoReply=false 时返回退出码 2，方便脚本直接分支刹车)

  2. 上报单封收信或回信（带命中规则名）：
     node scripts/muse-crm-bridge.mjs push \\
       --direction outbound_muse \\
       --mailbox sales@nexfab3d.com \\
       --email buyer@client.com \\
       --name "John Smith" \\
       --company "Client Ltd" \\
       --subject "Re: PLA+ Inquiry" \\
       --body "Dear John, ..." \\
       --rule "新询盘首响规则" \\
       --decision "常规询盘自动回复参考价与样品政策" \\
       --msg-id "msg_20261222_001"

  3. 批量推送 JSON 文件（或 --stdin 从标准输入读取）：
     node scripts/muse-crm-bridge.mjs push-file ./events.json

公共参数 / 环境变量：
  --url   / CRM_BASE_URL        (默认 https://crm.shaoyuai.cn)
  --token / MUSE_WEBHOOK_TOKEN  (在 CRM「邮件协同 -> 管理员接入」获取)`);
}

async function runCli() {
  const { command, rest, flags } = parseCliArgs(process.argv.slice(2));
  const baseUrl = flags.url || DEFAULT_CRM_URL;
  const token = flags.token || DEFAULT_TOKEN;

  if (command === "help" || flags.help) {
    printHelp();
    return;
  }

  if (command === "policy") {
    const data = await checkMusePolicy({
      customerEmail: flags.email || flags["customer-email"] || rest[0],
      mailbox: flags.mailbox || "",
      baseUrl,
      token
    });
    console.log(JSON.stringify(data, null, 2));
    if (flags["strict-exit"] && data.allowAutoReply === false) {
      process.exitCode = 2;
    }
    return;
  }

  if (command === "push") {
    let bodyText = String(flags.body || "");
    if (flags["body-file"]) {
      bodyText = readFileSync(String(flags["body-file"]), "utf8");
    }
    const event = {
      mailbox: String(flags.mailbox || ""),
      direction: String(flags.direction || "inbound"),
      externalMessageId: String(flags["msg-id"] || flags.id || ""),
      externalThreadId: String(flags["thread-id"] || ""),
      customerEmail: String(flags.email || flags["customer-email"] || ""),
      customerName: String(flags.name || flags["customer-name"] || ""),
      company: String(flags.company || ""),
      country: String(flags.country || ""),
      fromEmail: String(flags.from || ""),
      toEmail: String(flags.to || ""),
      subject: String(flags.subject || "(无主题)"),
      bodyText,
      museRuleName: String(flags.rule || flags["rule-name"] || ""),
      museDecision: String(flags.decision || flags.reason || ""),
      sentAt: String(flags["sent-at"] || new Date().toISOString())
    };
    const data = await pushMuseEvent(event, { baseUrl, token });
    console.log(JSON.stringify(data, null, 2));
    return;
  }

  if (command === "push-file") {
    const rawText = flags.stdin
      ? readFileSync(0, "utf8")
      : readFileSync(String(rest[0] || flags.file || ""), "utf8");
    const parsed = JSON.parse(rawText);
    const events = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.events) ? parsed.events : [parsed];
    const data = await pushMuseEventsBatch(events, { baseUrl, token });
    console.log(JSON.stringify(data, null, 2));
    return;
  }

  printHelp();
  process.exitCode = 1;
}

const isMain = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];
if (isMain) {
  runCli().catch((err) => {
    console.error(`[muse-crm-bridge] ERROR: ${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  });
}
