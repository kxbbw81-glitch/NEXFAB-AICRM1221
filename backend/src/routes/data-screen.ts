// === CUSTOM: Full-Business-Line Role-Based Data Command Screen (数据大屏) ===
import type { Express, Request, Response } from "express";
import { requireAuth } from "../auth.js";
import { readJsonSetting } from "../json-settings.js";
import { getMuseMailRepository } from "../mysql-store/muse-mail.js";
import { getQuoteGovernanceRepository } from "../mysql-store/quote-governance.js";
import { getSamplesRepository } from "../mysql-store/samples.js";
import { asyncRoute } from "../server-core.js";
import { getStore } from "../store.js";
import { getSupplierRepository } from "../supplier-repository.js";
import type { User } from "../types.js";

type DataScreenRoleView = "boss" | "manager" | "finance" | "sales";
type DataScreenRange = "today" | "7d" | "30d" | "all";

const FINANCE_CONFIG_KEY = "custom_company_finance_config_v1";
const ORDER_PNL_MAP_KEY = "custom_order_pnl_map_v1";
const SPECIALTY_RE = /(paht|pa12|pa6|pa-cf|pet-cf|pps|peek|pei|asa|pc|abs-gf|cf\b|gf\b|tpu|carbon|nylon|工程|碳纤|玻纤)/i;

function resolveActualRoleView(user: User): DataScreenRoleView {
  const email = String(user.email || "").toLowerCase();
  const name = String(user.name || "");
  if (email.includes("finance") || name.includes("财务")) return "finance";
  if (user.role === "super_admin" || user.role === "admin") return "boss";
  if (user.role === "manager") return "manager";
  return "sales";
}

function resolveEffectiveRoleView(user: User, requested?: string): DataScreenRoleView {
  const actual = resolveActualRoleView(user);
  const req = String(requested || "").trim().toLowerCase() as DataScreenRoleView;
  if (actual === "boss") {
    if (req === "boss" || req === "manager" || req === "finance" || req === "sales") return req;
    return "boss";
  }
  if (actual === "manager") {
    if (req === "manager" || req === "sales") return req;
    return "manager";
  }
  return actual;
}

function rangeCutoffMs(range: DataScreenRange): number {
  const now = new Date();
  if (range === "today") return new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  if (range === "7d") return Date.now() - 7 * 86400_000;
  if (range === "30d") return Date.now() - 30 * 86400_000;
  return 0;
}

function inRange(iso: string | undefined | null, cutoff: number): boolean {
  if (!cutoff) return true;
  if (!iso) return false;
  const ts = Date.parse(iso);
  return !Number.isNaN(ts) && ts >= cutoff;
}

