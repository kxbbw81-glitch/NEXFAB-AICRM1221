// === CUSTOM: P1 TDS & Product Knowledge Grounded RAG Q&A (ported from AICRM-good) ===
import type { Express, Response } from "express";
import { callAiModelResilient } from "../ai-model-runtime.js";
import { requireAuth } from "../auth.js";
import { FILAMENT_CATALOG_SEED } from "../filament-catalog-seed.js";
import { NEXFAB_BANK_ACCOUNT, NEXFAB_COMPANY_INFO, NEXFAB_OFFICIAL_TDS_MATERIALS } from "../nexfab-official-data.js";
import { asyncRoute } from "../server-core.js";
import { getStore } from "../store.js";
import type { AiModelConfig } from "../types.js";

interface GroundedEvidence {
  sourceType: "SKU_TDS" | "CRM_PRODUCT" | "KNOWLEDGE_DOC";
  sourceId: string;
  title: string;
  score: number;
  snippet: string;
}

function pickEnabledAiConfig(teamId: string): AiModelConfig | null {
  const store = getStore();
  const candidates = store.aiModelConfigs.filter(
    (item) => item.enabled && item.apiKey && item.baseUrl && item.model && (!teamId || item.teamId === teamId || item.teamId === "all")
  );
  if (!candidates.length) return null;
  return candidates.find((c) => c.useScoring) || candidates.find((c) => c.useEmailDraft) || candidates[0];
}

function tokenizeQuery(query: string): string[] {
  const cleaned = query.toLowerCase().replace(/[^\w\u4e00-\u9fa5.+\-/]+/g, " ");
  const rawTokens = cleaned.split(/\s+/).filter((t) => t.length >= 2);
  // Also extract common 3D filament acronyms & Chinese material keywords
  const extras: string[] = [];
  const patterns = [
    /pla\+?/g, /petg/g, /abs/g, /asa/g, /tpu/g, /pa\d*/g, /ppa/g, /nylon/g, /pc\b/g, /peek/g, /cf\b/g, /gf\b/g,
    /resin/g, /silk/g, /matte/g, /hs\s*code/g, /moq/g, /reach/g, /rohs/g, /ce\b/g, /fda/g, /sds/g, /tds/g, /hdt/g, /mfr/g,
    /树脂|碳纤|玻纤|尼龙|耐温|热变形|拉伸|弯曲|冲击|喷嘴|热床|腔温|烘干|退火|认证|海关|编码|包装|毛重|净重|起订量|食品|环保|阻燃|银行|收款|swift|公司|地址/g
  ];
  for (const re of patterns) {
    const matches = query.toLowerCase().match(re);
    if (matches) extras.push(...matches);
  }
  return [...new Set([...rawTokens, ...extras])];
}

function scoreText(haystack: string, tokens: string[]): number {
  const lower = haystack.toLowerCase();
  let score = 0;
  for (const t of tokens) {
    if (lower.includes(t)) {
      score += t.length >= 4 ? 3 : 2;
    }
  }
  return score;
}

