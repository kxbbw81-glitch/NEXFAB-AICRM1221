// === CUSTOM: P1 Quote Versions & Margin Approvals MySQL Store (with Memory Fallback) ===
import type mysql from "mysql2/promise";
import type {
  QuoteApprovalStatus,
  QuoteApprovalTicket,
  QuoteApprovalType,
  QuoteVersionSnapshot
} from "../types/quote-governance.js";
import { mysqlDate } from "./sync/provider.js";

async function queryRows<T = Record<string, any>>(
  pool: mysql.Pool,
  sql: string,
  params: unknown[] = []
): Promise<T[]> {
  const [result] = await pool.query<mysql.RowDataPacket[]>(sql, params);
  return result as unknown as T[];
}

export async function ensureQuoteGovernanceSchema(pool: mysql.Pool): Promise<void> {
  await pool.query(`CREATE TABLE IF NOT EXISTS custom_quote_versions (
    id VARCHAR(64) PRIMARY KEY,
    team_id VARCHAR(64) NOT NULL DEFAULT 'team_export',
    quote_id VARCHAR(80) NOT NULL DEFAULT '',
    quote_code VARCHAR(80) NOT NULL DEFAULT '',
    version INT NOT NULL DEFAULT 1,
    company VARCHAR(200) NOT NULL DEFAULT '',
    country_name VARCHAR(120) NOT NULL DEFAULT '',
    mode_id VARCHAR(24) NOT NULL DEFAULT 'FOB',
    currency VARCHAR(12) NOT NULL DEFAULT 'USD',
    quote_total_cur DECIMAL(18,2) NOT NULL DEFAULT 0,
    quote_total_rmb DECIMAL(18,2) NOT NULL DEFAULT 0,
    profit_rmb DECIMAL(18,2) NOT NULL DEFAULT 0,
    margin_real_pct DECIMAL(8,2) NOT NULL DEFAULT 0,
    discount_pct DECIMAL(8,2) NOT NULL DEFAULT 0,
    total_qty INT NOT NULL DEFAULT 0,
    items_summary VARCHAR(500) NOT NULL DEFAULT '',
    items_json MEDIUMTEXT,
    remark TEXT,
    created_by VARCHAR(64) NOT NULL DEFAULT '',
    created_by_name VARCHAR(100) NOT NULL DEFAULT '',
    created_at DATETIME(3) NOT NULL,
    INDEX idx_cqv_team_code(team_id, quote_code, version),
    INDEX idx_cqv_team_created(team_id, created_at)
  )`);

  await pool.query(`CREATE TABLE IF NOT EXISTS custom_quote_approvals (
    id VARCHAR(64) PRIMARY KEY,
    team_id VARCHAR(64) NOT NULL DEFAULT 'team_export',
    type VARCHAR(24) NOT NULL DEFAULT 'LOW_MARGIN',
    quote_id VARCHAR(80) NOT NULL DEFAULT '',
    quote_code VARCHAR(80) NOT NULL DEFAULT '',
    version INT NOT NULL DEFAULT 1,
    company VARCHAR(200) NOT NULL DEFAULT '',
    currency VARCHAR(12) NOT NULL DEFAULT 'USD',
    quote_total_cur DECIMAL(18,2) NOT NULL DEFAULT 0,
    margin_real_pct DECIMAL(8,2) NOT NULL DEFAULT 0,
    required_margin_pct DECIMAL(8,2) NOT NULL DEFAULT 25,
    discount_pct DECIMAL(8,2) NOT NULL DEFAULT 0,
    ai_risk TEXT,
    status VARCHAR(24) NOT NULL DEFAULT 'PENDING',
    requester_id VARCHAR(64) NOT NULL DEFAULT '',
    requester_name VARCHAR(100) NOT NULL DEFAULT '',
    approver_id VARCHAR(64) NOT NULL DEFAULT '',
    approver_name VARCHAR(100) NOT NULL DEFAULT '',
    decision_note TEXT,
    created_at DATETIME(3) NOT NULL,
    updated_at DATETIME(3) NOT NULL,
    INDEX idx_cqa_team_status(team_id, status, updated_at),
    INDEX idx_cqa_quote(team_id, quote_code)
  )`);
}

