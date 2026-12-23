// === CUSTOM: Muse Mail MySQL Schema & Repository (with Memory Fallback) ===
import type mysql from "mysql2/promise";
import type {
  MuseIntentGrade,
  MuseMailDirection,
  MuseMailMessage,
  MuseMailThread,
  MuseTakeoverStatus,
  MuseThreadAiAnalysis
} from "../types.js";
import { mysqlDate } from "./sync/provider.js";
import { parseJsonObjectSafe } from "./quick-quote.js";

async function queryRows<T = Record<string, any>>(
  pool: mysql.Pool,
  sql: string,
  params: unknown[] = []
): Promise<T[]> {
  const [result] = await pool.query<mysql.RowDataPacket[]>(sql, params);
  return result as unknown as T[];
}

export async function ensureMuseMailSchema(pool: mysql.Pool): Promise<void> {
  await pool.query(`CREATE TABLE IF NOT EXISTS muse_mail_threads (
    id VARCHAR(64) PRIMARY KEY,
    team_id VARCHAR(64) NOT NULL DEFAULT 'team_export',
    mailbox VARCHAR(160) NOT NULL DEFAULT '',
    customer_email VARCHAR(160) NOT NULL,
    customer_domain VARCHAR(120) NOT NULL DEFAULT '',
    customer_name VARCHAR(120) NOT NULL DEFAULT '',
    company VARCHAR(200) NOT NULL DEFAULT '',
    country VARCHAR(80) NOT NULL DEFAULT '',
    customer_id VARCHAR(64) NOT NULL DEFAULT '',
    lead_id VARCHAR(64) NOT NULL DEFAULT '',
    owner_id VARCHAR(64) NOT NULL DEFAULT '',
    owner_name VARCHAR(100) NOT NULL DEFAULT '',
    takeover_status VARCHAR(24) NOT NULL DEFAULT 'ai_active',
    takeover_by VARCHAR(100) NOT NULL DEFAULT '',
    takeover_at DATETIME(3) NULL,
    takeover_reason VARCHAR(500) NOT NULL DEFAULT '',
    subject_latest VARCHAR(300) NOT NULL DEFAULT '',
    snippet_latest VARCHAR(500) NOT NULL DEFAULT '',
    last_direction VARCHAR(24) NOT NULL DEFAULT 'inbound',
    last_message_at DATETIME(3) NOT NULL,
    message_count INT NOT NULL DEFAULT 0,
    inbound_count INT NOT NULL DEFAULT 0,
    muse_reply_count INT NOT NULL DEFAULT 0,
    human_reply_count INT NOT NULL DEFAULT 0,
    unread_count INT NOT NULL DEFAULT 0,
    intent_grade VARCHAR(8) NOT NULL DEFAULT '',
    stage_label VARCHAR(80) NOT NULL DEFAULT '',
    ai_analysis_json JSON NULL,
    ai_analyzed_at DATETIME(3) NULL,
    created_at DATETIME(3) NOT NULL,
    updated_at DATETIME(3) NOT NULL,
    INDEX idx_muse_thread_team_last(team_id, last_message_at),
    INDEX idx_muse_thread_customer_email(team_id, customer_email),
    INDEX idx_muse_thread_mailbox(team_id, mailbox),
    INDEX idx_muse_thread_owner(owner_id)
  )`);

  await pool.query(`CREATE TABLE IF NOT EXISTS muse_mail_messages (
    id VARCHAR(64) PRIMARY KEY,
    thread_id VARCHAR(64) NOT NULL,
    team_id VARCHAR(64) NOT NULL DEFAULT 'team_export',
    mailbox VARCHAR(160) NOT NULL DEFAULT '',
    external_message_id VARCHAR(200) NOT NULL DEFAULT '',
    external_thread_id VARCHAR(200) NOT NULL DEFAULT '',
    direction VARCHAR(24) NOT NULL DEFAULT 'inbound',
    from_email VARCHAR(160) NOT NULL DEFAULT '',
    from_name VARCHAR(120) NOT NULL DEFAULT '',
    to_email VARCHAR(160) NOT NULL DEFAULT '',
    cc_emails_json JSON NULL,
    subject VARCHAR(300) NOT NULL DEFAULT '',
    body_text MEDIUMTEXT,
    body_html MEDIUMTEXT,
    muse_rule_name VARCHAR(200) NOT NULL DEFAULT '',
    muse_decision TEXT,
    muse_raw_meta_json JSON NULL,
    sent_at DATETIME(3) NOT NULL,
    created_at DATETIME(3) NOT NULL,
    INDEX idx_muse_msg_thread_sent(thread_id, sent_at),
    INDEX idx_muse_msg_ext_id(team_id, external_message_id)
  )`);

  await pool.query(`CREATE TABLE IF NOT EXISTS muse_mail_outbox (
    id VARCHAR(64) PRIMARY KEY,
    thread_id VARCHAR(64) NOT NULL,
    team_id VARCHAR(64) NOT NULL DEFAULT 'team_export',
    mailbox VARCHAR(160) NOT NULL,
    to_email VARCHAR(160) NOT NULL,
    cc_emails_json JSON NULL,
    subject VARCHAR(300) NOT NULL DEFAULT '',
    body_text MEDIUMTEXT,
    display_name VARCHAR(120) NOT NULL DEFAULT '',
    status VARCHAR(24) NOT NULL DEFAULT 'pending',
    error_message TEXT,
    created_by VARCHAR(64) NOT NULL DEFAULT '',
    created_by_name VARCHAR(100) NOT NULL DEFAULT '',
    created_at DATETIME(3) NOT NULL,
    sent_at DATETIME(3) NULL,
    INDEX idx_muse_outbox_status(team_id, status, created_at),
    INDEX idx_muse_outbox_thread(thread_id, created_at)
  )`);

  // === CUSTOM: P0-1 Per-mailbox Hostinger reconciliation heartbeat table ===
  await pool.query(`CREATE TABLE IF NOT EXISTS mailbox_sync_status (
    mailbox VARCHAR(160) PRIMARY KEY,
    team_id VARCHAR(64) NOT NULL DEFAULT 'team_export',
    inbox_total INT NOT NULL DEFAULT 0,
    sent_total INT NOT NULL DEFAULT 0,
    inbox_max_uid VARCHAR(64) NOT NULL DEFAULT '',
    sent_max_uid VARCHAR(64) NOT NULL DEFAULT '',
    synced_at DATETIME(3) NOT NULL,
    updated_at DATETIME(3) NOT NULL,
    INDEX idx_mb_sync_team(team_id, synced_at)
  )`);

  // === CUSTOM: P1-4 Sync Events & Dead-Letter Queue ===
  await pool.query(`CREATE TABLE IF NOT EXISTS muse_sync_events (
    id VARCHAR(64) PRIMARY KEY,
    team_id VARCHAR(64) NOT NULL DEFAULT 'team_export',
    external_message_id VARCHAR(200) NOT NULL DEFAULT '',
    mailbox VARCHAR(160) NOT NULL DEFAULT '',
    direction VARCHAR(24) NOT NULL DEFAULT 'inbound',
    customer_email VARCHAR(160) NOT NULL DEFAULT '',
    result VARCHAR(24) NOT NULL DEFAULT 'created',
    error_message TEXT,
    raw_payload_json LONGTEXT,
    duration_ms INT NOT NULL DEFAULT 0,
    received_at DATETIME(3) NOT NULL,
    INDEX idx_sync_ev_team_time(team_id, received_at),
    INDEX idx_sync_ev_result(team_id, result, received_at)
  )`);
}