function retrieveEvidence(teamId: string, question: string): GroundedEvidence[] {
  const tokens = tokenizeQuery(question);
  if (!tokens.length) return [];

  const results: GroundedEvidence[] = [];

  // 0. Official NexFab 13-Material Lab TDS Database (highest priority)
  for (const m of NEXFAB_OFFICIAL_TDS_MATERIALS) {
    const blob = [
      m.code, m.nameEn, m.nameZh, m.category, m.applicationsEn, m.applicationsZh,
      m.nozzleTemp, m.bedTemp, m.chamberTemp, m.dryingCondition, m.annealingCondition,
      m.hdt045, m.hdt18, m.tensileStrengthXY, m.flexuralStrengthXY, m.nozzleMaterialSize,
      "tds 物性 拉伸 弯曲 冲击 热变形 喷嘴 热床 腔温 烘干 退火"
    ].join(" ");
    const score = scoreText(blob, tokens);
    if (score > 0) {
      const snippet = [
        `[${m.code}] ${m.nameEn} (${m.nameZh}) · 分类: ${m.category}`,
        `基础物理: 密度 ${m.density} g/cm³ | MFR ${m.mfr} | Tg ${m.tg}°C | Tm ${m.tm}°C | 吸水率 ${m.waterAbsorption}`,
        `耐温性能: HDT(0.45MPa) ${m.hdt045}°C | HDT(1.8MPa) ${m.hdt18}°C`,
        `力学性能: 拉伸强度 XY ${m.tensileStrengthXY} MPa / Z ${m.tensileStrengthZ} MPa | 拉伸模量 ${m.tensileModulusXY} MPa | 断裂伸长率 ${m.elongationXY}`,
        `弯曲与冲击: 弯曲强度 ${m.flexuralStrengthXY} MPa | 弯曲模量 ${m.flexuralModulusXY} MPa | 冲击强度 XY ${m.impactStrengthXY} kJ/m² / Z ${m.impactStrengthZ} kJ/m²`,
        `打印参数: 喷嘴 ${m.nozzleTemp}°C | 热床 ${m.bedTemp}°C | 腔温 ${m.chamberTemp} | 速度 ${m.printSpeed} mm/s | 风扇 ${m.coolingFan} | 喷嘴要求 ${m.nozzleMaterialSize}`,
        `工艺要求: 烘干 ${m.dryingCondition} | 底板附着 ${m.bedAdhesion} | 退火 ${m.annealingCondition}`,
        `典型应用(ZH): ${m.applicationsZh} | (EN): ${m.applicationsEn}`
      ].join("\n");
      results.push({
        sourceType: "SKU_TDS",
        sourceId: m.code,
        title: `官方 TDS · ${m.code} ${m.nameEn} (${m.nameZh})`,
        score: score + 3,
        snippet
      });
    }
  }

  // 1. 91-SKU standard TDS-linked filament catalog
  for (const item of FILAMENT_CATALOG_SEED) {
    const blob = [
      item.sku, item.model, item.nameZh, item.nameEn, item.category,
      item.material, item.color, item.sizeSpec, item.hsCode,
      item.certifications, item.descriptionZh, item.descriptionEn,
      ...(item.tags || [])
    ].join(" ");
    const score = scoreText(blob, tokens);
    if (score > 0) {
      const snippet = [
        `SKU: ${item.sku} | 型号: ${item.model} | 分类: ${item.category}`,
        `中文名: ${item.nameZh} | 英文名: ${item.nameEn}`,
        `材质/规格: ${item.material} / ${item.sizeSpec} | 颜色: ${item.color || "多色可选"}`,
        `HS编码: ${item.hsCode || "未登记"} | 认证: ${item.certifications || "未登记"} | MOQ: ${item.moq} ${item.unit}`,
        `净重/毛重: ${item.netWeight}kg / ${item.packWeight}kg | 装箱: ${item.unitsPerCarton} ${item.unit}/箱 (${item.packLength}×${item.packWidth}×${item.packHeight}cm)`,
        `说明(ZH): ${item.descriptionZh}`,
        `说明(EN): ${item.descriptionEn}`
      ].join("\n");
      results.push({
        sourceType: "SKU_TDS",
        sourceId: item.sku,
        title: `SKU ${item.sku} · ${item.nameZh}`,
        score,
        snippet
      });
    }
  }

  // 2. CRM custom products
  const store = getStore();
  for (const p of store.products || []) {
    if (p.teamId && p.teamId !== teamId) continue;
    const blob = [p.sku, p.nameZh, p.nameEn, p.model, p.category, p.material, p.hsCode, p.certifications, p.descriptionZh, p.descriptionEn].filter(Boolean).join(" ");
    const score = scoreText(blob, tokens);
    if (score > 0 && !results.some((r) => r.sourceId === p.sku)) {
      results.push({
        sourceType: "CRM_PRODUCT",
        sourceId: p.sku || p.id,
        title: `CRM产品 ${p.sku || p.id} · ${p.nameZh || p.nameEn}`,
        score: score + 1,
        snippet: `SKU: ${p.sku || "-"} | 名称: ${p.nameZh || p.nameEn} | 型号: ${p.model || "-"} | HS: ${p.hsCode || "-"} | 认证: ${p.certifications || "未登记"} | 说明: ${p.descriptionZh || p.descriptionEn || "无"}`
      });
    }
  }

  // 3. Approved CRM Knowledge Assets
  for (const k of store.knowledgeAssets || []) {
    if (k.status !== "published") continue;
    const blob = [k.title, k.category, k.description, k.productModel].filter(Boolean).join(" ");
    const score = scoreText(blob, tokens);
    if (score > 0) {
      results.push({
        sourceType: "KNOWLEDGE_DOC",
        sourceId: k.id,
        title: `已审核文档 · ${k.title}`,
        score: score + 1,
        snippet: `标题: ${k.title} | 分类: ${k.category || "-"} | 关联型号: ${k.productModel || "-"} | 版本: ${k.version || "-"}\n说明: ${k.description || "无"}`
      });
    }
  }

  results.sort((a, b) => b.score - a.score);
  return results.slice(0, 6);
}

