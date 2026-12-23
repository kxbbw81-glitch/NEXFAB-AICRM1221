// === CUSTOM: Native Node.js Hostinger Mail REST API Engine (24/7 Server-Side Sync & Instant Send) ===
// Equivalent to https://github.com/hostinger/mail-api-python-sdk without requiring Python on the server.
import { randomUUID } from "node:crypto";
import { readJsonSetting, writeJsonSetting } from "./json-settings.js";

const HOSTINGER_API_BASE = "https://api.mail.hostinger.com";
const HOSTINGER_ENGINE_KEY = "custom_hostinger_mail_engine_v1";

const NOISE_SENDER_RE =
  /^(mailer-daemon|postmaster|no-?reply|noreply|bounce|bounces|auto-?reply|notifications?|donotreply|daemon|hostinger|billing|security|support@hostinger)@/i;

export interface HostingerDiscoveredMailbox {
  resourceId: string;
  address: string;
}

export interface HostingerTokenEntry {
  id: string;
  label: string;
  apiToken: string;
  enabled: boolean;
  mailboxes: HostingerDiscoveredMailbox[];
  lastSyncAt: string;
  lastError: string;
  totalSynced: number;
  updatedAt: string;
}

export interface HostingerEngineConfig {
  enabled: boolean;
  intervalMinutes: number;
  syncDays: number;
  tokens: HostingerTokenEntry[];
  lastRunAt: string;
  lastRunSummary: string;
  updatedAt: string;
}

export interface HostingerPublicTokenView {
  id: string;
  label: string;
  tokenMasked: string;
  hasToken: boolean;
  enabled: boolean;
  mailboxes: HostingerDiscoveredMailbox[];
  lastSyncAt: string;
  lastError: string;
  totalSynced: number;
  updatedAt: string;
}

export interface HostingerIngestPayload {
  mailbox: string;
  direction: "inbound" | "outbound_muse" | "outbound_human";
  externalMessageId: string;
  customerEmail: string;
  customerName: string;
  fromEmail: string;
  fromName: string;
  toEmail: string;
  subject: string;
  bodyText: string;
  museRuleName: string;
  sentAt: string;
}

function maskToken(token: string): string {
  const t = token.trim();
  if (!t) return "";
  if (t.length <= 10) return "****";
  return `${t.slice(0, 6)}****${t.slice(-4)}`;
}

function parseAddr(raw: unknown): { email: string; name: string } {
  if (!raw) return { email: "", name: "" };
  if (typeof raw === "string") {
    const m = raw.match(/^(.*?)<([^>]+)>$/);
    if (m) return { name: m[1].replace(/["']/g, "").trim(), email: m[2].trim().toLowerCase() };
    return { name: "", email: raw.trim().toLowerCase() };
  }
  if (Array.isArray(raw)) {
    return raw.length ? parseAddr(raw[0]) : { email: "", name: "" };
  }
  if (typeof raw === "object") {
    const o = raw as Record<string, unknown>;
    const email = String(o.address || o.email || "").trim().toLowerCase();
    const name = String(o.name || o.displayName || "").trim();
    return { email, name };
  }
  return { email: "", name: "" };
}

async function hostingerFetch<T = unknown>(
  apiToken: string,
  endpointPath: string,
  init: RequestInit = {}
): Promise<T> {
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), 20_000);
  try {
    const res = await fetch(`${HOSTINGER_API_BASE}${endpointPath}`, {
      ...init,
      signal: ac.signal,
      headers: {
        Authorization: `Bearer ${apiToken}`,
        Accept: "application/json",
        ...(init.body ? { "Content-Type": "application/json" } : {}),
        ...(init.headers || {})
      }
    });
    const text = await res.text();
    let json: unknown = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      json = { raw: text };
    }
    if (!res.ok) {
      const msg = (json as Record<string, unknown>)?.message || `Hostinger API HTTP ${res.status}`;
      throw new Error(String(msg));
    }
    return json as T;
  } finally {
    clearTimeout(timer);
  }
}

