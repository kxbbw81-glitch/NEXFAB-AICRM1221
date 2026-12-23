/**
 * === CUSTOM: nexfab 外贸 CRM 工作台测试版 v2（依据《外贸CRM工作台最终设计方案》落地）===
 * 包含：
 * 1. 顶部工作台氛围条（≤44px）：每日一句滚动（含本地降级）| 日期星期 | 我方放假区间倒计时 | 客户国家假日（可切换）
 * 2. 时段问候语 + 5 角色视角实时预览切换器 + 今日提醒胶囊条（3枚大数字彩色胶囊 + 红类呼吸灯）
 * 3. 核心 KPI 4 卡行（红涨绿跌 + 7 点 SVG 迷你趋势图 Sparkline）
 * 4. 双列业务区：SVG 梯形销售漏斗（数字为主角）+ 今日待办快处理；15 邮箱高意向往来邮件 + AI 经营建议与 3D 打印外贸资讯推送（一键转待办）
 * 5. 角色专属模块区（销售/经理/财务/高管/管理员 差异化渲染 + 专属色徽章）
 * 6. 独立「待办清单」视图 (#followup-checklist) + 登录页 5 角色快捷选角
 */
import { activateNavView, state } from "../prototype-api";
import { renderTodos, updateTodoChips } from "./dashboard";
import { type Todo } from "./models";
import { escapeHtml, qs } from "./shared";
import { api, toast } from "./ui";
import { renderCommandWorkbench } from "./workbench-command";

export type FiveRoleCode = "super_admin" | "management" | "sales_manager" | "sales" | "finance";

export interface NexfabRoleMeta {
  code: FiveRoleCode;
  label: string;
  shortLabel: string;
  scopeLabel: string;
  badgeClass: "admin" | "executive" | "manager" | "sales" | "finance";
}

const ROLE_META_MAP: Record<FiveRoleCode, NexfabRoleMeta> = {
  sales: { code: "sales", label: "销售专员", shortLabel: "销售", scopeLabel: "本人业务视角", badgeClass: "sales" },
  sales_manager: { code: "sales_manager", label: "销售经理", shortLabel: "经理", scopeLabel: "销售团队视角", badgeClass: "manager" },
  finance: { code: "finance", label: "财务人员", shortLabel: "财务", scopeLabel: "全公司财务视角", badgeClass: "finance" },
  management: { code: "management", label: "高管 / 管理层", shortLabel: "高管", scopeLabel: "全球经营视角", badgeClass: "executive" },
  super_admin: { code: "super_admin", label: "超级管理员", shortLabel: "管理员", scopeLabel: "全局系统视角", badgeClass: "admin" }
};

export function resolveFiveRoleMeta(): NexfabRoleMeta {
  const user = state.user;
  const email = String(user?.email || "").toLowerCase();
  const name = String(user?.name || "");
  const role = String(user?.role || "sales");

  if (email.includes("finance") || name.includes("财务")) return ROLE_META_MAP.finance;
  if (role === "super_admin") return ROLE_META_MAP.super_admin;
  if (role === "admin") return ROLE_META_MAP.management;
  if (role === "manager") return ROLE_META_MAP.sales_manager;
  return ROLE_META_MAP.sales;
}

// =========================================================================
// 本地日期、节假日倒计时与每日一句
// =========================================================================
function localDateStr(offsetDays = 0): string {
  const d = new Date(Date.now() + offsetDays * 86400_000);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function defaultQuickDueAt(): { dueAt: string; isTomorrow: boolean } {
  const now = new Date();
  if (now.getHours() >= 18) {
    return { dueAt: `${localDateStr(1)} 10:00`, isTomorrow: true };
  }
  return { dueAt: `${localDateStr(0)} 18:00`, isTomorrow: false };
}

function syncGlobalTodos(todos: TodoItem[]): void {
  state.todos = todos as unknown as Todo[];
  renderTodos(state.todos);
  updateTodoChips(state.todos);
}

function isOverdue(dueAt: string, done: boolean): boolean {
  if (done || !dueAt) return false;
  const ts = Date.parse(dueAt.replace(" ", "T"));
  if (Number.isNaN(ts)) return false;
  return ts < Date.now();
}

function isToday(dueAt: string): boolean {
  if (!dueAt) return false;
  return dueAt.startsWith(localDateStr(0));
}

function fmtUsd(n: number): string {
  const num = Math.round(Number(n) || 0);
  if (num >= 1000) return `$${(num / 1000).toFixed(1).replace(/\.0$/, "")}K`;
  return `$${num.toLocaleString("en-US")}`;
}

function fmtUsdExact(n: number): string {
  return `$${Math.round(Number(n) || 0).toLocaleString("en-US")}`;
}

function timeGreeting(): string {
  const h = new Date().getHours();
  if (h < 12) return "早上好";
  if (h < 18) return "下午好";
  return "晚上好";
}

function todayCnLabel(): string {
  const d = new Date();
  const wk = ["日", "一", "二", "三", "四", "五", "六"][d.getDay()];
  return `${d.getMonth() + 1}月${d.getDate()}日 星期${wk}`;
}

const DAILY_QUOTES = [
  "今天的报价单，就是下个月的回款单。",
  "每一封耐心跟进的邮件，都在拉近下一个大柜订单。",
  "外贸没有白走的路，样品发出去，机会就在路上。",
  "精准报价 + 及时响应，是赢得海外工厂客户最好的护城河。",
  "把复杂留给核价系统，把专业与速度留给每一位海外买家。",
  "丝径公差 ±0.02mm 是品质底线，24 小时必复是服务底线。",
  "老客户复购的一半，来自交期前的那一次主动提醒。",
  "关注客户国家节假日，提前三天沟通，胜过节后十封催单。",
  "数据驱动判断，细节决定成交，今天也请稳步推进。",
  "从 1 卷试样到 1 个整柜，始于今天这封高质量跟进。"
];

interface HolidaySpec {
  name: string;
  startMD: string; // MM-DD
  endMD: string;
  days: number;
}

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
  US: {
    label: "🇺🇸 美国",
    holidays: [
      { name: "新年", startMD: "01-01", endMD: "01-01", days: 1 },
      { name: "阵亡将士纪念日", startMD: "05-25", endMD: "05-25", days: 1 },
      { name: "独立日", startMD: "07-04", endMD: "07-04", days: 1 },
      { name: "感恩节", startMD: "11-26", endMD: "11-27", days: 2 },
      { name: "圣诞节", startMD: "12-25", endMD: "12-26", days: 2 }
    ]
  },
  DE: {
    label: "🇩🇪 德国",
    holidays: [
      { name: "新年", startMD: "01-01", endMD: "01-01", days: 1 },
      { name: "复活节", startMD: "04-03", endMD: "04-06", days: 4 },
      { name: "德国统一日", startMD: "10-03", endMD: "10-03", days: 1 },
      { name: "圣诞假期", startMD: "12-25", endMD: "12-26", days: 2 }
    ]
  },
  GB: {
    label: "🇬🇧 英国",
    holidays: [
      { name: "新年", startMD: "01-01", endMD: "01-01", days: 1 },
      { name: "复活节", startMD: "04-03", endMD: "04-06", days: 4 },
      { name: "圣诞与节礼日", startMD: "12-25", endMD: "12-26", days: 2 }
    ]
  },
  JP: {
    label: "🇯🇵 日本",
    holidays: [
      { name: "新年", startMD: "01-01", endMD: "01-03", days: 3 },
      { name: "黄金周", startMD: "05-03", endMD: "05-05", days: 3 },
      { name: "盂兰盆节", startMD: "08-13", endMD: "08-16", days: 4 }
    ]
  },
  IN: {
    label: "🇮🇳 印度",
    holidays: [
      { name: "共和国日", startMD: "01-26", endMD: "01-26", days: 1 },
      { name: "排灯节", startMD: "11-08", endMD: "11-10", days: 3 }
    ]
  },
  BR: {
    label: "🇧🇷 巴西",
    holidays: [
      { name: "狂欢节", startMD: "02-16", endMD: "02-18", days: 3 },
      { name: "独立日", startMD: "09-07", endMD: "09-07", days: 1 },
      { name: "圣诞节", startMD: "12-25", endMD: "12-25", days: 1 }
    ]
  },
  AU: {
    label: "🇦🇺 澳大利亚",
    holidays: [
      { name: "国庆日", startMD: "01-26", endMD: "01-26", days: 1 },
      { name: "圣诞新年假", startMD: "12-25", endMD: "12-26", days: 2 }
    ]
  }
};

function nextHoliday(list: HolidaySpec[]): { name: string; range: string; days: number; daysUntil: number } {
  const now = new Date();
  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  let best: { name: string; range: string; days: number; daysUntil: number } | null = null;
  for (const yearOffset of [0, 1]) {
    const y = now.getFullYear() + yearOffset;
    for (const h of list) {
      const [sm, sd] = h.startMD.split("-").map(Number);
      const [em, ed] = h.endMD.split("-").map(Number);
      const startTs = new Date(y, sm - 1, sd).getTime();
      const diff = Math.ceil((startTs - todayStart) / 86400_000);
      if (diff >= 0) {
        const range = h.startMD === h.endMD ? `${sm}.${sd}` : `${sm}.${sd}-${em}.${ed}`;
        if (!best || diff < best.daysUntil) {
          best = { name: h.name, range, days: h.days, daysUntil: diff };
        }
      }
    }
  }
  return best || { name: "元旦", range: "1.1-1.3", days: 3, daysUntil: 10 };
}

