// === CUSTOM: Multi-Email Thread AI Customer Analysis Engine ===
import { callAiModelResilient, extractJsonObject } from "./ai-model-runtime.js";
import { classifyThreadMessages, isDeclinedText, mailTypeLabel } from "./muse-mail-classifier.js";
import { getGlossaryEntries } from "./routes/ai-knowledge-tools.js";
import { getStore } from "./store.js";
import type { AiModelConfig, MuseMailMessage, MuseMailThread, MuseReplyDraftResult, MuseReplyRule, MuseThreadAiAnalysis } from "./types.js";

function pickEnabledAiConfig(teamId: string): AiModelConfig | null {
  const store = getStore();
  const candidates = store.aiModelConfigs.filter(
    (item) => item.enabled && item.apiKey && item.baseUrl && item.model && (!teamId || item.teamId === teamId || item.teamId === "all")
  );
  if (!candidates.length) return null;
  return candidates.find((c) => c.useScoring) || candidates.find((c) => c.useEmailDraft) || candidates[0];
}

function directionTag(dir: MuseMailMessage["direction"]): string {
  switch (dir) {
    case "inbound":
      return "客户来信";
    case "outbound_muse":
      return "Muse自动回复";
    case "outbound_human":
      return "业务员人工回复";
    case "draft_muse":
      return "Muse待审草稿";
    default:
      return dir;
  }
}

function extractEvidenceQuote(messages: MuseMailMessage[], re: RegExp): string {
  for (let i = messages.length - 1; i >= 0; i--) {
    const body = String(messages[i].bodyText || messages[i].subject || "").replace(/\s+/g, " ").trim();
    const m = body.match(re);
    if (m && typeof m.index === "number") {
      const start = Math.max(0, m.index - 28);
      const end = Math.min(body.length, m.index + 85);
      return `“${start > 0 ? "…" : ""}${body.slice(start, end).trim()}${end < body.length ? "…" : ""}”`;
    }
  }
  return "";
}