function iso(value: unknown): string {
  if (!value) return "";
  if (value instanceof Date) return value.toISOString();
  return String(value);
}

function mapThreadRow(row: Record<string, any>): MuseMailThread {
  return {
    id: String(row.id),
    teamId: String(row.team_id || "team_export"),
    mailbox: String(row.mailbox || ""),
    customerEmail: String(row.customer_email || ""),
    customerDomain: String(row.customer_domain || ""),
    customerName: String(row.customer_name || ""),
    company: String(row.company || ""),
    country: String(row.country || ""),
    customerId: String(row.customer_id || ""),
    leadId: String(row.lead_id || ""),
    ownerId: String(row.owner_id || ""),
    ownerName: String(row.owner_name || ""),
    takeoverStatus: (row.takeover_status || "ai_active") as MuseTakeoverStatus,
    takeoverBy: String(row.takeover_by || ""),
    takeoverAt: iso(row.takeover_at),
    takeoverReason: String(row.takeover_reason || ""),
    subjectLatest: String(row.subject_latest || ""),
    snippetLatest: String(row.snippet_latest || ""),
    lastDirection: (row.last_direction || "inbound") as MuseMailDirection,
    lastMessageAt: iso(row.last_message_at) || new Date().toISOString(),
    messageCount: Number(row.message_count ?? 0),
    inboundCount: Number(row.inbound_count ?? 0),
    museReplyCount: Number(row.muse_reply_count ?? 0),
    humanReplyCount: Number(row.human_reply_count ?? 0),
    unreadCount: Number(row.unread_count ?? 0),
    intentGrade: (row.intent_grade || "") as MuseIntentGrade,
    stageLabel: String(row.stage_label || ""),
    aiAnalysis: row.ai_analysis_json
      ? parseJsonObjectSafe<MuseThreadAiAnalysis | null>(row.ai_analysis_json, null)
      : null,
    aiAnalyzedAt: iso(row.ai_analyzed_at),
    createdAt: iso(row.created_at) || new Date().toISOString(),
    updatedAt: iso(row.updated_at) || new Date().toISOString()
  };
}

