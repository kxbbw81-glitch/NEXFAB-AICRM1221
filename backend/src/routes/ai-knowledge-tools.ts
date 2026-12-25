// === CUSTOM: AI Product/TDS Structured Extractor + 3D Filament Glossary + Multilingual Pitch Generator ===
import { randomUUID } from "node:crypto";
import express, { type Express, type Request, type Response } from "express";
import { callAiModelResilient, extractJsonObject } from "../ai-model-runtime.js";
import { requireAuth } from "../auth.js";
import { readJsonSetting, writeJsonSetting } from "../json-settings.js";
import { asyncRoute } from "../server-core.js";
import { getStore } from "../store.js";
import type { AiModelConfig, Product } from "../types.js";

const GLOSSARY_KEY = "custom_3d_filament_glossary_v1";

export interface GlossaryEntry {
  id: string;
  zh: string;
  en: string;
  de?: string;
  es?: string;
  category: "材质与型号" | "物性与打印" | "包装与质检" | "贸易与条款";
  note?: string;
  isBuiltin?: boolean;
}

export const DEFAULT_GLOSSARY: GlossaryEntry[] = [
  { id: "gl_1", zh: "3D打印耗材线盘", en: "3D Printing Filament Spool", de: "3D-Druck-Filamentrolle", es: "Bobina de filamento 3D", category: "材质与型号", note: "通用称呼用 Spool，不用 Roll", isBuiltin: true },
  { id: "gl_2", zh: "高温碳纤尼龙 (PAHT-CF)", en: "High-Temp Carbon Fiber Nylon (PAHT-CF)", de: "Hochtemperatur-Carbonfaser-Nylon (PAHT-CF)", es: "Nylon con fibra de carbono de alta temperatura (PAHT-CF)", category: "材质与型号", isBuiltin: true },
  { id: "gl_3", zh: "线径公差 ±0.02mm", en: "Dimensional Tolerance ±0.02mm (Laser-Measured)", de: "Durchmessertoleranz ±0.02 mm", es: "Tolerancia dimensional ±0.02mm", category: "物性与打印", isBuiltin: true },
  { id: "gl_4", zh: "热变形温度 (HDT)", en: "Heat Deflection Temperature (HDT)", de: "Wärmeformbeständigkeit (HDT)", es: "Temperatura de deflexión térmica (HDT)", category: "物性与打印", isBuiltin: true },
  { id: "gl_5", zh: "拉伸强度", en: "Tensile Strength (XY / Z)", de: "Zugfestigkeit", es: "Resistencia a la tracción", category: "物性与打印", isBuiltin: true },
  { id: "gl_6", zh: "层间结合力", en: "Interlayer Adhesion", de: "Schichthaftung", es: "Adhesión entre capas", category: "物性与打印", isBuiltin: true },
  { id: "gl_7", zh: "翘边 / 收缩率低", en: "Low Warping / Low Shrinkage", de: "Geringer Verzug", es: "Bajo alabeo / baja contracción", category: "物性与打印", isBuiltin: true },
  { id: "gl_8", zh: "不堵头 / 走丝顺畅", en: "Clog-Free / Smooth Feeding", de: "Verstopfungsfrei", es: "Sin atascos / alimentación fluida", category: "物性与打印", isBuiltin: true },
  { id: "gl_9", zh: "烘干条件 / 退火处理", en: "Drying Condition / Annealing", de: "Trocknung / Tempern", es: "Secado / Recocido", category: "物性与打印", isBuiltin: true },
  { id: "gl_10", zh: "整齐排线", en: "Neat Winding / Tangle-Free Spooling", de: "Saubere Wicklung", es: "Bobinado ordenado sin enredos", category: "包装与质检", isBuiltin: true },
  { id: "gl_11", zh: "真空铝箔防潮袋+干燥剂", en: "Vacuum-Sealed Foil Bag with Desiccant", de: "Vakuumversiegelter Alubeutel mit Trockenmittel", es: "Bolsa de aluminio al vacío con desecante", category: "包装与质检", isBuiltin: true },
  { id: "gl_12", zh: "免费样品（最多5卷，运费到付）", en: "Up to 5 Free Sample Spools (Freight Collect / Prepaid Courier)", de: "Bis zu 5 kostenlose Musterrollen (Fracht unfrei)", es: "Hasta 5 bobinas de muestra gratis (flete a cargo del comprador)", category: "贸易与条款", isBuiltin: true },
  { id: "gl_13", zh: "报价有效期7天", en: "Quotation Valid for 7 Days", de: "Angebot 7 Tage gültig", es: "Cotización válida por 7 días", category: "贸易与条款", isBuiltin: true },
  { id: "gl_14", zh: "电汇 T/T 30%定金", en: "T/T 30% Deposit, 70% Balance before Shipment", de: "T/T 30% Anzahlung, 70% vor Versand", es: "T/T 30% anticipo, 70% antes del envío", category: "贸易与条款", isBuiltin: true },
  { id: "gl_15", zh: "双清包税门到门 (DDP)", en: "DDP (Delivered Duty Paid, Door-to-Door)", de: "DDP (Geliefert verzollt bis Tür)", es: "DDP (Entregado derechos pagados puerta a puerta)", category: "贸易与条款", isBuiltin: true }
];

