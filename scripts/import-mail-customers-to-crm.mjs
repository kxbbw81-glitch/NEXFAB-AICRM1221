/**
 * === CUSTOM: 将「邮件协同 · 分析」中全部真实人工互动客户按 A/B/C 分级批量导入 CRM「客户管理」===
 */
const CRM_URL = (process.env.CRM_BASE_URL || "http://192.168.1.10:4188").replace(/\/+$/, "");

const TLD_COUNTRY_MAP = {
  de: "德国", pl: "波兰", pt: "葡萄牙", at: "奥地利", nl: "荷兰", fr: "法国",
  uk: "英国", gr: "希腊", it: "意大利", ie: "爱尔兰", se: "瑞典", si: "斯洛文尼亚",
  fi: "芬兰", lt: "立陶宛", lv: "拉脱维亚", es: "西班牙", be: "比利时", cz: "捷克",
  sk: "斯洛伐克", hu: "匈牙利", ro: "罗马尼亚", bg: "保加利亚", dk: "丹麦", no: "挪威",
  ch: "瑞士", hr: "克罗地亚", rs: "塞尔维亚", ee: "爱沙尼亚", cy: "塞浦路斯",
  us: "美国", ca: "加拿大", au: "澳大利亚", nz: "新西兰", mx: "墨西哥", br: "巴西",
  ae: "阿联酋", sa: "沙特", jp: "日本", kr: "韩国", sg: "新加坡", my: "马来西亚",
  in: "印度", za: "南非", tr: "土耳其", il: "以色列", ua: "乌克兰"
};

function inferCountry(thread) {
  if (thread.country && thread.country !== "待确认" && thread.country !== "未知") {
    return thread.country;
  }
  const domain = String(thread.customerDomain || "").toLowerCase();
  if (domain.endsWith(".co.uk")) return "英国";
  if (domain.endsWith(".com.au")) return "澳大利亚";
  if (domain.endsWith(".com.br")) return "巴西";
  const parts = domain.split(".");
  const tld = parts[parts.length - 1];
  if (tld && TLD_COUNTRY_MAP[tld]) return TLD_COUNTRY_MAP[tld];
  if (tld === "eu") return "欧洲";
  return "待确认";
}

function inferGradeAndStage(thread) {
  const ai = thread.aiAnalysis;
  const rawGrade = String(thread.intentGrade || ai?.intentGrade || "").toUpperCase();
  let grade = "C";
  if (rawGrade === "A" || (thread.messageCount >= 4 && thread.inboundCount >= 2)) {
    grade = "A";
  } else if (rawGrade === "B" || thread.messageCount >= 2) {
    grade = "B";
  }

  let stage = "询盘";
  const rawStage = String(thread.stageLabel || ai?.stage || "");
  if (/逼单|下单|订单|合同|成交/.test(rawStage)) stage = "报价";
  else if (/报价|比价/.test(rawStage)) stage = "报价";
  else if (/样品|试样/.test(rawStage)) stage = "寄样";
  else if (grade === "A") stage = "报价";
  else if (grade === "B") stage = "需求沟通";

  const health = grade === "A" ? 88 : grade === "B" ? 75 : 62;
  return { grade, stage, health };
}

function buildCompanyName(thread) {
  const raw = String(thread.company || "").trim();
  if (raw && !raw.includes("@")) return raw;
  const domain = String(thread.customerDomain || "").toLowerCase();
  const isFreeMail = /^(gmail|yahoo|hotmail|outlook|live|icloud|qq|163|126|gmx|web|wp|o2)\./i.test(domain);
  if (domain && !isFreeMail) {
    return domain.replace(/\.[a-z]{2,}(\.[a-z]{2,})?$/i, "").toUpperCase() + ` (${domain})`;
  }
  return thread.customerName || thread.customerEmail;
}

