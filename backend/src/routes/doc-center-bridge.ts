// === CUSTOM: Document Center (09 单证中心) <-> Acquisition / Muse Mail / Quick Quote Linkage ===
import { randomUUID } from "node:crypto";
import type { Express, Request, Response } from "express";
import { requireAuth } from "../auth.js";
import { getMuseMailRepository } from "../mysql-store/muse-mail.js";
import { asyncRoute } from "../server-core.js";
import { getStore } from "../store.js";
import type { TradeDocument } from "../types.js";
import { saveBufferToArchive } from "./archive-vault.js";

export type CoreDocType = "QUOTATION" | "PI" | "CONTRACT" | "CI" | "PL";

const DOC_TYPE_RULES: Array<{ type: CoreDocType; label: string; regex: RegExp }> = [
  { type: "PL", label: "装箱单 PL", regex: /\bpacking\s*list\b|\bp\/l\b|\bpl\b|装箱单|箱单|箱规明细/i },
  { type: "PI", label: "形式发票 PI", regex: /\bproforma\s*invoice\b|\bproforma\b|\bformal\s*pi\b|\bpi\b|形式发票/i },
  { type: "CI", label: "商业发票 CI", regex: /\bcommercial\s*invoice\b|\bcustoms\s*invoice\b|\bci\b|商业发票/i },
  { type: "CONTRACT", label: "销售合同 SC", regex: /\bsales\s*contract\b|\bformal\s*contract\b|销售合同|正式合同/i },
  { type: "QUOTATION", label: "报价单 QT", regex: /\bformal\s*quote\b|\bquotation\b|\bquote\s*sheet\b|\bprice\s*list\b|正式报价单|报价单/i }
];

function detectDocTypes(text: string): CoreDocType[] {
  const found: CoreDocType[] = [];
  for (const r of DOC_TYPE_RULES) {
    if (r.regex.test(text)) found.push(r.type);
  }
  return found;
}

function docPrefix(type: CoreDocType): string {
  switch (type) {
    case "QUOTATION": return "QT";
    case "PI": return "PI";
    case "CONTRACT": return "SC";
    case "CI": return "CI";
    case "PL": return "PL";
  }
}

function docTitle(type: CoreDocType, company: string): string {
  const map: Record<CoreDocType, string> = {
    QUOTATION: "Quotation",
    PI: "Proforma Invoice",
    CONTRACT: "Sales Contract",
    CI: "Commercial Invoice",
    PL: "Packing List"
  };
  return `${map[type]} - ${company || "Customer"}`;
}

