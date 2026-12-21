// === CUSTOM: Multi-Email Thread AI Customer Analysis Engine ===
import { callAiModelResilient, extractJsonObject } from "./ai-model-runtime.js";
import { getStore } from "./store.js";
import type { AiModelConfig, MuseMailMessage, MuseMailThread, MuseThreadAiAnalysis } from "./types.js";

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

function buildHeuristicAnalysis(thread: MuseMailThread, messages: MuseMailMessage[]): MuseThreadAiAnalysis {
  const allInbound = messages.filter((m) => m.direction === "inbound");
  const allMuse = messages.filter((m) => m.direction === "outbound_muse");
  const fullText = messages.map((m) => `${m.subject}\n${m.bodyText}`).join("\n").toLowerCase();

  const hasPriceSignal = /price|quote|quotation|fob|cif|ddp|usd|discount|target price|报价|单价|折扣|便宜|moq/.test(fullText);
  const hasSampleSignal = /sample|trial|test|spool|样品|试样|寄样/.test(fullText);
  const hasOrderSignal = /order|po\b|proforma|pi\b|invoice|payment|deposit|lead time|下单|合同|付款|交期/.test(fullText);
  const hasRiskSignal = /complaint|damaged|broken|refund|delay|too expensive|competitor|cheaper|投诉|太贵|破损|退款|竞争对手/.test(fullText);

  let intentGrade: "A" | "B" | "C" = "C";
  let stage = "初次询盘";
  if (hasOrderSignal || (hasPriceSignal && allInbound.length >= 2)) {
    intentGrade = "A";
    stage = hasOrderSignal ? "逼单 / 确认订单" : "多轮比价 / 方案洽谈";
  } else if (hasSampleSignal || hasPriceSignal || allInbound.length >= 2) {
    intentGrade = "B";
    stage = hasSampleSignal ? "样品评估" : "需求沟通";
  }

  const customerNeeds: string[] = [];
  if (hasPriceSignal) customerNeeds.push("客户关注报价方案、阶梯价或贸易条款（FOB/CIF/DDP）");
  if (hasSampleSignal) customerNeeds.push("客户有打样/试样需求，需核对免费样品与运费政策");
  if (hasOrderSignal) customerNeeds.push("客户已问及正式 PI、交期或付款方式，具备成交信号");
  if (!customerNeeds.length) customerNeeds.push(`已往来 ${messages.length} 封邮件，建议阅读最新一封确认具体产品型号与采购量`);

  const museCommitments: string[] = [];
  for (const m of allMuse.slice(-3)) {
    const snippet = (m.bodyText || m.subject || "").replace(/\s+/g, " ").trim().slice(0, 120);
    if (snippet) {
      museCommitments.push(`${m.museRuleName ? `[规则: ${m.museRuleName}] ` : ""}${snippet}${snippet.length >= 120 ? "..." : ""}`);
    }
  }
  if (!museCommitments.length) museCommitments.push("Muse 尚未发出自动回复或未记录承诺内容");

  const risksAndBlockers: string[] = [];
  if (hasRiskSignal) risksAndBlockers.push("邮件中出现价格异议、竞品对比或售后风险关键词，建议人工介入核实");
  if (allMuse.length >= 3 && thread.humanReplyCount === 0) {
    risksAndBlockers.push(`Muse 已连续自动回复 ${allMuse.length} 次且尚无业务员介入，存在口径僵化风险`);
  }

  const suggestTakeover = intentGrade === "A" || hasRiskSignal || allMuse.length >= 3;
  const suggestTakeoverReason = hasRiskSignal
    ? "检测到压价/异议或售后风险，建议立刻人工接管"
    : intentGrade === "A"
      ? "客户已进入高意向报价/下单阶段，建议业务员人工接管并用快速报价台出正式方案"
      : allMuse.length >= 3
        ? "多轮自动回复已达 3 次，建议业务员介入推进成交"
        : "";

  const nextActions: string[] = [];
  if (suggestTakeover) nextActions.push("点击「一键人工接管」暂停 Muse 自动回复，由业务员亲自跟进");
  if (hasPriceSignal || hasSampleSignal) nextActions.push("前往「快速报价台」核算含运费落地价并生成正式报价单 / PI");
  nextActions.push("核对右侧 Muse 已承诺事项，确保人工回复与此前口径一致");

  return {
    intentGrade,
    stage,
    summary: `${thread.company || thread.customerEmail} 共往来 ${messages.length} 封邮件（客户 ${allInbound.length} 封 / Muse 自动回 ${allMuse.length} 封），当前处于「${stage}」。`,
    customerNeeds,
    museCommitments,
    risksAndBlockers,
    nextActions,
    suggestTakeover,
    suggestTakeoverReason,
    analyzedMessageCount: messages.length,
    modelName: "heuristic-fallback",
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

# Core Rules & Guardrails（核心规则与 v6.9 红线）
1. 严禁幻觉：绝对不可编造产品单价、运费、交期、库存或公司收款银行账号。若上下文未提供，必须用 [待销售填入: XXX] 占位。
2. 报价有效期与汇率风控：默认汇率 6.65，报价有效期 7 天。若历史报价已超 7 天，必须在 risksAndBlockers 强制提示“报价已过期，需复核汇率与成本”，禁止直接建议转 PI。
3. 贸易条款红线（v6.9）：对外回信永不提「海运/铁运 DDP 双清包税」；大货统一只报 EXW 中山 / FOB 深圳或广州产品裸价，国际运费单独核算。
4. 隐性变更捕捉：仔细核对客户最新邮件与上一版报价/PI 的差异（型号、颜色SKU、数量、包装、贸易术语、付款方式、交期），逐条写入 diffItems。
5. 水单与财务防呆：检测到付款凭证/水单时，强制核查：①金额是否匹配（含银行扣费差额）；②付款人抬头是否与 PI 客户一致（不一致需索要第三方付款声明）；③提醒“财务确认到账前严禁安排发货或放单”。
6. 邮件草稿风格：按客户来信语言撰写（默认地道商务英语），简洁专业、推动下一步成交。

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
