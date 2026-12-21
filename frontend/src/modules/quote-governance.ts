/**
 * === CUSTOM: 报价风控审批 + 公司统一财务基准 + 订单真实净利润核算 (P&L) ===
 */
import { activateNavView, openModal } from "../prototype-api";
import { escapeHtml, qs } from "./shared";
import { api, toast } from "./ui";

interface QuoteApprovalTicket {
  id: string;
  type: "LOW_MARGIN" | "DISCOUNT";
  quoteId: string;
  quoteCode: string;
  version: number;
  company: string;
  currency: string;
  quoteTotalCur: number;
  marginRealPct: number;
  requiredMarginPct: number;
  discountPct: number;
  aiRisk: string;
  status: "PENDING" | "APPROVED" | "REJECTED";
  requesterName: string;
  approverName: string;
  decisionNote: string;
  createdAt: string;
  updatedAt: string;
}

interface QuoteVersionSnapshot {
  id: string;
  quoteCode: string;
  version: number;
  company: string;
  countryName: string;
  modeId: string;
  currency: string;
  quoteTotalCur: number;
  quoteTotalRmb: number;
  profitRmb: number;
  marginRealPct: number;
  discountPct: number;
  totalQty: number;
  itemsSummary: string;
  remark: string;
  createdByName: string;
  createdAt: string;
}