function dayKey(iso?: string | null): string {
  if (!iso) return "";
  const ts = Date.parse(iso);
  if (Number.isNaN(ts)) return "";
  const d = new Date(ts);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export function registerDataScreenRoutes(app: Express) {
  app.get("/api/data-screen/overview", requireAuth, asyncRoute(async (req: Request, res: Response) => {
    const store = getStore();
    const user = store.users.find((u) => u.id === req.user!.id);
    if (!user) {
      res.status(404).json({ ok: false, message: "账号不存在" });
      return;
    }

    const actualRole = resolveActualRoleView(user);
    const effectiveRole = resolveEffectiveRoleView(user, String(req.query.roleView || ""));
    const rawRange = String(req.query.range || "all").trim().toLowerCase();
    const range: DataScreenRange = (["today", "7d", "30d", "all"] as const).includes(rawRange as DataScreenRange)
      ? (rawRange as DataScreenRange)
      : "all";
    const cutoff = rangeCutoffMs(range);

    const isSuper = user.role === "super_admin";
    const effectiveTeam = user.teamId && user.teamId !== "all" ? user.teamId : (store.users[0]?.teamId || "team_export");
    const repoTeamQuery = isSuper ? "all" : effectiveTeam;
    const onlySelf = effectiveRole === "sales";
    const canSeeFinanceSecret = effectiveRole === "boss" || effectiveRole === "finance";

    const matchTeam = (tId?: string) => isSuper || !tId || tId === effectiveTeam || tId === "all";
    const matchOwner = (ownerId?: string) => !onlySelf || ownerId === user.id;

    const museRepo = getMuseMailRepository();
    const qgRepo = getQuoteGovernanceRepository();
    const samplesRepo = getSamplesRepository();
    const supplierRepo = getSupplierRepository();

    const [
      rawThreads,
      allApprovals,
      rawSamples,
      allSuppliers,
      financeCfg,
      orderPnlMap
    ] = await Promise.all([
      museRepo.listThreads(repoTeamQuery),
      qgRepo.listApprovals({ teamId: effectiveTeam }),
      samplesRepo.list({ teamId: effectiveTeam }),
      supplierRepo ? supplierRepo.list(effectiveTeam) : Promise.resolve([]),
      readJsonSetting<Record<string, unknown> | null>(FINANCE_CONFIG_KEY, null),
      readJsonSetting<Record<string, { actualRevenueRmb?: number; actualCostRmb?: number; actualProfitRmb?: number; actualMarginPct?: number }>>(ORDER_PNL_MAP_KEY, {})
    ]);

    const fx = Number(financeCfg?.fxRateUsdRmb || financeCfg?.usdFx || 6.65) || 6.65;

    // 1. 获客线索线 & 开发信实发
    const allLeads = store.leads.filter((l) => !l.deletedAt && matchTeam(l.teamId) && matchOwner(l.ownerId));
    const leads = allLeads.filter((l) => inRange(l.createdAt, cutoff));
    const todayCutoff = rangeCutoffMs("today");
    const weekCutoff = rangeCutoffMs("7d");
    const todayLeads = allLeads.filter((l) => inRange(l.createdAt, todayCutoff)).length;
    const weekLeads = allLeads.filter((l) => inRange(l.createdAt, weekCutoff)).length;

    const leadSourceMap = new Map<string, number>();
    for (const l of leads) {
      const src = (l.sourceChannel || l.source || "其他来源").trim() || "其他来源";
      leadSourceMap.set(src, (leadSourceMap.get(src) || 0) + 1);
    }
    const leadSources = [...leadSourceMap.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 6)
      .map(([name, count]) => ({ name, count }));

    const outboundLogs = store.outboundEmailLogs.filter(
      (e) => matchTeam(e.teamId) && matchOwner(e.ownerId) && inRange(e.sentAt, cutoff)
    );
    const totalSent = outboundLogs.filter((e) => e.dispatchStatus === "sent" || !e.dispatchStatus).length;
    const totalOpened = outboundLogs.filter((e) => (e.openCount || 0) > 0 || Boolean(e.firstOpenedAt)).length;
    const totalReplied = outboundLogs.filter((e) => Boolean(e.repliedAt)).length;
    const totalFailed = outboundLogs.filter((e) => e.dispatchStatus === "uncertain" || Boolean(e.bouncedAt)).length;

    // 2. 邮件协同与社媒沟通线
    const allThreads = rawThreads.filter((t) => {
      if (!onlySelf) return true;
      const myBoxes = [user.email, user.outboundEmail, user.smtpUser, user.imapUser]
        .map((x) => (x || "").trim().toLowerCase())
        .filter(Boolean);
      return t.ownerId === user.id || myBoxes.includes((t.mailbox || "").toLowerCase());
    });
    const threads = allThreads.filter((t) => inRange(t.lastMessageAt || t.createdAt, cutoff));

    const nowMs = Date.now();
    let totalInboundMails = 0;
    let totalMuseReplies = 0;
    let totalHumanReplies = 0;
    let pendingReplyCount = 0;
    let overdue24hCount = 0;
    let gradeACount = 0;
    let gradeBCount = 0;
    let gradeCCount = 0;
    let humanTakeoverCount = 0;
    const mailboxAgg = new Map<string, { mailbox: string; threads: number; pending: number; gradeA: number }>();

    for (const t of threads) {
      totalInboundMails += Number(t.inboundCount || 0);
      totalMuseReplies += Number(t.museReplyCount || 0);
      totalHumanReplies += Number(t.humanReplyCount || 0);
      if (t.intentGrade === "A") gradeACount++;
      else if (t.intentGrade === "B") gradeBCount++;
      else gradeCCount++;
      if (t.takeoverStatus === "human_takeover") humanTakeoverCount++;
      const isPending = t.lastDirection === "inbound";
      if (isPending) {
        pendingReplyCount++;
        const lastTs = Date.parse(t.lastMessageAt || "");
        if (!Number.isNaN(lastTs) && nowMs - lastTs > 24 * 3600_000) overdue24hCount++;
      }
      const box = (t.mailbox || "未分配邮箱").toLowerCase();
      const row = mailboxAgg.get(box) || { mailbox: box, threads: 0, pending: 0, gradeA: 0 };
      row.threads++;
      if (isPending) row.pending++;
      if (t.intentGrade === "A") row.gradeA++;
      mailboxAgg.set(box, row);
    }
    const topMailboxes = [...mailboxAgg.values()].sort((a, b) => b.threads - a.threads).slice(0, 8);

    const waMessages = store.whatsappMessages || [];
    const waUnreadCount = waMessages.filter((m) => m.direction === "inbound" && m.status !== "read").length;
    const waTotalCount = waMessages.filter((m) => inRange(m.createdAt, cutoff)).length;

    // 3. 客户 & 商机线
    const allCustomers = store.customers.filter((c) => matchTeam(c.teamId) && matchOwner(c.ownerId));
    const customers = allCustomers.filter((c) => {
      const rec = c as unknown as { createdAt?: string; updatedAt?: string; lastContact?: string };
      const cDate = rec.createdAt || rec.updatedAt || rec.lastContact;
      return !cutoff || inRange(cDate, cutoff);
    });
    const allDeals = store.deals.filter((d) => !d.archivedAt && matchTeam(d.teamId) && matchOwner(d.ownerId));
    const deals = allDeals.filter((d) => {
      const rec = d as unknown as { createdAt?: string; lastActivityAt?: string; closeDate?: string };
      const dDate = rec.createdAt || rec.lastActivityAt || rec.closeDate;
      return !cutoff || inRange(dDate, cutoff);
    });
    const openDeals = allDeals.filter((d) => !["won", "lost", "成交", "丢单"].includes(String(d.stage || "").toLowerCase()));
    const wonDeals = allDeals.filter((d) => ["won", "成交", "已成交"].includes(String(d.stage || "").toLowerCase()));
    const pipelineUsd = openDeals.reduce((sum, d) => sum + (Number(d.amount) || 0), 0);

    // 4. 报价与财务风控线
    const allQuotes = store.quickQuoteRecords.filter((q) => matchTeam(q.teamId) && (!onlySelf || q.ownerId === user.id));
    const quotes = allQuotes.filter((q) => inRange(q.createdAt, cutoff));
    const sampleQuotesCount = quotes.filter((q) => q.orderType === "SAMPLE").length;
    const bulkQuotesCount = quotes.length - sampleQuotesCount;
    const quoteStatusCounts: Record<string, number> = {};
    const tierCounts = { L1: 0, L2: 0, L3: 0 };
    let specLineCount = 0;
    let stdLineCount = 0;
    const modelMap = new Map<string, { name: string; qty: number; usd: number; isSpec: boolean }>();

    for (const q of quotes) {
      const st = String(q.status || "draft");
      quoteStatusCounts[st] = (quoteStatusCounts[st] || 0) + 1;
      const qRec = q as unknown as { tier?: string; marginLevel?: string; priceTier?: string };
      const tier = String(qRec.tier || qRec.marginLevel || qRec.priceTier || "L1").toUpperCase();
      if (tier.includes("L3")) tierCounts.L3++;
      else if (tier.includes("L2")) tierCounts.L2++;
      else tierCounts.L1++;

      for (const it of q.items || []) {
        const itRec = it as unknown as { unitUsd?: number; unitPriceUsd?: number; priceUsd?: number; subtotalUsd?: number; lineTotalUsd?: number; totalUsd?: number };
        const name = String(it.enName || it.name || "3D耗材").trim();
        const isSpec = Boolean(it.isSpecialty) || SPECIALTY_RE.test(name);
        if (isSpec) specLineCount++;
        else stdLineCount++;
        const prev = modelMap.get(name) || { name, qty: 0, usd: 0, isSpec };
        const qty = Number(it.qty || 0);
        const unit = Number(itRec.unitUsd ?? itRec.unitPriceUsd ?? itRec.priceUsd ?? 0);
        prev.qty += qty;
        prev.usd += Number(itRec.subtotalUsd ?? itRec.lineTotalUsd ?? itRec.totalUsd ?? qty * unit);
        modelMap.set(name, prev);
      }
    }
    const topModels = [...modelMap.values()].sort((a, b) => b.usd - a.usd || b.qty - a.qty).slice(0, 8);
    const totalLines = specLineCount + stdLineCount;
    const specialtyPct = totalLines > 0 ? Math.round((specLineCount / totalLines) * 100) : 0;
    const pendingApprovalsCount = allApprovals.filter((a) => a.status === "PENDING").length;

    // 5. 样品与复购线
    const allSamples = rawSamples.filter((s) => !onlySelf || s.ownerId === user.id);
    const samples = allSamples.filter((s) => inRange(s.createdAt, cutoff));
    const sampleByStatus: Record<string, number> = {
      pending: 0,
      shipped: 0,
      testing: 0,
      converted: 0,
      dropped: 0
    };
    let stagnantSamplesCount = 0;
    for (const s of samples) {
      const st = String(s.status || "pending").toLowerCase();
      if (st.includes("convert") || st === "won") sampleByStatus.converted++;
      else if (st.includes("drop") || st.includes("cancel") || st.includes("fail")) sampleByStatus.dropped++;
      else if (st.includes("test") || st.includes("deliver")) sampleByStatus.testing++;
      else if (st.includes("ship") || st.includes("transit")) sampleByStatus.shipped++;
      else sampleByStatus.pending++;

      if (st.includes("test") || st.includes("ship") || st.includes("transit")) {
        const refTs = Date.parse(s.sentAt || s.createdAt || "");
        if (!Number.isNaN(refTs) && nowMs - refTs > 10 * 86400_000) stagnantSamplesCount++;
      }
    }
    const sampleConvRatePct = samples.length > 0 ? Math.round((sampleByStatus.converted / samples.length) * 100) : 0;

    // 6. 订单、物流与单证线 + 实盘财务核算
    const allOrders = store.orders.filter((o) => matchTeam(o.teamId) && matchOwner(o.ownerId));
    const orders = allOrders.filter((o) => inRange(o.createdAt, cutoff));
    const getOrderUsd = (o: (typeof allOrders)[number]) => Number((o as unknown as { amount?: number; totalUsd?: number }).amount ?? (o as unknown as { totalUsd?: number }).totalUsd ?? 0);
    const totalOrderUsd = orders.reduce((sum, o) => sum + getOrderUsd(o), 0);
    const activeOrdersCount = orders.filter((o) => !["completed", "cancelled", "closed"].includes(String(o.status || "").toLowerCase())).length;
    const orderStatusCounts: Record<string, number> = {};
    let settledOrdersCount = 0;
    let totalActualRevRmb = 0;
    let totalActualCostRmb = 0;
    let totalActualProfitRmb = 0;
    let marginSum = 0;

    for (const o of orders) {
      const st = String(o.status || "confirmed");
      orderStatusCounts[st] = (orderStatusCounts[st] || 0) + 1;
      const pnl = orderPnlMap[o.id];
      if (pnl && typeof pnl.actualProfitRmb === "number") {
        settledOrdersCount++;
        totalActualRevRmb += Number(pnl.actualRevenueRmb || 0);
        totalActualCostRmb += Number(pnl.actualCostRmb || 0);
        totalActualProfitRmb += Number(pnl.actualProfitRmb || 0);
        marginSum += Number(pnl.actualMarginPct || 0);
      }
    }
    const avgActualMarginPct = settledOrdersCount > 0 ? Number((marginSum / settledOrdersCount).toFixed(1)) : 0;

    // 老客户复购窗口（90 天消耗周期）
    const wonCustomerIds = new Set<string>([
      ...wonDeals.map((d) => d.customerId).filter(Boolean),
      ...allOrders.map((o) => o.customerId).filter(Boolean)
    ]);
    let repurchaseDueCount = 0;
    let repurchaseSoonCount = 0;
    for (const cid of wonCustomerIds) {
      const lastOrderTs = allOrders
        .filter((o) => o.customerId === cid)
        .map((o) => Date.parse(o.createdAt || ""))
        .filter((ts) => !Number.isNaN(ts))
        .sort((a, b) => b - a)[0];
      if (!lastOrderTs) continue;
      const daysSince = (nowMs - lastOrderTs) / 86400_000;
      if (daysSince >= 90) repurchaseDueCount++;
      else if (daysSince >= 60) repurchaseSoonCount++;
    }

    const shipments = store.shipments.filter((s) => matchTeam(s.teamId) && matchOwner(s.ownerId));
    const inTransitShipmentsCount = shipments.filter((s) => ["in_transit", "shipped", "customs", "out_for_delivery"].includes(String(s.status || "").toLowerCase())).length;
    const docsCount = store.tradeDocuments.filter((d) => matchTeam(d.teamId) && inRange(d.updatedAt, cutoff)).length;

    // 7. 国家市场排行
    const countryMap = new Map<string, { country: string; customers: number; quotes: number; ordersUsd: number }>();
    const bumpCountry = (rawCountry: string | undefined, patch: Partial<{ customers: number; quotes: number; ordersUsd: number }>) => {
      const c = (rawCountry || "").trim();
      if (!c || c === "待确认" || c === "未知") return;
      const prev = countryMap.get(c) || { country: c, customers: 0, quotes: 0, ordersUsd: 0 };
      prev.customers += patch.customers || 0;
      prev.quotes += patch.quotes || 0;
      prev.ordersUsd += patch.ordersUsd || 0;
      countryMap.set(c, prev);
    };
    for (const c of customers) bumpCountry(c.country, { customers: 1 });
    for (const q of quotes) bumpCountry(q.countryName || q.countryCode, { quotes: 1 });
    for (const o of orders) {
      const cust = allCustomers.find((c) => c.id === o.customerId);
      bumpCountry(cust?.country, { ordersUsd: getOrderUsd(o) });
    }
    const countryRank = [...countryMap.values()]
      .sort((a, b) => b.ordersUsd - a.ordersUsd || b.quotes - a.quotes || b.customers - a.customers)
      .slice(0, 8);

    // 8. 14 天多业务线趋势
    const trendDays: Array<{ date: string; label: string; leads: number; inbound: number; quotes: number; ordersUsd: number }> = [];
    const trendIndex = new Map<string, number>();
    for (let i = 13; i >= 0; i--) {
      const d = new Date(Date.now() - i * 86400_000);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
      trendIndex.set(key, trendDays.length);
      trendDays.push({
        date: key,
        label: `${d.getMonth() + 1}/${d.getDate()}`,
        leads: 0,
        inbound: 0,
        quotes: 0,
        ordersUsd: 0
      });
    }
    for (const l of allLeads) {
      const idx = trendIndex.get(dayKey(l.createdAt));
      if (idx !== undefined) trendDays[idx].leads++;
    }
    for (const t of allThreads) {
      const idx = trendIndex.get(dayKey(t.lastMessageAt || t.createdAt));
      if (idx !== undefined) trendDays[idx].inbound += Math.max(1, Number(t.inboundCount || 1));
    }
    for (const q of allQuotes) {
      const idx = trendIndex.get(dayKey(q.createdAt));
      if (idx !== undefined) trendDays[idx].quotes++;
    }
    for (const o of allOrders) {
      const idx = trendIndex.get(dayKey(o.createdAt));
      if (idx !== undefined) trendDays[idx].ordersUsd += getOrderUsd(o);
    }

    // 9. 团队绩效排行 & 供应链/产品资产
    const teamUsers = store.users.filter((u) => u.status === "active" && matchTeam(u.teamId) && (!onlySelf || u.id === user.id));
    const leaderboard = teamUsers.map((u) => {
      const uLeads = leads.filter((l) => l.ownerId === u.id).length;
      const uThreads = threads.filter((t) => t.ownerId === u.id).length;
      const uQuotes = quotes.filter((q) => q.ownerId === u.id).length;
      const uOrders = orders.filter((o) => o.ownerId === u.id);
      const uOrderUsd = uOrders.reduce((s, o) => s + getOrderUsd(o), 0);
      return {
        userId: u.id,
        name: u.name,
        role: u.role,
        leads: uLeads,
        threads: uThreads,
        quotes: uQuotes,
        orders: uOrders.length,
        orderUsd: Math.round(uOrderUsd)
      };
    }).sort((a, b) => b.orderUsd - a.orderUsd || b.quotes - a.quotes || b.threads - a.threads).slice(0, 10);

    const codedSuppliers = allSuppliers.filter((s) => Boolean((s.code || "").trim())).length;
    const productsCount = store.products.filter((p) => matchTeam(p.teamId)).length;
    const packagingPlansCount = Array.isArray((store as unknown as { packagingPlans?: unknown[] }).packagingPlans)
      ? ((store as unknown as { packagingPlans?: unknown[] }).packagingPlans || []).length
      : 0;

    // 10. 7 级全链路转化漏斗
    const funnelRaw = [
      { stage: "获客线索", count: leads.length, view: "leads" },
      { stage: "邮件建联", count: threads.length, view: "muse-mail" },
      { stage: "客户档案", count: customers.length, view: "customers" },
      { stage: "商机推进", count: deals.length, view: "pipeline" },
      { stage: "正式报价", count: quotes.length, view: "quick-quote" },
      { stage: "寄样测试", count: samples.length, view: "samples" },
      { stage: "合同成交", count: orders.length, view: "orders" }
    ];
    const funnel = funnelRaw.map((item, idx) => {
      const prev = idx > 0 ? funnelRaw[idx - 1].count : item.count;
      const convPct = idx === 0 ? 100 : (prev > 0 ? Math.min(999, Math.round((item.count / prev) * 100)) : 0);
      return { ...item, convPct };
    });

    const roleLabelMap: Record<DataScreenRoleView, string> = {
      boss: "老板全局视角（全公司全业务线 + 财务实盘）",
      manager: "销售主管视角（团队全业务线与战力排行）",
      finance: "财务经营视角（营收、实盘毛利、L3风控与回款）",
      sales: "一线业务员视角（本人全业务线 · 脱敏成本）"
    };

    res.json({
      ok: true,
      generatedAt: new Date().toISOString(),
      range,
      roleMeta: {
        actualRole,
        effectiveRole,
        roleLabel: roleLabelMap[effectiveRole],
        canSwitchRole: actualRole === "boss" || actualRole === "manager",
        allowedRoleViews: actualRole === "boss"
          ? ["boss", "manager", "finance", "sales"]
          : actualRole === "manager"
            ? ["manager", "sales"]
            : [actualRole],
        canSeeFinanceSecret
      },
      heroKpis: {
        totalOrderUsd: Math.round(totalOrderUsd),
        totalOrderRmb: Math.round(totalOrderUsd * fx),
        activeOrdersCount,
        pipelineUsd: Math.round(pipelineUsd),
        openDealsCount: openDeals.length,
        totalActualProfitRmb: canSeeFinanceSecret ? Math.round(totalActualProfitRmb) : null,
        avgActualMarginPct: canSeeFinanceSecret ? avgActualMarginPct : null,
        settledOrdersCount: canSeeFinanceSecret ? settledOrdersCount : null,
        leadsCount: leads.length,
        todayLeads,
        weekLeads,
        threadsCount: threads.length,
        gradeACount,
        pendingReplyCount,
        overdue24hCount,
        quotesCount: quotes.length,
        sampleQuotesCount,
        bulkQuotesCount,
        pendingApprovalsCount,
        samplesCount: samples.length,
        sampleConvRatePct,
        inTransitShipmentsCount,
        docsCount,
        customersCount: customers.length,
        suppliersCount: allSuppliers.length,
        productsCount
      },
      funnel,
      trend14d: trendDays,
      productMix: {
        specialtyCount: specLineCount,
        standardCount: stdLineCount,
        specialtyPct,
        topModels
      },
      countryRank,
      lines: {
        acquisition: {
          leadsCount: leads.length,
          todayLeads,
          weekLeads,
          leadSources,
          totalSent,
          totalOpened,
          totalReplied,
          totalFailed,
          openRatePct: totalSent > 0 ? Math.round((totalOpened / totalSent) * 100) : 0,
          replyRatePct: totalSent > 0 ? Math.round((totalReplied / totalSent) * 100) : 0
        },
        comms: {
          threadsCount: threads.length,
          totalInboundMails,
          totalMuseReplies,
          totalHumanReplies,
          humanTakeoverCount,
          pendingReplyCount,
          overdue24hCount,
          gradeACount,
          gradeBCount,
          gradeCCount,
          waUnreadCount,
          waTotalCount,
          topMailboxes
        },
        quoteFinance: {
          quotesCount: quotes.length,
          sampleQuotesCount,
          bulkQuotesCount,
          quoteStatusCounts,
          tierCounts,
          pendingApprovalsCount,
          fxRate: fx,
          canSeeFinanceSecret,
          settledOrdersCount: canSeeFinanceSecret ? settledOrdersCount : null,
          totalActualRevRmb: canSeeFinanceSecret ? Math.round(totalActualRevRmb) : null,
          totalActualCostRmb: canSeeFinanceSecret ? Math.round(totalActualCostRmb) : null,
          totalActualProfitRmb: canSeeFinanceSecret ? Math.round(totalActualProfitRmb) : null,
          avgActualMarginPct: canSeeFinanceSecret ? avgActualMarginPct : null
        },
        sampleRepurchase: {
          samplesCount: samples.length,
          sampleByStatus,
          stagnantSamplesCount,
          sampleConvRatePct,
          wonCustomersCount: wonCustomerIds.size,
          repurchaseDueCount,
          repurchaseSoonCount
        },
        orderLogistics: {
          ordersCount: orders.length,
          activeOrdersCount,
          totalOrderUsd: Math.round(totalOrderUsd),
          orderStatusCounts,
          shipmentsCount: shipments.length,
          inTransitShipmentsCount,
          docsCount
        },
        teamAndAssets: {
          leaderboard,
          suppliersCount: allSuppliers.length,
          codedSuppliers,
          productsCount,
          packagingPlansCount
        }
      }
    });
  }));
}
