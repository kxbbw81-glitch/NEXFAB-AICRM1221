// === CUSTOM: Full-Business-Line Role-Based Data Command Screen (数据大屏) ===
import { activateNavView } from "../prototype-api";
import { escapeHtml, qs } from "./shared";
import { api, toast } from "./ui";

type DataScreenRoleView = "boss" | "manager" | "finance" | "sales";
type DataScreenRange = "today" | "7d" | "30d" | "all";

interface DataScreenOverview {
  ok: boolean;
  generatedAt: string;
  range: DataScreenRange;
  roleMeta: {
    actualRole: DataScreenRoleView;
    effectiveRole: DataScreenRoleView;
    roleLabel: string;
    canSwitchRole: boolean;
    allowedRoleViews: DataScreenRoleView[];
    canSeeFinanceSecret: boolean;
  };
  heroKpis: {
    totalOrderUsd: number;
    totalOrderRmb: number;
    activeOrdersCount: number;
    pipelineUsd: number;
    openDealsCount: number;
    totalActualProfitRmb: number | null;
    avgActualMarginPct: number | null;
    settledOrdersCount: number | null;
    leadsCount: number;
    todayLeads: number;
    weekLeads: number;
    threadsCount: number;
    gradeACount: number;
    pendingReplyCount: number;
    overdue24hCount: number;
    quotesCount: number;
    sampleQuotesCount: number;
    bulkQuotesCount: number;
    pendingApprovalsCount: number;
    samplesCount: number;
    sampleConvRatePct: number;
    inTransitShipmentsCount: number;
    docsCount: number;
    customersCount: number;
    suppliersCount: number;
    productsCount: number;
  };
  funnel: Array<{ stage: string; count: number; view: string; convPct: number }>;
  trend14d: Array<{ date: string; label: string; leads: number; inbound: number; quotes: number; ordersUsd: number }>;
  productMix: {
    specialtyCount: number;
    standardCount: number;
    specialtyPct: number;
    topModels: Array<{ name: string; qty: number; usd: number; isSpec: boolean }>;
  };
  countryRank: Array<{ country: string; customers: number; quotes: number; ordersUsd: number }>;
  lines: {
    acquisition: {
      leadsCount: number;
      todayLeads: number;
      weekLeads: number;
      leadSources: Array<{ name: string; count: number }>;
      totalSent: number;
      totalOpened: number;
      totalReplied: number;
      totalFailed: number;
      openRatePct: number;
      replyRatePct: number;
    };
    comms: {
      threadsCount: number;
      totalInboundMails: number;
      totalMuseReplies: number;
      totalHumanReplies: number;
      humanTakeoverCount: number;
      pendingReplyCount: number;
      overdue24hCount: number;
      gradeACount: number;
      gradeBCount: number;
      gradeCCount: number;
      waUnreadCount: number;
      waTotalCount: number;
      topMailboxes: Array<{ mailbox: string; threads: number; pending: number; gradeA: number }>;
    };
    quoteFinance: {
      quotesCount: number;
      sampleQuotesCount: number;
      bulkQuotesCount: number;
      quoteStatusCounts: Record<string, number>;
      tierCounts: { L1: number; L2: number; L3: number };
      pendingApprovalsCount: number;
      fxRate: number;
      canSeeFinanceSecret: boolean;
      settledOrdersCount: number | null;
      totalActualRevRmb: number | null;
      totalActualCostRmb: number | null;
      totalActualProfitRmb: number | null;
      avgActualMarginPct: number | null;
    };
    sampleRepurchase: {
      samplesCount: number;
      sampleByStatus: Record<string, number>;
      stagnantSamplesCount: number;
      sampleConvRatePct: number;
      wonCustomersCount: number;
      repurchaseDueCount: number;
      repurchaseSoonCount: number;
    };
    orderLogistics: {
      ordersCount: number;
      activeOrdersCount: number;
      totalOrderUsd: number;
      orderStatusCounts: Record<string, number>;
      shipmentsCount: number;
      inTransitShipmentsCount: number;
      docsCount: number;
    };
    teamAndAssets: {
      leaderboard: Array<{ userId: string; name: string; role: string; leads: number; threads: number; quotes: number; orders: number; orderUsd: number }>;
      suppliersCount: number;
      codedSuppliers: number;
      productsCount: number;
      packagingPlansCount: number;
    };
  };
}