interface CompanyFinanceConfig {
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

interface OrderActualPnlEntry {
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

interface OrderPnlRow {
  orderId: string;
  orderNo: string;
  customerName: string;
  ownerName: string;
  status: string;
  currency: string;
  orderAmountCur: number;
  linkedQuoteCode: string;
  budgetFx: number;
  budgetRevenueRmb: number;
  budgetCostRmb: number;
  budgetProfitRmb: number;
  budgetMarginPct: number;
  hasActual: boolean;
  actual: OrderActualPnlEntry | null;
  actualRevenueRmb: number;
  actualTotalCostRmb: number;
  actualProfitRmb: number;
  actualMarginPct: number;
  varianceRmb: number;
  fxVarianceRmb: number;
  createdAt: string;
}

interface ApprovalsResponse {
  isSupervisor: boolean;
  pending: QuoteApprovalTicket[];
  history: QuoteApprovalTicket[];
  stats: { pendingCount: number; approvedCount: number; rejectedCount: number };
}

interface VersionsResponse {
  items: QuoteVersionSnapshot[];
  total: number;
  isSupervisor: boolean;
}

interface FinanceConfigResponse {
  ok: boolean;
  canManage: boolean;
  config: CompanyFinanceConfig;
}

interface OrderPnlResponse {
  ok: boolean;
  canManage: boolean;
  summary: {
    orderCount: number;
    settledCount: number;
    totalBudgetRevenueRmb: number;
    totalBudgetProfitRmb: number;
    totalActualRevenueRmb: number;
    totalActualProfitRmb: number;
    totalVarianceRmb: number;
    avgActualMarginPct: number;
  };
  rows: OrderPnlRow[];
}

let activeTab: "approvals" | "versions" | "finance-config" | "order-pnl" = "approvals";
let versionSearch = "";

function shortTime(iso?: string): string {
  return iso ? iso.replace("T", " ").slice(0, 16) : "-";
}

function fmtRmb(val: number): string {
  const sign = val < 0 ? "-" : "";
  return `${sign}¥${Math.abs(Math.round(val)).toLocaleString("en-US")}`;
}

export async function renderQuoteGovernance(): Promise<void> {
  const host = qs<HTMLElement>("#quote-governance");
  if (!host) return;

  try {
    const [appData, verData, finData, pnlData] = await Promise.all([
      api<ApprovalsResponse>("/api/quote-governance/approvals"),
      api<VersionsResponse>(`/api/quote-governance/versions?search=${encodeURIComponent(versionSearch.trim())}`),
      api<FinanceConfigResponse>("/api/finance-model/config"),
      api<OrderPnlResponse>("/api/finance-model/order-pnl")
    ]);

    const s = appData.stats;
    const fc = finData.config;
    const ps = pnlData.summary;

    host.innerHTML = `
      <div class="p0-wrap">
        <div class="p0-topbar">
          <div>
            <h1>报价风控 & 全站财务模型中心</h1>
            <p class="p0-sub">统一管理全站核算汇率（USD ${fc.fxRates.USD}）、L3 低毛利转 PI 强锁审批、报价版本快照，以及订单「预算 vs 实际净利润」复盘</p>
          </div>
          <div class="p0-actions">
            <button type="button" class="btn secondary" id="qgToQuoteBtn">前往快速报价</button>
            <button type="button" class="btn" id="qgRefreshBtn">刷新</button>
          </div>
        </div>

        <div class="p0-kpis p0-kpis-5">
          <div class="p0-kpi ${s.pendingCount > 0 ? "danger" : ""}">
            <span>待审批报价单</span>
            <b>${s.pendingCount}</b>
            <small>L3 低毛利 / 高折扣拦截</small>
          </div>
          <div class="p0-kpi brand">
            <span>全站核算汇率 (USD)</span>
            <b>${Number(fc.fxRates.USD || 6.65).toFixed(2)}</b>
            <small>偏离 ±${fc.fxReviewThresholdPct}% 复核 · 有效 ${fc.quoteValidityDays} 天</small>
          </div>
          <div class="p0-kpi">
            <span>L3 毛利红线 & 强锁</span>
            <b>${fc.minMarginStdPct}% / ${fc.minMarginSpecPct}%</b>
            <small>常规 / 特种 · ${fc.lockLowMarginPi ? "🔒 转 PI 已强锁" : "仅提醒"}</small>
          </div>
          <div class="p0-kpi">
            <span>已核算订单真实净利</span>
            <b>${fmtRmb(ps.totalActualProfitRmb)}</b>
            <small>已录入 ${ps.settledCount} / ${ps.orderCount} 单 · 均毛利 ${ps.avgActualMarginPct.toFixed(1)}%</small>
          </div>
          <div class="p0-kpi ${ps.totalVarianceRmb < 0 ? "warn" : ""}">
            <span>实际 vs 预算净利差</span>
            <b>${ps.totalVarianceRmb >= 0 ? "+" : ""}${fmtRmb(ps.totalVarianceRmb)}</b>
            <small>含汇兑损益与实付运费偏差</small>
          </div>
        </div>

        <div class="p0-filters">
          <button type="button" class="btn ${activeTab === "approvals" ? "" : "secondary"}" id="qgTabApprovals">
            L3 低毛利/折扣审批（待审 ${s.pendingCount}）
          </button>
          <button type="button" class="btn ${activeTab === "finance-config" ? "" : "secondary"}" id="qgTabFinanceConfig">
            公司统一财务基准（汇率/红线）
          </button>
          <button type="button" class="btn ${activeTab === "order-pnl" ? "" : "secondary"}" id="qgTabOrderPnl">
            订单实盘净利核算 P&L（${ps.settledCount}/${ps.orderCount}）
          </button>
          <button type="button" class="btn ${activeTab === "versions" ? "" : "secondary"}" id="qgTabVersions">
            报价版本快照（${verData.total}）
          </button>
          ${activeTab === "versions" ? `
            <input type="search" id="qgVerSearch" placeholder="按报价单号、客户名、产品名搜索版本快照…" value="${escapeHtml(versionSearch)}" />
            <button type="button" class="btn secondary" id="qgVerSearchBtn">搜索</button>
          ` : ""}
        </div>

        ${
          activeTab === "approvals"
            ? renderApprovalsTab(appData)
            : activeTab === "finance-config"
              ? renderFinanceConfigTab(finData)
              : activeTab === "order-pnl"
                ? renderOrderPnlTab(pnlData)
                : renderVersionsTab(verData)
        }
      </div>
    `;

    qs<HTMLButtonElement>("#qgToQuoteBtn", host)?.addEventListener("click", () => activateNavView("quick-quote"));
    qs<HTMLButtonElement>("#qgRefreshBtn", host)?.addEventListener("click", () => void renderQuoteGovernance());
    qs<HTMLButtonElement>("#qgTabApprovals", host)?.addEventListener("click", () => {
      activeTab = "approvals";
      void renderQuoteGovernance();
    });
    qs<HTMLButtonElement>("#qgTabFinanceConfig", host)?.addEventListener("click", () => {
      activeTab = "finance-config";
      void renderQuoteGovernance();
    });
    qs<HTMLButtonElement>("#qgTabOrderPnl", host)?.addEventListener("click", () => {
      activeTab = "order-pnl";
      void renderQuoteGovernance();
    });
    qs<HTMLButtonElement>("#qgTabVersions", host)?.addEventListener("click", () => {
      activeTab = "versions";
      void renderQuoteGovernance();
    });
    qs<HTMLButtonElement>("#qgVerSearchBtn", host)?.addEventListener("click", () => {
      versionSearch = qs<HTMLInputElement>("#qgVerSearch", host)?.value || "";
      void renderQuoteGovernance();
    });
    qs<HTMLInputElement>("#qgVerSearch", host)?.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        versionSearch = (e.target as HTMLInputElement).value;
        void renderQuoteGovernance();
      }
    });

