/**
 * === CUSTOM: P1 报价风控审批 & 版本快照对比视图 (ported from AICRM-good) ===
 */
import { activateNavView } from "../prototype-api";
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

let activeTab: "approvals" | "versions" = "approvals";
let versionSearch = "";

function shortTime(iso?: string): string {
  return iso ? iso.replace("T", " ").slice(0, 16) : "-";
}

export async function renderQuoteGovernance(): Promise<void> {
  const host = qs<HTMLElement>("#quote-governance");
  if (!host) return;

  try {
    const [appData, verData] = await Promise.all([
      api<ApprovalsResponse>("/api/quote-governance/approvals"),
      api<VersionsResponse>(`/api/quote-governance/versions?search=${encodeURIComponent(versionSearch.trim())}`)
    ]);

    const s = appData.stats;

    host.innerHTML = `
      <div class="p0-wrap">
        <div class="p0-topbar">
          <div>
            <h1>报价风控审批 & 版本快照</h1>
            <p class="p0-sub">与「快速报价」实时联动：每次保存自动沉淀 v1/v2/v3 快照；毛利低于红线或折扣 ≥10% 自动触发主管审批（AI 仅标风险，人工决策）</p>
          </div>
          <div class="p0-actions">
            <button type="button" class="btn secondary" id="qgToQuoteBtn">前往快速报价</button>
            <button type="button" class="btn" id="qgRefreshBtn">刷新</button>
          </div>
        </div>

        <div class="p0-kpis">
          <div class="p0-kpi ${s.pendingCount > 0 ? "danger" : ""}">
            <span>待审批报价单</span>
            <b>${s.pendingCount}</b>
            <small>低毛利 / 高折扣风控拦截</small>
          </div>
          <div class="p0-kpi brand">
            <span>已批准放行</span>
            <b>${s.approvedCount}</b>
          </div>
          <div class="p0-kpi">
            <span>已驳回</span>
            <b>${s.rejectedCount}</b>
          </div>
          <div class="p0-kpi">
            <span>累计版本快照</span>
            <b>${verData.total}</b>
            <small>每次保存报价自动归档</small>
          </div>
        </div>

        <div class="p0-filters">
          <button type="button" class="btn ${activeTab === "approvals" ? "" : "secondary"}" id="qgTabApprovals">
            低毛利/折扣审批（待审 ${s.pendingCount}）
          </button>
          <button type="button" class="btn ${activeTab === "versions" ? "" : "secondary"}" id="qgTabVersions">
            报价版本快照（${verData.total}）
          </button>
          ${activeTab === "versions" ? `
            <input type="search" id="qgVerSearch" placeholder="按报价单号、客户名、产品名搜索版本快照…" value="${escapeHtml(versionSearch)}" />
            <button type="button" class="btn secondary" id="qgVerSearchBtn">搜索</button>
          ` : ""}
        </div>

        ${activeTab === "approvals" ? renderApprovalsTab(appData) : renderVersionsTab(verData)}
      </div>
    `;

    qs<HTMLButtonElement>("#qgToQuoteBtn", host)?.addEventListener("click", () => activateNavView("quick-quote"));
    qs<HTMLButtonElement>("#qgRefreshBtn", host)?.addEventListener("click", () => void renderQuoteGovernance());
    qs<HTMLButtonElement>("#qgTabApprovals", host)?.addEventListener("click", () => {
      activeTab = "approvals";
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
          toast(decision === "APPROVED" ? "已批准放行该报价" : "已驳回该报价", "success");
          void renderQuoteGovernance();
        } catch (err) {
          toast(err instanceof Error ? err.message : "审批操作失败", "error");
        }
      });
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "加载报价风控中心失败";
    toast(msg, "error");
    host.innerHTML = `<div class="p0-wrap"><div class="p0-empty">加载失败：${escapeHtml(msg)}</div></div>`;
  }
}

function renderApprovalsTab(data: ApprovalsResponse): string {
  return `
    <div class="p0-card">
      <div class="p0-card-head">
        <b>待审批报价（${data.pending.length}）</b>
        <small>${data.isSupervisor ? "您拥有主管审批权限" : "当前为业务员视角，仅主管/管理员可审批"}</small>
      </div>
      <div class="p0-card-body">
        ${data.pending.length === 0
          ? `<div class="p0-empty">暂无待审批的低毛利或高折扣报价。</div>`
          : `<div class="p0-alert-list">
              ${data.pending.map((item) => `
                <div class="p0-alert-item danger">
                  <div style="display:grid;gap:4px;">
                    <div>
                      <span class="p0-badge red">${item.type === "LOW_MARGIN" ? "低毛利预警" : "高折扣复核"}</span>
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