const ROLE_BUTTON_LABELS: Record<DataScreenRoleView, string> = {
  boss: "老板全局",
  manager: "销售主管",
  finance: "财务经营",
  sales: "一线业务"
};

const dsState = {
  range: "all" as DataScreenRange,
  roleView: "" as string,
  autoRefresh: true,
  loading: false
};

let dsClockTimer: number | null = null;
let dsRefreshTimer: number | null = null;

function fmtUsd(n: number): string {
  const v = Math.round(Number(n) || 0);
  if (v >= 10000) return `$${(v / 1000).toFixed(1)}K`;
  return `$${v.toLocaleString("en-US")}`;
}

function fmtRmb(n: number): string {
  const v = Math.round(Number(n) || 0);
  return `${v < 0 ? "-" : ""}¥${Math.abs(v).toLocaleString("en-US")}`;
}

function renderTrendSvg(days: DataScreenOverview["trend14d"]): string {
  if (!days.length) return `<div class="ds-empty">暂无近 14 天趋势数据</div>`;
  const w = 640;
  const h = 185;
  const padL = 32;
  const padR = 14;
  const padT = 18;
  const padB = 26;
  const innerW = w - padL - padR;
  const innerH = h - padT - padB;
  const maxActivity = Math.max(1, ...days.map((d) => Math.max(d.leads, d.inbound, d.quotes * 2)));
  const stepX = innerW / Math.max(1, days.length - 1);
  const barW = Math.max(8, Math.min(18, innerW / days.length - 8));

  const inboundPoints = days.map((d, i) => {
    const x = padL + i * stepX;
    const y = padT + innerH - (d.inbound / maxActivity) * innerH;
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  }).join(" ");

  const quotePoints = days.map((d, i) => {
    const x = padL + i * stepX;
    const y = padT + innerH - ((d.quotes * 2) / maxActivity) * innerH;
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  }).join(" ");

  const gridLines = [0, 0.5, 1].map((r) => {
    const y = padT + innerH * (1 - r);
    const val = Math.round(maxActivity * r);
    return `
      <line x1="${padL}" y1="${y}" x2="${w - padR}" y2="${y}" stroke="rgba(148,163,184,0.16)" stroke-dasharray="3 3" />
      <text x="${padL - 6}" y="${y + 4}" text-anchor="end" fill="#64748b" font-size="10">${val}</text>
    `;
  }).join("");

  const bars = days.map((d, i) => {
    const cx = padL + i * stepX;
    const bh = (d.leads / maxActivity) * innerH;
    const by = padT + innerH - bh;
    const showLabel = i % 2 === 0 || i === days.length - 1;
    return `
      <rect x="${(cx - barW / 2).toFixed(1)}" y="${by.toFixed(1)}" width="${barW.toFixed(1)}" height="${Math.max(1, bh).toFixed(1)}" rx="3" fill="url(#dsBarGrad)">
        <title>${d.date}: 线索 ${d.leads} / 来信 ${d.inbound} / 报价 ${d.quotes} / 订单 $${Math.round(d.ordersUsd)}</title>
      </rect>
      ${showLabel ? `<text x="${cx.toFixed(1)}" y="${h - 8}" text-anchor="middle" fill="#94a3b8" font-size="10">${escapeHtml(d.label)}</text>` : ""}
    `;
  }).join("");

  return `
    <svg viewBox="0 0 ${w} ${h}" class="ds-svg-chart" preserveAspectRatio="none">
      <defs>
        <linearGradient id="dsBarGrad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#38bdf8" stop-opacity="0.95" />
          <stop offset="100%" stop-color="#2563eb" stop-opacity="0.35" />
        </linearGradient>
      </defs>
      ${gridLines}
      ${bars}
      <polyline fill="none" stroke="#34d399" stroke-width="2.2" points="${inboundPoints}" />
      <polyline fill="none" stroke="#fbbf24" stroke-width="2" stroke-dasharray="4 3" points="${quotePoints}" />
    </svg>
    <div class="ds-legend">
      <span><i style="background:#38bdf8;"></i>新增线索</span>
      <span><i style="background:#34d399;"></i>客户来信</span>
      <span><i style="background:#fbbf24;"></i>新建报价(×2)</span>
    </div>
  `;
}