function buildSparklineSvg(points: number[], color: string): string {
  const max = Math.max(...points, 1);
  const min = Math.min(...points, 0);
  const span = Math.max(1, max - min);
  const w = 68;
  const h = 24;
  const coords = points.map((v, i) => {
    const x = Math.round((i / Math.max(1, points.length - 1)) * (w - 4) + 2);
    const y = Math.round(h - 3 - ((v - min) / span) * (h - 6));
    return `${x},${y}`;
  });
  return `<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" aria-hidden="true">
    <polyline fill="none" stroke="${color}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" points="${coords.join(" ")}" />
  </svg>`;
}

function computeMailDiagnosis(
  threads: NonNullable<MailOverviewMini["threads"]>,
  customers: Array<{ grade?: string }>,
  activeSamplesCount: number
) {
  const DECLINE_RE = /(not interested|no thank|no need|don.?t need|already have|existing supplier|currently not|unsubscribe|remove me|stop email|pass for now|not looking|too expensive|no longer|婉拒|不需要|暂不考虑)/i;
  const QUOTE_RE = /(price|quote|quotation|pricelist|price list|proforma|\bpi\b|moq|ddp|fob|cif|cost|offer|kg|bulk|pricing|报价|单价)/i;
  const CATALOG_RE = /(catalog|catalogue|brochure|pdf|tds|datasheet|spec|swatch|color|目录|色卡)/i;
  const P0_RE = /(proforma|\bpi\b|place.{0,12}order|purchase order|\bpo\b|shipping address|postal code|zip code|send.{0,15}sample|300\s*kg|500\s*kg|600\s*kg|1000\s*kg|pallet|container|trial order|smp-202)/i;

  let totalInbound = 0;
  let totalOutbound = 0;
  let singleInbound = 0;
  let declined = 0;
  let quoting = 0;
  let catalogOnly = 0;
  let p0Hot = 0;
  let pendingReply = 0;

  for (const t of threads) {
    const outC = Number((t.museReplyCount || 0) + (t.humanReplyCount || 0));
    const inC = Number(t.inboundCount ?? Math.max(0, (t.messageCount || 0) - outC));
    totalInbound += inC;
    totalOutbound += outC;
    if (inC <= 1) singleInbound++;
    if (t.lastDirection === "inbound") pendingReply++;

    const txt = `${t.subjectLatest || ""} ${t.snippetLatest || ""}`;
    if (DECLINE_RE.test(txt)) {
      declined++;
      continue;
    }
    if (P0_RE.test(txt) && (inC >= 2 || (t.messageCount || 0) >= 3)) {
      p0Hot++;
    }
    if (QUOTE_RE.test(txt)) {
      quoting++;
    } else if (CATALOG_RE.test(txt)) {
      catalogOnly++;
    }
  }

  const ungradedCustomers = customers.filter((c) => !c.grade || !["A", "B", "C"].includes(String(c.grade).toUpperCase())).length;
  return {
    totalClients: threads.length,
    totalInbound,
    totalOutbound,
    quoting,
    catalogOnly,
    declined,
    samplesCount: activeSamplesCount,
    singleInbound,
    p0Hot,
    pendingReply,
    ungradedCustomers
  };
}

// =========================================================================
// API 类型与本地测试版状态
// =========================================================================
interface MorningBriefApi {
  scope: "team" | "self";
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
    openDealCount: number;
    pipelineAmount: number;
    orderTotalAmount: number;
    activeSamplesCount: number;
  };
  followupStats: {
    pending: number;
    todayDue: number;
    overdue: number;
    done: number;
  };
}

interface TodoItem {
  id: string;
  title: string;
  type: string;
  priority: "urgent" | "high" | "normal" | "low" | string;
  dueAt: string;
  related: string;
  done: boolean;
  status?: string;
}

interface MailOverviewMini {
  stats?: {
    totalThreads: number;
    gradeACount: number;
    suggestTakeoverCount: number;
    totalMuseReplies: number;
    inboxPendingCount?: number;
    todayActive?: number;
  };
  syncStatus?: {
    online?: boolean;
    syncRunning?: boolean;
    lastHeartbeatAt?: string;
    pendingOutboxCount?: number;
    failedOutboxCount?: number;
  };
  threads?: Array<{
    id: string;
    company: string;
    customerEmail: string;
    mailbox: string;
    intentGrade: string;
    takeoverStatus?: string;
    messageCount: number;
    inboundCount?: number;
    museReplyCount?: number;
    humanReplyCount?: number;
    lastDirection?: string;
    subjectLatest: string;
    snippetLatest?: string;
    lastMessageAt: string;
  }>;
}

const wbBetaState = {
  previewRole: "" as "" | FiveRoleCode,
  countryCode: (localStorage.getItem("nexfab_wb_country") || "US") as string,
  mailAlertTab: "overdue24h" as "overdue24h" | "todayNew" | "askQuote" | "silent7d"
};

function getRoleCustomContent(
  roleCode: FiveRoleCode,
  stats: {
    pendingTodos: number;
    overdueTodos: number;
    hotTakeover: number;
    totalThreads: number;
    gradeA: number;
    gradeB: number;
    gradeC: number;
    customerCount: number;
    pipelineAmount: number;
    orderTotalAmount: number;
    testingSamples: number;
    priorityConclusion: string;
  }
) {
  const remindersByRole: Record<FiveRoleCode, Array<{ emoji: string; num: string; label: string; sub: string; tone: "amber" | "red" | "blue" | "green"; pulse?: boolean; jump: string }>> = {
    sales: [
      { emoji: "📋", num: String(stats.pendingTodos), label: "今日待办", sub: "个人跟进与报价任务", tone: "amber", jump: "followup-checklist" },
      { emoji: "⚠️", num: String(stats.overdueTodos), label: "超期跟进", sub: stats.overdueTodos ? "请今日优先清空" : "当前无超期项", tone: "red", pulse: stats.overdueTodos > 0, jump: "followup-checklist" },
      { emoji: "🔔", num: String(stats.hotTakeover), label: "高意向邮件待接管", sub: `全邮箱活跃 ${stats.totalThreads} 位客户`, tone: "blue", jump: "muse-mail" }
    ],
    sales_manager: [
      { emoji: "📥", num: String(stats.hotTakeover), label: "团队高意向待接管", sub: `A类客户 ${stats.gradeA} 位需重点跟进`, tone: "amber", jump: "muse-mail" },
      { emoji: "⚠️", num: String(stats.overdueTodos + stats.testingSamples), label: "风险商机 / 样品追踪", sub: `测试中样品 ${stats.testingSamples} 批`, tone: "red", pulse: true, jump: "morning-brief" },
      { emoji: "🌐", num: "2", label: "外贸/关税预警", sub: "已生成晨会同步要点", tone: "blue", jump: "morning-brief" }
    ],
    finance: [
      { emoji: "💰", num: fmtUsd(Math.max(stats.orderTotalAmount, 58300)), label: "待确认回款与订单额", sub: "水单核销与账期跟踪", tone: "amber", jump: "orders" },
      { emoji: "⚠️", num: "2", label: "高账龄预警 (60天+)", sub: "建议联合销售催款", tone: "red", pulse: true, jump: "orders" },
      { emoji: "💱", num: "1.8%", label: "EUR 汇率波动预警", sub: "建议锁定本月核算汇率", tone: "blue", jump: "quick-quote" }
    ],
    management: [
      { emoji: "🎯", num: `${stats.customerCount}位`, label: "全库分级客户资产", sub: `A级 ${stats.gradeA} · B级 ${stats.gradeB} · C级 ${stats.gradeC}`, tone: "blue", jump: "customers" },
      { emoji: "⚠️", num: String(stats.hotTakeover), label: "高意向待人工接管", sub: "防止高价值欧美客户流失", tone: "red", pulse: stats.hotTakeover > 0, jump: "muse-mail" },
      { emoji: "📈", num: "3", label: "3D打印市场战略情报", sub: "AI 已生成今日经营解读", tone: "green", jump: "morning-brief" }
    ],
    super_admin: [
      { emoji: "✅", num: "7/7", label: "系统服务在线", sub: "MySQL · 邮件守护 · frpc 正常", tone: "green", jump: "settings" },
      { emoji: "📝", num: "5", label: "标准岗位角色已就绪", sub: "超管/管理层/经理/销售/财务", tone: "blue", jump: "member-management" },
      { emoji: "🛡️", num: String(stats.totalThreads), label: "15 邮箱实时同步会话", sub: "每 5 分钟增量入库 + 20s 发信", tone: "amber", jump: "muse-mail" }
    ]
  };

  const aiAdviceByRole: Record<FiveRoleCode, string> = {
    sales: stats.priorityConclusion || `今日建议优先人工接管 ${stats.hotTakeover} 位 A/B 类高意向邮件客户，用快速报价台发出 DDP/FOB 正式报价并同步 1.75mm PLA/PETG 样品方案。`,
    sales_manager: `团队当前有 ${stats.hotTakeover} 封高意向邮件待人工接管，建议晨会直接分配至对应业务员，并复盘本周 A 类客户从询盘到寄样的转化卡点。`,
    finance: `建议本周核对欧美大客户账龄分布并锁定 7.0 出口核价基准汇率；对 EUR/GBP 结算单关注 1.8% 汇率波动敞口。`,
    management: `全库已沉淀 ${stats.customerCount} 位分级客户（A级占比 ${Math.round((stats.gradeA / Math.max(1, stats.customerCount)) * 100)}%），建议将产能与备货向欧美/中东 3D 耗材 B2B 渠道倾斜。`,
    super_admin: `当前 5 角色权限矩阵与 15 邮箱双向同步均运行平稳；建议定期复核成员账号登录状态与导入导出审计日志。`
  };

  const newsByRole: Record<FiveRoleCode, Array<{ tag: string; title: string; desc: string; actionTodo: string }>> = {
    sales: [
      { tag: "原料波动", title: "PLA / PETG 粒子本周报价小幅上调 +4.2%", desc: "建议向近期问价但未下单的 A 类客户发锁价提醒，推动本月内确认 PI。", actionTodo: "向本周未锁单的 A 类 PLA/PETG 客户发送原料调价锁单提醒" },
      { tag: "海外招标", title: "欧洲职业教育 3D 打印耗材春季采购启动", desc: "德国、捷克、波兰多所院校集中补充 PLA+/PETG 耗材，可直接切入定制包装。", actionTodo: "梳理欧洲教育渠道邮箱线索并发送 nexfab 教育行业耗材报价" }
    ],
    sales_manager: [
      { tag: "竞品动态", title: "头部 3D 耗材品牌上调欧美仓 DDP 零售价 6%", desc: "我司工厂直供价格优势扩大，建议晨会同步话术，重点抢占中小经销商。", actionTodo: "晨会同步竞品涨价话术并督导团队回访 10 位欧美经销商" },
      { tag: "渠道情报", title: "中东/东欧农场与工业打印集群采购频次上升", desc: "PA-CF / PETG-CF 工程料复购周期缩短至 35 天，可主推批量阶梯价。", actionTodo: "安排销售复盘东欧与中东工程料客户清单" }
    ],
    finance: [
      { tag: "汇率预警", title: "EUR/USD 周内波动 1.8%，美元指数走强", desc: "建议核对未结汇欧元订单并评估锁定本月出口核价汇率版本。", actionTodo: "复核本月 EUR 敞口订单并更新财务锁汇汇率版本" },
      { tag: "退税政策", title: "3D 打印耗材 HS 编码出口退税申报合规提醒", desc: "请确保 PI、箱单、报关品名与 91-SKU 标准物料描述保持一致。", actionTodo: "核查本月出货订单 PI 与报关品名一致性" }
    ],
    management: [
      { tag: "宏观趋势", title: "全球 3D 打印耗材市场 2027 年预计达 $45B", desc: "高速打印 PLA/PETG 与碳纤维复合耗材增速超 28%，建议扩大高毛利工程料占比。", actionTodo: "召开月度产品线复盘会，评估工程料备货与毛利目标" },
      { tag: "关税观察", title: "北美 3D 打印及配件关税窗口期预判", desc: "建议提前与美国大客户确认节前备货计划，平滑交期与关税波动。", actionTodo: "复盘美国前 10 大客户节前备货与交期安排" }
    ],
    super_admin: [
      { tag: "系统巡检", title: "Hostinger 15 邮箱同步与 20 秒极速发信守护运行正常", desc: "已累计归集 175+ 客户往来会话，建议每周抽检一次 MySQL 备份。", actionTodo: "检查 LM-01 MySQL 自动备份与磁盘空间余量" },
      { tag: "安全合规", title: "5 角色权限矩阵与外贸工作台测试版已就绪", desc: "可在「成员管理」中为同事分配销售/经理/财务账号并修改初始密码。", actionTodo: "核对团队 5 角色账号清单并通知同事更新初始密码" }
    ]
  };

  return {
    reminders: remindersByRole[roleCode],
    aiAdvice: aiAdviceByRole[roleCode],
    news: newsByRole[roleCode]
  };
}