export async function getGlossaryEntries(): Promise<GlossaryEntry[]> {
  const stored = await readJsonSetting<GlossaryEntry[] | null>(GLOSSARY_KEY, null);
  if (Array.isArray(stored) && stored.length > 0) return stored;
  await writeJsonSetting(GLOSSARY_KEY, DEFAULT_GLOSSARY).catch(() => undefined);
  return DEFAULT_GLOSSARY;
}

function pickAiConfig(teamId?: string): AiModelConfig | null {
  const store = getStore();
  const list = store.aiModelConfigs.filter(
    (c) => c.enabled && c.apiKey && c.baseUrl && c.model && (!teamId || c.teamId === teamId || c.teamId === "all")
  );
  return list.find((c) => c.useEmailDraft) || list[0] || null;
}

export interface ParsedProductCandidate {
  sku: string;
  nameZh: string;
  nameEn: string;
  category: string;
  costRmb: number;
  moq: number;
  diameter: string;
  spoolWeight: string;
  nozzleTemp: string;
  bedTemp: string;
  hdt: string;
  tensileStrength: string;
  certifications: string;
  hsCode: string;
  notes: string;
}

function heuristicParseText(rawText: string, supplierCode: string): ParsedProductCandidate[] {
  const lines = rawText.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const out: ParsedProductCandidate[] = [];
  const seen = new Set<string>();

  for (const line of lines) {
    const parts = line.split(/[\t,|，]+/).map((s) => s.trim()).filter(Boolean);
    const matMatch = line.match(/\b(PAHT-CF|PA12-CF|PA6-CF|PPA-CF\d*|PET-CF|PETG-CF|PETG-GF|PLA-CF|PLA\+|PLA|PETG|ABS-GF|ABS|ASA|TPU\s*\d*A?|PC|PEEK|PEI)\b/i);
    if (!matMatch && parts.length < 2) continue;

    const mat = matMatch ? matMatch[1].toUpperCase().replace(/\s+/g, "") : parts[0].slice(0, 24);
    if (seen.has(mat) && parts.length < 3) continue;
    seen.add(mat);

    const priceMatch = line.match(/(?:¥|RMB|CNY)?\s*(\d{2,4}(?:\.\d{1,2})?)\s*(?:元|RMB|CNY|\/kg|\/卷)?/i);
    const costRmb = priceMatch ? Number(priceMatch[1]) : 0;
    const nozzleM = line.match(/(?:nozzle|喷嘴)[^0-9]{0,12}(\d{3}\s*[-~–]\s*\d{3})/i);
    const bedM = line.match(/(?:bed|热床)[^0-9]{0,12}(\d{2,3}\s*[-~–]\s*\d{2,3})/i);
    const hdtM = line.match(/(?:hdt|热变形)[^0-9]{0,14}(\d{2,3}(?:\.\d+)?)/i);
    const tsM = line.match(/(?:tensile|拉伸)[^0-9]{0,14}(\d{2,3}(?:\.\d+)?)/i);
    const certs: string[] = [];
    if (/rohs/i.test(line)) certs.push("RoHS");
    if (/reach/i.test(line)) certs.push("REACH");
    if (/msds|sds/i.test(line)) certs.push("MSDS");
    if (/\bce\b/i.test(line)) certs.push("CE");

    const isSpec = /(PA|CF|GF|ASA|PC|PEEK|PEI|TPU|PPA)/i.test(mat);
    const skuPrefix = supplierCode ? `${supplierCode.toUpperCase()}-` : "NF-";
    out.push({
      sku: `${skuPrefix}${mat.replace(/[^A-Z0-9-]/g, "")}-175-1KG`,
      nameZh: `${mat} 3D打印耗材`,
      nameEn: `${mat} 3D Printing Filament 1.75mm 1kg`,
      category: isSpec ? "工程/特种耗材" : "常规基础耗材",
      costRmb: costRmb > 5 && costRmb < 2000 ? costRmb : 0,
      moq: isSpec ? 50 : 100,
      diameter: /2\.85/.test(line) ? "2.85mm" : "1.75mm",
      spoolWeight: /2\.5kg|5kg|500g/i.test(line) ? (line.match(/2\.5kg|5kg|500g/i)?.[0] || "1kg") : "1kg",
      nozzleTemp: nozzleM ? `${nozzleM[1]}°C` : "",
      bedTemp: bedM ? `${bedM[1]}°C` : "",
      hdt: hdtM ? `${hdtM[1]}°C` : "",
      tensileStrength: tsM ? `${tsM[1]} MPa` : "",
      certifications: certs.length ? certs.join(" / ") : "RoHS / REACH / MSDS",
      hsCode: /PA\d|PAHT|NYLON/i.test(mat) ? "3916901000" : "3916909000",
      notes: line.slice(0, 120)
    });
    if (out.length >= 25) break;
  }
  return out;
}

