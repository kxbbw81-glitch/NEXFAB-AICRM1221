// === CUSTOM: Enterprise Unified Categorized File Archive Vault (8-Category Long-Term Storage) ===
import { createHash, randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";
import express, { type Express, type Request, type Response } from "express";
import { requireAuth } from "../auth.js";
import { readJsonSetting, writeJsonSetting } from "../json-settings.js";
import { asyncRoute } from "../server-core.js";
import { getStore } from "../store.js";
import type { User } from "../types.js";

const ARCHIVE_LEDGER_KEY = "custom_archive_vault_ledger_v1";

export interface ArchiveCategoryDef {
  id: string;
  folder: string;
  label: string;
  desc: string;
  protected: boolean;
  adminOnly?: boolean;
  subFolders: string[];
}

export const ARCHIVE_CATEGORIES: ArchiveCategoryDef[] = [
  {
    id: "documents",
    folder: "01_单证归档",
    label: "01 单证归档 (QT/PI/SC/CI/PL)",
    desc: "正式报价单、形式发票、销售合同、商业发票、装箱单（PDF/Excel/Word）长期归档",
    protected: true,
    subFolders: ["QT_报价单", "PI_形式发票", "SC_销售合同", "CI_商业发票", "PL_装箱单"]
  },
  {
    id: "quick_quotes",
    folder: "02_快速报价单",
    label: "02 快速报价单",
    desc: "快速报价台导出的客户落地价与阶梯报价表",
    protected: false,
    subFolders: []
  },
  {
    id: "suppliers",
    folder: "03_供应商资料",
    label: "03 供应商资料",
    desc: "按供应商编码分类保存底价表 Excel、产品画册 PDF、合作协议与质检报告",
    protected: true,
    adminOnly: true,
    subFolders: ["KLD_科雷迪", "CDW_彩多屋", "QFS_启富塑胶", "APX_艾派克", "MTR_美图科技", "STK_Starink"]
  },
  {
    id: "products_tds",
    folder: "04_产品与TDS认证",
    label: "04 产品与 TDS 认证",
    desc: "3D 打印耗材物性表 TDS、MSDS、RoHS、REACH、CE 认证与产品目录 PDF",
    protected: false,
    subFolders: ["TDS_物性表", "MSDS_安全报告", "RoHS_REACH_CE认证", "产品画册"]
  },
  {
    id: "customers",
    folder: "05_客户与邮件附件",
    label: "05 客户与邮件附件",
    desc: "客户来图、OEM 定制彩盒设计稿、询盘附件与背调资料",
    protected: false,
    subFolders: []
  },
  {
    id: "samples_logistics",
    folder: "06_样品与物流单证",
    label: "06 样品与物流单证",
    desc: "寄样快递面单、海运提单 B/L、空运单 AWB、报关单与付款水单",
    protected: true,
    subFolders: ["样品面单", "提单_BL_AWB", "报关单据", "付款水单"]
  },
  {
    id: "finance",
    folder: "07_财务与对账报表",
    label: "07 财务与对账报表",
    desc: "实盘利润核算表、业务提成对账 Excel、月度经营报表（仅管理/财务可见）",
    protected: true,
    adminOnly: true,
    subFolders: ["实盘核算", "提成对账", "月度报表"]
  },
  {
    id: "other",
    folder: "08_其他归档",
    label: "08 其他归档",
    desc: "其他需长期留存的公司业务文档",
    protected: false,
    subFolders: []
  }
];

export interface ArchiveVaultRecord {
  id: string;
  category: string;
  categoryFolder: string;
  subFolder: string;
  yearMonth: string;
  relativePath: string;
  storedFileName: string;
  originalName: string;
  fileExt: string;
  fileKind: "pdf" | "excel" | "word" | "image" | "other";
  mimeType: string;
  sizeBytes: number;
  sha256: string;
  entityName: string;
  refNo: string;
  notes: string;
  protected: boolean;
  ownerId: string;
  ownerName: string;
  teamId: string;
  createdAt: string;
}

function getArchiveRoot(): string {
  const custom = String(process.env.CRM_ARCHIVE_ROOT || "").trim();
  if (custom) return path.resolve(custom);
  const dataDir = String(process.env.GOODJOB_DATA_DIR || "").trim() || path.join(homedir(), ".goodjob-crm");
  return path.join(dataDir, "archive");
}

function sanitizeSegment(raw: string, fallback = "item"): string {
  const cleaned = String(raw || "")
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, "_")
    .replace(/\s+/g, "_")
    .replace(/_+/g, "_")
    .replace(/^[._]+|[._]+$/g, "")
    .slice(0, 60);
  return cleaned || fallback;
}

