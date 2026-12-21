// === CUSTOM: P1 Quote Governance Routes (Version Snapshots & Low-Margin Approvals) ===
import { randomUUID } from "node:crypto";
import type { Express, Response } from "express";
import { requireAuth } from "../auth.js";
import { getQuoteGovernanceRepository } from "../mysql-store/quote-governance.js";
import { asyncRoute } from "../server-core.js";
import type { QuickQuoteRecord, QuickQuoteTeamRules } from "../types.js";
import type { QuoteApprovalTicket, QuoteVersionSnapshot } from "../types/quote-governance.js";

function isSupervisor(role?: string): boolean {
  return role === "manager" || role === "admin" || role === "super_admin";
}

/**
 * Called automatically when a QuickQuoteRecord is saved:
 * 1) Writes an immutable QuoteVersionSnapshot (v1, v2, v3...)
 * 2) Evaluates margin & discount redlines; if breached, creates/updates a PENDING approval ticket
 *    (AI annotates risk only — never auto-approves).
 */
export async function recordQuickQuoteGovernance(params: {
  record: QuickQuoteRecord;
  rules: QuickQuoteTeamRules;
  actorId: string;
  actorName: string;
}): Promise<{ version: number; approvalTriggered: boolean; approvalTicket: QuoteApprovalTicket | null }> {
  const { record, rules, actorId, actorName } = params;
  const repo = getQuoteGovernanceRepository();
  const now = new Date().toISOString();

  const version = await repo.nextVersionNumber(record.teamId, record.quoteCode);
  const itemsSummary = record.items
    .slice(0, 3)
    .map((i) => `${i.name}×${i.qty}`)
    .join("、") + (record.items.length > 3 ? ` 等${record.items.length}款` : "");

  const snap: QuoteVersionSnapshot = {
    id: `qv_${randomUUID().slice(0, 12)}`,
    teamId: record.teamId,
    quoteId: record.id,
    quoteCode: record.quoteCode,
    version,
    company: record.company || "未命名客户",
    countryName: record.countryName || record.countryCode || "",
    modeId: record.modeId || "FOB",
    currency: record.currency || "USD",
    quoteTotalCur: Number(record.quoteTotalCur) || 0,
    quoteTotalRmb: Number(record.quoteTotalRmb) || 0,
    profitRmb: Number(record.profitRmb) || 0,
    marginRealPct: Number(record.marginRealPct) || 0,
    discountPct: Number(record.discountPct) || 0,
    totalQty: Number(record.totalQty) || 0,
    itemsSummary,
    itemsJson: JSON.stringify(record.items || []),
    remark: record.remark || "",
    createdBy: actorId,
    createdByName: actorName,
    createdAt: now
  };
  await repo.addVersion(snap);

  const hasSpecialty = record.items.some((i) => Boolean(i.isSpecialty));
  const requiredMarginPct = hasSpecialty
    ? Number(rules.minMarginSpecPct || 30)
    : Number(rules.minMarginStdPct || 25);

  const isLowMargin = record.orderType === "BULK" && record.marginRealPct < requiredMarginPct;
  const isHighDiscount = record.discountPct >= 10;

  if (!isLowMargin && !isHighDiscount) {
    return { version, approvalTriggered: false, approvalTicket: null };
  }

  const riskReasons: string[] = [];
  if (isLowMargin) {
    const gap = (requiredMarginPct - record.marginRealPct).toFixed(1);
    riskReasons.push(
      `实际毛利率 ${record.marginRealPct.toFixed(1)}% 低于${hasSpecialty ? "特材" : "常规品"}红线 ${requiredMarginPct.toFixed(1)}%（低 ${gap} 个百分点）`
    );
  }
  if (isHighDiscount) {
    riskReasons.push(`报价折扣达 ${record.discountPct.toFixed(1)}%（≥10% 需主管复核）`);
  }

  const ticket = await repo.upsertPendingApproval({
    id: `qa_${randomUUID().slice(0, 12)}`,
    teamId: record.teamId,
    type: isLowMargin ? "LOW_MARGIN" : "DISCOUNT",
    quoteId: record.id,
    quoteCode: record.quoteCode,
    version,
    company: record.company || "未命名客户",
    currency: record.currency || "USD",
    quoteTotalCur: Number(record.quoteTotalCur) || 0,
    marginRealPct: Number(record.marginRealPct) || 0,
    requiredMarginPct,
    discountPct: Number(record.discountPct) || 0,
    aiRisk: `${riskReasons.join("；")}。AI 仅标注风险，请主管人工核对出厂成本与运费后决定是否放行。`,
    status: "PENDING",
    requesterId: actorId,
    requesterName: actorName,
    approverId: "",
    approverName: "",
    decisionNote: "",
    createdAt: now,
    updatedAt: now
  });

  return { version, approvalTriggered: true, approvalTicket: ticket };
}

export function registerQuoteGovernanceRoutes(app: Express): void {
  app.get(
    "/api/quote-governance/approvals",
    requireAuth,
    asyncRoute(async (req, res: Response) => {
      const user = req.user!;
      const repo = getQuoteGovernanceRepository();
      const manager = isSupervisor(user.role);
      const status = String(req.query.status || "all").trim();
      const items = await repo.listApprovals({
        teamId: user.teamId,
        ownerId: manager ? undefined : user.id,
        status
      });
      const pending = items.filter((a) => a.status === "PENDING");
      const history = items.filter((a) => a.status !== "PENDING");
      res.json({
        isSupervisor: manager,
        pending,
        history,
        stats: {
          pendingCount: pending.length,
          approvedCount: items.filter((a) => a.status === "APPROVED").length,
          rejectedCount: items.filter((a) => a.status === "REJECTED").length
        }
      });
    })
  );

  app.post(
    "/api/quote-governance/approvals/:id/decide",
    requireAuth,
    asyncRoute(async (req, res: Response) => {
      const user = req.user!;
      if (!isSupervisor(user.role)) {
        res.status(403).json({ error: "仅主管或管理员可执行低毛利/折扣审批" });
        return;
      }
      const decision = String(req.body?.decision || "").trim().toUpperCase();
      if (decision !== "APPROVED" && decision !== "REJECTED") {
        res.status(400).json({ error: "审批决定必须为 APPROVED 或 REJECTED" });
        return;
      }
      const decisionNote = String(req.body?.decisionNote || "").trim().slice(0, 500);
      const repo = getQuoteGovernanceRepository();
      const existing = await repo.getApprovalById(String(req.params.id || ""));
      if (!existing || existing.teamId !== user.teamId) {
        res.status(404).json({ error: "审批单不存在" });
        return;
      }
      const updated = await repo.decideApproval({
        id: existing.id,
        status: decision,
        approverId: user.id,
        approverName: user.name,
        decisionNote,
        updatedAt: new Date().toISOString()
      });
      res.json({ item: updated });
    })
  );

  app.get(
    "/api/quote-governance/versions",
    requireAuth,
    asyncRoute(async (req, res: Response) => {
      const user = req.user!;
      const repo = getQuoteGovernanceRepository();
      const manager = isSupervisor(user.role);
      const quoteCode = String(req.query.quoteCode || "").trim();
      const search = String(req.query.search || "").trim();
      const items = await repo.listVersions({
        teamId: user.teamId,
        ownerId: manager ? undefined : user.id,
        quoteCode,
        search
      });
      res.json({ items, total: items.length, isSupervisor: manager });
    })
  );
}