function mapMessageRow(row: Record<string, any>): MuseMailMessage {
  return {
    id: String(row.id),
    threadId: String(row.thread_id),
    teamId: String(row.team_id || "team_export"),
    mailbox: String(row.mailbox || ""),
    externalMessageId: String(row.external_message_id || ""),
    externalThreadId: String(row.external_thread_id || ""),
    direction: (row.direction || "inbound") as MuseMailDirection,
    fromEmail: String(row.from_email || ""),
    fromName: String(row.from_name || ""),
    toEmail: String(row.to_email || ""),
    ccEmails: parseJsonObjectSafe<string[]>(row.cc_emails_json, []),
    subject: String(row.subject || ""),
    bodyText: String(row.body_text || ""),
    bodyHtml: String(row.body_html || ""),
    museRuleName: String(row.muse_rule_name || ""),
    museDecision: String(row.muse_decision || ""),
    museRawMeta: row.muse_raw_meta_json
      ? parseJsonObjectSafe<Record<string, unknown> | undefined>(row.muse_raw_meta_json, undefined)
      : undefined,
    sentAt: iso(row.sent_at) || new Date().toISOString(),
    createdAt: iso(row.created_at) || new Date().toISOString()
  };
}

export interface MuseMailOutboxItem {
  id: string;
  threadId: string;
  teamId: string;
  mailbox: string;
  toEmail: string;
  ccEmails: string[];
  subject: string;
  bodyText: string;
  displayName: string;
  status: "pending" | "sent" | "failed";
  errorMessage: string;
  createdBy: string;
  createdByName: string;
  createdAt: string;
  sentAt: string;
}

export interface MailboxSyncStatusItem {
  mailbox: string;
  teamId: string;
  inboxTotal: number;
  sentTotal: number;
  inboxMaxUid: string;
  sentMaxUid: string;
  syncedAt: string;
  updatedAt: string;
}

export interface MuseSyncEventItem {
  id: string;
  teamId: string;
  externalMessageId: string;
  mailbox: string;
  direction: string;
  customerEmail: string;
  result: "created" | "duplicate" | "skipped" | "failed" | "replayed";
  errorMessage: string;
  rawPayloadJson: string;
  durationMs: number;
  receivedAt: string;
}

export interface MuseMailRepository {
  listThreads(teamId: string): Promise<MuseMailThread[]>;
  getThreadById(id: string): Promise<MuseMailThread | null>;
  findThreadByCustomerEmail(teamId: string, customerEmail: string, mailbox?: string): Promise<MuseMailThread | null>;
  upsertThread(thread: MuseMailThread): Promise<void>;
  listMessagesByThread(threadId: string): Promise<MuseMailMessage[]>;
  findMessageByExternalId(teamId: string, externalMessageId: string): Promise<MuseMailMessage | null>;
  insertMessage(message: MuseMailMessage): Promise<void>;
  insertOutbox(item: MuseMailOutboxItem): Promise<void>;
  listPendingOutbox(teamId: string): Promise<MuseMailOutboxItem[]>;
  listRecentOutbox(teamId: string, limit?: number): Promise<MuseMailOutboxItem[]>;
  listOutboundMessages(teamId: string, limit?: number): Promise<MuseMailMessage[]>;
  listOutboxByThread(threadId: string): Promise<MuseMailOutboxItem[]>;
  updateOutboxStatus(id: string, status: "sent" | "failed", errorMessage?: string, sentAt?: string): Promise<void>;
  retryOutboxItem(id: string, teamId: string): Promise<boolean>;
  upsertMailboxSyncStatus(item: MailboxSyncStatusItem): Promise<void>;
  listMailboxSyncStatus(teamId: string): Promise<MailboxSyncStatusItem[]>;
  insertSyncEvent(item: MuseSyncEventItem): Promise<void>;
  listSyncEvents(teamId: string, limit?: number): Promise<MuseSyncEventItem[]>;
  getSyncEventById(id: string): Promise<MuseSyncEventItem | null>;
  markSyncEventReplayed(id: string): Promise<void>;
  reassignThreadMessages(fromThreadId: string, toThreadId: string): Promise<number>;
}

class MysqlMuseMailRepository implements MuseMailRepository {
  constructor(private readonly pool: mysql.Pool) {}

  async listThreads(teamId: string): Promise<MuseMailThread[]> {
    const isAll = !teamId || teamId === "all";
    const stored = isAll
      ? await queryRows<Record<string, any>>(
          this.pool,
          "SELECT * FROM muse_mail_threads ORDER BY last_message_at DESC LIMIT 500"
        )
      : await queryRows<Record<string, any>>(
          this.pool,
          "SELECT * FROM muse_mail_threads WHERE team_id = ? ORDER BY last_message_at DESC LIMIT 500",
          [teamId]
        );
    return stored.map(mapThreadRow);
  }

  async getThreadById(id: string): Promise<MuseMailThread | null> {
    const stored = await queryRows<Record<string, any>>(
      this.pool,
      "SELECT * FROM muse_mail_threads WHERE id = ? LIMIT 1",
      [id]
    );
    return stored.length ? mapThreadRow(stored[0]) : null;
  }