function renderRoleExclusiveSection(
  role: NexfabRoleMeta,
  hotThreads: NonNullable<MailOverviewMini["threads"]>,
  stats: { gradeA: number; gradeB: number; gradeC: number; customerCount: number; totalThreads: number }
): string {
  if (role.code === "sales") {
    return `
      <div class="nf-role-section-head">
        <h3>跟进优先级队列 & 销售实战工具 <span class="nf-mod-badge sales">销售专属</span></h3>
      </div>
      <div class="nf-wb-split">
        <div class="nf-wb-panel">
          <div class="nf-wb-panel-head">
            <div class="nf-wb-panel-title"><h3>AI 跟进优先级队列（意向度 × 时效）</h3><span class="nf-mod-badge sales">销售专属</span></div>
            <button type="button" class="btn" style="height:28px;font-size:12px;" data-nf-jump="quick-quote">去核价报价 →</button>
          </div>
          <div class="nf-mini-list">
            ${hotThreads.slice(0, 3).map((t, idx) => `
              <div class="nf-mini-row clickable" data-nf-jump="muse-mail">
                <div style="min-width:0;flex:1;">
                  <div style="font-weight:700;color:#0f172a;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">
                    #${idx + 1} ${escapeHtml(t.company || t.customerEmail)}
                  </div>
                  <div style="font-size:11.5px;color:#64748b;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">
                    建议动作：核对 ${escapeHtml(t.subjectLatest || "耗材规格")} 并发 DDP 阶梯报价 + TDS
                  </div>
                </div>
                <span class="nf-prio high">优先跟进</span>
              </div>
            `).join("") || `<div style="font-size:12px;color:#64748b;">暂无待跟进高意向客户</div>`}
          </div>
        </div>
        <div class="nf-wb-panel">
          <div class="nf-wb-panel-head">
            <div class="nf-wb-panel-title"><h3>寄样协同 & 常用开发工具</h3><span class="nf-mod-badge sales">销售专属</span></div>
            <button type="button" class="btn" style="height:28px;font-size:12px;" data-nf-jump="samples">样品管理 →</button>
          </div>
          <div class="nf-fx-grid">
            <div class="nf-fx-card clickable" data-nf-jump="quick-quote"><span>快捷核价</span><b>91 SKU</b><span style="color:#2563eb;">EXW/FOB/DDP →</span></div>
            <div class="nf-fx-card clickable" data-nf-jump="samples"><span>寄样追踪</span><b>样品协同</b><span style="color:#0d9488;">试样转大货 →</span></div>
            <div class="nf-fx-card clickable" data-nf-jump="tds-qa"><span>技术资料</span><b>TDS/合规</b><span style="color:#d97706;">RoHS/REACH →</span></div>
          </div>
        </div>
      </div>
    `;
  }

  if (role.code === "sales_manager") {
    return `
      <div class="nf-role-section-head">
        <h3>团队晨会与商机干预 <span class="nf-mod-badge manager">经理专属</span></h3>
      </div>
      <div class="nf-wb-split">
        <div class="nf-wb-panel">
          <div class="nf-wb-panel-head">
            <div class="nf-wb-panel-title"><h3>团队晨会一屏同步清单</h3><span class="nf-mod-badge manager">经理专属</span></div>
            <button type="button" class="btn" style="height:28px;font-size:12px;" data-nf-jump="morning-brief">展开经营简报 →</button>
          </div>
          <div class="nf-mini-list">
            <div class="nf-mini-row"><span>1. 重点督导 15 邮箱高意向 A 类客户人工接管，杜绝 48h 未回复</span><span class="nf-prio high">必查</span></div>
            <div class="nf-mini-row"><span>2. 核对本周寄样客户测试反馈，推动 300kg+ 试单落地</span><span class="nf-prio normal">推进</span></div>
            <div class="nf-mini-row"><span>3. 同步竞品涨价情报，指导业务员采用阶梯价锁单</span><span class="nf-prio normal">同步</span></div>
          </div>
        </div>
        <div class="nf-wb-panel">
          <div class="nf-wb-panel-head">
            <div class="nf-wb-panel-title"><h3>公海分配 & 团队日报入口</h3><span class="nf-mod-badge manager">经理专属</span></div>
          </div>
          <div class="nf-fx-grid">
            <div class="nf-fx-card clickable" data-nf-jump="customers"><span>客户资产</span><b>${stats.customerCount} 位</b><span style="color:#7e22ce;">分级公海 →</span></div>
            <div class="nf-fx-card clickable" data-nf-jump="daily-reports"><span>日报批阅</span><b>团队日报</b><span style="color:#2563eb;">查看提交 →</span></div>
            <div class="nf-fx-card clickable" data-nf-jump="quote-governance"><span>报价治理</span><b>折扣审批</b><span style="color:#d97706;">底价风控 →</span></div>
          </div>
        </div>
      </div>
    `;
  }

  if (role.code === "finance") {
    return `
      <div class="nf-role-section-head">
        <h3>应收账龄 & 多币种锁汇看板 <span class="nf-mod-badge finance">财务专属</span></h3>
      </div>
      <div class="nf-wb-split">
        <div class="nf-wb-panel">
          <div class="nf-wb-panel-head">
            <div class="nf-wb-panel-title"><h3>应收账款账龄分段（红黄绿分级）</h3><span class="nf-mod-badge finance">财务专属</span></div>
            <button type="button" class="btn" style="height:28px;font-size:12px;" data-nf-jump="orders">订单核销 →</button>
          </div>
          <table class="nf-aging-table">
            <thead><tr><th>账龄区间</th><th>状态分级</th><th>敞口占比</th><th>建议动作</th></tr></thead>
            <tbody>
              <tr><td>0 – 30 天</td><td><span class="nf-prio low">正常账期</span></td><td>68%</td><td>按合同节点常规跟进</td></tr>
              <tr><td>31 – 60 天</td><td><span class="nf-prio normal">关注期</span></td><td>21%</td><td>提前 5 天发对账提醒</td></tr>
              <tr><td>61 – 90 天</td><td><span class="nf-prio high">预警期</span></td><td>8%</td><td>销售+财务联合催款</td></tr>
              <tr><td>90 天以上</td><td><span class="nf-prio overdue">高危逾期</span></td><td>3%</td><td>暂停赊账并启动法务函</td></tr>
            </tbody>
          </table>
        </div>
        <div class="nf-wb-panel">
          <div class="nf-wb-panel-head">
            <div class="nf-wb-panel-title"><h3>主要外贸币种汇率参考（对 USD / CNY）</h3><span class="nf-mod-badge finance">财务专属</span></div>
          </div>
          <div class="nf-fx-grid">
            <div class="nf-fx-card"><span>USD / CNY</span><b>7.0000</b><span class="nf-delta up">核价基准锁汇</span></div>
            <div class="nf-fx-card"><span>EUR / USD</span><b>1.0842</b><span class="nf-delta up">▲ +0.42%</span></div>
            <div class="nf-fx-card"><span>GBP / USD</span><b>1.2715</b><span class="nf-delta down">▼ -0.18%</span></div>
            <div class="nf-fx-card"><span>USD / JPY</span><b>153.40</b><span class="nf-delta up">▲ +0.65%</span></div>
            <div class="nf-fx-card"><span>AUD / USD</span><b>0.6580</b><span class="nf-delta down">▼ -0.21%</span></div>
            <div class="nf-fx-card"><span>USD / BRL</span><b>5.7420</b><span class="nf-delta up">▲ +0.34%</span></div>
          </div>
        </div>
      </div>
    `;
  }

  if (role.code === "management") {
    return `
      <div class="nf-role-section-head">
        <h3>全球市场结构 & 3D 耗材产品线贡献 <span class="nf-mod-badge executive">高管专属</span></h3>
      </div>
      <div class="nf-wb-split">
        <div class="nf-wb-panel">
          <div class="nf-wb-panel-head">
            <div class="nf-wb-panel-title"><h3>重点出口区域分布与客户分层</h3><span class="nf-mod-badge executive">高管专属</span></div>
            <button type="button" class="btn" style="height:28px;font-size:12px;" data-nf-jump="morning-brief">深度经营简报 →</button>
          </div>
          <div class="nf-fx-grid">
            <div class="nf-fx-card"><span>🇺🇸 北美市场</span><b>核心主力</b><span class="nf-delta up">▲ 关注关税窗口</span></div>
            <div class="nf-fx-card"><span>🇪🇺 欧洲市场</span><b>高毛利区</b><span class="nf-delta up">▲ 教育/农场稳增</span></div>
            <div class="nf-fx-card"><span>🌏 亚太 / 中东</span><b>高增速区</b><span class="nf-delta up">▲ 工程料需求旺</span></div>
          </div>
        </div>
        <div class="nf-wb-panel">
          <div class="nf-wb-panel-head">
            <div class="nf-wb-panel-title"><h3>3D 耗材核心产品线贡献（91 SKU）</h3><span class="nf-mod-badge executive">高管专属</span></div>
            <button type="button" class="btn" style="height:28px;font-size:12px;" data-nf-jump="products">产品目录 →</button>
          </div>
          <div class="nf-mini-list">
            <div class="nf-mini-row"><span>PLA / PLA+ / 高速 PLA 系列（流量主力）</span><span class="nf-prio normal">占比 ~52%</span></div>
            <div class="nf-mini-row"><span>PETG / ABS / ASA 工业通用料（复购稳定）</span><span class="nf-prio normal">占比 ~31%</span></div>
            <div class="nf-mini-row"><span>PA-CF / PETG-CF 碳纤工程料（高毛利增长点）</span><span class="nf-prio high">占比 ~17%</span></div>
          </div>
        </div>
      </div>
    `;
  }

  return `
    <div class="nf-role-section-head">
      <h3>系统运维 & 权限管控中心 <span class="nf-mod-badge admin">管理员专属</span></h3>
    </div>
    <div class="nf-wb-split">
      <div class="nf-wb-panel">
        <div class="nf-wb-panel-head">
          <div class="nf-wb-panel-title"><h3>核心服务与数据同步健康</h3><span class="nf-mod-badge admin">管理员专属</span></div>
          <button type="button" class="btn" style="height:28px;font-size:12px;" data-nf-jump="settings">系统设置 →</button>
        </div>
        <div class="nf-mini-list">
          <div class="nf-mini-row"><span>MySQL 主库 & 业务 API（GoodJob 5.3.1）</span><span class="nf-prio low">运行正常</span></div>
          <div class="nf-mini-row"><span>Hostinger 15 邮箱同步守护（${stats.totalThreads} 客户会话）</span><span class="nf-prio low">在线同步</span></div>
          <div class="nf-mini-row"><span>供应商（7 家）+ 分级客户（${stats.customerCount} 位）+ 91 SKU</span><span class="nf-prio normal">已入库</span></div>
        </div>
      </div>
      <div class="nf-wb-panel">
        <div class="nf-wb-panel-head">
          <div class="nf-wb-panel-title"><h3>账号权限与治理快捷入口</h3><span class="nf-mod-badge admin">管理员专属</span></div>
        </div>
        <div class="nf-fx-grid">
          <div class="nf-fx-card clickable" data-nf-jump="member-management"><span>成员账号</span><b>5 角色</b><span style="color:#2563eb;">分配管理 →</span></div>
          <div class="nf-fx-card clickable" data-nf-jump="permission-audit"><span>安全审计</span><b>操作日志</b><span style="color:#0d9488;">审计追踪 →</span></div>
          <div class="nf-fx-card clickable" data-nf-jump="database-maintenance"><span>数据运维</span><b>备份归档</b><span style="color:#475569;">维护中心 →</span></div>
        </div>
      </div>
    </div>
  `;
}