export function registerDocCenterBridgeRoutes(app: Express) {
  app.get("/api/documents/doc-triggers", requireAuth, asyncRoute(async (req: Request, res: Response) => {
    const store = getStore();
    const user = store.users.find((u) => u.id === req.user!.id);
    if (!user) { res.status(404).json({ ok: false, message: "账号不存在" }); return; }

    const isSupervisor = ["manager", "admin", "super_admin"].includes(user.role);
    const isSuper = user.role === "super_admin";
    const effectiveTeam = user.teamId && user.teamId !== "all" ? user.teamId : (store.users[0]?.teamId || "team_export");
    const museRepo = getMuseMailRepository();
    const allThreads = await museRepo.listThreads(isSuper ? "all" : effectiveTeam);
    const visibleThreads = allThreads.filter((t) => {
      if (isSupervisor) return true;
      if (t.ownerId === user.id) return true;
      const myBoxes = [user.email, user.outboundEmail, user.smtpUser, user.imapUser]
        .map((x) => (x || "").trim().toLowerCase())
        .filter(Boolean);
      return myBoxes.includes((t.mailbox || "").toLowerCase());
    });

    const visibleQuotes = store.quickQuoteRecords.filter((q) => isSuper || q.teamId === effectiveTeam);
    const visibleDocs = store.tradeDocuments.filter((d) => isSuper || d.teamId === effectiveTeam);

    const triggers: Array<{
      threadId: string;
      customerEmail: string;
      customerName: string;
      company: string;
      country: string;
      mailbox: string;
      lastMessageAt: string;
      subjectLatest: string;
      requestedDocTypes: CoreDocType[];
      primaryDocType: CoreDocType;
      evidenceSnippet: string;
      matchedQuote: {
        id: string;
        quoteNo: string;
        orderType: string;
        countryName: string;
        totalUsd: number;
        itemsCount: number;
        createdAt: string;
      } | null;
      existingDocsCount: number;
    }> = [];

    for (const t of visibleThreads.slice(0, 60)) {
      const hay = `${t.subjectLatest || ""} ${t.snippetLatest || ""} ${(t.aiAnalysis?.summary || "")} ${(t.aiAnalysis?.customerNeeds || []).join(" ")} ${(t.aiAnalysis?.nextActions || []).join(" ")}`;
      let requested = detectDocTypes(hay);
      let evidence = (t.snippetLatest || t.subjectLatest || "").trim();

      if (!requested.length) {
        const msgs = await museRepo.listMessagesByThread(t.id);
        const recentInbound = [...msgs].reverse().filter((m) => m.direction === "inbound").slice(0, 3);
        for (const m of recentInbound) {
          const hit = detectDocTypes(`${m.subject || ""} ${m.bodyText || ""}`);
          if (hit.length) {
            requested = hit;
            evidence = (m.bodyText || m.subject || "").replace(/\s+/g, " ").trim().slice(0, 160);
            break;
          }
        }
      }

      if (!requested.length) continue;

      const emailLower = (t.customerEmail || "").trim().toLowerCase();
      const compLower = (t.company || "").trim().toLowerCase();
      const matchedQuote = visibleQuotes
        .filter((q) => {
          const qe = (q.email || "").trim().toLowerCase();
          const qc = (q.company || "").trim().toLowerCase();
          return (emailLower && qe === emailLower) || (compLower && qc && (qc === compLower || qc.includes(compLower) || compLower.includes(qc)));
        })
        .sort((a, b) => (b.createdAt || "").localeCompare(a.createdAt || ""))[0] || null;

      const existingDocsCount = visibleDocs.filter((d) => {
        const buyer = `${d.buyer || ""} ${d.title || ""}`.toLowerCase();
        return (compLower && buyer.includes(compLower)) || (emailLower && buyer.includes(emailLower));
      }).length;

      triggers.push({
        threadId: t.id,
        customerEmail: t.customerEmail,
        customerName: t.customerName || "",
        company: t.company || t.customerEmail,
        country: t.country || matchedQuote?.countryName || "",
        mailbox: t.mailbox || "",
        lastMessageAt: t.lastMessageAt || t.createdAt,
        subjectLatest: t.subjectLatest || "",
        requestedDocTypes: requested,
        primaryDocType: requested[0],
        evidenceSnippet: evidence.slice(0, 160),
        matchedQuote: matchedQuote ? {
          id: matchedQuote.id,
          quoteNo: (matchedQuote as unknown as { quoteCode?: string }).quoteCode || matchedQuote.id,
          orderType: matchedQuote.orderType || "BULK",
          countryName: matchedQuote.countryName || "",
          totalUsd: Number((matchedQuote as unknown as { grandTotalUsd?: number; totalUsd?: number }).grandTotalUsd ?? (matchedQuote as unknown as { totalUsd?: number }).totalUsd ?? 0),
          itemsCount: (matchedQuote.items || []).length,
          createdAt: matchedQuote.createdAt || ""
        } : null,
        existingDocsCount
      });
    }

    triggers.sort((a, b) => (b.lastMessageAt || "").localeCompare(a.lastMessageAt || ""));
    res.json({ ok: true, triggers });
  }));

  app.post("/api/documents/from-trigger", requireAuth, asyncRoute(async (req: Request, res: Response) => {
    const store = getStore();
    const user = store.users.find((u) => u.id === req.user!.id);
    if (!user) { res.status(404).json({ ok: false, message: "账号不存在" }); return; }

    const rawType = String(req.body?.docType || "PL").trim().toUpperCase();
    const docType: CoreDocType = (["QUOTATION", "PI", "CONTRACT", "CI", "PL"] as const).includes(rawType as CoreDocType)
      ? (rawType as CoreDocType)
      : "PL";
    const threadId = String(req.body?.threadId || "").trim();
    const quoteId = String(req.body?.quoteId || "").trim();

    const effectiveTeam = user.teamId && user.teamId !== "all" ? user.teamId : (store.users[0]?.teamId || "team_export");
    const museRepo = getMuseMailRepository();
    const thread = threadId ? await museRepo.getThreadById(threadId) : null;
    const quote = quoteId
      ? store.quickQuoteRecords.find((q) => q.id === quoteId) || null
      : (thread
        ? store.quickQuoteRecords.find((q) =>
          (thread.customerEmail && (q.email || "").toLowerCase() === thread.customerEmail.toLowerCase()) ||
          (thread.company && (q.company || "").toLowerCase() === thread.company.toLowerCase())
        ) || null
        : null);

    const company = String(req.body?.company || quote?.company || thread?.company || "Customer").trim();
    const contact = String(req.body?.customerName || quote?.contact || thread?.customerName || "").trim();
    const email = String(req.body?.customerEmail || quote?.email || thread?.customerEmail || "").trim();
    const country = String(req.body?.country || quote?.countryName || thread?.country || "").trim();

    const rawItems = quote?.items || [];
    const filteredItems = docType === "PL"
      ? rawItems.filter((it) => {
        const rec = it as unknown as { kind?: string; itemType?: string; sku?: string; name?: string };
        return rec.kind !== "shipping_cost" && rec.itemType !== "shipping_cost" && !/shipping|freight|运费/i.test(`${rec.sku || ""} ${rec.name || ""}`);
      })
      : rawItems;

    const docItems: TradeDocument["items"] = filteredItems.length
      ? filteredItems.map((it, idx) => {
        const rec = it as unknown as { unitUsd?: number; unitPriceUsd?: number; priceUsd?: number; weightKg?: number; sku?: string };
        const qty = Math.max(1, Number(it.qty || 1));
        const unitPrice = docType === "PL" ? 0 : Number(rec.unitUsd ?? rec.unitPriceUsd ?? rec.priceUsd ?? 0);
        const weightKg = Number((Number(rec.weightKg || 1.25) * qty).toFixed(1));
        const packageCount = Math.max(1, Math.ceil(qty / 12));
        return {
          id: `item_${randomUUID().slice(0, 8)}_${idx}`,
          lineType: "product",
          product: `${it.enName || it.name || "3D Printing Filament"} 1.75mm 1kg Spool`,
          model: rec.sku || it.enName || it.name || "PLA+",
          hsCode: "3916909000",
          quantity: qty,
          unit: "Spools",
          unitPrice,
          originCountry: "China",
          weightKg,
          packageCount
        };
      })
      : [{
        id: `item_${randomUUID().slice(0, 8)}_0`,
        lineType: "product",
        product: "3D Printing Filament PLA+ 1.75mm 1kg Spool",
        model: "PLA-PLUS-1KG",
        hsCode: "3916909000",
        quantity: 100,
        unit: "Spools",
        unitPrice: docType === "PL" ? 0 : 6.2,
        originCountry: "China",
        weightKg: 125.0,
        packageCount: 9
      }];

    const now = new Date().toISOString();
    const dateTag = now.slice(0, 10).replace(/-/g, "");
    const number = `${docPrefix(docType)}-${dateTag}-${randomUUID().slice(0, 4).toUpperCase()}`;
    const validUntil = new Date(Date.now() + 7 * 86400_000).toISOString().slice(0, 10);

    const quoteCode = quote ? ((quote as unknown as { quoteCode?: string }).quoteCode || quote.id) : "";
    const newDoc: TradeDocument = {
      id: `doc_${randomUUID().slice(0, 10)}`,
      customerId: thread?.customerId || quote?.customerId || "",
      dealId: "",
      revision: 1,
      type: docType,
      title: docTitle(docType, company),
      number,
      issueDate: now.slice(0, 10),
      buyer: company,
      buyerAddress: country || "",
      buyerContact: [contact, email].filter(Boolean).join(" / "),
      seller: "Zhongshan Zhurong Intelligent Technology Co., Ltd (NexFab 3D Printing Materials)",
      sellerAddress: "Room 419-1, Block H, No. 7-1 Xiaoyang Road, Tanzhou Town, Zhongshan, Guangdong, China",
      currency: "USD",
      incoterm: "DDP / FOB Shenzhen",
      paymentTerm: "T/T 30% Deposit, 70% Balance before Shipment",
      shippingMethod: "Air / Sea Express",
      portLoading: "Shenzhen, China",
      portDischarge: country || "Destination Port",
      validityDate: validUntil,
      bankInfo: "",
      notes: quoteCode ? `Linked Quick Quote: ${quoteCode}` : (thread ? `Linked Customer Email: ${thread.customerEmail}` : ""),
      language: "EN",
      templateStyle: "executive",
      status: "draft",
      audits: [],
      sendRecords: [],
      ownerId: user.id,
      teamId: effectiveTeam,
      updatedAt: now,
      items: docItems
    };

    store.tradeDocuments.unshift(newDoc);
    await store.persist().catch(() => undefined);

    // 自动永久归档一份到 01_单证归档/{类型}/{YYYY-MM}/
    const subFolderMap: Record<CoreDocType, string> = {
      QUOTATION: "QT_报价单",
      PI: "PI_形式发票",
      CONTRACT: "SC_销售合同",
      CI: "CI_商业发票",
      PL: "PL_装箱单"
    };
    const rowsHtml = newDoc.items.map((it, i) => `<tr><td>${i + 1}</td><td>${it.product}</td><td>${it.model}</td><td>${it.quantity} ${it.unit}</td><td>${docType === "PL" ? "-" : `$${it.unitPrice.toFixed(2)}`}</td><td>${it.weightKg}kg</td><td>${it.packageCount}</td></tr>`).join("");
    const snap = `<!doctype html><html><head><meta charset="utf-8"><title>${newDoc.number}</title><style>body{font-family:Arial,sans-serif;padding:24px;}table{width:100%;border-collapse:collapse;}th,td{border:1px solid #94a3b8;padding:6px;}</style></head><body><h2>${newDoc.title} (${newDoc.number})</h2><p>Buyer: ${newDoc.buyer} | Date: ${newDoc.issueDate}</p><table><thead><tr><th>#</th><th>Product</th><th>Model</th><th>Qty</th><th>Price</th><th>Weight</th><th>Pkgs</th></tr></thead><tbody>${rowsHtml}</tbody></table></body></html>`;
    const archived = await saveBufferToArchive({
      category: "documents",
      subFolder: subFolderMap[docType],
      entityName: company,
      refNo: newDoc.number,
      originalName: `${newDoc.number}_${company}.html`,
      mimeType: "text/html; charset=utf-8",
      buffer: Buffer.from(snap, "utf8"),
      notes: `邮件触发自动出单并归档 (${docType})`,
      user
    }).catch(() => null);

    res.json({ ok: true, document: newDoc, linkedQuoteNo: quoteCode, archivePath: archived?.relativePath || "" });
  }));
}