    // L3 审批操作
    host.querySelectorAll<HTMLButtonElement>("[data-decide]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const id = btn.dataset.id || "";
        const decision = btn.dataset.decide as "APPROVED" | "REJECTED";
        const note = window.prompt(
          decision === "APPROVED" ? "输入批准备注（可选，如：战略老客特批放行）" : "请输入驳回原因（如：请调高单价或核对运费）",
          ""
        );
        if (note === null) return;
        try {
          await api(`/api/quote-governance/approvals/${encodeURIComponent(id)}/decide`, {
            method: "POST",
            body: JSON.stringify({ decision, decisionNote: note })
          });
          toast(decision === "APPROVED" ? "已批准放行该报价（业务员现可生成正式 PI）" : "已驳回该报价", "success");
          void renderQuoteGovernance();
        } catch (err) {
          toast(err instanceof Error ? err.message : "审批操作失败", "error");
        }
      });
    });

    // 保存公司统一财务基准
    qs<HTMLButtonElement>("#qgSaveFinanceConfigBtn", host)?.addEventListener("click", async () => {
      const payload = {
        fxRates: {
          USD: Number(qs<HTMLInputElement>("#fcFxUSD", host)?.value || 6.65),
          EUR: Number(qs<HTMLInputElement>("#fcFxEUR", host)?.value || 7.82),
          GBP: Number(qs<HTMLInputElement>("#fcFxGBP", host)?.value || 9.15),
          AUD: Number(qs<HTMLInputElement>("#fcFxAUD", host)?.value || 4.72),
          JPY: Number(qs<HTMLInputElement>("#fcFxJPY", host)?.value || 0.048),
          CNY: 1
        },
        fxReviewThresholdPct: Number(qs<HTMLInputElement>("#fcFxThreshold", host)?.value || 1.5),
        minMarginStdPct: Number(qs<HTMLInputElement>("#fcMinStd", host)?.value || 12),
        minMarginSpecPct: Number(qs<HTMLInputElement>("#fcMinSpec", host)?.value || 20),
        lockLowMarginPi: Boolean(qs<HTMLInputElement>("#fcLockPi", host)?.checked),
        freeSampleSpools: Number(qs<HTMLInputElement>("#fcFreeSpools", host)?.value || 5),
        sampleRefundBulkSpools: Number(qs<HTMLInputElement>("#fcRefundBulk", host)?.value || 500),
        sampleRefundMaxSpools: Number(qs<HTMLInputElement>("#fcRefundMax", host)?.value || 10),
        quoteValidityDays: Number(qs<HTMLInputElement>("#fcValidityDays", host)?.value || 7)
      };
      try {
        await api("/api/finance-model/config", { method: "PUT", body: JSON.stringify(payload) });
        toast("公司统一财务基准已保存，全站快速报价与风控已实时同步", "success");
        void renderQuoteGovernance();
      } catch (err) {
        toast(err instanceof Error ? err.message : "保存财务基准失败", "error");
      }
    });

    // 订单实盘成本录入弹窗
    host.querySelectorAll<HTMLButtonElement>("[data-edit-pnl]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const orderId = btn.dataset.editPnl || "";
        const row = pnlData.rows.find((r) => r.orderId === orderId);
        if (!row) return;
        openOrderPnlModal(row);
      });
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "加载报价风控与财务模型中心失败";
    toast(msg, "error");
    host.innerHTML = `<div class="p0-wrap"><div class="p0-empty">加载失败：${escapeHtml(msg)}</div></div>`;
  }
}