function renderDonutSvg(specialtyPct: number): string {
  const r = 42;
  const c = 2 * Math.PI * r;
  const pct = Math.max(0, Math.min(100, specialtyPct));
  const dash = (pct / 100) * c;
  return `
    <svg viewBox="0 0 110 110" class="ds-donut-svg">
      <circle cx="55" cy="55" r="${r}" fill="none" stroke="rgba(148,163,184,0.2)" stroke-width="11" />
      <circle cx="55" cy="55" r="${r}" fill="none" stroke="#22d3ee" stroke-width="11"
        stroke-dasharray="${dash.toFixed(1)} ${c.toFixed(1)}"
        stroke-linecap="round" transform="rotate(-90 55 55)" />
      <text x="55" y="53" text-anchor="middle" fill="#f8fafc" font-size="18" font-weight="800">${pct}%</text>
      <text x="55" y="68" text-anchor="middle" fill="#94a3b8" font-size="9.5">工程/特种料</text>
    </svg>
  `;
}

function ensureTimers() {
  if (dsClockTimer === null) {
    dsClockTimer = window.setInterval(() => {
      const el = qs<HTMLElement>("#dsLiveClock");
      if (!el) return;
      const now = new Date();
      el.textContent = now.toLocaleString("zh-CN", { hour12: false });
    }, 1000);
  }
  if (dsRefreshTimer === null) {
    dsRefreshTimer = window.setInterval(() => {
      const view = qs<HTMLElement>("#data-screen");
      if (!view || !view.classList.contains("active") || !dsState.autoRefresh) return;
      void renderDataScreen();
    }, 60_000);
  }
}

