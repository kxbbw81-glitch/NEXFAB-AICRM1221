// === CUSTOM: Aftersales & Repurchase Window Routes (ported from AICRM-good) ===
import { randomUUID } from "node:crypto";
import type { Express, Response } from "express";
import { requireAuth } from "../auth.js";
import { asyncRoute } from "../server-core.js";
import { getStore } from "../store.js";

const DEFAULT_CYCLE_DAYS = 90;

function isSupervisor(role?: string): boolean {
  return role === "manager" || role === "admin" || role === "super_admin";
}

export interface RepurchaseRow {
  customerId: string;
  company: string;
  country: string;
  grade: string;
  contact: string;
  email: string;
  ownerId: string;
  ownerName: string;
  lastDealAt: string;
  lastDealAmount: number;
  dealCount: number;
  totalAmount: number;
  repurchaseAt: string;
  daysLeft: number;
  window: "overdue" | "near" | "upcoming";
}

function parseDateMs(raw?: string): number {
  if (!raw) return 0;
  const ms = Date.parse(raw);
  return Number.isFinite(ms) ? ms : 0;
}

export function computeRepurchaseRows(params: {
  teamId: string;
  ownerId?: string;
  cycleDays?: number;
}): { rows: RepurchaseRow[]; stats: { total: number; overdue: number; near: number; totalAmount: number } } {
  const store = getStore();
  const cycleDays = Math.max(30, Math.min(365, Math.round(params.cycleDays || DEFAULT_CYCLE_DAYS)));
  const userNameMap = new Map(store.users.map((u) => [u.id, u.name]));

  const visibleCustomers = store.customers.filter(
    (c) => c.teamId === params.teamId && (!params.ownerId || c.ownerId === params.ownerId)
  );
  const customerMap = new Map(visibleCustomers.map((c) => [c.id, c]));

  const agg = new Map<
    string,
    { lastDealMs: number; lastDealAmount: number; dealCount: number; totalAmount: number }
  >();

  const record = (customerId: string, dateMs: number, amount: number) => {
    if (!customerId || !customerMap.has(customerId)) return;
    const effectiveMs = dateMs > 0 ? dateMs : Date.now();
    const amt = Math.max(0, Number(amount) || 0);
    const cur = agg.get(customerId);
    if (cur) {
      cur.dealCount += 1;
      cur.totalAmount += amt;
      if (effectiveMs >= cur.lastDealMs) {
        cur.lastDealMs = effectiveMs;
        cur.lastDealAmount = amt;
      }
    } else {
      agg.set(customerId, {
        lastDealMs: effectiveMs,
        lastDealAmount: amt,
        dealCount: 1,
        totalAmount: amt
      });
    }
  };

  for (const deal of store.deals) {
    if (deal.teamId !== params.teamId || deal.archivedAt) continue;
    if (deal.stage !== "成交") continue;
    const ms = parseDateMs(deal.closedAt || deal.stageChangedAt || deal.expectedCloseAt);
    record(deal.customerId, ms, deal.amount);
  }

  for (const order of store.orders || []) {
    if (order.teamId !== params.teamId || order.status === "cancelled") continue;
    const ms = parseDateMs(order.completedAt || order.deliveredAt || order.shippedAt || order.confirmedAt || order.createdAt);
    record(order.customerId, ms, order.amount);
  }

  for (const c of visibleCustomers) {
    if (c.lifecycleStatus === "won" && !agg.has(c.id)) {
      const ms = parseDateMs(c.wonAt);
      record(c.id, ms, c.amount);
    }
  }

  const now = Date.now();
  const rows: RepurchaseRow[] = [...agg.entries()].map(([customerId, item]) => {
    const c = customerMap.get(customerId)!;
    const repurchaseMs = item.lastDealMs + cycleDays * 24 * 60 * 60 * 1000;
    const daysLeft = Math.ceil((repurchaseMs - now) / (24 * 60 * 60 * 1000));
    const window: RepurchaseRow["window"] = daysLeft < 0 ? "overdue" : daysLeft <= 30 ? "near" : "upcoming";
    return {
      customerId,
      company: c.company,
      country: c.country || "",
      grade: c.grade || "B",
      contact: c.contact || "",
      email: c.email || "",
      ownerId: c.ownerId || "",
      ownerName: userNameMap.get(c.ownerId) || "未分配",
      lastDealAt: new Date(item.lastDealMs).toISOString(),
      lastDealAmount: Math.round(item.lastDealAmount * 100) / 100,
      dealCount: item.dealCount,
      totalAmount: Math.round(item.totalAmount * 100) / 100,
      repurchaseAt: new Date(repurchaseMs).toISOString(),
      daysLeft,
      window
    };
  });

  rows.sort((a, b) => a.daysLeft - b.daysLeft);

  return {
    rows,
    stats: {
      total: rows.length,
      overdue: rows.filter((r) => r.window === "overdue").length,
      near: rows.filter((r) => r.window === "near").length,
      totalAmount: Math.round(rows.reduce((s, r) => s + r.totalAmount, 0) * 100) / 100
    }
  };
}

export function registerRepurchaseRoutes(app: Express): void {
  app.get(
    "/api/repurchase",
    requireAuth,
    asyncRoute(async (req, res: Response) => {
      const user = req.user!;
      const cycleDays = Number(req.query.cycleDays) || DEFAULT_CYCLE_DAYS;
      const windowFilter = String(req.query.window || "all").trim();
      const search = String(req.query.search || "").trim().toLowerCase();
      const scopeAll = isSupervisor(user.role);

      const { rows, stats } = computeRepurchaseRows({
        teamId: user.teamId,
        ownerId: scopeAll ? undefined : user.id,
        cycleDays
      });

      const filtered = rows
        .filter((r) => windowFilter === "all" || r.window === windowFilter)
        .filter((r) => {
          if (!search) return true;
          return [r.company, r.country, r.contact, r.email, r.ownerName]
            .some((v) => String(v || "").toLowerCase().includes(search));
        });

      res.json({
        items: filtered,
        stats,
        cycleDays: Math.max(30, Math.min(365, Math.round(cycleDays))),
        isSupervisor: scopeAll
      });
    })
  );

  app.post(
    "/api/repurchase/:customerId/create-todo",
    requireAuth,
    asyncRoute(async (req, res: Response) => {
      const user = req.user!;
      const store = getStore();
      const customerId = String(req.params.customerId || "");
      const customer = store.customers.find((c) => c.id === customerId && c.teamId === user.teamId);
      if (!customer) {
        res.status(404).json({ error: "客户不存在" });
        return;
      }
      const tomorrow = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
      const todo = {
        id: `todo_${randomUUID().slice(0, 10)}`,
        title: `复购回访：${customer.company}（核对3D耗材库存与补单需求）`,
        type: "customer" as const,
        priority: "high" as const,
        status: "pending" as const,
        dueAt: tomorrow,
        ownerId: customer.ownerId || user.id,
        teamId: user.teamId,
        related: customer.company,
        done: false,
        impactAmount: Number(customer.amount) || 0,
        customerId: customer.id,
        createdAt: new Date().toISOString()
      };
      store.todos.unshift(todo);
      await store.persist();
      res.status(201).json({ todo });
    })
  );
}
