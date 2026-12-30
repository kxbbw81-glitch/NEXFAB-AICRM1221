#!/usr/bin/env node
/**
 * === CUSTOM: NexFab 外贸 CRM 总调度只读巡检脚本 (crm-watchdog.mjs) ===
 * 用法：
 *   node scripts/crm-watchdog.mjs
 * 可选环境变量（严禁把密码写死进 Git）：
 *   CRM_BASE_URL=https://crm.shaoyuai.cn
 *   CRM_WATCHDOG_EMAIL=<主管或管理员邮箱>
 *   CRM_WATCHDOG_PASSWORD=<密码>
 *   CRM_WATCHDOG_JSON=1   # 输出结构化 JSON 便于自动化接入
 *
 * 只读原则：仅调用 GET 只读接口与登录鉴权，绝不修改任何业务数据或重启服务。
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..");

const BASE_URL = (process.env.CRM_BASE_URL || "https://crm.shaoyuai.cn").replace(/\/+$/, "");
const EMAIL = (process.env.CRM_WATCHDOG_EMAIL || "").trim();
const PASSWORD = (process.env.CRM_WATCHDOG_PASSWORD || "").trim();
const AS_JSON = process.env.CRM_WATCHDOG_JSON === "1";

const checks = [];
function addCheck(name, status, detail, meta = undefined) {
  checks.push({ name, status, detail, ...(meta ? { meta } : {}) });
}

async function fetchJson(urlPath, token = "", options = {}) {
  const headers = { ...(options.headers || {}) };
  if (token) headers.Authorization = `Bearer ${token}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15_000);
  try {
    const res = await fetch(`${BASE_URL}${urlPath}`, {
      ...options,
      headers,
      signal: controller.signal
    });
    const text = await res.text();
    let data = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      data = { raw: text.slice(0, 300) };
    }
    return { ok: res.ok, status: res.status, data };
  } finally {
    clearTimeout(timer);
  }
}

function readLocalVersion() {
  try {
    return fs.readFileSync(path.join(REPO_ROOT, "VERSION"), "utf8").trim();
  } catch {
    return "";
  }
}

function minutesAgo(iso) {
  if (!iso) return Infinity;
  const ts = Date.parse(iso);
  if (Number.isNaN(ts)) return Infinity;
  return Math.round((Date.now() - ts) / 60_000);
}

async function main() {
  const startedAt = new Date().toISOString();
  const localVersion = readLocalVersion();

  // 1. 线上健康与版本一致性
  let liveVersion = "";
  try {
    const health = await fetchJson("/api/health");
    if (!health.ok) {
      addCheck("1. 线上服务健康", "FAIL", `HTTP ${health.status}（${BASE_URL}/api/health）`);
    } else {
      liveVersion = String(health.data?.version || "").trim();
      if (localVersion && liveVersion && localVersion !== liveVersion) {
        addCheck(
          "1. 线上服务健康与版本",
          "WARN",
          `服务在线，但线上版本 ${liveVersion} 与本地 VERSION(${localVersion}) 不一致（可能尚在部署或未推版）`,
          { liveVersion, localVersion }
        );
      } else {
        addCheck("1. 线上服务健康与版本", "PASS", `在线正常，版本一致：${liveVersion || "unknown"}`, {
          liveVersion,
          localVersion
        });
      }
    }
  } catch (err) {
    addCheck("1. 线上服务健康", "FAIL", `无法连接 ${BASE_URL}：${err instanceof Error ? err.message : String(err)}`);
  }

  // 登录获取只读巡检 Token
  let token = "";
  if (EMAIL && PASSWORD) {
    try {
      const login = await fetchJson("/api/auth/login", "", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: EMAIL, password: PASSWORD })
      });
      if (login.ok && login.data?.token) {
        token = login.data.token;
      } else {
        addCheck("鉴权登录", "FAIL", `登录失败 HTTP ${login.status}，无法继续深度只读巡检`);
      }
    } catch (err) {
      addCheck("鉴权登录", "FAIL", `登录请求异常：${err instanceof Error ? err.message : String(err)}`);
    }
  } else {
    addCheck(
      "深度只读巡检（需凭证）",
      "WARN",
      "未设置 CRM_WATCHDOG_EMAIL / CRM_WATCHDOG_PASSWORD 环境变量，已跳过登录后接口校验"
    );
  }

  if (token) {
    // 2 & 3. 邮件概览 + 十箱同步心跳 + 待回复三端单一口径
    const [ovRes, cntRes, wbRes, evRes, dupRes, obRes, whRes, supRes] = await Promise.all([
      fetchJson("/api/muse-mail/overview", token),
      fetchJson("/api/mail/pending-reply/count", token),
      fetchJson("/api/workbench/command-center", token),
      fetchJson("/api/muse-mail/sync-events?limit=20", token),
      fetchJson("/api/muse-mail/threads/duplicates", token),
      fetchJson("/api/muse-mail/outbox?limit=50", token),
      fetchJson("/api/v1/webhooks/hostinger/health", token),
      fetchJson("/api/v1/suppression", token)
    ]);

    // 2. 十箱同步心跳与滞后检查
    if (!ovRes.ok) {
      addCheck("2. 十箱同步心跳与滞后", "FAIL", `/api/muse-mail/overview 返回 HTTP ${ovRes.status}`);
    } else {
      const boxes = Array.isArray(ovRes.data?.mailboxSyncStatus) ? ovRes.data.mailboxSyncStatus : [];
      const maxLag = boxes.reduce((m, b) => Math.max(m, minutesAgo(b.syncedAt)), 0);
      const staleBoxes = boxes.filter((b) => minutesAgo(b.syncedAt) > 30).map((b) => `${b.mailbox}(${minutesAgo(b.syncedAt)}m)`);
      if (boxes.length < 10) {
        addCheck("2. 十箱同步心跳与滞后", "WARN", `仅上报 ${boxes.length}/10 个邮箱心跳（滞后最大 ${Number.isFinite(maxLag) ? maxLag : "?"} 分钟）`, {
          reportedBoxes: boxes.length,
          staleBoxes
        });
      } else if (maxLag > 120) {
        addCheck("2. 十箱同步心跳与滞后", "FAIL", `10 箱心跳滞后严重（最大 ${maxLag} 分钟）：${staleBoxes.slice(0, 4).join(", ")}`, {
          reportedBoxes: boxes.length,
          maxLag,
          staleBoxes
        });
      } else if (staleBoxes.length > 0) {
        addCheck("2. 十箱同步心跳与滞后", "WARN", `10/10 邮箱已上报，但 ${staleBoxes.length} 箱滞后 >30 分钟：${staleBoxes.slice(0, 4).join(", ")}`, {
          reportedBoxes: boxes.length,
          maxLag,
          staleBoxes
        });
      } else {
        addCheck("2. 十箱同步心跳与滞后", "PASS", `10/10 邮箱心跳正常，最大滞后 ${maxLag} 分钟`, {
          reportedBoxes: boxes.length,
          maxLag
        });
      }
    }

    // 3. 待回复单一口径一致性（P0-3）
    if (!ovRes.ok || !cntRes.ok || !wbRes.ok) {
      addCheck("3. 待回复三端单一口径", "FAIL", `接口异常：overview=${ovRes.status} count=${cntRes.status} workbench=${wbRes.status}`);
    } else {
      const cOverview = Number(ovRes.data?.stats?.inboxPendingCount ?? -1);
      const cThreadIds = Array.isArray(ovRes.data?.pendingThreadIds) ? ovRes.data.pendingThreadIds.length : -1;
      const cSingle = Number(cntRes.data?.pendingCount ?? -1);
      const wbPending =
        wbRes.data?.mailCollab?.pendingReplyCount ??
        wbRes.data?.unrepliedRoster?.summary?.totalPending ??
        wbRes.data?.summary?.pendingReplyCount ??
        null;
      const allCoreMatch = cOverview === cSingle && cThreadIds === cSingle;
      const wbMatch = wbPending === null || Number(wbPending) === cSingle;
      if (allCoreMatch && wbMatch) {
        addCheck(
          "3. 待回复三端单一口径",
          "PASS",
          `全部一致：待回复 ${cSingle}（超24h: ${cntRes.data?.overdue24hCount ?? 0}，剔除非真人: ${cntRes.data?.nonHumanCount ?? 0}，剔除婉拒: ${cntRes.data?.declinedCount ?? 0}）`,
          { cOverview, cThreadIds, cSingle, wbPending }
        );
      } else {
        addCheck(
          "3. 待回复三端单一口径",
          "FAIL",
          `口径分叉！overview=${cOverview}, pendingThreadIds=${cThreadIds}, countApi=${cSingle}, workbench=${wbPending}`,
          { cOverview, cThreadIds, cSingle, wbPending }
        );
      }
    }

    // 4. 同步事件与死信队列（P1-4）
    if (!evRes.ok) {
      addCheck("4. 同步事件与死信队列", "FAIL", `/api/muse-mail/sync-events 返回 HTTP ${evRes.status}`);
    } else {
      const s = evRes.data?.stats24h || {};
      const dlCount = Array.isArray(evRes.data?.deadLetters) ? evRes.data.deadLetters.length : 0;
      const consec = Number(s.consecutiveFailures || 0);
      if (consec >= 10) {
        addCheck("4. 同步事件与死信队列", "FAIL", `连续失败 ${consec} 次！24h 失败 ${s.failed || 0}，死信 ${dlCount}`, s);
      } else if (dlCount > 0 || Number(s.failed || 0) > 0) {
        addCheck("4. 同步事件与死信队列", "WARN", `24h 新增 ${s.created || 0} / 幂等 ${s.duplicate || 0} / 失败 ${s.failed || 0}，待重放死信 ${dlCount}`, s);
      } else {
        addCheck("4. 同步事件与死信队列", "PASS", `24h 新增 ${s.created || 0} / 幂等 ${s.duplicate || 0} / 失败 0，无死信`, s);
      }
    }

    // 5. 发信队列（Outbox）状态
    if (!obRes.ok) {
      addCheck("5. 发信出箱队列", "FAIL", `/api/muse-mail/outbox 返回 HTTP ${obRes.status}`);
    } else {
      const outbox = Array.isArray(obRes.data?.outbox) ? obRes.data.outbox : [];
      const failed = outbox.filter((o) => o.status === "failed");
      const stalePending = outbox.filter((o) => o.status === "pending" && minutesAgo(o.createdAt) > 10);
      if (failed.length > 0 || stalePending.length > 0) {
        addCheck("5. 发信出箱队列", "WARN", `失败 ${failed.length} 封，超 10 分钟未投递 ${stalePending.length} 封（已发总量 ${obRes.data?.totalOutboundCount ?? "?"}）`);
      } else {
        addCheck("5. 发信出箱队列", "PASS", `无失败/卡单，累计客户会话发信 ${obRes.data?.totalOutboundCount ?? outbox.length} 封`);
      }
    }

    // 6. 重复拆分客户会话检测（P1-5）
    if (!dupRes.ok) {
      addCheck("6. 重复客户会话检测", "FAIL", `/api/muse-mail/threads/duplicates 返回 HTTP ${dupRes.status}`);
    } else {
      const groups = Array.isArray(dupRes.data?.groups) ? dupRes.data.groups : [];
      const realCustomerDups = groups.filter((g) => !String(g.groupKey || "").includes("mailinblack"));
      if (realCustomerDups.length > 0) {
        addCheck(
          "6. 重复客户会话检测",
          "WARN",
          `发现 ${realCustomerDups.length} 组真实客户重复会话待合并：${realCustomerDups.map((g) => g.groupKey).join(", ")}`
        );
      } else {
        addCheck("6. 重复客户会话检测", "PASS", `0 组真实客户拆分会话（系统验证域 ${groups.length} 组已忽略）`);
      }
    }

    // 7. Hostinger Webhook 与 Suppression 表（WS-03）
    if (!whRes.ok) {
      addCheck("7. Hostinger Webhook 与 Suppression", "WARN", `/api/v1/webhooks/hostinger/health 返回 HTTP ${whRes.status}`);
    } else {
      const supCount = Array.isArray(supRes.data?.items)
        ? supRes.data.items.length
        : Array.isArray(supRes.data?.records)
          ? supRes.data.records.length
          : Number(supRes.data?.total ?? 0);
      const deadLetters = Number(whRes.data?.deadLetterCount ?? whRes.data?.deadLetters ?? 0);
      const statusText = deadLetters > 0 ? "WARN" : "PASS";
      addCheck(
        "7. Hostinger Webhook 与 Suppression",
        statusText,
        `Webhook 接口在线（死信 ${deadLetters}，Suppression 黑名单 ${supCount} 条）`,
        { webhook: whRes.data, suppressionCount: supCount }
      );
    }

    // 8. 工作台与线索池去重校验
    if (!wbRes.ok) {
      addCheck("8. 工作台总览接口", "FAIL", `/api/workbench/command-center 返回 HTTP ${wbRes.status}`);
    } else {
      const totalLeads = wbRes.data?.summary?.totalLeadsCount ?? wbRes.data?.kpis?.totalLeads ?? "—";
      const totalCustomers = wbRes.data?.summary?.totalCustomersCount ?? wbRes.data?.kpis?.totalCustomers ?? "—";
      addCheck("8. 工作台总览接口", "PASS", `接口正常（线索池去重后: ${totalLeads}，客户数: ${totalCustomers}）`);
    }
  }

  const failCount = checks.filter((c) => c.status === "FAIL").length;
  const warnCount = checks.filter((c) => c.status === "WARN").length;
  const passCount = checks.filter((c) => c.status === "PASS").length;

  if (AS_JSON) {
    console.log(JSON.stringify({ startedAt, baseUrl: BASE_URL, summary: { passCount, warnCount, failCount }, checks }, null, 2));
  } else {
    console.log(`\n=== NexFab 外贸 CRM 总调度巡检报告 (${startedAt}) ===`);
    console.log(`目标地址: ${BASE_URL} | 本地 VERSION: ${localVersion || "unknown"}\n`);
    for (const c of checks) {
      const icon = c.status === "PASS" ? "✅" : c.status === "WARN" ? "⚠️" : "❌";
      console.log(`${icon} [${c.status}] ${c.name}: ${c.detail}`);
    }
    console.log(`\n汇总：PASS=${passCount} | WARN=${warnCount} | FAIL=${failCount}\n`);
  }

  process.exitCode = failCount > 0 ? 1 : 0;
}

main().catch((err) => {
  console.error("Watchdog fatal error:", err);
  process.exitCode = 1;
});