export async function discoverHostingerMailboxes(apiToken: string): Promise<HostingerDiscoveredMailbox[]> {
  const res = await hostingerFetch<{ data?: { mailboxes?: Array<{ resourceId?: string; address?: string }> } }>(
    apiToken,
    "/api/v1/me"
  );
  const rawList = res?.data?.mailboxes || [];
  return rawList
    .map((m) => ({
      resourceId: String(m.resourceId || "").trim(),
      address: String(m.address || "").trim().toLowerCase()
    }))
    .filter((m) => m.resourceId && m.address.includes("@"));
}

export async function getOrInitHostingerEngineConfig(): Promise<HostingerEngineConfig> {
  const stored = await readJsonSetting<HostingerEngineConfig | null>(HOSTINGER_ENGINE_KEY, null);
  const base: HostingerEngineConfig = stored && Array.isArray(stored.tokens)
    ? {
      enabled: stored.enabled !== false,
      intervalMinutes: Math.max(1, Number(stored.intervalMinutes || 3)),
      syncDays: Math.max(1, Math.min(30, Number(stored.syncDays || 3))),
      tokens: stored.tokens,
      lastRunAt: stored.lastRunAt || "",
      lastRunSummary: stored.lastRunSummary || "",
      updatedAt: stored.updatedAt || new Date().toISOString()
    }
    : {
      enabled: true,
      intervalMinutes: 3,
      syncDays: 3,
      tokens: [],
      lastRunAt: "",
      lastRunSummary: "",
      updatedAt: new Date().toISOString()
    };

  // 自动合并服务器环境变量 HOSTINGER_MAIL_API_TOKENS（逗号分隔）或 HOSTINGER_MAIL_API_TOKEN
  const envTokensRaw = [
    process.env.HOSTINGER_MAIL_API_TOKENS || "",
    process.env.HOSTINGER_MAIL_API_TOKEN || ""
  ].join(",");
  const envList = [...new Set(envTokensRaw.split(/[\s,;]+/).map((s) => s.trim()).filter(Boolean))];
  if (envList.length) {
    const existingTokens = new Set(base.tokens.map((t) => t.apiToken));
    for (let i = 0; i < envList.length; i++) {
      if (!existingTokens.has(envList[i])) {
        base.tokens.push({
          id: `htok_env_${i + 1}`,
          label: `服务器环境变量 Token #${i + 1}`,
          apiToken: envList[i],
          enabled: true,
          mailboxes: [],
          lastSyncAt: "",
          lastError: "",
          totalSynced: 0,
          updatedAt: new Date().toISOString()
        });
      }
    }
  }
  return base;
}

export async function saveHostingerEngineConfig(cfg: HostingerEngineConfig): Promise<void> {
  const persistable: HostingerEngineConfig = {
    ...cfg,
    tokens: cfg.tokens.filter((t) => !t.id.startsWith("htok_env_")),
    updatedAt: new Date().toISOString()
  };
  await writeJsonSetting(HOSTINGER_ENGINE_KEY, persistable);
}

export function toPublicEngineView(cfg: HostingerEngineConfig) {
  const tokens: HostingerPublicTokenView[] = cfg.tokens.map((t) => ({
    id: t.id,
    label: t.label,
    tokenMasked: maskToken(t.apiToken),
    hasToken: Boolean(t.apiToken),
    enabled: t.enabled,
    mailboxes: t.mailboxes || [],
    lastSyncAt: t.lastSyncAt || "",
    lastError: t.lastError || "",
    totalSynced: t.totalSynced || 0,
    updatedAt: t.updatedAt || ""
  }));
  const allMailboxes = tokens.flatMap((t) => (t.enabled ? t.mailboxes : []));
  return {
    enabled: cfg.enabled,
    intervalMinutes: cfg.intervalMinutes,
    syncDays: cfg.syncDays,
    lastRunAt: cfg.lastRunAt,
    lastRunSummary: cfg.lastRunSummary,
    activeTokenCount: tokens.filter((t) => t.enabled && t.hasToken).length,
    discoveredMailboxCount: allMailboxes.length,
    tokens
  };
}