export function registerTdsQaRoutes(app: Express): void {
  app.get(
    "/api/tds-qa/summary",
    requireAuth,
    asyncRoute(async (req, res: Response) => {
      const user = req.user!;
      const store = getStore();
      const approvedDocs = (store.knowledgeAssets || []).filter(
        (k) => k.status === "published"
      ).length;
      const aiEnabled = Boolean(pickEnabledAiConfig(user.teamId));
      const canSeeFullBank = ["super_admin", "admin", "management", "finance", "sales_manager"].includes(String(user.role || ""));
      const maskedBankInfo = canSeeFullBank
        ? NEXFAB_BANK_ACCOUNT
        : {
            ...NEXFAB_BANK_ACCOUNT,
            accountNumber: NEXFAB_BANK_ACCOUNT.accountNumber
              ? `${NEXFAB_BANK_ACCOUNT.accountNumber.slice(0, 4)}****${NEXFAB_BANK_ACCOUNT.accountNumber.slice(-4)}`
              : "****",
            formattedText: `${NEXFAB_BANK_ACCOUNT.bankName} / SWIFT: ${NEXFAB_BANK_ACCOUNT.swiftBic}（完整收款账号仅财务与管理层可见）`,
            masked: true
          };
      res.json({
        catalogSkuCount: FILAMENT_CATALOG_SEED.length,
        officialTdsCount: NEXFAB_OFFICIAL_TDS_MATERIALS.length,
        crmProductCount: (store.products || []).filter((p) => !p.teamId || p.teamId === user.teamId).length,
        approvedDocCount: approvedDocs,
        aiEnabled,
        companyInfo: NEXFAB_COMPANY_INFO,
        bankInfo: maskedBankInfo,
        officialTdsMaterials: NEXFAB_OFFICIAL_TDS_MATERIALS,
        sampleQuestions: [
          "PA6-CF 和 PA12-CF 的热变形温度、拉伸强度和烘干退火条件分别是多少？",
          "PPA-CF15 适合什么工业场景？需要什么喷嘴和腔温？",
          "PLA-CF / PETG-CF / PETG-GF 力学参数与打印温度对比？",
          "TPU 95A 的断裂伸长率、打印速度和进料要求是什么？"
        ]
      });
    })
  );

  app.post(
    "/api/tds-qa/ask",
    requireAuth,
    asyncRoute(async (req, res: Response) => {
      const user = req.user!;
      const question = String(req.body?.question || "").trim();
      if (!question) {
        res.status(400).json({ error: "请输入产品技术或认证问题" });
        return;
      }

      const evidence = retrieveEvidence(user.teamId, question);
      if (!evidence.length) {
        res.json({
          grounded: false,
          refused: true,
          mode: "strict_refusal",
          answer:
            "资料库中没有检索到与该问题直接相关的已审核产品参数、TDS 或认证文档。为避免对外报价或回复客户时误报技术参数，系统拒绝猜测——请先在「产品维护」或「资料维护」中补充并审核对应 TDS/SDS/认证资料后再提问。",
          citations: []
        });
        return;
      }

      const aiConfig = pickEnabledAiConfig(user.teamId);
      const contextText = evidence
        .map((e, idx) => `[来源 ${idx + 1}: ${e.title}]\n${e.snippet}`)
        .join("\n\n");

      if (aiConfig) {
        try {
          const prompt = [
            "你是 NexFab 3D 打印耗材外贸产品知识库严格溯源助手。",
            "规则：",
            "1) 只能依据下方【已检索资料】作答，严禁编造任何未出现的耐温、强度、FDA/CE/REACH 认证或参数；",
            "2) 若用户询问的参数/认证在资料中未明确写出（例如食品接触认证），必须明确回答「现有资料未记载/未登记该认证，请向工厂/供应商核实补档」；",
            "3) 回答简洁清晰，并在关键结论后标注来源编号（如 [来源 1]）。",
            "",
            `【用户问题】\n${question}`,
            "",
            `【已检索资料】\n${contextText}`
          ].join("\n");
          const result = await callAiModelResilient(aiConfig, prompt);
          res.json({
            grounded: true,
            refused: false,
            mode: `llm:${aiConfig.model}`,
            answer: result.content.trim(),
            citations: evidence.map((e, i) => ({
              index: i + 1,
              sourceType: e.sourceType,
              sourceId: e.sourceId,
              title: e.title,
              snippet: e.snippet
            }))
          });
          return;
        } catch (err) {
          console.warn("TDS QA LLM fallback to deterministic evidence:", err);
        }
      }

      // Deterministic grounded fallback (zero hallucination, works even without LLM key)
      const asksUnverifiedCert = /fda|食品接触|food\s*contact|医疗|medical|ul94/i.test(question);
      const certHit = evidence.some((e) => /fda|food|medical|ul94/i.test(e.snippet));
      const lines: string[] = [];
      if (asksUnverifiedCert && !certHit) {
        lines.push("⚠️ 现有已登记的产品参数与认证资料中，**未记载**该专项认证（如 FDA/食品接触/医疗/UL94）。严禁向客户口头承诺，建议向工厂核实并补传检测报告。");
        lines.push("");
      }
      lines.push(`已从 91-SKU 耗材库与已审核资料中检索到 ${evidence.length} 条最相关记录：`);
      evidence.slice(0, 4).forEach((e, idx) => {
        lines.push(`\n**[来源 ${idx + 1}] ${e.title}**`);
        lines.push(e.snippet);
      });

      res.json({
        grounded: true,
        refused: asksUnverifiedCert && !certHit,
        mode: "catalog_grounded",
        answer: lines.join("\n"),
        citations: evidence.map((e, i) => ({
          index: i + 1,
          sourceType: e.sourceType,
          sourceId: e.sourceId,
          title: e.title,
          snippet: e.snippet
        }))
      });
    })
  );
}
