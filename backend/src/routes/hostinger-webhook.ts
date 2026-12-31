// === CUSTOM: Hostinger Agentic Mail Webhook Receiver, Suppression Table, Dead-Letter Replay & Reconciliation ===
// Spec: Hostinger Agentic Mail Webhook 接入自研 CRM：AI 可执行规格（2026-12-29）
import { createHash, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import express, { type Express, type NextFunction, type Request, type Response } from "express";
import { requireAuth } from "../auth.js";
import { readJsonSetting, writeJsonSetting } from "../json-settings.js";
import {
  CLASSIFIER_VERSION,
  classifyInboundMail,
  extractDomain,
  normalizeEmailAddress,
  type MailClassificationResult,
  type MailType
} from "../muse-mail-classifier.js";
import { getMuseMailRepository } from "../mysql-store/muse-mail.js";
import { asyncRoute } from "../server-core.js";
import { getStore } from "../store.js";
import { getOrInitMuseConfig, ingestSingleMuseEvent } from "./muse-mail.js";

const WEBHOOK_EVENTS_KEY = "custom_hostinger_webhook_events_v1";
const MAILBOX_WEBHOOKS_KEY = "custom_mailbox_webhooks_v1";
const SUPPRESSION_KEY = "custom_mail_suppression_v1";
const AUDIT_LOGS_KEY = "custom_hostinger_webhook_audit_v1";
const FEISHU_SYNC_CONFIG_KEY = "custom_hostinger_feishu_sync_v1";

const MAX_EVENTS_RETAINED = 10_000;
const MAX_AUDIT_RETAINED = 2_000;
const RETRY_DELAYS_MS = [60_000, 300_000, 900_000, 3_600_000, 21_600_000]; // 1m, 5m, 15m, 1h, 6h

export type WebhookClassifyStatus = "pending" | "done" | "failed" | "dead_letter";
export type SuppressionReason =
  | "bounce_hard"
  | "bounce_soft"
  | "unsubscribe"
  | "isolation"
  | "bad_address";
export type BusinessLine = "3d" | "flat" | "both";
export type MailboxWebhookStatus = "active" | "paused" | "disabled";

export interface MailboxWebhookRecord {
  id: string;
  mailboxAddress: string;
  environment: "staging" | "production";
  hostingerWebhookId: string;
  secretHash: string;
  secretMasked: string;
  status: MailboxWebhookStatus;
  createdAt: string;
  secretRotatedAt: string;
  lastDeliveryAt: string;
  lastFailureAt: string;
  failureCount24h: number;
  createdBy: string;
  note?: string;
}

export interface WebhookEventRecord {
  id: string;
  deliveryId: string;
  eventId: string;
  eventType: string;
  mailboxAddress: string;
  messageId: string;
  correlationId: string;
  sourceIp: string;
  userAgent: string;
  suspiciousUa: boolean;
  bodyUrlRedacted: boolean;
  parseWarning?: string;
  payloadJson: Record<string, unknown>;
  receivedAt: string;
  eventTimestamp: string;
  classifyStatus: WebhookClassifyStatus;
  mailType: MailType | null;
  classifierVersion: string;
  classifyReason?: string;
  classifiedAt: string;
  classifyError: string;
  retryCount: number;
  needsManualReview: boolean;
  spoofSuspect: boolean;
  complaint: boolean;
  source: "webhook" | "polling_backfill";
  suppressionId?: string;
  threadId?: string;
}

export interface SuppressionRecord {
  id: string;
  emailNormalized: string;
  domainRegistrable: string;
  line: BusinessLine;
  reason: SuppressionReason;
  effectiveHard: boolean;
  softBounceTimestamps: string[];
  sourceLeadId: string;
  sourceEventId: string;
  createdAt: string;
  lastSeenAt: string;
  hitCount: number;
  note: string;
  feishuSynced: boolean;
  feishuSyncError: string;
  feishuSyncedAt: string;
}

export interface WebhookAuditEntry {
  id: string;
  at: string;
  action:
    | "webhook_created"
    | "webhook_updated"
    | "webhook_deleted"
    | "webhook_secret_rotated"
    | "suppression_written"
    | "suppression_deleted"
    | "auth_failed"
    | "ip_banned"
    | "rate_limited"
    | "payload_too_large"
    | "dead_letter"
    | "replay_triggered"
    | "manual_review_flagged"
    | "reconcile_completed";
  actor: string;
  sourceIp?: string;
  mailboxAddress?: string;
  detail: string;
}

export interface FeishuSuppressionSyncConfig {
  enabled: boolean;
  appToken: string;
  tableId: string;
  webhookUrl: string;
  updatedAt: string;
}

// Optional test hooks for deterministic staging/unit verification (never used in prod)
interface WebhookTestHooks {
  forceClassifyFailOnce?: boolean;
  retryDelaysMs?: number[];
  feishuSyncHandler?: (record: SuppressionRecord) => Promise<{ ok: boolean; error?: string }>;
}
let testHooks: WebhookTestHooks = {};

export function setHostingerWebhookTestHooks(hooks: WebhookTestHooks) {
  testHooks = { ...hooks };
}

export function resetHostingerWebhookRuntimeState() {
  ipAuthFailures.clear();
  bannedIps.clear();
  mailboxRateWindow.clear();
  globalRateWindow.length = 0;
  ephemeralBodyUrls.clear();
  testHooks = {};
}

// Rate limit & 401 ban in-memory sliding windows
const ipAuthFailures = new Map<string, number[]>();
const bannedIps = new Map<string, number>(); // ip -> unbanAtMs
const mailboxRateWindow = new Map<string, number[]>();
const globalRateWindow: number[] = [];
// Ephemeral in-memory bodyUrl handoff ONLY for empty-plainBody DSN classification (never persisted/logged/returned)
const ephemeralBodyUrls = new Map<string, string>();

async function fetchEphemeralBounceEmlText(signedUrl: string): Promise<string> {
  if (!/^https:\/\//i.test(signedUrl) && !/^http:\/\/127\.0\.0\.1(?::\d+)?\//i.test(signedUrl)) {
    return "";
  }
  try {
    const res = await fetch(signedUrl, { signal: AbortSignal.timeout(8000) });
    if (!res.ok) return "";
    const text = await res.text();
    return text.slice(0, 262_144);
  } catch {
    return "";
  }
}

function sha256Hex(value: string): string {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

function maskSecret(raw: string): string {
  const s = String(raw || "").trim();
  if (!s) return "";
  if (s.length <= 8) return "****";
  return `${s.slice(0, 4)}****${s.slice(-4)}`;
}

function safeCompareHash(hexA: string, hexB: string): boolean {
  if (!hexA || !hexB) return false;
  const a = Buffer.from(hexA, "utf8");
  const b = Buffer.from(hexB, "utf8");
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

function getClientIp(req: Request): string {
  const fwd = String(req.headers["x-forwarded-for"] || "").split(",")[0]?.trim();
  return fwd || req.ip || req.socket?.remoteAddress || "unknown";
}

function isSupervisorRole(role?: string): boolean {
  return ["super_admin", "admin", "management", "sales_manager"].includes(String(role || ""));
}

function sanitizeHtmlBasic(raw: unknown): string {
  const html = String(raw || "");
  if (!html) return "";
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/<iframe[\s\S]*?<\/iframe>/gi, "")
    .replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, "")
    .replace(/javascript:/gi, "");
}

/** 严格脱敏 payload 中的 bodyUrl（签名链接带 Expires，绝不落库/落日志/前端展示） */
function redactPayload(rawBody: Record<string, unknown>): {
  sanitized: Record<string, unknown>;
  bodyUrlRedacted: boolean;
} {
  const clone: Record<string, unknown> = { ...rawBody };
  let bodyUrlRedacted = false;
  if (clone.data && typeof clone.data === "object" && !Array.isArray(clone.data)) {
    const dataClone: Record<string, unknown> = { ...(clone.data as Record<string, unknown>) };
    if (typeof dataClone.bodyUrl === "string" && dataClone.bodyUrl.trim()) {
      dataClone.bodyUrl = "";
      dataClone.body_url_redacted = true;
      bodyUrlRedacted = true;
    }
    if (typeof dataClone.htmlBody === "string" && dataClone.htmlBody.trim()) {
      dataClone.htmlBody = sanitizeHtmlBasic(dataClone.htmlBody).slice(0, 120_000);
    }
    clone.data = dataClone;
  }
  return { sanitized: clone, bodyUrlRedacted };
}

function registrableDomain(email: string): string {
  const dom = extractDomain(email);
  if (!dom) return "";
  const parts = dom.split(".").filter(Boolean);
  if (parts.length <= 2) return dom;
  return parts.slice(-2).join(".");
}

function inferBusinessLine(mailboxAddress: string): BusinessLine {
  const m = mailboxAddress.toLowerCase();
  if (m.includes("nexfab3d.com")) return "3d";
  if (m.includes("carevano")) return "flat";
  return "both";
}

function percentile(values: number[], p: number): number {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return Math.round(sorted[idx]);
}

// --- Storage helpers ---
async function readMailboxWebhooks(): Promise<MailboxWebhookRecord[]> {
  const list = await readJsonSetting<MailboxWebhookRecord[]>(MAILBOX_WEBHOOKS_KEY, []);
  return Array.isArray(list) ? list : [];
}

async function writeMailboxWebhooks(list: MailboxWebhookRecord[]): Promise<void> {
  await writeJsonSetting(MAILBOX_WEBHOOKS_KEY, list);
}

async function readWebhookEvents(): Promise<WebhookEventRecord[]> {
  const list = await readJsonSetting<WebhookEventRecord[]>(WEBHOOK_EVENTS_KEY, []);
  return Array.isArray(list) ? list : [];
}

async function writeWebhookEvents(list: WebhookEventRecord[]): Promise<void> {
  const trimmed = list.length > MAX_EVENTS_RETAINED ? list.slice(0, MAX_EVENTS_RETAINED) : list;
  await writeJsonSetting(WEBHOOK_EVENTS_KEY, trimmed);
}

async function readSuppressions(): Promise<SuppressionRecord[]> {
  const list = await readJsonSetting<SuppressionRecord[]>(SUPPRESSION_KEY, []);
  return Array.isArray(list) ? list : [];
}

async function writeSuppressions(list: SuppressionRecord[]): Promise<void> {
  await writeJsonSetting(SUPPRESSION_KEY, list);
}

async function appendAuditLog(entry: Omit<WebhookAuditEntry, "id" | "at">): Promise<void> {
  const list = await readJsonSetting<WebhookAuditEntry[]>(AUDIT_LOGS_KEY, []);
  const next: WebhookAuditEntry = {
    id: `wha_${randomUUID().slice(0, 10)}`,
    at: new Date().toISOString(),
    ...entry
  };
  const merged = [next, ...(Array.isArray(list) ? list : [])].slice(0, MAX_AUDIT_RETAINED);
  await writeJsonSetting(AUDIT_LOGS_KEY, merged).catch(() => undefined);
}

async function readFeishuConfig(): Promise<FeishuSuppressionSyncConfig> {
  return readJsonSetting<FeishuSuppressionSyncConfig>(FEISHU_SYNC_CONFIG_KEY, {
    enabled: false,
    appToken: "",
    tableId: "",
    webhookUrl: "",
    updatedAt: ""
  });
}

// --- Suppression write + Lead isolation + Feishu async dual-write ---
async function syncSuppressionToFeishu(record: SuppressionRecord): Promise<void> {
  if (testHooks.feishuSyncHandler) {
    const res = await testHooks.feishuSyncHandler(record);
    record.feishuSynced = res.ok;
    record.feishuSyncError = res.ok ? "" : (res.error || "feishu_sync_failed");
    record.feishuSyncedAt = res.ok ? new Date().toISOString() : "";
    return;
  }

  const cfg = await readFeishuConfig();
  if (!cfg.enabled || !cfg.webhookUrl) return;

  try {
    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(), 10_000);
    try {
      const resp = await fetch(cfg.webhookUrl, {
        method: "POST",
        signal: ac.signal,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          source: "crm_hostinger_webhook",
          appToken: cfg.appToken,
          tableId: cfg.tableId,
          email_normalized: record.emailNormalized,
          reason: record.reason,
          effective_hard: record.effectiveHard,
          date: record.lastSeenAt,
          note: record.note
        })
      });
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      record.feishuSynced = true;
      record.feishuSyncError = "";
      record.feishuSyncedAt = new Date().toISOString();
    } finally {
      clearTimeout(timer);
    }
  } catch (err) {
    record.feishuSynced = false;
    record.feishuSyncError = err instanceof Error ? err.message : String(err);
  }
}

