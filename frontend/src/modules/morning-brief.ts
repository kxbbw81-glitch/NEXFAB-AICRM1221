/**
 * === CUSTOM: 晨会四卡 & 经营简报视图 (ported from AICRM-good) ===
 */
import { activateNavView } from "../prototype-api";
import { escapeHtml, qs } from "./shared";
import { api, toast } from "./ui";

interface MorningBriefResponse {
  scope: "team" | "self";
  generatedAt: string;
  morning: {
    priorityConclusion: string;
    highRiskAmount: number;
    collabCount: number;
    todayActionCount: number;
    suggestTakeoverCount: number;
    repurchaseOverdueCount: number;
    testingSamplesCount: number;
    overdueTodosCount: number;
  };
  overview: {
    customerCount: number;
    activeCustomerCount: number;
    wonCustomerCount: number;
    leadCount: number;
    openDealCount: number;
    pipelineAmount: number;
    wonDealCount: number;
    wonAmount: number;
    orderCount: number;
    orderTotalAmount: number;
    monthOrderAmount: number;
    activeSamplesCount: number;
    repurchaseOverdueCount: number;
    repurchaseNearCount: number;
  };
  followupStats: {
    pending: number;
    todayDue: number;
    overdue: number;
    done: number;
  };
  pipeline: Array<{ stage: string; count: number; amount: number }>;
  teamRanking: Array<{
    userId: string;
    name: string;
    role: string;
    customerCount: number;
    wonDealCount: number;
    wonAmount: number;
    orderAmount: number;
    todoCompletionRate: number;
  }>;
  riskAlerts: Array<{
    type: string;
    level: "danger" | "warning" | "info";
    title: string;
    message: string;
    targetView: string;
  }>;
}

function fmtUsd(n: number): string {
  return `$${Math.round(Number(n) || 0).toLocaleString("en-US")}`;
}

