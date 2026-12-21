// === CUSTOM: Samples MySQL Schema & Repository (with Memory Fallback) ===
import type mysql from "mysql2/promise";
import type { SampleRecord, SampleStatus } from "../types/samples.js";
import { mysqlDate } from "./sync/provider.js";

async function queryRows<T = Record<string, any>>(
  pool: mysql.Pool,
  sql: string,
  params: unknown[] = []
): Promise<T[]> {
  const [result] = await pool.query<mysql.RowDataPacket[]>(sql, params);
  return result as unknown as T[];
}

export async function ensureSamplesSchema(pool: mysql.Pool): Promise<void> {
  await pool.query(`CREATE TABLE IF NOT EXISTS custom_samples (
    id VARCHAR(64) PRIMARY KEY,
    sample_no VARCHAR(64) NOT NULL,
    team_id VARCHAR(64) NOT NULL DEFAULT 'team_export',
    owner_id VARCHAR(64) NOT NULL DEFAULT '',
    owner_name VARCHAR(100) NOT NULL DEFAULT '',
    customer_id VARCHAR(64) NOT NULL DEFAULT '',
    customer_name VARCHAR(200) NOT NULL DEFAULT '',
    country VARCHAR(80) NOT NULL DEFAULT '',
    deal_id VARCHAR(64) NOT NULL DEFAULT '',
    product_name VARCHAR(240) NOT NULL DEFAULT '',
    sku VARCHAR(100) NOT NULL DEFAULT '',
    color VARCHAR(80) NOT NULL DEFAULT '',
    quantity INT NOT NULL DEFAULT 1,
    unit VARCHAR(32) NOT NULL DEFAULT 'Roll',
    status VARCHAR(32) NOT NULL DEFAULT 'pending',
    shipping_method VARCHAR(80) NOT NULL DEFAULT '',
    tracking_no VARCHAR(120) NOT NULL DEFAULT '',
    sent_at DATETIME(3) NULL,
    delivered_at DATETIME(3) NULL,
    test_result TEXT,
    notes TEXT,
    created_at DATETIME(3) NOT NULL,
    updated_at DATETIME(3) NOT NULL,
    UNIQUE KEY uniq_custom_sample_no(sample_no),
    INDEX idx_custom_samples_team_status(team_id, status, updated_at),
    INDEX idx_custom_samples_customer(team_id, customer_id),
    INDEX idx_custom_samples_owner(owner_id)
  )`);
}

function iso(value: unknown): string {
  if (!value) return "";
  if (value instanceof Date) return value.toISOString();
  return String(value);
}

function mapSampleRow(row: Record<string, any>): SampleRecord {
  return {
    id: String(row.id),
    sampleNo: String(row.sample_no || ""),
    teamId: String(row.team_id || "team_export"),
    ownerId: String(row.owner_id || ""),
    ownerName: String(row.owner_name || ""),
    customerId: String(row.customer_id || ""),
    customerName: String(row.customer_name || ""),
    country: String(row.country || ""),
    dealId: String(row.deal_id || ""),
    productName: String(row.product_name || ""),
    sku: String(row.sku || ""),
    color: String(row.color || ""),
    quantity: Number(row.quantity || 1),
    unit: String(row.unit || "Roll"),
    status: (String(row.status || "pending") as SampleStatus),
    shippingMethod: String(row.shipping_method || ""),
    trackingNo: String(row.tracking_no || ""),
    sentAt: iso(row.sent_at),
    deliveredAt: iso(row.delivered_at),
    testResult: String(row.test_result || ""),
    notes: String(row.notes || ""),
    createdAt: iso(row.created_at),
    updatedAt: iso(row.updated_at)
  };
}

export interface SamplesRepository {
  list(params: { teamId: string; ownerId?: string; status?: string; customerId?: string; search?: string }): Promise<SampleRecord[]>;
  getById(id: string): Promise<SampleRecord | null>;
  create(record: SampleRecord): Promise<SampleRecord>;
  update(record: SampleRecord): Promise<SampleRecord>;
  remove(id: string): Promise<boolean>;
}

const memorySamples = new Map<string, SampleRecord>();