  async findThreadByCustomerEmail(teamId: string, customerEmail: string, mailbox?: string): Promise<MuseMailThread | null> {
    const normalizedEmail = customerEmail.trim().toLowerCase();
    const normalizedMailbox = String(mailbox || "").trim().toLowerCase();
    const isAll = !teamId || teamId === "all";
    if (normalizedMailbox) {
      const exact = isAll
        ? await queryRows<Record<string, any>>(
            this.pool,
            "SELECT * FROM muse_mail_threads WHERE LOWER(customer_email) = ? AND LOWER(mailbox) = ? ORDER BY last_message_at DESC LIMIT 1",
            [normalizedEmail, normalizedMailbox]
          )
        : await queryRows<Record<string, any>>(
            this.pool,
            "SELECT * FROM muse_mail_threads WHERE team_id = ? AND LOWER(customer_email) = ? AND LOWER(mailbox) = ? ORDER BY last_message_at DESC LIMIT 1",
            [teamId, normalizedEmail, normalizedMailbox]
          );
      if (exact.length) return mapThreadRow(exact[0]);
    }
    const stored = isAll
      ? await queryRows<Record<string, any>>(
          this.pool,
          "SELECT * FROM muse_mail_threads WHERE LOWER(customer_email) = ? ORDER BY last_message_at DESC LIMIT 1",
          [normalizedEmail]
        )
      : await queryRows<Record<string, any>>(
          this.pool,
          "SELECT * FROM muse_mail_threads WHERE team_id = ? AND LOWER(customer_email) = ? ORDER BY last_message_at DESC LIMIT 1",
          [teamId, normalizedEmail]
        );
    return stored.length ? mapThreadRow(stored[0]) : null;
  }

  async upsertThread(thread: MuseMailThread): Promise<void> {
    await this.pool.query(
      `INSERT INTO muse_mail_threads (
        id, team_id, mailbox, customer_email, customer_domain, customer_name, company, country,
        customer_id, lead_id, owner_id, owner_name, takeover_status, takeover_by, takeover_at, takeover_reason,
        subject_latest, snippet_latest, last_direction, last_message_at,
        message_count, inbound_count, muse_reply_count, human_reply_count, unread_count,
        intent_grade, stage_label, ai_analysis_json, ai_analyzed_at, created_at, updated_at
      ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
      ON DUPLICATE KEY UPDATE
        mailbox=VALUES(mailbox),
        customer_domain=VALUES(customer_domain),
        customer_name=VALUES(customer_name),
        company=VALUES(company),
        country=VALUES(country),
        customer_id=VALUES(customer_id),
        lead_id=VALUES(lead_id),
        owner_id=VALUES(owner_id),
        owner_name=VALUES(owner_name),
        takeover_status=VALUES(takeover_status),
        takeover_by=VALUES(takeover_by),
        takeover_at=VALUES(takeover_at),
        takeover_reason=VALUES(takeover_reason),
        subject_latest=VALUES(subject_latest),
        snippet_latest=VALUES(snippet_latest),
        last_direction=VALUES(last_direction),
        last_message_at=VALUES(last_message_at),
        message_count=VALUES(message_count),
        inbound_count=VALUES(inbound_count),
        muse_reply_count=VALUES(muse_reply_count),
        human_reply_count=VALUES(human_reply_count),
        unread_count=VALUES(unread_count),
        intent_grade=VALUES(intent_grade),
        stage_label=VALUES(stage_label),
        ai_analysis_json=VALUES(ai_analysis_json),
        ai_analyzed_at=VALUES(ai_analyzed_at),
        updated_at=VALUES(updated_at)`,
      [
        thread.id,
        thread.teamId,
        thread.mailbox,
        thread.customerEmail,
        thread.customerDomain,
        thread.customerName,
        thread.company,
        thread.country,
        thread.customerId,
        thread.leadId,
        thread.ownerId,
        thread.ownerName,
        thread.takeoverStatus,
        thread.takeoverBy,
        thread.takeoverAt ? mysqlDate(thread.takeoverAt) : null,
        thread.takeoverReason,
        thread.subjectLatest.slice(0, 300),
        thread.snippetLatest.slice(0, 500),
        thread.lastDirection,
        mysqlDate(thread.lastMessageAt),
        thread.messageCount,
        thread.inboundCount,
        thread.museReplyCount,
        thread.humanReplyCount,
        thread.unreadCount,
        thread.intentGrade,
        thread.stageLabel.slice(0, 80),
        thread.aiAnalysis ? JSON.stringify(thread.aiAnalysis) : null,
        thread.aiAnalyzedAt ? mysqlDate(thread.aiAnalyzedAt) : null,
        mysqlDate(thread.createdAt),
        mysqlDate(thread.updatedAt)
      ]
    );
  }