function buildHeuristicAnalysis(thread: MuseMailThread, messages: MuseMailMessage[]): MuseThreadAiAnalysis {
  const { primaryMailType, humanInboundMessages } = classifyThreadMessages(thread, messages);
  const allMuse = messages.filter((m) => m.direction === "outbound_muse");

  // P0-2：非真人邮件（退信 / 自动回复 / 工单回执 / 营销 / 验证挑战）绝不得评 A/B 级或判逼单
  if (primaryMailType !== "human") {
    const label = mailTypeLabel(primaryMailType);
    return {
      mailType: primaryMailType,
      intentGrade: "C",
      stage: label,
      summary: `【规则初筛】${thread.company || thread.customerEmail} 属于「${label}」（非真人采购来信），已自动移出待回复队列。`,
      customerNeeds: [`系统识别为 ${label}，无需按常规询盘跟进`],
      museCommitments: [],
      risksAndBlockers: primaryMailType === "verification" ? ["检测到反垃圾验证挑战（如 Mailinblack），需人工点开确认是否白名单放行"] : [],
      nextActions: primaryMailType === "verification" ? ["人工核查验证邮件并按需完成放行"] : ["无需回复，已自动归档降噪"],
      suggestTakeover: false,
      suggestTakeoverReason: "",
      analyzedMessageCount: messages.length,
      modelName: "规则初筛（非大模型）",
      updatedAt: new Date().toISOString()
    };
  }

  // 仅基于真人客户来信（humanInboundMessages）评估意向，彻底排除 Muse 模板词污染
  const humanText = humanInboundMessages.map((m) => `${m.subject}\n${m.bodyText}`).join("\n");
  const humanLower = humanText.toLowerCase();

  if (isDeclinedText(humanText)) {
    const q = extractEvidenceQuote(humanInboundMessages, /(not interested|no thank|no need|don'?t need|existing supplier|too expensive|pass for now|婉拒|不需要)/i);
    return {
      mailType: "human",
      intentGrade: "C",
      stage: "已婉拒 / 暂不考虑",
      summary: `【规则初筛】${thread.company || thread.customerEmail} 已明确婉拒或暂无采购需求${q ? `（原信证据：${q}）` : ""}，已移出待回复队列。`,
      customerNeeds: [q ? `原信证据：${q}` : "客户已明确表示暂不需要或已有稳定供应商"],
      museCommitments: [],
      risksAndBlockers: [],
      nextActions: ["停止自动追发，归档至低优观察池"],
      suggestTakeover: false,
      suggestTakeoverReason: "",
      analyzedMessageCount: messages.length,
      modelName: "规则初筛（非大模型）",
      updatedAt: new Date().toISOString()
    };
  }

  const priceRe = /(price\s*list|pricelist|quotation|quote|pricing|moq|fob|cif|ddp|target price|discount|报价|单价|价目表)/i;
  const sampleRe = /(sample|trial|test\s+spool|swatch|demo\s+spool|样品|试样|寄样|色卡)/i;
  const orderRe = /(proforma|\bpi\b|purchase\s+order|\bpo\b|place\s+(?:an?\s+)?order|shipping\s+address|postal\s+code|\b\d{3,4}\s*kg\b|container|pallet|下单|形式发票|付款)/i;
  const riskRe = /(complaint|damaged|broken|refund|delay|too expensive|competitor|cheaper|投诉|太贵|破损|退款)/i;

  const hasPriceSignal = priceRe.test(humanLower);
  const hasSampleSignal = sampleRe.test(humanLower);
  const hasOrderSignal = orderRe.test(humanLower);
  const hasRiskSignal = riskRe.test(humanLower);

  let intentGrade: "A" | "B" | "C" = "C";
  let stage = "初次询盘";
  if ((hasOrderSignal && humanInboundMessages.length >= 1) || (hasPriceSignal && humanInboundMessages.length >= 2)) {
    intentGrade = "A";
    stage = hasOrderSignal ? "高意向报价 / 确认PI·寄样" : "多轮比价 / 方案洽谈";
  } else if (hasSampleSignal || hasPriceSignal || humanInboundMessages.length >= 2) {
    intentGrade = "B";
    stage = hasSampleSignal ? "样品评估" : "报价沟通";
  }

  const customerNeeds: string[] = [];
  if (hasOrderSignal) {
    const q = extractEvidenceQuote(humanInboundMessages, orderRe);
    customerNeeds.push(`客户具备明确下单/PI/寄样推进信号${q ? `（证据：${q}）` : ""}`);
  }
  if (hasPriceSignal) {
    const q = extractEvidenceQuote(humanInboundMessages, priceRe);
    customerNeeds.push(`客户询问价目表/报价方案或 MOQ${q ? `（证据：${q}）` : ""}`);
  }
  if (hasSampleSignal) {
    const q = extractEvidenceQuote(humanInboundMessages, sampleRe);
    customerNeeds.push(`客户提及样品/色卡/试样需求${q ? `（证据：${q}）` : ""}`);
  }
  if (!customerNeeds.length) {
    customerNeeds.push(`客户来信 ${humanInboundMessages.length} 封，建议查看原信确认具体材质规格与采购量`);
  }

  const museCommitments: string[] = [];
  for (const m of allMuse.slice(-3)) {
    const snippet = (m.bodyText || m.subject || "").replace(/\s+/g, " ").trim().slice(0, 120);
    if (snippet) {
      museCommitments.push(`${m.museRuleName ? `[规则: ${m.museRuleName}] ` : ""}${snippet}${snippet.length >= 120 ? "..." : ""}`);
    }
  }
  if (!museCommitments.length) museCommitments.push("Muse 尚未发出自动回复或未记录承诺内容");

  const risksAndBlockers: string[] = [];
  if (hasRiskSignal) risksAndBlockers.push("客户来信含异议/竞品对比或售后关键词，建议人工介入核实");
  if (allMuse.length >= 3 && thread.humanReplyCount === 0) {
    risksAndBlockers.push(`Muse 已连续自动回复 ${allMuse.length} 次且尚无业务员介入，存在过度追发风险`);
  }

  const suggestTakeover = intentGrade === "A" || hasRiskSignal || allMuse.length >= 3;
  const suggestTakeoverReason = hasRiskSignal
    ? "客户来信含价格异议/风险词，建议人工接管"
    : intentGrade === "A"
      ? "真人客户已进入高意向报价/PI/寄样阶段，建议人工接管并用快速报价台出正式方案"
      : allMuse.length >= 3
        ? "自动追发已达 3 次上限，按护栏建议转人工跟进"
        : "";

  const nextActions: string[] = [];
  if (suggestTakeover) nextActions.push("点击「一键人工接管」暂停 Muse 自动追发，由业务员亲自回复");
  if (hasPriceSignal || hasSampleSignal) nextActions.push("前往「快速报价台」核算含运费落地价并生成正式报价单 / PI");
  nextActions.push("核对历史往来口径，避免重复发送目录或重复追加 SMP 编号");

  return {
    mailType: "human",
    intentGrade,
    stage,
    summary: `【规则初筛】${thread.company || thread.customerEmail} 共 ${messages.length} 封往来（真人来信 ${humanInboundMessages.length} 封 / 自动回 ${allMuse.length} 封），阶段「${stage}」。`,
    customerNeeds,
    museCommitments,
    risksAndBlockers,
    nextActions,
    suggestTakeover,
    suggestTakeoverReason,
    analyzedMessageCount: messages.length,
    modelName: "规则初筛（非大模型）",
    updatedAt: new Date().toISOString()
  };
}

function asStringList(value: unknown, max = 6): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .map((item) => String(item || "").trim())
    .filter(Boolean)
    .slice(0, max);
}

export async function analyzeMuseMailThread(
  thread: MuseMailThread,
  messages: MuseMailMessage[]
): Promise<MuseThreadAiAnalysis> {
  const fallback = buildHeuristicAnalysis(thread, messages);
  if (!messages.length) return fallback;

  const aiConfig = pickEnabledAiConfig(thread.teamId);
  if (!aiConfig) return fallback;

  const recentMessages = messages.slice(-16);
  const transcript = recentMessages
    .map((msg, idx) => {
      const ruleInfo = msg.museRuleName ? ` | 命中规则: ${msg.museRuleName}` : "";
      const decisionInfo = msg.museDecision ? ` | 规则备注: ${msg.museDecision}` : "";
      const cleanBody = (msg.bodyText || "").replace(/\r\n/g, "\n").trim().slice(0, 1200);
      return [
        `--- 第 ${idx + 1} 封 [${directionTag(msg.direction)}] (${msg.sentAt})${ruleInfo}${decisionInfo} ---`,
        `发件人: ${msg.fromName ? `${msg.fromName} <${msg.fromEmail}>` : msg.fromEmail}`,
        `主题: ${msg.subject}`,
        `正文:\n${cleanBody || "(空正文)"}`
      ].join("\n");
    })
    .join("\n\n");

  const store = getStore();
  const linkedCustomer = thread.customerId
    ? store.customers.find((c) => c.id === thread.customerId)
    : store.customers.find((c) => c.email && c.email.toLowerCase() === String(thread.customerEmail || "").toLowerCase());
  const linkedDeals = linkedCustomer
    ? store.deals.filter((d) => d.customerId === linkedCustomer.id)
    : [];
  const latestDeal = linkedDeals[0];
  const linkedDocs = linkedCustomer
    ? store.tradeDocuments
        .filter((d) => d.customerId === linkedCustomer.id || (latestDeal && d.dealId === latestDeal.id))
        .slice(0, 6)
    : [];
  const nowMs = Date.now();
  const historySummary = linkedDocs.length
    ? linkedDocs.map((d) => {
        const refDate = d.updatedAt || d.issueDate || new Date(nowMs).toISOString();
        const ageDays = Math.floor((nowMs - new Date(refDate).getTime()) / 86_400_000);
        const expiredFlag = ageDays > 7 ? `【已超7天有效期(${ageDays}天前)】` : `(${ageDays}天前)`;
        const totalAmt = Math.round((d.items || []).reduce((sum, item) => sum + Number(item.quantity || 0) * Number(item.unitPrice || 0), 0) * 100) / 100;
        return `${d.type} ${d.number} | 状态:${d.status} | 金额:${d.currency} ${totalAmt} | 条款:${d.incoterm || "-"} ${expiredFlag}`;
      }).join("\n")
    : "暂无历史报价单/PI记录";

  const prompt = `# Role
你是一名拥有 10 年 B2B 出口实战经验的「AI 外贸业务副驾驶（Foreign Trade AI Copilot）」，深度集成于 nexfab CRM（3D打印耗材外贸）系统中。

# Business Workflow State Machine（7态业务状态机）
1. INQUIRY：新询盘（过滤垃圾邮件、做背景判断、提取缺失的报价要素）
2. SAMPLE_QUOTE_V1：已发样品单 v1（等待客户反馈）
3. QUOTE_REVISED：报价修订 v2/v3（对比历史版本，追踪规格/价格/术语变更）
4. PI_SENT：已发 PI + PL，进入待付款监控（3天未付触发温和催款）
5. PAYMENT_VERIFY：客户已传水单，待财务确认到账（核对金额、抬头、定金/尾款）
6. ORDER_FULFILLMENT：已转正式订单（排产 → 质检 → 报关单证 CI/PL 校验 → 发货录单）
7. POST_DELIVERY：已签收（触发样品测试跟进 / 大货复购转化 / 客诉处理）

# Core Rules & Guardrails（核心规则与 v6.19 / SOP v5.1 红线）
1. 严禁幻觉：绝对不可编造产品单价、运费、交期、库存或公司收款银行账号。若上下文未提供，必须用 [待销售填入: XXX] 占位。
2. 汇率与有效期风控：默认汇率 6.65；样品报价有效期 30 天，大货阶梯与正式 PI 有效期 7 天（FX ±1.5% 复核）。若大货/PI 报价已超 7 天，必须在 risksAndBlockers 强制提示“报价已过期，需复核汇率与成本”，禁止直接建议转 PI。
3. 贸易条款红线：对外回信永不提「海运/铁运 DDP 双清包税」；大货统一只报 EXW 中山 / FOB 深圳或广州产品裸价，国际运费单独核算。
4. 免费样、抵扣与付款收口（SOP v5.1）：
   - 常规 PLA/PETG 免费样最多 5 种不同「材质+颜色」组合各 1 卷（同色第 2 卷起收费；特种/工程/高温料无免费样）；
   - 已付样品费+运费关税支持大货每满 100 卷抵扣 1/5、满 500 卷抵完；
   - 默认银行转账（T/T），银行信息仅在 PI 确认；绝不主动提 PayPal（仅客户明确要求时才提供且手续费客户承担、PI 单列）；
   - PA12-CF 例外 15% 毛利（100档 $46.00 / 样品 $48.30），PPA-CF 守价 $56.14。
5. 隐性变更捕捉：仔细核对客户最新邮件与上一版报价/PI 的差异（型号、颜色SKU、数量、包装、贸易术语、付款方式、交期），逐条写入 diffItems。
6. 水单与财务防呆：检测到付款凭证/水单时，强制核查：①金额是否匹配（含银行扣费差额）；②付款人抬头是否与 PI 客户一致（不一致需索要第三方付款声明）；③提醒“财务确认到账前严禁安排发货或放单”。
7. 邮件草稿风格：按客户来信语言撰写（默认地道商务英语），简洁专业、推动下一步成交。

# Input Context（系统自动注入）
- 绑定 ID：threadId=${thread.id}, customerId=${linkedCustomer?.id || "未建档"}, dealId=${latestDeal?.id || "未建商机"}
- 当前商机阶段：${latestDeal?.stage || "INQUIRY"}
- 客户：${thread.company || thread.customerEmail}（邮箱: ${thread.customerEmail}，接待邮箱: ${thread.mailbox}）
- 历史报价/PI 摘要：
${historySummary}

请严格只输出一个合法 JSON 对象（不要 markdown 代码块，不要多余解释），字段如下：
{
  "intentGrade": "A" | "B" | "C",
  "copilotStage": "INQUIRY" | "SAMPLE_QUOTE_V1" | "QUOTE_REVISED" | "PI_SENT" | "PAYMENT_VERIFY" | "ORDER_FULFILLMENT" | "POST_DELIVERY",
  "stage": "简短中文阶段名（如：INQUIRY·初次询盘 / QUOTE_REVISED·报价修订 / PAYMENT_VERIFY·水单待核销）",
  "summary": "60~140字中文总结，概括客户意图、当前状态流转（当前状态→目标状态）及最关键变化",
  "customerNeeds": ["提炼客户核心产品/颜色SKU/数量/目标价/目的港/水单号及缺失要素清单，最多6条"],
  "museCommitments": ["相对上版报价的 Diff 变更清单 + 此前已承诺条款；无变更则写['相对上版无变更']"],
  "risksAndBlockers": ["强制检查：报价超7天 / 第三方打款或短款 / EXW改DDP风险 / 竞品压价 / 无，最多5条"],
  "nextActions": ["建议触发的 CRM 动作（如：生成 Sample Quote v2 / 转 PI+PL / 推送财务核销 / 设置3天后催款提醒），最多4条"],
  "replyDraft": "可直接发送的专业商务回复邮件草稿（含 Subject，默认地道商务英语，缺失数据用 [待销售填入: XXX]）",
  "suggestTakeover": true 或 false,
  "suggestTakeoverReason": "若 suggestTakeover 为 true，用一句话说明人工接管原因；否则空字符串"
}

往来邮件记录：
${transcript}`;

  try {
    const res = await callAiModelResilient(aiConfig, prompt, 16_000, 48_000, 1800);
    const parsed = extractJsonObject(res.content) as Record<string, unknown> | null;
    if (!parsed || typeof parsed !== "object") return fallback;

    const rawGrade = String(parsed.intentGrade || "").trim().toUpperCase();
    const intentGrade: "A" | "B" | "C" = rawGrade === "A" || rawGrade === "B" || rawGrade === "C" ? rawGrade : fallback.intentGrade;
    const stage = String(parsed.stage || "").trim() || fallback.stage;
    const summary = String(parsed.summary || "").trim() || fallback.summary;
    const customerNeeds = asStringList(parsed.customerNeeds, 6);
    const museCommitments = asStringList(parsed.museCommitments, 6);
    const risksAndBlockers = asStringList(parsed.risksAndBlockers, 5);
    const nextActions = asStringList(parsed.nextActions, 4);
    const replyDraft = String(parsed.replyDraft || "").trim();
    if (replyDraft) {
      nextActions.push(`【AI商务回复草稿】${replyDraft.slice(0, 600)}`);
    }
    const suggestTakeover = typeof parsed.suggestTakeover === "boolean" ? parsed.suggestTakeover : fallback.suggestTakeover;
    const suggestTakeoverReason = String(parsed.suggestTakeoverReason || "").trim();

    return {
      intentGrade,
      stage,
      summary,
      customerNeeds: customerNeeds.length ? customerNeeds : fallback.customerNeeds,
      museCommitments: museCommitments.length ? museCommitments : fallback.museCommitments,
      risksAndBlockers,
      nextActions: nextActions.length ? nextActions : fallback.nextActions,
      suggestTakeover,
      suggestTakeoverReason: suggestTakeover ? suggestTakeoverReason || fallback.suggestTakeoverReason : "",
      analyzedMessageCount: messages.length,
      modelName: `${res.model || aiConfig.model} · FT-Copilot`,
      updatedAt: new Date().toISOString()
    };
  } catch {
    return fallback;
  }
}

export function getDefaultMuseReplyRules(): MuseReplyRule[] {
  const now = new Date().toISOString();
  return [
    {
      id: "mrr_inquiry_quote",
      name: "新询盘首响与阶梯报价",
      category: "inquiry_quote",
      enabled: true,
      triggerKeywords: ["price", "quote", "quotation", "catalog", "moq", "fob", "cif", "ddp", "inquiry", "报价", "目录"],
      requiredPoints: "1) 明确厂家直供（NexFab 3D Printing Filament），支持 RoHS/REACH/MSDS/TDS；2) 报价有效期 7 天；3) 默认付款方式为 T/T（电汇）；4) 询问目标采购量、目的港/邮编及所需材质颜色，以便出精准含运费落地价。",
      forbiddenPoints: "严禁主动提及或推荐 PayPal；严禁编造未经确认的认证或超低价；严禁与右侧 Muse 历史承诺矛盾。",
      tone: "专业务实、外贸厂家直接口吻、简洁清晰",
      templateEn: `Hi {{customerName}},

Thank you for reaching out to NexFab! I am {{senderName}}, taking over your inquiry personally to make sure you get accurate factory pricing and fast technical support.

We manufacture industrial and standard FDM 3D printing filaments (PLA+, PETG, ABS, ASA, PA-CF, PAHT-CF, TPU, etc.) with full TDS, RoHS, REACH, and MSDS documentation.

To prepare an exact quotation (valid for 7 days, standard T/T payment terms), could you please confirm:
1. Preferred materials, colors, and diameter (1.75mm / 2.85mm)
2. Estimated quantity (trial order or bulk)
3. Destination city / postal code & preferred trade term (FOB / CIF / DDP)

Once confirmed, I will send over our formal tiered price sheet and shipping comparison right away.

Best regards,
{{senderName}}
NexFab 3D Printing Materials`,
      isBuiltin: true,
      updatedAt: now
    },
    {
      id: "mrr_sample_confirm",
      name: "免费样品确认与索要收件信息",
      category: "sample_confirm",
      enabled: true,
      triggerKeywords: ["sample", "trial", "test", "spool", "demo", "free sample", "样品", "试样", "打样"],
      requiredPoints: "1) 按公司 SOP v3.10 说明：支持提供最多 5 卷免费样品（客户承担运费/运费到付或预付 DDP 快递费）；2) 确认具体材质、颜色、线径（1.75mm/2.85mm）及净重；3) 索要收件人姓名、公司名、详细地址、邮编、联系电话及税号（EORI/VAT/Tax ID，如欧洲/南美需要）。",
      forbiddenPoints: "严禁承诺超过 5 卷免费样品或免运费（除非老板特批）；严禁主动提 PayPal。",
      tone: "热情高效、条款清晰、方便客户一步回复",
      templateEn: `Hi {{customerName}},

Thank you for your interest in testing our filaments! I am {{senderName}} and will personally arrange your sample shipment.

Under our sample policy, we are happy to provide up to 5 free sample spools (1kg/spool) for your print-farm evaluation, with courier freight covered by the buyer (freight collect via your DHL/FedEx account, or prepaid door-to-door shipping quoted at cost).

To dispatch your samples smoothly, please confirm:
1. Exact materials, colors & diameter (e.g. PLA+ / PETG / PAHT-CF, 1.75mm)
2. Consignee full name, company name & phone number
3. Full shipping address with postal code (and VAT / EORI / Tax ID if applicable)
4. Your preferred courier account, or let us quote the best door-to-door air rate

Once received, we will prepare the samples within 1–2 working days and share the tracking number promptly.

Best regards,
{{senderName}}
NexFab 3D Printing Materials`,
      isBuiltin: true,
      updatedAt: now
    },
    {
      id: "mrr_price_objection",
      name: "客户砍价 / 价格异议应对",
      category: "price_objection",
      enabled: true,
      triggerKeywords: ["expensive", "cheaper", "lower", "target price", "competitor", "discount", "match", "太贵", "便宜", "降价"],
      requiredPoints: "1) 不生硬拒绝，先肯定客户反馈并说明质量与公差优势（±0.02mm 激光测径、真空铝箔防潮包装、稳定批次一致性）；2) 守住公司利润底线，不无条件降价；3) 给出建设性降本方案：按阶梯量（500/1000 卷）优化单价、海运/卡航拼柜降运费，或提供性价比更高的标准料方案；4) 报价有效期 7 天，默认 T/T。",
      forbiddenPoints: "严禁未核算成本直接答应低于底线的目标价；严禁贬低客户现有供应商；严禁主动提 PayPal。",
      tone: "沉稳自信、有理有据、以价值和总落地成本引导成交",
      templateEn: `Hi {{customerName}},

Thank you for sharing your target price openly—I completely understand the importance of keeping your landed cost competitive.

Our pricing reflects tight ±0.02mm diameter tolerance, virgin resin consistency (zero clogging on long print-farm runs), and moisture-proof vacuum packaging. Rather than compromising material quality, here are two practical ways we can bring your total landed cost closer to your target:
1. Volume Tier Optimization: Stepping up to our 500-spool or 1,000-spool tier unlocks our sharpest factory unit rate.
2. Freight Optimization: Switching from express air to sea/rail DDP consolidation typically cuts shipping cost per spool by 40%–60%.

Could you let me know your target order quantity and required delivery window? I will run an updated landed-cost breakdown for you today (valid for 7 days, T/T terms).

Best regards,
{{senderName}}
NexFab 3D Printing Materials`,
      isBuiltin: true,
      updatedAt: now
    },
    {
      id: "mrr_pi_close",
      name: "推进试单 / 确认 PI 条款",
      category: "pi_close",
      enabled: true,
      triggerKeywords: ["pi", "proforma", "invoice", "order", "po", "deposit", "payment", "lead time", "下单", "合同", "水单"],
      requiredPoints: "1) 确认正式 Proforma Invoice (PI) 所需开票信息（公司抬头、地址、收货人、税号）；2) 明确标准付款条款（T/T 30% 定金安排生产，70% 见提单副本或出货前付清，报价/PI 7 天有效）；3) 确认生产交期与装箱规格，推动尽快锁单排产。",
      forbiddenPoints: "严禁随意放账期（OA/赊账）；严禁主动提 PayPal；严禁与先前报价/PI 数据冲突。",
      tone: "利落专业、推进成交、细节零遗漏",
      templateEn: `Hi {{customerName}},

Great to hear you are ready to move forward with the trial order! I will prepare the formal Proforma Invoice (PI) and Packing List for you right away.

To finalize the PI accurately (standard terms: T/T 30% deposit to start production, 70% balance before shipment; valid for 7 days), please confirm:
1. Billing company name, address, and VAT/EORI/Tax ID
2. Final SKU list (material, color, diameter, spool quantity)
3. Preferred shipping method & destination port/address

As soon as we confirm these details, I will send the signed PI and lock in our production slot so your order ships on schedule.

Best regards,
{{senderName}}
NexFab 3D Printing Materials`,
      isBuiltin: true,
      updatedAt: now
    },
    {
      id: "mrr_gentle_followup",
      name: "温和跟进 / 激活沉默客户",
      category: "gentle_followup",
      enabled: true,
      triggerKeywords: ["follow up", "update", "status", "check in", "later", "busy", "跟进", "考虑"],
      requiredPoints: "1) 轻松简短不施压，提及上次沟通的具体主题；2) 提供一个小价值点（如最新工程料 TDS、最新海运/空运特惠价、或 5 卷免费样品支持）；3) 给出一个极低门槛的回复问题。",
      forbiddenPoints: "严禁连续催促或责怪客户没回复；严禁写超长推销文。",
      tone: "温和友好、短小精悍、高回复率",
      templateEn: `Hi {{customerName}},

Hope your week is going well! Just a quick check-in regarding our previous conversation on {{subjectShort}}.

No rush at all—we recently updated our shipping rates and have fresh stock ready for PLA+, PETG, and engineering filaments (PA-CF / PAHT-CF / ASA). If you would like updated landed pricing or up to 5 free sample spools for testing, just reply with the materials you are currently running and I will take care of the rest.

Best regards,
{{senderName}}
NexFab 3D Printing Materials`,
      isBuiltin: true,
      updatedAt: now
    }
  ];
}

function pickBestReplyRule(
  rules: MuseReplyRule[],
  requestedRuleId: string,
  thread: MuseMailThread,
  messages: MuseMailMessage[],
  instruction: string
): MuseReplyRule {
  const activeRules = rules.filter((r) => r.enabled);
  const pool = activeRules.length ? activeRules : getDefaultMuseReplyRules();
  if (requestedRuleId && requestedRuleId !== "auto") {
    const exact = pool.find((r) => r.id === requestedRuleId);
    if (exact) return exact;
  }

  const latestInbound = [...messages].reverse().find((m) => m.direction === "inbound");
  const hay = `${latestInbound?.subject || thread.subjectLatest || ""} ${latestInbound?.bodyText || thread.snippetLatest || ""} ${thread.stageLabel || ""} ${instruction || ""}`.toLowerCase();

  let best = pool[0];
  let bestScore = -1;
  for (const rule of pool) {
    let score = 0;
    for (const kw of rule.triggerKeywords || []) {
      const k = kw.trim().toLowerCase();
      if (k && hay.includes(k)) score += 2;
    }
    if (rule.category === "pi_close" && thread.intentGrade === "A") score += 1;
    if (rule.category === "sample_confirm" && /sample|试样|样品/.test(hay)) score += 3;
    if (rule.category === "price_objection" && /expensive|cheaper|target price|competitor|太贵|降价/.test(hay)) score += 3;
    if (score > bestScore) {
      bestScore = score;
      best = rule;
    }
  }
  return best;
}

function renderTemplateFallback(
  rule: MuseReplyRule,
  thread: MuseMailThread,
  senderName: string,
  instruction: string
): string {
  const customerName = (thread.customerName || "").trim() || (thread.customerEmail.split("@")[0] || "there");
  const subjectShort = (thread.subjectLatest || "3D printing filaments").replace(/^re:\s*/i, "").trim();
  let body = (rule.templateEn || "")
    .replace(/\{\{customerName\}\}/g, customerName)
    .replace(/\{\{company\}\}/g, thread.company || "your team")
    .replace(/\{\{senderName\}\}/g, senderName || "Sales Team")
    .replace(/\{\{subjectShort\}\}/g, subjectShort);
  if (instruction.trim()) {
    body = `${body.trim()}\n\n[Note to adjust before sending / 补充要求]: ${instruction.trim()}`;
  }
  return body.trim();
}

export async function generateMuseHumanReplyDraft(params: {
  thread: MuseMailThread;
  messages: MuseMailMessage[];
  rules: MuseReplyRule[];
  requestedRuleId?: string;
  instruction?: string;
  previousDraft?: string;
  editedDraft?: string;
  senderName: string;
}): Promise<MuseReplyDraftResult> {
  const {
    thread,
    messages,
    rules,
    requestedRuleId = "auto",
    instruction = "",
    previousDraft = "",
    editedDraft = "",
    senderName
  } = params;
  const isReviseMode = Boolean(editedDraft.trim());
  const matchedRule = pickBestReplyRule(rules, requestedRuleId, thread, messages, `${instruction} ${editedDraft}`);
  const rawSub = (thread.subjectLatest || "Your 3D Filament Inquiry").trim();
  const defaultSubject = /^re:/i.test(rawSub) ? rawSub : `Re: ${rawSub}`;
  const commitmentsChecked = (thread.aiAnalysis?.museCommitments || []).filter(Boolean).slice(0, 5);
  const fallbackBody = isReviseMode
    ? editedDraft.trim()
    : renderTemplateFallback(matchedRule, thread, senderName, instruction);

  const fallbackResult: MuseReplyDraftResult = {
    subject: defaultSubject,
    bodyText: fallbackBody,
    zhSummary: isReviseMode
      ? `已保留你在草稿中的修改内容（当前未连接在线 AI 模型；接入 AI 模型后将自动把改动与中文备注融写成连贯英文并全篇润色）。`
      : `已按规则「${matchedRule.name}」生成草稿（本地规则模板）；${commitmentsChecked.length ? `已提示核对 ${commitmentsChecked.length} 条历史承诺` : "无历史冲突承诺"}，可直接修改后点「按修改重新生成」。`,
    matchedRuleId: matchedRule.id,
    matchedRuleName: matchedRule.name,
    commitmentsChecked,
    modelName: "rule-template-fallback"
  };

  const aiConfig = pickEnabledAiConfig(thread.teamId);
  if (!aiConfig) return fallbackResult;

  const glossary = await getGlossaryEntries().catch(() => []);
  const glossaryBlock = glossary.length
    ? `\n【NexFab 3D耗材专业术语表（请统一使用以下标准英文译法）】\n${glossary.slice(0, 15).map((g) => `- ${g.zh} => ${g.en}`).join("\n")}\n`
    : "";

  const recentMessages = messages.slice(-10);
  const transcript = recentMessages
    .map((m, idx) => {
      const body = (m.bodyText || "").replace(/\s+/g, " ").trim().slice(0, 800);
      return `#${idx + 1} [${directionTag(m.direction)}] (${m.sentAt || ""})${m.museRuleName ? ` [规则:${m.museRuleName}]` : ""}\nFrom: ${m.fromEmail}\nSubject: ${m.subject}\nBody: ${body}`;
    })
    .join("\n---\n");

  const reviseSection = isReviseMode
    ? `\n【★ 核心任务：按业务员修改重新生成整封邮件（最高优先级）】
业务员刚刚在上一版草稿上直接做了修改（可能改了价格、数量、交期、贸易条款，或者在正文里直接插了一句中文修改意见）。
请你务必：
1. 仔细对比「上一版草稿」与「业务员修改后内容」，100% 严格保留业务员修改的所有数字、条款、增删要点和意图；
2. 若业务员在草稿中夹杂了中文修改备注，请无缝翻译并融写成地道自然的商务英文，不要保留生硬的中文备注；
3. 重新通顺整封邮件的上下文、逻辑与语气，并确保符合公司规则、不与历史承诺冲突。

【上一版草稿】：
${previousDraft.trim() || "（无）"}

【业务员修改后内容】：
${editedDraft.trim()}`
    : "";

  const prompt = `你是 NexFab（3D 打印耗材外贸工厂）的资深外贸业务经理，现在业务员 ${senderName} 已从 Muse 自动回复「人工接管」该客户，请严格按照命中规则${isReviseMode ? "并基于业务员的修改意见重新生成" : "起草"}一封可以直接发送的英文商务回复邮件。

【命中回复规则】
- 规则名称：${matchedRule.name}${glossaryBlock}
- 语气风格：${matchedRule.tone}
- 必含要点：${matchedRule.requiredPoints}
- 禁区红线：${matchedRule.forbiddenPoints}
- 参考结构：
${matchedRule.templateEn}

【客户与会话上下文】
- 客户公司：${thread.company || "未知"}
- 客户联系人：${thread.customerName || "未知"} (${thread.customerEmail})
- 我方发件人：${senderName} (${thread.mailbox})
- 当前阶段：${thread.stageLabel || "沟通中"} / 意向等级：${thread.intentGrade || "未评级"}
- Muse 历史已承诺/已报价事项（务必保持口径一致，绝不自相矛盾）：
${commitmentsChecked.length ? commitmentsChecked.map((c, i) => `${i + 1}. ${c}`).join("\n") : "无"}
${instruction.trim() ? `\n【业务员额外补充指令（最高优先级，请自然融入英文正文）】\n${instruction.trim()}` : ""}${reviseSection}

【历史往来邮件】
${transcript || "（暂无历史正文）"}

请严格只输出一个合法 JSON 对象（不要 markdown 代码块，不要多余解释）：
{
  "subject": "英文邮件主题（保留 Re: 风格）",
  "bodyText": "地道、简洁、可直接发送的英文商务回复正文（含称呼与 ${senderName} 署名；如有缺失具体数字用 [请填入: XXX] 标出）",
  "zhSummary": "40~90字中文摘要，说明${isReviseMode ? "本次吸收了业务员哪些修改点、如何重新组织整封邮件" : "这封草稿的核心回应内容、遵循了哪些规则、如何与 Muse 历史承诺保持一致"}"
}`;

  try {
    const res = await callAiModelResilient(aiConfig, prompt, 14_000, 38_000, 1400);
    const parsed = extractJsonObject(res.content) as Record<string, unknown> | null;
    if (!parsed || typeof parsed !== "object") return fallbackResult;
    const bodyText = String(parsed.bodyText || "").trim();
    if (!bodyText) return fallbackResult;
    return {
      subject: String(parsed.subject || "").trim() || defaultSubject,
      bodyText,
      zhSummary: String(parsed.zhSummary || "").trim() || (isReviseMode
        ? `已根据你的修改重新生成整封回复草稿，请核对后发送。`
        : `已由 AI 按规则「${matchedRule.name}」生成回复草稿，请核对后发送。`),
      matchedRuleId: matchedRule.id,
      matchedRuleName: matchedRule.name,
      commitmentsChecked,
      modelName: res.model || aiConfig.model
    };
  } catch {
    return fallbackResult;
  }
}