async function main() {
  const email = process.env.CRM_ADMIN_EMAIL || "superadmin@goodjob.com";
  const password = process.env.CRM_ADMIN_PASSWORD || "";
  if (!password) throw new Error("请通过环境变量 CRM_ADMIN_PASSWORD 传入管理员密码");

  const loginResp = await fetch(`${CRM_URL}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password })
  });
  if (!loginResp.ok) throw new Error(`CRM 登录失败: HTTP ${loginResp.status}`);
  const { token } = await loginResp.json();
  const hdr = { "Content-Type": "application/json", Authorization: `Bearer ${token}` };

  const ovResp = await fetch(`${CRM_URL}/api/muse-mail/overview`, { headers: hdr });
  if (!ovResp.ok) throw new Error(`获取邮件协同会话失败: HTTP ${ovResp.status}`);
  const { threads } = await ovResp.json();

  const cusResp = await fetch(`${CRM_URL}/api/customers?scope=team`, { headers: hdr });
  const existingCustomers = cusResp.ok ? ((await cusResp.json()).customers || []) : [];
  const existingEmails = new Set(existingCustomers.map((c) => String(c.email || "").trim().toLowerCase()).filter(Boolean));

  console.log(`[客户导入与分级] 邮件协同真实互动客户共 ${threads.length} 位，CRM 现有客户 ${existingCustomers.length} 位...`);

  const counts = { A: 0, B: 0, C: 0, created: 0, skipped: 0, failed: 0 };

  for (const t of threads) {
    const custEmail = String(t.customerEmail || "").trim().toLowerCase();
    if (!custEmail) continue;
    if (existingEmails.has(custEmail)) {
      counts.skipped++;
      continue;
    }

    const company = buildCompanyName(t);
    const country = inferCountry(t);
    const { grade, stage, health } = inferGradeAndStage(t);
    const ai = t.aiAnalysis;

    const noteParts = [
      `[邮件沟通归档] 接待邮箱：${t.mailbox || "—"}｜往来 ${t.messageCount} 封（来信 ${t.inboundCount} / 发信 ${t.museReplyCount}）`,
      `最新主题：${t.subjectLatest || ""}`,
      ai?.summary ? `AI 客户复盘：${ai.summary}` : "",
      ai?.customerNeeds?.length ? `核心需求：${ai.customerNeeds.join("；")}` : "",
      ai?.museCommitments?.length ? `此前已承诺/报价：${ai.museCommitments.join("；")}` : "",
      ai?.nextActions?.length ? `下一步建议：${ai.nextActions.join("；")}` : ""
    ].filter(Boolean);

    const payload = {
      company,
      companyFullName: company,
      country,
      contact: t.customerName || custEmail.split("@")[0],
      email: custEmail,
      website: t.customerDomain && !/^(gmail|yahoo|hotmail|outlook|icloud|qq|163)\./i.test(t.customerDomain) ? `https://${t.customerDomain}` : "",
      grade,
      stage,
      health,
      source: `邮件沟通导入 (${t.mailbox || "Hostinger"})`,
      contactRemark: `AI 阶段：${t.stageLabel || stage}｜往来 ${t.messageCount} 封`.slice(0, 480),
      otherNotes: noteParts.join("\n").slice(0, 1950),
      nextReminder: grade === "A" ? "明天 10:00" : ""
    };

    const createResp = await fetch(`${CRM_URL}/api/customers`, {
      method: "POST",
      headers: hdr,
      body: JSON.stringify(payload)
    });

    if (createResp.ok) {
      counts.created++;
      counts[grade]++;
      existingEmails.add(custEmail);
    } else if (createResp.status === 409) {
      counts.skipped++;
    } else {
      counts.failed++;
      console.error(`  [失败] ${company} <${custEmail}>: HTTP ${createResp.status} ${await createResp.text()}`);
    }
  }

  console.log(`[客户导入与分级完成] 新增 ${counts.created} 位（A级: ${counts.A} / B级: ${counts.B} / C级: ${counts.C}），跳过已存在 ${counts.skipped} 位，失败 ${counts.failed} 位。`);
}

main().catch((err) => {
  console.error("[ERROR]", err instanceof Error ? err.message : err);
  process.exit(1);
});