export async function addOrUpdateHostingerToken(params: {
  id?: string;
  label: string;
  apiToken: string;
  enabled?: boolean;
}): Promise<{ config: HostingerEngineConfig; entry: HostingerTokenEntry }> {
  const token = params.apiToken.trim();
  const mailboxes = await discoverHostingerMailboxes(token);
  const cfg = await getOrInitHostingerEngineConfig();
  const now = new Date().toISOString();

  if (params.id) {
    const idx = cfg.tokens.findIndex((t) => t.id === params.id);
    if (idx >= 0) {
      cfg.tokens[idx] = {
        ...cfg.tokens[idx],
        label: params.label.trim() || cfg.tokens[idx].label,
        apiToken: token || cfg.tokens[idx].apiToken,
        enabled: params.enabled !== undefined ? params.enabled : cfg.tokens[idx].enabled,
        mailboxes,
        lastError: "",
        updatedAt: now
      };
      await saveHostingerEngineConfig(cfg);
      return { config: cfg, entry: cfg.tokens[idx] };
    }
  }

  const entry: HostingerTokenEntry = {
    id: `htok_${randomUUID().slice(0, 10)}`,
    label: params.label.trim() || (mailboxes[0] ? `Hostinger (${mailboxes[0].address.split("@")[1]})` : "Hostinger 邮局通道"),
    apiToken: token,
    enabled: params.enabled !== false,
    mailboxes,
    lastSyncAt: "",
    lastError: "",
    totalSynced: 0,
    updatedAt: now
  };
  cfg.tokens.push(entry);
  await saveHostingerEngineConfig(cfg);
  return { config: cfg, entry };
}

export async function sendViaHostingerApi(params: {
  mailbox: string;
  toEmail: string;
  ccEmails?: string[];
  subject: string;
  bodyText: string;
}): Promise<{ ok: boolean; attempted: boolean; error?: string }> {
  const targetBox = params.mailbox.trim().toLowerCase();
  if (!targetBox) return { ok: false, attempted: false, error: "缺少发件邮箱" };

  const cfg = await getOrInitHostingerEngineConfig();
  const activeTokens = cfg.tokens.filter((t) => t.enabled && t.apiToken);
  if (!activeTokens.length) return { ok: false, attempted: false };

  let matchedToken: HostingerTokenEntry | null = null;
  let matchedRid = "";
  for (const t of activeTokens) {
    if (!t.mailboxes || !t.mailboxes.length) {
      try {
        t.mailboxes = await discoverHostingerMailboxes(t.apiToken);
        await saveHostingerEngineConfig(cfg).catch(() => undefined);
      } catch {
        continue;
      }
    }
    const found = t.mailboxes.find((m) => m.address.toLowerCase() === targetBox);
    if (found) {
      matchedToken = t;
      matchedRid = found.resourceId;
      break;
    }
  }

  if (!matchedToken || !matchedRid) {
    return { ok: false, attempted: false };
  }

  try {
    const body: Record<string, unknown> = {
      to: [params.toEmail.trim()],
      subject: params.subject,
      text: params.bodyText
    };
    if (params.ccEmails && params.ccEmails.length) {
      body.cc = params.ccEmails;
    }
    await hostingerFetch(matchedToken.apiToken, `/api/v1/mailboxes/${encodeURIComponent(matchedRid)}/send`, {
      method: "POST",
      body: JSON.stringify(body)
    });
    return { ok: true, attempted: true };
  } catch (err) {
    return {
      ok: false,
      attempted: true,
      error: err instanceof Error ? err.message : String(err)
    };
  }
}

let engineSyncInFlight = false;
let engineSchedulerStarted = false;

export function isHostingerSyncInFlight(): boolean {
  return engineSyncInFlight;
}

