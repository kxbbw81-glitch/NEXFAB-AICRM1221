/**
 * === CUSTOM: nexfab 全景指挥工作台 (10 KPI + AI 工作秘书 95% 自动待办 + 获客发信 + 15邮箱全貌 + 真实3D行业情报 + 老板经营与资产体检) ===
 */
import { activateNavView, state } from "../prototype-api";
import { renderTodos, updateTodoChips } from "./dashboard";
import { type Todo } from "./models";
import { escapeHtml, qs } from "./shared";
import { api, toast } from "./ui";

interface SecretaryItem {
  id: string;
  severity: "urgent" | "high" | "medium" | "info";
  category: string;
  title: string;
  reason: string;
  actionLabel: string;
  targetView: string;
  targetThreadId?: string;
}

interface ManualTodo {
  id: string;
  title: string;
  priority: string;
  dueAt: string;
  done: boolean;
}

interface CommandCenterResponse {
  ok: boolean;
  generatedAt: string;
  isSupervisor: boolean;
  kpis: {
    autoFlowStatus: string;
    todayLeadsCount: number;
    totalLeadsCount: number;
    weekLeadsCount: number;
    todayOutboundCount: number;
    totalOutboundSent: number;
    totalOutboundFailed: number;
    openRatePct: number;
    replyRatePct: number;
    totalThreads: number;
    totalInboundMails: number;
    todayActiveThreads: number;
    gradeACount: number;
    totalMailOutbound: number;
    totalMuseReplies: number;
    totalHumanReplies: number;
    pendingReplyCount: number;
    overdue24hReplyCount: number;
    pendingOutboxCount: number;
    failedOutboxCount: number;
    waUnreadCount: number;
    secretaryCount: number;
    secretaryUrgentCount: number;
    manualTodoCount: number;
    totalQuotesCount: number;
    sampleQuotesCount: number;
    bulkQuotesCount: number;
    pendingApprovalsCount: number;
    usdFx: number;
    specialtySharePct: number;
    sampleTotalCount: number;
    sampleTestingCount: number;
    sampleConvRatePct: number;
    openDealsCount: number;
    pipelineUsd: number;
    activeOrdersCount: number;
    totalOrderUsd: number;
    inTransitShipmentsCount: number;
    settledOrdersCount: number;
    totalActualProfitRmb: number;
    totalBudgetProfitRmb: number;
    avgActualMarginPct: number;
    dormantWonCount: number;
  };
  secretaryItems: SecretaryItem[];
  manualTodos: ManualTodo[];
  prospectingAudit: {
    autoFlowEnabled: boolean;
    lastRunAt: string;
    lastRunSummary: string;
    todayLeadsCount: number;
    weekLeadsCount: number;
    totalLeadsCount: number;
    todayOutboundCount: number;
    weekOutboundCount: number;
    totalOutboundSent: number;
    totalOpened: number;
    totalReplied: number;
    totalOutboundFailed: number;
    openRatePct: number;
    replyRatePct: number;
    recentOutbound: Array<{
      id: string;
      to: string;
      subject: string;
      senderEmail: string;
      status: string;
      openCount: number;
      replied: boolean;
      sentAt: string;
    }>;
  };
  mailOverview: {
    mailboxRows: Array<{
      mailbox: string;
      ownerName: string;
      threads: number;
      inbound: number;
      museReplies: number;
      humanReplies: number;
      pendingReply: number;
      overdue24h: number;
      suggestTakeover: number;
      gradeA: number;
    }>;
    pendingReplyQueue: Array<{
      id: string;
      company: string;
      customerEmail: string;
      mailbox: string;
      ownerName: string;
      intentGrade: string;
      subjectLatest: string;
      waitHours: number;
      aiSummary: string;
      suggestTakeover: boolean;
    }>;
  };
  productMix: {
    specLineCount: number;
    stdLineCount: number;
    specialtySharePct: number;
    topModels: Array<{ name: string; count: number; totalQty: number; isSpecialty: boolean }>;
    sampleTotalCount: number;
    sampleTestingCount: number;
    sampleConvertedCount: number;
    sampleConvRatePct: number;
    stagnantSamplesCount: number;
  };
  ordersAndSamples: {
    activeOrders: Array<{
      id: string;
      orderNo: string;
      customerName: string;
      currency: string;
      amount: number;
      status: string;
      expectedShipAt: string;
    }>;
    testingSamples: Array<{
      id: string;
      sampleNo: string;
      company: string;
      status: string;
      daysElapsed: number;
    }>;
  };
  funnel: Array<{ label: string; count: number; jump: string }>;
  assetHealth: Array<{
    key: string;
    label: string;
    current: number;
    total: number;
    pct: number;
    hint: string;
    jump: string;
  }>;
}

interface IndustryRadarResponse {
  ok: boolean;
  fetchedAt: string;
  live: boolean;
  sourcesOk: string[];
  items: Array<{
    id: string;
    source: string;
    category: "设备新品" | "耗材与原料" | "行业与商业";
    titleEn: string;
    titleZh: string;
    link: string;
    publishedAt: string;
    actionTodo: string;
  }>;
}