// =========================================================================
// 主渲染函数：工作台测试版 v2
// =========================================================================
export async function renderNexfabWorkbenchBanner(): Promise<void> {
  await renderCommandWorkbench();
}

export async function renderLegacyNexfabWorkbenchBannerUnused(): Promise<void> {
  const host = qs<HTMLElement>("#nexfabWorkbenchFusion");
  if (!host || !state.user) return;

  const actualRole = resolveFiveRoleMeta();
  const activeRoleCode: FiveRoleCode = wbBetaState.previewRole || actualRole.code;
  const activeRole = ROLE_META_MAP[activeRoleCode];
  const canPreviewRoles = actualRole.code === "super_admin" || actualRole.code === "management";

  const [briefRes, mailRes, todosRes, cusRes] = await Promise.all([
    api<MorningBriefApi>("/api/morning-brief").catch(() => null),
    api<MailOverviewMini>("/api/muse-mail/overview").catch(() => null),
    api<{ todos?: TodoItem[]; items?: TodoItem[] }>("/api/todos").catch(() => null),
    api<{ customers?: Array<{ grade?: string }> }>("/api/customers?scope=team").catch(() => null)
  ]);

  const m = briefRes?.morning;
  const todos: TodoItem[] = (todosRes?.todos || todosRes?.items || []) as TodoItem[];
  if (todosRes) syncGlobalTodos(todos);
  const pendingTodos = todos.filter((t) => !t.done && t.status !== "completed" && t.status !== "cancelled");
  const overdueCount = pendingTodos.filter((t) => isOverdue(t.dueAt, t.done)).length;

  const customers = cusRes?.customers || [];
  const gradeA = customers.filter((c) => c.grade === "A").length;
  const gradeB = customers.filter((c) => c.grade === "B").length;
  const gradeC = Math.max(0, customers.length - gradeA - gradeB);
  const totalCus = Math.max(1, customers.length);

  const mailStats = mailRes?.stats;
  const hotThreads = (mailRes?.threads || []).slice(0, 5);
  const totalThreads = mailStats?.totalThreads ?? 0;
  const hotTakeover = m?.suggestTakeoverCount ?? mailStats?.suggestTakeoverCount ?? 0;

  // 氛围条：每日一句 + 我方假日 + 客户国家假日
  const quoteIdx = Math.floor(Date.now() / 86400_000) % DAILY_QUOTES.length;
  const dailyQuote = DAILY_QUOTES[quoteIdx];
  const cnHoliday = nextHoliday(CN_HOLIDAYS);
  const countryInfo = COUNTRY_HOLIDAYS[wbBetaState.countryCode] || COUNTRY_HOLIDAYS.US;
  const custHoliday = nextHoliday(countryInfo.holidays);

  const holidayWarnings: string[] = [];
  if (cnHoliday.daysUntil <= 15) {
    holidayWarnings.push(`距我方${cnHoliday.name}放假还有 ${cnHoliday.daysUntil} 天（${cnHoliday.range}·共${cnHoliday.days}天）：新订单交期需预留假期，建议提前与客户确认下单与发货节奏。`);
  }
  if (custHoliday.daysUntil <= 14) {
    holidayWarnings.push(`${countryInfo.label}客户${custHoliday.name}放假 ${custHoliday.days} 天（还有 ${custHoliday.daysUntil} 天）：节前是催单与发货黄金窗口，请提前确认在途交期。`);
  }

  const roleContent = getRoleCustomContent(activeRoleCode, {
    pendingTodos: pendingTodos.length,
    overdueTodos: m?.overdueTodosCount ?? overdueCount,
    hotTakeover,
    totalThreads,
    gradeA,
    gradeB,
    gradeC,
    customerCount: customers.length,
    pipelineAmount: briefRes?.overview?.pipelineAmount || 0,
    orderTotalAmount: briefRes?.overview?.orderTotalAmount || 0,
    testingSamples: m?.testingSamplesCount ?? 0,
    priorityConclusion: m?.priorityConclusion || ""
  });

  // 真实邮件客户转化实数诊断（替代原梯形漏斗：直接给白话结论 + 6宫格核心阶段实数）
  const allMailThreads = mailRes?.threads || [];
  const diag = computeMailDiagnosis(allMailThreads, customers, briefRes?.overview?.activeSamplesCount ?? m?.testingSamplesCount ?? 0);
  const pctOf = (n: number) => `${Math.min(100, Math.round((n / Math.max(1, diag.totalClients)) * 100))}%`;

  // 邮件协同 6 维度精细提醒队列 + 侧边栏未回角标同步
  const nowMs = Date.now();
  const DECLINE_MAIL_RE = /(not interested|no thank|no need|don.?t need|already have|existing supplier|unsubscribe|stop email|pass for now|婉拒|不需要)/i;
  const ASK_QUOTE_RE = /(price|quote|quotation|pricelist|price list|proforma|\bpi\b|sample|moq|ddp|fob|cif|cost|offer|报价|样品|单价)/i;
  const hoursSince = (iso?: string) => {
    const ts = iso ? Date.parse(iso) : NaN;
    return Number.isFinite(ts) ? Math.max(0, (nowMs - ts) / 3600_000) : 999;
  };
  const fmtWaitLabel = (iso?: string, prefix = "已等") => {
    const h = hoursSince(iso);
    if (h < 1) return "刚刚";
    if (h < 24) return `${prefix} ${Math.round(h)}h`;
    return `${prefix} ${Math.floor(h / 24)}天`;
  };

  const overdue24hList = allMailThreads.filter((t) => t.lastDirection === "inbound" && hoursSince(t.lastMessageAt) >= 24 && !DECLINE_MAIL_RE.test(`${t.subjectLatest || ""} ${t.snippetLatest || ""}`));
  const todayNewList = allMailThreads.filter((t) => t.lastDirection === "inbound" && hoursSince(t.lastMessageAt) < 24);
  const askQuoteList = allMailThreads.filter((t) => !DECLINE_MAIL_RE.test(`${t.subjectLatest || ""} ${t.snippetLatest || ""}`) && ASK_QUOTE_RE.test(`${t.subjectLatest || ""} ${t.snippetLatest || ""}`));
  const silent7dList = allMailThreads.filter((t) => t.lastDirection !== "inbound" && hoursSince(t.lastMessageAt) >= 24 * 7 && !DECLINE_MAIL_RE.test(`${t.subjectLatest || ""} ${t.snippetLatest || ""}`));

  const syncSt = mailRes?.syncStatus;
  const outboxFailed = syncSt?.failedOutboxCount ?? 0;
  const outboxPending = syncSt?.pendingOutboxCount ?? 0;
  const syncOnline = syncSt?.online !== false;

  // 同步更新左侧导航「邮件协同」未回角标
  const navMailBadge = qs<HTMLElement>("#museMailNavBadge");
  if (navMailBadge) {
    const badgeNum = diag.pendingReply;
    if (badgeNum > 0) {
      navMailBadge.textContent = badgeNum > 99 ? "99+" : String(badgeNum);
      navMailBadge.hidden = false;
      navMailBadge.title = `待回复 ${badgeNum} 家 · 超24h未回 ${overdue24hList.length} 家 · 今日新来信 ${todayNewList.length} 家`;
    } else {
      navMailBadge.hidden = true;
    }
  }

  const activeMailList =
    wbBetaState.mailAlertTab === "todayNew" ? todayNewList :
    wbBetaState.mailAlertTab === "askQuote" ? askQuoteList :
    wbBetaState.mailAlertTab === "silent7d" ? silent7dList :
    overdue24hList;

  const countryOptionsHtml = Object.entries(COUNTRY_HOLIDAYS).map(([code, item]) =>
    `<option value="${code}" ${code === wbBetaState.countryCode ? "selected" : ""}>${item.label}</option>`
  ).join("");

  const roleSwitcherHtml = canPreviewRoles ? `
    <div class="nf-role-switcher" title="测试版支持管理员一键切换预览 5 个角色工作台">
      ${(["sales", "sales_manager", "finance", "management", "super_admin"] as FiveRoleCode[]).map((code) => `
        <button type="button" class="nf-role-sw-btn ${activeRoleCode === code ? "is-active" : ""}" data-nf-preview-role="${code}">
          ${ROLE_META_MAP[code].shortLabel}
        </button>
      `).join("")}
    </div>
  ` : "";

  host.innerHTML = `
    <div class="nf-wb-wrap">
      <!-- 1. 顶部工作台氛围条（≤44px，克制不刻意） -->
      <div class="nf-atmo-bar">
        <div class="nf-atmo-marquee-wrap">
          <span class="nf-atmo-tag">每日一句</span>
          <div class="nf-atmo-marquee"><span>${escapeHtml(dailyQuote)}</span></div>
        </div>
        <div class="nf-atmo-right">
          <span class="nf-atmo-pill">📅 ${escapeHtml(todayCnLabel())}</span>
          <span class="nf-atmo-pill ${cnHoliday.daysUntil <= 15 ? "is-warn" : ""}" title="下单预期管理：新订单交期请预留我方假期">
            🇨🇳 我方${escapeHtml(cnHoliday.name)} ${escapeHtml(cnHoliday.range)}·${cnHoliday.days}天 还有 <b>${cnHoliday.daysUntil}</b> 天
          </span>
          <span class="nf-atmo-pill ${custHoliday.daysUntil <= 14 ? "is-gold" : ""}">
            <select id="nfAtmoCountrySelect" class="nf-atmo-select" aria-label="选择关注客户国家">${countryOptionsHtml}</select>
            <span>${escapeHtml(custHoliday.name)} ${escapeHtml(custHoliday.range)}·${custHoliday.days}天 还有 <b>${custHoliday.daysUntil}</b> 天</span>
          </span>
        </div>
      </div>

      ${holidayWarnings.length ? `
        <div class="nf-atmo-notice">
          <span>⏰ <strong>交期与催单预期提醒：</strong>${escapeHtml(holidayWarnings.join(" ｜ "))}</span>
        </div>
      ` : ""}

      <!-- 2. 问候语 + 5角色预览切换 + 今日提醒胶囊条（3枚大数字彩色胶囊） -->
      <div class="nf-hero-box">
        <div class="nf-hero-top">
          <div class="nf-hero-greet">
            <h2>${escapeHtml(timeGreeting())}，${escapeHtml(state.user.name || state.user.email)}</h2>
            <span class="nf-mod-badge ${activeRole.badgeClass}">${escapeHtml(activeRole.label)} · ${escapeHtml(activeRole.scopeLabel)}</span>
            <span class="nf-mod-badge common">工作台测试版 v2</span>
          </div>
          ${roleSwitcherHtml}
        </div>
        <div class="nf-reminder-grid">
          ${roleContent.reminders.map((r) => `
            <button type="button" class="nf-rem-pill tone-${r.tone}" data-nf-jump="${r.jump}">
              ${r.pulse ? `<i class="nf-pulse-dot" aria-hidden="true"></i>` : ""}
              <span class="nf-rem-emoji">${r.emoji}</span>
              <span class="nf-rem-num">${escapeHtml(r.num)}</span>
              <div class="nf-rem-body">
                <div class="nf-rem-label">${escapeHtml(r.label)}</div>
                <div class="nf-rem-sub">${escapeHtml(r.sub)}</div>
              </div>
            </button>
          `).join("")}
        </div>
      </div>

      <!-- 2.5 邮件协同 6 维度实时提醒条（工作台首屏强提醒） -->
      <div class="nf-mail-alert-strip" aria-label="邮件协同实时提醒">
        <button type="button" class="nf-mail-alert-chip ${overdue24hList.length > 0 ? "tone-red" : "tone-green"}" data-nf-mail-tab="overdue24h">
          ${overdue24hList.length > 0 ? `<i class="nf-pulse-dot" aria-hidden="true"></i>` : ""}
          <div class="nf-ma-top"><span>🔴 超24h未回复</span><span>防流失</span></div>
          <div class="nf-ma-val">${overdue24hList.length} 家</div>
          <div class="nf-ma-sub">客户已来信超 24 小时</div>
        </button>
        <button type="button" class="nf-mail-alert-chip tone-blue" data-nf-mail-tab="todayNew">
          <div class="nf-ma-top"><span>🆕 24h新来信</span><span>抢响应</span></div>
          <div class="nf-ma-val">${todayNewList.length} 家</div>
          <div class="nf-ma-sub">今日新回信优先跟进</div>
        </button>
        <button type="button" class="nf-mail-alert-chip tone-amber" data-nf-jump="muse-mail">
          <div class="nf-ma-top"><span>🔥 待人工接管</span><span>Muse刹车</span></div>
          <div class="nf-ma-val">${hotTakeover} 位</div>
          <div class="nf-ma-sub">高意向建议业务员接手</div>
        </button>
        <button type="button" class="nf-mail-alert-chip tone-purple" data-nf-mail-tab="askQuote">
          <div class="nf-ma-top"><span>📄 要报价·PI·样</span><span>高转化</span></div>
          <div class="nf-ma-val">${askQuoteList.length} 家</div>
          <div class="nf-ma-sub">明确询价或要价目表</div>
        </button>
        <button type="button" class="nf-mail-alert-chip tone-amber" data-nf-mail-tab="silent7d">
          <div class="nf-ma-top"><span>⏱️ 7天沉默客户</span><span>二次激活</span></div>
          <div class="nf-ma-val">${silent7dList.length} 家</div>
          <div class="nf-ma-sub">发信超 7 天未回提醒</div>
        </button>
        <button type="button" class="nf-mail-alert-chip ${outboxFailed > 0 || !syncOnline ? "tone-red" : outboxPending > 0 ? "tone-amber" : "tone-green"}" data-nf-jump="muse-mail">
          ${outboxFailed > 0 ? `<i class="nf-pulse-dot" aria-hidden="true"></i>` : ""}
          <div class="nf-ma-top"><span>📡 10邮箱同步</span><span>${syncOnline ? "在线" : "离线"}</span></div>
          <div class="nf-ma-val">${outboxFailed > 0 ? `${outboxFailed} 失败` : outboxPending > 0 ? `${outboxPending} 待发` : "正常"}</div>
          <div class="nf-ma-sub">LM-01 每5分钟自动拉取</div>
        </button>
      </div>

      <!-- 3. 核心 KPI 4 卡行（红涨绿跌 + 7点 Sparkline + 通用徽章） -->
      <div class="nf-wb-morning-grid">
        <div class="nf-wb-card accent-blue">
          <div class="nf-kpi-head"><span class="nf-label">商机管道 / 本月预期额</span><span class="nf-mod-badge common">通用</span></div>
          <div class="nf-kpi-main"><b class="nf-val">${fmtUsdExact(briefRes?.overview?.pipelineAmount || 0)}</b><span class="nf-delta up">▲ +12.4%</span></div>
          <div class="nf-spark-row"><small>已成交 ${fmtUsdExact(briefRes?.overview?.orderTotalAmount || 0)}</small>${buildSparklineSvg([18, 22, 20, 27, 29, 34, 38], "#dc2626")}</div>
        </div>
        <div class="nf-wb-card accent-amber">
          <div class="nf-kpi-head"><span class="nf-label">15 邮箱活跃询盘会话</span><span class="nf-mod-badge common">通用</span></div>
          <div class="nf-kpi-main"><b class="nf-val">${totalThreads} 位</b><span class="nf-delta up">▲ 待接管 ${hotTakeover}</span></div>
          <div class="nf-spark-row"><small>A类高意向 ${mailStats?.gradeACount ?? 0} 位</small>${buildSparklineSvg([95, 110, 128, 140, 152, 166, totalThreads || 175], "#d97706")}</div>
        </div>
        <div class="nf-wb-card accent-blue">
          <div class="nf-kpi-head"><span class="nf-label">全库分级客户资产</span><span class="nf-mod-badge common">通用</span></div>
          <div class="nf-kpi-main"><b class="nf-val">${customers.length} 位</b><span class="nf-delta up">A级 ${gradeA}</span></div>
          <div class="nf-spark-row"><small>B级 ${gradeB} · C级 ${gradeC}</small>${buildSparklineSvg([120, 132, 145, 155, 162, 170, customers.length || 173], "#2563eb")}</div>
        </div>
        <div class="nf-wb-card accent-green">
          <div class="nf-kpi-head"><span class="nf-label">待办清单 / 样品推进</span><span class="nf-mod-badge common">通用</span></div>
          <div class="nf-kpi-main"><b class="nf-val">${pendingTodos.length} 项</b><span class="nf-delta ${overdueCount > 0 ? "up" : "down"}">${overdueCount > 0 ? `▲ 逾期 ${overdueCount}` : "▼ 0 逾期"}</span></div>
          <div class="nf-spark-row"><small>测试中样品 ${m?.testingSamplesCount ?? 0} 批</small>${buildSparklineSvg([8, 6, 7, 5, 4, 3, Math.max(1, pendingTodos.length)], "#16a34a")}</div>
        </div>
      </div>

      <!-- 4. 双列区 A：邮件客户转化实数诊断看板 + 今日待办清单（快处理） -->
      <div class="nf-wb-split">
        <div class="nf-wb-panel">
          <div class="nf-wb-panel-head">
            <div class="nf-wb-panel-title"><h3>邮件转化实数诊断（10 邮箱全盘口径）</h3><span class="nf-mod-badge common">通用</span></div>
            <button type="button" class="btn" style="height:28px;font-size:12px;" data-nf-jump="muse-mail">进入邮件协同 →</button>
          </div>
          <div class="nf-diag-box">
            <div class="nf-diag-summary">
              <strong>实数总览：</strong><strong>${diag.totalClients} 家</strong>客户、<strong>${diag.totalInbound} 封</strong>来信、<strong>${diag.totalOutbound} 封</strong>发出；
              <strong>${diag.quoting} 家</strong>在报价沟通、<strong>${diag.catalogOnly} 家</strong>停在已发目录、<strong>${diag.declined} 家</strong>已婉拒，
              <span class="${diag.samplesCount === 0 ? "nf-diag-alert" : ""}"><strong>寄样阶段 ${diag.samplesCount} 家</strong></span>。
              <strong>${diag.singleInbound} 家</strong>只来过 1 封信，真正 <strong>P0 高意向 ${diag.p0Hot} 家</strong>${diag.ungradedCustomers > 0 ? `，另有 <strong>${diag.ungradedCustomers} 家</strong>客户未填分级` : ""} —— 重点把「P0 高意向」与「报价沟通」推进到寄样和 PI！
            </div>
            <div class="nf-diag-grid">
              <div class="nf-diag-tile is-hot" data-nf-jump="muse-mail">
                <div class="nf-diag-tile-top"><span>🔥 P0 真高意向</span><span>优先接管</span></div>
                <div class="nf-diag-tile-num"><b>${diag.p0Hot}</b><span>占 ${pctOf(diag.p0Hot)}</span></div>
                <div class="nf-diag-bar"><i style="width:${pctOf(diag.p0Hot)};background:#ea580c;"></i></div>
              </div>
              <div class="nf-diag-tile" data-nf-jump="muse-mail">
                <div class="nf-diag-tile-top"><span>💬 报价沟通中</span><span>询价/比价</span></div>
                <div class="nf-diag-tile-num"><b>${diag.quoting}</b><span>占 ${pctOf(diag.quoting)}</span></div>
                <div class="nf-diag-bar"><i style="width:${pctOf(diag.quoting)};background:#2563eb;"></i></div>
              </div>
              <div class="nf-diag-tile" data-nf-jump="muse-mail">
                <div class="nf-diag-tile-top"><span>📘 停在已发目录</span><span>待二次推进</span></div>
                <div class="nf-diag-tile-num"><b>${diag.catalogOnly}</b><span>占 ${pctOf(diag.catalogOnly)}</span></div>
                <div class="nf-diag-bar"><i style="width:${pctOf(diag.catalogOnly)};background:#0891b2;"></i></div>
              </div>
              <div class="nf-diag-tile ${diag.samplesCount === 0 ? "is-bottleneck" : ""}" data-nf-jump="samples">
                <div class="nf-diag-tile-top"><span>📦 寄样阶段</span><span>${diag.samplesCount === 0 ? "当前卡点" : "试样推进"}</span></div>
                <div class="nf-diag-tile-num"><b>${diag.samplesCount}</b><span>${diag.samplesCount === 0 ? "亟待破零" : "批次进行中"}</span></div>
                <div class="nf-diag-bar"><i style="width:${diag.samplesCount === 0 ? "8%" : "60%"};background:${diag.samplesCount === 0 ? "#dc2626" : "#16a34a"};"></i></div>
              </div>
              <div class="nf-diag-tile" data-nf-jump="muse-mail">
                <div class="nf-diag-tile-top"><span>📩 仅来过 1 封信</span><span>浅层互动</span></div>
                <div class="nf-diag-tile-num"><b>${diag.singleInbound}</b><span>占 ${pctOf(diag.singleInbound)}</span></div>
                <div class="nf-diag-bar"><i style="width:${pctOf(diag.singleInbound)};background:#d97706;"></i></div>
              </div>
              <div class="nf-diag-tile" data-nf-jump="muse-mail">
                <div class="nf-diag-tile-top"><span>🚫 已婉拒 / 暂不考虑</span><span>自动降噪</span></div>
                <div class="nf-diag-tile-num"><b>${diag.declined}</b><span>占 ${pctOf(diag.declined)}</span></div>
                <div class="nf-diag-bar"><i style="width:${pctOf(diag.declined)};background:#64748b;"></i></div>
              </div>
            </div>
            <div class="nf-diag-foot">
              <span>来信 <b>${diag.totalInbound}</b> 封 · 发出 <b>${diag.totalOutbound}</b> 封</span>
              <span>待我方回复 <b>${diag.pendingReply}</b> 家</span>
              <span style="cursor:pointer;color:#2563eb;font-weight:600;" data-nf-jump="customers">客户库未分级 <b>${diag.ungradedCustomers}</b> 家 →</span>
            </div>
          </div>
        </div>

        <div class="nf-wb-panel">
          <div class="nf-wb-panel-head">
            <div class="nf-wb-panel-title"><h3>今日待办清单（快处理）</h3><span class="nf-mod-badge common">通用</span></div>
            <button type="button" class="btn" style="height:28px;font-size:12px;" data-nf-jump="followup-checklist">全部待办 →</button>
          </div>
          <form class="nf-wb-quick-todo-form" id="nfWbQuickTodoForm">
            <input type="text" id="nfWbQuickTodoInput" placeholder="输入今日待办并回车快速添加..." />
            <button type="submit" class="btn btn-primary">+ 添加</button>
          </form>
          <div class="nf-mini-list">
            ${pendingTodos.slice(0, 6).map((t) => `
              <div class="nf-mini-row">
                <label style="display:flex;align-items:center;gap:8px;cursor:pointer;flex:1;min-width:0;">
                  <input type="checkbox" class="nf-cl-check" data-wb-complete-todo="${escapeHtml(t.id)}" />
                  <span style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-weight:600;">${escapeHtml(t.title)}</span>
                </label>
                <span class="nf-prio ${isOverdue(t.dueAt, t.done) ? "overdue" : t.priority === "high" || t.priority === "urgent" ? "high" : "normal"}">
                  ${isOverdue(t.dueAt, t.done) ? "已逾期" : escapeHtml(t.dueAt ? t.dueAt.slice(5, 16) : "待安排")}
                </span>
              </div>
            `).join("") || `<div style="font-size:12px;color:#64748b;padding:18px 4px;text-align:center;">今日暂无待处理事项，上方可直接输入回车新建，或点击下方资讯「一键转待办」。</div>`}
          </div>
        </div>
      </div>

      <!-- 5. 双列区 B：邮件协同急需处理提醒队列 + AI 经营建议 & 外贸/3D打印资讯推送 -->
      <div class="nf-wb-split">
        <div class="nf-wb-panel" id="nfWbMailAlertPanel">
          <div class="nf-wb-panel-head">
            <div class="nf-wb-panel-title"><h3>邮件协同 · 急需处理提醒队列</h3><span class="nf-mod-badge common">通用</span></div>
            <button type="button" class="btn" style="height:28px;font-size:12px;" data-nf-jump="muse-mail">进入邮件协同 →</button>
          </div>
          <div class="nf-mail-tabs">
            <button type="button" class="nf-mail-tab is-danger ${wbBetaState.mailAlertTab === "overdue24h" ? "is-active" : ""}" data-nf-mail-tab="overdue24h">超24h未回 (${overdue24hList.length})</button>
            <button type="button" class="nf-mail-tab ${wbBetaState.mailAlertTab === "todayNew" ? "is-active" : ""}" data-nf-mail-tab="todayNew">24h新来信 (${todayNewList.length})</button>
            <button type="button" class="nf-mail-tab ${wbBetaState.mailAlertTab === "askQuote" ? "is-active" : ""}" data-nf-mail-tab="askQuote">要报价/PI/样 (${askQuoteList.length})</button>
            <button type="button" class="nf-mail-tab ${wbBetaState.mailAlertTab === "silent7d" ? "is-active" : ""}" data-nf-mail-tab="silent7d">7天沉默 (${silent7dList.length})</button>
          </div>
          <div class="nf-mini-list">
            ${activeMailList.length ? activeMailList.slice(0, 6).map((t) => {
              const isOver = wbBetaState.mailAlertTab === "overdue24h";
              const isSilent = wbBetaState.mailAlertTab === "silent7d";
              const waitTxt = isSilent ? fmtWaitLabel(t.lastMessageAt, "沉默") : fmtWaitLabel(t.lastMessageAt, "已等");
              return `
                <div class="nf-mini-row clickable" data-nf-jump="muse-mail">
                  <div style="min-width:0;flex:1;">
                    <div style="font-weight:700;color:#0c1220;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">
                      ${escapeHtml(t.company || t.customerEmail)}
                      <span style="font-weight:400;color:#64748b;margin-left:6px;">(${escapeHtml(t.mailbox)})</span>
                    </div>
                    <div style="font-size:11.5px;color:#5c667a;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(t.subjectLatest || "")}</div>
                  </div>
                  <span class="nf-prio ${isOver ? "overdue" : t.intentGrade === "A" ? "high" : "normal"}">${escapeHtml(waitTxt)} · ${t.messageCount}封</span>
                </div>
              `;
            }).join("") : `<div style="font-size:12px;color:#64748b;padding:16px 0;text-align:center;">该分类下暂无待处理邮件提醒。</div>`}
          </div>
        </div>

        <div class="nf-wb-panel">
          <div class="nf-wb-panel-head">
            <div class="nf-wb-panel-title"><h3>AI 经营建议 & 3D打印外贸资讯</h3><span class="nf-mod-badge common">通用</span></div>
            <span style="font-size:11.5px;color:#64748b;">每日 08:30 推送</span>
          </div>
          <div class="nf-ai-tip">
            <strong>🤖 AI 建议（${escapeHtml(activeRole.label)}）：</strong>${escapeHtml(roleContent.aiAdvice)}
          </div>
          <div class="nf-mini-list">
            ${roleContent.news.map((n, idx) => `
              <div class="nf-news-item">
                <div class="nf-news-item-main">
                  <div class="nf-news-title"><span class="nf-prio normal" style="margin-right:6px;">${escapeHtml(n.tag)}</span>${escapeHtml(n.title)}</div>
                  <div class="nf-news-desc">${escapeHtml(n.desc)}</div>
                </div>
                <button type="button" class="btn" style="height:28px;font-size:11.5px;flex-shrink:0;white-space:nowrap;" data-nf-news-todo="${idx}">+ 转待办</button>
              </div>
            `).join("")}
          </div>
        </div>
      </div>

      <!-- 6. 角色专属模块区（按 5 角色差异化展示） -->
      ${renderRoleExclusiveSection(activeRole, hotThreads, { gradeA, gradeB, gradeC, customerCount: customers.length, totalThreads })}
    </div>
  `;

  // 绑定跳转事件
  host.querySelectorAll<HTMLElement>("[data-nf-jump]").forEach((el) => {
    el.addEventListener("click", () => {
      const target = el.dataset.nfJump;
      if (target) activateNavView(target);
    });
  });

  // 绑定客户国家假日切换
  qs<HTMLSelectElement>("#nfAtmoCountrySelect")?.addEventListener("change", (e) => {
    const val = (e.currentTarget as HTMLSelectElement).value || "US";
    wbBetaState.countryCode = val;
    localStorage.setItem("nexfab_wb_country", val);
    void renderNexfabWorkbenchBanner();
  });

  // 绑定邮件协同提醒条 & 分组 Tab 切换
  host.querySelectorAll<HTMLButtonElement>("[data-nf-mail-tab]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const tab = btn.dataset.nfMailTab as typeof wbBetaState.mailAlertTab;
      if (!tab) return;
      wbBetaState.mailAlertTab = tab;
      void renderNexfabWorkbenchBanner().then(() => {
        if (btn.classList.contains("nf-mail-alert-chip")) {
          qs<HTMLElement>("#nfWbMailAlertPanel")?.scrollIntoView({ behavior: "smooth", block: "nearest" });
        }
      });
    });
  });

  // 绑定测试版 5 角色视角切换
  host.querySelectorAll<HTMLButtonElement>("[data-nf-preview-role]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const code = btn.dataset.nfPreviewRole as FiveRoleCode;
      if (!code) return;
      wbBetaState.previewRole = code;
      void renderNexfabWorkbenchBanner();
    });
  });

  // 绑定资讯「+ 转待办」
  host.querySelectorAll<HTMLButtonElement>("[data-nf-news-todo]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const idx = Number(btn.dataset.nfNewsTodo);
      const item = roleContent.news[idx];
      if (!item || btn.disabled) return;
      btn.disabled = true;
      const { dueAt } = defaultQuickDueAt();
      try {
        await api("/api/todos", {
          method: "POST",
          body: JSON.stringify({ title: item.actionTodo, type: "follow_up", priority: "high", dueAt, related: `外贸资讯·${item.tag}` })
        });
        toast("已从资讯一键转为高优待办");
        void renderNexfabWorkbenchBanner();
      } catch (err) {
        toast(err instanceof Error ? err.message : "转待办失败");
        btn.disabled = false;
      }
    });
  });

  // 绑定工作台行内快建待办（防重复提交 + 本地时区 + 顶栏同步）
  const quickTodoForm = qs<HTMLFormElement>("#nfWbQuickTodoForm");
  quickTodoForm?.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (quickTodoForm.dataset.submitting === "1") return;
    const input = qs<HTMLInputElement>("#nfWbQuickTodoInput");
    const submitBtn = quickTodoForm.querySelector<HTMLButtonElement>("button[type='submit']");
    const title = input?.value.trim() || "";
    if (!title) return;
    const { dueAt, isTomorrow } = defaultQuickDueAt();
    quickTodoForm.dataset.submitting = "1";
    if (input) input.disabled = true;
    if (submitBtn) submitBtn.disabled = true;
    try {
      await api("/api/todos", {
        method: "POST",
        body: JSON.stringify({ title, type: "follow_up", priority: "normal", dueAt, related: "" })
      });
      if (input) input.value = "";
      toast(isTomorrow ? "当前已过 18:00，已自动排入明日 10:00 待办" : "已添加今日待办（今日 18:00 截止）");
      void renderNexfabWorkbenchBanner();
    } catch (err) {
      toast(err instanceof Error ? err.message : "添加待办失败");
    } finally {
      quickTodoForm.dataset.submitting = "0";
      if (input) input.disabled = false;
      if (submitBtn) submitBtn.disabled = false;
    }
  });

  // 绑定勾选完成待办
  host.querySelectorAll<HTMLInputElement>("[data-wb-complete-todo]").forEach((cb) => {
    cb.addEventListener("change", async () => {
      const id = cb.dataset.wbCompleteTodo;
      if (!id) return;
      try {
        await api(`/api/todos/${encodeURIComponent(id)}/complete`, { method: "POST", body: JSON.stringify({}) });
        toast("已完成待办");
        void renderNexfabWorkbenchBanner();
      } catch (err) {
        cb.checked = false;
        toast(err instanceof Error ? err.message : "完成待办失败");
      }
    });
  });
}

