/**
 * === CUSTOM: Hostinger Agentic Mail (15 邮箱) -> GoodJob CRM Muse 邮件协同看板同步脚本 ===
 *
 * 特点：
 * 1. 自动读取本机 HostingerCLI 配置的 mail-nexfab3d.yaml (10邮箱) + mail-shop.nexfab3d.yaml (5邮箱)
 * 2. 自动过滤退信 / MAILER-DAEMON / 休假自动回复等系统噪音邮件
 * 3. 默认开启“真实互动聚焦模式”：自动提取所有在 INBOX 有真实客户来信的客户邮箱，
 *    并把这批客户在 INBOX + Sent 里的全部双向往来邮件完整串联推送到 CRM（避免 4,000+ 封无回复冷开发信灌脏看板）
 * 4. 幂等去重（基于 externalMessageId），可安全重复运行或挂 Windows 计划任务每 5 分钟跑一次
 *
 * 用法示例：
 *   node scripts/sync-hostinger-to-crm.mjs --crm-url https://你的CRM地址 --token muse_xxx --days 30
 *   node scripts/sync-hostinger-to-crm.mjs --dry-run --days 14
 */
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import fs from "node:fs/promises";
import path from "node:path";

const exec = promisify(execFile);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function parseArgs(argv) {
  const args = {
    cliDir: process.env.HOSTINGER_CLI_DIR || "C:/Users/Administrator/AppData/Local/HostingerCLI",
    crmUrl: process.env.CRM_BASE_URL || "http://127.0.0.1:4188",
    token: process.env.MUSE_WEBHOOK_SECRET || "",
    days: 30,
    dryRun: false,
    includeAllSent: false,
    outboxOnly: false,
    configs: ["mail-nexfab3d.yaml", "mail-shop.nexfab3d.yaml"]
  };
  for (let i = 2; i < argv.length; i++) {
    const k = argv[i];
    if (k === "--dry-run") args.dryRun = true;
    else if (k === "--include-all-sent") args.includeAllSent = true;
    else if (k === "--outbox-only") args.outboxOnly = true;
    else if (k === "--crm-url" && argv[i + 1]) args.crmUrl = argv[++i].replace(/\/+$/, "");
    else if (k === "--token" && argv[i + 1]) args.token = argv[++i].trim();
    else if (k === "--days" && argv[i + 1]) args.days = Math.max(1, Number(argv[++i]) || 30);
    else if (k === "--cli-dir" && argv[i + 1]) args.cliDir = argv[++i];
  }
  return args;
}

const SYSTEM_SENDER_RE =
  /^(mailer-daemon|postmaster|no-?reply|noreply|bounce|bounces|auto-?reply|notifications?|donotreply|daemon|hostinger|billing|security)@/i;
const SYSTEM_SUBJECT_RE =
  /(undelivered mail returned to sender|delivery status notification|mail delivery failed|returned mail|failure notice|automatic reply|auto-?reply|out of office|abwesenheitsnotiz|sending limit|quota exceeded)/i;

function isSystemNoise(email, subject) {
  if (SYSTEM_SENDER_RE.test(email || "")) return true;
  if (SYSTEM_SUBJECT_RE.test(subject || "")) return true;
  return false;
}