export async function renderMorningBrief(): Promise<void> {
  const host = qs<HTMLElement>("#morning-brief");
  if (!host) return;

  host.innerHTML = `<div class="p0-wrap"><div class="p0-empty">正在聚合晨会四卡与经营简报数据…</div></div>`;

  try {
    const data = await api<MorningBriefResponse>("/api/morning-brief");
    const m = data.morning;
    const o = data.overview;
    const now = new Date();
    const dateLabel = `${now.getMonth() + 1}月${now.getDate()}日`;
    const maxPipeAmount = Math.max(1, ...data.pipeline.map((p) => p.amount));

    host.innerHTML = `
      <div class="p0-wrap">
        <div class="p0-topbar">
          <div>
            <h1>经营简报 · ${dateLabel}</h1>
            <p class="p0-sub">视角：${data.scope === "team" ? "全局经营（超管/管理层/销售经理/财务）" : "个人业务（销售专员）"} · 核心经营 KPI、销售管道、团队业绩与风险预警（晨会指挥带已合并至工作台）</p>
          </div>
          <div class="p0-actions">
            <button type="button" class="btn secondary" data-jump="samples">样品管理</button>
            <button type="button" class="btn secondary" data-jump="repurchase">复购窗口</button>
            <button type="button" class="btn secondary" data-jump="muse-mail">邮件协同</button>
            <button type="button" class="btn" id="mbRefreshBtn">刷新简报</button>
          </div>
        </div>

        <div class="p0-morning-banner">
          <div class="p0-banner-label">晨会优先级结论</div>
          <div class="p0-banner-text">${escapeHtml(m.priorityConclusion)}</div>
        </div>

        <div class="p0-kpis">
          <div class="p0-kpi ${m.highRiskAmount > 0 ? "danger" : ""}">
            <span>高风险金额（逾期商机+待办）</span>
            <b>${fmtUsd(m.highRiskAmount)}</b>
            <small>逾期待办 ${m.overdueTodosCount} 条</small>
          </div>
          <div class="p0-kpi ${m.collabCount > 0 ? "warn" : ""}">
            <span>待协同事项</span>
            <b>${m.collabCount}</b>
            <small>高意向待接管邮件 ${m.suggestTakeoverCount} · 待测试样品 ${m.testingSamplesCount}</small>
          </div>
          <div class="p0-kpi ${m.repurchaseOverdueCount > 0 ? "warn" : "brand"}">
            <span>复购窗口已到期客户</span>
            <b>${m.repurchaseOverdueCount}</b>
            <small>30天内临期 ${o.repurchaseNearCount} 家 · 成交客户共 ${o.wonCustomerCount} 家</small>
          </div>
          <div class="p0-kpi brand">
            <span>今日行动总数</span>
            <b>${m.todayActionCount}</b>
            <small>待办未完 ${data.followupStats.pending} · 已完 ${data.followupStats.done}</small>
          </div>
        </div>

        <div class="p0-kpis p0-kpis-5">
          <div class="p0-kpi">
            <span>客户总量</span>
            <b>${o.customerCount}</b>
            <small>跟进中 ${o.activeCustomerCount} · 已成交 ${o.wonCustomerCount}</small>
          </div>
          <div class="p0-kpi">
            <span>在途商机管道</span>
            <b>${fmtUsd(o.pipelineAmount)}</b>
            <small>${o.openDealCount} 个进行中商机</small>
          </div>
          <div class="p0-kpi">
            <span>累计赢单金额</span>
            <b>${fmtUsd(o.wonAmount)}</b>
            <small>${o.wonDealCount} 个成交商机</small>
          </div>
          <div class="p0-kpi">
            <span>订单总额</span>
            <b>${fmtUsd(o.orderTotalAmount)}</b>
            <small>共 ${o.orderCount} 单 · 本月 ${fmtUsd(o.monthOrderAmount)}</small>
          </div>
          <div class="p0-kpi">
            <span>在途/测试中样品</span>
            <b>${o.activeSamplesCount}</b>
            <small>点击上方「样品管理」追踪</small>
          </div>
        </div>

        <div class="p0-grid-2">
          <div class="p0-card">
            <div class="p0-card-head">
              <b>风险预警与高优行动</b>
              <small>共 ${data.riskAlerts.length} 项 · 点击直达处理</small>
            </div>
            <div class="p0-card-body">
              ${data.riskAlerts.length === 0
                ? `<div class="p0-empty">当前没有高优风险预警，业务运转健康。</div>`
                : `<div class="p0-alert-list">
                    ${data.riskAlerts.map((a) => `
                      <div class="p0-alert-item ${escapeHtml(a.level)}">
                        <div>
                          <b>${escapeHtml(a.title)}</b>
                          <p>${escapeHtml(a.message)}</p>
                        </div>
                        <button type="button" class="btn secondary" data-jump="${escapeHtml(a.targetView)}">去处理</button>
                      </div>
                    `).join("")}
                  </div>`
              }
            </div>
          </div>

          <div class="p0-card">
            <div class="p0-card-head">
              <b>商机管道分布</b>
              <small>按当前阶段聚合</small>
            </div>
            <div class="p0-card-body">
              <div class="p0-pipeline-rows">
                ${data.pipeline.map((p) => {
                  const pct = Math.min(100, Math.round((p.amount / maxPipeAmount) * 100));
                  return `
                    <div class="p0-pipe-row">
                      <div class="p0-pipe-meta">
                        <span><b>${escapeHtml(p.stage)}</b>（${p.count} 个）</span>
                        <span>${fmtUsd(p.amount)}</span>
                      </div>
                      <div class="p0-pipe-bar-bg">
                        <div class="p0-pipe-bar" style="width:${p.count > 0 ? Math.max(4, pct) : 0}%"></div>
                      </div>
                    </div>
                  `;
                }).join("")}
              </div>
            </div>
          </div>
        </div>

        ${data.teamRanking.length > 0 ? `
          <div class="p0-card">
            <div class="p0-card-head">
              <b>团队业绩与执行排行</b>
              <small>仅主管/管理员可见</small>
            </div>
            <div class="p0-table-wrap">
              <table class="p0-table">
                <thead>
                  <tr>
                    <th>业务员</th>
                    <th>角色</th>
                    <th>客户数</th>
                    <th>赢单数</th>
                    <th>赢单金额</th>
                    <th>订单金额</th>
                    <th>待办完成率</th>
                  </tr>
                </thead>
                <tbody>
                  ${data.teamRanking.map((r) => `
                    <tr>
                      <td><b>${escapeHtml(r.name)}</b></td>
                      <td><span class="p0-badge gray">${escapeHtml(r.role)}</span></td>
                      <td>${r.customerCount}</td>
                      <td>${r.wonDealCount}</td>
                      <td><b>${fmtUsd(r.wonAmount)}</b></td>
                      <td>${fmtUsd(r.orderAmount)}</td>
                      <td><span class="p0-badge ${r.todoCompletionRate >= 80 ? "green" : r.todoCompletionRate >= 50 ? "amber" : "red"}">${r.todoCompletionRate}%</span></td>
                    </tr>
                  `).join("")}
                </tbody>
              </table>
            </div>
          </div>
        ` : ""}
      </div>
    `;

    qs<HTMLButtonElement>("#mbRefreshBtn", host)?.addEventListener("click", () => {
      void renderMorningBrief();
    });
    host.querySelectorAll<HTMLButtonElement>("[data-jump]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const target = btn.dataset.jump;
        if (target) activateNavView(target);
      });
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "加载晨会简报失败";
    toast(msg, "error");
    host.innerHTML = `<div class="p0-wrap"><div class="p0-empty">加载失败：${escapeHtml(msg)}</div></div>`;
  }
}