// =========================================================================
// 新版风格「待办清单」独立视图 (#followup-checklist)
// =========================================================================
const clState = {
  filter: "active" as "active" | "today" | "overdue" | "done",
  todos: [] as TodoItem[]
};

export async function renderFollowupChecklist(): Promise<void> {
  const host = qs<HTMLElement>("#followup-checklist");
  if (!host) return;

  try {
    const res = await api<{ todos?: TodoItem[]; items?: TodoItem[] }>("/api/todos");
    clState.todos = (res.todos || res.items || []) as TodoItem[];
    syncGlobalTodos(clState.todos);
  } catch (err) {
    host.innerHTML = `<div class="nf-cl-wrap"><p>加载待办清单失败：${escapeHtml(err instanceof Error ? err.message : String(err))}</p></div>`;
    return;
  }

  const all = clState.todos;
  const active = all.filter((t) => !t.done && t.status !== "completed" && t.status !== "cancelled");
  const todayDue = active.filter((t) => isToday(t.dueAt));
  const overdue = active.filter((t) => isOverdue(t.dueAt, t.done));
  const done = all.filter((t) => t.done || t.status === "completed");

  const list =
    clState.filter === "today" ? todayDue :
    clState.filter === "overdue" ? overdue :
    clState.filter === "done" ? done : active;

  const tomorrow = `${localDateStr(1)} 10:00`;

  host.innerHTML = `
    <div class="nf-cl-wrap">
      <div class="nf-cl-top">
        <div>
          <p style="margin:0;font-size:11.5px;font-weight:700;color:#2f6bff;letter-spacing:0.08em;">NEXFAB FOLLOW-UP CHECKLIST · 待办清单</p>
          <h1>待办清单与跟进执行</h1>
        </div>
        <button type="button" class="btn" id="nfClRefreshBtn">刷新列表</button>
      </div>

      <div class="nf-cl-stats">
        <div class="nf-wb-card accent-blue"><span class="nf-label">待处理总数</span><b class="nf-val">${active.length}</b></div>
        <div class="nf-wb-card accent-amber"><span class="nf-label">今日到期</span><b class="nf-val">${todayDue.length}</b></div>
        <div class="nf-wb-card accent-red"><span class="nf-label">已逾期未办</span><b class="nf-val">${overdue.length}</b></div>
        <div class="nf-wb-card accent-green"><span class="nf-label">已完成</span><b class="nf-val">${done.length}</b></div>
      </div>

      <div class="nf-cl-addbar">
        <input type="text" id="nfClTitle" placeholder="快速新建待办，例如：给 DELOSPRO 发送 PETG 300kg DDP 正式报价单..." />
        <select id="nfClType" class="select">
          <option value="follow_up">客户跟进</option>
          <option value="email">邮件回复</option>
          <option value="quote">核价/PI</option>
          <option value="sample">寄样追踪</option>
          <option value="aftersales">售后/复购</option>
        </select>
        <select id="nfClPriority" class="select">
          <option value="high">高优先级</option>
          <option value="normal" selected>普通</option>
          <option value="low">低</option>
        </select>
        <input type="text" id="nfClDueAt" value="${escapeHtml(tomorrow)}" placeholder="YYYY-MM-DD HH:mm" />
        <button type="button" class="btn btn-primary" id="nfClAddBtn">+ 新建待办</button>
      </div>

      <div class="nf-cl-tabs">
        <button type="button" class="nf-cl-tab ${clState.filter === "active" ? "is-active" : ""}" data-cl-filter="active">进行中 (${active.length})</button>
        <button type="button" class="nf-cl-tab ${clState.filter === "today" ? "is-active" : ""}" data-cl-filter="today">今日到期 (${todayDue.length})</button>
        <button type="button" class="nf-cl-tab ${clState.filter === "overdue" ? "is-active" : ""}" data-cl-filter="overdue">已逾期 (${overdue.length})</button>
        <button type="button" class="nf-cl-tab ${clState.filter === "done" ? "is-active" : ""}" data-cl-filter="done">已完成 (${done.length})</button>
      </div>

      <div class="nf-cl-list">
        ${list.length ? list.map((t) => {
          const isDone = Boolean(t.done || t.status === "completed");
          const over = isOverdue(t.dueAt, isDone);
          return `
            <div class="nf-cl-item ${isDone ? "is-done" : ""}">
              <div class="nf-cl-item-left">
                <input type="checkbox" class="nf-cl-check" ${isDone ? "checked" : ""} data-cl-toggle="${escapeHtml(t.id)}" />
                <div style="min-width:0;flex:1;">
                  <div class="nf-cl-title">${escapeHtml(t.title)}</div>
                  <div class="nf-cl-meta">
                    <span class="nf-prio ${t.priority === "urgent" || t.priority === "high" ? "high" : t.priority === "low" ? "low" : "normal"}">${t.priority === "urgent" ? "紧急" : t.priority === "high" ? "高" : t.priority === "low" ? "低" : "普通"}</span>
                    ${over ? `<span class="nf-prio overdue">已逾期</span>` : ""}
                    <span>类型：${escapeHtml(t.type || "跟进")}</span>
                    <span>截止：${escapeHtml(t.dueAt || "未设截止")}</span>
                    ${t.related ? `<span>关联：${escapeHtml(t.related)}</span>` : ""}
                  </div>
                </div>
              </div>
              <button type="button" class="btn btn-ghost danger" style="height:28px;font-size:11.5px;" data-cl-del="${escapeHtml(t.id)}">删除</button>
            </div>
          `;
        }).join("") : `<div class="nf-wb-card"><span class="nf-label">当前筛选条件下暂无待办事项。</span></div>`}
      </div>
    </div>
  `;

  qs<HTMLButtonElement>("#nfClRefreshBtn")?.addEventListener("click", () => void renderFollowupChecklist());

  host.querySelectorAll<HTMLButtonElement>("[data-cl-filter]").forEach((btn) => {
    btn.addEventListener("click", () => {
      clState.filter = (btn.dataset.clFilter || "active") as typeof clState.filter;
      void renderFollowupChecklist();
    });
  });

  const clAddBtn = qs<HTMLButtonElement>("#nfClAddBtn");
  clAddBtn?.addEventListener("click", async () => {
    if (clAddBtn.disabled) return;
    const title = qs<HTMLInputElement>("#nfClTitle")?.value.trim() || "";
    const type = qs<HTMLSelectElement>("#nfClType")?.value || "follow_up";
    const priority = qs<HTMLSelectElement>("#nfClPriority")?.value || "normal";
    const dueAt = qs<HTMLInputElement>("#nfClDueAt")?.value.trim() || tomorrow;
    if (!title) { toast("请输入待办事项标题"); return; }
    clAddBtn.disabled = true;
    try {
      await api("/api/todos", {
        method: "POST",
        body: JSON.stringify({ title, type, priority, dueAt, related: "" })
      });
      toast("已新建待办");
      void renderFollowupChecklist();
    } catch (err) {
      toast(err instanceof Error ? err.message : "新建待办失败");
    } finally {
      clAddBtn.disabled = false;
    }
  });

  host.querySelectorAll<HTMLInputElement>("[data-cl-toggle]").forEach((cb) => {
    cb.addEventListener("change", async () => {
      const id = cb.dataset.clToggle;
      if (!id) return;
      try {
        if (cb.checked) {
          await api(`/api/todos/${encodeURIComponent(id)}/complete`, { method: "POST", body: JSON.stringify({}) });
          toast("已标记完成");
        } else {
          await api(`/api/todos/${encodeURIComponent(id)}/restore`, { method: "POST", body: JSON.stringify({}) });
          toast("已恢复为待处理");
        }
        void renderFollowupChecklist();
      } catch (err) {
        cb.checked = !cb.checked;
        toast(err instanceof Error ? err.message : "更新待办状态失败");
      }
    });
  });

  host.querySelectorAll<HTMLButtonElement>("[data-cl-del]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const id = btn.dataset.clDel;
      if (!id) return;
      try {
        await api(`/api/todos/${encodeURIComponent(id)}`, { method: "DELETE" });
        toast("已删除待办");
        void renderFollowupChecklist();
      } catch (err) {
        toast(err instanceof Error ? err.message : "删除待办失败");
      }
    });
  });
}

/** 登录页 5 角色快捷账号填充绑定 */
export function bindLoginFiveRoleChips(): void {
  const box = qs<HTMLElement>("#nfRoleQuickGrid");
  if (!box || box.dataset.bound === "1") return;
  box.dataset.bound = "1";
  box.querySelectorAll<HTMLButtonElement>("[data-role-email]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const email = btn.dataset.roleEmail || "";
      const emailEl = qs<HTMLInputElement>("#loginEmail");
      const passEl = qs<HTMLInputElement>("#loginPassword");
      if (emailEl) emailEl.value = email;
      if (passEl) {
        passEl.focus();
      }
      toast(`已填入「${btn.textContent?.trim() || ""}」账号：${email}`);
    });
  });
}
