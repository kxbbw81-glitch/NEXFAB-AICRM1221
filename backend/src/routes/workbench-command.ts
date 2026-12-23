// === CUSTOM: Workbench Command Center + AI Work Secretary + Live 3D Printing Industry Radar ===
import type { Express, Request, Response } from "express";
import { requireAuth } from "../auth.js";
import { readJsonSetting } from "../json-settings.js";
import { translateMail } from "../mail-translate.js";
import { computePendingReplySummary, getThreadMailType, isThreadPendingReply } from "../muse-mail-classifier.js";
import { getMuseMailRepository } from "../mysql-store/muse-mail.js";
import { getQuoteGovernanceRepository } from "../mysql-store/quote-governance.js";
import { getSamplesRepository } from "../mysql-store/samples.js";
import { asyncRoute } from "../server-core.js";
import { getStore } from "../store.js";
import { getSupplierRepository } from "../supplier-repository.js";
import type { User } from "../types.js";

const FINANCE_CONFIG_KEY = "custom_company_finance_config_v1";
const ORDER_PNL_MAP_KEY = "custom_order_pnl_map_v1";

function isBossOrManager(user?: User | null): boolean {
  if (!user) return false;
  if (["manager", "admin", "super_admin"].includes(user.role)) return true;
  const email = (user.email || "").toLowerCase();
  const name = (user.name || "").toLowerCase();
  return email.includes("finance") || name.includes("财务");
}

function r1(n: number): number {
  return Math.round((Number(n) || 0) * 10) / 10;
}

function r2(n: number): number {
  return Math.round((Number(n) || 0) * 100) / 100;
}

function hoursAgo(iso?: string): number {
  if (!iso) return 0;
  const ts = Date.parse(iso);
  if (Number.isNaN(ts)) return 0;
  return Math.max(0, (Date.now() - ts) / 3600_000);
}

function daysAgo(iso?: string): number {
  return hoursAgo(iso) / 24;
}

export interface SecretaryItem {
  id: string;
  severity: "urgent" | "high" | "medium" | "info";
  category: string;
  title: string;
  reason: string;
  actionLabel: string;
  targetView: string;
  targetThreadId?: string;
}

interface IndustryNewsItem {
  id: string;
  source: string;
  category: "设备新品" | "耗材与原料" | "行业与商业";
  titleEn: string;
  titleZh: string;
  link: string;
  publishedAt: string;
  actionTodo: string;
}

let industryCache: { fetchedAt: number; live: boolean; items: IndustryNewsItem[]; sourcesOk: string[] } | null = null;
const INDUSTRY_CACHE_TTL_MS = 4 * 3600_000;

function decodeXmlEntities(str: string): string {
  return str
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (_m, n) => String.fromCharCode(Number(n)))
    .replace(/<[^>]+>/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function classify3DNews(title: string): "设备新品" | "耗材与原料" | "行业与商业" {
  const t = title.toLowerCase();
  if (/filament|resin|pla|petg|abs|asa|tpu|nylon|pa12|paht|peek|pei|carbon|material|polymer|spool|pellet/.test(t)) {
    return "耗材与原料";
  }
  if (/printer|bambu|creality|prusa|elegoo|anycubic|ultimaker|stratasys|formlabs|extruder|nozzle|fdm|sla|sls|release|launch/.test(t)) {
    return "设备新品";
  }
  return "行业与商业";
}

function parseRssItems(xml: string, sourceName: string, limit = 5): Array<{ title: string; link: string; pubDate: string; source: string }> {
  const out: Array<{ title: string; link: string; pubDate: string; source: string }> = [];
  const itemMatches = xml.match(/<item\b[\s\S]*?<\/item>/gi) || xml.match(/<entry\b[\s\S]*?<\/entry>/gi) || [];
  for (const block of itemMatches.slice(0, limit)) {
    const titleM = block.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
    const linkM = block.match(/<link[^>]*href="([^"]+)"/i) || block.match(/<link[^>]*>([\s\S]*?)<\/link>/i);
    const dateM = block.match(/<pubDate[^>]*>([\s\S]*?)<\/pubDate>/i) || block.match(/<updated[^>]*>([\s\S]*?)<\/updated>/i);
    const title = decodeXmlEntities(titleM?.[1] || "");
    const link = decodeXmlEntities(linkM?.[1] || "");
    const rawDate = decodeXmlEntities(dateM?.[1] || "");
    const ts = rawDate ? Date.parse(rawDate) : NaN;
    if (title && link) {
      out.push({
        title,
        link,
        pubDate: Number.isNaN(ts) ? new Date().toISOString() : new Date(ts).toISOString(),
        source: sourceName
      });
    }
  }
  return out;
}