function openOrderPnlModal(row: OrderPnlRow) {
  const a = row.actual;
  const html = `
    <div style="display:grid;gap:12px;font-size:12.5px;">
      <div style="padding:9px 12px;border-radius:8px;background:#f8fafc;border:1px solid #e2e8f0;">
        <b>${escapeHtml(row.orderNo)} · ${escapeHtml(row.customerName)}</b>
        <div style="color:#64748b;margin-top:3px;">
          订单额：${escapeHtml(row.currency)} ${row.orderAmountCur.toFixed(2)} · 预算汇率 ${row.budgetFx} · 预算营收 ${fmtRmb(row.budgetRevenueRmb)} · 预算净利 ${fmtRmb(row.budgetProfitRmb)}（${row.budgetMarginPct.toFixed(1)}%）
        </div>
      </div>
      <div style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px;">
        <label style="display:grid;gap:4px;"><span>实收外币金额 (${escapeHtml(row.currency)})</span><input id="pnlRecvCur" type="number" step="0.01" value="${a ? a.actualReceivedCur : row.orderAmountCur}" /></label>
        <label style="display:grid;gap:4px;"><span>实际结汇汇率</span><input id="pnlSettleFx" type="number" step="0.0001" value="${a ? a.actualSettlementFx : row.budgetFx}" /></label>
        <label style="display:grid;gap:4px;"><span>实际工厂采购成本 (RMB)</span><input id="pnlPurchRmb" type="number" step="0.01" value="${a ? a.actualPurchaseCostRmb : row.budgetCostRmb}" /></label>
        <label style="display:grid;gap:4px;"><span>实际支付运费/港杂/清关 (RMB)</span><input id="pnlFreightRmb" type="number" step="0.01" value="${a ? a.actualFreightRmb : 0}" /></label>
        <label style="display:grid;gap:4px;"><span>银行手续费/其他杂费 (RMB)</span><input id="pnlFeeRmb" type="number" step="0.01" value="${a ? a.actualBankAndMiscFeeRmb : 0}" /></label>
        <label style="display:grid;gap:4px;"><span>实际出口退税抵扣 (RMB，增加利润)</span><input id="pnlRebateRmb" type="number" step="0.01" value="${a ? a.actualTaxRebateRmb : 0}" /></label>
        <label style="display:grid;gap:4px;"><span>大货抵扣历史样品费 (RMB)</span><input id="pnlSampleRmb" type="number" step="0.01" value="${a ? a.sampleCreditRmb : 0}" /></label>
        <label style="display:grid;gap:4px;"><span>核算备注</span><input id="pnlNote" type="text" value="${escapeHtml(a?.note || "")}" placeholder="如：科雷迪实付+宝之隆账单" /></label>
      </div>
    </div>
  `;
  openModal(
    `订单实盘净利润核算 · ${row.orderNo}`,
    html,
    `<button type="button" class="btn" data-close-modal>取消</button><button type="button" class="btn btn-primary" id="pnlSaveBtn">保存核算结果</button>`
  );
  qs<HTMLButtonElement>("#pnlSaveBtn")?.addEventListener("click", async () => {
    try {
      await api(`/api/finance-model/order-pnl/${encodeURIComponent(row.orderId)}`, {
        method: "PUT",
        body: JSON.stringify({
          actualReceivedCur: Number(qs<HTMLInputElement>("#pnlRecvCur")?.value || 0),
          actualSettlementFx: Number(qs<HTMLInputElement>("#pnlSettleFx")?.value || row.budgetFx),
          actualPurchaseCostRmb: Number(qs<HTMLInputElement>("#pnlPurchRmb")?.value || 0),
          actualFreightRmb: Number(qs<HTMLInputElement>("#pnlFreightRmb")?.value || 0),
          actualBankAndMiscFeeRmb: Number(qs<HTMLInputElement>("#pnlFeeRmb")?.value || 0),
          actualTaxRebateRmb: Number(qs<HTMLInputElement>("#pnlRebateRmb")?.value || 0),
          sampleCreditRmb: Number(qs<HTMLInputElement>("#pnlSampleRmb")?.value || 0),
          note: qs<HTMLInputElement>("#pnlNote")?.value || ""
        })
      });
      document.querySelector<HTMLButtonElement>("[data-close-modal]")?.click();
      toast("订单实盘净利润核算已保存", "success");
      void renderQuoteGovernance();
    } catch (err) {
      toast(err instanceof Error ? err.message : "保存核算失败", "error");
    }
  });
}

