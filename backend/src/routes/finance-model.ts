// === CUSTOM: Company Unified Financial Model (Shared FX, L3 PI Margin Gate, Order Budget vs Actual P&L) ===
import { randomUUID } from "node:crypto";
import type { Express, Request, Response } from "express";
import { requireAuth } from "../auth.js";
import { readJsonSetting, writeJsonSetting } from "../json-settings.js";
import { getQuoteGovernanceRepository } from "../mysql-store/quote-governance.js";
import { asyncRoute } from "../server-core.js";
import { getStore } from "../store.js";
import type { User } from "../types.js";
import type { QuoteApprovalTicket } from "../types/quote-governance.js";

const FINANCE_CONFIG_KEY = "custom_company_finance_config_v1";
const ORDER_PNL_MAP_KEY = "custom_order_pnl_map_v1";

export interface CompanyFinanceConfig {
  fxRates: Record<string, number>;
  fxReviewThresholdPct: number;
  minMarginStdPct: number;
  minMarginSpecPct: number;
  lockLowMarginPi: boolean;
  freeSampleSpools: number;
  sampleRefundBulkSpools: number;
  sampleRefundMaxSpools: number;
  quoteValidityDays: number;
  lastReviewedAt: string;
  reviewedBy: string;
  updatedAt: string;
}

export interface OrderActualPnlEntry {
  orderId: string;
  actualReceivedCur: number;
  actualSettlementFx: number;
  actualPurchaseCostRmb: number;
  actualFreightRmb: number;
  actualBankAndMiscFeeRmb: number;
  actualTaxRebateRmb: number;
  sampleCreditRmb: number;
  note: string;
  updatedBy: string;
  updatedAt: string;
}

function defaultFinanceConfig(): CompanyFinanceConfig {
  return {
    fxRates: {
      USD: 6.65,
      EUR: 7.82,
      GBP: 9.15,
      AUD: 4.72,
      JPY: 0.048,
      CNY: 1.0
    },
    fxReviewThresholdPct: 1.5,
    minMarginStdPct: 12,
    minMarginSpecPct: 20,
    lockLowMarginPi: true,
    freeSampleSpools: 5,
    sampleRefundBulkSpools: 500,
    sampleRefundMaxSpools: 10,
    quoteValidityDays: 7,
    lastReviewedAt: new Date().toISOString(),
    reviewedBy: "系统默认 (Master SOP v3.10)",
    updatedAt: new Date().toISOString()
  };
}

function canManageFinance(user?: User | null): boolean {
  if (!user) return false;
  if (["manager", "admin", "super_admin"].includes(user.role)) return true;
  const email = (user.email || "").toLowerCase();
  const name = (user.name || "").toLowerCase();
  return email.includes("finance") || name.includes("财务");
}

async function getFinanceConfig(): Promise<CompanyFinanceConfig> {
  const base = defaultFinanceConfig();
  const stored = await readJsonSetting<Partial<CompanyFinanceConfig> | null>(FINANCE_CONFIG_KEY, null);
  if (!stored) return base;
  return {
    ...base,
    ...stored,
    fxRates: { ...base.fxRates, ...(stored.fxRates || {}) }
  };
}

async function getOrderPnlMap(): Promise<Record<string, OrderActualPnlEntry>> {
  const stored = await readJsonSetting<Record<string, OrderActualPnlEntry> | null>(ORDER_PNL_MAP_KEY, null);
  return stored && typeof stored === "object" ? stored : {};
}

function r2(n: number): number {
  return Math.round((Number(n) || 0) * 100) / 100;
}