async function fetchLiveIndustryRadar(force = false): Promise<{
  fetchedAt: string;
  live: boolean;
  sourcesOk: string[];
  items: IndustryNewsItem[];
}> {
  if (!force && industryCache && Date.now() - industryCache.fetchedAt < INDUSTRY_CACHE_TTL_MS && industryCache.items.length) {
    return {
      fetchedAt: new Date(industryCache.fetchedAt).toISOString(),
      live: industryCache.live,
      sourcesOk: industryCache.sourcesOk,
      items: industryCache.items
    };
  }

  const feeds: Array<{ name: string; url: string; isZh: boolean; parser?: "rss" | "nanjixiong" }> = [
    { name: "南极熊 3D 打印网", url: "https://www.nanjixiong.com/", isZh: true, parser: "nanjixiong" },
    { name: "3D Printing Industry", url: "https://3dprintingindustry.com/feed/", isZh: false, parser: "rss" },
    { name: "3Dnatives", url: "https://www.3dnatives.com/en/feed/", isZh: false, parser: "rss" },
    { name: "VoxelMatters (3D耗材/设备)", url: "https://www.voxelmatters.com/feed/", isZh: false, parser: "rss" }
  ];

  const collected: Array<{ title: string; link: string; pubDate: string; source: string; isZh: boolean }> = [];
  const sourcesOk: string[] = [];

  await Promise.all(
    feeds.map(async (f) => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 9000);
      try {
        const resp = await fetch(f.url, {
          headers: {
            "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
            Accept: "application/rss+xml, application/xml, text/xml, text/html, */*"
          },
          signal: controller.signal
        });
        if (!resp.ok) return;
        const body = await resp.text();
        let items: Array<{ title: string; link: string; pubDate: string; source: string }> = [];
        if (f.parser === "nanjixiong") {
          const seen = new Set<string>();
          const matches = [...body.matchAll(/<a[^>]+href="(https?:\/\/www\.nanjixiong\.com\/thread-\d+-1-1\.html|thread-\d+-1-1\.html)"[^>]*>([^<]{8,90})<\/a>/gi)];
          for (const m of matches) {
            const rawHref = m[1].startsWith("http") ? m[1] : `https://www.nanjixiong.com/${m[1]}`;
            const title = decodeXmlEntities(m[2]).trim();
            if (!title || seen.has(rawHref) || seen.has(title) || /登录|注册|下载|置顶|广告/.test(title)) continue;
            seen.add(rawHref);
            seen.add(title);
            items.push({ title, link: rawHref, pubDate: new Date().toISOString(), source: f.name });
            if (items.length >= 5) break;
          }
        } else {
          items = parseRssItems(body, f.name, 4);
        }
        if (items.length) {
          sourcesOk.push(f.name);
          collected.push(...items.map((it) => ({ ...it, isZh: f.isZh })));
        }
      } catch {
        // 单源超时跳过
      } finally {
        clearTimeout(timer);
      }
    })
  );

  collected.sort((a, b) => b.pubDate.localeCompare(a.pubDate));
  const picked = collected.slice(0, 8);

  const items: IndustryNewsItem[] = await Promise.all(
    picked.map(async (raw, idx) => {
      let titleZh = raw.title;
      if (!raw.isZh && !/[\u4e00-\u9fff]/.test(raw.title)) {
        try {
          const tr = await translateMail({
            text: raw.title.slice(0, 240),
            sourceLang: "en",
            targetLang: "zh-CN",
            engine: "mt"
          });
          if (tr.text) titleZh = tr.text;
        } catch {
          // 翻译超时回退英文原标题
        }
      }
      const category = classify3DNews(raw.title);
      return {
        id: `news_${idx}_${Date.now()}`,
        source: raw.source,
        category,
        titleEn: raw.title,
        titleZh,
        link: raw.link,
        publishedAt: raw.pubDate,
        actionTodo:
          category === "耗材与原料"
            ? `结合行业动态《${titleZh.slice(0, 42)}》梳理我司对应耗材卖点并通知 A 类客户`
            : category === "设备新品"
              ? `跟进新品《${titleZh.slice(0, 42)}》适配耗材规格并更新报价话术`
              : `研判行业动态《${titleZh.slice(0, 42)}》并在晨会同步销售团队`
      };
    })
  );

  const live = items.length > 0;
  industryCache = { fetchedAt: Date.now(), live, items, sourcesOk };
  return {
    fetchedAt: new Date(industryCache.fetchedAt).toISOString(),
    live,
    sourcesOk,
    items
  };
}