function iso(v: unknown): string {
  if (!v) return "";
  if (v instanceof Date) return v.toISOString();
  return String(v);
}

function mapVersionRow(r: Record<string, any>): QuoteVersionSnapshot {
  return {
    id: String(r.id),
    teamId: String(r.team_id || "team_export"),
    quoteId: String(r.quote_id || ""),
    quoteCode: String(r.quote_code || ""),
    version: Number(r.version || 1),
    company: String(r.company || ""),
    countryName: String(r.country_name || ""),
    modeId: String(r.mode_id || "FOB"),
    currency: String(r.currency || "USD"),
    quoteTotalCur: Number(r.quote_total_cur || 0),
    quoteTotalRmb: Number(r.quote_total_rmb || 0),
    profitRmb: Number(r.profit_rmb || 0),
    marginRealPct: Number(r.margin_real_pct || 0),
    discountPct: Number(r.discount_pct || 0),
    totalQty: Number(r.total_qty || 0),
    itemsSummary: String(r.items_summary || ""),
    itemsJson: String(r.items_json || "[]"),
    remark: String(r.remark || ""),
    createdBy: String(r.created_by || ""),
    createdByName: String(r.created_by_name || ""),
    createdAt: iso(r.created_at)
  };
}

function mapApprovalRow(r: Record<string, any>): QuoteApprovalTicket {
  return {
    id: String(r.id),
    teamId: String(r.team_id || "team_export"),
    type: (String(r.type || "LOW_MARGIN") as QuoteApprovalType),
    quoteId: String(r.quote_id || ""),
    quoteCode: String(r.quote_code || ""),
    version: Number(r.version || 1),
    company: String(r.company || ""),
    currency: String(r.currency || "USD"),
    quoteTotalCur: Number(r.quote_total_cur || 0),
    marginRealPct: Number(r.margin_real_pct || 0),
    requiredMarginPct: Number(r.required_margin_pct || 25),
    discountPct: Number(r.discount_pct || 0),
    aiRisk: String(r.ai_risk || ""),
    status: (String(r.status || "PENDING") as QuoteApprovalStatus),
    requesterId: String(r.requester_id || ""),
    requesterName: String(r.requester_name || ""),
    approverId: String(r.approver_id || ""),
    approverName: String(r.approver_name || ""),
    decisionNote: String(r.decision_note || ""),
    createdAt: iso(r.created_at),
    updatedAt: iso(r.updated_at)
  };
}

export interface QuoteGovernanceRepository {
  nextVersionNumber(teamId: string, quoteCode: string): Promise<number>;
  addVersion(snap: QuoteVersionSnapshot): Promise<QuoteVersionSnapshot>;
  listVersions(params: { teamId: string; ownerId?: string; quoteCode?: string; search?: string }): Promise<QuoteVersionSnapshot[]>;
  upsertPendingApproval(ticket: QuoteApprovalTicket): Promise<QuoteApprovalTicket>;
  listApprovals(params: { teamId: string; ownerId?: string; status?: string }): Promise<QuoteApprovalTicket[]>;
  getApprovalById(id: string): Promise<QuoteApprovalTicket | null>;
  decideApproval(params: {
    id: string;
    status: "APPROVED" | "REJECTED";
    approverId: string;
    approverName: string;
    decisionNote: string;
    updatedAt: string;
  }): Promise<QuoteApprovalTicket | null>;
}

const memVersions: QuoteVersionSnapshot[] = [];
const memApprovals = new Map<string, QuoteApprovalTicket>();