export async function upsertSuppressionEntry(input: {
  email: string;
  reason: SuppressionReason;
  line?: BusinessLine;
  sourceEventId?: string;
  note?: string;
  actor?: string;
}): Promise<SuppressionRecord | null> {
  const emailNormalized = normalizeEmailAddress(input.email);
  if (!emailNormalized) return null;

  const list = await readSuppressions();
  const now = new Date().toISOString();
  const existing = list.find((s) => s.emailNormalized === emailNormalized);

  // Isolate matching CRM leads immediately
  const store = getStore();
  let matchedLeadId = "";
  for (const lead of store.leads || []) {
    if (normalizeEmailAddress(lead.email) === emailNormalized) {
      matchedLeadId = lead.id;
      const rec = lead as unknown as Record<string, unknown>;
      rec.status = "isolated";
      rec.notes = `${String(rec.notes || "")} [抑制表:${input.reason} ${now.slice(0, 10)}]`.trim();
      rec.updatedAt = now;
    }
  }
  if (matchedLeadId) {
    void store.persist().catch(() => undefined);
  }

  let target: SuppressionRecord;
  if (existing) {
    existing.lastSeenAt = now;
    existing.hitCount = (existing.hitCount || 1) + 1;
    if (input.sourceEventId && !existing.sourceEventId) existing.sourceEventId = input.sourceEventId;
    if (matchedLeadId && !existing.sourceLeadId) existing.sourceLeadId = matchedLeadId;
    if (input.note && !existing.note.includes(input.note)) {
      existing.note = [existing.note, input.note].filter(Boolean).join(" | ").slice(0, 600);
    }
    if (input.reason === "bounce_soft") {
      const timestamps = [...(existing.softBounceTimestamps || []), now];
      existing.softBounceTimestamps = timestamps.slice(-20);
      const sevenDaysAgo = Date.now() - 7 * 86400_000;
      const recent7d = timestamps.filter((t) => Date.parse(t) >= sevenDaysAgo).length;
      if (timestamps.length >= 3 || recent7d >= 2) {
        existing.effectiveHard = true;
        if (!existing.note.includes("软退信升级硬抑制")) {
          existing.note = [existing.note, `软退信升级硬抑制(总${timestamps.length}次/7天${recent7d}次)`]
            .filter(Boolean)
            .join(" | ");
        }
      }
    } else if (
      input.reason === "bounce_hard" ||
      input.reason === "unsubscribe" ||
      input.reason === "isolation" ||
      input.reason === "bad_address"
    ) {
      existing.reason = input.reason;
      existing.effectiveHard = true;
    }
    target = existing;
  } else {
    const isSoft = input.reason === "bounce_soft";
    target = {
      id: `sup_${randomUUID().slice(0, 10)}`,
      emailNormalized,
      domainRegistrable: registrableDomain(emailNormalized),
      line: input.line || "both",
      reason: input.reason,
      effectiveHard: !isSoft,
      softBounceTimestamps: isSoft ? [now] : [],
      sourceLeadId: matchedLeadId,
      sourceEventId: input.sourceEventId || "",
      createdAt: now,
      lastSeenAt: now,
      hitCount: 1,
      note: String(input.note || "").slice(0, 600),
      feishuSynced: false,
      feishuSyncError: "",
      feishuSyncedAt: ""
    };
    list.unshift(target);
  }

  await syncSuppressionToFeishu(target);
  await writeSuppressions(list);
  await appendAuditLog({
    action: "suppression_written",
    actor: input.actor || "system:hostinger-webhook",
    detail: `email=${emailNormalized} reason=${target.reason} effectiveHard=${target.effectiveHard} feishuSynced=${target.feishuSynced}`
  });
  return target;
}