function renderFinanceConfigTab(data: FinanceConfigResponse): string {
  const c = data.config;
  const dis = data.canManage ? "" : "disabled";
  return `
    <div class="p0-card">
      <div class="p0-card-head">
        <b>公司统一核算汇率与风控红线（全站单一数据源）</b>
        <small>上次复核：${escapeHtml(c.reviewedBy || "-")} · ${shortTime(c.lastReviewedAt)}</small>
      </div>
      <div class="p0-card-body" style="display:grid;gap:14px;">
        <div style="display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px;">
          <label style="display:grid;gap:4px;font-size:12px;"><span>USD 美元核算汇率（Master SOP 默认 6.65）</span><input id="fcFxUSD" type="number" step="0.01" value="${c.fxRates.USD ?? 6.65}" ${dis} /></label>
          <label style="display:grid;gap:4px;font-size:12px;"><span>EUR 欧元核算汇率</span><input id="fcFxEUR" type="number" step="0.01" value="${c.fxRates.EUR ?? 7.82}" ${dis} /></label>
          <label style="display:grid;gap:4px;font-size:12px;"><span>GBP 英镑核算汇率</span><input id="fcFxGBP" type="number" step="0.01" value="${c.fxRates.GBP ?? 9.15}" ${dis} /></label>
          <label style="display:grid;gap:4px;font-size:12px;"><span>AUD 澳元核算汇率</span><input id="fcFxAUD" type="number" step="0.01" value="${c.fxRates.AUD ?? 4.72}" ${dis} /></label>
          <label style="display:grid;gap:4px;font-size:12px;"><span>JPY 日元核算汇率</span><input id="fcFxJPY" type="number" step="0.001" value="${c.fxRates.JPY ?? 0.048}" ${dis} /></label>
          <label style="display:grid;gap:4px;font-size:12px;"><span>每周一汇率偏离复核阈值 (%)</span><input id="fcFxThreshold" type="number" step="0.1" value="${c.fxReviewThresholdPct}" ${dis} /></label>
        </div>
        <div style="display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px;padding-top:10px;border-top:1px solid #eef2f6;">
          <label style="display:grid;gap:4px;font-size:12px;"><span>L3 常规料最低净毛利红线 (%)</span><input id="fcMinStd" type="number" step="0.5" value="${c.minMarginStdPct}" ${dis} /></label>
          <label style="display:grid;gap:4px;font-size:12px;"><span>L3 特种/工程料最低净毛利红线 (%)</span><input id="fcMinSpec" type="number" step="0.5" value="${c.minMarginSpecPct}" ${dis} /></label>
          <label style="display:grid;gap:4px;font-size:12px;"><span>报价默认有效期 (天)</span><input id="fcValidityDays" type="number" step="1" value="${c.quoteValidityDays}" ${dis} /></label>
          <label style="display:grid;gap:4px;font-size:12px;"><span>常规料免费样品额度 (卷)</span><input id="fcFreeSpools" type="number" step="1" value="${c.freeSampleSpools}" ${dis} /></label>
          <label style="display:grid;gap:4px;font-size:12px;"><span>大货退样品费起订门槛 (卷)</span><input id="fcRefundBulk" type="number" step="50" value="${c.sampleRefundBulkSpools}" ${dis} /></label>
          <label style="display:grid;gap:4px;font-size:12px;"><span>大货退样品费上限 (卷)</span><input id="fcRefundMax" type="number" step="1" value="${c.sampleRefundMaxSpools}" ${dis} /></label>
        </div>
        <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;padding-top:8px;border-top:1px solid #eef2f6;">
          <label style="display:flex;align-items:center;gap:8px;font-size:13px;font-weight:600;cursor:pointer;">
            <input type="checkbox" id="fcLockPi" ${c.lockLowMarginPi ? "checked" : ""} ${dis} />
            <span>🔒 开启 L3 低毛利转正式 PI 强锁（低于毛利红线必须经主管/财务审批通过后才允许生成 PI）</span>
          </label>
          ${data.canManage ? `<button type="button" class="btn btn-primary" id="qgSaveFinanceConfigBtn">保存并全站生效</button>` : `<span class="p0-badge gray">仅财务/主管/管理员可修改</span>`}
        </div>
      </div>
    </div>
  `;
}