const memoryRepo: QuoteGovernanceRepository = {
  async nextVersionNumber(teamId, quoteCode) {
    const code = quoteCode.toLowerCase();
    const maxV = memVersions
      .filter((v) => v.teamId === teamId && v.quoteCode.toLowerCase() === code)
      .reduce((m, v) => Math.max(m, v.version), 0);
    return maxV + 1;
  },
  async addVersion(snap) {
    memVersions.unshift({ ...snap });
    return { ...snap };
  },
  async listVersions({ teamId, ownerId, quoteCode, search }) {
    const q = (search || "").trim().toLowerCase();
    return memVersions
      .filter((v) => v.teamId === teamId)
      .filter((v) => (!ownerId || v.createdBy === ownerId))
      .filter((v) => (!quoteCode || v.quoteCode.toLowerCase() === quoteCode.toLowerCase()))
      .filter((v) => {
        if (!q) return true;
        return [v.quoteCode, v.company, v.countryName, v.itemsSummary, v.createdByName]
          .some((f) => String(f || "").toLowerCase().includes(q));
      })
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, 300);
  },
  async upsertPendingApproval(ticket) {
    const existing = [...memApprovals.values()].find(
      (a) => a.teamId === ticket.teamId && a.quoteCode.toLowerCase() === ticket.quoteCode.toLowerCase() && a.status === "PENDING"
    );
    if (existing) {
      const updated = { ...existing, ...ticket, id: existing.id, createdAt: existing.createdAt };
      memApprovals.set(existing.id, updated);
      return updated;
    }
    memApprovals.set(ticket.id, { ...ticket });
    return { ...ticket };
  },
  async listApprovals({ teamId, ownerId, status }) {
    return [...memApprovals.values()]
      .filter((a) => a.teamId === teamId)
      .filter((a) => (!ownerId || a.requesterId === ownerId))
      .filter((a) => (!status || status === "all" || a.status === status))
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  },
  async getApprovalById(id) {
    return memApprovals.get(id) || null;
  },
  async decideApproval({ id, status, approverId, approverName, decisionNote, updatedAt }) {
    const cur = memApprovals.get(id);
    if (!cur) return null;
    const next: QuoteApprovalTicket = { ...cur, status, approverId, approverName, decisionNote, updatedAt };
    memApprovals.set(id, next);
    return next;
  }
};