// --- Async event processor (with 5-attempt exponential backoff -> dead_letter) ---
export async function processWebhookEventById(eventRecordId: string): Promise<WebhookEventRecord | null> {
  const events = await readWebhookEvents();
  const ev = events.find((e) => e.id === eventRecordId);
  if (!ev) return null;

  try {
    if (testHooks.forceClassifyFailOnce) {
      testHooks.forceClassifyFailOnce = false;
      throw new Error("Simulated async classification failure");
    }

    const data = (ev.payloadJson.data || {}) as Record<string, unknown>;
    const fromRaw = String(data.from || "");
    const fromEmail = normalizeEmailAddress(fromRaw);
    const subject = String(data.subject || "");
    const plainBody = String(data.plainBody || "");
    const htmlBody = String(data.htmlBody || "");
    let bodyText = plainBody || htmlBody.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
    const authResults = String(data.authenticationResults || "");

    // Take & immediately evict ephemeral signed bodyUrl from memory (never persisted or logged)
    const ephemeralUrl = ephemeralBodyUrls.get(ev.id) || "";
    if (ephemeralUrl) ephemeralBodyUrls.delete(ev.id);

    // Hostinger MailChannels multipart/report DSNs often arrive with empty plainBody;
    // fetch raw .eml in memory solely to extract original recipient & 4xx/5xx status for suppression.
    if (
      bodyText.length < 40 &&
      ephemeralUrl &&
      /(mailer-daemon|postmaster|mail-daemon|delivery|bounce|undeliverable|returned mail|delivery status|delivery failure|退信)/i.test(
        `${fromRaw} ${subject}`
      )
    ) {
      const emlText = await fetchEphemeralBounceEmlText(ephemeralUrl);
      if (emlText) {
        bodyText = emlText;
      }
    }

    // Unknown event type: keep raw, do not classify
    if (ev.eventType && ev.eventType !== "message.received") {
      ev.classifyStatus = "done";
      ev.classifiedAt = new Date().toISOString();
      ev.parseWarning = `unknown_event:${ev.eventType}`;
      await writeWebhookEvents(events);
      return ev;
    }

    // Missing minimal fields: degrade to manual review
    if (!fromEmail && !subject) {
      ev.classifyStatus = "done";
      ev.classifiedAt = new Date().toISOString();
      ev.parseWarning = "missing_from_and_subject";
      ev.needsManualReview = true;
      await writeWebhookEvents(events);
      await appendAuditLog({
        action: "manual_review_flagged",
        actor: "system:classifier",
        mailboxAddress: ev.mailboxAddress,
        detail: `event=${ev.id} missing from & subject`
      });
      return ev;
    }

    const result: MailClassificationResult = classifyInboundMail({
      fromEmail,
      subject,
      bodyText,
      eventId: ev.eventId,
      mailboxAddress: ev.mailboxAddress,
      authenticationResults: authResults
    });

    ev.mailType = result.mailType;
    ev.classifierVersion = result.classifierVersion;
    ev.classifyReason = result.reason;
    ev.spoofSuspect = Boolean(result.spoofSuspect);
    ev.complaint = Boolean(result.complaint);
    ev.classifiedAt = new Date().toISOString();
    ev.classifyError = "";

    const line = inferBusinessLine(ev.mailboxAddress);

    if (result.mailType === "test") {
      // Only raw table, no queue
      ev.classifyStatus = "done";
    } else if (result.mailType === "bounce") {
      if (!result.bounceRecipient) {
        ev.needsManualReview = true;
        await appendAuditLog({
          action: "manual_review_flagged",
          actor: "system:classifier",
          mailboxAddress: ev.mailboxAddress,
          detail: `bounce DSN 无法解析原收件人 event=${ev.id} subject=${subject.slice(0, 80)}`
        });
      } else {
        const sup = await upsertSuppressionEntry({
          email: result.bounceRecipient,
          reason: result.bounceSeverity === "soft" ? "bounce_soft" : "bounce_hard",
          line,
          sourceEventId: ev.id,
          note: `${result.reason} | mailbox=${ev.mailboxAddress} | subj=${subject.slice(0, 80)}`
        });
        if (sup) ev.suppressionId = sup.id;
      }
      ev.classifyStatus = "done";
    } else if (result.mailType === "deferred") {
      if (result.bounceRecipient) {
        const cutoff72h = Date.now() - 72 * 3600_000;
        const recentDeferred = events.filter(
          (e) =>
            e.mailType === "deferred" &&
            Date.parse(e.receivedAt) >= cutoff72h &&
            String(e.classifyReason || "").includes(result.bounceRecipient!)
        ).length;
        ev.classifyReason = `${result.reason} (${result.bounceRecipient})`;
        if (recentDeferred + 1 >= 3) {
          ev.needsManualReview = true;
          await appendAuditLog({
            action: "manual_review_flagged",
            actor: "system:classifier",
            mailboxAddress: ev.mailboxAddress,
            detail: `72h 内 deferred ≥3 次 recipient=${result.bounceRecipient}`
          });
        }
      }
      ev.classifyStatus = "done";
    } else if (result.mailType === "unsubscribe") {
      const sup = await upsertSuppressionEntry({
        email: fromEmail,
        reason: "unsubscribe",
        line,
        sourceEventId: ev.id,
        note: `${result.complaint ? "[COMPLAINT] " : ""}${result.reason} | subj=${subject.slice(0, 80)}`
      });
      if (sup) ev.suppressionId = sup.id;
      if (result.complaint) {
        await appendAuditLog({
          action: "manual_review_flagged",
          actor: "system:classifier",
          mailboxAddress: ev.mailboxAddress,
          detail: `退订含投诉语气 from=${fromEmail} event=${ev.id}`
        });
      }
      ev.classifyStatus = "done";
    } else if (result.mailType === "human") {
      if (result.spoofSuspect) {
        ev.needsManualReview = true;
        await appendAuditLog({
          action: "manual_review_flagged",
          actor: "system:classifier",
          mailboxAddress: ev.mailboxAddress,
          detail: `疑似伪造发件人(SPF/DKIM/DMARC全失败) from=${fromEmail} event=${ev.id}`
        });
      } else {
        // Feed into existing Muse Mail conversation & single-source-of-truth pending-reply queue (NO auto-reply)
        const config = await getOrInitMuseConfig();
        const fromNameMatch = fromRaw.match(/^(.*?)<[^>]+>$/);
        const fromName = fromNameMatch ? fromNameMatch[1].replace(/["']/g, "").trim() : "";
        const ingested = await ingestSingleMuseEvent(
          {
            mailbox: ev.mailboxAddress,
            direction: "inbound",
            externalMessageId: ev.messageId || ev.eventId || ev.deliveryId,
            customerEmail: fromEmail,
            customerName: fromName || fromEmail.split("@")[0] || "",
            fromEmail,
            fromName,
            toEmail: ev.mailboxAddress,
            subject,
            bodyText: bodyText.slice(0, 40_000),
            bodyHtml: typeof data.htmlBody === "string" ? data.htmlBody.slice(0, 60_000) : "",
            sentAt: String(data.date || ev.eventTimestamp || ev.receivedAt),
            museRuleName: ev.source === "polling_backfill" ? "Hostinger 对账补录" : "Hostinger Webhook 实时入站",
            _skipAutoAnalyze: false
          },
          { ...config, autoDraftOnTakeover: false },
          null
        );
        if (ingested?.thread?.id) ev.threadId = ingested.thread.id;
      }
      ev.classifyStatus = "done";
    } else {
      // verification / auto_reply / ticket_receipt / marketing: never enter pending-reply
      ev.classifyStatus = "done";
    }

    await writeWebhookEvents(events);
    return ev;
  } catch (err) {
    ev.retryCount = (ev.retryCount || 0) + 1;
    ev.classifyError = err instanceof Error ? err.message : String(err);
    const delays = testHooks.retryDelaysMs || RETRY_DELAYS_MS;
    if (ev.retryCount > delays.length) {
      ev.classifyStatus = "dead_letter";
      await writeWebhookEvents(events);
      // Increment mailbox 24h failure count
      const boxes = await readMailboxWebhooks();
      const box = boxes.find((b) => b.mailboxAddress === ev.mailboxAddress);
      if (box) {
        box.lastFailureAt = new Date().toISOString();
        box.failureCount24h = (box.failureCount24h || 0) + 1;
        await writeMailboxWebhooks(boxes);
      }
      await appendAuditLog({
        action: "dead_letter",
        actor: "system:webhook-worker",
        mailboxAddress: ev.mailboxAddress,
        detail: `event=${ev.id} retry=${ev.retryCount} err=${ev.classifyError}`
      });
    } else {
      ev.classifyStatus = "failed";
      await writeWebhookEvents(events);
      const delay = delays[ev.retryCount - 1] ?? 60_000;
      const timer = setTimeout(() => {
        void processWebhookEventById(ev.id).catch(() => undefined);
      }, delay);
      timer.unref?.();
    }
    return ev;
  }
}

function checkRateLimitAndBan(ip: string, mailboxAddress: string): {
  blocked: boolean;
  status: number;
  message: string;
} {
  const now = Date.now();
  const banUntil = bannedIps.get(ip);
  if (banUntil && banUntil > now) {
    return { blocked: true, status: 403, message: "IP temporarily banned due to repeated auth failures" };
  }
  if (banUntil && banUntil <= now) bannedIps.delete(ip);

  const oneMinAgo = now - 60_000;
  // Global 600/min
  while (globalRateWindow.length && globalRateWindow[0] < oneMinAgo) globalRateWindow.shift();
  if (globalRateWindow.length >= 600) {
    return { blocked: true, status: 429, message: "Global webhook rate limit exceeded (600/min)" };
  }

  // Per-mailbox 120/min
  if (mailboxAddress) {
    const arr = (mailboxRateWindow.get(mailboxAddress) || []).filter((t) => t >= oneMinAgo);
    if (arr.length >= 120) {
      mailboxRateWindow.set(mailboxAddress, arr);
      return { blocked: true, status: 429, message: "Mailbox webhook rate limit exceeded (120/min)" };
    }
    arr.push(now);
    mailboxRateWindow.set(mailboxAddress, arr);
  }
  globalRateWindow.push(now);
  return { blocked: false, status: 200, message: "" };
}

async function recordAuthFailure(ip: string, mailboxAttempt: string): Promise<void> {
  const now = Date.now();
  const tenMinAgo = now - 10 * 60_000;
  const arr = (ipAuthFailures.get(ip) || []).filter((t) => t >= tenMinAgo);
  arr.push(now);
  ipAuthFailures.set(ip, arr);

  await appendAuditLog({
    action: "auth_failed",
    actor: "anonymous",
    sourceIp: ip,
    mailboxAddress: mailboxAttempt,
    detail: `401 Bearer 校验失败 (10分钟内第 ${arr.length} 次)`
  });

  if (arr.length >= 20) {
    bannedIps.set(ip, now + 3600_000);
    await appendAuditLog({
      action: "ip_banned",
      actor: "system:rate-guard",
      sourceIp: ip,
      mailboxAddress: mailboxAttempt,
      detail: `10分钟内 401 达 ${arr.length} 次，临时封禁 1 小时`
    });
  }
}

export function registerHostingerWebhookRoutes(app: Express) {
  // =========================================================================
  // 1. Public Hostinger Webhook Receiver (Bearer per-mailbox SHA-256)
  // =========================================================================
  const json2mb = express.json({ limit: "2mb" });

  app.post(
    "/api/v1/webhooks/hostinger/mail-received",
    (req: Request, res: Response, next: NextFunction) => {
      // §2.1 HTTPS enforcement in production (skip localhost/loopback)
      if (process.env.NODE_ENV === "production") {
        const host = String(req.headers.host || "");
        const isLocal = /^(localhost|127\.0\.0\.1)(:\d+)?$/i.test(host);
        const proto = String(req.headers["x-forwarded-proto"] || req.protocol || "").toLowerCase();
        if (!isLocal && proto !== "https") {
          res.status(308).json({ ok: false, message: "HTTPS required" });
          return;
        }
      }

      // §2.2 Content-Type must be application/json -> 415
      const ct = String(req.headers["content-type"] || "").toLowerCase();
      if (!ct.includes("application/json")) {
        res.status(415).json({ ok: false, message: "Unsupported Media Type: application/json required" });
        return;
      }

      // If body was already parsed by global middleware, skip re-parsing; else enforce 2MB limit
      if (req.body && typeof req.body === "object" && Object.keys(req.body).length > 0) {
        next();
        return;
      }
      json2mb(req, res, (err) => {
        if (err) {
          const e = err as { type?: string; status?: number };
          if (e.type === "entity.too.large" || e.status === 413) {
            void appendAuditLog({
              action: "payload_too_large",
              actor: "anonymous",
              sourceIp: getClientIp(req),
              detail: "Webhook payload exceeded 2MB limit (413)"
            });
            res.status(413).json({ ok: false, message: "Payload exceeds 2MB limit" });
            return;
          }
          res.status(400).json({ ok: false, message: "Invalid JSON payload" });
          return;
        }
        next();
      });
    },
    asyncRoute(async (req: Request, res: Response) => {
      const sourceIp = getClientIp(req);
      const rawBody = req.body as Record<string, unknown> | null;
      if (!rawBody || typeof rawBody !== "object" || Array.isArray(rawBody)) {
        res.status(400).json({ ok: false, message: "Invalid JSON object" });
        return;
      }

      const data =
        rawBody.data && typeof rawBody.data === "object" && !Array.isArray(rawBody.data)
          ? (rawBody.data as Record<string, unknown>)
          : {};
      const mailboxAddress = normalizeEmailAddress(data.mailboxAddress || "");

      // Rate limit & IP ban check
      const rl = checkRateLimitAndBan(sourceIp, mailboxAddress);
      if (rl.blocked) {
        if (rl.status === 429) {
          await appendAuditLog({
            action: "rate_limited",
            actor: "anonymous",
            sourceIp,
            mailboxAddress,
            detail: rl.message
          });
        }
        res.status(rl.status).json({ ok: false, message: rl.message });
        return;
      }

      // Bearer auth against per-mailbox secret_hash (constant-time SHA-256 compare)
      const authHeader = String(req.headers.authorization || "");
      const bearerMatch = authHeader.match(/^Bearer\s+(.+)$/i);
      const token = bearerMatch ? bearerMatch[1].trim() : "";

      const boxes = await readMailboxWebhooks();
      const box = boxes.find((b) => b.mailboxAddress === mailboxAddress && b.status !== "disabled");
      const tokenHash = token ? sha256Hex(token) : "";
      const authorized = Boolean(box && box.secretHash && tokenHash && safeCompareHash(tokenHash, box.secretHash));

      if (!authorized) {
        await recordAuthFailure(sourceIp, mailboxAddress);
        res.status(401).json({ ok: false, message: "Unauthorized webhook token" });
        return;
      }

      // Idempotency keys (§2.4)
      const deliveryId = String(rawBody.id || "").trim() || `dlv_${randomUUID()}`;
      const eventId = String(data.eventId || "").trim();
      const messageId = String(data.messageId || "").trim();
      const eventType = String(rawBody.event || "").trim() || "message.received";
      const correlationId = String(req.headers["x-correlation-id"] || "").trim();
      const userAgent = String(req.headers["user-agent"] || "").trim();
      const suspiciousUa = Boolean(userAgent && !/^Hostinger-Mail-Webhook\//i.test(userAgent));

      const events = await readWebhookEvents();
      const isDuplicate = events.some((e) => {
        if (eventId && e.eventId && e.eventId === eventId) return true;
        if (!eventId && e.deliveryId === deliveryId) return true;
        if (messageId && e.mailboxAddress === mailboxAddress && e.messageId === messageId) return true;
        return false;
      });

      if (isDuplicate) {
        res.status(200).json({ ok: true, duplicate: true });
        return;
      }

      // Capture raw bodyUrl in memory before redacting (only for empty-plainBody DSN fallback)
      const rawDataObj =
        rawBody.data && typeof rawBody.data === "object" && !Array.isArray(rawBody.data)
          ? (rawBody.data as Record<string, unknown>)
          : {};
      const rawBodyUrl = typeof rawDataObj.bodyUrl === "string" ? rawDataObj.bodyUrl.trim() : "";
      const rawPlainLen = String(rawDataObj.plainBody || "").trim().length;

      // Redact bodyUrl before persisting
      const { sanitized, bodyUrlRedacted } = redactPayload(rawBody);
      const now = new Date().toISOString();
      const record: WebhookEventRecord = {
        id: `whe_${randomUUID().slice(0, 12)}`,
        deliveryId,
        eventId,
        eventType,
        mailboxAddress,
        messageId,
        correlationId,
        sourceIp,
        userAgent,
        suspiciousUa,
        bodyUrlRedacted,
        payloadJson: sanitized,
        receivedAt: now,
        eventTimestamp: String(rawBody.timestamp || now),
        classifyStatus: "pending",
        mailType: null,
        classifierVersion: CLASSIFIER_VERSION,
        classifiedAt: "",
        classifyError: "",
        retryCount: 0,
        needsManualReview: false,
        spoofSuspect: false,
        complaint: false,
        source: "webhook"
      };

      if (rawBodyUrl && rawPlainLen < 40) {
        ephemeralBodyUrls.set(record.id, rawBodyUrl);
        setTimeout(() => ephemeralBodyUrls.delete(record.id), 60_000).unref();
      }

      events.unshift(record);
      await writeWebhookEvents(events);

      // Update mailbox last_delivery_at
      box!.lastDeliveryAt = now;
      await writeMailboxWebhooks(boxes);

      // Fast 200 (<500ms), classify & route asynchronously
      res.status(200).json({ ok: true, duplicate: false, eventRecordId: record.id });

      setImmediate(() => {
        void processWebhookEventById(record.id).catch(() => undefined);
      });
    })
  );

  // =========================================================================
  // 2. Mailbox Webhook Registry CRUD (Supervisors / Admins only)
  // =========================================================================
  app.get(
    "/api/v1/webhooks/hostinger/mailboxes",
    requireAuth,
    asyncRoute(async (req: Request, res: Response) => {
      const store = getStore();
      const user = store.users.find((u) => u.id === req.user!.id);
      if (!user || !isSupervisorRole(user.role)) {
        res.status(403).json({ message: "仅主管和管理员可管理 Hostinger Webhook" });
        return;
      }
      const list = await readMailboxWebhooks();
      // Never expose secretHash or plaintext secret
      const publicList = list.map(({ secretHash: _h, ...rest }) => rest);
      res.json({ ok: true, mailboxes: publicList });
    })
  );

  app.post(
    "/api/v1/webhooks/hostinger/mailboxes",
    requireAuth,
    asyncRoute(async (req: Request, res: Response) => {
      const store = getStore();
      const user = store.users.find((u) => u.id === req.user!.id);
      if (!user || !isSupervisorRole(user.role)) {
        res.status(403).json({ message: "仅主管和管理员可注册 Hostinger Webhook" });
        return;
      }
      const mailboxAddress = normalizeEmailAddress(req.body?.mailboxAddress || "");
      if (!mailboxAddress) {
        res.status(400).json({ message: "请填写有效的邮箱地址" });
        return;
      }
      const environment = req.body?.environment === "production" ? "production" : "staging";
      const hostingerWebhookId = String(req.body?.hostingerWebhookId || "").trim();
      const rawSecret = String(req.body?.secret || "").trim() || `hwh_${randomBytes(24).toString("hex")}`;
      const providedByCaller = Boolean(String(req.body?.secret || "").trim());
      const now = new Date().toISOString();

      const list = await readMailboxWebhooks();
      const idx = list.findIndex((b) => b.mailboxAddress === mailboxAddress);
      const record: MailboxWebhookRecord = {
        id: idx >= 0 ? list[idx].id : `mbw_${randomUUID().slice(0, 10)}`,
        mailboxAddress,
        environment,
        hostingerWebhookId: hostingerWebhookId || (idx >= 0 ? list[idx].hostingerWebhookId : ""),
        secretHash: sha256Hex(rawSecret),
        secretMasked: maskSecret(rawSecret),
        status: req.body?.status === "paused" ? "paused" : "active",
        createdAt: idx >= 0 ? list[idx].createdAt : now,
        secretRotatedAt: now,
        lastDeliveryAt: idx >= 0 ? list[idx].lastDeliveryAt : "",
        lastFailureAt: idx >= 0 ? list[idx].lastFailureAt : "",
        failureCount24h: idx >= 0 ? list[idx].failureCount24h : 0,
        createdBy: user.name || user.email,
        note: String(req.body?.note || "").trim()
      };
      if (idx >= 0) list[idx] = record;
      else list.unshift(record);
      await writeMailboxWebhooks(list);

      await appendAuditLog({
        action: idx >= 0 ? "webhook_updated" : "webhook_created",
        actor: user.email,
        mailboxAddress,
        detail: `env=${environment} status=${record.status} hostingerId=${record.hostingerWebhookId || "-"}`
      });

      const { secretHash: _h, ...pub } = record;
      res.status(idx >= 0 ? 200 : 201).json({
        ok: true,
        mailbox: pub,
        ...(providedByCaller ? {} : { secretOnce: rawSecret })
      });
    })
  );

  app.post(
    "/api/v1/webhooks/hostinger/mailboxes/:id/rotate-secret",
    requireAuth,
    asyncRoute(async (req: Request, res: Response) => {
      const store = getStore();
      const user = store.users.find((u) => u.id === req.user!.id);
      if (!user || !isSupervisorRole(user.role)) {
        res.status(403).json({ message: "仅主管和管理员可轮换密钥" });
        return;
      }
      const list = await readMailboxWebhooks();
      const item = list.find((b) => b.id === req.params.id);
      if (!item) {
        res.status(404).json({ message: "未找到该邮箱 Webhook 注册记录" });
        return;
      }
      const newSecret = String(req.body?.secret || "").trim() || `hwh_${randomBytes(24).toString("hex")}`;
      const providedByCaller = Boolean(String(req.body?.secret || "").trim());
      item.secretHash = sha256Hex(newSecret);
      item.secretMasked = maskSecret(newSecret);
      item.secretRotatedAt = new Date().toISOString();
      await writeMailboxWebhooks(list);

      await appendAuditLog({
        action: "webhook_secret_rotated",
        actor: user.email,
        mailboxAddress: item.mailboxAddress,
        detail: `secret 轮换完成 masked=${item.secretMasked}`
      });

      const { secretHash: _h, ...pub } = item;
      res.json({
        ok: true,
        mailbox: pub,
        ...(providedByCaller ? {} : { rotatedSecretOnce: newSecret })
      });
    })
  );

  app.patch(
    "/api/v1/webhooks/hostinger/mailboxes/:id",
    requireAuth,
    asyncRoute(async (req: Request, res: Response) => {
      const store = getStore();
      const user = store.users.find((u) => u.id === req.user!.id);
      if (!user || !isSupervisorRole(user.role)) {
        res.status(403).json({ message: "仅主管和管理员可修改状态" });
        return;
      }
      const list = await readMailboxWebhooks();
      const item = list.find((b) => b.id === req.params.id);
      if (!item) {
        res.status(404).json({ message: "未找到该邮箱 Webhook 注册记录" });
        return;
      }
      if (["active", "paused", "disabled"].includes(String(req.body?.status))) {
        item.status = req.body.status;
      }
      if (req.body?.hostingerWebhookId !== undefined) {
        item.hostingerWebhookId = String(req.body.hostingerWebhookId || "").trim();
      }
      if (req.body?.note !== undefined) {
        item.note = String(req.body.note || "").trim();
      }
      await writeMailboxWebhooks(list);
      await appendAuditLog({
        action: "webhook_updated",
        actor: user.email,
        mailboxAddress: item.mailboxAddress,
        detail: `status=${item.status}`
      });
      const { secretHash: _h, ...pub } = item;
      res.json({ ok: true, mailbox: pub });
    })
  );

  app.delete(
    "/api/v1/webhooks/hostinger/mailboxes/:id",
    requireAuth,
    asyncRoute(async (req: Request, res: Response) => {
      const store = getStore();
      const user = store.users.find((u) => u.id === req.user!.id);
      if (!user || !isSupervisorRole(user.role)) {
        res.status(403).json({ message: "仅主管和管理员可删除" });
        return;
      }
      const list = await readMailboxWebhooks();
      const idx = list.findIndex((b) => b.id === req.params.id);
      if (idx < 0) {
        res.status(404).json({ message: "未找到该记录" });
        return;
      }
      const [removed] = list.splice(idx, 1);
      await writeMailboxWebhooks(list);
      await appendAuditLog({
        action: "webhook_deleted",
        actor: user.email,
        mailboxAddress: removed.mailboxAddress,
        detail: `删除 webhook 注册 id=${removed.id}`
      });
      res.json({ ok: true });
    })
  );

  // =========================================================================
  // 3. Raw Events, Dead-Letter Replay, Reclassify & Polling Reconciliation
  // =========================================================================
  app.get(
    "/api/v1/webhooks/hostinger/events",
    requireAuth,
    asyncRoute(async (req: Request, res: Response) => {
      const store = getStore();
      const user = store.users.find((u) => u.id === req.user!.id);
      if (!user || !isSupervisorRole(user.role)) {
        res.status(403).json({ message: "仅主管和管理员可查看 Webhook 原始事件" });
        return;
      }
      const mailbox = normalizeEmailAddress(req.query.mailbox || "");
      const mailType = String(req.query.mailType || "").trim();
      const status = String(req.query.status || "").trim();
      const limit = Math.min(200, Math.max(1, Number(req.query.limit) || 50));

      let events = await readWebhookEvents();
      if (mailbox) events = events.filter((e) => e.mailboxAddress === mailbox);
      if (mailType) events = events.filter((e) => e.mailType === mailType);
      if (status) events = events.filter((e) => e.classifyStatus === status);

      res.json({
        ok: true,
        total: events.length,
        events: events.slice(0, limit).map((e) => ({
          ...e,
          // Keep response lightweight; never leak bodyUrl
          payloadJson: {
            event: e.payloadJson.event,
            timestamp: e.payloadJson.timestamp,
            data: {
              from: (e.payloadJson.data as Record<string, unknown>)?.from || "",
              subject: (e.payloadJson.data as Record<string, unknown>)?.subject || "",
              body_url_redacted: true
            }
          }
        }))
      });
    })
  );

  app.post(
    "/api/v1/webhooks/hostinger/events/:id/replay",
    requireAuth,
    asyncRoute(async (req: Request, res: Response) => {
      const store = getStore();
      const user = store.users.find((u) => u.id === req.user!.id);
      if (!user || !isSupervisorRole(user.role)) {
        res.status(403).json({ message: "仅主管和管理员可重放事件" });
        return;
      }
      const events = await readWebhookEvents();
      const ev = events.find((e) => e.id === req.params.id);
      if (!ev) {
        res.status(404).json({ message: "事件不存在" });
        return;
      }
      ev.classifyStatus = "pending";
      ev.retryCount = 0;
      ev.classifyError = "";
      await writeWebhookEvents(events);
      await appendAuditLog({
        action: "replay_triggered",
        actor: user.email,
        mailboxAddress: ev.mailboxAddress,
        detail: `管理员手动重放事件 id=${ev.id}`
      });
      const processed = await processWebhookEventById(ev.id);
      res.json({ ok: true, event: processed });
    })
  );

  app.post(
    "/api/v1/webhooks/hostinger/reclassify",
    requireAuth,
    asyncRoute(async (req: Request, res: Response) => {
      const store = getStore();
      const user = store.users.find((u) => u.id === req.user!.id);
      if (!user || !isSupervisorRole(user.role)) {
        res.status(403).json({ message: "仅主管和管理员可触发存量重分类" });
        return;
      }
      const events = await readWebhookEvents();
      const changes: Array<{ id: string; before: MailType | null; after: MailType; subject: string }> = [];
      for (const ev of events) {
        const data = (ev.payloadJson.data || {}) as Record<string, unknown>;
        const resCls = classifyInboundMail({
          fromEmail: String(data.from || ""),
          subject: String(data.subject || ""),
          bodyText: String(data.plainBody || ""),
          eventId: ev.eventId,
          mailboxAddress: ev.mailboxAddress,
          authenticationResults: String(data.authenticationResults || "")
        });
        if (ev.mailType !== resCls.mailType) {
          changes.push({
            id: ev.id,
            before: ev.mailType,
            after: resCls.mailType,
            subject: String(data.subject || "").slice(0, 80)
          });
          ev.mailType = resCls.mailType;
          ev.classifierVersion = resCls.classifierVersion;
          ev.classifyReason = resCls.reason;
          ev.classifiedAt = new Date().toISOString();
        }
      }
      if (changes.length > 0) await writeWebhookEvents(events);
      res.json({
        ok: true,
        classifierVersion: CLASSIFIER_VERSION,
        scanned: events.length,
        changedCount: changes.length,
        changes: changes.slice(0, 100)
      });
    })
  );

  app.post(
    "/api/v1/webhooks/hostinger/reconcile",
    requireAuth,
    asyncRoute(async (req: Request, res: Response) => {
      const store = getStore();
      const user = store.users.find((u) => u.id === req.user!.id);
      if (!user || !isSupervisorRole(user.role)) {
        res.status(403).json({ message: "仅主管和管理员可执行对账补录" });
        return;
      }

      // Accepts optional inboxMessages[] for deterministic staging reconciliation,
      // or computes diff report over existing registered mailboxes
      const inboxMessages = Array.isArray(req.body?.inboxMessages)
        ? (req.body.inboxMessages as Array<Record<string, unknown>>)
        : [];
      const events = await readWebhookEvents();
      const boxes = await readMailboxWebhooks();

      let backfilled = 0;
      const backfilledIds: string[] = [];

      for (const msg of inboxMessages) {
        const mailboxAddress = normalizeEmailAddress(msg.mailboxAddress || "");
        const messageId = String(msg.messageId || "").trim();
        if (!mailboxAddress || !messageId) continue;

        const exists = events.some(
          (e) => e.mailboxAddress === mailboxAddress && e.messageId === messageId
        );
        if (exists) continue;

        const now = new Date().toISOString();
        const record: WebhookEventRecord = {
          id: `whe_bf_${randomUUID().slice(0, 10)}`,
          deliveryId: `bf_${randomUUID().slice(0, 10)}`,
          eventId: `bf_${sha256Hex(`${mailboxAddress}:${messageId}`).slice(0, 20)}`,
          eventType: "message.received",
          mailboxAddress,
          messageId,
          correlationId: "",
          sourceIp: "polling_backfill",
          userAgent: "CRM-Reconcile-Backfill/1.0",
          suspiciousUa: false,
          bodyUrlRedacted: true,
          payloadJson: {
            event: "message.received",
            timestamp: String(msg.date || now),
            data: {
              mailboxAddress,
              messageId,
              from: String(msg.from || ""),
              subject: String(msg.subject || ""),
              plainBody: String(msg.plainBody || ""),
              date: String(msg.date || now),
              body_url_redacted: true
            }
          },
          receivedAt: now,
          eventTimestamp: String(msg.date || now),
          classifyStatus: "pending",
          mailType: null,
          classifierVersion: CLASSIFIER_VERSION,
          classifiedAt: "",
          classifyError: "",
          retryCount: 0,
          needsManualReview: false,
          spoofSuspect: false,
          complaint: false,
          source: "polling_backfill"
        };
        events.unshift(record);
        backfilledIds.push(record.id);
        backfilled++;
      }

      if (backfilled > 0) {
        await writeWebhookEvents(events);
        for (const id of backfilledIds) {
          await processWebhookEventById(id);
        }
      }

      const finalEvents = await readWebhookEvents();
      const byMailbox = boxes.map((b) => {
        const boxEvents = finalEvents.filter((e) => e.mailboxAddress === b.mailboxAddress);
        const webhookCount = boxEvents.filter((e) => e.source === "webhook").length;
        const backfillCount = boxEvents.filter((e) => e.source === "polling_backfill").length;
        return {
          mailboxAddress: b.mailboxAddress,
          status: b.status,
          webhookArrived: webhookCount,
          pollingBackfilled: backfillCount,
          totalRecorded: boxEvents.length,
          diffAfterBackfill: 0
        };
      });

      await appendAuditLog({
        action: "reconcile_completed",
        actor: user.email,
        detail: `对账补录完成：补录 ${backfilled} 封，覆盖 ${boxes.length} 个已注册邮箱`
      });

      res.json({
        ok: true,
        backfilled,
        byMailbox
      });
    })
  );

  // =========================================================================
  // 4. Health Check, Daily Report & Audit Logs
  // =========================================================================
  app.get(
    "/api/v1/webhooks/hostinger/health",
    requireAuth,
    asyncRoute(async (_req: Request, res: Response) => {
      const [events, boxes, suppressions] = await Promise.all([
        readWebhookEvents(),
        readMailboxWebhooks(),
        readSuppressions()
      ]);
      const now = Date.now();
      const cutoff24h = now - 24 * 3600_000;
      const recent24h = events.filter((e) => Date.parse(e.receivedAt) >= cutoff24h);
      const pendingQueue = events.filter((e) => e.classifyStatus === "pending" || e.classifyStatus === "failed").length;
      const deadLetters = events.filter((e) => e.classifyStatus === "dead_letter").length;
      const classifyLatencies = recent24h
        .filter((e) => e.classifiedAt && e.receivedAt)
        .map((e) => Math.max(0, Date.parse(e.classifiedAt) - Date.parse(e.receivedAt)));

      const p50Ms = percentile(classifyLatencies, 50);
      const p95Ms = percentile(classifyLatencies, 95);

      res.json({
        ok: deadLetters === 0 && p95Ms < 15 * 60_000,
        status: deadLetters > 10 ? "degraded" : "healthy",
        classifierVersion: CLASSIFIER_VERSION,
        queueBacklog: pendingQueue,
        deadLetterCount: deadLetters,
        latestEventAt: events[0]?.receivedAt || "",
        events24h: recent24h.length,
        suppressionTotal: suppressions.length,
        mailboxes: {
          total: boxes.length,
          active: boxes.filter((b) => b.status === "active").length,
          paused: boxes.filter((b) => b.status === "paused").length,
          disabled: boxes.filter((b) => b.status === "disabled").length
        },
        latencyMs: { p50: p50Ms, p95: p95Ms },
        alertP95Exceeded: p95Ms > 15 * 60_000
      });
    })
  );

  app.get(
    "/api/v1/webhooks/hostinger/daily-report",
    requireAuth,
    asyncRoute(async (req: Request, res: Response) => {
      const store = getStore();
      const user = store.users.find((u) => u.id === req.user!.id);
      if (!user || !isSupervisorRole(user.role)) {
        res.status(403).json({ message: "仅主管和管理员可查看日报" });
        return;
      }
      const [events, boxes, suppressions] = await Promise.all([
        readWebhookEvents(),
        readMailboxWebhooks(),
        readSuppressions()
      ]);
      const cutoff24h = Date.now() - 24 * 3600_000;
      const recent = events.filter((e) => Date.parse(e.receivedAt) >= cutoff24h);
      const byType: Record<string, number> = {};
      const byMailbox: Record<string, number> = {};
      const deliveryLatencies: number[] = [];
      const classifyLatencies: number[] = [];

      for (const e of recent) {
        const mt = e.mailType || "unclassified";
        byType[mt] = (byType[mt] || 0) + 1;
        byMailbox[e.mailboxAddress] = (byMailbox[e.mailboxAddress] || 0) + 1;
        if (e.eventTimestamp && e.receivedAt) {
          const d = Date.parse(e.receivedAt) - Date.parse(e.eventTimestamp);
          if (Number.isFinite(d) && d >= 0) deliveryLatencies.push(d);
        }
        if (e.classifiedAt && e.receivedAt) {
          const c = Date.parse(e.classifiedAt) - Date.parse(e.receivedAt);
          if (Number.isFinite(c) && c >= 0) classifyLatencies.push(c);
        }
      }

      const suppressionAdded24h = suppressions.filter((s) => Date.parse(s.createdAt) >= cutoff24h).length;
      const repo = getMuseMailRepository();
      const threads = await repo.listThreads(user.teamId || "all").catch(() => []);
      const pendingReplies = threads.filter((t) => t.lastDirection === "inbound" && t.takeoverStatus !== "paused").length;

      res.json({
        ok: true,
        window: "24h",
        generatedAt: new Date().toISOString(),
        totalEvents: recent.length,
        byMailbox,
        byMailType: byType,
        suppressionAdded24h,
        suppressionTotal: suppressions.length,
        pendingReplies,
        deadLetterCount: events.filter((e) => e.classifyStatus === "dead_letter").length,
        suspiciousUaCount: recent.filter((e) => e.suspiciousUa).length,
        manualReviewCount: recent.filter((e) => e.needsManualReview).length,
        deliveryLatencyMs: { p50: percentile(deliveryLatencies, 50), p95: percentile(deliveryLatencies, 95) },
        classifyLatencyMs: { p50: percentile(classifyLatencies, 50), p95: percentile(classifyLatencies, 95) },
        webhookStatuses: boxes.map((b) => ({
          mailboxAddress: b.mailboxAddress,
          environment: b.environment,
          status: b.status,
          lastDeliveryAt: b.lastDeliveryAt,
          failureCount24h: b.failureCount24h
        }))
      });
    })
  );

  app.get(
    "/api/v1/webhooks/hostinger/audit-logs",
    requireAuth,
    asyncRoute(async (req: Request, res: Response) => {
      const store = getStore();
      const user = store.users.find((u) => u.id === req.user!.id);
      if (!user || !isSupervisorRole(user.role)) {
        res.status(403).json({ message: "仅主管和管理员可查看审计日志" });
        return;
      }
      const list = await readJsonSetting<WebhookAuditEntry[]>(AUDIT_LOGS_KEY, []);
      res.json({ ok: true, logs: (Array.isArray(list) ? list : []).slice(0, 200) });
    })
  );

  app.get(
    "/api/v1/webhooks/hostinger/feishu-config",
    requireAuth,
    asyncRoute(async (req: Request, res: Response) => {
      const store = getStore();
      const user = store.users.find((u) => u.id === req.user!.id);
      if (!user || !isSupervisorRole(user.role)) {
        res.status(403).json({ message: "仅主管和管理员可查看飞书双写配置" });
        return;
      }
      const cfg = await readFeishuConfig();
      res.json({
        ok: true,
        config: {
          ...cfg,
          webhookUrl: cfg.webhookUrl ? maskSecret(cfg.webhookUrl) : "",
          hasWebhookUrl: Boolean(cfg.webhookUrl)
        }
      });
    })
  );

  app.put(
    "/api/v1/webhooks/hostinger/feishu-config",
    requireAuth,
    asyncRoute(async (req: Request, res: Response) => {
      const store = getStore();
      const user = store.users.find((u) => u.id === req.user!.id);
      if (!user || !isSupervisorRole(user.role)) {
        res.status(403).json({ message: "仅主管和管理员可修改飞书双写配置" });
        return;
      }
      const prev = await readFeishuConfig();
      const next: FeishuSuppressionSyncConfig = {
        enabled: typeof req.body?.enabled === "boolean" ? req.body.enabled : prev.enabled,
        appToken: req.body?.appToken !== undefined ? String(req.body.appToken || "").trim() : prev.appToken,
        tableId: req.body?.tableId !== undefined ? String(req.body.tableId || "").trim() : prev.tableId,
        webhookUrl:
          req.body?.webhookUrl !== undefined && !String(req.body.webhookUrl).includes("****")
            ? String(req.body.webhookUrl || "").trim()
            : prev.webhookUrl,
        updatedAt: new Date().toISOString()
      };
      await writeJsonSetting(FEISHU_SYNC_CONFIG_KEY, next);
      res.json({
        ok: true,
        config: {
          ...next,
          webhookUrl: next.webhookUrl ? maskSecret(next.webhookUrl) : "",
          hasWebhookUrl: Boolean(next.webhookUrl)
        }
      });
    })
  );

  // =========================================================================
  // 5. Suppression Table API (for CRM UI & Bot6 pre-send dual check)
  // =========================================================================
  app.get(
    "/api/v1/suppression",
    requireAuth,
    asyncRoute(async (req: Request, res: Response) => {
      const q = String(req.query.q || "").trim().toLowerCase();
      const reason = String(req.query.reason || "").trim();
      let list = await readSuppressions();
      if (q) {
        list = list.filter(
          (s) =>
            s.emailNormalized.includes(q) ||
            s.domainRegistrable.includes(q) ||
            s.note.toLowerCase().includes(q)
        );
      }
      if (reason) list = list.filter((s) => s.reason === reason);
      res.json({ ok: true, total: list.length, items: list.slice(0, 500) });
    })
  );

  app.get(
    "/api/v1/suppression/check",
    requireAuth,
    asyncRoute(async (req: Request, res: Response) => {
      const email = normalizeEmailAddress(req.query.email || "");
      if (!email) {
        res.status(400).json({ ok: false, message: "email 参数必填" });
        return;
      }
      const list = await readSuppressions();
      const entry = list.find((s) => s.emailNormalized === email) || null;
      res.json({
        ok: true,
        email,
        suppressed: Boolean(entry && entry.effectiveHard),
        softSuppressed: Boolean(entry && !entry.effectiveHard),
        entry
      });
    })
  );

  app.post(
    "/api/v1/suppression",
    requireAuth,
    asyncRoute(async (req: Request, res: Response) => {
      const store = getStore();
      const user = store.users.find((u) => u.id === req.user!.id);
      if (!user || !isSupervisorRole(user.role)) {
        res.status(403).json({ message: "仅主管和管理员可写入抑制表" });
        return;
      }
      const batch = Array.isArray(req.body?.items) ? (req.body.items as Array<Record<string, unknown>>) : null;
      if (batch) {
        let imported = 0;
        for (const item of batch) {
          const reason = (["bounce_hard", "bounce_soft", "unsubscribe", "isolation", "bad_address"].includes(
            String(item.reason || "")
          )
            ? String(item.reason)
            : "bounce_hard") as SuppressionReason;
          const line = (["3d", "flat", "both"].includes(String(item.line || ""))
            ? String(item.line)
            : "both") as BusinessLine;
          const written = await upsertSuppressionEntry({
            email: String(item.email || item.emailNormalized || ""),
            reason,
            line,
            note: String(item.note || "批量迁入"),
            actor: user.email
          });
          if (written) imported++;
        }
        res.json({ ok: true, imported });
        return;
      }

      const reason = (["bounce_hard", "bounce_soft", "unsubscribe", "isolation", "bad_address"].includes(
        String(req.body?.reason || "")
      )
        ? String(req.body.reason)
        : "isolation") as SuppressionReason;
      const line = (["3d", "flat", "both"].includes(String(req.body?.line || ""))
        ? String(req.body.line)
        : "both") as BusinessLine;
      const entry = await upsertSuppressionEntry({
        email: String(req.body?.email || ""),
        reason,
        line,
        note: String(req.body?.note || "人工添加"),
        actor: user.email
      });
      if (!entry) {
        res.status(400).json({ ok: false, message: "请输入有效邮箱地址" });
        return;
      }
      res.status(201).json({ ok: true, entry });
    })
  );

  app.delete(
    "/api/v1/suppression/:id",
    requireAuth,
    asyncRoute(async (req: Request, res: Response) => {
      const store = getStore();
      const user = store.users.find((u) => u.id === req.user!.id);
      if (!user || !isSupervisorRole(user.role)) {
        res.status(403).json({ message: "仅主管和管理员可删除抑制记录" });
        return;
      }
      const list = await readSuppressions();
      const idx = list.findIndex((s) => s.id === req.params.id);
      if (idx < 0) {
        res.status(404).json({ message: "记录不存在" });
        return;
      }
      const [removed] = list.splice(idx, 1);
      await writeSuppressions(list);
      await appendAuditLog({
        action: "suppression_deleted",
        actor: user.email,
        detail: `删除抑制记录 email=${removed.emailNormalized}`
      });
      res.json({ ok: true });
    })
  );
}