function classifyFileKind(fileName: string, mimeType: string): { ext: string; kind: ArchiveVaultRecord["fileKind"] } {
  const ext = path.extname(fileName).toLowerCase().replace(/^\./, "") || "bin";
  const m = (mimeType || "").toLowerCase();
  if (ext === "pdf" || m.includes("pdf")) return { ext, kind: "pdf" };
  if (["xls", "xlsx", "csv", "xlsm"].includes(ext) || m.includes("spreadsheet") || m.includes("excel")) return { ext, kind: "excel" };
  if (["doc", "docx", "rtf", "html", "htm"].includes(ext) || m.includes("word")) return { ext, kind: "word" };
  if (["png", "jpg", "jpeg", "webp", "gif", "svg"].includes(ext) || m.startsWith("image/")) return { ext, kind: "image" };
  return { ext, kind: "other" };
}

function isFinanceOrAdmin(user: User): boolean {
  if (["admin", "super_admin"].includes(user.role)) return true;
  const e = (user.email || "").toLowerCase();
  const n = (user.name || "").toLowerCase();
  return e.includes("finance") || n.includes("财务");
}

async function ensureArchiveSkeleton(): Promise<string> {
  const root = getArchiveRoot();
  await mkdir(root, { recursive: true });
  for (const cat of ARCHIVE_CATEGORIES) {
    const catDir = path.join(root, cat.folder);
    await mkdir(catDir, { recursive: true });
    for (const sub of cat.subFolders) {
      await mkdir(path.join(catDir, sub), { recursive: true });
    }
  }
  return root;
}

async function readLedger(): Promise<ArchiveVaultRecord[]> {
  const list = await readJsonSetting<ArchiveVaultRecord[]>(ARCHIVE_LEDGER_KEY, []);
  return Array.isArray(list) ? list : [];
}

async function saveLedger(list: ArchiveVaultRecord[]): Promise<void> {
  await writeJsonSetting(ARCHIVE_LEDGER_KEY, list);
}