export function createMysqlQuoteGovernanceRepository(pool: mysql.Pool): QuoteGovernanceRepository {
  return {
    async nextVersionNumber(teamId, quoteCode) {
      const rows = await queryRows<{ max_v: number | null }>(
        pool,
        "SELECT MAX(version) AS max_v FROM custom_quote_versions WHERE team_id = ? AND quote_code = ?",
        [teamId, quoteCode]
      );
      return Number(rows[0]?.max_v || 0) + 1;
    },
    async addVersion(v) {
      await pool.query(
        `INSERT INTO custom_quote_versions (
          id, team_id, quote_id, quote_code, version, company, country_name, mode_id, currency,
          quote_total_cur, quote_total_rmb, profit_rmb, margin_real_pct, discount_pct, total_qty,
          items_summary, items_json, remark, created_by, created_by_name, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          v.id, v.teamId, v.quoteId, v.quoteCode, v.version, v.company, v.countryName, v.modeId, v.currency,
          v.quoteTotalCur, v.quoteTotalRmb, v.profitRmb, v.marginRealPct, v.discountPct, v.totalQty,
          v.itemsSummary, v.itemsJson, v.remark, v.createdBy, v.createdByName, mysqlDate(v.createdAt)
        ]
      );
      return v;
    },
    async listVersions({ teamId, ownerId, quoteCode, search }) {
      const clauses = ["team_id = ?"];
      const vals: unknown[] = [teamId];
      if (ownerId) {
        clauses.push("created_by = ?");
        vals.push(ownerId);
      }
      if (quoteCode) {
        clauses.push("quote_code = ?");
        vals.push(quoteCode);
      }
      const q = (search || "").trim();
      if (q) {
        const like = `%${q}%`;
        clauses.push("(quote_code LIKE ? OR company LIKE ? OR items_summary LIKE ? OR created_by_name LIKE ?)");
        vals.push(like, like, like, like);
      }
      const rows = await queryRows(
        pool,
        `SELECT * FROM custom_quote_versions WHERE ${clauses.join(" AND ")} ORDER BY created_at DESC LIMIT 300`,
        vals
      );
      return rows.map(mapVersionRow);
    },
    async upsertPendingApproval(t) {
      const existing = await queryRows(
        pool,
        "SELECT * FROM custom_quote_approvals WHERE team_id = ? AND quote_code = ? AND status = 'PENDING' LIMIT 1",
        [t.teamId, t.quoteCode]
      );
      if (existing[0]) {
        const id = String(existing[0].id);
        await pool.query(
          `UPDATE custom_quote_approvals SET
            type = ?, quote_id = ?, version = ?, company = ?, currency = ?, quote_total_cur = ?,
            margin_real_pct = ?, required_margin_pct = ?, discount_pct = ?, ai_risk = ?, updated_at = ?
          WHERE id = ?`,
          [
            t.type, t.quoteId, t.version, t.company, t.currency, t.quoteTotalCur,
            t.marginRealPct, t.requiredMarginPct, t.discountPct, t.aiRisk, mysqlDate(t.updatedAt), id
          ]
        );
        return { ...t, id, createdAt: iso(existing[0].created_at) };
      }
      await pool.query(
        `INSERT INTO custom_quote_approvals (
          id, team_id, type, quote_id, quote_code, version, company, currency, quote_total_cur,
          margin_real_pct, required_margin_pct, discount_pct, ai_risk, status,
          requester_id, requester_name, approver_id, approver_name, decision_note, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          t.id, t.teamId, t.type, t.quoteId, t.quoteCode, t.version, t.company, t.currency, t.quoteTotalCur,
          t.marginRealPct, t.requiredMarginPct, t.discountPct, t.aiRisk, t.status,
          t.requesterId, t.requesterName, t.approverId, t.approverName, t.decisionNote,
          mysqlDate(t.createdAt), mysqlDate(t.updatedAt)
        ]
      );
      return t;
    },
    async listApprovals({ teamId, ownerId, status }) {
      const clauses = ["team_id = ?"];
      const vals: unknown[] = [teamId];
      if (ownerId) {
        clauses.push("requester_id = ?");
        vals.push(ownerId);
      }
      if (status && status !== "all") {
        clauses.push("status = ?");
        vals.push(status);
      }
      const rows = await queryRows(
        pool,
        `SELECT * FROM custom_quote_approvals WHERE ${clauses.join(" AND ")} ORDER BY updated_at DESC LIMIT 200`,
        vals
      );
      return rows.map(mapApprovalRow);
    },
    async getApprovalById(id) {
      const rows = await queryRows(pool, "SELECT * FROM custom_quote_approvals WHERE id = ? LIMIT 1", [id]);
      return rows[0] ? mapApprovalRow(rows[0]) : null;
    },
    async decideApproval({ id, status, approverId, approverName, decisionNote, updatedAt }) {
      await pool.query(
        `UPDATE custom_quote_approvals SET status = ?, approver_id = ?, approver_name = ?, decision_note = ?, updated_at = ? WHERE id = ?`,
        [status, approverId, approverName, decisionNote, mysqlDate(updatedAt), id]
      );
      return this.getApprovalById(id);
    }
  };
}

let activeRepo: QuoteGovernanceRepository | null = null;

export function setQuoteGovernanceRepository(repo: QuoteGovernanceRepository | null): void {
  activeRepo = repo;
}

export function getQuoteGovernanceRepository(): QuoteGovernanceRepository {
  return activeRepo || memoryRepo;
}