export async function runHostingerMailSyncOnce(params: {
  days?: number;
  ingest: (ev: HostingerIngestPayload) => Promise<{ duplicated?: boolean; threadId?: string }>;
  onHeartbeat?: (iso: string) => void;
}): Promise<{ ok: boolean; syncedCount: number; mailboxCount: number; summary: string }> {
  if (engineSyncInFlight) {
    return { ok: true, syncedCount: 0, mailboxCount: 0, summary: "同步任务正在执行中" };
  }
  const cfg = await getOrInitHostingerEngineConfig();
  const activeTokens = cfg.tokens.filter((t) => t.enabled && t.apiToken);
  if (!activeTokens.length) {
    return { ok: false, syncedCount: 0, mailboxCount: 0, summary: "尚未配置 Hostinger Mail API Token" };
  }

  engineSyncInFlight = true;
  const days = Math.max(1, Math.min(30, Number(params.days || cfg.syncDays || 3)));
  const cutoffMs = Date.now() - days * 86400_000;
  let totalSynced = 0;
  let totalMailboxes = 0;
  const errors: string[] = [];

  try {
    for (const tokenEntry of activeTokens) {
      let tokenSynced = 0;
      try {
        const mailboxes = await discoverHostingerMailboxes(tokenEntry.apiToken);
        tokenEntry.mailboxes = mailboxes;
        totalMailboxes += mailboxes.length;

        const ownEmails = new Set(mailboxes.map((m) => m.address.toLowerCase()));

        for (const mb of mailboxes) {
          const foldersRes = await hostingerFetch<{ data?: Array<{ path?: string }> }>(
            tokenEntry.apiToken,
            `/api/v1/mailboxes/${encodeURIComponent(mb.resourceId)}/folders`
          ).catch(() => ({ data: [{ path: "INBOX" }, { path: "INBOX.Sent" }] }));

          const folderPaths = (foldersRes.data || []).map((f) => String(f.path || "")).filter(Boolean);
          const inboxFolder = folderPaths.find((p) => p.toUpperCase() === "INBOX") || "INBOX";
          const sentFolder = folderPaths.find((p) => /sent/i.test(p)) || "INBOX.Sent";

          const customerSet = new Set<string>();

          // 1) 拉取 INBOX 收件
          const inboxRes = await hostingerFetch<{
            data?: Array<{
              uid: number;
              date?: string;
              subject?: string;
              from?: unknown;
              to?: unknown;
              messageId?: string;
            }>;
          }>(
            tokenEntry.apiToken,
            `/api/v1/mailboxes/${encodeURIComponent(mb.resourceId)}/folders/${encodeURIComponent(inboxFolder)}/messages?per_page=40`
          ).catch(() => ({ data: [] }));

          for (const msg of inboxRes.data || []) {
            const msgTs = msg.date ? Date.parse(msg.date) : Date.now();
            if (!Number.isNaN(msgTs) && msgTs < cutoffMs) continue;
            const from = parseAddr(msg.from);
            if (!from.email || ownEmails.has(from.email) || NOISE_SENDER_RE.test(from.email)) continue;
            customerSet.add(from.email);

            const extId = `hostinger:${mb.address}:${inboxFolder}:${msg.uid}`;
            const textRes = await hostingerFetch<{ data?: { text?: string } }>(
              tokenEntry.apiToken,
              `/api/v1/mailboxes/${encodeURIComponent(mb.resourceId)}/folders/${encodeURIComponent(inboxFolder)}/messages/${msg.uid}/text`
            ).catch(() => ({ data: { text: "" } }));

            const res = await params.ingest({
              mailbox: mb.address,
              direction: "inbound",
              externalMessageId: extId,
              customerEmail: from.email,
              customerName: from.name || from.email.split("@")[0],
              fromEmail: from.email,
              fromName: from.name,
              toEmail: mb.address,
              subject: String(msg.subject || "(无主题)"),
              bodyText: String(textRes?.data?.text || "").trim(),
              museRuleName: "",
              sentAt: msg.date || new Date().toISOString()
            }).catch(() => ({ duplicated: true }));
            if (!res.duplicated) {
              tokenSynced++;
              totalSynced++;
            }
          }

          // 2) 拉取 Sent 发件（只同步发给活跃客户或近期外发）
          const sentRes = await hostingerFetch<{
            data?: Array<{
              uid: number;
              date?: string;
              subject?: string;
              from?: unknown;
              to?: unknown;
              messageId?: string;
            }>;
          }>(
            tokenEntry.apiToken,
            `/api/v1/mailboxes/${encodeURIComponent(mb.resourceId)}/folders/${encodeURIComponent(sentFolder)}/messages?per_page=30`
          ).catch(() => ({ data: [] }));

          for (const msg of sentRes.data || []) {
            const msgTs = msg.date ? Date.parse(msg.date) : Date.now();
            if (!Number.isNaN(msgTs) && msgTs < cutoffMs) continue;
            const to = parseAddr(msg.to);
            if (!to.email || ownEmails.has(to.email) || NOISE_SENDER_RE.test(to.email)) continue;
            if (!customerSet.has(to.email)) continue;

            const extId = `hostinger:${mb.address}:${sentFolder}:${msg.uid}`;
            const textRes = await hostingerFetch<{ data?: { text?: string } }>(
              tokenEntry.apiToken,
              `/api/v1/mailboxes/${encodeURIComponent(mb.resourceId)}/folders/${encodeURIComponent(sentFolder)}/messages/${msg.uid}/text`
            ).catch(() => ({ data: { text: "" } }));

            const res = await params.ingest({
              mailbox: mb.address,
              direction: "outbound_muse",
              externalMessageId: extId,
              customerEmail: to.email,
              customerName: to.name || to.email.split("@")[0],
              fromEmail: mb.address,
              fromName: mb.address.split("@")[0],
              toEmail: to.email,
              subject: String(msg.subject || "(无主题)"),
              bodyText: String(textRes?.data?.text || "").trim(),
              museRuleName: `Hostinger 云端已发送同步 (${mb.address})`,
              sentAt: msg.date || new Date().toISOString()
            }).catch(() => ({ duplicated: true }));
            if (!res.duplicated) {
              tokenSynced++;
              totalSynced++;
            }
          }
        }

        tokenEntry.lastSyncAt = new Date().toISOString();
        tokenEntry.lastError = "";
        tokenEntry.totalSynced = (tokenEntry.totalSynced || 0) + tokenSynced;
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        tokenEntry.lastError = msg;
        errors.push(`${tokenEntry.label}: ${msg}`);
      }
    }

    const nowIso = new Date().toISOString();
    cfg.lastRunAt = nowIso;
    cfg.lastRunSummary = errors.length
      ? `同步 ${totalMailboxes} 个邮箱，新增 ${totalSynced} 封，部分异常：${errors.join("; ")}`
      : `已同步 ${totalMailboxes} 个 Hostinger 邮箱（近 ${days} 天），新增 ${totalSynced} 封邮件`;
    await saveHostingerEngineConfig(cfg).catch(() => undefined);
    params.onHeartbeat?.(nowIso);
    return { ok: true, syncedCount: totalSynced, mailboxCount: totalMailboxes, summary: cfg.lastRunSummary };
  } finally {
    engineSyncInFlight = false;
  }
}

export function startHostingerMailScheduler(params: {
  ingest: (ev: HostingerIngestPayload) => Promise<{ duplicated?: boolean; threadId?: string }>;
  onHeartbeat: (iso: string) => void;
}) {
  if (engineSchedulerStarted) return;
  engineSchedulerStarted = true;

  const tick = async () => {
    try {
      const cfg = await getOrInitHostingerEngineConfig();
      if (!cfg.enabled) return;
      const hasToken = cfg.tokens.some((t) => t.enabled && t.apiToken);
      if (!hasToken) return;
      await runHostingerMailSyncOnce({
        days: cfg.syncDays || 3,
        ingest: params.ingest,
        onHeartbeat: params.onHeartbeat
      });
    } catch {
      // ignore transient network errors
    }
  };

  // 启动 25 秒后首轮检查，之后每 3 分钟增量同步一次
  setTimeout(() => { void tick(); }, 25_000);
  setInterval(() => { void tick(); }, 180_000);
}