export async function renderDataScreen(): Promise<void> {
  const host = qs<HTMLElement>("#data-screen");
  if (!host || dsState.loading) return;
  dsState.loading = true;
  try {
    const params = new URLSearchParams({ range: dsState.range });
    if (dsState.roleView) params.set("roleView", dsState.roleView);
    const data = await api<DataScreenOverview>(`/api/data-screen/overview?${params.toString()}`);
    if (!data?.ok) {
      host.innerHTML = `<div class="ds-empty">数据大屏加载失败，请刷新重试。</div>`;
      return;
    }

    const k = data.heroKpis;
    const rm = data.roleMeta;
    const L = data.lines;
    const maxFunnel = Math.max(1, ...data.funnel.map((f) => f.count));
    const maxCountry = Math.max(1, ...data.countryRank.map((c) => c.ordersUsd || c.quotes || c.customers));

    host.innerHTML = `
      <div class="ds-shell" id="dsShell">
        <!-- 顶部指挥大屏标题栏 -->
        <header class="ds-header">
          <div class="ds-title-block">
            <div class="ds-live-dot"><i></i><span>LIVE · 全业务线实时数据大屏</span></div>
            <h1>nexfab CRM 全业务线经营指挥大屏</h1>
            <p>${escapeHtml(rm.roleLabel)} · 数据口径：${dsState.range === "today" ? "今日" : dsState.range === "7d" ? "近7天" : dsState.range === "30d" ? "近30天" : "全部累计"}</p>
          </div>
          <div class="ds-controls">
            ${rm.canSwitchRole ? `
              <div class="ds-seg" role="group" aria-label="切换角色视角">
                ${rm.allowedRoleViews.map((rv) => `
                  <button type="button" class="${rm.effectiveRole === rv ? "is-active" : ""}" data-ds-role="${rv}">${ROLE_BUTTON_LABELS[rv]}</button>
                `).join("")}
              </div>
            ` : `<span class="ds-role-tag">${ROLE_BUTTON_LABELS[rm.effectiveRole]}</span>`}

            <div class="ds-seg" role="group" aria-label="切换时间范围">
              ${([["today", "今日"], ["7d", "近7天"], ["30d", "近30天"], ["all", "全部"]] as const).map(([val, label]) => `
                <button type="button" class="${dsState.range === val ? "is-active" : ""}" data-ds-range="${val}">${label}</button>
              `).join("")}
            </div>

            <div class="ds-clock" id="dsLiveClock">${escapeHtml(new Date().toLocaleString("zh-CN", { hour12: false }))}</div>
            <button type="button" class="ds-btn" id="dsRefreshBtn">刷新</button>
            <button type="button" class="ds-btn ds-btn-primary" id="dsFullscreenBtn">⛶ 全屏演示</button>
          </div>
        </header>

        <!-- Row 1: 8 枚全业务线核心 KPI 大字卡 -->
        <section class="ds-kpi-grid">
          <div class="ds-kpi accent-cyan clickable" data-ds-jump="orders">
            <div class="ds-kpi-head"><span>累计合同营收</span><em>进行中 ${k.activeOrdersCount} 单</em></div>
            <b>${fmtUsd(k.totalOrderUsd)}</b>
            <small>折合 ${fmtRmb(k.totalOrderRmb)} · 在手管道 ${fmtUsd(k.pipelineUsd)}</small>
          </div>

          ${rm.canSeeFinanceSecret ? `
            <div class="ds-kpi accent-emerald clickable" data-ds-jump="quote-governance">
              <div class="ds-kpi-head"><span>实盘净利润 (RMB)</span><em>均毛利 ${k.avgActualMarginPct ?? 0}%</em></div>
              <b>${fmtRmb(k.totalActualProfitRmb ?? 0)}</b>
              <small>已核算实盘 ${k.settledOrdersCount ?? 0} 单 · 基准汇率 ${L.quoteFinance.fxRate}</small>
            </div>
          ` : `
            <div class="ds-kpi accent-emerald clickable" data-ds-jump="pipeline">
              <div class="ds-kpi-head"><span>个人在手商机</span><em>活跃 ${k.openDealsCount} 个</em></div>
              <b>${fmtUsd(k.pipelineUsd)}</b>
              <small>持续跟进推进转化 · 财务净利仅管理/财务可见</small>
            </div>
          `}

          <div class="ds-kpi accent-blue clickable" data-ds-jump="leads">
            <div class="ds-kpi-head"><span>获客线索池</span><em>今日 +${k.todayLeads}</em></div>
            <b>${k.leadsCount}</b>
            <small>近7天新增 +${k.weekLeads} · 开发信实发 ${L.acquisition.totalSent}</small>
          </div>

          <div class="ds-kpi ${k.overdue24hCount > 0 ? "accent-rose" : "accent-indigo"} clickable" data-ds-jump="muse-mail">
            <div class="ds-kpi-head"><span>邮件协同会话</span><em>A类 ${k.gradeACount} / 超24h ${k.overdue24hCount}</em></div>
            <b>${k.threadsCount}</b>
            <small>待回复 ${k.pendingReplyCount} · 人工接管 ${L.comms.humanTakeoverCount} · WA未读 ${L.comms.waUnreadCount}</small>
          </div>

          <div class="ds-kpi ${k.pendingApprovalsCount > 0 ? "accent-amber" : "accent-cyan"} clickable" data-ds-jump="quick-quote">
            <div class="ds-kpi-head"><span>报价中心 & 风控</span><em>L3待审 ${k.pendingApprovalsCount}</em></div>
            <b>${k.quotesCount}</b>
            <small>样品报价 ${k.sampleQuotesCount} / 大货报价 ${k.bulkQuotesCount}</small>
          </div>

          <div class="ds-kpi accent-purple clickable" data-ds-jump="samples">
            <div class="ds-kpi-head"><span>样品履约转化</span><em>沉没>10天 ${L.sampleRepurchase.stagnantSamplesCount}</em></div>
            <b>${k.sampleConvRatePct}%</b>
            <small>累计寄样 ${k.samplesCount} 批 · 复购到窗 ${L.sampleRepurchase.repurchaseDueCount} 客</small>
          </div>

          <div class="ds-kpi accent-sky clickable" data-ds-jump="shipments">
            <div class="ds-kpi-head"><span>物流与单证中心</span><em>在途 ${k.inTransitShipmentsCount} 票</em></div>
            <b>${L.orderLogistics.shipmentsCount}</b>
            <small>PI / CI / PL 贸易单证累计 ${k.docsCount} 份</small>
          </div>

          <div class="ds-kpi accent-slate clickable" data-ds-jump="suppliers">
            <div class="ds-kpi-head"><span>客户与供应链资产</span><em>供应商 ${k.suppliersCount} 家</em></div>
            <b>${k.customersCount}</b>
            <small>产品库 ${k.productsCount} 款 · 包装方案 ${L.teamAndAssets.packagingPlansCount} 套</small>
          </div>
        </section>

        <!-- Row 2: 3 大核心可视化图表（漏斗 / 14天趋势 / 产品与国家分布） -->
        <section class="ds-visual-grid">
          <div class="ds-card">
            <div class="ds-card-head">
              <b>🔻 7 级全业务线转化漏斗</b>
              <small>点击任意阶段直达明细</small>
            </div>
            <div class="ds-card-body ds-funnel-list">
              ${data.funnel.map((f, idx) => {
                const pct = Math.max(8, Math.round((f.count / maxFunnel) * 100));
                return `
                  <div class="ds-funnel-row clickable" data-ds-jump="${escapeHtml(f.view)}">
                    <span class="ds-funnel-name">${idx + 1}. ${escapeHtml(f.stage)}</span>
                    <div class="ds-funnel-track">
                      <div class="ds-funnel-fill" style="width:${pct}%;"></div>
                    </div>
                    <b class="ds-funnel-num">${f.count}</b>
                    <em class="ds-funnel-conv">${idx === 0 ? "起点" : `${f.convPct}%`}</em>
                  </div>
                `;
              }).join("")}
            </div>
          </div>

          <div class="ds-card">
            <div class="ds-card-head">
              <b>📈 近 14 天多业务线活跃趋势</b>
              <small>线索新增 · 客户来信 · 正式报价</small>
            </div>
            <div class="ds-card-body">
              ${renderTrendSvg(data.trend14d)}
            </div>
          </div>

          <div class="ds-card">
            <div class="ds-card-head">
              <b>🧬 产品结构 & 国家市场分布</b>
              <small>工程料 ${data.productMix.specialtyCount} 行 vs 常规 ${data.productMix.standardCount} 行</small>
            </div>
            <div class="ds-card-body ds-mix-layout">
              <div class="ds-donut-box">
                ${renderDonutSvg(data.productMix.specialtyPct)}
                <div class="ds-top-mini">
                  <div class="ds-mini-hd">热销型号 Top 4</div>
                  ${data.productMix.topModels.slice(0, 4).map((m) => `
                    <div class="ds-kv-line">
                      <span class="ds-ell">${m.isSpec ? "⚡" : "•"} ${escapeHtml(m.name)}</span>
                      <b>${fmtUsd(m.usd)}</b>
                    </div>
                  `).join("") || `<div class="ds-muted">暂无报价型号数据</div>`}
                </div>
              </div>
              <div class="ds-country-list">
                <div class="ds-mini-hd">重点国家市场排行</div>
                ${data.countryRank.slice(0, 5).map((c) => {
                  const score = c.ordersUsd || c.quotes || c.customers;
                  const wPct = Math.max(10, Math.round((score / maxCountry) * 100));
                  return `
                    <div class="ds-bar-row">
                      <span>${escapeHtml(c.country)}</span>
                      <div class="ds-bar-track"><div style="width:${wPct}%;"></div></div>
                      <b>${c.ordersUsd > 0 ? fmtUsd(c.ordersUsd) : `${c.quotes}报价/${c.customers}客`}</b>
                    </div>
                  `;
                }).join("") || `<div class="ds-muted">暂无国家分布数据</div>`}
              </div>
            </div>
          </div>
        </section>

        <!-- Row 3: 6 大业务线实时作战面板（2 行 × 3 列，覆盖全部业务线） -->
        <section class="ds-lines-grid">
          <!-- ① 获客与开发信线 -->
          <div class="ds-card">
            <div class="ds-card-head">
              <b>🎯 ① 获客与开发信业务线</b>
              <button type="button" class="ds-link" data-ds-jump="auto-flow">进入获客 →</button>
            </div>
            <div class="ds-card-body">
              <div class="ds-stat-4">
                <div><span>开发信实发</span><b>${L.acquisition.totalSent}</b></div>
                <div><span>打开率</span><b>${L.acquisition.openRatePct}%</b></div>
                <div><span>回复率</span><b>${L.acquisition.replyRatePct}%</b></div>
                <div><span>失败/退信</span><b class="${L.acquisition.totalFailed > 0 ? "text-rose" : ""}">${L.acquisition.totalFailed}</b></div>
              </div>
              <div class="ds-mini-hd" style="margin-top:10px;">线索来源结构</div>
              ${L.acquisition.leadSources.map((s) => `
                <div class="ds-kv-line"><span>${escapeHtml(s.name)}</span><b>${s.count} 条</b></div>
              `).join("") || `<div class="ds-muted">当前范围暂无线索来源记录</div>`}
            </div>
          </div>

          <!-- ② 邮件协同与社媒沟通线 -->
          <div class="ds-card">
            <div class="ds-card-head">
              <b>📨 ② 邮件协同与社媒沟通线</b>
              <button type="button" class="ds-link" data-ds-jump="muse-mail">进入邮件 →</button>
            </div>
            <div class="ds-card-body">
              <div class="ds-stat-4">
                <div><span>客户来信</span><b>${L.comms.totalInboundMails}</b></div>
                <div><span>Muse 自动回</span><b>${L.comms.totalMuseReplies}</b></div>
                <div><span>人工实发</span><b>${L.comms.totalHumanReplies}</b></div>
                <div><span>A/B/C 意向</span><b>${L.comms.gradeACount}/${L.comms.gradeBCount}/${L.comms.gradeCCount}</b></div>
              </div>
              <div class="ds-mini-hd" style="margin-top:10px;">核心邮箱负载排行</div>
              ${L.comms.topMailboxes.slice(0, 5).map((mb) => `
                <div class="ds-kv-line">
                  <span class="ds-ell">${escapeHtml(mb.mailbox)}</span>
                  <b>${mb.threads}会话 ${mb.pending > 0 ? `<em class="ds-pill-warn">待复${mb.pending}</em>` : ""}</b>
                </div>
              `).join("") || `<div class="ds-muted">暂无邮箱同步数据</div>`}
            </div>
          </div>

          <!-- ③ 报价与财务风控线 -->
          <div class="ds-card">
            <div class="ds-card-head">
              <b>💰 ③ 报价中心与财务风控线</b>
              <button type="button" class="ds-link" data-ds-jump="quote-governance">进入风控 →</button>
            </div>
            <div class="ds-card-body">
              <div class="ds-stat-4">
                <div><span>L1 标准价</span><b>${L.quoteFinance.tierCounts.L1}</b></div>
                <div><span>L2 优惠价</span><b>${L.quoteFinance.tierCounts.L2}</b></div>
                <div><span>L3 低毛利</span><b class="${L.quoteFinance.tierCounts.L3 > 0 ? "text-amber" : ""}">${L.quoteFinance.tierCounts.L3}</b></div>
                <div><span>L3 待审</span><b class="${L.quoteFinance.pendingApprovalsCount > 0 ? "text-rose" : ""}">${L.quoteFinance.pendingApprovalsCount}</b></div>
              </div>
              ${L.quoteFinance.canSeeFinanceSecret ? `
                <div class="ds-mini-hd" style="margin-top:10px;">公司财务实盘总览（仅老板/财务可见）</div>
                <div class="ds-kv-line"><span>实盘总收入 (RMB)</span><b>${fmtRmb(L.quoteFinance.totalActualRevRmb ?? 0)}</b></div>
                <div class="ds-kv-line"><span>实盘总成本 (RMB)</span><b>${fmtRmb(L.quoteFinance.totalActualCostRmb ?? 0)}</b></div>
                <div class="ds-kv-line"><span>实盘净利润 (RMB)</span><b class="text-emerald">${fmtRmb(L.quoteFinance.totalActualProfitRmb ?? 0)}</b></div>
                <div class="ds-kv-line"><span>平均实盘毛利率</span><b class="text-cyan">${L.quoteFinance.avgActualMarginPct ?? 0}%</b></div>
              ` : `
                <div class="ds-mini-hd" style="margin-top:10px;">报价状态分布</div>
                <div class="ds-kv-line"><span>样品报价单</span><b>${L.quoteFinance.sampleQuotesCount} 份</b></div>
                <div class="ds-kv-line"><span>大货报价单</span><b>${L.quoteFinance.bulkQuotesCount} 份</b></div>
                <div class="ds-kv-line"><span>当前统一汇率</span><b>1 USD = ${L.quoteFinance.fxRate} RMB</b></div>
              `}
            </div>
          </div>

          <!-- ④ 样品履约与老客复购线 -->
          <div class="ds-card">
            <div class="ds-card-head">
              <b>🧪 ④ 样品履约与老客复购线</b>
              <button type="button" class="ds-link" data-ds-jump="samples">样品管理 →</button>
            </div>
            <div class="ds-card-body">
              <div class="ds-stat-4">
                <div><span>待寄出</span><b>${L.sampleRepurchase.sampleByStatus.pending || 0}</b></div>
                <div><span>在途/测试</span><b>${(L.sampleRepurchase.sampleByStatus.shipped || 0) + (L.sampleRepurchase.sampleByStatus.testing || 0)}</b></div>
                <div><span>已转大货</span><b class="text-emerald">${L.sampleRepurchase.sampleByStatus.converted || 0}</b></div>
                <div><span>沉没>10天</span><b class="${L.sampleRepurchase.stagnantSamplesCount > 0 ? "text-rose" : ""}">${L.sampleRepurchase.stagnantSamplesCount}</b></div>
              </div>
              <div class="ds-mini-hd" style="margin-top:10px;">老客复购窗口监控（90 天消耗周期）</div>
              <div class="ds-kv-line"><span>历史成交客户总数</span><b>${L.sampleRepurchase.wonCustomersCount} 家</b></div>
              <div class="ds-kv-line"><span>已到复购窗口（建议立刻回访）</span><b class="${L.sampleRepurchase.repurchaseDueCount > 0 ? "text-rose" : ""}">${L.sampleRepurchase.repurchaseDueCount} 家</b></div>
              <div class="ds-kv-line"><span>30 天内临期复购</span><b class="text-amber">${L.sampleRepurchase.repurchaseSoonCount} 家</b></div>
            </div>
          </div>

          <!-- ⑤ 合同订单、物流与单证线 -->
          <div class="ds-card">
            <div class="ds-card-head">
              <b>🚢 ⑤ 订单、物流与单证业务线</b>
              <button type="button" class="ds-link" data-ds-jump="orders">合同订单 →</button>
            </div>
            <div class="ds-card-body">
              <div class="ds-stat-4">
                <div><span>合同订单数</span><b>${L.orderLogistics.ordersCount}</b></div>
                <div><span>履约进行中</span><b>${L.orderLogistics.activeOrdersCount}</b></div>
                <div><span>在途物流</span><b class="text-cyan">${L.orderLogistics.inTransitShipmentsCount}</b></div>
                <div><span>单证产出</span><b>${L.orderLogistics.docsCount}</b></div>
              </div>
              <div class="ds-mini-hd" style="margin-top:10px;">订单状态分布</div>
              ${Object.entries(L.orderLogistics.orderStatusCounts).slice(0, 5).map(([st, cnt]) => `
                <div class="ds-kv-line"><span>${escapeHtml(st)}</span><b>${cnt} 单</b></div>
              `).join("") || `<div class="ds-muted">当前范围暂无订单状态数据</div>`}
            </div>
          </div>

          <!-- ⑥ 团队战力排行 & 供应链资产线 -->
          <div class="ds-card">
            <div class="ds-card-head">
              <b>🏆 ⑥ ${rm.effectiveRole === "sales" ? "个人战绩与供应链资产" : "团队全链路战力榜 & 资产"}</b>
              <button type="button" class="ds-link" data-ds-jump="suppliers">供应链 →</button>
            </div>
            <div class="ds-card-body">
              <div class="ds-table-wrap">
                <table class="ds-table">
                  <thead>
                    <tr><th>成员</th><th>线索</th><th>邮件</th><th>报价</th><th>订单额</th></tr>
                  </thead>
                  <tbody>
                    ${L.teamAndAssets.leaderboard.slice(0, 5).map((u) => `
                      <tr>
                        <td><b>${escapeHtml(u.name)}</b></td>
                        <td>${u.leads}</td>
                        <td>${u.threads}</td>
                        <td>${u.quotes}</td>
                        <td class="text-cyan"><b>${fmtUsd(u.orderUsd)}</b></td>
                      </tr>
                    `).join("") || `<tr><td colspan="5" class="ds-muted">暂无成员数据</td></tr>`}
                  </tbody>
                </table>
              </div>
              <div class="ds-asset-strip">
                <span>供应商 ${L.teamAndAssets.suppliersCount}（编码 ${L.teamAndAssets.codedSuppliers}）</span>
                <span>产品库 ${L.teamAndAssets.productsCount}</span>
                <span>包装方案 ${L.teamAndAssets.packagingPlansCount}</span>
              </div>
            </div>
          </div>
        </section>
      </div>
    `;

    host.querySelectorAll<HTMLButtonElement>("[data-ds-role]").forEach((btn) => {
      btn.addEventListener("click", () => {
        dsState.roleView = btn.dataset.dsRole || "";
        void renderDataScreen();
      });
    });

    host.querySelectorAll<HTMLButtonElement>("[data-ds-range]").forEach((btn) => {
      btn.addEventListener("click", () => {
        dsState.range = (btn.dataset.dsRange || "all") as DataScreenRange;
        void renderDataScreen();
      });
    });

    host.querySelectorAll<HTMLElement>("[data-ds-jump]").forEach((el) => {
      el.addEventListener("click", () => {
        const target = el.dataset.dsJump || "";
        if (target) activateNavView(target);
      });
    });

    qs<HTMLButtonElement>("#dsRefreshBtn", host)?.addEventListener("click", () => {
      void renderDataScreen();
      toast("数据大屏已刷新");
    });

    qs<HTMLButtonElement>("#dsFullscreenBtn", host)?.addEventListener("click", async () => {
      const shell = qs<HTMLElement>("#dsShell", host);
      if (!shell) return;
      try {
        if (document.fullscreenElement) {
          await document.exitFullscreen();
        } else {
          await shell.requestFullscreen();
        }
      } catch {
        toast("当前浏览器限制全屏，可按 F11 键进入全屏大屏模式");
      }
    });

    ensureTimers();
  } catch (err) {
    host.innerHTML = `<div class="ds-empty">加载数据大屏失败：${escapeHtml(err instanceof Error ? err.message : String(err))}</div>`;
  } finally {
    dsState.loading = false;
  }
}