const DAILY_QUOTES = [
  "今天的开发信与报价单，就是下个月的回款单。",
  "每一封 24 小时内的专业回复，都在拉近下一个大柜订单。",
  "普通料拼价格，工程料拼利润；把高毛利 PAHT-CF / PA12 打出去。",
  "把繁琐留给系统与 AI 秘书，把速度与专业留给每一位海外买家。",
  "关注客户国家节假日，提前三天沟通，胜过节后十封催单。",
  "从 5 卷免费试样到 500 卷大货，始于今天这封高质量跟进。"
];

interface HolidaySpec { name: string; startMD: string; endMD: string; days: number }
const CN_HOLIDAYS: HolidaySpec[] = [
  { name: "元旦", startMD: "01-01", endMD: "01-03", days: 3 },
  { name: "春节", startMD: "02-06", endMD: "02-12", days: 7 },
  { name: "清明", startMD: "04-04", endMD: "04-06", days: 3 },
  { name: "劳动节", startMD: "05-01", endMD: "05-05", days: 5 },
  { name: "端午", startMD: "06-19", endMD: "06-21", days: 3 },
  { name: "中秋", startMD: "09-25", endMD: "09-27", days: 3 },
  { name: "国庆", startMD: "10-01", endMD: "10-07", days: 7 }
];
const COUNTRY_HOLIDAYS: Record<string, { label: string; holidays: HolidaySpec[] }> = {
  US: { label: "🇺🇸 美国", holidays: [{ name: "新年", startMD: "01-01", endMD: "01-01", days: 1 }, { name: "独立日", startMD: "07-04", endMD: "07-04", days: 1 }, { name: "感恩节", startMD: "11-26", endMD: "11-27", days: 2 }, { name: "圣诞节", startMD: "12-25", endMD: "12-26", days: 2 }] },
  DE: { label: "🇩🇪 德国", holidays: [{ name: "新年", startMD: "01-01", endMD: "01-01", days: 1 }, { name: "复活节", startMD: "04-03", endMD: "04-06", days: 4 }, { name: "圣诞假期", startMD: "12-25", endMD: "12-26", days: 2 }] },
  GB: { label: "🇬🇧 英国", holidays: [{ name: "新年", startMD: "01-01", endMD: "01-01", days: 1 }, { name: "圣诞节礼日", startMD: "12-25", endMD: "12-26", days: 2 }] },
  AU: { label: "🇦🇺 澳洲", holidays: [{ name: "国庆日", startMD: "01-26", endMD: "01-26", days: 1 }, { name: "圣诞新年", startMD: "12-25", endMD: "12-26", days: 2 }] },
  JP: { label: "🇯🇵 日本", holidays: [{ name: "新年", startMD: "01-01", endMD: "01-03", days: 3 }, { name: "黄金周", startMD: "05-03", endMD: "05-05", days: 3 }] }
};

function nextHoliday(list: HolidaySpec[]) {
  const now = new Date();
  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  let best: { name: string; range: string; days: number; daysUntil: number } | null = null;
  for (const yOff of [0, 1]) {
    const y = now.getFullYear() + yOff;
    for (const h of list) {
      const [sm, sd] = h.startMD.split("-").map(Number);
      const [em, ed] = h.endMD.split("-").map(Number);
      const diff = Math.ceil((new Date(y, sm - 1, sd).getTime() - todayStart) / 86400_000);
      if (diff >= 0 && (!best || diff < best.daysUntil)) {
        best = { name: h.name, range: h.startMD === h.endMD ? `${sm}.${sd}` : `${sm}.${sd}-${em}.${ed}`, days: h.days, daysUntil: diff };
      }
    }
  }
  return best || { name: "元旦", range: "1.1-1.3", days: 3, daysUntil: 10 };
}

function todayCnLabel(): string {
  const d = new Date();
  return `${d.getMonth() + 1}月${d.getDate()}日 星期${["日", "一", "二", "三", "四", "五", "六"][d.getDay()]}`;
}

function fmtUsd(n: number): string {
  const v = Math.round(Number(n) || 0);
  if (v >= 1000) return `$${(v / 1000).toFixed(1).replace(/\.0$/, "")}K`;
  return `$${v.toLocaleString("en-US")}`;
}

function fmtRmb(n: number): string {
  const v = Math.round(Number(n) || 0);
  return `${v < 0 ? "-" : ""}¥${Math.abs(v).toLocaleString("en-US")}`;
}