const memoryRepository: SamplesRepository = {
  async list({ teamId, ownerId, status, customerId, search }) {
    const q = (search || "").trim().toLowerCase();
    return [...memorySamples.values()]
      .filter((s) => (!teamId || s.teamId === teamId))
      .filter((s) => (!ownerId || s.ownerId === ownerId))
      .filter((s) => (!status || status === "all" || s.status === status))
      .filter((s) => (!customerId || s.customerId === customerId))
      .filter((s) => {
        if (!q) return true;
        return [s.sampleNo, s.customerName, s.country, s.productName, s.sku, s.color, s.trackingNo, s.ownerName]
          .some((f) => String(f || "").toLowerCase().includes(q));
      })
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  },
  async getById(id) {
    return memorySamples.get(id) || null;
  },
  async create(record) {
    memorySamples.set(record.id, { ...record });
    return { ...record };
  },
  async update(record) {
    memorySamples.set(record.id, { ...record });
    return { ...record };
  },
  async remove(id) {
    return memorySamples.delete(id);
  }
};

export function createMysqlSamplesRepository(pool: mysql.Pool): SamplesRepository {
  return {
    async list({ teamId, ownerId, status, customerId, search }) {
      const clauses: string[] = ["team_id = ?"];
      const values: unknown[] = [teamId];
      if (ownerId) {
        clauses.push("owner_id = ?");
        values.push(ownerId);
      }
      if (status && status !== "all") {
        clauses.push("status = ?");
        values.push(status);
      }
      if (customerId) {
        clauses.push("customer_id = ?");
        values.push(customerId);
      }
      const q = (search || "").trim();
      if (q) {
        const like = `%${q}%`;
        clauses.push("(sample_no LIKE ? OR customer_name LIKE ? OR product_name LIKE ? OR sku LIKE ? OR tracking_no LIKE ? OR owner_name LIKE ?)");
        values.push(like, like, like, like, like, like);
      }
      const rows = await queryRows(
        pool,
        `SELECT * FROM custom_samples WHERE ${clauses.join(" AND ")} ORDER BY updated_at DESC LIMIT 300`,
        values
      );
      return rows.map(mapSampleRow);
    },
    async getById(id) {
      const rows = await queryRows(pool, "SELECT * FROM custom_samples WHERE id = ? LIMIT 1", [id]);
      return rows[0] ? mapSampleRow(rows[0]) : null;
    },
    async create(r) {
      await pool.query(
        `INSERT INTO custom_samples (
          id, sample_no, team_id, owner_id, owner_name, customer_id, customer_name, country,
          deal_id, product_name, sku, color, quantity, unit, status, shipping_method, tracking_no,
          sent_at, delivered_at, test_result, notes, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          r.id, r.sampleNo, r.teamId, r.ownerId, r.ownerName, r.customerId, r.customerName, r.country,
          r.dealId, r.productName, r.sku, r.color, r.quantity, r.unit, r.status, r.shippingMethod, r.trackingNo,
          r.sentAt ? mysqlDate(r.sentAt) : null,
          r.deliveredAt ? mysqlDate(r.deliveredAt) : null,
          r.testResult, r.notes,
          mysqlDate(r.createdAt), mysqlDate(r.updatedAt)
        ]
      );
      return r;
    },
    async update(r) {
      await pool.query(
        `UPDATE custom_samples SET
          customer_id = ?, customer_name = ?, country = ?, deal_id = ?,
          product_name = ?, sku = ?, color = ?, quantity = ?, unit = ?,
          status = ?, shipping_method = ?, tracking_no = ?,
          sent_at = ?, delivered_at = ?, test_result = ?, notes = ?, updated_at = ?
        WHERE id = ?`,
        [
          r.customerId, r.customerName, r.country, r.dealId,
          r.productName, r.sku, r.color, r.quantity, r.unit,
          r.status, r.shippingMethod, r.trackingNo,
          r.sentAt ? mysqlDate(r.sentAt) : null,
          r.deliveredAt ? mysqlDate(r.deliveredAt) : null,
          r.testResult, r.notes, mysqlDate(r.updatedAt), r.id
        ]
      );
      return r;
    },
    async remove(id) {
      const [res] = await pool.query<mysql.ResultSetHeader>("DELETE FROM custom_samples WHERE id = ?", [id]);
      return res.affectedRows > 0;
    }
  };
}

let activeRepository: SamplesRepository | null = null;

export function setSamplesRepository(repo: SamplesRepository | null): void {
  activeRepository = repo;
}

export function getSamplesRepository(): SamplesRepository {
  return activeRepository || memoryRepository;
}