export async function saveBufferToArchive(params: {
  category: string;
  subFolder?: string;
  entityName?: string;
  refNo?: string;
  originalName: string;
  mimeType?: string;
  buffer: Buffer;
  notes?: string;
  user: User;
}): Promise<ArchiveVaultRecord> {
  const root = await ensureArchiveSkeleton();
  const catDef = ARCHIVE_CATEGORIES.find((c) => c.id === params.category) || ARCHIVE_CATEGORIES[ARCHIVE_CATEGORIES.length - 1];
  const now = new Date();
  const yearMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
  const ymd = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, "0")}${String(now.getDate()).padStart(2, "0")}`;

  const safeSub = params.subFolder ? sanitizeSegment(params.subFolder, "") : "";
  const dirParts = [catDef.folder];
  if (safeSub) dirParts.push(safeSub);
  if (catDef.id === "documents" || catDef.id === "quick_quotes" || catDef.id === "finance") {
    dirParts.push(yearMonth);
  }
  const targetDir = path.join(root, ...dirParts);
  await mkdir(targetDir, { recursive: true });

  const extWithDot = path.extname(params.originalName) || ".bin";
  const baseOriginal = sanitizeSegment(path.basename(params.originalName, extWithDot), "file");
  const prefixParts = [ymd];
  if (params.entityName) prefixParts.push(sanitizeSegment(params.entityName, ""));
  if (params.refNo) prefixParts.push(sanitizeSegment(params.refNo, ""));
  prefixParts.push(baseOriginal);

  let version = 1;
  let storedFileName = `${prefixParts.filter(Boolean).join("_")}${extWithDot}`;
  while (existsSync(path.join(targetDir, storedFileName))) {
    version++;
    storedFileName = `${prefixParts.filter(Boolean).join("_")}_v${version}${extWithDot}`;
  }

  const fullPath = path.join(targetDir, storedFileName);
  await writeFile(fullPath, params.buffer);

  const relativePath = [...dirParts, storedFileName].join("/");
  const { ext, kind } = classifyFileKind(params.originalName, params.mimeType || "");
  const sha256 = createHash("sha256").update(params.buffer).digest("hex");

  const record: ArchiveVaultRecord = {
    id: `arc_${randomUUID().slice(0, 10)}`,
    category: catDef.id,
    categoryFolder: catDef.folder,
    subFolder: safeSub,
    yearMonth,
    relativePath,
    storedFileName,
    originalName: params.originalName,
    fileExt: ext,
    fileKind: kind,
    mimeType: params.mimeType || "application/octet-stream",
    sizeBytes: params.buffer.length,
    sha256,
    entityName: String(params.entityName || "").trim(),
    refNo: String(params.refNo || "").trim(),
    notes: String(params.notes || "").trim(),
    protected: catDef.protected,
    ownerId: params.user.id,
    ownerName: params.user.name || params.user.email,
    teamId: params.user.teamId || "team_export",
    createdAt: now.toISOString()
  };

  const ledger = await readLedger();
  ledger.unshift(record);
  await saveLedger(ledger);
  return record;
}

export function registerArchiveVaultRoutes(app: Express) {
  void ensureArchiveSkeleton().catch(() => undefined);

  app.get("/api/archive-vault/overview", requireAuth, asyncRoute(async (req: Request, res: Response) => {
    const store = getStore();
    const user = store.users.find((u) => u.id === req.user!.id);
    if (!user) { res.status(404).json({ ok: false, message: "账号不存在" }); return; }

    const root = await ensureArchiveSkeleton();
    const ledger = await readLedger();
    const canSeeAdminCats = isFinanceOrAdmin(user);
    const isSupervisor = ["manager", "admin", "super_admin"].includes(user.role) || canSeeAdminCats;

    const visibleCategories = ARCHIVE_CATEGORIES.filter((c) => !c.adminOnly || canSeeAdminCats);
    const allowedCatIds = new Set(visibleCategories.map((c) => c.id));

    const visibleFiles = ledger.filter((f) => {
      if (!allowedCatIds.has(f.category)) return false;
      if (isSupervisor || f.category === "products_tds") return true;
      return f.ownerId === user.id;
    });

    const catFilter = String(req.query.category || "").trim();
    const kindFilter = String(req.query.fileKind || "").trim().toLowerCase();
    const q = String(req.query.q || "").trim().toLowerCase();

    const filtered = visibleFiles.filter((f) => {
      if (catFilter && f.category !== catFilter) return false;
      if (kindFilter && f.fileKind !== kindFilter) return false;
      if (q) {
        const hay = `${f.originalName} ${f.storedFileName} ${f.entityName} ${f.refNo} ${f.subFolder} ${f.notes} ${f.relativePath}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    const categoriesWithStats = visibleCategories.map((cat) => {
      const catFiles = visibleFiles.filter((f) => f.category === cat.id);
      return {
        ...cat,
        fileCount: catFiles.length,
        totalBytes: catFiles.reduce((s, f) => s + (f.sizeBytes || 0), 0)
      };
    });

    res.json({
      ok: true,
      archiveRoot: root,
      canManageProtected: canSeeAdminCats,
      summary: {
        totalFiles: visibleFiles.length,
        totalBytes: visibleFiles.reduce((s, f) => s + (f.sizeBytes || 0), 0),
        pdfCount: visibleFiles.filter((f) => f.fileKind === "pdf").length,
        excelCount: visibleFiles.filter((f) => f.fileKind === "excel").length
      },
      categories: categoriesWithStats,
      files: filtered.slice(0, 200)
    });
  }));

  app.post("/api/archive-vault/upload", requireAuth, express.json({ limit: "35mb" }), asyncRoute(async (req: Request, res: Response) => {
    const store = getStore();
    const user = store.users.find((u) => u.id === req.user!.id);
    if (!user) { res.status(404).json({ ok: false, message: "账号不存在" }); return; }

    const fileName = String(req.body?.fileName || "").trim();
    const contentBase64 = String(req.body?.contentBase64 || "").trim();
    const category = String(req.body?.category || "other").trim();
    if (!fileName || !contentBase64) {
      res.status(400).json({ ok: false, message: "请选择要归档上传的文件" });
      return;
    }

    const catDef = ARCHIVE_CATEGORIES.find((c) => c.id === category);
    if (catDef?.adminOnly && !isFinanceOrAdmin(user)) {
      res.status(403).json({ ok: false, message: "仅管理员或财务可向该受控分类上传归档" });
      return;
    }

    const rawB64 = contentBase64.includes(",") ? contentBase64.split(",").pop() || "" : contentBase64;
    const buffer = Buffer.from(rawB64, "base64");
    if (!buffer.length || buffer.length > 25 * 1024 * 1024) {
      res.status(400).json({ ok: false, message: "文件大小需在 1B ~ 25MB 之间" });
      return;
    }

    const record = await saveBufferToArchive({
      category,
      subFolder: String(req.body?.subFolder || "").trim(),
      entityName: String(req.body?.entityName || "").trim(),
      refNo: String(req.body?.refNo || "").trim(),
      originalName: fileName,
      mimeType: String(req.body?.mimeType || "application/octet-stream").trim(),
      buffer,
      notes: String(req.body?.notes || "").trim(),
      user
    });

    res.json({ ok: true, record });
  }));

  app.post("/api/archive-vault/archive-document", requireAuth, asyncRoute(async (req: Request, res: Response) => {
    const store = getStore();
    const user = store.users.find((u) => u.id === req.user!.id);
    if (!user) { res.status(404).json({ ok: false, message: "账号不存在" }); return; }

    const docId = String(req.body?.documentId || "").trim();
    const doc = store.tradeDocuments.find((d) => d.id === docId);
    if (!doc) { res.status(404).json({ ok: false, message: "未找到该单证记录" }); return; }

    const subMap: Record<string, string> = {
      QUOTATION: "QT_报价单",
      PI: "PI_形式发票",
      CONTRACT: "SC_销售合同",
      CI: "CI_商业发票",
      PL: "PL_装箱单"
    };
    const subFolder = subMap[doc.type] || "PL_装箱单";
    const itemsHtml = (doc.items || []).map((it, i) => `
      <tr>
        <td>${i + 1}</td>
        <td>${it.product || ""}</td>
        <td>${it.model || ""}</td>
        <td>${it.hsCode || ""}</td>
        <td>${it.quantity || 0} ${it.unit || ""}</td>
        <td>${doc.type === "PL" ? "-" : `$${Number(it.unitPrice || 0).toFixed(2)}`}</td>
        <td>${Number(it.weightKg || 0).toFixed(1)} kg</td>
        <td>${it.packageCount || 0}</td>
      </tr>`).join("");
    const snapshotHtml = `<!doctype html><html><head><meta charset="utf-8"><title>${doc.number}</title>
<style>body{font-family:Arial,sans-serif;padding:24px;color:#0f172a;font-size:12.5px;}table{width:100%;border-collapse:collapse;margin-top:12px;}th,td{border:1px solid #94a3b8;padding:6px 8px;text-align:left;}th{background:#f1f5f9;}</style></head>
<body><h2>${doc.title} (${doc.number})</h2>
<p><b>Seller:</b> ${doc.seller}<br/><b>Buyer:</b> ${doc.buyer} (${doc.buyerContact})<br/><b>Date:</b> ${doc.issueDate} | <b>Incoterm:</b> ${doc.incoterm} | <b>Payment:</b> ${doc.paymentTerm}</p>
<table><thead><tr><th>#</th><th>Product</th><th>Model</th><th>HS Code</th><th>Qty</th><th>Unit Price</th><th>Weight</th><th>Pkgs</th></tr></thead><tbody>${itemsHtml}</tbody></table>
<p style="margin-top:12px;"><b>Notes:</b> ${doc.notes || "-"}</p></body></html>`;

    const record = await saveBufferToArchive({
      category: "documents",
      subFolder,
      entityName: doc.buyer || "Customer",
      refNo: doc.number || doc.id,
      originalName: `${doc.number || doc.type}_${doc.buyer || "Customer"}.html`,
      mimeType: "text/html; charset=utf-8",
      buffer: Buffer.from(snapshotHtml, "utf8"),
      notes: `从 09 单证中心自动归档 (${doc.type})`,
      user
    });

    res.json({ ok: true, record });
  }));

  app.get("/api/archive-vault/files/:id/download", requireAuth, asyncRoute(async (req: Request, res: Response) => {
    const store = getStore();
    const user = store.users.find((u) => u.id === req.user!.id);
    if (!user) { res.status(404).json({ message: "账号不存在" }); return; }

    const ledger = await readLedger();
    const rec = ledger.find((f) => f.id === String(req.params.id || ""));
    if (!rec) { res.status(404).json({ message: "归档文件不存在" }); return; }

    const catDef = ARCHIVE_CATEGORIES.find((c) => c.id === rec.category);
    if (catDef?.adminOnly && !isFinanceOrAdmin(user)) {
      res.status(403).json({ message: "无权访问该受控归档分类" });
      return;
    }

    const root = getArchiveRoot();
    const fullPath = path.resolve(root, rec.relativePath);
    if (!fullPath.startsWith(path.resolve(root))) {
      res.status(403).json({ message: "非法路径" });
      return;
    }
    const buf = await readFile(fullPath).catch(() => null);
    if (!buf) {
      res.status(404).json({ message: "磁盘物理文件不存在" });
      return;
    }

    const inline = req.query.inline === "1";
    const encoded = encodeURIComponent(rec.storedFileName);
    res.setHeader("Content-Type", rec.mimeType || "application/octet-stream");
    res.setHeader("Content-Disposition", `${inline ? "inline" : "attachment"}; filename*=UTF-8''${encoded}`);
    res.send(buf);
  }));

  app.delete("/api/archive-vault/files/:id", requireAuth, asyncRoute(async (req: Request, res: Response) => {
    const store = getStore();
    const user = store.users.find((u) => u.id === req.user!.id);
    if (!user) { res.status(404).json({ ok: false, message: "账号不存在" }); return; }

    const ledger = await readLedger();
    const idx = ledger.findIndex((f) => f.id === String(req.params.id || ""));
    if (idx < 0) { res.status(404).json({ ok: false, message: "未找到该归档记录" }); return; }
    const rec = ledger[idx];

    if (rec.protected && !isFinanceOrAdmin(user)) {
      res.status(403).json({ ok: false, message: "该分类已开启长期归档防误删保护，仅管理员可删除" });
      return;
    }

    const root = getArchiveRoot();
    const fullPath = path.resolve(root, rec.relativePath);
    if (fullPath.startsWith(path.resolve(root))) {
      await rm(fullPath, { force: true }).catch(() => undefined);
    }
    ledger.splice(idx, 1);
    await saveLedger(ledger);
    res.json({ ok: true });
  }));
}