function fmtTimeShort(iso?: string): string {
  if (!iso) return "-";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(5, 16);
  return `${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")} ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

function snoozeStorageKey(): string {
  return `nf_sec_snooze_${new Date().toISOString().slice(0, 10)}`;
}

function getSnoozedIds(): Set<string> {
  try {
    const arr = JSON.parse(localStorage.getItem(snoozeStorageKey()) || "[]");
    return new Set(Array.isArray(arr) ? arr : []);
  } catch {
    return new Set();
  }
}

function addSnoozedId(id: string) {
  const set = getSnoozedIds();
  set.add(id);
  try {
    localStorage.setItem(snoozeStorageKey(), JSON.stringify([...set]));
  } catch {}
}

let cachedIndustry: IndustryRadarResponse | null = null;
let loadingIndustry = false;

export async function renderCommandWorkbench(): Promise<void> {
  const host = qs<HTMLElement>("#nexfabWorkbenchFusion");
  if (!host || !state.user) return;

  const countryCode = localStorage.getItem("nexfab_wb_country") || "US";
  const cnHoliday = nextHoliday(CN_HOLIDAYS);
  const countryInfo = COUNTRY_HOLIDAYS[countryCode] || COUNTRY_HOLIDAYS.US;
  const custHoliday = nextHoliday(countryInfo.holidays);
  const dailyQuote = DAILY_QUOTES[Math.floor(Date.now() / 86400_000) % DAILY_QUOTES.length];

  const data = await api<CommandCenterResponse>("/api/workbench/command-center").catch(() => null);
  if (!data?.ok) {
    host.innerHTML = `<div class="nf-cmd-empty">工作台数据加载失败，请点击刷新重试。</div>`;
    return;
  }

  // 异步拉取实时 3D 行业情报（不阻塞主工作台秒开）
  if (!cachedIndustry && !loadingIndustry) {
    loadingIndustry = true;
    void api<IndustryRadarResponse>("/api/workbench/industry-radar")
      .then((res) => {
        if (res?.ok) {
          cachedIndustry = res;
          const slot = qs<HTMLElement>("#nfIndustryRadarSlot", host);
          if (slot) {
            slot.innerHTML = renderIndustryListHtml(res);
            bindIndustryTodoButtons(slot);
          }
        }
      })
      .finally(() => {
        loadingIndustry = false;
      });
  }

  const k = data.kpis;
  const snoozed = getSnoozedIds();
  const activeSecretary = data.secretaryItems.filter((item) => !snoozed.has(item.id));
  const p = data.prospectingAudit;
  const m = data.mailOverview;
  const pm = data.productMix;
  const maxFunnel = Math.max(1, ...data.funnel.map((f) => f.count));

  host.innerHTML = `
    <div class="nf-cmd-wrap">
      <!-- 1. 顶部氛围条（保留：每日一句 + 日期 + 中外节假日倒计时） -->
      <div class="nf-atmo-bar">
        <div class="nf-atmo-marquee-wrap">
          <span class="nf-atmo-tag">每日一句</span>
          <div class="nf-atmo-marquee"><span>${escapeHtml(dailyQuote)}</span></div>
        </div>
        <div class="nf-atmo-right">
          <span>📅 ${escapeHtml(todayCnLabel())}</span>
          <span>🇨🇳 距${escapeHtml(cnHoliday.name)} <b>${cnHoliday.daysUntil}</b> 天</span>
          <label class="nf-atmo-country">
            <select id="nfCmdCountrySelect" aria-label="切换客户国家假日">
              ${Object.entries(COUNTRY_HOLIDAYS).map(([code, info]) => `<option value="${code}" ${code === countryCode ? "selected" : ""}>${escapeHtml(info.label)}</option>`).join("")}
            </select>
            <span>${escapeHtml(custHoliday.name)} <b>${custHoliday.daysUntil}</b> 天</span>
          </label>
          <button type="button" class="nf-cmd-mini-btn nf-cmd-approval-btn ${k.pendingApprovalsCount > 0 ? "has-pending" : ""}" data-cmd-jump="approval-center" title="进入审批中心处理待办审批">
            📋 审批中心${k.pendingApprovalsCount > 0 ? ` <em>${k.pendingApprovalsCount}</em>` : ""}
          </button>
          <button type="button" class="nf-cmd-mini-btn" id="nfCmdRefreshAll">刷新全貌</button>
        </div>
      </div>

      <!-- 2. 10 枚紧凑高密度作战 KPI 卡（2 行 × 5 列，全部真实数据、点击直达） -->
      <div class="nf-cmd-kpi-grid">
        <div class="nf-cmd-kpi clickable ${p.todayLeadsCount === 0 ? "warn" : ""}" data-cmd-jump="auto-flow">
          <div class="nf-cmd-kpi-top"><span>① 获客计划执行</span><em>${escapeHtml(k.autoFlowStatus)}</em></div>
          <b>+${k.todayLeadsCount} <small>今日线索</small></b>
          <p>近7天 +${k.weekLeadsCount} · 线索池 ${k.totalLeadsCount}</p>
        </div>

        <div class="nf-cmd-kpi clickable ${k.todayOutboundCount === 0 && k.totalMailOutbound === 0 ? "warn" : ""}" data-cmd-jump="muse-mail">
          <div class="nf-cmd-kpi-top"><span>② 开发信实发</span><em>打开 ${k.openRatePct}%</em></div>
          <b>${k.todayOutboundCount} <small>今日 / 累计 ${k.totalOutboundSent}</small></b>
          <p>回复率 ${k.replyRatePct}% · 失败/退信 ${k.totalOutboundFailed}</p>
        </div>

        <div class="nf-cmd-kpi clickable brand" data-cmd-jump="muse-mail">
          <div class="nf-cmd-kpi-top"><span>③ 客户邮件获取</span><em>A类 ${k.gradeACount}</em></div>
          <b>${k.totalThreads} <small>活跃客户会话</small></b>
          <p>累计收信 ${k.totalInboundMails} · 今日活跃 ${k.todayActiveThreads}</p>
        </div>

        <div class="nf-cmd-kpi clickable ${k.pendingReplyCount > 0 ? "danger" : "ok"}" data-cmd-jump="muse-mail">
          <div class="nf-cmd-kpi-top"><span>④ 实发回复 & 待复</span><em>超24h: ${k.overdue24hReplyCount}</em></div>
          <b>${k.pendingReplyCount} <small>位待回复</small></b>
          <p>实发 ${k.totalMailOutbound}（AI ${k.totalMuseReplies} / 人工 ${k.totalHumanReplies}）</p>
        </div>

        <div class="nf-cmd-kpi clickable ${k.secretaryUrgentCount > 0 ? "danger" : "ok"}" data-cmd-jump="dashboard">
          <div class="nf-cmd-kpi-top"><span>⑤ AI 工作秘书</span><em>紧急 ${k.secretaryUrgentCount}</em></div>
          <b>${activeSecretary.length} <small>项自动提醒</small></b>
          <p>随手记待办 ${k.manualTodoCount} · WA未读 ${k.waUnreadCount}</p>
        </div>

        <div class="nf-cmd-kpi clickable ${k.pendingApprovalsCount > 0 ? "danger" : ""}" data-cmd-jump="quote-governance">
          <div class="nf-cmd-kpi-top"><span>⑥ 报价 & L3 风控</span><em>USD ${k.usdFx}</em></div>
          <b>${k.totalQuotesCount} <small>份报价单</small></b>
          <p>样品 ${k.sampleQuotesCount} / 大货 ${k.bulkQuotesCount} · L3待审 ${k.pendingApprovalsCount}</p>
        </div>

        <div class="nf-cmd-kpi clickable" data-cmd-jump="samples">
          <div class="nf-cmd-kpi-top"><span>⑦ 样品转大货率</span><em>测试中 ${k.sampleTestingCount}</em></div>
          <b>${k.sampleConvRatePct}% <small>转化率</small></b>
          <p>累计寄样 ${k.sampleTotalCount} · 沉没>10天 ${pm.stagnantSamplesCount}</p>
        </div>

        <div class="nf-cmd-kpi clickable" data-cmd-jump="quick-quote">
          <div class="nf-cmd-kpi-top"><span>⑧ 产品结构健康度</span><em>SOP 主推工程料</em></div>
          <b>${k.specialtySharePct}% <small>工程/特种料</small></b>
          <p>工程 ${pm.specLineCount} 行 vs 常规 ${pm.stdLineCount} 行</p>
        </div>

        <div class="nf-cmd-kpi clickable" data-cmd-jump="orders">
          <div class="nf-cmd-kpi-top"><span>⑨ 订单 & 物流履约</span><em>在途 ${k.inTransitShipmentsCount}</em></div>
          <b>${k.activeOrdersCount} 单 <small>${fmtUsd(k.totalOrderUsd)}</small></b>
          <p>活跃商机 ${k.openDealsCount} 个 · 管道 ${fmtUsd(k.pipelineUsd)}</p>
        </div>

        <div class="nf-cmd-kpi clickable ${k.dormantWonCount > 0 ? "warn" : "ok"}" data-cmd-jump="quote-governance">
          <div class="nf-cmd-kpi-top"><span>⑩ 财务实盘净利</span><em>均毛利 ${k.avgActualMarginPct}%</em></div>
          <b>${fmtRmb(k.totalActualProfitRmb)}</b>
          <p>已核算 ${k.settledOrdersCount} 单 · 断单预警 ${k.dormantWonCount} 客</p>
        </div>
      </div>

      <!-- 3. 🤖 AI 工作秘书（置顶核心区：95% 自动扫描必办 + 5% 手工随手记） -->
      <section class="nf-cmd-card nf-sec-card">
        <div class="nf-cmd-card-head">
          <div>
            <b>🤖 AI 工作秘书 · 今日必办清单（系统自动扫描 ${activeSecretary.length} 项）</b>
            <small>95% 待办由系统实时扫描 15 邮箱、获客自动流、L3 风控、样品、订单与资产缺口自动生成，处理完毕自动消单</small>
          </div>
          <div class="nf-cmd-head-actions">
            <span class="nf-cmd-pill red">🔴 紧急 ${activeSecretary.filter((x) => x.severity === "urgent").length}</span>
            <span class="nf-cmd-pill amber">🟠 今日必办 ${activeSecretary.filter((x) => x.severity === "high").length}</span>
            <span class="nf-cmd-pill blue">🔵 建议与基建 ${activeSecretary.filter((x) => x.severity === "medium" || x.severity === "info").length}</span>
            <button type="button" class="btn nf-xs-btn" data-cmd-jump="approval-center">📋 审批中心${k.pendingApprovalsCount > 0 ? ` (${k.pendingApprovalsCount})` : ""} →</button>
          </div>
        </div>
        <div class="nf-sec-grid">
          <div class="nf-sec-list">
            ${activeSecretary.length ? activeSecretary.map((item) => `
              <div class="nf-sec-row sev-${item.severity}">
                <span class="nf-sec-tag sev-${item.severity}">${escapeHtml(item.category)}</span>
                <div class="nf-sec-body">
                  <b>${escapeHtml(item.title)}</b>
                  <p>${escapeHtml(item.reason)}</p>
                </div>
                <div class="nf-sec-ops">
                  <button type="button" class="btn btn-primary nf-xs-btn" data-cmd-jump="${escapeHtml(item.targetView)}">${escapeHtml(item.actionLabel)} →</button>
                  <button type="button" class="btn secondary nf-xs-btn" data-sec-snooze="${escapeHtml(item.id)}" title="今天暂不提醒">暂缓</button>
                </div>
              </div>
            `).join("") : `<div class="nf-cmd-ok-banner">✅ 太棒了！AI 工作秘书扫描全部业务链路，当前没有积压的紧急异常待办。</div>`}
          </div>

          <div class="nf-manual-box">
            <div class="nf-manual-head">
              <b>✍️ 随手记（5% 私人临时提醒）</b>
              <small>回车即记</small>
            </div>
            <div class="nf-manual-input-row">
              <input type="text" id="nfQuickTodoInput" placeholder="输入私人提醒，如：下午3点给科雷迪核实PA12交期…" />
              <button type="button" class="btn nf-xs-btn" id="nfQuickTodoAdd">记一条</button>
            </div>
            <div class="nf-manual-list">
              ${data.manualTodos.length ? data.manualTodos.map((t) => `
                <label class="nf-manual-item">
                  <input type="checkbox" data-manual-done="${escapeHtml(t.id)}" />
                  <span>${escapeHtml(t.title)}</span>
                  <small>${escapeHtml((t.dueAt || "").slice(5, 16))}</small>
                </label>
              `).join("") : `<div class="nf-muted-tip">暂无手工临时提醒</div>`}
            </div>
          </div>
        </div>
      </section>

      <!-- 4. ① 获客计划 & 开发信实发审计 + ② 15邮箱横向积压与待回复队列 -->
      <div class="nf-cmd-grid-2">
        <section class="nf-cmd-card">
          <div class="nf-cmd-card-head">
            <div>
              <b>① 获客计划 & 开发信实发审计</b>
              <small>自动流最近运行：${p.lastRunAt ? escapeHtml(fmtTimeShort(p.lastRunAt)) : "暂无运行记录"} · 累计实发 ${p.totalOutboundSent} 封 · 回复 ${p.totalReplied} 封</small>
            </div>
            <div class="nf-cmd-head-actions">
              <button type="button" class="btn secondary nf-xs-btn" data-cmd-jump="auto-flow">自动流获客</button>
              <button type="button" class="btn secondary nf-xs-btn" data-cmd-jump="lead-finder">智能搜客</button>
            </div>
          </div>
          <div class="nf-cmd-card-body">
            <div class="nf-mini-stat-row">
              <div><span>今日新增线索</span><b>${p.todayLeadsCount}</b></div>
              <div><span>今日实发开发信</span><b>${p.todayOutboundCount}</b></div>
              <div><span>近7天实发</span><b>${p.weekOutboundCount}</b></div>
              <div><span>打开率 / 回复率</span><b>${p.openRatePct}% / ${p.replyRatePct}%</b></div>
            </div>
            <div class="nf-cmd-table-wrap">
              ${p.recentOutbound.length ? `
                <table class="nf-cmd-table">
                  <thead><tr><th>收件人</th><th>主题</th><th>状态 / 互动</th><th>发出时间</th></tr></thead>
                  <tbody>
                    ${p.recentOutbound.map((e) => `
                      <tr>
                        <td><b>${escapeHtml(e.to)}</b><div class="nf-sub-cell">${escapeHtml(e.senderEmail || "-")}</div></td>
                        <td class="nf-ellipsis">${escapeHtml(e.subject || "(无主题)")}</td>
                        <td>
                          <span class="nf-cmd-pill ${e.status === "failed" ? "red" : "green"}">${e.status === "failed" ? "失败" : "已发"}</span>
                          ${e.openCount > 0 ? `<span class="nf-cmd-pill blue">开 ${e.openCount}</span>` : ""}
                          ${e.replied ? `<span class="nf-cmd-pill amber">已回复</span>` : ""}
                        </td>
                        <td>${escapeHtml(fmtTimeShort(e.sentAt))}</td>
                      </tr>
                    `).join("")}
                  </tbody>
                </table>
              ` : `<div class="nf-muted-tip">CRM 开发信日志暂无记录（若开发信通过 Muse / Hostinger 外部发送，请看右侧 15 邮箱实发统计）。</div>`}
            </div>
          </div>
        </section>

        <section class="nf-cmd-card">
          <div class="nf-cmd-card-head">
            <div>
              <b>② 15 邮箱人效与积压全貌（共 ${m.mailboxRows.length} 个邮箱）</b>
              <small>按待回复积压排序 · 发件队列：待发 ${k.pendingOutboxCount} / 失败 ${k.failedOutboxCount}</small>
            </div>
            <button type="button" class="btn btn-primary nf-xs-btn" data-cmd-jump="muse-mail">进入邮件协同 →</button>
          </div>
          <div class="nf-cmd-card-body">
            <div class="nf-cmd-table-wrap">
              ${m.mailboxRows.length ? `
                <table class="nf-cmd-table">
                  <thead><tr><th>邮箱 / 负责人</th><th>客户</th><th>收信</th><th>实发(AI/人工)</th><th>待回复</th><th>超24h</th></tr></thead>
                  <tbody>
                    ${m.mailboxRows.slice(0, 8).map((row) => `
                      <tr class="clickable" data-cmd-jump="muse-mail">
                        <td><b>${escapeHtml(row.mailbox)}</b><div class="nf-sub-cell">${escapeHtml(row.ownerName)}</div></td>
                        <td>${row.threads}</td>
                        <td>${row.inbound}</td>
                        <td>${row.museReplies + row.humanReplies} <small style="color:#64748b;">(${row.museReplies}/${row.humanReplies})</small></td>
                        <td><b style="color:${row.pendingReply > 0 ? "#dc2626" : "#16a34a"};">${row.pendingReply}</b></td>
                        <td>${row.overdue24h > 0 ? `<span class="nf-cmd-pill red">${row.overdue24h}</span>` : "-"}</td>
                      </tr>
                    `).join("")}
                  </tbody>
                </table>
              ` : `<div class="nf-muted-tip">暂无 15 邮箱同步数据</div>`}
            </div>
          </div>
        </section>
      </div>

      <!-- 5. 待回复客户急诊队列 + ③ 今日 3D 打印机 & 耗材真实行业情报 -->
      <div class="nf-cmd-grid-2">
        <section class="nf-cmd-card">
          <div class="nf-cmd-card-head">
            <div>
              <b>📩 急需处理的待回复客户队列（TOP ${m.pendingReplyQueue.length}）</b>
              <small>最后一封是客户来信尚未回复 · 按 A/B 意向与等待时长排序</small>
            </div>
            <button type="button" class="btn secondary nf-xs-btn" data-cmd-jump="muse-mail">查看全部</button>
          </div>
          <div class="nf-cmd-card-body">
            <div class="nf-queue-list">
              ${m.pendingReplyQueue.length ? m.pendingReplyQueue.slice(0, 6).map((q) => `
                <div class="nf-queue-row clickable" data-cmd-jump="muse-mail">
                  <div style="min-width:0;flex:1;">
                    <div class="nf-queue-top">
                      ${q.intentGrade ? `<span class="nf-cmd-pill ${q.intentGrade === "A" ? "green" : "blue"}">${q.intentGrade}类</span>` : ""}
                      <b>${escapeHtml(q.company)}</b>
                      <span class="nf-sub-cell">${escapeHtml(q.mailbox)}</span>
                    </div>
                    <div class="nf-ellipsis" style="font-size:12px;color:#1e293b;margin-top:2px;">${escapeHtml(q.subjectLatest)}</div>
                    <div class="nf-ellipsis nf-sub-cell">${escapeHtml(q.aiSummary)}</div>
                  </div>
                  <div style="text-align:right;flex-shrink:0;">
                    <span class="nf-cmd-pill ${q.waitHours >= 24 ? "red" : "amber"}">等 ${q.waitHours}h</span>
                    ${q.suggestTakeover ? `<div style="margin-top:4px;"><span class="nf-cmd-pill red">建议接管</span></div>` : ""}
                  </div>
                </div>
              `).join("") : `<div class="nf-cmd-ok-banner">✅ 当前所有客户邮件均已回复，无积压。</div>`}
            </div>
          </div>
        </section>

        <section class="nf-cmd-card">
          <div class="nf-cmd-card-head">
            <div>
              <b>③ 今日 3D 打印机 & 耗材行业真实情报</b>
              <small>实时抓取 3DPrint / 3D Printing Industry / All3DP / Fabbaloo · 自动中文标题 + 一键转待办</small>
            </div>
            <button type="button" class="btn secondary nf-xs-btn" id="nfRefreshIndustryBtn">刷新实时情报</button>
          </div>
          <div class="nf-cmd-card-body" id="nfIndustryRadarSlot">
            ${cachedIndustry ? renderIndustryListHtml(cachedIndustry) : `<div class="nf-muted-tip">正在实时抓取今日全球 3D 打印机与耗材行业动态…</div>`}
          </div>
        </section>
      </div>

      <!-- 6. ④ 老板经营洞察（产品结构/热询/漏斗） + 订单/样品跟进 + 基础资产完备度体检 -->
      <div class="nf-cmd-grid-3">
        <section class="nf-cmd-card">
          <div class="nf-cmd-card-head">
            <div>
              <b>📊 老板经营洞察 · 产品结构与转化漏斗</b>
              <small>工程/特种料占比 ${pm.specialtySharePct}% · 样品转大货 ${pm.sampleConvRatePct}%</small>
            </div>
          </div>
          <div class="nf-cmd-card-body" style="display:grid;gap:12px;">
            <div>
              <div class="nf-sub-title">全链路真实转化漏斗</div>
              <div class="nf-funnel-bars">
                ${data.funnel.map((f) => {
                  const pct = Math.max(8, Math.round((f.count / maxFunnel) * 100));
                  return `
                    <div class="nf-funnel-row clickable" data-cmd-jump="${escapeHtml(f.jump)}">
                      <span class="nf-funnel-label">${escapeHtml(f.label)}</span>
                      <div class="nf-funnel-track"><div class="nf-funnel-fill" style="width:${pct}%"></div></div>
                      <b>${f.count}</b>
                    </div>
                  `;
                }).join("")}
              </div>
            </div>
            <div>
              <div class="nf-sub-title">近期热报 / 热询型号 TOP 5</div>
              ${pm.topModels.length ? pm.topModels.map((mod, idx) => `
                <div class="nf-top-model-row">
                  <span>#${idx + 1} ${escapeHtml(mod.name)} ${mod.isSpecialty ? `<em class="nf-cmd-pill amber">工程料</em>` : ""}</span>
                  <b>${mod.count} 次 · ${mod.totalQty} 卷</b>
                </div>
              `).join("") : `<div class="nf-muted-tip">在快速报价台登记报价后，此处自动统计客户最常询型号</div>`}
            </div>
          </div>
        </section>

        <section class="nf-cmd-card">
          <div class="nf-cmd-card-head">
            <div>
              <b>📦 订单履约 & 样品追踪</b>
              <small>进行中订单 ${data.ordersAndSamples.activeOrders.length} · 测试中样品 ${data.ordersAndSamples.testingSamples.length}</small>
            </div>
            <button type="button" class="btn secondary nf-xs-btn" data-cmd-jump="orders">订单中心</button>
          </div>
          <div class="nf-cmd-card-body" style="display:grid;gap:10px;">
            <div>
              <div class="nf-sub-title">进行中合同订单</div>
              ${data.ordersAndSamples.activeOrders.length ? data.ordersAndSamples.activeOrders.map((o) => `
                <div class="nf-mini-line clickable" data-cmd-jump="orders">
                  <div><b>${escapeHtml(o.orderNo)}</b> · ${escapeHtml(o.customerName)}</div>
                  <div><b>${escapeHtml(o.currency)} ${o.amount.toLocaleString("en-US")}</b> <span class="nf-cmd-pill blue">${escapeHtml(o.status)}</span></div>
                </div>
              `).join("") : `<div class="nf-muted-tip">当前无进行中合同订单</div>`}
            </div>
            <div>
              <div class="nf-sub-title">测试中样品单</div>
              ${data.ordersAndSamples.testingSamples.length ? data.ordersAndSamples.testingSamples.map((s) => `
                <div class="nf-mini-line clickable" data-cmd-jump="samples">
                  <div><b>${escapeHtml(s.sampleNo)}</b> · ${escapeHtml(s.company)}</div>
                  <div><span class="nf-cmd-pill ${s.daysElapsed >= 10 ? "red" : "amber"}">已寄 ${s.daysElapsed} 天</span></div>
                </div>
              `).join("") : `<div class="nf-muted-tip">当前无测试中样品单</div>`}
            </div>
          </div>
        </section>

        <section class="nf-cmd-card">
          <div class="nf-cmd-card-head">
            <div>
              <b>🧱 基础资产建设完备度体检</b>
              <small>看清供应商、产品库、TDS 与客户档案还缺多少没补齐</small>
            </div>
          </div>
          <div class="nf-cmd-card-body" style="display:grid;gap:10px;">
            ${data.assetHealth.map((a) => `
              <div class="nf-asset-row">
                <div class="nf-asset-top">
                  <b>${escapeHtml(a.label)}</b>
                  <span style="font-weight:700;color:${a.pct >= 80 ? "#16a34a" : a.pct >= 40 ? "#d97706" : "#dc2626"};">${a.pct}%</span>
                </div>
                <div class="nf-asset-bar"><div style="width:${a.pct}%;background:${a.pct >= 80 ? "#16a34a" : a.pct >= 40 ? "#f59e0b" : "#ef4444"};"></div></div>
                <div class="nf-asset-foot">
                  <span>${escapeHtml(a.hint)}</span>
                  <button type="button" class="nf-link-btn" data-cmd-jump="${escapeHtml(a.jump)}">去补齐 →</button>
                </div>
              </div>
            `).join("")}
          </div>
        </section>
      </div>
    </div>
  `;

  // 绑定交互事件
  host.querySelectorAll<HTMLElement>("[data-cmd-jump]").forEach((el) => {
    el.addEventListener("click", (e) => {
      if ((e.target as HTMLElement).closest("[data-sec-snooze]")) return;
      const view = el.dataset.cmdJump || "";
      if (view && view !== "dashboard") activateNavView(view);
    });
  });

  qs<HTMLSelectElement>("#nfCmdCountrySelect", host)?.addEventListener("change", (e) => {
    localStorage.setItem("nexfab_wb_country", (e.target as HTMLSelectElement).value);
    void renderCommandWorkbench();
  });

  qs<HTMLButtonElement>("#nfCmdRefreshAll", host)?.addEventListener("click", () => {
    void renderCommandWorkbench();
    toast("工作台全貌数据已刷新");
  });

  host.querySelectorAll<HTMLButtonElement>("[data-sec-snooze]").forEach((btn) => {
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      const id = btn.dataset.secSnooze || "";
      if (!id) return;
      addSnoozedId(id);
      toast("已将该项提醒暂缓至明日");
      void renderCommandWorkbench();
    });
  });

  const submitManualTodo = async () => {
    const input = qs<HTMLInputElement>("#nfQuickTodoInput", host);
    const title = input?.value.trim() || "";
    if (!title) return;
    try {
      const todayDue = `${new Date().toISOString().slice(0, 10)} 18:00`;
      await api("/api/todos", {
        method: "POST",
        body: JSON.stringify({ title, type: "follow_up", priority: "normal", dueAt: todayDue, related: "工作台随手记" })
      });
      if (input) input.value = "";
      toast("已记录临时提醒");
      const all = await api<{ todos?: Todo[] }>("/api/todos").catch(() => null);
      if (all?.todos) {
        state.todos = all.todos;
        renderTodos(state.todos);
        updateTodoChips(state.todos);
      }
      void renderCommandWorkbench();
    } catch (err) {
      toast(err instanceof Error ? err.message : "添加提醒失败", "error");
    }
  };

  qs<HTMLButtonElement>("#nfQuickTodoAdd", host)?.addEventListener("click", () => void submitManualTodo());
  qs<HTMLInputElement>("#nfQuickTodoInput", host)?.addEventListener("keydown", (e) => {
    if (e.key === "Enter") void submitManualTodo();
  });

  host.querySelectorAll<HTMLInputElement>("[data-manual-done]").forEach((cb) => {
    cb.addEventListener("change", async () => {
      const id = cb.dataset.manualDone || "";
      if (!id) return;
      try {
        await api(`/api/todos/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify({ done: true, status: "done" }) });
        toast("已完成该项待办");
        void renderCommandWorkbench();
      } catch (err) {
        toast(err instanceof Error ? err.message : "更新待办失败", "error");
      }
    });
  });

  qs<HTMLButtonElement>("#nfRefreshIndustryBtn", host)?.addEventListener("click", async () => {
    const slot = qs<HTMLElement>("#nfIndustryRadarSlot", host);
    if (slot) slot.innerHTML = `<div class="nf-muted-tip">正在实时抓取最新 3D 打印机与耗材资讯…</div>`;
    try {
      const res = await api<IndustryRadarResponse>("/api/workbench/industry-radar?force=1");
      cachedIndustry = res;
      if (slot) {
        slot.innerHTML = renderIndustryListHtml(res);
        bindIndustryTodoButtons(slot);
      }
      toast(res.live ? `已刷新 ${res.items.length} 条实时 3D 行业情报` : "当前网络环境暂无法直连海外 RSS 源");
    } catch {
      if (slot) slot.innerHTML = `<div class="nf-muted-tip">实时情报拉取超时，请稍后重试。</div>`;
    }
  });

  const existingSlot = qs<HTMLElement>("#nfIndustryRadarSlot", host);
  if (existingSlot && cachedIndustry) bindIndustryTodoButtons(existingSlot);
}