function renderOrderPnlTab(data: OrderPnlResponse): string {
  return `
    <div class="p0-card">
      <div class="p0-card-head">
        <b>订单「预算毛利 vs 实际净利润」财务复盘台账（${data.rows.length} 单）</b>
        <small>对比报价时预估毛利与财务实际结汇、采购、运费、退税后的真实净利，自动揪出汇损与运费超支</small>
      </div>
      <div class="p0-table-wrap">
        ${data.rows.length === 0
          ? `<div class="p0-empty">暂无订单记录；在单证平台将 PI 转为正式订单后，此处将自动生成预算成本快照并支持财务录入实盘利润。</div>`
          : `<table class="p0-table">
              <thead>
                <tr>
                  <th>订单号 / 关联报价</th>
                  <th>客户 / 负责人</th>
                  <th>订单外币额</th>
                  <th>预算毛利 (RMB)</th>
                  <th>实际净利 (RMB)</th>
                  <th>净利偏差 / 汇兑损益</th>
                  <th>状态</th>
                  <th>操作</th>
                </tr>
              </thead>
              <tbody>
                ${data.rows.map((r) => `
                  <tr>
                    <td><b>${escapeHtml(r.orderNo)}</b>${r.linkedQuoteCode ? `<div style="font-size:11px;color:#0f766e;">报价 ${escapeHtml(r.linkedQuoteCode)}</div>` : ""}</td>
                    <td><b>${escapeHtml(r.customerName)}</b><div style="font-size:11px;color:#64748b;">${escapeHtml(r.ownerName)}</div></td>
                    <td>${escapeHtml(r.currency)} ${r.orderAmountCur.toFixed(2)}<div style="font-size:11px;color:#64748b;">基准汇率 ${r.budgetFx}</div></td>
                    <td><b>${fmtRmb(r.budgetProfitRmb)}</b><div style="font-size:11px;color:#64748b;">${r.budgetMarginPct.toFixed(1)}%</div></td>
                    <td>${r.hasActual ? `<b>${fmtRmb(r.actualProfitRmb)}</b><div style="font-size:11px;color:${r.actualMarginPct >= 12 ? "#166534" : "#dc2626"};">${r.actualMarginPct.toFixed(1)}%</div>` : `<span class="p0-badge gray">待财务录入</span>`}</td>
                    <td>${r.hasActual ? `<b style="color:${r.varianceRmb >= 0 ? "#166534" : "#dc2626"};">${r.varianceRmb >= 0 ? "+" : ""}${fmtRmb(r.varianceRmb)}</b><div style="font-size:11px;color:#64748b;">汇差 ${r.fxVarianceRmb >= 0 ? "+" : ""}${fmtRmb(r.fxVarianceRmb)}</div>` : "-"}</td>
                    <td><span class="p0-badge blue">${escapeHtml(r.status)}</span></td>
                    <td>${data.canManage ? `<button type="button" class="btn secondary" data-edit-pnl="${escapeHtml(r.orderId)}">${r.hasActual ? "修改实盘" : "录入实盘"}</button>` : "-"}</td>
                  </tr>
                `).join("")}
              </tbody>
            </table>`
        }
      </div>
    </div>
  `;
}

function renderApprovalsTab(data: ApprovalsResponse): string {
  return `
    <div class="p0-card">
      <div class="p0-card-head">
        <b>待审批报价（${data.pending.length}）</b>
        <small>${data.isSupervisor ? "您拥有主管/财务审批权限" : "当前为业务员视角，仅主管/财务/管理员可审批"}</small>
      </div>
      <div class="p0-card-body">
        ${data.pending.length === 0
          ? `<div class="p0-empty">暂无待审批的低毛利或高折扣报价。</div>`
          : `<div class="p0-alert-list">
              ${data.pending.map((item) => `
                <div class="p0-alert-item danger">
                  <div style="display:grid;gap:4px;">
                    <div>
                      <span class="p0-badge red">${item.type === "LOW_MARGIN" ? "L3 低毛利拦截" : "高折扣复核"}</span>
                      <b style="display:inline;margin-left:6px;">${escapeHtml(item.quoteCode)} · v${item.version} · ${escapeHtml(item.company)}</b>
                    </div>
                    <p><b>风险标注：</b>${escapeHtml(item.aiRisk)}</p>
                    <p>报价总额：<b>${escapeHtml(item.currency)} ${item.quoteTotalCur.toFixed(2)}</b> · 实际毛利 <b>${item.marginRealPct.toFixed(1)}%</b>（红线 ${item.requiredMarginPct.toFixed(1)}%）· 折扣 ${item.discountPct.toFixed(1)}% · 提交人 ${escapeHtml(item.requesterName)} · ${shortTime(item.updatedAt)}</p>
                  </div>
                  ${data.isSupervisor ? `
                    <div style="display:flex;gap:6px;flex-shrink:0;">
                      <button type="button" class="btn" data-id="${escapeHtml(item.id)}" data-decide="APPROVED">批准放行</button>
                      <button type="button" class="btn secondary" data-id="${escapeHtml(item.id)}" data-decide="REJECTED">驳回</button>
                    </div>
                  ` : `<span class="p0-badge amber">待主管审批</span>`}
                </div>
              `).join("")}
            </div>`
        }
      </div>
    </div>

    <div class="p0-card">
      <div class="p0-card-head">
        <b>审批历史（${data.history.length}）</b>
      </div>
      <div class="p0-table-wrap">
        ${data.history.length === 0
          ? `<div class="p0-empty">暂无历史审批记录。</div>`
          : `<table class="p0-table">
              <thead>
                <tr>
                  <th>报价单号 / 版本</th>
                  <th>客户</th>
                  <th>总额 / 毛利率</th>
                  <th>状态</th>
                  <th>审批人 / 意见</th>
                  <th>处理时间</th>
                </tr>
              </thead>
              <tbody>
                ${data.history.map((h) => `
                  <tr>
                    <td><b>${escapeHtml(h.quoteCode)}</b> <span class="p0-badge gray">v${h.version}</span></td>
                    <td>${escapeHtml(h.company)}</td>
                    <td>${escapeHtml(h.currency)} ${h.quoteTotalCur.toFixed(2)} · <b>${h.marginRealPct.toFixed(1)}%</b></td>
                    <td><span class="p0-badge ${h.status === "APPROVED" ? "green" : "red"}">${h.status === "APPROVED" ? "已批准" : "已驳回"}</span></td>
                    <td>${escapeHtml(h.approverName || "-")} ${h.decisionNote ? `· ${escapeHtml(h.decisionNote)}` : ""}</td>
                    <td>${shortTime(h.updatedAt)}</td>
                  </tr>
                `).join("")}
              </tbody>
            </table>`
        }
      </div>
    </div>
  `;
}

function renderVersionsTab(data: VersionsResponse): string {
  return `
    <div class="p0-card">
      <div class="p0-card-head">
        <b>报价历史版本快照（${data.items.length}）</b>
        <small>在「快速报价」中每次保存报价单，系统自动生成不可篡改的 v1/v2/v3 快照</small>
      </div>
      <div class="p0-table-wrap">
        ${data.items.length === 0
          ? `<div class="p0-empty">暂无报价版本快照，去「快速报价」保存任意一笔报价即可自动归档。</div>`
          : `<table class="p0-table">
              <thead>
                <tr>
                  <th>报价单号</th>
                  <th>版本</th>
                  <th>客户 / 目的地</th>
                  <th>条款 / 数量</th>
                  <th>产品明细摘要</th>
                  <th>报价总额</th>
                  <th>毛利率 / 折扣</th>
                  <th>保存人 / 时间</th>
                </tr>
              </thead>
              <tbody>
                ${data.items.map((v) => `
                  <tr>
                    <td><b>${escapeHtml(v.quoteCode)}</b></td>
                    <td><span class="p0-badge blue">v${v.version}</span></td>
                    <td><b>${escapeHtml(v.company)}</b><div style="font-size:11px;color:#64748b">${escapeHtml(v.countryName || "-")}</div></td>
                    <td>${escapeHtml(v.modeId)} · ${v.totalQty}</td>
                    <td style="max-width:260px;font-size:12px;">${escapeHtml(v.itemsSummary || "-")}</td>
                    <td><b>${escapeHtml(v.currency)} ${v.quoteTotalCur.toFixed(2)}</b><div style="font-size:11px;color:#64748b">利润 ¥${Math.round(v.profitRmb).toLocaleString("en-US")}</div></td>
                    <td>
                      <span class="p0-badge ${v.marginRealPct >= 25 ? "green" : "red"}">${v.marginRealPct.toFixed(1)}%</span>
                      ${v.discountPct > 0 ? `<span class="p0-badge amber">折 ${v.discountPct.toFixed(1)}%</span>` : ""}
                    </td>
                    <td><div>${escapeHtml(v.createdByName)}</div><div style="font-size:11px;color:#64748b">${shortTime(v.createdAt)}</div></td>
                  </tr>
                `).join("")}
              </tbody>
            </table>`
        }
      </div>
    </div>
  `;
}