  async listMessagesByThread(threadId: string): Promise<MuseMailMessage[]> {
    const stored = await queryRows<Record<string, any>>(
      this.pool,
      "SELECT * FROM muse_mail_messages WHERE thread_id = ? ORDER BY sent_at ASC, created_at ASC LIMIT 300",
      [threadId]
    );
    return stored.map(mapMessageRow);
  }

  async findMessageByExternalId(teamId: string, externalMessageId: string): Promise<MuseMailMessage | null> {
    if (!externalMessageId.trim()) return null;
    const stored = await queryRows<Record<string, any>>(
      this.pool,
      "SELECT * FROM muse_mail_messages WHERE team_id = ? AND external_message_id = ? LIMIT 1",
      [teamId, externalMessageId.trim()]
    );
    return stored.length ? mapMessageRow(stored[0]) : null;
  }

  async insertMessage(message: MuseMailMessage): Promise<void> {
    await this.pool.query(
      `INSERT INTO muse_mail_messages (
        id, thread_id, team_id, mailbox, external_message_id, external_thread_id,
        direction, from_email, from_name, to_email, cc_emails_json,
        subject, body_text, body_html, muse_rule_name, muse_decision, muse_raw_meta_json,
        sent_at, created_at
      ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [
        message.id,
        message.threadId,
        message.teamId,
        message.mailbox,
        message.externalMessageId.slice(0, 200),
        message.externalThreadId.slice(0, 200),
        message.direction,
        message.fromEmail.slice(0, 160),
        message.fromName.slice(0, 120),
        message.toEmail.slice(0, 160),
        JSON.stringify(message.ccEmails || []),
        message.subject.slice(0, 300),
        message.bodyText,
        message.bodyHtml,
        message.museRuleName.slice(0, 200),
        message.museDecision,
        message.museRawMeta ? JSON.stringify(message.museRawMeta) : null,
        mysqlDate(message.sentAt),
        mysqlDate(message.createdAt)
      ]
    );
  }

  async insertOutbox(item: MuseMailOutboxItem): Promise<void> {
    await this.pool.query(
      `INSERT INTO muse_mail_outbox (
        id, thread_id, team_id, mailbox, to_email, cc_emails_json, subject, body_text,
        display_name, status, error_message, created_by, created_by_name, created_at, sent_at
      ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [
        item.id, item.threadId, item.teamId, item.mailbox, item.toEmail,
        JSON.stringify(item.ccEmails || []), item.subject.slice(0, 300), item.bodyText,
        item.displayName.slice(0, 120), item.status, item.errorMessage || "",
        item.createdBy, item.createdByName.slice(0, 100), mysqlDate(item.createdAt),
        item.sentAt ? mysqlDate(item.sentAt) : null
      ]
    );
  }

  private mapOutboxRow(row: Record<string, any>): MuseMailOutboxItem {
    return {
      id: String(row.id),
      threadId: String(row.thread_id),
      teamId: String(row.team_id || "team_export"),
      mailbox: String(row.mailbox || ""),
      toEmail: String(row.to_email || ""),
      ccEmails: parseJsonObjectSafe<string[]>(row.cc_emails_json, []),
      subject: String(row.subject || ""),
      bodyText: String(row.body_text || ""),
      displayName: String(row.display_name || ""),
      status: (row.status || "pending") as MuseMailOutboxItem["status"],
      errorMessage: String(row.error_message || ""),
      createdBy: String(row.created_by || ""),
      createdByName: String(row.created_by_name || ""),
      createdAt: iso(row.created_at) || new Date().toISOString(),
      sentAt: iso(row.sent_at)
    };
  }

  async listPendingOutbox(teamId: string): Promise<MuseMailOutboxItem[]> {
    const isAll = !teamId || teamId === "all";
    const stored = isAll
      ? await queryRows<Record<string, any>>(
          this.pool,
          "SELECT * FROM muse_mail_outbox WHERE status = 'pending' ORDER BY created_at ASC LIMIT 50"
        )
      : await queryRows<Record<string, any>>(
          this.pool,
          "SELECT * FROM muse_mail_outbox WHERE team_id = ? AND status = 'pending' ORDER BY created_at ASC LIMIT 50",
          [teamId]
        );
    return stored.map((r) => this.mapOutboxRow(r));
  }

  async listOutboxByThread(threadId: string): Promise<MuseMailOutboxItem[]> {
    const stored = await queryRows<Record<string, any>>(
      this.pool,
      "SELECT * FROM muse_mail_outbox WHERE thread_id = ? ORDER BY created_at DESC LIMIT 20",
      [threadId]
    );
    return stored.map((r) => this.mapOutboxRow(r));
  }

  async listRecentOutbox(teamId: string, limit = 100): Promise<MuseMailOutboxItem[]> {
    const safeLimit = Math.max(1, Math.min(300, Math.round(limit)));
    const isAll = !teamId || teamId === "all";
    const stored = isAll
      ? await queryRows<Record<string, any>>(
          this.pool,
          `SELECT * FROM muse_mail_outbox ORDER BY created_at DESC LIMIT ${safeLimit}`
        )
      : await queryRows<Record<string, any>>(
          this.pool,
          `SELECT * FROM muse_mail_outbox WHERE team_id = ? ORDER BY created_at DESC LIMIT ${safeLimit}`,
          [teamId]
        );
    return stored.map((r) => this.mapOutboxRow(r));
  }

  async listOutboundMessages(teamId: string, limit = 150): Promise<MuseMailMessage[]> {
    const safeLimit = Math.max(1, Math.min(2000, Math.round(limit)));
    const isAll = !teamId || teamId === "all";
    const stored = isAll
      ? await queryRows<Record<string, any>>(
          this.pool,
          `SELECT * FROM muse_mail_messages WHERE direction IN ('outbound_human','outbound_muse','outbound') ORDER BY sent_at DESC LIMIT ${safeLimit}`
        )
      : await queryRows<Record<string, any>>(
          this.pool,
          `SELECT * FROM muse_mail_messages WHERE team_id = ? AND direction IN ('outbound_human','outbound_muse','outbound') ORDER BY sent_at DESC LIMIT ${safeLimit}`,
          [teamId]
        );
    return stored.map(mapMessageRow);
  }

  async updateOutboxStatus(id: string, status: "sent" | "failed", errorMessage = "", sentAt = ""): Promise<void> {
    await this.pool.query(
      "UPDATE muse_mail_outbox SET status = ?, error_message = ?, sent_at = ? WHERE id = ?",
      [status, errorMessage || "", sentAt ? mysqlDate(sentAt) : null, id]
    );
  }

  async retryOutboxItem(id: string, teamId: string): Promise<boolean> {
    const isAll = !teamId || teamId === "all";
    const [result] = isAll
      ? await this.pool.query<any>(
          "UPDATE muse_mail_outbox SET status = 'pending', error_message = '' WHERE id = ? AND status = 'failed'",
          [id]
        )
      : await this.pool.query<any>(
          "UPDATE muse_mail_outbox SET status = 'pending', error_message = '' WHERE id = ? AND team_id = ? AND status = 'failed'",
          [id, teamId]
        );
    return Number(result?.affectedRows || 0) > 0;
  }

  async upsertMailboxSyncStatus(item: MailboxSyncStatusItem): Promise<void> {
    const mb = item.mailbox.trim().toLowerCase();
    if (!mb) return;
    await this.pool.query(
      `INSERT INTO mailbox_sync_status
        (mailbox, team_id, inbox_total, sent_total, inbox_max_uid, sent_max_uid, synced_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE
        team_id = VALUES(team_id),
        inbox_total = VALUES(inbox_total),
        sent_total = VALUES(sent_total),
        inbox_max_uid = VALUES(inbox_max_uid),
        sent_max_uid = VALUES(sent_max_uid),
        synced_at = VALUES(synced_at),
        updated_at = VALUES(updated_at)`,
      [
        mb,
        item.teamId || "team_export",
        Math.max(0, Math.round(Number(item.inboxTotal) || 0)),
        Math.max(0, Math.round(Number(item.sentTotal) || 0)),
        String(item.inboxMaxUid || "").slice(0, 64),
        String(item.sentMaxUid || "").slice(0, 64),
        mysqlDate(item.syncedAt || new Date().toISOString()),
        mysqlDate(item.updatedAt || new Date().toISOString())
      ]
    );
  }

  async listMailboxSyncStatus(teamId: string): Promise<MailboxSyncStatusItem[]> {
    const isAll = !teamId || teamId === "all";
    const rows = isAll
      ? await queryRows<Record<string, any>>(this.pool, "SELECT * FROM mailbox_sync_status ORDER BY mailbox ASC")
      : await queryRows<Record<string, any>>(
          this.pool,
          "SELECT * FROM mailbox_sync_status WHERE team_id = ? OR team_id = 'team_export' ORDER BY mailbox ASC",
          [teamId]
        );
    return rows.map((r) => ({
      mailbox: String(r.mailbox || ""),
      teamId: String(r.team_id || "team_export"),
      inboxTotal: Number(r.inbox_total || 0),
      sentTotal: Number(r.sent_total || 0),
      inboxMaxUid: String(r.inbox_max_uid || ""),
      sentMaxUid: String(r.sent_max_uid || ""),
      syncedAt: iso(r.synced_at),
      updatedAt: iso(r.updated_at)
    }));
  }

  async insertSyncEvent(item: MuseSyncEventItem): Promise<void> {
    await this.pool.query(
      `INSERT INTO muse_sync_events
        (id, team_id, external_message_id, mailbox, direction, customer_email, result, error_message, raw_payload_json, duration_ms, received_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        item.id,
        item.teamId || "team_export",
        String(item.externalMessageId || "").slice(0, 200),
        String(item.mailbox || "").slice(0, 160),
        String(item.direction || "inbound").slice(0, 24),
        String(item.customerEmail || "").slice(0, 160),
        item.result,
        item.errorMessage || "",
        item.rawPayloadJson || "",
        Math.max(0, Math.round(Number(item.durationMs) || 0)),
        mysqlDate(item.receivedAt || new Date().toISOString())
      ]
    );
  }

  async listSyncEvents(teamId: string, limit = 150): Promise<MuseSyncEventItem[]> {
    const safeLimit = Math.max(1, Math.min(500, Math.round(limit)));
    const isAll = !teamId || teamId === "all";
    const rows = isAll
      ? await queryRows<Record<string, any>>(
          this.pool,
          `SELECT * FROM muse_sync_events ORDER BY received_at DESC LIMIT ${safeLimit}`
        )
      : await queryRows<Record<string, any>>(
          this.pool,
          `SELECT * FROM muse_sync_events WHERE team_id = ? OR team_id = 'team_export' ORDER BY received_at DESC LIMIT ${safeLimit}`,
          [teamId]
        );
    return rows.map((r) => ({
      id: String(r.id),
      teamId: String(r.team_id || "team_export"),
      externalMessageId: String(r.external_message_id || ""),
      mailbox: String(r.mailbox || ""),
      direction: String(r.direction || ""),
      customerEmail: String(r.customer_email || ""),
      result: (r.result || "created") as MuseSyncEventItem["result"],
      errorMessage: String(r.error_message || ""),
      rawPayloadJson: String(r.raw_payload_json || ""),
      durationMs: Number(r.duration_ms || 0),
      receivedAt: iso(r.received_at)
    }));
  }

  async getSyncEventById(id: string): Promise<MuseSyncEventItem | null> {
    const rows = await queryRows<Record<string, any>>(
      this.pool,
      "SELECT * FROM muse_sync_events WHERE id = ? LIMIT 1",
      [id]
    );
    if (!rows.length) return null;
    const r = rows[0];
    return {
      id: String(r.id),
      teamId: String(r.team_id || "team_export"),
      externalMessageId: String(r.external_message_id || ""),
      mailbox: String(r.mailbox || ""),
      direction: String(r.direction || ""),
      customerEmail: String(r.customer_email || ""),
      result: (r.result || "created") as MuseSyncEventItem["result"],
      errorMessage: String(r.error_message || ""),
      rawPayloadJson: String(r.raw_payload_json || ""),
      durationMs: Number(r.duration_ms || 0),
      receivedAt: iso(r.received_at)
    };
  }

  async markSyncEventReplayed(id: string): Promise<void> {
    await this.pool.query("UPDATE muse_sync_events SET result = 'replayed', error_message = '' WHERE id = ?", [id]);
  }

  async reassignThreadMessages(fromThreadId: string, toThreadId: string): Promise<number> {
    const [result] = await this.pool.query<any>(
      "UPDATE muse_mail_messages SET thread_id = ? WHERE thread_id = ?",
      [toThreadId, fromThreadId]
    );
    return Number(result?.affectedRows || 0);
  }
}

class MemoryMuseMailRepository implements MuseMailRepository {
  private threads = new Map<string, MuseMailThread>();
  private messages = new Map<string, MuseMailMessage[]>();
  private outbox = new Map<string, MuseMailOutboxItem>();
  private mailboxSync = new Map<string, MailboxSyncStatusItem>();
  private syncEvents: MuseSyncEventItem[] = [];

  async listThreads(teamId: string): Promise<MuseMailThread[]> {
    const isAll = !teamId || teamId === "all";
    return [...this.threads.values()]
      .filter((t) => isAll || t.teamId === teamId)
      .sort((a, b) => b.lastMessageAt.localeCompare(a.lastMessageAt));
  }

  async getThreadById(id: string): Promise<MuseMailThread | null> {
    return this.threads.get(id) || null;
  }

  async findThreadByCustomerEmail(teamId: string, customerEmail: string, mailbox?: string): Promise<MuseMailThread | null> {
    const email = customerEmail.trim().toLowerCase();
    const box = String(mailbox || "").trim().toLowerCase();
    const isAll = !teamId || teamId === "all";
    const all = [...this.threads.values()].filter((t) => (isAll || t.teamId === teamId) && t.customerEmail.toLowerCase() === email);
    if (box) {
      const exact = all.find((t) => t.mailbox.toLowerCase() === box);
      if (exact) return exact;
    }
    return all[0] || null;
  }

  async upsertThread(thread: MuseMailThread): Promise<void> {
    this.threads.set(thread.id, { ...thread });
  }

  async listMessagesByThread(threadId: string): Promise<MuseMailMessage[]> {
    return [...(this.messages.get(threadId) || [])].sort((a, b) => a.sentAt.localeCompare(b.sentAt));
  }

  async findMessageByExternalId(teamId: string, externalMessageId: string): Promise<MuseMailMessage | null> {
    if (!externalMessageId.trim()) return null;
    for (const list of this.messages.values()) {
      const hit = list.find((m) => m.teamId === teamId && m.externalMessageId === externalMessageId.trim());
      if (hit) return hit;
    }
    return null;
  }

  async insertMessage(message: MuseMailMessage): Promise<void> {
    const list = this.messages.get(message.threadId) || [];
    list.push({ ...message });
    this.messages.set(message.threadId, list);
  }

  async insertOutbox(item: MuseMailOutboxItem): Promise<void> {
    this.outbox.set(item.id, { ...item });
  }

  async listPendingOutbox(teamId: string): Promise<MuseMailOutboxItem[]> {
    const isAll = !teamId || teamId === "all";
    return [...this.outbox.values()]
      .filter((i) => (isAll || i.teamId === teamId) && i.status === "pending")
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  }

  async listOutboxByThread(threadId: string): Promise<MuseMailOutboxItem[]> {
    return [...this.outbox.values()]
      .filter((i) => i.threadId === threadId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async listRecentOutbox(teamId: string, limit = 100): Promise<MuseMailOutboxItem[]> {
    const isAll = !teamId || teamId === "all";
    return [...this.outbox.values()]
      .filter((i) => isAll || i.teamId === teamId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, limit);
  }

  async listOutboundMessages(teamId: string, limit = 150): Promise<MuseMailMessage[]> {
    const isAll = !teamId || teamId === "all";
    const all: MuseMailMessage[] = [];
    for (const list of this.messages.values()) {
      for (const m of list) {
        if ((isAll || m.teamId === teamId) && m.direction !== "inbound") all.push(m);
      }
    }
    return all.sort((a, b) => b.sentAt.localeCompare(a.sentAt)).slice(0, limit);
  }

  async updateOutboxStatus(id: string, status: "sent" | "failed", errorMessage = "", sentAt = ""): Promise<void> {
    const existing = this.outbox.get(id);
    if (!existing) return;
    existing.status = status;
    existing.errorMessage = errorMessage || "";
    existing.sentAt = sentAt || "";
    this.outbox.set(id, existing);
  }

  async retryOutboxItem(id: string, teamId: string): Promise<boolean> {
    const isAll = !teamId || teamId === "all";
    const existing = this.outbox.get(id);
    if (!existing || (!isAll && existing.teamId !== teamId) || existing.status !== "failed") return false;
    existing.status = "pending";
    existing.errorMessage = "";
    this.outbox.set(id, existing);
    return true;
  }

  async upsertMailboxSyncStatus(item: MailboxSyncStatusItem): Promise<void> {
    const mb = item.mailbox.trim().toLowerCase();
    if (!mb) return;
    this.mailboxSync.set(mb, { ...item, mailbox: mb });
  }

  async listMailboxSyncStatus(teamId: string): Promise<MailboxSyncStatusItem[]> {
    const isAll = !teamId || teamId === "all";
    return [...this.mailboxSync.values()]
      .filter((i) => isAll || !i.teamId || i.teamId === teamId)
      .sort((a, b) => a.mailbox.localeCompare(b.mailbox));
  }

  async insertSyncEvent(item: MuseSyncEventItem): Promise<void> {
    this.syncEvents.unshift(item);
    if (this.syncEvents.length > 500) this.syncEvents.length = 500;
  }

  async listSyncEvents(teamId: string, limit = 150): Promise<MuseSyncEventItem[]> {
    const isAll = !teamId || teamId === "all";
    return this.syncEvents
      .filter((i) => isAll || !i.teamId || i.teamId === teamId)
      .slice(0, limit);
  }

  async getSyncEventById(id: string): Promise<MuseSyncEventItem | null> {
    return this.syncEvents.find((i) => i.id === id) || null;
  }

  async markSyncEventReplayed(id: string): Promise<void> {
    const found = this.syncEvents.find((i) => i.id === id);
    if (found) {
      found.result = "replayed";
      found.errorMessage = "";
    }
  }

  async reassignThreadMessages(fromThreadId: string, toThreadId: string): Promise<number> {
    const fromMsgs = this.messages.get(fromThreadId) || [];
    const toMsgs = this.messages.get(toThreadId) || [];
    for (const m of fromMsgs) {
      m.threadId = toThreadId;
      toMsgs.push(m);
    }
    this.messages.set(toThreadId, toMsgs);
    this.messages.delete(fromThreadId);
    return fromMsgs.length;
  }
}

const memoryFallbackRepo = new MemoryMuseMailRepository();
let activeMuseMailRepository: MuseMailRepository | null = null;

export function setMuseMailRepository(repository: MuseMailRepository | null) {
  activeMuseMailRepository = repository;
}

export function createMysqlMuseMailRepository(pool: mysql.Pool): MuseMailRepository {
  return new MysqlMuseMailRepository(pool);
}

export function getMuseMailRepository(): MuseMailRepository {
  return activeMuseMailRepository || memoryFallbackRepo;
}
