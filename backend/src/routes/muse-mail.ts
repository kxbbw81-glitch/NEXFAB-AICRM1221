// === CUSTOM: Muse Mail Collaboration & Webhook Routes ===
import { randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import type { Express, Request, Response } from "express";
import { requireAuth } from "../auth.js";
import { readJsonSetting, writeJsonSetting } from "../json-settings.js";
import { analyzeMuseMailThread, generateMuseHumanReplyDraft, getDefaultMuseReplyRules } from "../muse-mail-ai.js";
import { classifyInboundMail, classifyThreadMessages, computePendingReplySummary, dedupeSmpSuffix, getThreadMailType, isThreadDeclined } from "../muse-mail-classifier.js";
import { detectMailLanguage, translateMail, type MailTranslateApiConfig } from "../mail-translate.js";
import { getMuseMailRepository } from "../mysql-store/muse-mail.js";
import {
  addOrUpdateHostingerToken,
  getOrInitHostingerEngineConfig,
  isHostingerSyncInFlight,
  runHostingerMailSyncOnce,
  saveHostingerEngineConfig,
  sendViaHostingerApi,
  startHostingerMailScheduler,
  toPublicEngineView
} from "../hostinger-mail-engine.js";
import { asyncRoute } from "../server-core.js";
import { getStore } from "../store.js";
import type {
  Lead,
  MuseAccountPurpose,
  MuseExternalAccount,
  MuseMailDirection,
  MuseMailMessage,
  MuseMailThread,
  MuseReplyRule,
  MuseReplyRuleCategory,
  MuseTakeoverStatus,
  MuseWebhookConfig,
  User
} from "../types.js";

const MUSE_CONFIG_KEY = "custom_muse_webhook_config_v1";

interface MuseMessageTranslationCacheItem {
  subjectZh: string;
  bodyZh: string;
  sourceLang: string;
  engine: string;
  alreadyChinese: boolean;
  translatedAt: string;
}

const museTranslationCache = new Map<string, MuseMessageTranslationCacheItem>();

function pickTranslateApiConfig(teamId: string): MailTranslateApiConfig | null {
  const store = getStore();
  const cfg = store.aiModelConfigs.find(
    (c) =>
      c.enabled &&
      c.apiKey &&
      c.baseUrl &&
      c.model &&
      (c.protocol === "openai-compatible" || !c.protocol) &&
      (!teamId || teamId === "all" || c.teamId === teamId || c.teamId === "all")
  );
  if (!cfg) return null;
  return {
    name: cfg.name || cfg.model,
    protocol: cfg.protocol || "openai-compatible",
    baseUrl: cfg.baseUrl,
    apiKey: cfg.apiKey,
    model: cfg.model
  };
}

function isSupervisorRole(role?: string): boolean {
  return role === "manager" || role === "admin" || role === "super_admin";
}

function cleanEmail(raw: unknown): string {
  const text = String(raw || "").trim();
  const match = text.match(/<([^<>@\s]+@[^<>@\s]+)>/);
  const picked = (match ? match[1] : text).trim().toLowerCase();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(picked) ? picked : "";
}

function extractDomain(email: string): string {
  const at = email.indexOf("@");
  return at > 0 ? email.slice(at + 1).toLowerCase() : "";
}

function normalizeDirection(raw: unknown): MuseMailDirection {
  const val = String(raw || "").trim().toLowerCase();
  if (["outbound_muse", "muse", "ai", "ai_reply", "auto_reply", "auto", "out", "outbound", "sent", "reply"].includes(val)) {
    return "outbound_muse";
  }
  if (["outbound_human", "human", "manual", "sales_reply"].includes(val)) {
    return "outbound_human";
  }
  if (["draft_muse", "draft", "pending_review"].includes(val)) {
    return "draft_muse";
  }
  return "inbound";
}

function safeCompareToken(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

function normalizePurpose(raw: unknown): MuseAccountPurpose {
  const v = String(raw || "").trim().toLowerCase();
  if (v === "prospecting" || v === "customer_reply" || v === "fulfillment" || v === "monitor_only") return v;
  return "customer_reply";
}

function defaultsByPurpose(purpose: MuseAccountPurpose) {
  switch (purpose) {
    case "prospecting":
      return { autoCreateLead: true, onlyLeadOnInbound: true, autoAnalyzeOnNewMessage: true, allowAutoReply: true };
    case "fulfillment":
      return { autoCreateLead: false, onlyLeadOnInbound: true, autoAnalyzeOnNewMessage: true, allowAutoReply: true };
    case "monitor_only":
      return { autoCreateLead: false, onlyLeadOnInbound: true, autoAnalyzeOnNewMessage: false, allowAutoReply: false };
    case "customer_reply":
    default:
      return { autoCreateLead: true, onlyLeadOnInbound: false, autoAnalyzeOnNewMessage: true, allowAutoReply: true };
  }
}

function normalizeMailboxes(raw: unknown): string[] {
  if (Array.isArray(raw)) {
    return [...new Set(raw.map((x) => cleanEmail(x)).filter((x) => x.includes("@")))];
  }
  return [...new Set(
    String(raw || "")
      .split(/[\s,;\n]+/)
      .map((x) => cleanEmail(x))
      .filter((x) => x.includes("@"))
  )];
}

export async function getOrInitMuseConfig(): Promise<MuseWebhookConfig> {
  const envSecret = String(process.env.MUSE_WEBHOOK_SECRET || "").trim();
  const stored = await readJsonSetting<MuseWebhookConfig | null>(MUSE_CONFIG_KEY, null);
  if (stored && stored.webhookSecret) {
    const accounts = Array.isArray(stored.accounts) ? stored.accounts : [];
    const replyRules = Array.isArray(stored.replyRules) && stored.replyRules.length
      ? stored.replyRules
      : getDefaultMuseReplyRules();
    return {
      ...stored,
      webhookSecret: envSecret || stored.webhookSecret,
      autoDraftOnTakeover: stored.autoDraftOnTakeover !== false,
      accounts,
      replyRules
    };
  }
  const initial: MuseWebhookConfig = {
    webhookSecret: envSecret || `muse_${randomBytes(20).toString("hex")}`,
    autoCreateLead: true,
    autoAnalyzeOnNewMessage: true,
    autoDraftOnTakeover: true,
    defaultTeamId: getStore().users[0]?.teamId || "team_export",
    accounts: [],
    replyRules: getDefaultMuseReplyRules(),
    updatedAt: new Date().toISOString()
  };
  await writeJsonSetting(MUSE_CONFIG_KEY, initial);
  return initial;
}

async function verifyMuseWebhookAuth(req: Request): Promise<{
  ok: boolean;
  config: MuseWebhookConfig;
  account: MuseExternalAccount | null;
  reason?: string;
}> {
  const config = await getOrInitMuseConfig();
  const headerToken = String(req.headers["x-muse-token"] || req.headers["x-api-key"] || "").trim();
  const authHeader = String(req.headers.authorization || "").trim();
  const bearerToken = authHeader.toLowerCase().startsWith("bearer ") ? authHeader.slice(7).trim() : "";
  const queryToken = String(req.query.token || "").trim();
  const candidate = headerToken || bearerToken || queryToken;
  if (!candidate) return { ok: false, config, account: null, reason: "缺少 X-Muse-Token" };
  if (config.webhookSecret && safeCompareToken(candidate, config.webhookSecret)) {
    return { ok: true, config, account: null };
  }
  // P1-4：24 小时新旧双密钥轮换平滑过渡窗口
  if (
    config.previousWebhookSecret &&
    config.previousSecretExpiresAt &&
    Date.now() < Date.parse(config.previousSecretExpiresAt) &&
    safeCompareToken(candidate, config.previousWebhookSecret)
  ) {
    return { ok: true, config, account: null };
  }
  for (const acc of config.accounts || []) {
    if (acc.webhookSecret && safeCompareToken(candidate, acc.webhookSecret)) {
      if (!acc.enabled) {
        return { ok: false, config, account: acc, reason: `Muse 账号「${acc.name}」已停用` };
      }
      return { ok: true, config, account: acc };
    }
  }
  return { ok: false, config, account: null, reason: "Muse Webhook 鉴权失败，请检查 X-Muse-Token" };
}

function resolveOwnerByMailbox(teamId: string, mailbox: string): User | null {
  const store = getStore();
  const box = mailbox.trim().toLowerCase();
  const teamUsers = store.users.filter((u) => u.status === "active" && (!teamId || u.teamId === teamId));
  if (box) {
    const matched = teamUsers.find(
      (u) =>
        u.email.toLowerCase() === box ||
        (u.outboundEmail || "").toLowerCase() === box ||
        (u.smtpUser || "").toLowerCase() === box ||
        (u.imapUser || "").toLowerCase() === box
    );
    if (matched) return matched;
  }
  return teamUsers.find((u) => u.role === "manager" || u.role === "admin" || u.role === "super_admin") || teamUsers[0] || null;
}

function canUserSeeThread(user: User, thread: MuseMailThread): boolean {
  if (isSupervisorRole(user.role)) {
    return user.role === "super_admin" || !thread.teamId || thread.teamId === user.teamId;
  }
  if (thread.ownerId && thread.ownerId === user.id) return true;
  // === CUSTOM(nexfab v5.3.1-nf.6): 同团队同事甲休息时，同事乙可查看并代回同一客户邮件（后台完整记录代回审计留痕） ===
  if (!thread.teamId || thread.teamId === user.teamId) return true;
  const box = thread.mailbox.toLowerCase();
  if (!box) return false;
  return (
    user.email.toLowerCase() === box ||
    (user.outboundEmail || "").toLowerCase() === box ||
    (user.smtpUser || "").toLowerCase() === box ||
    (user.imapUser || "").toLowerCase() === box
  );
}

function isSubstituteActor(user: User, thread: MuseMailThread): boolean {
  return Boolean(thread.ownerId && thread.ownerId !== user.id);
}

interface RawMuseEventInput {
  mailbox?: string;
  accountEmail?: string;
  direction?: string;
  type?: string;
  externalMessageId?: string;
  messageId?: string;
  message_id?: string;
  externalThreadId?: string;
  threadId?: string;
  thread_id?: string;
  customerEmail?: string;
  customer_email?: string;
  customerName?: string;
  customer_name?: string;
  company?: string;
  country?: string;
  fromEmail?: string;
  from_email?: string;
  from?: string;
  fromName?: string;
  from_name?: string;
  toEmail?: string;
  to_email?: string;
  to?: string;
  cc?: string[] | string;
  subject?: string;
  bodyText?: string;
  body_text?: string;
  body?: string;
  text?: string;
  content?: string;
  bodyHtml?: string;
  body_html?: string;
  html?: string;
  museRuleName?: string;
  muse_rule_name?: string;
  ruleName?: string;
  rule?: string;
  museDecision?: string;
  muse_decision?: string;
  decision?: string;
  reason?: string;
  sentAt?: string;
  sent_at?: string;
  timestamp?: string;
  meta?: Record<string, unknown>;
  _skipAutoAnalyze?: boolean;
}

export async function ingestSingleMuseEvent(
  raw: RawMuseEventInput,
  config: MuseWebhookConfig,
  account: MuseExternalAccount | null = null
) {
  const repo = getMuseMailRepository();
  const store = getStore();
  const teamId = config.defaultTeamId || store.users[0]?.teamId || "team_export";

  const direction = normalizeDirection(raw.direction ?? raw.type);
  const fromEmail = cleanEmail(raw.fromEmail ?? raw.from_email ?? raw.from);
  const toEmail = cleanEmail(raw.toEmail ?? raw.to_email ?? raw.to);
  const explicitMailbox = cleanEmail(raw.mailbox ?? raw.accountEmail);
  const explicitCustomer = cleanEmail(raw.customerEmail ?? raw.customer_email);

  const mailbox = explicitMailbox || (direction === "inbound" ? toEmail : fromEmail) || toEmail || fromEmail;
  const customerEmail = explicitCustomer || (direction === "inbound" ? fromEmail : toEmail);

  if (!customerEmail) {
    throw new Error("缺少有效的客户邮箱地址（customerEmail / from / to）");
  }

  if (account && account.mailboxes.length > 0 && mailbox && !account.mailboxes.includes(mailbox.toLowerCase())) {
    throw new Error(`邮箱 ${mailbox} 不在 Muse 账号「${account.name}」的允许白名单内`);
  }

  const externalMessageId = String(raw.externalMessageId ?? raw.messageId ?? raw.message_id ?? "").trim();
  if (externalMessageId) {
    const existingMsg = await repo.findMessageByExternalId(teamId, externalMessageId);
    if (existingMsg) {
      const existingThread = await repo.getThreadById(existingMsg.threadId);
      return { duplicated: true, thread: existingThread, message: existingMsg };
    }
  }

  const now = new Date().toISOString();
  const sentAtRaw = String(raw.sentAt ?? raw.sent_at ?? raw.timestamp ?? "").trim();
  const sentAt = sentAtRaw && !Number.isNaN(Date.parse(sentAtRaw)) ? new Date(sentAtRaw).toISOString() : now;
  const subject = String(raw.subject || "(无主题)").trim();
  const bodyText = String(raw.bodyText ?? raw.body_text ?? raw.body ?? raw.text ?? raw.content ?? "").trim();
  const bodyHtml = String(raw.bodyHtml ?? raw.body_html ?? raw.html ?? "").trim();
  const snippet = (bodyText || subject).replace(/\s+/g, " ").trim().slice(0, 260);

  // P0-2：入站邮件先分类 mail_type，退信不建会话、不进待回复；自动回执/工单/营销不建线索
  const inboundCls = direction === "inbound"
    ? classifyInboundMail({ fromEmail: customerEmail, subject, bodyText })
    : { mailType: "human" as const, label: "发件", reason: "" };
  if (direction === "inbound" && inboundCls.mailType === "bounce") {
    return { duplicated: false, skipped: true, mailType: "bounce" as const, thread: null, message: null };
  }

  let thread = await repo.findThreadByCustomerEmail(teamId, customerEmail, mailbox);
  const owner = resolveOwnerByMailbox(teamId, mailbox);

  // 自动匹配现有客户或线索
  const matchedCustomer = store.customers.find(
    (c) => c.teamId === teamId && (c.email || "").trim().toLowerCase() === customerEmail
  );
  let matchedLead = store.leads.find(
    (l) => l.teamId === teamId && !l.deletedAt && (l.email || "").trim().toLowerCase() === customerEmail
  );

  // 新陌生客户自动建线索（仅真人来信允许建线索；营销/自动回执/工单不建线索）
  const allowCreateLead = (direction !== "inbound" || inboundCls.mailType === "human") && (
    account
      ? account.autoCreateLead && (!account.onlyLeadOnInbound || direction === "inbound")
      : config.autoCreateLead
  );
  if (!matchedCustomer && !matchedLead && allowCreateLead && owner) {
    const domain = extractDomain(customerEmail);
    const derivedCompany =
      String(raw.company || "").trim() ||
      (domain && !/(gmail|yahoo|hotmail|outlook|icloud|qq|163|126|live|proton)\./i.test(domain) ? domain : customerEmail);
    const newLead: Lead = {
      id: `lead_muse_${randomUUID().slice(0, 8)}`,
      company: derivedCompany,
      contact: String(raw.customerName ?? raw.customer_name ?? raw.fromName ?? raw.from_name ?? "").trim() || customerEmail.split("@")[0],
      country: String(raw.country || "").trim() || "待确认",
      email: customerEmail,
      phone: "",
      wechat: "",
      source: `Muse 邮件 (${mailbox || "默认邮箱"})`,
      sourceType: "inbound",
      sourceChannel: "muse_mail",
      sourceCampaign: String(raw.museRuleName ?? raw.muse_rule_name ?? raw.ruleName ?? raw.rule ?? "").trim(),
      externalId: externalMessageId,
      sourceUrl: "",
      intent: "中",
      stage: "新线索",
      status: "new",
      ownerId: owner.id,
      teamId,
      estimatedAmount: 0,
      nextFollowAt: "",
      lastActivityAt: sentAt,
      remark: `[Muse 自动建档] 首封主题：${subject}`,
      inquiryContent: bodyText.slice(0, 1200),
      convertedCustomerId: "",
      convertedDealId: "",
      createdAt: now
    };
    store.leads.unshift(newLead);
    matchedLead = newLead;
    await store.persist().catch(() => undefined);
  }

  if (!thread) {
    const domain = extractDomain(customerEmail);
    thread = {
      id: `mth_${randomUUID().slice(0, 12)}`,
      teamId,
      mailbox,
      customerEmail,
      customerDomain: domain,
      customerName:
        String(raw.customerName ?? raw.customer_name ?? (direction === "inbound" ? raw.fromName ?? raw.from_name : "") ?? "").trim() ||
        matchedCustomer?.contact ||
        matchedLead?.contact ||
        customerEmail.split("@")[0],
      company:
        String(raw.company || "").trim() ||
        matchedCustomer?.company ||
        matchedLead?.company ||
        domain ||
        customerEmail,
      country: String(raw.country || "").trim() || matchedCustomer?.country || matchedLead?.country || "",
      customerId: matchedCustomer?.id || "",
      leadId: matchedLead?.id || "",
      ownerId: matchedCustomer?.ownerId || matchedLead?.ownerId || owner?.id || "",
      ownerName:
        store.users.find((u) => u.id === (matchedCustomer?.ownerId || matchedLead?.ownerId || owner?.id))?.name ||
        owner?.name ||
        "",
      takeoverStatus: "ai_active",
      takeoverBy: "",
      takeoverAt: "",
      takeoverReason: "",
      subjectLatest: subject,
      snippetLatest: snippet,
      lastDirection: direction,
      lastMessageAt: sentAt,
      messageCount: 0,
      inboundCount: 0,
      museReplyCount: 0,
      humanReplyCount: 0,
      unreadCount: 0,
      intentGrade: "",
      stageLabel: matchedCustomer?.stage || matchedLead?.stage || "新询盘",
      aiAnalysis: null,
      aiAnalyzedAt: "",
      createdAt: now,
      updatedAt: now
    };
  } else {
    if (!thread.customerId && matchedCustomer?.id) thread.customerId = matchedCustomer.id;
    if (!thread.leadId && matchedLead?.id) thread.leadId = matchedLead.id;
    if (!thread.company && raw.company) thread.company = String(raw.company).trim();
    if (!thread.country && raw.country) thread.country = String(raw.country).trim();
  }

  const ccList = Array.isArray(raw.cc)
    ? raw.cc.map(cleanEmail).filter(Boolean)
    : typeof raw.cc === "string"
      ? raw.cc.split(/[,;]/).map(cleanEmail).filter(Boolean)
      : [];

  const message: MuseMailMessage = {
    id: `mmsg_${randomUUID().slice(0, 12)}`,
    threadId: thread.id,
    teamId,
    mailbox: mailbox || thread.mailbox,
    externalMessageId,
    externalThreadId: String(raw.externalThreadId ?? raw.threadId ?? raw.thread_id ?? "").trim(),
    direction,
    fromEmail: fromEmail || (direction === "inbound" ? customerEmail : mailbox),
    fromName: String(raw.fromName ?? raw.from_name ?? "").trim(),
    toEmail: toEmail || (direction === "inbound" ? mailbox : customerEmail),
    ccEmails: ccList,
    subject,
    bodyText,
    bodyHtml,
    museRuleName: String(raw.museRuleName ?? raw.muse_rule_name ?? raw.ruleName ?? raw.rule ?? "").trim(),
    museDecision: String(raw.museDecision ?? raw.muse_decision ?? raw.decision ?? raw.reason ?? "").trim(),
    museRawMeta: raw.meta && typeof raw.meta === "object" ? raw.meta : undefined,
    sentAt,
    createdAt: now
  };

  await repo.insertMessage(message);

  thread.messageCount += 1;
  if (direction === "inbound") {
    thread.inboundCount += 1;
    thread.unreadCount += 1;
  } else if (direction === "outbound_muse") {
    thread.museReplyCount += 1;
  } else if (direction === "outbound_human") {
    thread.humanReplyCount += 1;
    // 人工亲自回复时自动切换为人工接管，防止 Muse 继续插嘴
    if (thread.takeoverStatus === "ai_active") {
      thread.takeoverStatus = "human_takeover";
      thread.takeoverBy = message.fromName || message.fromEmail || "业务员";
      thread.takeoverAt = now;
      thread.takeoverReason = "业务员已人工回复，自动暂停 Muse 回复";
    }
  }

  if (sentAt >= thread.lastMessageAt) {
    thread.subjectLatest = subject;
    thread.snippetLatest = snippet;
    thread.lastDirection = direction;
    thread.lastMessageAt = sentAt;
  }
  thread.updatedAt = now;

  // 写入客户或线索跟进时间线（轻量摘要）
  const activityPrefix =
    direction === "inbound"
      ? "[Muse监控·客户来信]"
      : direction === "outbound_muse"
        ? `[Muse自动回复${message.museRuleName ? `·${message.museRuleName}` : ""}]`
        : direction === "outbound_human"
          ? "[业务员邮件回复]"
          : "[Muse草稿]";
  const activityText = `${activityPrefix} 主题：${subject}\n摘要：${snippet}`;
  const operatorId = thread.ownerId || owner?.id || store.users[0]?.id || "system";

  if (thread.customerId) {
    store.customerActivities.unshift({
      id: `ca_muse_${randomUUID().slice(0, 8)}`,
      customerId: thread.customerId,
      type: "email",
      content: activityText,
      operatorId,
      nextReminder: "",
      createdAt: sentAt
    });
    await store.persist().catch(() => undefined);
  } else if (thread.leadId) {
    store.leadActivities.unshift({
      id: `la_muse_${randomUUID().slice(0, 8)}`,
      leadId: thread.leadId,
      type: "email",
      content: activityText,
      operatorId,
      nextFollowAt: "",
      createdAt: sentAt
    });
    const leadRef = store.leads.find((l) => l.id === thread.leadId);
    if (leadRef) leadRef.lastActivityAt = sentAt;
    await store.persist().catch(() => undefined);
  }

  await repo.upsertThread(thread);

  // 自动异步刷新多封往来邮件的 AI 客户分析（单条请求时直接入队，批量请求由外层按 threadId 去重触发）
  if (config.autoAnalyzeOnNewMessage && !raw._skipAutoAnalyze) {
    enqueueThreadAiAnalysis(thread.id);
  }

  return { duplicated: false, thread, message };
}

const aiAnalysisQueue: string[] = [];
const aiAnalysisQueuedSet = new Set<string>();
let aiAnalysisRunning = 0;
const AI_ANALYSIS_CONCURRENCY = 2;

function enqueueThreadAiAnalysis(threadId: string) {
  if (!threadId || aiAnalysisQueuedSet.has(threadId)) return;
  aiAnalysisQueuedSet.add(threadId);
  aiAnalysisQueue.push(threadId);
  drainAiAnalysisQueue();
}

function drainAiAnalysisQueue() {
  while (aiAnalysisRunning < AI_ANALYSIS_CONCURRENCY && aiAnalysisQueue.length > 0) {
    const threadId = aiAnalysisQueue.shift()!;
    aiAnalysisRunning += 1;
    void (async () => {
      try {
        const repo = getMuseMailRepository();
        const latestThread = await repo.getThreadById(threadId);
        if (!latestThread) return;
        const allMsgs = await repo.listMessagesByThread(threadId);
        const analysis = await analyzeMuseMailThread(latestThread, allMsgs);
        latestThread.aiAnalysis = analysis;
        latestThread.intentGrade = analysis.intentGrade;
        latestThread.stageLabel = analysis.stage;
        latestThread.aiAnalyzedAt = analysis.updatedAt;
        latestThread.updatedAt = new Date().toISOString();
        await repo.upsertThread(latestThread);
      } catch {
        // 后台分析失败不影响入库
      } finally {
        aiAnalysisQueuedSet.delete(threadId);
        aiAnalysisRunning -= 1;
        drainAiAnalysisQueue();
      }
    })();
  }
}

import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

let lastSyncHeartbeatAt = "";
let lastSyncTriggerAt = "";
let syncNowInFlight = false;

function buildSyncStatus(
  latestMessageAt: string,
  outbox: Array<{ status: string }>,
  sentCount: number
) {
  const hbMs = lastSyncHeartbeatAt ? Date.parse(lastSyncHeartbeatAt) : 0;
  const online = Boolean(hbMs && Date.now() - hbMs < 180_000);
  return {
    online,
    syncRunning: syncNowInFlight,
    lastHeartbeatAt: lastSyncHeartbeatAt,
    lastTriggerAt: lastSyncTriggerAt,
    latestMessageAt,
    pendingOutboxCount: outbox.filter((o) => o.status === "pending").length,
    failedOutboxCount: outbox.filter((o) => o.status === "failed").length,
    sentCount
  };
}

export function registerMuseMailRoutes(app: Express) {
  // =========================================================================
  // 一、供 Muse 外部系统直接调用的 HTTP API（Header: X-Muse-Token）
  // =========================================================================

  app.post("/api/muse/events", asyncRoute(async (req: Request, res: Response) => {
    const auth = await verifyMuseWebhookAuth(req);
    if (!auth.ok) {
      res.status(401).json({ ok: false, message: auth.reason || "Muse Webhook 鉴权失败，请检查 X-Muse-Token" });
      return;
    }

    const body = req.body as Record<string, unknown>;
    const rawList: RawMuseEventInput[] = Array.isArray(body?.events)
      ? (body.events as RawMuseEventInput[])
      : [body as RawMuseEventInput];

    const results: Array<{
      index: number;
      ok: boolean;
      duplicated?: boolean;
      threadId?: string;
      messageId?: string;
      error?: string;
    }> = [];

    const repo = getMuseMailRepository();
    const teamId = auth.config.defaultTeamId || "team_export";
    const touchedThreadIds = new Set<string>();
    let lastRuleName = "";
    for (let i = 0; i < rawList.length; i++) {
      const startedAt = Date.now();
      const rawItem = rawList[i] || {};
      const extMsgId = String(rawItem.externalMessageId ?? rawItem.messageId ?? rawItem.message_id ?? "").trim();
      const rawMailbox = cleanEmail(rawItem.mailbox ?? rawItem.accountEmail ?? rawItem.toEmail ?? rawItem.fromEmail);
      const rawCustomer = cleanEmail(rawItem.customerEmail ?? rawItem.customer_email ?? rawItem.fromEmail ?? rawItem.toEmail);
      const rawDir = normalizeDirection(rawItem.direction ?? rawItem.type);
      try {
        const item = { ...rawItem, _skipAutoAnalyze: true };
        const rawRule = String(item.museRuleName ?? item.muse_rule_name ?? item.ruleName ?? item.rule ?? "").trim();
        if (auth.account) {
          item.museRuleName = rawRule
            ? (rawRule.startsWith(`[${auth.account.name}]`) ? rawRule : `[${auth.account.name}] ${rawRule}`)
            : `[${auth.account.name}]`;
          lastRuleName = rawRule || auth.account.name;
        }
        const out = await ingestSingleMuseEvent(item, auth.config, auth.account);
        if (out.thread?.id && !out.duplicated) {
          touchedThreadIds.add(out.thread.id);
        }
        const evResult = out.duplicated ? "duplicate" : (out as { skipped?: boolean }).skipped ? "skipped" : "created";
        await repo.insertSyncEvent({
          id: `sev_${randomUUID().slice(0, 12)}`,
          teamId,
          externalMessageId: extMsgId,
          mailbox: out.thread?.mailbox || rawMailbox,
          direction: rawDir,
          customerEmail: out.thread?.customerEmail || rawCustomer,
          result: evResult,
          errorMessage: "",
          rawPayloadJson: "",
          durationMs: Date.now() - startedAt,
          receivedAt: new Date().toISOString()
        }).catch(() => undefined);
        results.push({
          index: i,
          ok: true,
          duplicated: out.duplicated,
          threadId: out.thread?.id,
          messageId: out.message?.id
        });
      } catch (err) {
        const errMsg = err instanceof Error ? err.message : String(err);
        await repo.insertSyncEvent({
          id: `sev_${randomUUID().slice(0, 12)}`,
          teamId,
          externalMessageId: extMsgId,
          mailbox: rawMailbox,
          direction: rawDir,
          customerEmail: rawCustomer,
          result: "failed",
          errorMessage: errMsg,
          rawPayloadJson: JSON.stringify(rawItem).slice(0, 16_000),
          durationMs: Date.now() - startedAt,
          receivedAt: new Date().toISOString()
        }).catch(() => undefined);
        results.push({
          index: i,
          ok: false,
          error: errMsg
        });
      }
    }

    const shouldAnalyze = auth.account ? auth.account.autoAnalyzeOnNewMessage : auth.config.autoAnalyzeOnNewMessage;
    if (shouldAnalyze) {
      for (const tid of touchedThreadIds) {
        enqueueThreadAiAnalysis(tid);
      }
    }

    const successCount = results.filter((r) => r.ok).length;
    if (auth.account && successCount > 0) {
      const fresh = await getOrInitMuseConfig();
      const target = (fresh.accounts || []).find((a) => a.id === auth.account!.id);
      if (target) {
        target.lastActiveAt = new Date().toISOString();
        target.totalEvents = (target.totalEvents || 0) + successCount;
        if (lastRuleName) target.lastRuleName = lastRuleName;
        await writeJsonSetting(MUSE_CONFIG_KEY, fresh).catch(() => undefined);
      }
    }

    res.json({
      ok: successCount > 0 || rawList.length === 0,
      accountName: auth.account?.name || "默认主通道",
      received: rawList.length,
      succeeded: successCount,
      results
    });
  }));

  app.get("/api/muse/policy", asyncRoute(async (req: Request, res: Response) => {
    const auth = await verifyMuseWebhookAuth(req);
    if (!auth.ok) {
      res.status(401).json({ ok: false, message: auth.reason || "Muse Webhook 鉴权失败，请检查 X-Muse-Token" });
      return;
    }

    const customerEmail = cleanEmail(req.query.customerEmail ?? req.query.email);
    const mailbox = cleanEmail(req.query.mailbox);
    if (!customerEmail) {
      res.status(400).json({ ok: false, message: "请提供 customerEmail 参数" });
      return;
    }

    const repo = getMuseMailRepository();
    const store = getStore();
    const teamId = auth.config.defaultTeamId || store.users[0]?.teamId || "team_export";
    const thread = await repo.findThreadByCustomerEmail(teamId, customerEmail, mailbox);

    const accountAllows = auth.account ? auth.account.allowAutoReply : true;
    const threadMailType = thread ? getThreadMailType(thread) : "human";
    const threadDeclined = thread ? isThreadDeclined(thread) : false;

    // P1-6 自动回信硬护栏：
    // 1) 非真人邮件/已婉拒禁发；2) 单会话连续自动回信 >= 3 封转人工；3) 单客户每日上限 2 封；4) A 类可选草稿模式
    let dailyAutoCount = 0;
    let consecutiveMuseReplies = 0;
    if (thread) {
      const msgs = await repo.listMessagesByThread(thread.id);
      const todayPrefix = new Date().toISOString().slice(0, 10);
      dailyAutoCount = msgs.filter((m) => m.direction === "outbound_muse" && (m.sentAt || "").startsWith(todayPrefix)).length;
      for (let i = msgs.length - 1; i >= 0; i--) {
        if (msgs[i].direction === "outbound_muse") consecutiveMuseReplies++;
        else if (msgs[i].direction === "inbound" || msgs[i].direction === "outbound_human") break;
      }
    }

    let allowAutoReply = accountAllows && (!thread || thread.takeoverStatus === "ai_active");
    let guardrailReason = !accountAllows
      ? `账号「${auth.account?.name}」策略禁止自动回复`
      : (thread?.takeoverReason || "");
    let replyMode: "auto_send" | "draft_only" | "blocked" = allowAutoReply ? "auto_send" : "blocked";

    if (allowAutoReply && threadMailType !== "human") {
      allowAutoReply = false;
      replyMode = "blocked";
      guardrailReason = `系统识别为非真人邮件（${threadMailType}），护栏禁止自动回信`;
    } else if (allowAutoReply && threadDeclined) {
      allowAutoReply = false;
      replyMode = "blocked";
      guardrailReason = "客户已明确婉拒/暂无需求，护栏禁止继续自动追发";
    } else if (allowAutoReply && consecutiveMuseReplies >= 3) {
      allowAutoReply = false;
      replyMode = "blocked";
      guardrailReason = `该会话已连续自动回信 ${consecutiveMuseReplies} 封（达上限 3 封），护栏已转人工接管`;
    } else if (allowAutoReply && dailyAutoCount >= 2) {
      allowAutoReply = false;
      replyMode = "blocked";
      guardrailReason = `该客户今日自动回信已达 ${dailyAutoCount} 封（每日上限 2 封），护栏暂停今日追发`;
    } else if (allowAutoReply && auth.config.draftModeForGradeA && thread?.intentGrade === "A") {
      replyMode = "draft_only";
      guardrailReason = "已开启 A 类高意向草稿审核模式：仅生成草稿待业务确认后发送";
    }

    const recentQuotes = store.quickQuoteRecords.filter(
      (q) => q.teamId === teamId && (q.email || "").trim().toLowerCase() === customerEmail
    );

    res.json({
      ok: true,
      accountName: auth.account?.name || "默认主通道",
      accountPurpose: auth.account?.purpose || "customer_reply",
      customerEmail,
      allowAutoReply,
      replyMode,
      guardrails: {
        dailyAutoCount,
        dailyAutoCap: 2,
        consecutiveMuseReplies,
        consecutiveCap: 3,
        mailType: threadMailType,
        declined: threadDeclined,
        draftModeForGradeA: Boolean(auth.config.draftModeForGradeA)
      },
      takeoverStatus: !allowAutoReply ? "paused" : (thread?.takeoverStatus || "ai_active"),
      takeoverReason: guardrailReason,
      threadId: thread?.id || "",
      customerContext: {
        company: thread?.company || "",
        contact: thread?.customerName || "",
        ownerName: thread?.ownerName || "",
        stage: thread?.stageLabel || "",
        intentGrade: thread?.intentGrade || "",
        messageCount: thread?.messageCount || 0,
        recentQuotesCount: recentQuotes.length,
        aiSummary: thread?.aiAnalysis?.summary || "",
        museCommitments: thread?.aiAnalysis?.museCommitments || []
      }
    });
  }));

  app.get("/api/muse/outbox/pending", asyncRoute(async (req: Request, res: Response) => {
    const auth = await verifyMuseWebhookAuth(req);
    if (!auth.ok) {
      res.status(401).json({ ok: false, message: "鉴权失败，请检查 X-Muse-Token" });
      return;
    }
    lastSyncHeartbeatAt = new Date().toISOString();
    const repo = getMuseMailRepository();
    const items = await repo.listPendingOutbox("all");
    res.json({ ok: true, items });
  }));

  app.post("/api/muse/outbox/:id/result", asyncRoute(async (req: Request, res: Response) => {
    const auth = await verifyMuseWebhookAuth(req);
    if (!auth.ok) {
      res.status(401).json({ ok: false, message: "鉴权失败，请检查 X-Muse-Token" });
      return;
    }
    const id = String(req.params.id || "").trim();
    const rawStatus = String(req.body?.status || "").trim().toLowerCase();
    const status = rawStatus === "sent" || (!rawStatus && req.body?.ok === true) ? "sent" : "failed";
    const errorMessage = String(req.body?.errorMessage || req.body?.error || "").trim();
    const sentAt = status === "sent" ? (String(req.body?.sentAt || "").trim() || new Date().toISOString()) : "";
    const repo = getMuseMailRepository();
    await repo.updateOutboxStatus(id, status, errorMessage, sentAt);
    res.json({ ok: true, id, status });
  }));

  // =========================================================================
  // 二、供 CRM 内部白盒看板调用的接口（主管/管理员公开全部，业务员看自己）
  // =========================================================================

  app.get("/api/muse-mail/overview", requireAuth, asyncRoute(async (req: Request, res: Response) => {
    const store = getStore();
    const user = store.users.find((u) => u.id === req.user!.id);
    if (!user) { res.status(404).json({ message: "账号不存在" }); return; }

    const repo = getMuseMailRepository();
    const allTeamThreads = (await repo.listThreads(user.teamId)).filter((t) => t.stageLabel !== "已合并");
    const visible = allTeamThreads.filter((t) => canUserSeeThread(user, t));

    const mailboxFilter = String(req.query.mailbox || "").trim().toLowerCase();
    const statusFilter = String(req.query.status || "").trim();
    const gradeFilter = String(req.query.grade || "").trim().toUpperCase();
    const ownerFilter = String(req.query.owner || "").trim();
    const dateFrom = String(req.query.dateFrom || "").trim();
    const dateTo = String(req.query.dateTo || "").trim();
    const unreadOnly = String(req.query.unreadOnly || "") === "1";
    const q = String(req.query.q || "").trim().toLowerCase();

    const filtered = visible.filter((t) => {
      if (mailboxFilter && t.mailbox.toLowerCase() !== mailboxFilter) return false;
      if (statusFilter && t.takeoverStatus !== statusFilter) return false;
      if (gradeFilter && t.intentGrade !== gradeFilter) return false;
      if (ownerFilter && t.ownerId !== ownerFilter && t.ownerName !== ownerFilter) return false;
      if (unreadOnly && !(t.unreadCount > 0)) return false;
      if (dateFrom && (t.lastMessageAt || "").slice(0, 10) < dateFrom) return false;
      if (dateTo && (t.lastMessageAt || "").slice(0, 10) > dateTo) return false;
      if (q) {
        const hay = `${t.company} ${t.customerName} ${t.customerEmail} ${t.subjectLatest} ${t.snippetLatest} ${t.mailbox}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    const ownersMap = new Map<string, string>();
    for (const t of visible) {
      if (t.ownerId || t.ownerName) {
        const key = t.ownerId || t.ownerName;
        if (!ownersMap.has(key)) ownersMap.set(key, t.ownerName || t.ownerId);
      }
    }
    const owners = [...ownersMap.entries()].map(([id, name]) => ({ id, name }));

    const configuredMailboxes = await getOrInitMailboxes().catch(() => []);
    const allowedConfiguredEmails = configuredMailboxes
      .filter((m) => m.enabled && m.email)
      .filter((m) => {
        if (isSupervisorRole(user.role)) return true;
        const myBoxes = [user.email, user.outboundEmail, user.smtpUser, user.imapUser]
          .map((x) => (x || "").trim().toLowerCase())
          .filter(Boolean);
        return myBoxes.includes(m.email.toLowerCase());
      })
      .map((m) => m.email.toLowerCase());

    const mailboxes = [
      ...new Set([
        ...allowedConfiguredEmails,
        ...visible.map((t) => (t.mailbox || "").trim().toLowerCase()).filter(Boolean)
      ])
    ].sort();
    const todayPrefix = new Date().toISOString().slice(0, 10);
    const recentOutbox = await repo.listRecentOutbox(user.teamId, 120);
    const pendingSummary = computePendingReplySummary(visible);
    const mailboxSyncStatus = await repo.listMailboxSyncStatus(user.teamId);
    const totalOutboundCount = visible.reduce((sum, t) => sum + t.museReplyCount + t.humanReplyCount, 0);
    const stats = {
      totalThreads: visible.length,
      todayActive: visible.filter((t) => t.lastMessageAt.startsWith(todayPrefix)).length,
      gradeACount: visible.filter((t) => t.intentGrade === "A" && getThreadMailType(t) === "human").length,
      suggestTakeoverCount: visible.filter((t) => t.takeoverStatus === "ai_active" && t.aiAnalysis?.suggestTakeover && getThreadMailType(t) === "human").length,
      humanTakeoverCount: visible.filter((t) => t.takeoverStatus === "human_takeover").length,
      totalMuseReplies: visible.reduce((sum, t) => sum + t.museReplyCount, 0),
      totalOutboundCount,
      inboxPendingCount: pendingSummary.pendingCount,
      overdue24hCount: pendingSummary.overdue24hCount,
      nonHumanCount: pendingSummary.nonHumanCount,
      declinedCount: pendingSummary.declinedCount
    };
    const latestMessageAt = visible[0]?.lastMessageAt || "";

    res.json({
      isSupervisor: isSupervisorRole(user.role),
      stats,
      syncStatus: buildSyncStatus(latestMessageAt, recentOutbox, totalOutboundCount),
      mailboxSyncStatus,
      mailboxes,
      owners,
      pendingThreadIds: pendingSummary.pendingThreads.map((t) => t.id),
      threads: filtered
    });
  }));

  // P2-7：标记会话已读
  app.post("/api/muse-mail/threads/:id/read", requireAuth, asyncRoute(async (req: Request, res: Response) => {
    const repo = getMuseMailRepository();
    const thread = await repo.getThreadById(String(req.params.id || ""));
    if (!thread) { res.status(404).json({ message: "会话不存在" }); return; }
    if (thread.unreadCount > 0) {
      thread.unreadCount = 0;
      thread.updatedAt = new Date().toISOString();
      await repo.upsertThread(thread);
    }
    res.json({ ok: true, id: thread.id, unreadCount: 0 });
  }));

  // P0-1：十箱对账心跳上报接口（由 Hostinger 同步脚本每轮上报每箱实数）
  app.post("/api/muse/mailbox-heartbeat", asyncRoute(async (req: Request, res: Response) => {
    const auth = await verifyMuseWebhookAuth(req);
    if (!auth.ok) {
      res.status(401).json({ ok: false, message: auth.reason || "鉴权失败" });
      return;
    }
    lastSyncHeartbeatAt = new Date().toISOString();
    const repo = getMuseMailRepository();
    const teamId = auth.config.defaultTeamId || "team_export";
    const items = Array.isArray(req.body?.mailboxes) ? req.body.mailboxes : [req.body];
    let saved = 0;
    for (const raw of items) {
      const mailbox = cleanEmail(raw?.mailbox);
      if (!mailbox) continue;
      await repo.upsertMailboxSyncStatus({
        mailbox,
        teamId,
        inboxTotal: Number(raw?.inboxTotal ?? raw?.inbox_total ?? 0),
        sentTotal: Number(raw?.sentTotal ?? raw?.sent_total ?? 0),
        inboxMaxUid: String(raw?.inboxMaxUid ?? raw?.inbox_max_uid ?? ""),
        sentMaxUid: String(raw?.sentMaxUid ?? raw?.sent_max_uid ?? ""),
        syncedAt: String(raw?.syncedAt ?? raw?.synced_at ?? lastSyncHeartbeatAt),
        updatedAt: lastSyncHeartbeatAt
      });
      saved++;
    }
    res.json({ ok: true, saved, syncedAt: lastSyncHeartbeatAt });
  }));

  // P0-3：待回复单一口径计数接口（供导航角标 / 工作台 / 邮件列表统一读取）
  app.get("/api/mail/pending-reply/count", requireAuth, asyncRoute(async (req: Request, res: Response) => {
    const store = getStore();
    const user = store.users.find((u) => u.id === req.user!.id);
    if (!user) { res.status(404).json({ message: "账号不存在" }); return; }
    const repo = getMuseMailRepository();
    const allTeamThreads = await repo.listThreads(user.teamId);
    const visible = allTeamThreads.filter((t) => canUserSeeThread(user, t));
    const summary = computePendingReplySummary(visible);
    res.json({
      ok: true,
      pendingCount: summary.pendingCount,
      overdue24hCount: summary.overdue24hCount,
      recent48hCount: summary.recent48hCount,
      legacy48hCount: summary.legacy48hCount,
      nonHumanCount: summary.nonHumanCount,
      declinedCount: summary.declinedCount,
      totalThreads: visible.length,
      threadIds: summary.pendingThreads.map((t) => t.id)
    });
  }));

  // P0-2：存量会话一键重分类接口（输出重分类前后待回复数与分级对照）
  app.post("/api/muse-mail/reclassify-all", requireAuth, asyncRoute(async (req: Request, res: Response) => {
    const store = getStore();
    const user = store.users.find((u) => u.id === req.user!.id);
    if (!user || !isSupervisorRole(user.role)) {
      res.status(403).json({ message: "仅主管和管理员可执行存量重分类" });
      return;
    }
    const repo = getMuseMailRepository();
    const threads = await repo.listThreads(user.teamId);
    const beforeRawInboundPending = threads.filter((t) => t.lastDirection === "inbound").length;
    const beforeGradeA = threads.filter((t) => t.intentGrade === "A").length;
    const byMailType: Record<string, number> = {};
    const byGrade: Record<string, number> = { A: 0, B: 0, C: 0 };

    for (const t of threads) {
      const msgs = await repo.listMessagesByThread(t.id);
      const { primaryMailType, lastHumanInboundAt, lastOutboundAt } = classifyThreadMessages(t, msgs);
      const analysis = await analyzeMuseMailThread(t, msgs);
      analysis.mailType = primaryMailType;
      t.aiAnalysis = analysis;
      t.intentGrade = analysis.intentGrade;
      t.stageLabel = analysis.stage;
      t.aiAnalyzedAt = analysis.updatedAt;
      if (primaryMailType !== "human" && lastOutboundAt) {
        t.lastDirection = "outbound_muse";
      } else if (lastHumanInboundAt && lastOutboundAt && Date.parse(lastOutboundAt) >= Date.parse(lastHumanInboundAt)) {
        t.lastDirection = "outbound_muse";
      }
      t.updatedAt = new Date().toISOString();
      await repo.upsertThread(t);
      byMailType[primaryMailType] = (byMailType[primaryMailType] || 0) + 1;
      byGrade[t.intentGrade || "C"] = (byGrade[t.intentGrade || "C"] || 0) + 1;
    }

    const afterSummary = computePendingReplySummary(threads);
    res.json({
      ok: true,
      totalThreads: threads.length,
      beforeRawInboundPending,
      afterPendingCount: afterSummary.pendingCount,
      afterOverdue24hCount: afterSummary.overdue24hCount,
      beforeGradeA,
      afterGradeA: byGrade.A,
      nonHumanCount: afterSummary.nonHumanCount,
      declinedCount: afterSummary.declinedCount,
      byMailType,
      byGrade
    });
  }));

  // P1-4：同步事件日志与死信查询接口
  app.get("/api/muse-mail/sync-events", requireAuth, asyncRoute(async (req: Request, res: Response) => {
    const store = getStore();
    const user = store.users.find((u) => u.id === req.user!.id);
    if (!user || !isSupervisorRole(user.role)) {
      res.status(403).json({ message: "仅主管和管理员可查看同步事件与死信" });
      return;
    }
    const repo = getMuseMailRepository();
    const events = await repo.listSyncEvents(user.teamId, 200);
    const cutoff24h = Date.now() - 24 * 3600_000;
    const recent24h = events.filter((e) => (Date.parse(e.receivedAt) || 0) >= cutoff24h);
    let consecutiveFailures = 0;
    for (const e of events) {
      if (e.result === "failed") consecutiveFailures++;
      else break;
    }
    const deadLetters = events.filter((e) => e.result === "failed").slice(0, 50);
    res.json({
      ok: true,
      stats24h: {
        created: recent24h.filter((e) => e.result === "created").length,
        duplicate: recent24h.filter((e) => e.result === "duplicate").length,
        skipped: recent24h.filter((e) => e.result === "skipped").length,
        failed: recent24h.filter((e) => e.result === "failed").length,
        consecutiveFailures,
        lastCallbackAt: events[0]?.receivedAt || lastSyncHeartbeatAt || ""
      },
      events: events.slice(0, 80).map(({ rawPayloadJson: _drop, ...rest }) => rest),
      deadLetters
    });
  }));

  // P1-4：死信单条重放接口
  app.post("/api/muse-mail/sync-events/:id/replay", requireAuth, asyncRoute(async (req: Request, res: Response) => {
    const store = getStore();
    const user = store.users.find((u) => u.id === req.user!.id);
    if (!user || !isSupervisorRole(user.role)) {
      res.status(403).json({ message: "仅主管和管理员可重放死信事件" });
      return;
    }
    const repo = getMuseMailRepository();
    const ev = await repo.getSyncEventById(String(req.params.id || ""));
    if (!ev || !ev.rawPayloadJson) {
      res.status(404).json({ message: "未找到可重放的死信载荷" });
      return;
    }
    const payload = JSON.parse(ev.rawPayloadJson) as RawMuseEventInput;
    const config = await getOrInitMuseConfig();
    const out = await ingestSingleMuseEvent(payload, config, null);
    await repo.markSyncEventReplayed(ev.id);
    res.json({ ok: true, id: ev.id, threadId: out.thread?.id || "", messageId: out.message?.id || "" });
  }));

  // P1-4：24小时双密钥轮换接口
  app.post("/api/muse-mail/config/rotate-secret", requireAuth, asyncRoute(async (req: Request, res: Response) => {
    const store = getStore();
    const user = store.users.find((u) => u.id === req.user!.id);
    if (!user || !["admin", "super_admin"].includes(user.role)) {
      res.status(403).json({ message: "仅管理员可轮换同步密钥" });
      return;
    }
    const current = await getOrInitMuseConfig();
    const newSecret = `muse_${randomBytes(20).toString("hex")}`;
    const expiresAt = new Date(Date.now() + 24 * 3600_000).toISOString();
    const next: MuseWebhookConfig = {
      ...current,
      previousWebhookSecret: current.webhookSecret,
      previousSecretExpiresAt: expiresAt,
      webhookSecret: newSecret,
      updatedAt: new Date().toISOString()
    };
    await writeJsonSetting(MUSE_CONFIG_KEY, next);
    res.json({
      ok: true,
      newSecret,
      previousSecretValidUntil: expiresAt,
      message: "密钥已轮换，旧密钥在 24 小时内仍可平滑过渡，请尽快更新同步脚本。"
    });
  }));

  // P1-5：拆单重复会话检测接口（按企业域名或归一化邮箱发现可合并会话组）
  app.get("/api/muse-mail/threads/duplicates", requireAuth, asyncRoute(async (req: Request, res: Response) => {
    const store = getStore();
    const user = store.users.find((u) => u.id === req.user!.id);
    if (!user || !isSupervisorRole(user.role)) {
      res.status(403).json({ message: "仅主管和管理员可查看重复会话" });
      return;
    }
    const repo = getMuseMailRepository();
    const threads = (await repo.listThreads(user.teamId)).filter((t) => t.stageLabel !== "已合并");
    const freeDomains = new Set(["gmail.com", "googlemail.com", "outlook.com", "hotmail.com", "yahoo.com", "icloud.com", "live.com", "qq.com", "163.com", "126.com", "proton.me", "protonmail.com"]);
    const byKey = new Map<string, MuseMailThread[]>();
    for (const t of threads) {
      const email = (t.customerEmail || "").trim().toLowerCase();
      const domain = (t.customerDomain || email.split("@")[1] || "").trim().toLowerCase();
      const key = domain && !freeDomains.has(domain) ? `domain:${domain}` : `email:${email}`;
      if (!byKey.has(key)) byKey.set(key, []);
      byKey.get(key)!.push(t);
    }
    const groups = [...byKey.entries()]
      .filter(([, list]) => list.length > 1)
      .map(([key, list]) => ({
        groupKey: key,
        count: list.length,
        threads: list.sort((a, b) => b.messageCount - a.messageCount).map((t) => ({
          id: t.id,
          company: t.company,
          customerEmail: t.customerEmail,
          mailbox: t.mailbox,
          messageCount: t.messageCount,
          lastMessageAt: t.lastMessageAt,
          stageLabel: t.stageLabel
        }))
      }));
    res.json({ ok: true, duplicateGroupCount: groups.length, groups });
  }));

  // P1-5：拆单会话合并接口（迁移消息、重算计数、旧会话标记已合并）
  app.post("/api/muse-mail/threads/merge", requireAuth, asyncRoute(async (req: Request, res: Response) => {
    const store = getStore();
    const user = store.users.find((u) => u.id === req.user!.id);
    if (!user || !isSupervisorRole(user.role)) {
      res.status(403).json({ message: "仅主管和管理员可合并会话" });
      return;
    }
    const primaryThreadId = String(req.body?.primaryThreadId || "").trim();
    const secondaryThreadId = String(req.body?.secondaryThreadId || "").trim();
    if (!primaryThreadId || !secondaryThreadId || primaryThreadId === secondaryThreadId) {
      res.status(400).json({ message: "请提供不同的主会话与待合并会话 ID" });
      return;
    }
    const repo = getMuseMailRepository();
    const [primary, secondary] = await Promise.all([
      repo.getThreadById(primaryThreadId),
      repo.getThreadById(secondaryThreadId)
    ]);
    if (!primary || !secondary) {
      res.status(404).json({ message: "目标会话不存在" });
      return;
    }
    const movedCount = await repo.reassignThreadMessages(secondary.id, primary.id);
    const mergedMsgs = await repo.listMessagesByThread(primary.id);
    primary.messageCount = mergedMsgs.length;
    primary.inboundCount = mergedMsgs.filter((m) => m.direction === "inbound").length;
    primary.museReplyCount = mergedMsgs.filter((m) => m.direction === "outbound_muse").length;
    primary.humanReplyCount = mergedMsgs.filter((m) => m.direction === "outbound_human").length;
    if (mergedMsgs.length) {
      const latest = mergedMsgs[mergedMsgs.length - 1];
      primary.lastMessageAt = latest.sentAt;
      primary.lastDirection = latest.direction;
      primary.subjectLatest = dedupeSmpSuffix(latest.subject || primary.subjectLatest);
    }
    const analysis = await analyzeMuseMailThread(primary, mergedMsgs);
    primary.aiAnalysis = analysis;
    primary.intentGrade = analysis.intentGrade;
    primary.stageLabel = analysis.stage;
    primary.updatedAt = new Date().toISOString();
    await repo.upsertThread(primary);

    secondary.stageLabel = "已合并";
    secondary.takeoverStatus = "paused";
    secondary.takeoverReason = `已合并至主会话 ${primary.id}`;
    secondary.messageCount = 0;
    secondary.inboundCount = 0;
    secondary.updatedAt = new Date().toISOString();
    await repo.upsertThread(secondary);

    res.json({ ok: true, primaryThreadId: primary.id, secondaryThreadId: secondary.id, movedMessages: movedCount, totalMessages: primary.messageCount });
  }));

  app.get("/api/muse-mail/outbox", requireAuth, asyncRoute(async (req: Request, res: Response) => {
    const store = getStore();
    const user = store.users.find((u) => u.id === req.user!.id);
    if (!user) { res.status(404).json({ message: "账号不存在" }); return; }

    const repo = getMuseMailRepository();
    const allThreads = await repo.listThreads(user.teamId);
    const visibleThreads = allThreads.filter((t) => canUserSeeThread(user, t));
    const visibleThreadIds = new Set(visibleThreads.map((t) => t.id));
    const isSup = isSupervisorRole(user.role);

    const sentLimit = Math.min(Math.max(Number(req.query.limit) || 200, 50), 2000);
    const allOutbox = await repo.listRecentOutbox(user.teamId, 150);
    const allSent = await repo.listOutboundMessages(user.teamId, sentLimit);
    const outbox = isSup ? allOutbox : allOutbox.filter((o) => !o.threadId || visibleThreadIds.has(o.threadId) || o.createdBy === user.id);
    const sentMessages = isSup ? allSent : allSent.filter((m) => visibleThreadIds.has(m.threadId));
    const totalOutboundCount = visibleThreads.reduce((sum, t) => sum + t.museReplyCount + t.humanReplyCount, 0);

    res.json({
      outbox,
      sentMessages,
      sentLimit,
      totalOutboundCount,
      hasMoreSent: sentMessages.length >= sentLimit && sentMessages.length < totalOutboundCount,
      syncStatus: buildSyncStatus(visibleThreads[0]?.lastMessageAt || "", allOutbox, totalOutboundCount)
    });
  }));

  app.post("/api/muse-mail/compose", requireAuth, asyncRoute(async (req: Request, res: Response) => {
    const store = getStore();
    const user = store.users.find((u) => u.id === req.user!.id);
    if (!user) { res.status(404).json({ message: "账号不存在" }); return; }

    const mailbox = cleanEmail(req.body?.mailbox);
    const toEmail = cleanEmail(req.body?.toEmail);
    const subject = String(req.body?.subject || "").trim();
    const bodyText = String(req.body?.bodyText || "").trim();
    const companyInput = String(req.body?.company || "").trim();
    if (!mailbox || !mailbox.includes("@")) { res.status(400).json({ message: "请选择有效的公司发件邮箱" }); return; }
    if (!toEmail || !toEmail.includes("@")) { res.status(400).json({ message: "请填写有效的收件人邮箱" }); return; }
    if (!subject) { res.status(400).json({ message: "请填写邮件主题" }); return; }
    if (!bodyText) { res.status(400).json({ message: "请填写邮件正文" }); return; }

    const repo = getMuseMailRepository();
    const now = new Date().toISOString();
    const cfg = await getOrInitMuseConfig();
    const effectiveTeamId =
      user.teamId && user.teamId !== "all"
        ? user.teamId
        : cfg.defaultTeamId || store.users.find((u) => u.teamId && u.teamId !== "all")?.teamId || "team_export";
    const existingThread = await repo.findThreadByCustomerEmail(effectiveTeamId, toEmail, mailbox);
    const matchedCustomer = existingThread
      ? undefined
      : store.customers.find(
          (c) => (user.teamId === "all" || c.teamId === effectiveTeamId) && (c.email || "").trim().toLowerCase() === toEmail
        );
    const thread: MuseMailThread = existingThread || {
      id: `mthr_${randomUUID().slice(0, 12)}`,
      teamId: effectiveTeamId,
      mailbox,
      customerEmail: toEmail,
      customerDomain: toEmail.split("@")[1] || "",
      customerName: matchedCustomer?.contact || toEmail.split("@")[0] || "",
      company: companyInput || matchedCustomer?.company || toEmail.split("@")[1] || "",
      country: matchedCustomer?.country || "",
      customerId: matchedCustomer?.id || "",
      leadId: "",
      ownerId: user.id,
      ownerName: user.name,
      takeoverStatus: "human_takeover",
      takeoverBy: user.name,
      takeoverAt: now,
      takeoverReason: `${user.name} 主动发信建联`,
      subjectLatest: subject,
      snippetLatest: bodyText.replace(/\s+/g, " ").slice(0, 260),
      lastDirection: "outbound_human",
      lastMessageAt: now,
      messageCount: 0,
      inboundCount: 0,
      museReplyCount: 0,
      humanReplyCount: 0,
      unreadCount: 0,
      intentGrade: "",
      stageLabel: "主动发信",
      aiAnalysis: null,
      aiAnalyzedAt: "",
      createdAt: now,
      updatedAt: now
    };

    const outboxId = `mout_${randomUUID().slice(0, 12)}`;
    const directSend = await sendViaHostingerApi({
      mailbox,
      toEmail,
      ccEmails: [],
      subject,
      bodyText
    });
    const outboxStatus = directSend.ok ? "sent" : "pending";
    await repo.insertOutbox({
      id: outboxId,
      threadId: thread.id,
      teamId: thread.teamId,
      mailbox,
      toEmail,
      ccEmails: [],
      subject,
      bodyText,
      displayName: user.name || "",
      status: outboxStatus,
      errorMessage: directSend.attempted && !directSend.ok ? (directSend.error || "") : "",
      createdBy: user.id,
      createdByName: user.name,
      createdAt: now,
      sentAt: directSend.ok ? now : ""
    });

    await repo.insertMessage({
      id: `mmsg_${randomUUID().slice(0, 12)}`,
      threadId: thread.id,
      teamId: thread.teamId,
      mailbox,
      externalMessageId: `crm-outbox:${outboxId}`,
      externalThreadId: "",
      direction: "outbound_human",
      fromEmail: mailbox,
      fromName: user.name,
      toEmail,
      ccEmails: [],
      subject,
      bodyText,
      bodyHtml: "",
      museRuleName: "CRM 主动发信（Hostinger 发信队列）",
      museDecision: `由 ${user.name} 在 CRM 新建邮件发送`,
      sentAt: now,
      createdAt: now
    });

    thread.messageCount += 1;
    thread.humanReplyCount += 1;
    thread.lastDirection = "outbound_human";
    thread.lastMessageAt = now;
    thread.subjectLatest = subject;
    thread.snippetLatest = bodyText.replace(/\s+/g, " ").slice(0, 260);
    thread.takeoverStatus = "human_takeover";
    thread.takeoverBy = user.name;
    thread.takeoverAt = now;
    thread.updatedAt = now;
    await repo.upsertThread(thread);

    res.json({ ok: true, outboxId, threadId: thread.id });
  }));

  app.post("/api/muse-mail/outbox/:id/retry", requireAuth, asyncRoute(async (req: Request, res: Response) => {
    const store = getStore();
    const user = store.users.find((u) => u.id === req.user!.id);
    if (!user) { res.status(404).json({ message: "账号不存在" }); return; }
    const repo = getMuseMailRepository();
    const ok = await repo.retryOutboxItem(String(req.params.id || "").trim(), user.teamId);
    if (!ok) { res.status(404).json({ message: "未找到可重试的失败发件记录" }); return; }
    res.json({ ok: true });
  }));

  app.post("/api/muse-mail/sync-now", requireAuth, asyncRoute(async (req: Request, res: Response) => {
    const nowMs = Date.now();
    const prevMs = lastSyncTriggerAt ? Date.parse(lastSyncTriggerAt) : 0;
    if (syncNowInFlight || isHostingerSyncInFlight() || (prevMs && nowMs - prevMs < 10_000)) {
      res.json({ ok: true, triggered: false, message: "同步正在进行中，请稍候 10 秒再试", syncRunning: true });
      return;
    }

    lastSyncTriggerAt = new Date().toISOString();
    const days = Math.max(1, Math.min(30, Number(req.body?.days || 3)));
    const engineCfg = await getOrInitHostingerEngineConfig();
    if (engineCfg.tokens.some((t) => t.enabled && t.apiToken)) {
      const config = await getOrInitMuseConfig();
      const result = await runHostingerMailSyncOnce({
        days,
        ingest: async (ev) => {
          const out = await ingestSingleMuseEvent({ ...ev, _skipAutoAnalyze: false }, config, null);
          return { duplicated: out.duplicated, threadId: out.thread?.id };
        },
        onHeartbeat: (iso) => { lastSyncHeartbeatAt = iso; }
      });
      res.json({
        ok: result.ok,
        triggered: true,
        mode: "native_hostinger_api",
        syncedCount: result.syncedCount,
        mailboxCount: result.mailboxCount,
        message: result.summary
      });
      return;
    }

    const here = path.dirname(fileURLToPath(import.meta.url));
    const scriptCandidates = [
      path.resolve(here, "../../../scripts/sync-hostinger-to-crm.mjs"),
      path.resolve(process.cwd(), "../scripts/sync-hostinger-to-crm.mjs"),
      path.resolve(process.cwd(), "scripts/sync-hostinger-to-crm.mjs")
    ];
    const scriptPath = scriptCandidates.find((p) => existsSync(p));

    if (scriptPath && process.env.HOSTINGER_API_TOKEN) {
      syncNowInFlight = true;
      const child = spawn(process.execPath, [scriptPath, "--once", "--days", String(days)], {
        env: { ...process.env },
        stdio: "ignore",
        windowsHide: true
      });
      child.on("close", () => {
        syncNowInFlight = false;
        lastSyncHeartbeatAt = new Date().toISOString();
      });
      child.on("error", () => {
        syncNowInFlight = false;
      });
      res.json({ ok: true, triggered: true, mode: "server_script", message: "已触发服务器端邮箱即时同步，约 10–20 秒后自动刷新数据" });
      return;
    }

    res.json({
      ok: true,
      triggered: false,
      mode: "daemon_poll",
      message: lastSyncHeartbeatAt
        ? "同步守护进程在线，已刷新最新数据"
        : "已刷新最新数据（提示：请在「系统设置 → 邮箱设置」绑定 Hostinger API Token，即可让服务器 24 小时自动同步与秒发）"
    });
  }));

  app.get("/api/muse-mail/threads/:id", requireAuth, asyncRoute(async (req: Request, res: Response) => {
    const store = getStore();
    const user = store.users.find((u) => u.id === req.user!.id);
    if (!user) { res.status(404).json({ message: "账号不存在" }); return; }

    const repo = getMuseMailRepository();
    const thread = await repo.getThreadById(String(req.params.id || ""));
    if (!thread) { res.status(404).json({ message: "会话不存在" }); return; }
    if (!canUserSeeThread(user, thread)) { res.status(403).json({ message: "无权查看该邮箱会话" }); return; }

    const messages = await repo.listMessagesByThread(thread.id);
    const outbox = await repo.listOutboxByThread(thread.id);
    if (thread.unreadCount > 0) {
      thread.unreadCount = 0;
      await repo.upsertThread(thread);
    }

    res.json({ thread, messages, outbox });
  }));

  app.post("/api/muse-mail/threads/:id/reply", requireAuth, asyncRoute(async (req: Request, res: Response) => {
    const store = getStore();
    const user = store.users.find((u) => u.id === req.user!.id);
    if (!user) { res.status(404).json({ message: "账号不存在" }); return; }

    const repo = getMuseMailRepository();
    const thread = await repo.getThreadById(String(req.params.id || ""));
    if (!thread) { res.status(404).json({ message: "会话不存在" }); return; }
    if (!canUserSeeThread(user, thread)) { res.status(403).json({ message: "无权操作该会话" }); return; }

    const subject = String(req.body?.subject || "").trim() || (thread.subjectLatest.startsWith("Re:") ? thread.subjectLatest : `Re: ${thread.subjectLatest}`);
    const bodyText = String(req.body?.bodyText || "").trim();
    const mailbox = cleanEmail(req.body?.mailbox) || thread.mailbox;
    if (!bodyText) { res.status(400).json({ message: "请填写邮件回复正文" }); return; }
    if (!mailbox) { res.status(400).json({ message: "缺少发件邮箱地址" }); return; }

    const now = new Date().toISOString();
    const isSubstitute = isSubstituteActor(user, thread);
    const substituteReason = String(req.body?.substituteReason || "").trim();
    const ownerLabel = thread.ownerName || thread.ownerId || "原负责人";
    const outboxId = `mout_${randomUUID().slice(0, 12)}`;
    const directSend = await sendViaHostingerApi({
      mailbox,
      toEmail: thread.customerEmail,
      ccEmails: [],
      subject,
      bodyText
    });
    const outboxStatus = directSend.ok ? "sent" : "pending";
    await repo.insertOutbox({
      id: outboxId,
      threadId: thread.id,
      teamId: thread.teamId,
      mailbox,
      toEmail: thread.customerEmail,
      ccEmails: [],
      subject,
      bodyText,
      displayName: user.name || "",
      status: outboxStatus,
      errorMessage: directSend.attempted && !directSend.ok ? (directSend.error || "") : "",
      createdBy: user.id,
      createdByName: isSubstitute ? `${user.name}（代 ${ownerLabel}）` : user.name,
      createdAt: now,
      sentAt: directSend.ok ? now : ""
    });

    const msg: MuseMailMessage = {
      id: `mmsg_${randomUUID().slice(0, 12)}`,
      threadId: thread.id,
      teamId: thread.teamId,
      mailbox,
      externalMessageId: `crm-outbox:${outboxId}`,
      externalThreadId: "",
      direction: "outbound_human",
      fromEmail: mailbox,
      fromName: isSubstitute ? `${user.name}（代 ${ownerLabel}）` : user.name,
      toEmail: thread.customerEmail,
      ccEmails: [],
      subject,
      bodyText,
      bodyHtml: "",
      museRuleName: isSubstitute ? "同事代回（Hostinger 发信队列）" : "CRM 直接回复（Hostinger 发信队列）",
      museDecision: isSubstitute
        ? `[代回审计] 实际操作人：${user.name} (${user.email}) 代原负责人 ${ownerLabel} 回复客户${substituteReason ? ` · 说明：${substituteReason}` : ""}`
        : `由 ${user.name} 在 CRM 直接发起回复，等待本机 Hostinger 通道投递`,
      sentAt: now,
      createdAt: now
    };
    await repo.insertMessage(msg);

    thread.messageCount += 1;
    thread.humanReplyCount += 1;
    thread.lastDirection = "outbound_human";
    thread.lastMessageAt = now;
    thread.snippetLatest = bodyText.replace(/\s+/g, " ").slice(0, 260);
    thread.takeoverStatus = "human_takeover";
    thread.takeoverBy = user.name;
    thread.takeoverAt = now;
    thread.takeoverReason = isSubstitute
      ? `[同事代回] ${user.name} 代 ${ownerLabel} 通过 CRM 回复客户邮件${substituteReason ? `（${substituteReason}）` : ""}`
      : `${user.name} 已通过 CRM 直接回复客户邮件`;
    thread.updatedAt = now;
    await repo.upsertThread(thread);

    // 同步写入客户跟进时间轴，确保代回/回复行为在客户档案后台永久留痕
    if (thread.customerId) {
      store.customerActivities.unshift({
        id: `ca_${randomUUID().slice(0, 10)}`,
        customerId: thread.customerId,
        type: "email",
        content: isSubstitute
          ? `[同事代回审计] ${user.name} 代原负责人 ${ownerLabel} 回复客户邮件《${subject}》${substituteReason ? `（备注：${substituteReason}）` : ""}：${bodyText.replace(/\s+/g, " ").slice(0, 180)}`
          : `[CRM邮件回复] ${user.name} 回复客户邮件《${subject}》：${bodyText.replace(/\s+/g, " ").slice(0, 180)}`,
        operatorId: user.id,
        nextReminder: "待客户回复",
        createdAt: now
      });
      await store.persist().catch(() => undefined);
    }

    const messages = await repo.listMessagesByThread(thread.id);
    const outbox = await repo.listOutboxByThread(thread.id);
    res.json({ ok: true, outboxId, isSubstitute, actorName: user.name, ownerName: ownerLabel, thread, messages, outbox });
  }));

  app.post("/api/muse-mail/threads/:id/translate", requireAuth, asyncRoute(async (req: Request, res: Response) => {
    const store = getStore();
    const user = store.users.find((u) => u.id === req.user!.id);
    if (!user) { res.status(404).json({ message: "账号不存在" }); return; }

    const repo = getMuseMailRepository();
    const thread = await repo.getThreadById(String(req.params.id || ""));
    if (!thread) { res.status(404).json({ message: "会话不存在" }); return; }
    if (!canUserSeeThread(user, thread)) { res.status(403).json({ message: "无权查看该会话" }); return; }

    const force = Boolean(req.body?.force);
    const messages = await repo.listMessagesByThread(thread.id);
    const apiCfg = pickTranslateApiConfig(thread.teamId);
    const translations: Record<string, MuseMessageTranslationCacheItem> = {};
    let engineUsed = "";

    const queue = [...messages];
    const workers = Array.from({ length: Math.min(3, Math.max(1, queue.length)) }, async () => {
      while (queue.length) {
        const msg = queue.shift();
        if (!msg) break;
        const cached = !force ? museTranslationCache.get(msg.id) : undefined;
        if (cached) {
          translations[msg.id] = cached;
          if (!engineUsed && cached.engine) engineUsed = cached.engine;
          continue;
        }
        const rawBody = (msg.bodyText || "").trim();
        const rawSubject = (msg.subject || "").trim();
        const detected = detectMailLanguage(`${rawSubject}\n${rawBody}`);
        if (detected === "zh" || (!rawBody && !rawSubject)) {
          const item: MuseMessageTranslationCacheItem = {
            subjectZh: rawSubject,
            bodyZh: rawBody,
            sourceLang: "zh",
            engine: "原文为中文",
            alreadyChinese: true,
            translatedAt: new Date().toISOString()
          };
          museTranslationCache.set(msg.id, item);
          translations[msg.id] = item;
          continue;
        }

        try {
          let subjectZh = rawSubject;
          let bodyZh = "";
          let engine = "";
          if (rawSubject && detectMailLanguage(rawSubject) !== "zh") {
            const sRes = await translateMail({
              text: rawSubject.slice(0, 500),
              sourceLang: detected === "unknown" ? "en" : detected,
              targetLang: "zh-CN",
              api: apiCfg,
              engine: "auto"
            });
            subjectZh = sRes.text || rawSubject;
            engine = sRes.engine;
          }
          if (rawBody) {
            const bRes = await translateMail({
              text: rawBody.slice(0, 7500),
              sourceLang: detected === "unknown" ? "en" : detected,
              targetLang: "zh-CN",
              api: apiCfg,
              engine: "auto"
            });
            bodyZh = bRes.text || "";
            engine = bRes.engine || engine;
          }
          const item: MuseMessageTranslationCacheItem = {
            subjectZh,
            bodyZh,
            sourceLang: detected,
            engine: engine || "自动翻译",
            alreadyChinese: false,
            translatedAt: new Date().toISOString()
          };
          museTranslationCache.set(msg.id, item);
          translations[msg.id] = item;
          if (!engineUsed && item.engine) engineUsed = item.engine;
        } catch (err) {
          translations[msg.id] = {
            subjectZh: rawSubject,
            bodyZh: `（翻译暂不可用：${err instanceof Error ? err.message : "网络异常"}）`,
            sourceLang: detected,
            engine: "翻译失败",
            alreadyChinese: false,
            translatedAt: new Date().toISOString()
          };
        }
      }
    });
    await Promise.all(workers);

    res.json({ ok: true, threadId: thread.id, engine: engineUsed || "自动翻译", translations });
  }));

  app.post("/api/muse-mail/threads/:id/analyze", requireAuth, asyncRoute(async (req: Request, res: Response) => {
    const store = getStore();
    const user = store.users.find((u) => u.id === req.user!.id);
    if (!user) { res.status(404).json({ message: "账号不存在" }); return; }

    const repo = getMuseMailRepository();
    const thread = await repo.getThreadById(String(req.params.id || ""));
    if (!thread) { res.status(404).json({ message: "会话不存在" }); return; }
    if (!canUserSeeThread(user, thread)) { res.status(403).json({ message: "无权操作该会话" }); return; }

    const messages = await repo.listMessagesByThread(thread.id);
    const analysis = await analyzeMuseMailThread(thread, messages);
    thread.aiAnalysis = analysis;
    thread.intentGrade = analysis.intentGrade;
    thread.stageLabel = analysis.stage;
    thread.aiAnalyzedAt = analysis.updatedAt;
    thread.updatedAt = new Date().toISOString();
    await repo.upsertThread(thread);

    res.json({ thread, analysis });
  }));

  app.post("/api/muse-mail/analyze-pending", requireAuth, asyncRoute(async (req: Request, res: Response) => {
    const store = getStore();
    const user = store.users.find((u) => u.id === req.user!.id);
    if (!user) { res.status(404).json({ message: "账号不存在" }); return; }

    const repo = getMuseMailRepository();
    const allTeamThreads = await repo.listThreads(user.teamId);
    const visible = allTeamThreads.filter((t) => canUserSeeThread(user, t));
    const forceAll = Boolean(req.body?.forceAll);
    const targets = visible.filter((t) => forceAll || !t.aiAnalysis || t.aiAnalysis.analyzedMessageCount < t.messageCount);
    for (const t of targets) {
      enqueueThreadAiAnalysis(t.id);
    }
    res.json({ ok: true, queued: targets.length, totalVisible: visible.length });
  }));

  app.patch("/api/muse-mail/threads/:id/takeover", requireAuth, asyncRoute(async (req: Request, res: Response) => {
    const store = getStore();
    const user = store.users.find((u) => u.id === req.user!.id);
    if (!user) { res.status(404).json({ message: "账号不存在" }); return; }

    const repo = getMuseMailRepository();
    const thread = await repo.getThreadById(String(req.params.id || ""));
    if (!thread) { res.status(404).json({ message: "会话不存在" }); return; }
    if (!canUserSeeThread(user, thread)) { res.status(403).json({ message: "无权操作该会话" }); return; }

    const nextStatus = String(req.body?.status || "").trim() as MuseTakeoverStatus;
    if (!["ai_active", "human_takeover", "paused"].includes(nextStatus)) {
      res.status(400).json({ message: "无效的接管状态" });
      return;
    }

    const now = new Date().toISOString();
    thread.takeoverStatus = nextStatus;
    thread.takeoverBy = user.name;
    thread.takeoverAt = now;
    thread.takeoverReason = String(req.body?.reason || "").trim() || (
      nextStatus === "human_takeover" ? `${user.name} 已手动接管，暂停 Muse 自动回复` :
      nextStatus === "paused" ? `${user.name} 已暂停自动回复` :
      `${user.name} 已恢复 Muse 自动回复`
    );
    thread.updatedAt = now;
    await repo.upsertThread(thread);

    res.json({ thread });
  }));

  app.post("/api/muse-mail/threads/:id/note", requireAuth, asyncRoute(async (req: Request, res: Response) => {
    const store = getStore();
    const user = store.users.find((u) => u.id === req.user!.id);
    if (!user) { res.status(404).json({ message: "账号不存在" }); return; }

    const repo = getMuseMailRepository();
    const thread = await repo.getThreadById(String(req.params.id || ""));
    if (!thread) { res.status(404).json({ message: "会话不存在" }); return; }
    if (!canUserSeeThread(user, thread)) { res.status(403).json({ message: "无权操作该会话" }); return; }

    const content = String(req.body?.content || "").trim();
    if (!content) { res.status(400).json({ message: "请输入回复/跟进记录内容" }); return; }

    const now = new Date().toISOString();
    const msg: MuseMailMessage = {
      id: `mmsg_${randomUUID().slice(0, 12)}`,
      threadId: thread.id,
      teamId: thread.teamId,
      mailbox: thread.mailbox,
      externalMessageId: "",
      externalThreadId: "",
      direction: "outbound_human",
      fromEmail: user.outboundEmail || user.email,
      fromName: user.name,
      toEmail: thread.customerEmail,
      ccEmails: [],
      subject: `Re: ${thread.subjectLatest}`,
      bodyText: content,
      bodyHtml: "",
      museRuleName: "",
      museDecision: "业务员在 CRM 登记人工跟进/回信",
      sentAt: now,
      createdAt: now
    };
    await repo.insertMessage(msg);

    thread.messageCount += 1;
    thread.humanReplyCount += 1;
    thread.lastDirection = "outbound_human";
    thread.lastMessageAt = now;
    thread.snippetLatest = content.replace(/\s+/g, " ").slice(0, 260);
    if (thread.takeoverStatus === "ai_active") {
      thread.takeoverStatus = "human_takeover";
      thread.takeoverBy = user.name;
      thread.takeoverAt = now;
      thread.takeoverReason = `${user.name} 已在 CRM 介入跟进`;
    }
    thread.updatedAt = now;
    await repo.upsertThread(thread);

    const messages = await repo.listMessagesByThread(thread.id);
    res.json({ thread, message: msg, messages });
  }));

  function maskSecretToken(raw: unknown): string {
    const s = String(raw || "").trim();
    if (!s) return "";
    if (s.length <= 8) return "****";
    return `${s.slice(0, 4)}****${s.slice(-4)}`;
  }

  function maskMuseConfig(cfg: MuseWebhookConfig) {
    return {
      ...cfg,
      webhookSecret: maskSecretToken(cfg.webhookSecret),
      previousWebhookSecret: cfg.previousWebhookSecret ? maskSecretToken(cfg.previousWebhookSecret) : undefined,
      webhookSecretMasked: true,
      accounts: (cfg.accounts || []).map((acc) => ({
        ...acc,
        webhookSecret: maskSecretToken(acc.webhookSecret),
        webhookSecretMasked: true
      }))
    };
  }

  app.get("/api/muse-mail/config", requireAuth, asyncRoute(async (req: Request, res: Response) => {
    const store = getStore();
    const user = store.users.find((u) => u.id === req.user!.id);
    if (!user || !isSupervisorRole(user.role)) {
      res.status(403).json({ message: "仅主管和管理员可查看 Muse 接入配置" });
      return;
    }
    const config = await getOrInitMuseConfig();
    res.json({ config: maskMuseConfig(config) });
  }));

  app.put("/api/muse-mail/config", requireAuth, asyncRoute(async (req: Request, res: Response) => {
    const store = getStore();
    const user = store.users.find((u) => u.id === req.user!.id);
    if (!user || !isSupervisorRole(user.role)) {
      res.status(403).json({ message: "仅主管和管理员可修改 Muse 接入配置" });
      return;
    }
    const current = await getOrInitMuseConfig();
    const next: MuseWebhookConfig = {
      ...current,
      autoCreateLead: typeof req.body?.autoCreateLead === "boolean" ? req.body.autoCreateLead : current.autoCreateLead,
      autoAnalyzeOnNewMessage: typeof req.body?.autoAnalyzeOnNewMessage === "boolean" ? req.body.autoAnalyzeOnNewMessage : current.autoAnalyzeOnNewMessage,
      autoDraftOnTakeover: typeof req.body?.autoDraftOnTakeover === "boolean" ? req.body.autoDraftOnTakeover : current.autoDraftOnTakeover,
      updatedAt: new Date().toISOString()
    };
    await writeJsonSetting(MUSE_CONFIG_KEY, next);
    res.json({ config: maskMuseConfig(next) });
  }));

  app.post("/api/muse-mail/accounts", requireAuth, asyncRoute(async (req: Request, res: Response) => {
    const store = getStore();
    const user = store.users.find((u) => u.id === req.user!.id);
    if (!user || !isSupervisorRole(user.role)) {
      res.status(403).json({ message: "仅主管和管理员可添加 Muse 接入账号" });
      return;
    }
    const name = String(req.body?.name || "").trim();
    if (!name) {
      res.status(400).json({ message: "请填写 Muse 账号名称" });
      return;
    }
    const purpose = normalizePurpose(req.body?.purpose);
    const defs = defaultsByPurpose(purpose);
    const now = new Date().toISOString();
    const account: MuseExternalAccount = {
      id: `ma_${randomUUID().slice(0, 10)}`,
      name,
      purpose,
      enabled: req.body?.enabled !== false,
      webhookSecret: `muse_${randomBytes(20).toString("hex")}`,
      mailboxes: normalizeMailboxes(req.body?.mailboxes),
      defaultOwnerId: String(req.body?.defaultOwnerId || "").trim(),
      defaultOwnerName: String(req.body?.defaultOwnerName || "").trim(),
      autoCreateLead: typeof req.body?.autoCreateLead === "boolean" ? req.body.autoCreateLead : defs.autoCreateLead,
      onlyLeadOnInbound: typeof req.body?.onlyLeadOnInbound === "boolean" ? req.body.onlyLeadOnInbound : defs.onlyLeadOnInbound,
      autoAnalyzeOnNewMessage: typeof req.body?.autoAnalyzeOnNewMessage === "boolean" ? req.body.autoAnalyzeOnNewMessage : defs.autoAnalyzeOnNewMessage,
      allowAutoReply: typeof req.body?.allowAutoReply === "boolean" ? req.body.allowAutoReply : defs.allowAutoReply,
      notes: String(req.body?.notes || "").trim(),
      lastActiveAt: "",
      totalEvents: 0,
      lastRuleName: "",
      createdAt: now,
      updatedAt: now
    };
    const current = await getOrInitMuseConfig();
    const next: MuseWebhookConfig = {
      ...current,
      accounts: [...(current.accounts || []), account],
      updatedAt: now
    };
    await writeJsonSetting(MUSE_CONFIG_KEY, next);
    res.json({
      ok: true,
      account: { ...account, webhookSecret: maskSecretToken(account.webhookSecret), webhookSecretMasked: true },
      createdSecretOnce: account.webhookSecret,
      config: maskMuseConfig(next)
    });
  }));

  app.put("/api/muse-mail/accounts/:id", requireAuth, asyncRoute(async (req: Request, res: Response) => {
    const store = getStore();
    const user = store.users.find((u) => u.id === req.user!.id);
    if (!user || !isSupervisorRole(user.role)) {
      res.status(403).json({ message: "仅主管和管理员可修改 Muse 接入账号" });
      return;
    }
    const id = String(req.params.id || "").trim();
    const current = await getOrInitMuseConfig();
    const accounts = [...(current.accounts || [])];
    const idx = accounts.findIndex((a) => a.id === id);
    if (idx < 0) {
      res.status(404).json({ message: "未找到该 Muse 账号" });
      return;
    }
    const prev = accounts[idx];
    const now = new Date().toISOString();
    const updated: MuseExternalAccount = {
      ...prev,
      name: req.body?.name !== undefined ? (String(req.body.name || "").trim() || prev.name) : prev.name,
      purpose: req.body?.purpose !== undefined ? normalizePurpose(req.body.purpose) : prev.purpose,
      enabled: typeof req.body?.enabled === "boolean" ? req.body.enabled : prev.enabled,
      mailboxes: req.body?.mailboxes !== undefined ? normalizeMailboxes(req.body.mailboxes) : prev.mailboxes,
      autoCreateLead: typeof req.body?.autoCreateLead === "boolean" ? req.body.autoCreateLead : prev.autoCreateLead,
      onlyLeadOnInbound: typeof req.body?.onlyLeadOnInbound === "boolean" ? req.body.onlyLeadOnInbound : prev.onlyLeadOnInbound,
      autoAnalyzeOnNewMessage: typeof req.body?.autoAnalyzeOnNewMessage === "boolean" ? req.body.autoAnalyzeOnNewMessage : prev.autoAnalyzeOnNewMessage,
      allowAutoReply: typeof req.body?.allowAutoReply === "boolean" ? req.body.allowAutoReply : prev.allowAutoReply,
      notes: req.body?.notes !== undefined ? String(req.body.notes || "").trim() : prev.notes,
      updatedAt: now
    };
    accounts[idx] = updated;
    const next: MuseWebhookConfig = { ...current, accounts, updatedAt: now };
    await writeJsonSetting(MUSE_CONFIG_KEY, next);
    res.json({
      ok: true,
      account: { ...updated, webhookSecret: maskSecretToken(updated.webhookSecret), webhookSecretMasked: true },
      config: maskMuseConfig(next)
    });
  }));

  app.post("/api/muse-mail/accounts/:id/rotate-token", requireAuth, asyncRoute(async (req: Request, res: Response) => {
    const store = getStore();
    const user = store.users.find((u) => u.id === req.user!.id);
    if (!user || !isSupervisorRole(user.role)) {
      res.status(403).json({ message: "仅主管和管理员可重置账号密钥" });
      return;
    }
    const id = String(req.params.id || "").trim();
    const current = await getOrInitMuseConfig();
    const accounts = [...(current.accounts || [])];
    const idx = accounts.findIndex((a) => a.id === id);
    if (idx < 0) {
      res.status(404).json({ message: "未找到该 Muse 账号" });
      return;
    }
    const now = new Date().toISOString();
    const newAccSecret = `muse_${randomBytes(20).toString("hex")}`;
    accounts[idx] = { ...accounts[idx], webhookSecret: newAccSecret, updatedAt: now };
    const next: MuseWebhookConfig = { ...current, accounts, updatedAt: now };
    await writeJsonSetting(MUSE_CONFIG_KEY, next);
    res.json({
      ok: true,
      account: { ...accounts[idx], webhookSecret: maskSecretToken(newAccSecret), webhookSecretMasked: true },
      rotatedSecretOnce: newAccSecret,
      config: maskMuseConfig(next)
    });
  }));

  app.delete("/api/muse-mail/accounts/:id", requireAuth, asyncRoute(async (req: Request, res: Response) => {
    const store = getStore();
    const user = store.users.find((u) => u.id === req.user!.id);
    if (!user || !isSupervisorRole(user.role)) {
      res.status(403).json({ message: "仅主管和管理员可删除 Muse 账号" });
      return;
    }
    const id = String(req.params.id || "").trim();
    const current = await getOrInitMuseConfig();
    const accounts = (current.accounts || []).filter((a) => a.id !== id);
    const next: MuseWebhookConfig = { ...current, accounts, updatedAt: new Date().toISOString() };
    await writeJsonSetting(MUSE_CONFIG_KEY, next);
    res.json({ ok: true, config: maskMuseConfig(next) });
  }));

  app.get("/api/muse-mail/reply-rules", requireAuth, asyncRoute(async (_req: Request, res: Response) => {
    const config = await getOrInitMuseConfig();
    res.json({
      rules: config.replyRules || getDefaultMuseReplyRules(),
      autoDraftOnTakeover: config.autoDraftOnTakeover !== false
    });
  }));

  app.post("/api/muse-mail/reply-rules", requireAuth, asyncRoute(async (req: Request, res: Response) => {
    const store = getStore();
    const user = store.users.find((u) => u.id === req.user!.id);
    if (!user || !isSupervisorRole(user.role)) {
      res.status(403).json({ message: "仅主管和管理员可新增回复规则" });
      return;
    }
    const name = String(req.body?.name || "").trim();
    if (!name) {
      res.status(400).json({ message: "请填写规则名称" });
      return;
    }
    const now = new Date().toISOString();
    const rawCat = String(req.body?.category || "custom").trim() as MuseReplyRuleCategory;
    const rule: MuseReplyRule = {
      id: `mrr_${randomUUID().slice(0, 10)}`,
      name,
      category: ["inquiry_quote", "sample_confirm", "price_objection", "pi_close", "gentle_followup", "custom"].includes(rawCat) ? rawCat : "custom",
      enabled: req.body?.enabled !== false,
      triggerKeywords: String(req.body?.triggerKeywords || "")
        .split(/[,，;\n]+/)
        .map((s) => s.trim())
        .filter(Boolean),
      requiredPoints: String(req.body?.requiredPoints || "").trim(),
      forbiddenPoints: String(req.body?.forbiddenPoints || "").trim(),
      tone: String(req.body?.tone || "专业务实、外贸厂家直接口吻").trim(),
      templateEn: String(req.body?.templateEn || "").trim(),
      isBuiltin: false,
      updatedAt: now
    };
    const current = await getOrInitMuseConfig();
    const next: MuseWebhookConfig = {
      ...current,
      replyRules: [...(current.replyRules || getDefaultMuseReplyRules()), rule],
      updatedAt: now
    };
    await writeJsonSetting(MUSE_CONFIG_KEY, next);
    res.json({ ok: true, rule, rules: next.replyRules });
  }));

  app.put("/api/muse-mail/reply-rules/:id", requireAuth, asyncRoute(async (req: Request, res: Response) => {
    const store = getStore();
    const user = store.users.find((u) => u.id === req.user!.id);
    if (!user || !isSupervisorRole(user.role)) {
      res.status(403).json({ message: "仅主管和管理员可修改回复规则" });
      return;
    }
    const id = String(req.params.id || "").trim();
    const current = await getOrInitMuseConfig();
    const rules = [...(current.replyRules || getDefaultMuseReplyRules())];
    const idx = rules.findIndex((r) => r.id === id);
    if (idx < 0) {
      res.status(404).json({ message: "未找到该回复规则" });
      return;
    }
    const prev = rules[idx];
    const now = new Date().toISOString();
    rules[idx] = {
      ...prev,
      name: req.body?.name !== undefined ? (String(req.body.name || "").trim() || prev.name) : prev.name,
      enabled: typeof req.body?.enabled === "boolean" ? req.body.enabled : prev.enabled,
      triggerKeywords: req.body?.triggerKeywords !== undefined
        ? (Array.isArray(req.body.triggerKeywords)
          ? req.body.triggerKeywords.map((x: unknown) => String(x || "").trim()).filter(Boolean)
          : String(req.body.triggerKeywords || "").split(/[,，;\n]+/).map((s) => s.trim()).filter(Boolean))
        : prev.triggerKeywords,
      requiredPoints: req.body?.requiredPoints !== undefined ? String(req.body.requiredPoints || "").trim() : prev.requiredPoints,
      forbiddenPoints: req.body?.forbiddenPoints !== undefined ? String(req.body.forbiddenPoints || "").trim() : prev.forbiddenPoints,
      tone: req.body?.tone !== undefined ? String(req.body.tone || "").trim() : prev.tone,
      templateEn: req.body?.templateEn !== undefined ? String(req.body.templateEn || "").trim() : prev.templateEn,
      updatedAt: now
    };
    const next: MuseWebhookConfig = { ...current, replyRules: rules, updatedAt: now };
    await writeJsonSetting(MUSE_CONFIG_KEY, next);
    res.json({ ok: true, rule: rules[idx], rules });
  }));

  app.delete("/api/muse-mail/reply-rules/:id", requireAuth, asyncRoute(async (req: Request, res: Response) => {
    const store = getStore();
    const user = store.users.find((u) => u.id === req.user!.id);
    if (!user || !isSupervisorRole(user.role)) {
      res.status(403).json({ message: "仅主管和管理员可删除回复规则" });
      return;
    }
    const id = String(req.params.id || "").trim();
    const current = await getOrInitMuseConfig();
    const rules = (current.replyRules || []).filter((r) => r.id !== id);
    const next: MuseWebhookConfig = { ...current, replyRules: rules, updatedAt: new Date().toISOString() };
    await writeJsonSetting(MUSE_CONFIG_KEY, next);
    res.json({ ok: true, rules });
  }));

  app.post("/api/muse-mail/threads/:id/generate-reply", requireAuth, asyncRoute(async (req: Request, res: Response) => {
    const store = getStore();
    const user = store.users.find((u) => u.id === req.user!.id);
    if (!user) { res.status(404).json({ message: "账号不存在" }); return; }

    const repo = getMuseMailRepository();
    const thread = await repo.getThreadById(String(req.params.id || ""));
    if (!thread) { res.status(404).json({ message: "会话不存在" }); return; }
    if (!canUserSeeThread(user, thread)) { res.status(403).json({ message: "无权操作该会话" }); return; }

    const messages = await repo.listMessagesByThread(thread.id);
    const config = await getOrInitMuseConfig();
    const rules = config.replyRules && config.replyRules.length ? config.replyRules : getDefaultMuseReplyRules();
    const requestedRuleId = String(req.body?.ruleId || "auto").trim();
    const instruction = String(req.body?.instruction || "").trim();
    const previousDraft = String(req.body?.previousDraft || "").trim();
    const editedDraft = String(req.body?.editedDraft || "").trim();

    const draft = await generateMuseHumanReplyDraft({
      thread,
      messages,
      rules,
      requestedRuleId,
      instruction,
      previousDraft,
      editedDraft,
      senderName: user.name || "Sales Team"
    });
    res.json({ ok: true, draft });
  }));

  app.post("/api/muse-mail/config/rotate-token", requireAuth, asyncRoute(async (req: Request, res: Response) => {
    const store = getStore();
    const user = store.users.find((u) => u.id === req.user!.id);
    if (!user || !isSupervisorRole(user.role)) {
      res.status(403).json({ message: "仅主管和管理员可重置密钥" });
      return;
    }
    const current = await getOrInitMuseConfig();
    const newSecret = `muse_${randomBytes(20).toString("hex")}`;
    const next: MuseWebhookConfig = {
      ...current,
      previousWebhookSecret: current.webhookSecret,
      previousSecretExpiresAt: new Date(Date.now() + 24 * 3600_000).toISOString(),
      webhookSecret: newSecret,
      updatedAt: new Date().toISOString()
    };
    await writeJsonSetting(MUSE_CONFIG_KEY, next);
    res.json({ config: maskMuseConfig(next), rotatedSecretOnce: newSecret });
  }));

  app.post("/api/muse-mail/simulate", requireAuth, asyncRoute(async (req: Request, res: Response) => {
    const store = getStore();
    const user = store.users.find((u) => u.id === req.user!.id);
    if (!user || !isSupervisorRole(user.role)) {
      res.status(403).json({ message: "仅主管和管理员可运行模拟联调" });
      return;
    }

    const config = await getOrInitMuseConfig();
    const tag = Date.now().toString().slice(-4);
    const customerEmail = `buyer.${tag}@euro3dprint.de`;
    const mailbox = user.outboundEmail || user.email || "sales@company.com";
    const t0 = Date.now() - 3600_000 * 5;

    const sampleEvents: RawMuseEventInput[] = [
      {
        mailbox,
        direction: "inbound",
        externalMessageId: `sim-${tag}-1`,
        customerEmail,
        customerName: "Lukas Weber",
        company: "Euro3D Print GmbH",
        country: "Germany",
        fromEmail: customerEmail,
        fromName: "Lukas Weber",
        toEmail: mailbox,
        subject: "Inquiry: PLA+ & PETG 1.75mm 1kg Spool (500 spools)",
        bodyText: "Hi team, we are a 3D printing distributor in Munich, Germany. Looking for 300 spools of PLA+ (Black/White/Grey) and 200 spools of PETG 1.75mm 1kg. Could you share FOB Shenzhen / DDP Munich prices, MOQ and RoHS certificates?",
        sentAt: new Date(t0).toISOString()
      },
      {
        mailbox,
        direction: "outbound_muse",
        externalMessageId: `sim-${tag}-2`,
        customerEmail,
        customerName: "Lukas Weber",
        company: "Euro3D Print GmbH",
        country: "Germany",
        fromEmail: mailbox,
        fromName: "Muse Auto-Reply",
        toEmail: customerEmail,
        subject: "Re: Inquiry: PLA+ & PETG 1.75mm 1kg Spool (500 spools)",
        bodyText: "Dear Lukas, thanks for reaching out! We are a direct 3D filament factory with RoHS/REACH/CE certificates. For 500 spools, indicative FOB price is around $6.20/spool for PLA+ and $6.80/spool for PETG. We also offer 2 free sample spools (freight collect). Would you like to test samples first?",
        museRuleName: "新询盘首响·标准产品报价规则",
        museDecision: "识别为欧洲 B2B 分销商询盘，自动回复参考价与 2 卷免费样品政策",
        sentAt: new Date(t0 + 600_000).toISOString()
      },
      {
        mailbox,
        direction: "inbound",
        externalMessageId: `sim-${tag}-3`,
        customerEmail,
        customerName: "Lukas Weber",
        company: "Euro3D Print GmbH",
        country: "Germany",
        fromEmail: customerEmail,
        fromName: "Lukas Weber",
        toEmail: mailbox,
        subject: "Re: Inquiry: PLA+ & PETG 1.75mm 1kg Spool (500 spools)",
        bodyText: "Thanks for the quick reply! Our current supplier offers $5.85 FOB for PLA+. If you can match $5.90 DDP Munich or $5.75 FOB with custom color box OEM, we can place a 1,000-spool trial order next week. Please send formal PI and lead time.",
        sentAt: new Date(t0 + 7200_000).toISOString()
      }
    ];

    let threadId = "";
    for (const ev of sampleEvents) {
      const out = await ingestSingleMuseEvent(ev, { ...config, autoAnalyzeOnNewMessage: false });
      if (out.thread?.id) threadId = out.thread.id;
    }

    const repo = getMuseMailRepository();
    const thread = await repo.getThreadById(threadId);
    if (thread) {
      const allMsgs = await repo.listMessagesByThread(thread.id);
      const analysis = await analyzeMuseMailThread(thread, allMsgs);
      thread.aiAnalysis = analysis;
      thread.intentGrade = analysis.intentGrade;
      thread.stageLabel = analysis.stage;
      thread.aiAnalyzedAt = analysis.updatedAt;
      await repo.upsertThread(thread);
    }

    res.json({ ok: true, threadId, thread });
  }));

  // =========================================================================
  // 三、系统设置 → 邮箱设置（企业邮箱池 + 常用服务商预设 + 10 个公司账号预置）
  // =========================================================================
  const MAILBOXES_KEY = "custom_company_mailboxes_v1";

  interface CompanyMailboxItem {
    id: string;
    email: string;
    displayName: string;
    provider: string;
    purpose: "customer_reply" | "prospecting" | "official" | "fulfillment";
    smtpHost: string;
    smtpPort: number;
    smtpSecure: boolean;
    imapHost: string;
    imapPort: number;
    imapSecure: boolean;
    hasPassword: boolean;
    passwordMasked?: string;
    enabled: boolean;
    notes: string;
    updatedAt: string;
  }

  interface StoredMailboxItem extends Omit<CompanyMailboxItem, "hasPassword" | "passwordMasked"> {
    password?: string;
  }

  const EMAIL_PROVIDER_PRESETS = [
    { id: "hostinger", name: "Hostinger 企业邮局", smtpHost: "smtp.hostinger.com", smtpPort: 465, smtpSecure: true, imapHost: "imap.hostinger.com", imapPort: 993, imapSecure: true, tip: "支持 SSL 465/993，使用邮箱密码直接登录" },
    { id: "aliyun_qiye", name: "阿里企业邮箱", smtpHost: "smtp.qiye.aliyun.com", smtpPort: 465, smtpSecure: true, imapHost: "imap.qiye.aliyun.com", imapPort: 993, imapSecure: true, tip: "需在阿里邮箱后台开启 POP/IMAP 并生成第三方客户端密码" },
    { id: "tencent_exmail", name: "腾讯企业邮 / 企业微信邮箱", smtpHost: "smtp.exmail.qq.com", smtpPort: 465, smtpSecure: true, imapHost: "imap.exmail.qq.com", imapPort: 993, imapSecure: true, tip: "开启安全登录后请使用客户端专用密码" },
    { id: "netease_qiye", name: "网易企业邮箱", smtpHost: "smtphz.qiye.163.com", smtpPort: 465, smtpSecure: true, imapHost: "imaphz.qiye.163.com", imapPort: 993, imapSecure: true, tip: "华东节点 smtphz / imaphz，开启客户端授权密码" },
    { id: "feishu", name: "飞书企业邮箱", smtpHost: "smtp.feishu.cn", smtpPort: 465, smtpSecure: true, imapHost: "imap.feishu.cn", imapPort: 993, imapSecure: true, tip: "在飞书邮箱设置中生成第三方客户端专用密码" },
    { id: "gmail", name: "Google Workspace / Gmail", smtpHost: "smtp.gmail.com", smtpPort: 465, smtpSecure: true, imapHost: "imap.gmail.com", imapPort: 993, imapSecure: true, tip: "需开启两步验证并生成 16 位 App Password" },
    { id: "outlook", name: "Microsoft 365 / Outlook", smtpHost: "smtp.office365.com", smtpPort: 587, smtpSecure: false, imapHost: "outlook.office365.com", imapPort: 993, imapSecure: true, tip: "SMTP 使用 587 STARTTLS" },
    { id: "zoho", name: "Zoho Mail", smtpHost: "smtp.zoho.com", smtpPort: 465, smtpSecure: true, imapHost: "imap.zoho.com", imapPort: 993, imapSecure: true, tip: "中国区可用 smtp.zoho.com.cn" },
    { id: "qq", name: "QQ 邮箱", smtpHost: "smtp.qq.com", smtpPort: 465, smtpSecure: true, imapHost: "imap.qq.com", imapPort: 993, imapSecure: true, tip: "需在 QQ 邮箱设置开启 IMAP/SMTP 并获取授权码" },
    { id: "custom", name: "自定义 SMTP / IMAP", smtpHost: "", smtpPort: 465, smtpSecure: true, imapHost: "", imapPort: 993, imapSecure: true, tip: "手动填写邮件服务器主机与端口" }
  ];

  function buildDefaultNexfabMailboxes(): StoredMailboxItem[] {
    const now = new Date().toISOString();
    const seeds: Array<{ email: string; displayName: string; purpose: CompanyMailboxItem["purpose"]; notes: string }> = [
      { email: "xuwei@nexfab3d.com", displayName: "Xu Wei | NexFab", purpose: "customer_reply", notes: "主域名 · 核心客户跟进与回复" },
      { email: "zhouguoquan@nexfab3d.com", displayName: "Zhou Guoquan | NexFab", purpose: "customer_reply", notes: "主域名 · 业务客户跟进" },
      { email: "chenyuanfeng@nexfab3d.com", displayName: "Chen Yuanfeng | NexFab", purpose: "customer_reply", notes: "主域名 · 业务客户跟进" },
      { email: "nexfab@nexfab3d.com", displayName: "NexFab Official", purpose: "official", notes: "主域名 · 公司官方总邮箱" },
      { email: "liqinsu@nexfab3d.com", displayName: "Li Qinsu | NexFab", purpose: "customer_reply", notes: "主域名 · 业务客户跟进" },
      { email: "lina@shop.nexfab3d.com", displayName: "Lina | NexFab", purpose: "prospecting", notes: "营销子域 · 海外获客与开发信" },
      { email: "alex.miller@shop.nexfab3d.com", displayName: "Alex Miller | NexFab", purpose: "prospecting", notes: "营销子域 · 海外获客与开发信" },
      { email: "sarah.jenkins@shop.nexfab3d.com", displayName: "Sarah Jenkins | NexFab", purpose: "prospecting", notes: "营销子域 · 海外获客与开发信" },
      { email: "david.carter@shop.nexfab3d.com", displayName: "David Carter | NexFab", purpose: "prospecting", notes: "营销子域 · 海外获客与开发信" },
      { email: "emily.brooks@shop.nexfab3d.com", displayName: "Emily Brooks | NexFab", purpose: "prospecting", notes: "营销子域 · 海外获客与开发信" }
    ];
    return seeds.map((s, idx) => ({
      id: `mbx_nf_${idx + 1}`,
      email: s.email,
      displayName: s.displayName,
      provider: "hostinger",
      purpose: s.purpose,
      smtpHost: "smtp.hostinger.com",
      smtpPort: 465,
      smtpSecure: true,
      imapHost: "imap.hostinger.com",
      imapPort: 993,
      imapSecure: true,
      enabled: true,
      notes: s.notes,
      updatedAt: now
    }));
  }

  async function getOrInitMailboxes(): Promise<StoredMailboxItem[]> {
    const stored = await readJsonSetting<StoredMailboxItem[] | null>(MAILBOXES_KEY, null);
    if (Array.isArray(stored) && stored.length > 0) return stored;
    const seeded = buildDefaultNexfabMailboxes();
    await writeJsonSetting(MAILBOXES_KEY, seeded);
    return seeded;
  }

  function toPublicMailbox(m: StoredMailboxItem): CompanyMailboxItem {
    return {
      id: m.id,
      email: m.email,
      displayName: m.displayName,
      provider: m.provider,
      purpose: m.purpose,
      smtpHost: m.smtpHost,
      smtpPort: m.smtpPort,
      smtpSecure: m.smtpSecure,
      imapHost: m.imapHost,
      imapPort: m.imapPort,
      imapSecure: m.imapSecure,
      hasPassword: Boolean(m.password && m.password.trim()),
      enabled: m.enabled,
      notes: m.notes,
      updatedAt: m.updatedAt
    };
  }

  app.get("/api/settings/mailboxes", requireAuth, asyncRoute(async (req: Request, res: Response) => {
    const store = getStore();
    const user = store.users.find((u) => u.id === req.user!.id);
    if (!user || !isSupervisorRole(user.role)) {
      res.status(403).json({ message: "仅主管和管理员可查看邮箱设置" });
      return;
    }
    const list = await getOrInitMailboxes();
    res.json({ ok: true, presets: EMAIL_PROVIDER_PRESETS, mailboxes: list.map(toPublicMailbox) });
  }));

  app.post("/api/settings/mailboxes", requireAuth, asyncRoute(async (req: Request, res: Response) => {
    const store = getStore();
    const user = store.users.find((u) => u.id === req.user!.id);
    if (!user || !isSupervisorRole(user.role)) {
      res.status(403).json({ message: "仅主管和管理员可添加邮箱账号" });
      return;
    }
    const email = cleanEmail(req.body?.email);
    if (!email || !email.includes("@")) {
      res.status(400).json({ message: "请填写有效的邮箱地址" });
      return;
    }
    const list = await getOrInitMailboxes();
    if (list.some((m) => m.email.toLowerCase() === email)) {
      res.status(409).json({ message: `邮箱 ${email} 已存在` });
      return;
    }
    const provider = String(req.body?.provider || "hostinger").trim();
    const preset = EMAIL_PROVIDER_PRESETS.find((p) => p.id === provider) || EMAIL_PROVIDER_PRESETS[0];
    const rawPurpose = String(req.body?.purpose || "customer_reply").trim();
    const purpose: CompanyMailboxItem["purpose"] =
      (["customer_reply", "prospecting", "official", "fulfillment"] as const).includes(rawPurpose as CompanyMailboxItem["purpose"])
        ? (rawPurpose as CompanyMailboxItem["purpose"])
        : "customer_reply";
    const now = new Date().toISOString();
    const item: StoredMailboxItem = {
      id: `mbx_${randomUUID().slice(0, 10)}`,
      email,
      displayName: String(req.body?.displayName || email.split("@")[0]).trim(),
      provider,
      purpose,
      smtpHost: String(req.body?.smtpHost || preset.smtpHost).trim(),
      smtpPort: Number(req.body?.smtpPort || preset.smtpPort) || 465,
      smtpSecure: typeof req.body?.smtpSecure === "boolean" ? req.body.smtpSecure : preset.smtpSecure,
      imapHost: String(req.body?.imapHost || preset.imapHost).trim(),
      imapPort: Number(req.body?.imapPort || preset.imapPort) || 993,
      imapSecure: typeof req.body?.imapSecure === "boolean" ? req.body.imapSecure : preset.imapSecure,
      password: String(req.body?.password || "").trim() || undefined,
      enabled: req.body?.enabled !== false,
      notes: String(req.body?.notes || "").trim(),
      updatedAt: now
    };
    const next = [...list, item];
    await writeJsonSetting(MAILBOXES_KEY, next);
    res.json({ ok: true, mailbox: toPublicMailbox(item), mailboxes: next.map(toPublicMailbox) });
  }));

  app.put("/api/settings/mailboxes/:id", requireAuth, asyncRoute(async (req: Request, res: Response) => {
    const store = getStore();
    const user = store.users.find((u) => u.id === req.user!.id);
    if (!user || !isSupervisorRole(user.role)) {
      res.status(403).json({ message: "仅主管和管理员可修改邮箱账号" });
      return;
    }
    const id = String(req.params.id || "").trim();
    const list = await getOrInitMailboxes();
    const idx = list.findIndex((m) => m.id === id);
    if (idx < 0) {
      res.status(404).json({ message: "未找到该邮箱账号" });
      return;
    }
    const prev = list[idx];
    const now = new Date().toISOString();
    const updated: StoredMailboxItem = {
      ...prev,
      displayName: req.body?.displayName !== undefined ? String(req.body.displayName || "").trim() : prev.displayName,
      provider: req.body?.provider !== undefined ? String(req.body.provider || prev.provider).trim() : prev.provider,
      purpose: req.body?.purpose !== undefined ? req.body.purpose : prev.purpose,
      smtpHost: req.body?.smtpHost !== undefined ? String(req.body.smtpHost || "").trim() : prev.smtpHost,
      smtpPort: req.body?.smtpPort !== undefined ? Number(req.body.smtpPort) || prev.smtpPort : prev.smtpPort,
      smtpSecure: typeof req.body?.smtpSecure === "boolean" ? req.body.smtpSecure : prev.smtpSecure,
      imapHost: req.body?.imapHost !== undefined ? String(req.body.imapHost || "").trim() : prev.imapHost,
      imapPort: req.body?.imapPort !== undefined ? Number(req.body.imapPort) || prev.imapPort : prev.imapPort,
      imapSecure: typeof req.body?.imapSecure === "boolean" ? req.body.imapSecure : prev.imapSecure,
      password: req.body?.password ? String(req.body.password).trim() : prev.password,
      enabled: typeof req.body?.enabled === "boolean" ? req.body.enabled : prev.enabled,
      notes: req.body?.notes !== undefined ? String(req.body.notes || "").trim() : prev.notes,
      updatedAt: now
    };
    list[idx] = updated;
    await writeJsonSetting(MAILBOXES_KEY, list);
    res.json({ ok: true, mailbox: toPublicMailbox(updated), mailboxes: list.map(toPublicMailbox) });
  }));

  app.delete("/api/settings/mailboxes/:id", requireAuth, asyncRoute(async (req: Request, res: Response) => {
    const store = getStore();
    const user = store.users.find((u) => u.id === req.user!.id);
    if (!user || !isSupervisorRole(user.role)) {
      res.status(403).json({ message: "仅主管和管理员可删除邮箱账号" });
      return;
    }
    const id = String(req.params.id || "").trim();
    const list = await getOrInitMailboxes();
    const next = list.filter((m) => m.id !== id);
    await writeJsonSetting(MAILBOXES_KEY, next);
    res.json({ ok: true, mailboxes: next.map(toPublicMailbox) });
  }));

  // =========================================================================
  // 四、服务器端原生 Hostinger Mail API 24小时自动同步引擎配置接口
  // =========================================================================
  app.get("/api/settings/hostinger-engine", requireAuth, asyncRoute(async (req: Request, res: Response) => {
    const store = getStore();
    const user = store.users.find((u) => u.id === req.user!.id);
    if (!user || !isSupervisorRole(user.role)) {
      res.status(403).json({ message: "仅主管和管理员可查看 Hostinger 云端同步引擎" });
      return;
    }
    const cfg = await getOrInitHostingerEngineConfig();
    res.json({ ok: true, engine: toPublicEngineView(cfg), syncRunning: isHostingerSyncInFlight() });
  }));

  app.post("/api/settings/hostinger-engine/tokens", requireAuth, asyncRoute(async (req: Request, res: Response) => {
    const store = getStore();
    const user = store.users.find((u) => u.id === req.user!.id);
    if (!user || !isSupervisorRole(user.role)) {
      res.status(403).json({ message: "仅主管和管理员可绑定 Hostinger API Token" });
      return;
    }
    const apiToken = String(req.body?.apiToken || "").trim();
    const label = String(req.body?.label || "").trim();
    if (!apiToken) {
      res.status(400).json({ message: "请填写 Hostinger Mail API Token" });
      return;
    }
    try {
      const { config, entry } = await addOrUpdateHostingerToken({ label, apiToken, enabled: true });
      // 自动把发现的邮箱合并进企业邮箱池（避免重复）
      const existing = await getOrInitMailboxes();
      let changed = false;
      const now = new Date().toISOString();
      for (const mb of entry.mailboxes) {
        if (!existing.some((x) => x.email.toLowerCase() === mb.address.toLowerCase())) {
          existing.push({
            id: `mbx_h_${randomUUID().slice(0, 8)}`,
            email: mb.address,
            displayName: mb.address.split("@")[0],
            provider: "hostinger",
            purpose: mb.address.includes("shop.") ? "prospecting" : "customer_reply",
            smtpHost: "smtp.hostinger.com",
            smtpPort: 465,
            smtpSecure: true,
            imapHost: "imap.hostinger.com",
            imapPort: 993,
            imapSecure: true,
            enabled: true,
            notes: `Hostinger API 自动发现 (${entry.label})`,
            updatedAt: now
          });
          changed = true;
        }
      }
      if (changed) await writeJsonSetting(MAILBOXES_KEY, existing);
      res.json({ ok: true, entry: { id: entry.id, label: entry.label, mailboxCount: entry.mailboxes.length }, engine: toPublicEngineView(config) });
    } catch (err) {
      res.status(400).json({ ok: false, message: `Hostinger API 验证失败：${err instanceof Error ? err.message : String(err)}` });
    }
  }));

  app.delete("/api/settings/hostinger-engine/tokens/:id", requireAuth, asyncRoute(async (req: Request, res: Response) => {
    const store = getStore();
    const user = store.users.find((u) => u.id === req.user!.id);
    if (!user || !isSupervisorRole(user.role)) {
      res.status(403).json({ message: "仅主管和管理员可删除 Token" });
      return;
    }
    const id = String(req.params.id || "").trim();
    const cfg = await getOrInitHostingerEngineConfig();
    cfg.tokens = cfg.tokens.filter((t) => t.id !== id);
    await saveHostingerEngineConfig(cfg);
    res.json({ ok: true, engine: toPublicEngineView(cfg) });
  }));

  app.post("/api/settings/hostinger-engine/sync", requireAuth, asyncRoute(async (req: Request, res: Response) => {
    const store = getStore();
    const user = store.users.find((u) => u.id === req.user!.id);
    if (!user || !isSupervisorRole(user.role)) {
      res.status(403).json({ message: "仅主管和管理员可手动触发云端同步" });
      return;
    }
    const days = Math.max(1, Math.min(30, Number(req.body?.days || 3)));
    const config = await getOrInitMuseConfig();
    const result = await runHostingerMailSyncOnce({
      days,
      ingest: async (ev) => {
        const out = await ingestSingleMuseEvent({ ...ev, _skipAutoAnalyze: false }, config, null);
        return { duplicated: out.duplicated, threadId: out.thread?.id };
      },
      onHeartbeat: (iso) => { lastSyncHeartbeatAt = iso; }
    });
    const fresh = await getOrInitHostingerEngineConfig();
    res.json({ ...result, engine: toPublicEngineView(fresh) });
  }));

  // 启动服务器端 24 小时 Hostinger Mail API 增量同步调度器
  startHostingerMailScheduler({
    ingest: async (ev) => {
      const config = await getOrInitMuseConfig();
      const out = await ingestSingleMuseEvent({ ...ev, _skipAutoAnalyze: false }, config, null);
      return { duplicated: out.duplicated, threadId: out.thread?.id };
    },
    onHeartbeat: (iso) => { lastSyncHeartbeatAt = iso; }
  });
}