function renderIndustryListHtml(res: IndustryRadarResponse): string {
  if (!res.live || !res.items.length) {
    return `<div class="nf-muted-tip">暂未拉取到实时海外 3D 行业 RSS（服务器可能受网络限制，可稍后点击右上角「刷新实时情报」重试）。</div>`;
  }
  return `
    <div class="nf-news-list">
      ${res.items.slice(0, 6).map((n) => `
        <div class="nf-news-item">
          <div style="min-width:0;flex:1;">
            <div class="nf-news-top">
              <span class="nf-cmd-pill ${n.category === "耗材与原料" ? "amber" : n.category === "设备新品" ? "blue" : "gray"}">${escapeHtml(n.category)}</span>
              <span class="nf-sub-cell">${escapeHtml(n.source)} · ${escapeHtml(fmtTimeShort(n.publishedAt))}</span>
            </div>
            <a class="nf-news-title" href="${escapeHtml(n.link)}" target="_blank" rel="noopener noreferrer">${escapeHtml(n.titleZh)}</a>
            ${n.titleZh !== n.titleEn ? `<div class="nf-sub-cell nf-ellipsis">${escapeHtml(n.titleEn)}</div>` : ""}
          </div>
          <button type="button" class="btn secondary nf-xs-btn" data-news-todo="${escapeHtml(n.actionTodo)}">转待办</button>
        </div>
      `).join("")}
    </div>
  `;
}

function bindIndustryTodoButtons(container: HTMLElement) {
  container.querySelectorAll<HTMLButtonElement>("[data-news-todo]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const title = btn.dataset.newsTodo || "";
      if (!title) return;
      try {
        await api("/api/todos", {
          method: "POST",
          body: JSON.stringify({ title, type: "follow_up", priority: "normal", dueAt: `${new Date().toISOString().slice(0, 10)} 18:00`, related: "3D行业情报" })
        });
        toast("已转入随手记待办");
        void renderCommandWorkbench();
      } catch (err) {
        toast(err instanceof Error ? err.message : "转待办失败", "error");
      }
    });
  });
}