export function registerAiKnowledgeToolsRoutes(app: Express) {
  // 1. 专业术语表 CRUD
  app.get("/api/ai-tools/glossary", requireAuth, asyncRoute(async (_req: Request, res: Response) => {
    const items = await getGlossaryEntries();
    res.json({ ok: true, items });
  }));

  app.post("/api/ai-tools/glossary", requireAuth, asyncRoute(async (req: Request, res: Response) => {
    const zh = String(req.body?.zh || "").trim();
    const en = String(req.body?.en || "").trim();
    if (!zh || !en) {
      res.status(400).json({ ok: false, message: "请填写中文术语与标准英文译法" });
      return;
    }
    const items = await getGlossaryEntries();
    const entry: GlossaryEntry = {
      id: `gl_${randomUUID().slice(0, 8)}`,
      zh,
      en,
      de: String(req.body?.de || "").trim() || undefined,
      es: String(req.body?.es || "").trim() || undefined,
      category: (["材质与型号", "物性与打印", "包装与质检", "贸易与条款"].includes(req.body?.category)
        ? req.body.category
        : "材质与型号") as GlossaryEntry["category"],
      note: String(req.body?.note || "").trim() || undefined,
      isBuiltin: false
    };
    const next = [entry, ...items];
    await writeJsonSetting(GLOSSARY_KEY, next);
    res.json({ ok: true, entry, items: next });
  }));

  app.delete("/api/ai-tools/glossary/:id", requireAuth, asyncRoute(async (req: Request, res: Response) => {
    const id = String(req.params.id || "").trim();
    const items = await getGlossaryEntries();
    const next = items.filter((x) => x.id !== id);
    await writeJsonSetting(GLOSSARY_KEY, next);
    res.json({ ok: true, items: next });
  }));

  // 2. AI 解析供应商报价表 / TDS PDF 文本为结构化产品参数
  app.post("/api/ai-tools/parse-product-doc", requireAuth, express.json({ limit: "15mb" }), asyncRoute(async (req: Request, res: Response) => {
    const store = getStore();
    const user = store.users.find((u) => u.id === req.user!.id);
    if (!user) { res.status(404).json({ ok: false, message: "账号不存在" }); return; }

    const supplierCode = String(req.body?.supplierCode || "").trim().toUpperCase();
    const fileName = String(req.body?.fileName || "").trim();
    let rawText = String(req.body?.rawText || "").trim();
    const contentBase64 = String(req.body?.contentBase64 || "").trim();

    if (!rawText && contentBase64) {
      const b64 = contentBase64.includes(",") ? contentBase64.split(",").pop() || "" : contentBase64;
      const buf = Buffer.from(b64, "base64");
      const ext = fileName.toLowerCase().split(".").pop() || "";
      if (["txt", "csv", "tsv", "md", "json"].includes(ext)) {
        rawText = buf.toString("utf8");
      } else {
        // 提取二进制 PDF/Excel 中的可读文本片段（供 AI 抽取）
        rawText = buf
          .toString("latin1")
          .replace(/[^\x20-\x7E\r\n]+/g, " ")
          .replace(/\s{3,}/g, "\n")
          .slice(0, 14_000);
      }
    }

    if (!rawText.trim()) {
      res.status(400).json({ ok: false, message: "请粘贴供应商报价/TDS 文本或上传 CSV/TXT/PDF 文件" });
      return;
    }

    const fallbackItems = heuristicParseText(rawText, supplierCode);
    const aiConfig = pickAiConfig(user.teamId);
    if (!aiConfig) {
      res.json({
        ok: true,
        engine: "heuristic-parser",
        items: fallbackItems,
        tip: fallbackItems.length ? `本地规则引擎已提取 ${fallbackItems.length} 条产品结构化参数，请核对后一键入库。` : "未识别到标准型号行，请检查文本格式（如：PAHT-CF | 145元 | 喷嘴280-300℃ | HDT 185℃）。"
      });
      return;
    }

    try {
      const prompt = `你是 NexFab 3D 打印耗材产品资料结构化提取助手。请从下方供应商报价表或 TDS 技术参数文档中提取所有产品条目，严格输出 JSON 对象（不要 markdown 代码块）：
{
  "items": [
    {
      "sku": "建议SKU编码（如 ${supplierCode || "NF"}-PAHTCF-175-1KG）",
      "nameZh": "中文型号名",
      "nameEn": "标准英文型号名",
      "category": "工程/特种耗材 或 常规基础耗材 或 打印机耗材芯片",
      "costRmb": 数字(含税采购价RMB，未知填0),
      "moq": 数字(最小起订量，未知填50),
      "diameter": "1.75mm 或 2.85mm",
      "spoolWeight": "1kg 等",
      "nozzleTemp": "如 280-300°C，未知留空",
      "bedTemp": "如 80-100°C，未知留空",
      "hdt": "热变形温度，未知留空",
      "tensileStrength": "拉伸强度，未知留空",
      "certifications": "已明确提及的认证（如 RoHS / REACH / MSDS），严禁编造未出现的认证",
      "hsCode": "如 3916909000",
      "notes": "其他核心参数/卖点摘要"
    }
  ]
}

【待提取资料原文（文件：${fileName || "粘贴文本"}，供应商编码：${supplierCode || "未指定"}）】
${rawText.slice(0, 10_000)}`;

      const aiRes = await callAiModelResilient(aiConfig, prompt, 15_000, 45_000, 2200);
      const parsed = extractJsonObject(aiRes.content) as { items?: ParsedProductCandidate[] } | null;
      const aiItems = Array.isArray(parsed?.items) ? parsed!.items : [];
      const finalItems = aiItems.length ? aiItems : fallbackItems;
      res.json({
        ok: true,
        engine: aiItems.length ? `llm:${aiRes.model || aiConfig.model}` : "heuristic-parser",
        items: finalItems,
        tip: `已提取 ${finalItems.length} 条产品结构化参数，请人工核对无误后点击「确认入库」。`
      });
    } catch {
      res.json({
        ok: true,
        engine: "heuristic-parser",
        items: fallbackItems,
        tip: `AI 暂时繁忙，已使用本地规则提取 ${fallbackItems.length} 条结构化参数，请核对后入库。`
      });
    }
  }));

  // 3. 人工确认后一键写入 CRM 产品库 + TDS 已审核资料
  app.post("/api/ai-tools/commit-products", requireAuth, asyncRoute(async (req: Request, res: Response) => {
    const store = getStore();
    const user = store.users.find((u) => u.id === req.user!.id);
    if (!user) { res.status(404).json({ ok: false, message: "账号不存在" }); return; }

    const items = Array.isArray(req.body?.items) ? (req.body.items as ParsedProductCandidate[]) : [];
    const supplierCode = String(req.body?.supplierCode || "").trim().toUpperCase();
    if (!items.length) {
      res.status(400).json({ ok: false, message: "没有可入库的产品条目" });
      return;
    }

    const effectiveTeam = user.teamId && user.teamId !== "all" ? user.teamId : (store.users[0]?.teamId || "team_export");
    const now = new Date().toISOString();
    let createdCount = 0;
    let updatedCount = 0;

    for (const row of items) {
      const sku = String(row.sku || "").trim() || `NF-${randomUUID().slice(0, 6).toUpperCase()}`;
      const existing = store.products.find((p) => (p.sku || "").toLowerCase() === sku.toLowerCase());
      const specsSummary = [
        row.diameter ? `线径 ${row.diameter}` : "",
        row.spoolWeight ? `净重 ${row.spoolWeight}` : "",
        row.nozzleTemp ? `喷嘴 ${row.nozzleTemp}` : "",
        row.bedTemp ? `热床 ${row.bedTemp}` : "",
        row.hdt ? `HDT ${row.hdt}` : "",
        row.tensileStrength ? `拉伸 ${row.tensileStrength}` : ""
      ].filter(Boolean).join(" | ");

      if (existing) {
        const rec = existing as unknown as Record<string, unknown>;
        existing.nameZh = row.nameZh || existing.nameZh;
        existing.nameEn = row.nameEn || existing.nameEn;
        existing.category = row.category || existing.category;
        if (row.costRmb > 0) {
          rec.cost = row.costRmb;
          rec.costPrice = row.costRmb;
        }
        if (row.moq > 0) existing.moq = row.moq;
        if (row.certifications) existing.certifications = row.certifications;
        if (row.hsCode) existing.hsCode = row.hsCode;
        if (specsSummary) {
          rec.spec = specsSummary;
          rec.specs = specsSummary;
        }
        existing.updatedAt = now;
        updatedCount++;
      } else {
        const newProd: Product = {
          id: `prod_${randomUUID().slice(0, 10)}`,
          sku,
          nameZh: row.nameZh || row.nameEn || sku,
          nameEn: row.nameEn || row.nameZh || sku,
          category: row.category || "工程/特种耗材",
          spec: specsSummary || "1.75mm 1kg Spool",
          unit: "Spool",
          cost: Number(row.costRmb || 0),
          costCurrency: "CNY",
          price: row.costRmb > 0 ? Number(((row.costRmb / 6.65) * 1.35).toFixed(2)) : 0,
          currency: "USD",
          moq: Number(row.moq || 50),
          hsCode: row.hsCode || "3916909000",
          certifications: row.certifications || "RoHS / REACH / MSDS",
          status: "active",
          teamId: effectiveTeam,
          updatedAt: now
        } as unknown as Product;
        store.products.unshift(newProd);
        createdCount++;
      }

      // 同步写入一条已审核知识资产，让 TDS 问答立刻可引用
      if (specsSummary || row.notes) {
        store.knowledgeAssets.unshift({
          id: `ka_${randomUUID().slice(0, 10)}`,
          title: `${supplierCode ? `[${supplierCode}] ` : ""}${row.nameEn || row.nameZh} 参数与TDS`,
          category: "产品TDS与参数",
          productModel: sku,
          version: now.slice(0, 10),
          fileType: "pdf",
          sourceUrl: "",
          description: `${specsSummary}${row.certifications ? ` | 认证: ${row.certifications}` : ""}${row.notes ? ` | 备注: ${row.notes}` : ""}`,
          tags: [row.category || "3D耗材", supplierCode || "NexFab", sku].filter(Boolean),
          status: "published",
          ownerId: user.id,
          teamId: effectiveTeam,
          updatedAt: now
        } as unknown as (typeof store.knowledgeAssets)[number]);
      }
    }

    await store.persist().catch(() => undefined);
    res.json({ ok: true, createdCount, updatedCount, totalProducts: store.products.length });
  }));

  // 4. 基于产品库 + 术语表的一键多语言产品卖点 / 开发信 / 社媒推文生成
  app.post("/api/ai-tools/multilingual-pitch", requireAuth, asyncRoute(async (req: Request, res: Response) => {
    const store = getStore();
    const user = store.users.find((u) => u.id === req.user!.id);
    if (!user) { res.status(404).json({ ok: false, message: "账号不存在" }); return; }

    const productText = String(req.body?.productText || "").trim();
    const language = String(req.body?.language || "English").trim();
    const channel = String(req.body?.channel || "外贸开发信").trim();
    const extraNote = String(req.body?.extraNote || "").trim();
    if (!productText) {
      res.status(400).json({ ok: false, message: "请选择产品或填写产品核心参数" });
      return;
    }

    const glossary = await getGlossaryEntries();
    const glossaryLines = glossary.slice(0, 20).map((g) => `- ${g.zh} => ${g.en}${g.de ? ` / DE: ${g.de}` : ""}${g.es ? ` / ES: ${g.es}` : ""}`).join("\n");

    const fallbackContent = `[${language} · ${channel}]\n\nFactory Direct 3D Printing Filament — NexFab\nProduct & Key Specs:\n${productText}\n\nWhy NexFab:\n- Laser-measured dimensional tolerance ±0.02mm, clog-free & tangle-free spooling\n- Vacuum-sealed foil bag with desiccant, RoHS / REACH / MSDS / TDS ready\n- Up to 5 free sample spools available (freight collect / prepaid courier), quotation valid for 7 days, T/T terms\n${extraNote ? `\nSpecial Note: ${extraNote}\n` : ""}\nReply with your target quantity and destination postal code for a DDP landed-cost quote today!`;

    const aiConfig = pickAiConfig(user.teamId);
    if (!aiConfig) {
      res.json({ ok: true, model: "glossary-template", content: fallbackContent });
      return;
    }

    try {
      const prompt = `你是 NexFab（3D 打印耗材外贸工厂）的资深多语言外贸文案专家。
请严格基于下方【真实产品参数】和【公司专业术语表】，用 **${language}** 撰写一篇适用于 **「${channel}」** 的专业营销/推品文案。

硬性规则：
1. 只能使用下方真实参数，严禁编造未提及的耐温、认证或虚假低价；
2. 严禁主动提及 PayPal；如需提条款，使用「报价有效期 7 天」「T/T 付款」「最多 5 卷免费样品（运费到付）」；
3. 严格遵守术语表译法；只输出最终文案本身，不要多余解释。

【公司专业术语表】
${glossaryLines}

【真实产品参数】
${productText}
${extraNote ? `\n【额外强调要点】\n${extraNote}` : ""}`;

      const aiRes = await callAiModelResilient(aiConfig, prompt, 15_000, 40_000, 1200);
      res.json({ ok: true, model: aiRes.model || aiConfig.model, content: aiRes.content.trim() || fallbackContent });
    } catch {
      res.json({ ok: true, model: "glossary-template", content: fallbackContent });
    }
  }));
}
