// === CUSTOM: Samples Lifecycle Routes (ported from AICRM-good) ===
import { randomUUID } from "node:crypto";
import type { Express, Response } from "express";
import { requireAuth } from "../auth.js";
import { getSamplesRepository } from "../mysql-store/samples.js";
import { asyncRoute } from "../server-core.js";
import { getStore } from "../store.js";
import type { SampleRecord, SampleStatus } from "../types/samples.js";

const VALID_STATUSES: SampleStatus[] = [
  "pending",
  "approved",
  "sent",
  "in_transit",
  "delivered",
  "testing",
  "confirmed",
  "rejected"
];

function isSupervisor(role?: string): boolean {
  return role === "manager" || role === "admin" || role === "super_admin";
}

function generateSampleNo(): string {
  const now = new Date();
  const yy = String(now.getFullYear()).slice(-2);
  const mm = String(now.getMonth() + 1).padStart(2, "0");
  const rand = Math.floor(1000 + Math.random() * 9000);
  return `NF-SMP-${yy}${mm}-${rand}`;
}

export function registerSamplesRoutes(app: Express): void {
  app.get(
    "/api/samples",
    requireAuth,
    asyncRoute(async (req, res: Response) => {
      const user = req.user!;
      const repo = getSamplesRepository();
      const status = String(req.query.status || "all").trim();
      const search = String(req.query.search || "").trim();
      const customerId = String(req.query.customerId || "").trim();
      const scopeAll = isSupervisor(user.role);
      const ownerFilter = scopeAll ? undefined : user.id;

      const [items, allForStats] = await Promise.all([
        repo.list({ teamId: user.teamId, ownerId: ownerFilter, status, customerId, search }),
        repo.list({ teamId: user.teamId, ownerId: ownerFilter })
      ]);

      const confirmed = allForStats.filter((s) => s.status === "confirmed").length;
      const rejected = allForStats.filter((s) => s.status === "rejected").length;
      const concluded = confirmed + rejected;
      const passRate = concluded > 0 ? Math.round((confirmed / concluded) * 100) : 0;

      const stats = {
        total: allForStats.length,
        pending: allForStats.filter((s) => s.status === "pending" || s.status === "approved").length,
        inTransit: allForStats.filter((s) => s.status === "sent" || s.status === "in_transit").length,
        testing: allForStats.filter((s) => s.status === "delivered" || s.status === "testing").length,
        confirmed,
        rejected,
        passRate
      };

      res.json({ items, stats, isSupervisor: scopeAll });
    })
  );

  app.post(
    "/api/samples",
    requireAuth,
    asyncRoute(async (req, res: Response) => {
      const user = req.user!;
      const body = req.body || {};
      const productName = String(body.productName || "").trim();
      if (!productName) {
        res.status(400).json({ error: "请填写样品产品名称 / 材质规格" });
        return;
      }

      const store = getStore();
      const customerId = String(body.customerId || "").trim();
      const customer = customerId ? store.customers.find((c) => c.id === customerId) : undefined;
      const customerName = String(body.customerName || customer?.company || "").trim();
      if (!customerName) {
        res.status(400).json({ error: "请选择关联客户或填写客户名称" });
        return;
      }

      const rawStatus = String(body.status || "pending").trim() as SampleStatus;
      const status: SampleStatus = VALID_STATUSES.includes(rawStatus) ? rawStatus : "pending";
      const now = new Date().toISOString();

      const record: SampleRecord = {
        id: `smp_${randomUUID().slice(0, 12)}`,
        sampleNo: generateSampleNo(),
        teamId: user.teamId,
        ownerId: user.id,
        ownerName: user.name,
        customerId: customer?.id || customerId,
        customerName,
        country: String(body.country || customer?.country || "").trim(),
        dealId: String(body.dealId || "").trim(),
        productName,
        sku: String(body.sku || "").trim(),
        color: String(body.color || "").trim(),
        quantity: Math.max(1, Number(body.quantity) || 1),
        unit: String(body.unit || "Roll").trim() || "Roll",
        status,
        shippingMethod: String(body.shippingMethod || "").trim(),
        trackingNo: String(body.trackingNo || "").trim(),
        sentAt: (status === "sent" || status === "in_transit") ? now : "",
        deliveredAt: status === "delivered" ? now : "",
        testResult: String(body.testResult || "").trim(),
        notes: String(body.notes || "").trim(),
        createdAt: now,
        updatedAt: now
      };

      const saved = await getSamplesRepository().create(record);
      res.status(201).json({ item: saved });
    })
  );

  app.patch(
    "/api/samples/:id",
    requireAuth,
    asyncRoute(async (req, res: Response) => {
      const user = req.user!;
      const repo = getSamplesRepository();
      const existing = await repo.getById(String(req.params.id || ""));
      if (!existing || existing.teamId !== user.teamId) {
        res.status(404).json({ error: "样品记录不存在" });
        return;
      }
      if (!isSupervisor(user.role) && existing.ownerId !== user.id) {
        res.status(403).json({ error: "无权修改他人的样品记录" });
        return;
      }

      const body = req.body || {};
      const nextStatus = body.status !== undefined
        ? (VALID_STATUSES.includes(body.status) ? (body.status as SampleStatus) : existing.status)
        : existing.status;

      const now = new Date().toISOString();
      let sentAt = existing.sentAt;
      let deliveredAt = existing.deliveredAt;
      if ((nextStatus === "sent" || nextStatus === "in_transit") && !sentAt) sentAt = now;
      if ((nextStatus === "delivered" || nextStatus === "testing" || nextStatus === "confirmed") && !deliveredAt) deliveredAt = now;

      const updated: SampleRecord = {
        ...existing,
        productName: body.productName !== undefined ? String(body.productName).trim() || existing.productName : existing.productName,
        sku: body.sku !== undefined ? String(body.sku).trim() : existing.sku,
        color: body.color !== undefined ? String(body.color).trim() : existing.color,
        quantity: body.quantity !== undefined ? Math.max(1, Number(body.quantity) || 1) : existing.quantity,
        unit: body.unit !== undefined ? String(body.unit).trim() || "Roll" : existing.unit,
        status: nextStatus,
        shippingMethod: body.shippingMethod !== undefined ? String(body.shippingMethod).trim() : existing.shippingMethod,
        trackingNo: body.trackingNo !== undefined ? String(body.trackingNo).trim() : existing.trackingNo,
        sentAt,
        deliveredAt,
        testResult: body.testResult !== undefined ? String(body.testResult).trim() : existing.testResult,
        notes: body.notes !== undefined ? String(body.notes).trim() : existing.notes,
        updatedAt: now
      };

      const saved = await repo.update(updated);
      res.json({ item: saved });
    })
  );

  app.delete(
    "/api/samples/:id",
    requireAuth,
    asyncRoute(async (req, res: Response) => {
      const user = req.user!;
      const repo = getSamplesRepository();
      const existing = await repo.getById(String(req.params.id || ""));
      if (!existing || existing.teamId !== user.teamId) {
        res.status(404).json({ error: "样品记录不存在" });
        return;
      }
      if (!isSupervisor(user.role) && existing.ownerId !== user.id) {
        res.status(403).json({ error: "无权删除他人的样品记录" });
        return;
      }
      await repo.remove(existing.id);
      res.json({ ok: true });
    })
  );
}