export function registerWorkbenchCommandRoutes(app: Express) {
  app.get("/api/workbench/industry-radar", requireAuth, asyncRoute(async (req: Request, res: Response) => {
    const force = req.query.force === "1" || req.query.force === "true";
    const data = await fetchLiveIndustryRadar(force);
    res.json({ ok: true, ...data });
  }));

  app.get("/api/workbench/command-center", requireAuth, asyncRoute(async (req: Request, res: Response) => {
    const store = getStore();
    const user = store.users.find((u) => u.id === req.user!.id);
    if (!user) { res.status(404).json({ message: "账号不存在" }); return; }

    const isSupervisor = isBossOrManager(user);
    const effectiveTeam =
      user.teamId && user.teamId !== "all"
        ? user.teamId
        : store.users.find((u) => u.teamId && u.teamId !== "all")?.teamId || "team_export";
    const repoTeamQuery = user.role === "super_admin" || user.teamId === "all" ? "all" : effectiveTeam;

    const todayStr = new Date().toISOString().slice(0, 10);
    const weekAgoTs = Date.now() - 7 * 86400_000;

    // 1) 并行拉取各子仓库数据
    const museRepo = getMuseMailRepository();
    const qgRepo = getQuoteGovernanceRepository();
    const samplesRepo = getSamplesRepository();
    const supplierRepo = getSupplierRepository();

    const [
      allThreads,
      recentOutbox,
      allApprovals,
      allSamples,
      allSuppliers,
      financeCfg,
      orderPnlMap,
      autoFlowState,
      autoFlowRunsWrap
    ] = await Promise.all([
      museRepo.listThreads(repoTeamQuery),
      museRepo.listRecentOutbox(repoTeamQuery, 150),
      qgRepo.listApprovals({ teamId: effectiveTeam }),
      samplesRepo.list({ teamId: effectiveTeam }),
      supplierRepo ? supplierRepo.list(effectiveTeam) : Promise.resolve([]),
      readJsonSetting<any>(FINANCE_CONFIG_KEY, null),
      readJsonSetting<Record<string, any>>(ORDER_PNL_MAP_KEY, {}),
      readJsonSetting<any>(`auto.flow.state:${user.id}`, null),
      readJsonSetting<{ runs?: any[] }>(`auto.flow.runs:${user.id}`, { runs: [] })
    ]);

    const visibleThreads = allThreads.filter((t) => {
      if (t.stageLabel === "已合并") return false;
      if (isSupervisor) return true;
      if (t.ownerId === user.id) return true;
      const box = (t.mailbox || "").toLowerCase();
      return box && [user.email, user.outboundEmail, user.smtpUser, user.imapUser].some((x) => (x || "").toLowerCase() === box);
    });

    // P1-5：转客户后线索池计数自动剔除（禁止 214/173 双算）
    const convertedCustomerEmails = new Set(
      store.customers
        .filter((c) => user.teamId === "all" || c.teamId === effectiveTeam)
        .map((c) => (c.email || "").trim().toLowerCase())
        .filter(Boolean)
    );
    const visibleLeads = store.leads.filter((l) => {
      if (l.deletedAt) return false;
      if (String(l.stage || "").toLowerCase() === "converted" || String(l.stage || "").includes("已转客户")) return false;
      const em = (l.email || "").trim().toLowerCase();
      if (em && convertedCustomerEmails.has(em)) return false;
      return isSupervisor ? (user.teamId === "all" || l.teamId === effectiveTeam) : l.ownerId === user.id;
    });
    const visibleCustomers = store.customers.filter((c) => (isSupervisor ? (user.teamId === "all" || c.teamId === effectiveTeam) : c.ownerId === user.id));
    const visibleDeals = store.deals.filter((d) => !d.archivedAt && (isSupervisor ? (user.teamId === "all" || d.teamId === effectiveTeam) : d.ownerId === user.id));
    const visibleQuotes = store.quickQuoteRecords.filter((q) => (isSupervisor ? (user.teamId === "all" || q.teamId === effectiveTeam) : q.ownerId === user.id));
    const visibleOrders = store.orders.filter((o) => (isSupervisor ? (user.teamId === "all" || o.teamId === effectiveTeam) : o.ownerId === user.id));
    const visibleShipments = store.shipments.filter((s) => (isSupervisor ? (user.teamId === "all" || s.teamId === effectiveTeam) : s.ownerId === user.id));
    const visibleOutbound = store.outboundEmailLogs.filter((e) => (isSupervisor ? (user.teamId === "all" || e.teamId === effectiveTeam) : e.ownerId === user.id));
    const visibleTodos = store.todos.filter((t) => (isSupervisor ? (user.teamId === "all" || t.teamId === effectiveTeam) : t.ownerId === user.id));
    const visibleProducts = store.products.filter((p) => user.teamId === "all" || p.teamId === effectiveTeam || !p.teamId);

    // 2) 获客与开发信实发审计
    const todayLeadsCount = visibleLeads.filter((l) => (l.createdAt || "").startsWith(todayStr)).length;
    const weekLeadsCount = visibleLeads.filter((l) => Date.parse(l.createdAt || "") >= weekAgoTs).length;
    const todayOutbound = visibleOutbound.filter((e) => (e.sentAt || "").startsWith(todayStr));
    const weekOutbound = visibleOutbound.filter((e) => Date.parse(e.sentAt || "") >= weekAgoTs);
    const totalOutboundSent = visibleOutbound.filter((e) => e.dispatchStatus === "sent" || !e.dispatchStatus).length;
    const totalOutboundFailed = visibleOutbound.filter((e) => e.dispatchStatus === "uncertain" || Boolean(e.bouncedAt)).length;
    const totalOpened = visibleOutbound.filter((e) => (e.openCount || 0) > 0 || Boolean(e.firstOpenedAt)).length;
    const totalReplied = visibleOutbound.filter((e) => Boolean(e.repliedAt)).length;
    const openRatePct = totalOutboundSent > 0 ? r1((totalOpened / totalOutboundSent) * 100) : 0;
    const replyRatePct = totalOutboundSent > 0 ? r1((totalReplied / totalOutboundSent) * 100) : 0;

    // P0-1 & P0-3：10 邮箱统计统一走单一口径（仅客户会话回信子集，不含冷开发信）
    const pendingSummary = computePendingReplySummary(visibleThreads);
    const mailboxSyncList = await getMuseMailRepository().listMailboxSyncStatus(user.teamId).catch(() => []);
    const syncByMailbox = new Map(mailboxSyncList.map((s) => [s.mailbox.toLowerCase(), s]));

    const totalInboundMails = visibleThreads.reduce((s, t) => s + (t.inboundCount || 0), 0);
    const totalMuseReplies = visibleThreads.reduce((s, t) => s + (t.museReplyCount || 0), 0);
    const totalHumanReplies = visibleThreads.reduce((s, t) => s + (t.humanReplyCount || 0), 0);
    const totalMailOutbound = totalMuseReplies + totalHumanReplies;
    const todayActiveThreads = visibleThreads.filter((t) => (t.lastMessageAt || "").startsWith(todayStr)).length;
    const pendingReplyThreads = pendingSummary.pendingThreads;
    const overdue24hReplyThreads = pendingSummary.overdue24hThreads;
    const suggestTakeoverThreads = visibleThreads.filter(
      (t) => t.takeoverStatus === "ai_active" && t.aiAnalysis?.suggestTakeover && getThreadMailType(t) === "human"
    );
    const gradeAThreads = visibleThreads.filter((t) => t.intentGrade === "A" && getThreadMailType(t) === "human");
    const pendingOutboxCount = recentOutbox.filter((o) => o.status === "pending").length;
    const failedOutboxItems = recentOutbox.filter((o) => o.status === "failed");

    // 按邮箱/负责人横向人效积压表 + Hostinger 实数对账（全量 10 箱）
    const mailboxMap = new Map<string, {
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
      hostingerInboxTotal: number;
      hostingerSentTotal: number;
      inboxDiff: number;
      lastSyncedAt: string;
      lagMinutes: number;
      isAlert: boolean;
    }>();
    const ensureMailboxRow = (mb: string, ownerName = "待分配") => {
      const key = (mb || "未分组邮箱").toLowerCase();
      let row = mailboxMap.get(key);
      if (!row) {
        const hb = syncByMailbox.get(key);
        const lagMin = hb?.syncedAt ? Math.max(0, Math.round((Date.now() - Date.parse(hb.syncedAt)) / 60_000)) : -1;
        row = {
          mailbox: mb || "未分组邮箱",
          ownerName,
          threads: 0,
          inbound: 0,
          museReplies: 0,
          humanReplies: 0,
          pendingReply: 0,
          overdue24h: 0,
          suggestTakeover: 0,
          gradeA: 0,
          hostingerInboxTotal: hb?.inboxTotal || 0,
          hostingerSentTotal: hb?.sentTotal || 0,
          inboxDiff: 0,
          lastSyncedAt: hb?.syncedAt || "",
          lagMinutes: lagMin,
          isAlert: false
        };
        mailboxMap.set(key, row);
      }
      return row;
    };
    for (const hb of mailboxSyncList) {
      ensureMailboxRow(hb.mailbox, "已接入");
    }
    for (const t of visibleThreads) {
      const row = ensureMailboxRow(t.mailbox || "未分组邮箱", t.ownerName || "待分配");
      if (row.ownerName === "待分配" || row.ownerName === "已接入") {
        if (t.ownerName) row.ownerName = t.ownerName;
      }
      row.threads += 1;
      row.inbound += t.inboundCount || 0;
      row.museReplies += t.museReplyCount || 0;
      row.humanReplies += t.humanReplyCount || 0;
      if (isThreadPendingReply(t)) {
        row.pendingReply += 1;
        if (hoursAgo(t.lastMessageAt) >= 24) row.overdue24h += 1;
      }
      if (t.takeoverStatus === "ai_active" && t.aiAnalysis?.suggestTakeover && getThreadMailType(t) === "human") row.suggestTakeover += 1;
      if (t.intentGrade === "A" && getThreadMailType(t) === "human") row.gradeA += 1;
    }
    for (const row of mailboxMap.values()) {
      row.inboxDiff = row.hostingerInboxTotal > 0 ? Math.max(0, row.hostingerInboxTotal - row.inbound) : 0;
      row.isAlert = (row.hostingerInboxTotal > 0 && row.inboxDiff > 20) || (row.lagMinutes >= 0 && row.lagMinutes > 30);
    }
    const mailboxRows = [...mailboxMap.values()].sort((a, b) => b.pendingReply - a.pendingReply || b.threads - a.threads);

    // 急需处理待回复队列
    const pendingReplyQueue = [...pendingReplyThreads]
      .sort((a, b) => {
        const ga = a.intentGrade === "A" ? 3 : a.intentGrade === "B" ? 2 : 1;
        const gb = b.intentGrade === "A" ? 3 : b.intentGrade === "B" ? 2 : 1;
        if (gb !== ga) return gb - ga;
        return a.lastMessageAt.localeCompare(b.lastMessageAt);
      })
      .slice(0, 12)
      .map((t) => ({
        id: t.id,
        company: t.company || t.customerName || t.customerEmail,
        customerEmail: t.customerEmail,
        mailbox: t.mailbox,
        ownerName: t.ownerName || "待分配",
        intentGrade: t.intentGrade || "",
        subjectLatest: t.subjectLatest,
        waitHours: Math.round(hoursAgo(t.lastMessageAt)),
        aiSummary: t.aiAnalysis?.summary || t.snippetLatest || "",
        suggestTakeover: Boolean(t.aiAnalysis?.suggestTakeover)
      }));

    // 3) 报价、L3 审批、产品结构（工程料 vs 常规料）与热询 TOP 5
    const sampleQuotes = visibleQuotes.filter((q) => q.orderType === "SAMPLE");
    const bulkQuotes = visibleQuotes.filter((q) => q.orderType === "BULK");
    const pendingApprovals = allApprovals.filter((a) => a.status === "PENDING");
    let specLineCount = 0;
    let stdLineCount = 0;
    const modelFreq = new Map<string, { name: string; count: number; totalQty: number; isSpecialty: boolean }>();
    for (const q of visibleQuotes) {
      for (const it of q.items || []) {
        const isSpec = Boolean(it.isSpecialty) || /pa|cf|gf|asa|abs|tpu|peek|pc|pvb/i.test(`${it.name} ${it.enName}`);
        if (isSpec) specLineCount += 1;
        else stdLineCount += 1;
        const key = (it.enName || it.name || "未命名").trim();
        const cur = modelFreq.get(key) || { name: key, count: 0, totalQty: 0, isSpecialty: isSpec };
        cur.count += 1;
        cur.totalQty += Number(it.qty || 0);
        modelFreq.set(key, cur);
      }
    }
    const totalLines = specLineCount + stdLineCount;
    const specialtySharePct = totalLines > 0 ? r1((specLineCount / totalLines) * 100) : 0;
    const topModels = [...modelFreq.values()].sort((a, b) => b.count - a.count || b.totalQty - a.totalQty).slice(0, 5);

    // 4) 样品转大货转化统计
    const visibleSamples = allSamples.filter((s) => isSupervisor || s.ownerId === user.id);
    const testingSamples = visibleSamples.filter((s) => ["sent", "in_transit", "delivered", "testing", "pending"].includes(s.status));
    const convertedSamples = visibleSamples.filter((s) => s.status === "confirmed");
    const sampleConvRatePct = visibleSamples.length > 0 ? r1((convertedSamples.length / visibleSamples.length) * 100) : 0;
    const stagnantSamples = testingSamples.filter((s) => daysAgo(s.sentAt || s.createdAt) >= 10);

    // 5) 订单、履约、财务净利 & 复购
    const activeOrders = visibleOrders.filter((o) => !["completed", "cancelled"].includes(o.status));
    const totalOrderUsd = r2(activeOrders.reduce((s, o) => s + Number(o.amount || 0), 0));
    const inTransitShipments = visibleShipments.filter((s) => s.status === "shipped" || s.status === "in_transit");
    const usdFx = Number(financeCfg?.fxRates?.USD || 6.65);

    let settledOrdersCount = 0;
    let totalActualProfitRmb = 0;
    let totalActualRevenueRmb = 0;
    let totalBudgetProfitRmb = 0;
    const unsettledCompletedOrders: typeof visibleOrders = [];
    for (const o of visibleOrders) {
      const actual = orderPnlMap?.[o.id];
      const budgetRev = Number(o.amount || 0) * usdFx;
      const budgetProf = budgetRev * (Number(financeCfg?.minMarginStdPct || 12) / 100);
      totalBudgetProfitRmb += budgetProf;
      if (actual) {
        settledOrdersCount += 1;
        const rev = Number(actual.actualReceivedCur || 0) * Number(actual.actualSettlementFx || usdFx);
        const cost =
          Number(actual.actualPurchaseCostRmb || 0) +
          Number(actual.actualFreightRmb || 0) +
          Number(actual.actualBankAndMiscFeeRmb || 0) +
          Number(actual.sampleCreditRmb || 0) -
          Number(actual.actualTaxRebateRmb || 0);
        totalActualRevenueRmb += rev;
        totalActualProfitRmb += rev - cost;
      } else if (["shipped", "delivered", "completed"].includes(o.status)) {
        unsettledCompletedOrders.push(o);
      }
    }
    const avgActualMarginPct = totalActualRevenueRmb > 0 ? r1((totalActualProfitRmb / totalActualRevenueRmb) * 100) : 0;

    // 老客复购 / 断单预警（成交客户超 45 天无新单）
    const wonCustomers = visibleCustomers.filter((c) => c.lifecycleStatus === "won" || c.stage === "成交");
    const dormantWonCustomers = wonCustomers.filter((c) => daysAgo(c.wonAt || "") >= 45);

    // 6) 基础资产完备度体检（供应商、产品库、TDS、客户）
    const supplierTotal = allSuppliers.length;
    const supplierComplete = allSuppliers.filter((s) => s.contact && (s.phone || s.email || s.wechat) && s.paymentTerm && s.leadTimeDays).length;
    const supplierScorePct = supplierTotal > 0 ? Math.round((supplierComplete / supplierTotal) * 100) : 0;

    const productTotal = visibleProducts.length;
    const productWithCostAndPack = visibleProducts.filter((p) => Number(p.costPrice || 0) > 0 && Number(p.packWeight || 0) > 0 && Number(p.unitsPerCarton || 0) > 0).length;
    const productWithCerts = visibleProducts.filter((p) => Boolean(p.certifications && p.certifications.trim())).length;
    const productScorePct = productTotal > 0 ? Math.round((productWithCostAndPack / productTotal) * 100) : 0;
    const tdsCertScorePct = productTotal > 0 ? Math.round((productWithCerts / productTotal) * 100) : 0;

    const customerTotal = visibleCustomers.length;
    const customerComplete = visibleCustomers.filter((c) => c.email && c.country && c.grade).length;
    const customerScorePct = customerTotal > 0 ? Math.round((customerComplete / customerTotal) * 100) : 0;

    const aiModelReady = store.aiModelConfigs.some((c) => c.enabled && c.apiKey);
    const fxReviewedDaysAgo = financeCfg?.lastReviewedAt ? Math.floor(daysAgo(financeCfg.lastReviewedAt)) : 99;

    // 7) 🤖 AI 工作秘书（95% 自动扫描出的今日必办队列）
    const secretaryItems: SecretaryItem[] = [];

    // 7.1 紧急：超 24h 未回复客户邮件（优先 A/B 类）
    for (const t of overdue24hReplyThreads.slice(0, 4)) {
      const hrs = Math.round(hoursAgo(t.lastMessageAt));
      secretaryItems.push({
        id: `sec_mail_overdue_${t.id}`,
        severity: t.intentGrade === "A" ? "urgent" : "high",
        category: "邮件防流失",
        title: `回复 ${t.company || t.customerEmail}（已等待 ${hrs} 小时）`,
        reason: `${t.intentGrade ? `${t.intentGrade}类客户 · ` : ""}主题「${(t.subjectLatest || "").slice(0, 36)}」最后一封为客户来信尚未回复`,
        actionLabel: "去回复",
        targetView: "muse-mail",
        targetThreadId: t.id
      });
    }

    // 7.2 紧急：AI 建议人工接管
    for (const t of suggestTakeoverThreads.slice(0, 3)) {
      if (secretaryItems.some((s) => s.targetThreadId === t.id)) continue;
      secretaryItems.push({
        id: `sec_mail_takeover_${t.id}`,
        severity: "high",
        category: "AI 建议接管",
        title: `人工接管 ${t.company || t.customerEmail}`,
        reason: t.aiAnalysis?.suggestTakeoverReason || "客户已进入实质报价/洽谈阶段，建议业务员介入防止口径偏差",
        actionLabel: "去接管",
        targetView: "muse-mail",
        targetThreadId: t.id
      });
    }

    // 7.3 紧急：L3 低毛利待审
    if (isSupervisor && pendingApprovals.length > 0) {
      secretaryItems.push({
        id: `sec_l3_approvals_${pendingApprovals.length}`,
        severity: "urgent",
        category: "L3 财务风控",
        title: `审批 ${pendingApprovals.length} 笔低毛利 / 高折扣报价单`,
        reason: `最新一笔：${pendingApprovals[0].quoteCode}（${pendingApprovals[0].company}，毛利 ${pendingApprovals[0].marginRealPct.toFixed(1)}%）正在等待放行`,
        actionLabel: "去审批",
        targetView: "quote-governance"
      });
    }

    // 7.4 紧急：发件箱投递失败
    if (failedOutboxItems.length > 0) {
      secretaryItems.push({
        id: `sec_outbox_failed_${failedOutboxItems.length}`,
        severity: "urgent",
        category: "发信通道异常",
        title: `处理 ${failedOutboxItems.length} 封 Hostinger 投递失败邮件`,
        reason: `收件人含 ${failedOutboxItems[0].toEmail}，原因：${(failedOutboxItems[0].errorMessage || "SMTP/通道异常").slice(0, 60)}`,
        actionLabel: "去重试",
        targetView: "muse-mail"
      });
    }

    // 7.5 重要：获客自动流停跑 / 今日开发信 0 实发
    const lastAutoFlowRun = (autoFlowRunsWrap?.runs || [])[0];
    const autoFlowStale = !lastAutoFlowRun || hoursAgo(lastAutoFlowRun.finishedAt || lastAutoFlowRun.startedAt) >= 24;
    if (autoFlowStale && todayOutbound.length === 0) {
      secretaryItems.push({
        id: "sec_prospect_check",
        severity: "high",
        category: "获客与发信",
        title: "今日开发信实发为 0，请检查获客自动流是否按计划运行",
        reason: lastAutoFlowRun
          ? `上次自动流运行已超过 24 小时，建议核查搜客任务与发信队列`
          : "尚未检测到自动流运行记录，建议检查今日获客与开发信执行计划",
        actionLabel: "检查自动流",
        targetView: "auto-flow"
      });
    }

    // 7.6 重要：沉没样品催单
    if (stagnantSamples.length > 0) {
      secretaryItems.push({
        id: `sec_sample_stagnant_${stagnantSamples.length}`,
        severity: "high",
        category: "样品转大货",
        title: `回访 ${stagnantSamples.length} 批超 10 天未反馈的测试样品`,
        reason: `避免免费样品沉没，优先推动 ${stagnantSamples[0].customerName || "试样客户"} 反馈打印效果并转化 500 卷大货`,
        actionLabel: "去催样",
        targetView: "samples"
      });
    }

    // 7.7 建议：3 天未推进的报价单追单
    const staleQuotes = visibleQuotes.filter((q) => q.status === "quoted" && daysAgo(q.updatedAt || q.createdAt) >= 3 && daysAgo(q.updatedAt || q.createdAt) <= 10);
    if (staleQuotes.length > 0) {
      secretaryItems.push({
        id: `sec_quote_followup_${staleQuotes.length}`,
        severity: "medium",
        category: "报价追单",
        title: `跟进 ${staleQuotes.length} 份已发出超 3 天的报价单（7 天锁价临近到期）`,
        reason: `最近一份：${staleQuotes[0].quoteCode} · ${staleQuotes[0].company || "待填客户"}（${staleQuotes[0].currency} ${staleQuotes[0].quoteTotalCur}）`,
        actionLabel: "去跟进",
        targetView: "quick-quote"
      });
    }

    // 7.8 建议：财务汇率周一复核 / 订单实盘成本未录
    if (isSupervisor && fxReviewedDaysAgo >= 7) {
      secretaryItems.push({
        id: "sec_fx_review",
        severity: "medium",
        category: "财务锁汇",
        title: `例行复核公司核算汇率（当前 USD ${usdFx}）`,
        reason: "Master SOP 规范：每周一检查市场汇率，偏离超过 ±1.5% 须调整核算基准防止汇损",
        actionLabel: "去核对",
        targetView: "quote-governance"
      });
    }
    if (isSupervisor && unsettledCompletedOrders.length > 0) {
      secretaryItems.push({
        id: `sec_pnl_pending_${unsettledCompletedOrders.length}`,
        severity: "medium",
        category: "财务核算",
        title: `录入 ${unsettledCompletedOrders.length} 笔已出货订单的实盘采购与结汇成本`,
        reason: `单号含 ${unsettledCompletedOrders[0].orderNo}，补齐后可自动对比预算 vs 实际净利润`,
        actionLabel: "录实盘",
        targetView: "quote-governance"
      });
    }

    // 7.9 建议：老客断单预警
    if (dormantWonCustomers.length > 0) {
      secretaryItems.push({
        id: `sec_dormant_won_${dormantWonCustomers.length}`,
        severity: "medium",
        category: "老客防流失",
        title: `${dormantWonCustomers.length} 位成交老客超 45 天未复购`,
        reason: `3D 耗材 B2B 客户有固定补货周期，建议优先回访 ${dormantWonCustomers[0].company}`,
        actionLabel: "看复购",
        targetView: "repurchase"
      });
    }

    // 7.10 基础资产缺口（每天聚焦最关键的 1-2 条，不刷屏）
    if (supplierTotal > 0 && supplierComplete < supplierTotal) {
      secretaryItems.push({
        id: "sec_asset_suppliers",
        severity: "info",
        category: "底座建设",
        title: `补齐 ${supplierTotal - supplierComplete}/${supplierTotal} 家供应商的联系人、交期与付款条款`,
        reason: "科雷迪、彩多屋、艾派克等供应商目前仅建了基础编码，补齐后可直接在采购与核价中调用",
        actionLabel: "补供应商",
        targetView: "suppliers"
      });
    }
    if (productTotal > 0 && productWithCerts < productTotal) {
      secretaryItems.push({
        id: "sec_asset_tds",
        severity: "info",
        category: "底座建设",
        title: `补齐产品库 TDS 参数与认证覆盖（当前 ${tdsCertScorePct}%）`,
        reason: `现有 ${productTotal} 款产品中尚有 ${productTotal - productWithCerts} 款缺认证/TDS 标识，补齐后 AI 回信与报价更精准`,
        actionLabel: "去产品库",
        targetView: "products"
      });
    }

    // 8) 5% 手工随手记待办
    const manualTodos = visibleTodos
      .filter((t) => !t.done && !t.completedAt && !t.cancelledAt)
      .sort((a, b) => (a.dueAt || "9999").localeCompare(b.dueAt || "9999"))
      .slice(0, 12);

    res.json({
      ok: true,
      generatedAt: new Date().toISOString(),
      isSupervisor,
      kpis: {
        autoFlowStatus: autoFlowState?.enabled ? "运行中" : (lastAutoFlowRun ? "手动/已停" : "未启动"),
        todayLeadsCount,
        totalLeadsCount: visibleLeads.length,
        weekLeadsCount,
        todayOutboundCount: todayOutbound.length,
        totalOutboundSent,
        totalOutboundFailed,
        openRatePct,
        replyRatePct,
        totalThreads: visibleThreads.length,
        totalInboundMails,
        todayActiveThreads,
        gradeACount: gradeAThreads.length,
        totalMailOutbound,
        totalMuseReplies,
        totalHumanReplies,
        pendingReplyCount: pendingReplyThreads.length,
        overdue24hReplyCount: overdue24hReplyThreads.length,
        pendingOutboxCount,
        failedOutboxCount: failedOutboxItems.length,
        waUnreadCount: store.whatsappMessages.filter((m) => m.direction === "inbound" && (m.status || "") !== "read").length,
        secretaryCount: secretaryItems.length,
        secretaryUrgentCount: secretaryItems.filter((i) => i.severity === "urgent" || i.severity === "high").length,
        manualTodoCount: manualTodos.length,
        totalQuotesCount: visibleQuotes.length,
        sampleQuotesCount: sampleQuotes.length,
        bulkQuotesCount: bulkQuotes.length,
        pendingApprovalsCount: pendingApprovals.length,
        usdFx,
        specialtySharePct,
        sampleTotalCount: visibleSamples.length,
        sampleTestingCount: testingSamples.length,
        sampleConvRatePct,
        openDealsCount: visibleDeals.filter((d) => !["成交", "丢单", "won", "lost"].includes(d.stage)).length,
        pipelineUsd: r2(visibleDeals.filter((d) => !["成交", "丢单", "won", "lost"].includes(d.stage)).reduce((s, d) => s + Number(d.amount || 0), 0)),
        activeOrdersCount: activeOrders.length,
        totalOrderUsd,
        inTransitShipmentsCount: inTransitShipments.length,
        settledOrdersCount,
        totalActualProfitRmb: r2(totalActualProfitRmb),
        totalBudgetProfitRmb: r2(totalBudgetProfitRmb),
        avgActualMarginPct,
        dormantWonCount: dormantWonCustomers.length
      },
      secretaryItems,
      manualTodos,
      prospectingAudit: {
        autoFlowEnabled: Boolean(autoFlowState?.enabled),
        lastRunAt: lastAutoFlowRun?.finishedAt || lastAutoFlowRun?.startedAt || "",
        lastRunSummary: lastAutoFlowRun?.summary || "",
        todayLeadsCount,
        weekLeadsCount,
        totalLeadsCount: visibleLeads.length,
        todayOutboundCount: todayOutbound.length,
        weekOutboundCount: weekOutbound.length,
        totalOutboundSent,
        totalOpened,
        totalReplied,
        totalOutboundFailed,
        openRatePct,
        replyRatePct,
        recentOutbound: visibleOutbound.slice(0, 6).map((e) => ({
          id: e.id,
          to: e.to,
          subject: e.subject,
          senderEmail: e.senderEmail,
          status: e.dispatchStatus || "sent",
          openCount: e.openCount || 0,
          replied: Boolean(e.repliedAt),
          sentAt: e.sentAt
        }))
      },
      mailOverview: {
        mailboxRows,
        pendingReplyQueue
      },
      productMix: {
        specLineCount,
        stdLineCount,
        specialtySharePct,
        topModels,
        sampleTotalCount: visibleSamples.length,
        sampleTestingCount: testingSamples.length,
        sampleConvertedCount: convertedSamples.length,
        sampleConvRatePct,
        stagnantSamplesCount: stagnantSamples.length
      },
      ordersAndSamples: {
        activeOrders: activeOrders.slice(0, 6).map((o) => ({
          id: o.id,
          orderNo: o.orderNo,
          customerName: o.customerName,
          currency: o.currency || "USD",
          amount: Number(o.amount || 0),
          status: o.status,
          expectedShipAt: o.expectedShipAt || ""
        })),
        testingSamples: testingSamples.slice(0, 6).map((s) => ({
          id: s.id,
          sampleNo: s.sampleNo || s.id,
          company: s.customerName || "未填客户",
          status: s.status,
          daysElapsed: Math.floor(daysAgo(s.sentAt || s.createdAt))
        }))
      },
      funnel: [
        { label: "线索池", count: visibleLeads.length, jump: "leads" },
        { label: "建档客户", count: visibleCustomers.length, jump: "customers" },
        { label: "快速报价", count: visibleQuotes.length, jump: "quick-quote" },
        { label: "活跃商机", count: visibleDeals.length, jump: "pipeline" },
        { label: "正式订单", count: visibleOrders.length, jump: "orders" }
      ],
      assetHealth: [
        {
          key: "suppliers",
          label: "供应商详细档案（联系人/交期/条款）",
          current: supplierComplete,
          total: supplierTotal,
          pct: supplierScorePct,
          hint: supplierTotal ? `已建 ${supplierTotal} 家，尚有 ${supplierTotal - supplierComplete} 家待补全详情` : "尚未导入供应商",
          jump: "suppliers"
        },
        {
          key: "products",
          label: "产品库成本价 & 箱规毛重完整度",
          current: productWithCostAndPack,
          total: productTotal,
          pct: productScorePct,
          hint: `共 ${productTotal} 款产品，${productWithCostAndPack} 款已具备完整核价与箱规参数`,
          jump: "products"
        },
        {
          key: "tds",
          label: "TDS 物性 & 合规认证覆盖率",
          current: productWithCerts,
          total: productTotal,
          pct: tdsCertScorePct,
          hint: `${productWithCerts}/${productTotal} 款已标注 RoHS/REACH/CE 认证信息`,
          jump: "tds-qa"
        },
        {
          key: "customers",
          label: "客户档案完整度（邮箱/国家/分级）",
          current: customerComplete,
          total: customerTotal,
          pct: customerScorePct,
          hint: `共 ${customerTotal} 位建档客户，${customerTotal - customerComplete} 位待补齐基础画像`,
          jump: "customers"
        },
        {
          key: "system",
          label: "系统自动化与财务底座就绪度",
          current: (aiModelReady ? 1 : 0) + (visibleThreads.length > 0 ? 1 : 0) + (fxReviewedDaysAgo < 7 ? 1 : 0),
          total: 3,
          pct: Math.round((((aiModelReady ? 1 : 0) + (visibleThreads.length > 0 ? 1 : 0) + (fxReviewedDaysAgo < 7 ? 1 : 0)) / 3) * 100),
          hint: `AI模型:${aiModelReady ? "已配" : "未配"} · 10邮箱:${visibleThreads.length}会话 · 核算汇率:USD ${usdFx}`,
          jump: "quote-governance"
        }
      ]
    });
  }));
}