function extractAddress(raw) {
  if (!raw) return { email: "", name: "" };
  if (typeof raw === "string") {
    const m = raw.match(/^(.*?)<([^<>@\s]+@[^<>@\s]+)>/);
    if (m) return { name: m[1].replace(/^["'\s]+|["'\s]+$/g, ""), email: m[2].trim().toLowerCase() };
    const clean = raw.trim().toLowerCase();
    return { name: "", email: /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean) ? clean : "" };
  }
  if (Array.isArray(raw)) {
    return extractAddress(raw[0]);
  }
  if (typeof raw === "object") {
    const email = String(raw.address || raw.email || "").trim().toLowerCase();
    const name = String(raw.name || "").trim();
    return { email, name };
  }
  return { email: "", name: "" };
}

function extractAllAddresses(raw) {
  if (!raw) return [];
  if (Array.isArray(raw)) {
    return raw.flatMap(extractAllAddresses);
  }
  const single = extractAddress(raw);
  return single.email ? [single] : [];
}

function getCorporateDomain(email) {
  const at = (email || "").indexOf("@");
  if (at <= 0) return "";
  const d = email.slice(at + 1).toLowerCase();
  if (/^(gmail|googlemail|yahoo|hotmail|outlook|live|icloud|me|qq|163|126|foxmail|proton|protonmail|gmx|web|wp|o2|interia|onet|seznam|t-online|orange|free|laposte|libero|virgilio)\./i.test(d)) {
    return "";
  }
  return d;
}

const nextAllowed = new Map();
async function runHostingerCli(cliDir, configPath, cliArgs) {
  const exe = path.join(cliDir, "hostinger-mail.exe");
  const env = { ...process.env };
  delete env.HOSTINGER_MAIL_API_TOKEN;
  for (let attempt = 0; attempt < 4; attempt++) {
    const slot = Math.max(Date.now(), nextAllowed.get(configPath) || 0);
    nextAllowed.set(configPath, slot + 280);
    if (slot > Date.now()) await sleep(slot - Date.now());
    try {
      const res = await exec(exe, ["--config", configPath, ...cliArgs, "--no-input", "-o", "json"], {
        env,
        maxBuffer: 64 * 1024 * 1024,
        timeout: 45_000
      });
      return JSON.parse(res.stdout);
    } catch (err) {
      if (attempt === 3) throw err;
      await sleep(3000 * (attempt + 1));
    }
  }
}

async function listFolderMessages(cliDir, configPath, mailboxId, folderPath, cutoffMs) {
  const collected = [];
  for (let page = 1; page <= 20; page++) {
    const res = await runHostingerCli(cliDir, configPath, [
      "messages", "list", mailboxId, folderPath, "--perpage", "100", "--page", String(page)
    ]);
    const list = Array.isArray(res) ? res : (res?.data || []);
    if (!list.length) break;
    let reachedOlder = false;
    for (const m of list) {
      const ts = Date.parse(m.date || m.receivedAt || m.createdAt || "");
      if (Number.isFinite(ts) && ts < cutoffMs) {
        reachedOlder = true;
        continue;
      }
      collected.push(m);
    }
    const totalPages = res?.pagination?.totalPages || 1;
    if (reachedOlder || page >= totalPages) break;
  }
  return collected;
}

async function processOutboxQueue(args) {
  const resp = await fetch(`${args.crmUrl}/api/muse/outbox/pending`, {
    headers: { "X-Muse-Token": args.token }
  });
  if (!resp.ok) throw new Error(`拉取待发队列失败 HTTP ${resp.status}`);
  const data = await resp.json();
  const items = data.items || [];
  if (!items.length) return 0;

  // 建立 mailbox -> { configPath, resourceId } 映射
  const mailboxMap = new Map();
  for (const cfgName of args.configs) {
    const configPath = path.join(args.cliDir, "private", cfgName);
    try { await fs.access(configPath); } catch { continue; }
    const acc = await runHostingerCli(args.cliDir, configPath, ["account", "current"]);
    for (const mb of acc?.data?.mailboxes || []) {
      if (mb.address && mb.resourceId) {
        mailboxMap.set(String(mb.address).trim().toLowerCase(), { configPath, resourceId: mb.resourceId });
      }
    }
  }

  let sentCount = 0;
  for (const item of items) {
    const boxKey = String(item.mailbox || "").trim().toLowerCase();
    const target = mailboxMap.get(boxKey);
    try {
      if (!target) throw new Error(`本机 HostingerCLI 未找到发件箱授权: ${boxKey}`);
      const sendArgs = [
        "send", "email", target.resourceId,
        "--to", item.toEmail,
        "--subject", item.subject || "(No Subject)",
        "--text", item.bodyText || ""
      ];
      if (item.displayName) sendArgs.push("--displayname", item.displayName);
      await runHostingerCli(args.cliDir, target.configPath, sendArgs);
      await fetch(`${args.crmUrl}/api/muse/outbox/${encodeURIComponent(item.id)}/result`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Muse-Token": args.token },
        body: JSON.stringify({ status: "sent", sentAt: new Date().toISOString() })
      });
      sentCount++;
      console.log(`  [已发信] ${item.mailbox} -> ${item.toEmail} (${item.subject})`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      await fetch(`${args.crmUrl}/api/muse/outbox/${encodeURIComponent(item.id)}/result`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Muse-Token": args.token },
        body: JSON.stringify({ status: "failed", errorMessage: msg.slice(0, 500) })
      }).catch(() => undefined);
      console.error(`  [发信失败] ${item.mailbox} -> ${item.toEmail}: ${msg}`);
    }
  }
  return sentCount;
}

async function main() {
  const args = parseArgs(process.argv);
  if (!args.dryRun && !args.token) {
    console.error("错误：请通过 --token <X-Muse-Token> 或环境变量 MUSE_WEBHOOK_SECRET 传入 CRM 密钥（可在 CRM「邮件协同 -> 同步密钥 / 接入配置」里复制）。");
    process.exit(1);
  }

  if (args.outboxOnly) {
    const n = await processOutboxQueue(args);
    if (n > 0) console.log(`[Hostinger Outbox] 本轮成功投递 ${n} 封邮件。`);
    return;
  }

  if (!args.dryRun) {
    await processOutboxQueue(args).catch((e) => console.error("[Outbox Warn]", e.message));
  }

  const cutoffMs = Date.now() - args.days * 86_400_000;
  console.log(`[Hostinger -> CRM] 开始扫描近 ${args.days} 天邮件（dryRun=${args.dryRun}, includeAllSent=${args.includeAllSent}）...`);

  const ownAddresses = new Set();
  const rawRecords = [];
  const mailboxHeartbeats = new Map();

  for (const cfgName of args.configs) {
    const configPath = path.join(args.cliDir, "private", cfgName);
    try {
      await fs.access(configPath);
    } catch {
      console.warn(`[跳过] 未找到配置文件: ${configPath}`);
      continue;
    }
    const account = await runHostingerCli(args.cliDir, configPath, ["account", "current"]);
    const mailboxes = account?.data?.mailboxes || [];
    for (const mb of mailboxes) {
      const mbAddr = String(mb.address || "").trim().toLowerCase();
      if (!mbAddr) continue;
      ownAddresses.add(mbAddr);
      const foldersRes = await runHostingerCli(args.cliDir, configPath, ["folders", "list", mb.resourceId, "--all"]);
      const folders = Array.isArray(foldersRes) ? foldersRes : (foldersRes?.data || []);
      const targetFolders = folders.filter((f) => {
        const sp = String(f.specialUse || "");
        const p = String(f.path || "").toLowerCase();
        return sp === "\\Inbox" || sp === "\\Sent" || p === "inbox" || p === "sent" || p === "sent items";
      });

      for (const f of targetFolders) {
        if (!f.messageCount) continue;
        const isSent = String(f.specialUse || "") === "\\Sent" || String(f.path || "").toLowerCase().includes("sent");
        // 已发送文件夹至少回溯 90 天，确保老客户隔几周回复时，历史首封发信也能一并串上
        const folderCutoffMs = isSent ? Math.min(cutoffMs, Date.now() - Math.max(args.days, 90) * 86_400_000) : cutoffMs;
        const msgs = await listFolderMessages(args.cliDir, configPath, mb.resourceId, f.path, folderCutoffMs);
        console.log(`  [${mbAddr}] ${f.path}: 扫描到 ${msgs.length} 封`);
        const hb = mailboxHeartbeats.get(mbAddr) || {
          mailbox: mbAddr,
          inboxTotal: 0,
          sentTotal: 0,
          inboxMaxUid: "",
          sentMaxUid: "",
          syncedAt: new Date().toISOString()
        };
        const maxUid = msgs.reduce((mx, item) => Math.max(mx, Number(item.uid || 0)), 0);
        if (isSent) {
          hb.sentTotal = Number(f.messageCount || msgs.length || 0);
          if (maxUid > 0) hb.sentMaxUid = String(maxUid);
        } else {
          hb.inboxTotal = Number(f.messageCount || msgs.length || 0);
          if (maxUid > 0) hb.inboxMaxUid = String(maxUid);
        }
        hb.syncedAt = new Date().toISOString();
        mailboxHeartbeats.set(mbAddr, hb);
        for (const m of msgs) {
          rawRecords.push({
            configPath,
            mailboxId: mb.resourceId,
            mailbox: mbAddr,
            folderPath: f.path,
            isSent,
            meta: m
          });
        }
      }
    }
  }

  // P0-1：每轮同步上报十箱对账心跳至 POST /api/muse/mailbox-heartbeat
  if (!args.dryRun && mailboxHeartbeats.size > 0) {
    try {
      const hbResp = await fetch(`${args.crmUrl}/api/muse/mailbox-heartbeat`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Muse-Token": args.token
        },
        body: JSON.stringify({ mailboxes: [...mailboxHeartbeats.values()] })
      });
      if (hbResp.ok) {
        console.log(`[Hostinger -> CRM] 已上报 ${mailboxHeartbeats.size} 个邮箱对账心跳。`);
      }
    } catch (err) {
      console.warn(`[警告] 上报邮箱对账心跳失败: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  // 1. 先找出所有在收件箱有真实人工来信的客户邮箱集合（含企业域名索引）
  const activeCustomerEmails = new Set();
  const activeDomainToEmail = new Map();
  for (const r of rawRecords) {
    if (r.isSent) continue;
    const from = extractAddress(r.meta.from);
    const subject = String(r.meta.subject || "");
    if (!from.email || ownAddresses.has(from.email)) continue;
    if (isSystemNoise(from.email, subject)) continue;
    activeCustomerEmails.add(from.email);
    const corpDomain = getCorporateDomain(from.email);
    if (corpDomain && !activeDomainToEmail.has(corpDomain)) {
      activeDomainToEmail.set(corpDomain, from.email);
    }
  }

  // 读取本地已同步缓存，避免对已入库邮件重复读取正文
  const cacheFile = path.join(args.cliDir, "private", "synced-ids.json");
  let syncedIdSet = new Set();
  if (!args.dryRun) {
    try {
      const cached = JSON.parse(await fs.readFile(cacheFile, "utf8"));
      if (Array.isArray(cached)) syncedIdSet = new Set(cached);
    } catch {}
  }

  // 2. 筛选出需要拉取正文并推送给 CRM 的双向往来邮件（已发送同时检查 to + cc + 企业域名关联）
  const toSync = [];
  let skippedCached = 0;
  for (const r of rawRecords) {
    const from = extractAddress(r.meta.from);
    const allRecipients = [...extractAllAddresses(r.meta.to), ...extractAllAddresses(r.meta.cc)];
    const primaryTo = allRecipients[0] || { email: "", name: "" };
    const subject = String(r.meta.subject || "");
    const extId = String(r.meta.messageId || `hostinger:${r.mailboxId}:${r.folderPath}:${r.meta.uid}`);

    if (!r.isSent) {
      if (!from.email || ownAddresses.has(from.email) || isSystemNoise(from.email, subject)) continue;
      if (syncedIdSet.has(extId)) { skippedCached++; continue; }
      toSync.push({ ...r, extId, direction: "inbound", customerEmail: from.email, customerName: from.name, from, to: primaryTo });
    } else {
      let matchedCustomer = null;
      for (const rec of allRecipients) {
        if (!rec.email || ownAddresses.has(rec.email) || isSystemNoise(rec.email, subject)) continue;
        if (activeCustomerEmails.has(rec.email)) {
          matchedCustomer = { email: rec.email, name: rec.name };
          break;
        }
        const d = getCorporateDomain(rec.email);
        if (d && activeDomainToEmail.has(d)) {
          matchedCustomer = { email: activeDomainToEmail.get(d), name: rec.name };
          break;
        }
      }
      if (!matchedCustomer) {
        if (args.includeAllSent && primaryTo.email && !ownAddresses.has(primaryTo.email) && !isSystemNoise(primaryTo.email, subject)) {
          matchedCustomer = primaryTo;
        } else {
          continue;
        }
      }
      if (syncedIdSet.has(extId)) { skippedCached++; continue; }
      toSync.push({ ...r, extId, direction: "outbound_muse", customerEmail: matchedCustomer.email, customerName: matchedCustomer.name, from, to: primaryTo });
    }
  }

  console.log(`[Hostinger -> CRM] 发现真实互动客户 ${activeCustomerEmails.size} 位，本次待同步新邮件 ${toSync.length} 封（跳过已缓存 ${skippedCached} 封）。`);
  if (args.dryRun) {
    const byCustomer = new Map();
    for (const item of toSync) {
      byCustomer.set(item.customerEmail, (byCustomer.get(item.customerEmail) || 0) + 1);
    }
    console.log("前 20 位互动客户预览：", [...byCustomer.entries()].sort((a, b) => b[1] - a[1]).slice(0, 20));
    return;
  }

  // 3. 拉取正文并分批推送到 CRM POST /api/muse/events
  const events = [];
  for (let i = 0; i < toSync.length; i++) {
    const item = toSync[i];
    let bodyText = String(item.meta.snippet || item.meta.preview || "");
    try {
      const textRes = await runHostingerCli(args.cliDir, item.configPath, [
        "messages", "text", item.mailboxId, item.folderPath, String(item.meta.uid)
      ]);
      bodyText = String(textRes?.data?.text || textRes?.data?.plain || textRes?.data?.body || bodyText || "");
    } catch {
      // 正文读取偶发超时时降级用摘要
    }

    events.push({
      mailbox: item.mailbox,
      direction: item.direction,
      externalMessageId: String(item.meta.messageId || `hostinger:${item.mailboxId}:${item.folderPath}:${item.meta.uid}`),
      externalThreadId: String(item.meta.threadId || ""),
      customerEmail: item.customerEmail,
      customerName: item.customerName,
      fromEmail: item.from.email || (item.direction === "inbound" ? item.customerEmail : item.mailbox),
      fromName: item.from.name,
      toEmail: item.to.email || (item.direction === "inbound" ? item.mailbox : item.customerEmail),
      subject: String(item.meta.subject || "(无主题)"),
      bodyText,
      museRuleName: item.direction === "outbound_muse" ? "Hostinger 已发送同步" : "",
      museDecision: item.direction === "outbound_muse" ? `从 ${item.mailbox} 已发送文件夹同步` : "",
      sentAt: item.meta.date || item.meta.receivedAt || new Date().toISOString()
    });

    if ((i + 1) % 20 === 0 || i + 1 === toSync.length) {
      console.log(`  已读取正文 ${i + 1}/${toSync.length}...`);
    }
  }

  // 按每批 25 条推送给 CRM
  let totalOk = 0;
  for (let i = 0; i < events.length; i += 25) {
    const batch = events.slice(i, i + 25);
    const resp = await fetch(`${args.crmUrl}/api/muse/events`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Muse-Token": args.token
      },
      body: JSON.stringify({ events: batch })
    });
    if (!resp.ok) {
      throw new Error(`推送 CRM 失败 HTTP ${resp.status}: ${await resp.text()}`);
    }
    const json = await resp.json();
    totalOk += Number(json.succeeded || 0);
    for (const ev of batch) {
      if (ev.externalMessageId) syncedIdSet.add(ev.externalMessageId);
    }
    console.log(`  已推送批次 ${Math.floor(i / 25) + 1}：成功 ${json.succeeded}/${batch.length}`);
  }

  if (events.length > 0) {
    await fs.writeFile(cacheFile, JSON.stringify([...syncedIdSet].slice(-20000)), "utf8").catch(() => undefined);
  }
  console.log(`[Hostinger -> CRM] 同步完成！共成功同步 ${totalOk}/${events.length} 封邮件。`);
}

main().catch((err) => {
  console.error("[Hostinger -> CRM ERROR]", err instanceof Error ? err.message : err);
  process.exit(1);
});
