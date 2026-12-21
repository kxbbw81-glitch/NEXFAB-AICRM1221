// === CUSTOM: Morning View (4 Cards) & Operating Brief Routes (ported from AICRM-good) ===
import type { Express, Response } from "express";
import { requireAuth } from "../auth.js";
import { getMuseMailRepository } from "../mysql-store/muse-mail.js";
import { getSamplesRepository } from "../mysql-store/samples.js";
import { getQuoteGovernanceRepository } from "../mysql-store/quote-governance.js";
import { asyncRoute } from "../server-core.js";
import { getStore } from "../store.js";
import { computeRepurchaseRows } from "./repurchase.js";

const STAGE_ORDER = ["询盘", "已联系", "已报价", "样品", "谈判", "成交", "丢单"] as const;

function isSupervisor(role?: string): boolean {
  return role === "manager" || role === "admin" || role === "super_admin";
}

function parseDateMs(raw?: string): number {
  if (!raw) return 0;
  const ms = Date.parse(raw);
  return Number.isFinite(ms) ? ms : 0;
}

export function registerMorningBriefRoutes(app: Express): void {
  app.get(
    "/api/morning-brief",
    requireAuth,
    asyncRoute(async (req, res: Response) => {
      const user = req.user!;
      const store = getStore();
      const manager = isSupervisor(user.role);
      const ownerFilter = manager ? undefined : user.id;

      const now = new Date();
      const todayStr = now.toISOString().slice(0, 10);
      const todayStartMs = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
      const monthStartMs = new Date(now.getFullYear(), now.getMonth(), 1).getTime();

      const customers = store.customers.filter(
        (c) => c.teamId === user.teamId && (!ownerFilter || c.ownerId === ownerFilter)
      );
      const deals = store.deals.filter(
        (d) => d.teamId === user.teamId && !d.archivedAt && (!ownerFilter || d.ownerId === ownerFilter)
      );
      const orders = (store.orders || []).filter(
        (o) => o.teamId === user.teamId && o.status !== "cancelled" && (!ownerFilter || o.ownerId === ownerFilter)
      );
      const todos = store.todos.filter(
        (t) => t.teamId === user.teamId && !t.cancelledAt && (!ownerFilter || t.ownerId === ownerFilter)
      );
      const leads = (store.leads || []).filter(
        (l) => l.teamId === user.teamId && (!ownerFilter || l.ownerId === ownerFilter)
      );

      const [samples, allMuseThreads, pendingQuoteApprovals] = await Promise.all([
        getSamplesRepository().list({ teamId: user.teamId, ownerId: ownerFilter }),
        getMuseMailRepository().listThreads(user.teamId).catch(() => []),
        getQuoteGovernanceRepository().listApprovals({ teamId: user.teamId, ownerId: ownerFilter, status: "PENDING" }).catch(() => [])
      ]);
      const museThreads = ownerFilter
        ? allMuseThreads.filter((t) => !t.ownerId || t.ownerId === ownerFilter)
        : allMuseThreads;

      const repurchase = computeRepurchaseRows({
        teamId: user.teamId,
        ownerId: ownerFilter,
        cycleDays: 90
      });

      // --- 1. Morning 4 Cards ---
      const overdueTodos = todos.filter((t) => !t.done && t.dueAt && t.dueAt.slice(0, 10) < todayStr);
      const todayDueTodos = todos.filter((t) => !t.done && t.dueAt && t.dueAt.slice(0, 10) === todayStr);
      const pendingTodos = todos.filter((t) => !t.done);
      const doneTodos = todos.filter((t) => t.done);

      const activeSamples = samples.filter((s) => ["pending", "approved", "sent", "in_transit", "delivered", "testing"].includes(s.status));
      const testingSamples = samples.filter((s) => s.status === "delivered" || s.status === "testing");
      const suggestTakeoverThreads = museThreads.filter(
        (t) => t.takeoverStatus === "ai_active" && t.aiAnalysis?.suggestTakeover
      );
      const todayActiveThreads = museThreads.filter((t) => parseDateMs(t.lastMessageAt) >= todayStartMs);

      const overdueDeals = deals.filter(
        (d) => !["成交", "丢单"].includes(d.stage) && d.nextActionAt && d.nextActionAt.slice(0, 10) < todayStr
      );

      const highRiskAmount = Math.round(
        overdueDeals.reduce((sum, d) => sum + (Number(d.amount) || 0), 0) +
        overdueTodos.reduce((sum, t) => sum + (Number(t.impactAmount) || 0), 0)
      );

      const conclusionParts: string[] = [];
      if (pendingQuoteApprovals.length > 0) conclusionParts.push(`审批 ${pendingQuoteApprovals.length} 个低毛利/高折扣报价`);
      if (suggestTakeoverThreads.length > 0) conclusionParts.push(`优先人工接管 ${suggestTakeoverThreads.length} 封高意向邮件`);
      if (repurchase.stats.overdue > 0) conclusionParts.push(`唤醒 ${repurchase.stats.overdue} 家已到复购窗口的老客户`);
      if (testingSamples.length > 0) conclusionParts.push(`跟进 ${testingSamples.length} 批待反馈打印测试结果的样品`);
      if (overdueDeals.length > 0) conclusionParts.push(`推进 ${overdueDeals.length} 个逾期未跟商机`);
      if (overdueTodos.length > 0) conclusionParts.push(`清理 ${overdueTodos.length} 条逾期跟进待办`);
      const priorityConclusion = conclusionParts.length > 0
        ? conclusionParts.join("；")
        : "当前无高危积压事项，按计划推进重点报价与客户跟进即可。";

      const collabCount = pendingQuoteApprovals.length + suggestTakeoverThreads.length + activeSamples.filter((s) => s.status === "pending").length;
      const todayActionCount = overdueTodos.length + todayDueTodos.length + todayActiveThreads.length + suggestTakeoverThreads.length;

      // --- 2. Risk Alerts ---
      const riskAlerts: Array<{
        type: string;
        level: "danger" | "warning" | "info";
        title: string;
        message: string;
        targetView: string;
      }> = [];

      for (const qa of pendingQuoteApprovals.slice(0, 5)) {
        riskAlerts.push({
          type: "low_margin_approval",
          level: "danger",
          title: `低毛利报价待审批：${qa.quoteCode} · ${qa.company}`,
          message: qa.aiRisk,
          targetView: "quote-governance"
        });
      }
      for (const t of suggestTakeoverThreads.slice(0, 5)) {
        riskAlerts.push({
          type: "muse_takeover",
          level: "danger",
          title: `高意向邮件待接管：${t.company || t.customerEmail}`,
          message: t.aiAnalysis?.suggestTakeoverReason || `AI 评估意向 ${t.intentGrade || "A"} 级，建议业务员立即介入回复`,
          targetView: "muse-mail"
        });
      }
      for (const r of repurchase.rows.filter((x) => x.window === "overdue").slice(0, 5)) {
        riskAlerts.push({
          type: "repurchase_overdue",
          level: "warning",
          title: `复购窗口已到：${r.company}`,
          message: `已超 90 天复购周期 ${Math.abs(r.daysLeft)} 天，历史累计成交 $${r.totalAmount.toLocaleString("en-US")}`,
          targetView: "repurchase"
        });
      }
      for (const s of testingSamples.slice(0, 4)) {
        riskAlerts.push({
          type: "sample_testing",
          level: "info",
          title: `样品测试待回访：${s.customerName}`,
          message: `${s.productName}${s.color ? ` (${s.color})` : ""} · ${s.quantity} ${s.unit}，请确认客户打印测试结果`,
          targetView: "samples"
        });
      }
      for (const d of overdueDeals.slice(0, 4)) {
        riskAlerts.push({
          type: "deal_overdue",
          level: "warning",
          title: `商机逾期未跟：${d.title}`,
          message: `阶段「${d.stage}」· 金额 $${(d.amount || 0).toLocaleString("en-US")} · 计划跟进日 ${d.nextActionAt}`,
          targetView: "pipeline"
        });
      }

      // --- 3. Operating Brief Overview ---
      const activeCustomers = customers.filter((c) => c.lifecycleStatus !== "won");
      const wonCustomers = customers.filter((c) => c.lifecycleStatus === "won");
      const openDeals = deals.filter((d) => !["成交", "丢单"].includes(d.stage));
      const wonDeals = deals.filter((d) => d.stage === "成交");
      const pipelineAmount = Math.round(openDeals.reduce((s, d) => s + (Number(d.amount) || 0), 0));
      const wonAmount = Math.round(wonDeals.reduce((s, d) => s + (Number(d.amount) || 0), 0));
      const orderTotalAmount = Math.round(orders.reduce((s, o) => s + (Number(o.amount) || 0), 0));
      const monthOrderAmount = Math.round(
        orders.filter((o) => parseDateMs(o.createdAt) >= monthStartMs).reduce((s, o) => s + (Number(o.amount) || 0), 0)
      );

      const pipeline = STAGE_ORDER.map((stage) => {
        const matched = deals.filter((d) => d.stage === stage);
        return {
          stage,
          count: matched.length,
          amount: Math.round(matched.reduce((s, d) => s + (Number(d.amount) || 0), 0))
        };
      });

      // --- 4. Team Ranking (Manager view) ---
      const teamUsers = store.users.filter((u) => u.teamId === user.teamId && u.status === "active");
      const teamRanking = manager
        ? teamUsers.map((u) => {
            const uDeals = store.deals.filter((d) => d.teamId === user.teamId && !d.archivedAt && d.ownerId === u.id);
            const uWon = uDeals.filter((d) => d.stage === "成交");
            const uOrders = (store.orders || []).filter((o) => o.teamId === user.teamId && o.status !== "cancelled" && o.ownerId === u.id);
            const uCustomers = store.customers.filter((c) => c.teamId === user.teamId && c.ownerId === u.id);
            const uTodos = store.todos.filter((t) => t.teamId === user.teamId && !t.cancelledAt && t.ownerId === u.id);
            const uDone = uTodos.filter((t) => t.done).length;
            return {
              userId: u.id,
              name: u.name,
              role: u.role,
              customerCount: uCustomers.length,
              wonDealCount: uWon.length,
              wonAmount: Math.round(uWon.reduce((s, d) => s + (Number(d.amount) || 0), 0)),
              orderAmount: Math.round(uOrders.reduce((s, o) => s + (Number(o.amount) || 0), 0)),
              todoCompletionRate: uTodos.length > 0 ? Math.round((uDone / uTodos.length) * 100) : 100
            };
          }).sort((a, b) => (b.orderAmount + b.wonAmount) - (a.orderAmount + a.wonAmount))
        : [];

      res.json({
        scope: manager ? "team" : "self",
        generatedAt: now.toISOString(),
        morning: {
          priorityConclusion,
          highRiskAmount,
          collabCount,
          todayActionCount,
          suggestTakeoverCount: suggestTakeoverThreads.length,
          repurchaseOverdueCount: repurchase.stats.overdue,
          testingSamplesCount: testingSamples.length,
          overdueTodosCount: overdueTodos.length
        },
        overview: {
          customerCount: customers.length,
          activeCustomerCount: activeCustomers.length,
          wonCustomerCount: wonCustomers.length,
          leadCount: leads.length,
          openDealCount: openDeals.length,
          pipelineAmount,
          wonDealCount: wonDeals.length,
          wonAmount,
          orderCount: orders.length,
          orderTotalAmount,
          monthOrderAmount,
          activeSamplesCount: activeSamples.length,
          repurchaseOverdueCount: repurchase.stats.overdue,
          repurchaseNearCount: repurchase.stats.near
        },
        followupStats: {
          pending: pendingTodos.length,
          todayDue: todayDueTodos.length,
          overdue: overdueTodos.length,
          done: doneTodos.length
        },
        pipeline,
        teamRanking,
        riskAlerts
      });
    })
  );
}