export function registerFinanceModelRoutes(app: Express) {
  // 1) 全站统一财务基准（汇率、红线、L3 强锁开关）
  app.get("/api/finance-model/config", requireAuth, asyncRoute(async (req: Request, res: Response) => {
    const store = getStore();
    const user = store.users.find((u) => u.id === req.user!.id);
    const config = await getFinanceConfig();
    res.json({
      ok: true,
      canManage: canManageFinance(user),
      config
    });
  }));

  app.put("/api/finance-model/config", requireAuth, asyncRoute(async (req: Request, res: Response) => {
    const store = getStore();
    const user = store.users.find((u) => u.id === req.user!.id);
    if (!canManageFinance(user)) {
      res.status(403).json({ message: "仅财务、主管或管理员可修改公司统一财务基准" });
      return;
    }
    const current = await getFinanceConfig();
    const body = (req.body || {}) as Partial<CompanyFinanceConfig>;
    const nextRates: Record<string, number> = { ...current.fxRates };
    if (body.fxRates && typeof body.fxRates === "object") {
      for (const [cur, val] of Object.entries(body.fxRates)) {
        const num = Number(val);
        if (Number.isFinite(num) && num > 0 && num < 100000) {
          nextRates[cur.toUpperCase()] = Number(num.toFixed(4));
        }
      }
    }
    nextRates.CNY = 1;
    const now = new Date().toISOString();
    const next: CompanyFinanceConfig = {
      ...current,
      fxRates: nextRates,
      fxReviewThresholdPct: Number.isFinite(Number(body.fxReviewThresholdPct)) ? Math.max(0.1, Number(body.fxReviewThresholdPct)) : current.fxReviewThresholdPct,
      minMarginStdPct: Number.isFinite(Number(body.minMarginStdPct)) ? Math.max(0, Math.min(80, Number(body.minMarginStdPct))) : current.minMarginStdPct,
      minMarginSpecPct: Number.isFinite(Number(body.minMarginSpecPct)) ? Math.max(0, Math.min(80, Number(body.minMarginSpecPct))) : current.minMarginSpecPct,
      lockLowMarginPi: typeof body.lockLowMarginPi === "boolean" ? body.lockLowMarginPi : current.lockLowMarginPi,
      freeSampleSpools: Number.isFinite(Number(body.freeSampleSpools)) ? Math.max(0, Math.round(Number(body.freeSampleSpools))) : current.freeSampleSpools,
      sampleRefundBulkSpools: Number.isFinite(Number(body.sampleRefundBulkSpools)) ? Math.max(0, Math.round(Number(body.sampleRefundBulkSpools))) : current.sampleRefundBulkSpools,
      sampleRefundMaxSpools: Number.isFinite(Number(body.sampleRefundMaxSpools)) ? Math.max(0, Math.round(Number(body.sampleRefundMaxSpools))) : current.sampleRefundMaxSpools,
      quoteValidityDays: Number.isFinite(Number(body.quoteValidityDays)) ? Math.max(1, Math.round(Number(body.quoteValidityDays))) : current.quoteValidityDays,
      lastReviewedAt: now,
      reviewedBy: user?.name || "财务/管理员",
      updatedAt: now
    };
    await writeJsonSetting(FINANCE_CONFIG_KEY, next);
    res.json({ ok: true, config: next });
  }));

  // 2) L3 低毛利转正式 PI 门禁校验
  app.get("/api/finance-model/pi-gate", requireAuth, asyncRoute(async (req: Request, res: Response) => {
    const store = getStore();
    const user = store.users.find((u) => u.id === req.user!.id);
    if (!user) { res.status(404).json({ message: "账号不存在" }); return; }

    const config = await getFinanceConfig();
    const quoteCode = String(req.query.quoteCode || "").trim();
    const marginRealPct = Number(req.query.marginRealPct ?? 0);
    const hasSpecialty = String(req.query.hasSpecialty || "") === "true" || String(req.query.hasSpecialty || "") === "1";
    const requiredFloor = hasSpecialty ? config.minMarginSpecPct : config.minMarginStdPct;

    if (!config.lockLowMarginPi || marginRealPct >= requiredFloor) {
      res.json({
        ok: true,
        allowed: true,
        requiredFloor,
        marginRealPct,
        reason: "毛利率符合公司红线，允许直接生成正式 PI"
      });
      return;
    }

    const repo = getQuoteGovernanceRepository();
    const effectiveTeam = user.teamId && user.teamId !== "all"
      ? user.teamId
      : store.users.find((u) => u.teamId && u.teamId !== "all")?.teamId || "team_export";
    const tickets = await repo.listApprovals({ teamId: effectiveTeam });
    const matching = tickets.filter((t) => t.quoteCode === quoteCode && t.type === "LOW_MARGIN");
    const approved = matching.find((t) => t.status === "APPROVED");
    const pending = matching.find((t) => t.status === "PENDING");

    if (approved) {
      res.json({
        ok: true,
        allowed: true,
        requiredFloor,
        marginRealPct,
        approvedTicketId: approved.id,
        approverName: approved.approverName,
        reason: `已获 ${approved.approverName || "主管/财务"} L3 审批放行`
      });
      return;
    }

    res.json({
      ok: true,
      allowed: false,
      requiredFloor,
      marginRealPct,
      pendingTicketId: pending?.id || "",
      message: pending
        ? `报价 ${quoteCode} 的 L3 低毛利审批单正在等待主管/财务审核，通过后即可生成正式 PI`
        : `当前净毛利 ${marginRealPct.toFixed(1)}% 低于${hasSpecialty ? "特种/工程料" : "常规料"}红线 ${requiredFloor}%，已触发 L3 财务风控强锁`
    });
  }));

  // 提交 L3 低毛利转 PI 审批单（写入 quote-governance 审批队列）
  app.post("/api/finance-model/pi-gate/request", requireAuth, asyncRoute(async (req: Request, res: Response) => {
    const store = getStore();
    const user = store.users.find((u) => u.id === req.user!.id);
    if (!user) { res.status(404).json({ message: "账号不存在" }); return; }

    const config = await getFinanceConfig();
    const quoteCode = String(req.body?.quoteCode || "").trim();
    const company = String(req.body?.company || "").trim() || "未命名客户";
    const currency = String(req.body?.currency || "USD").trim();
    const quoteTotalCur = Number(req.body?.quoteTotalCur || 0);
    const marginRealPct = Number(req.body?.marginRealPct || 0);
    const discountPct = Number(req.body?.discountPct || 0);
    const hasSpecialty = Boolean(req.body?.hasSpecialty);
    const reasonNote = String(req.body?.reason || "").trim();
    if (!quoteCode) { res.status(400).json({ message: "缺少报价编号 quoteCode" }); return; }

    const requiredMarginPct = hasSpecialty ? config.minMarginSpecPct : config.minMarginStdPct;
    const effectiveTeam = user.teamId && user.teamId !== "all"
      ? user.teamId
      : store.users.find((u) => u.teamId && u.teamId !== "all")?.teamId || "team_export";
    const repo = getQuoteGovernanceRepository();
    const existing = (await repo.listApprovals({ teamId: effectiveTeam })).find(
      (t) => t.quoteCode === quoteCode && t.type === "LOW_MARGIN" && t.status === "PENDING"
    );
    if (existing) {
      res.json({ ok: true, duplicated: true, ticket: existing });
      return;
    }

    const now = new Date().toISOString();
    const ticket: QuoteApprovalTicket = {
      id: `qap_${randomUUID().slice(0, 12)}`,
      teamId: effectiveTeam,
      type: "LOW_MARGIN",
      quoteId: String(req.body?.quoteId || quoteCode),
      quoteCode,
      version: 1,
      company,
      currency,
      quoteTotalCur: r2(quoteTotalCur),
      marginRealPct: r2(marginRealPct),
      requiredMarginPct,
      discountPct: r2(discountPct),
      aiRisk: `L3 转正式 PI 红线拦截：${hasSpecialty ? "特种料" : "常规料"}净毛利 ${marginRealPct.toFixed(1)}% < ${requiredMarginPct}%${reasonNote ? ` ｜ 业务申请说明：${reasonNote}` : ""}`,
      status: "PENDING",
      requesterId: user.id,
      requesterName: user.name,
      approverId: "",
      approverName: "",
      decisionNote: "",
      createdAt: now,
      updatedAt: now
    };
    await repo.upsertPendingApproval(ticket);
    res.json({ ok: true, duplicated: false, ticket });
  }));

  // 3) 订单预算 vs 实际净利润核算（P&L 复盘）
  app.get("/api/finance-model/order-pnl", requireAuth, asyncRoute(async (req: Request, res: Response) => {
    const store = getStore();
    const user = store.users.find((u) => u.id === req.user!.id);
    if (!user) { res.status(404).json({ message: "账号不存在" }); return; }

    const isFinanceOrSup = canManageFinance(user);
    const config = await getFinanceConfig();
    const pnlMap = await getOrderPnlMap();

    const visibleOrders = store.orders.filter((o) => {
      if (isFinanceOrSup) return user.role === "super_admin" || user.teamId === "all" || o.teamId === user.teamId;
      return o.ownerId === user.id;
    });

    const rows = visibleOrders.map((order) => {
      const currency = (order.currency || "USD").toUpperCase();
      const budgetFx = config.fxRates[currency] || (currency === "USD" ? 6.65 : 1);
      // 自动关联客户/报价台账中的预估成本快照
      const matchedQuote = store.quickQuoteRecords.find(
        (q) =>
          (order.customerId && q.customerId === order.customerId) ||
          (order.customerName && q.company && q.company.toLowerCase() === order.customerName.toLowerCase())
      );

      const orderAmountCur = Number(order.amount || 0);
      const budgetRevenueRmb = matchedQuote?.quoteTotalRmb ? Number(matchedQuote.quoteTotalRmb) : r2(orderAmountCur * budgetFx);
      const budgetProfitRmb = matchedQuote?.profitRmb ? Number(matchedQuote.profitRmb) : r2(budgetRevenueRmb * (config.minMarginStdPct / 100));
      const budgetCostRmb = r2(Math.max(0, budgetRevenueRmb - budgetProfitRmb));
      const budgetMarginPct = budgetRevenueRmb > 0 ? r2((budgetProfitRmb / budgetRevenueRmb) * 100) : 0;

      const actual = pnlMap[order.id] || null;
      const hasActual = Boolean(actual);
      const actualReceivedCur = actual ? Number(actual.actualReceivedCur || 0) : orderAmountCur;
      const actualSettlementFx = actual ? Number(actual.actualSettlementFx || budgetFx) : budgetFx;
      const actualRevenueRmb = r2(actualReceivedCur * actualSettlementFx);
      const actualTotalCostRmb = actual
        ? r2(
            Number(actual.actualPurchaseCostRmb || 0) +
              Number(actual.actualFreightRmb || 0) +
              Number(actual.actualBankAndMiscFeeRmb || 0) +
              Number(actual.sampleCreditRmb || 0) -
              Number(actual.actualTaxRebateRmb || 0)
          )
        : 0;
      const actualProfitRmb = hasActual ? r2(actualRevenueRmb - actualTotalCostRmb) : 0;
      const actualMarginPct = hasActual && actualRevenueRmb > 0 ? r2((actualProfitRmb / actualRevenueRmb) * 100) : 0;
      const varianceRmb = hasActual ? r2(actualProfitRmb - budgetProfitRmb) : 0;
      const fxVarianceRmb = hasActual ? r2(actualReceivedCur * (actualSettlementFx - budgetFx)) : 0;

      return {
        orderId: order.id,
        orderNo: order.orderNo,
        customerName: order.customerName,
        ownerName: store.users.find((u) => u.id === order.ownerId)?.name || order.ownerId,
        status: order.status,
        currency,
        orderAmountCur: r2(orderAmountCur),
        linkedQuoteCode: matchedQuote?.quoteCode || "",
        budgetFx,
        budgetRevenueRmb: r2(budgetRevenueRmb),
        budgetCostRmb,
        budgetProfitRmb: r2(budgetProfitRmb),
        budgetMarginPct,
        hasActual,
        actual,
        actualRevenueRmb,
        actualTotalCostRmb,
        actualProfitRmb,
        actualMarginPct,
        varianceRmb,
        fxVarianceRmb,
        createdAt: order.createdAt
      };
    });

    const settled = rows.filter((r) => r.hasActual);
    const totalBudgetRevenueRmb = r2(rows.reduce((s, r) => s + r.budgetRevenueRmb, 0));
    const totalBudgetProfitRmb = r2(rows.reduce((s, r) => s + r.budgetProfitRmb, 0));
    const totalActualRevenueRmb = r2(settled.reduce((s, r) => s + r.actualRevenueRmb, 0));
    const totalActualProfitRmb = r2(settled.reduce((s, r) => s + r.actualProfitRmb, 0));
    const totalVarianceRmb = r2(settled.reduce((s, r) => s + r.varianceRmb, 0));
    const avgActualMarginPct = totalActualRevenueRmb > 0 ? r2((totalActualProfitRmb / totalActualRevenueRmb) * 100) : 0;

    res.json({
      ok: true,
      canManage: isFinanceOrSup,
      summary: {
        orderCount: rows.length,
        settledCount: settled.length,
        totalBudgetRevenueRmb,
        totalBudgetProfitRmb,
        totalActualRevenueRmb,
        totalActualProfitRmb,
        totalVarianceRmb,
        avgActualMarginPct
      },
      rows
    });
  }));

  app.put("/api/finance-model/order-pnl/:orderId", requireAuth, asyncRoute(async (req: Request, res: Response) => {
    const store = getStore();
    const user = store.users.find((u) => u.id === req.user!.id);
    if (!canManageFinance(user)) {
      res.status(403).json({ message: "仅财务、主管或管理员可录入订单实盘成本与结汇利润" });
      return;
    }
    const orderId = String(req.params.orderId || "").trim();
    const order = store.orders.find((o) => o.id === orderId);
    if (!order) { res.status(404).json({ message: "订单不存在" }); return; }

    const map = await getOrderPnlMap();
    const entry: OrderActualPnlEntry = {
      orderId,
      actualReceivedCur: r2(Number(req.body?.actualReceivedCur ?? order.amount ?? 0)),
      actualSettlementFx: Number(Number(req.body?.actualSettlementFx || 6.65).toFixed(4)),
      actualPurchaseCostRmb: r2(Number(req.body?.actualPurchaseCostRmb || 0)),
      actualFreightRmb: r2(Number(req.body?.actualFreightRmb || 0)),
      actualBankAndMiscFeeRmb: r2(Number(req.body?.actualBankAndMiscFeeRmb || 0)),
      actualTaxRebateRmb: r2(Number(req.body?.actualTaxRebateRmb || 0)),
      sampleCreditRmb: r2(Number(req.body?.sampleCreditRmb || 0)),
      note: String(req.body?.note || "").trim().slice(0, 500),
      updatedBy: user?.name || "财务",
      updatedAt: new Date().toISOString()
    };
    map[orderId] = entry;
    await writeJsonSetting(ORDER_PNL_MAP_KEY, map);
    res.json({ ok: true, entry });
  }));
}
