/**
 * === CUSTOM: 生成《nexfab 供应商建档与批量导入标准模板.xlsx》+ 批量导入现有供应商到 CRM ===
 */
import fs from "node:fs";
import path from "node:path";
import XLSX from "xlsx-js-style";

const CRM_URL = (process.env.CRM_BASE_URL || "http://192.168.1.10:4188").replace(/\/+$/, "");

const EXISTING_SUPPLIERS = [
  {
    code: "SUP-KLD",
    company: "科雷迪",
    companyFullName: "科雷迪（1688 3D打印耗材源头厂）",
    country: "中国",
    category: "3D打印耗材（PLA/PETG/ABS等）",
    contact: "待补充",
    phone: "",
    email: "",
    wechat: "",
    website: "https://1688.com",
    address: "待补充",
    paymentTerm: "待确认（参考价为CNY，税票待核实）",
    leadTimeDays: 7,
    grade: "A",
    status: "active",
    source: "1688 整理表（2026-12-02）",
    remark: "已整理 18 商品 / 183 SKU（科雷迪1688产品SKU颜色整理_2026-12-02.xlsx）；SKU前缀 KLD。"
  },
  {
    code: "SUP-CDW",
    company: "彩多屋",
    companyFullName: "彩多屋（1688 3D打印耗材源头厂）",
    country: "中国",
    category: "3D打印耗材（全系列多色/特种料）",
    contact: "待补充",
    phone: "",
    email: "",
    wechat: "",
    website: "https://1688.com",
    address: "待补充",
    paymentTerm: "待确认（参考价为CNY，税票待核实）",
    leadTimeDays: 7,
    grade: "A",
    status: "active",
    source: "1688 整理表（2026-12-03）",
    remark: "已整理 30 商品 / 669 SKU（彩多屋1688产品SKU颜色整理_2026-12-03.xlsx）；SKU前缀 CDW，含129条非标准耗材。"
  },
  {
    code: "SUP-QFSJ",
    company: "启富塑胶",
    companyFullName: "启富塑胶（1688 3D耗材/塑胶源头厂）",
    country: "中国",
    category: "3D打印耗材 / 塑胶原料",
    contact: "待补充",
    phone: "",
    email: "",
    wechat: "",
    website: "https://1688.com",
    address: "待补充",
    paymentTerm: "待确认",
    leadTimeDays: 7,
    grade: "B",
    status: "evaluating",
    source: "1688 整理表（2026-12-07）",
    remark: "已收集产品表：启富塑胶1688产品SKU颜色整理_2026-12-07.xlsx（709KB），待补充联系人、开票税率与阶梯价。"
  },
  {
    code: "SUP-DEJIE",
    company: "德洁集团",
    companyFullName: "德洁集团",
    country: "中国",
    category: "制造配套 / 2025产品画册目录",
    contact: "待补充",
    phone: "",
    email: "",
    wechat: "",
    website: "",
    address: "待补充",
    paymentTerm: "待确认",
    leadTimeDays: 10,
    grade: "B",
    status: "evaluating",
    source: "2025 产品画册",
    remark: "已收集资料：德洁集团2025产品画册.pdf，待补充具体对接人、含税报价单与起订量。"
  },
  {
    code: "SUP-APEXMIC",
    company: "艾派克 APEXMIC",
    companyFullName: "APEXMIC（打印机耗材芯片）",
    country: "中国",
    category: "打印机耗材芯片（Inkjet / Laserjet 芯片）",
    contact: "待补充",
    phone: "",
    email: "",
    wechat: "",
    website: "",
    address: "广东珠海",
    paymentTerm: "待确认",
    leadTimeDays: 5,
    grade: "A",
    status: "active",
    source: "产品目录（桌面-打印机耗材）",
    remark: "已收集目录：APEXMIC_Inkjet_Chip_Catalogue.xlsx、APEXMIC_Laserjet_Chip_Catalogue.xlsx。"
  },
  {
    code: "SUP-MATURE",
    company: "珠海美图科技 Mature Tech",
    companyFullName: "Zhuhai Mature Technology Co., Ltd.",
    country: "中国",
    category: "打印机耗材与芯片（碳粉 / 墨盒 / 芯片）",
    contact: "待补充",
    phone: "",
    email: "",
    wechat: "",
    website: "",
    address: "广东珠海",
    paymentTerm: "待确认",
    leadTimeDays: 7,
    grade: "A",
    status: "active",
    source: "2026 产品目录（桌面-打印机耗材）",
    remark: "已收集目录：ZhuhaiMatureTechnologycatalogue2026 oct(1).xlsx 及 Inkjet/Laserjet 芯片目录。"
  },
  {
    code: "SUP-STARINK",
    company: "Starink 兼容打印耗材",
    companyFullName: "Starink Printer Supplies Line",
    country: "中国",
    category: "打印耗材（兼容碳粉 / 墨盒 / 墨水 / 标签纸）",
    contact: "待补充",
    phone: "",
    email: "",
    wechat: "",
    website: "",
    address: "广东珠海",
    paymentTerm: "待确认",
    leadTimeDays: 7,
    grade: "B",
    status: "active",
    source: "nexfab 官网合作产品线",
    remark: "nexfab 打印耗材外销合作产线（Toner / Inkjet / Labels / Paper），待补齐商务联系人与阶梯成本。"
  }
];

function buildTemplateWorkbook() {
  const wb = XLSX.utils.book_new();

  // Sheet 1: 标准批量导入表
  const headers = [
    "供应商编码(选填)",
    "供应商简称(必填)",
    "营业执照全称",
    "国家/地区",
    "主营产品大类",
    "业务联系人",
    "联系电话",
    "联系邮箱",
    "微信/企微",
    "官网/1688店铺",
    "工厂/发货地址",
    "结算与开票方式",
    "常规交期(天)",
    "等级(A/B/C/D)",
    "状态(active/evaluating/paused)",
    "来源渠道",
    "备注与资质(MOQ/OEM/证书/税点)"
  ];

  const sampleRows = EXISTING_SUPPLIERS.map((s) => [
    s.code,
    s.company,
    s.companyFullName,
    s.country,
    s.category,
    s.contact,
    s.phone,
    s.email,
    s.wechat,
    s.website,
    s.address,
    s.paymentTerm,
    s.leadTimeDays,
    s.grade,
    s.status,
    s.source,
    s.remark
  ]);

  const ws1 = XLSX.utils.aoa_to_sheet([headers, ...sampleRows]);
  ws1["!cols"] = [
    { wch: 16 }, { wch: 22 }, { wch: 30 }, { wch: 12 }, { wch: 28 },
    { wch: 14 }, { wch: 16 }, { wch: 24 }, { wch: 16 }, { wch: 28 },
    { wch: 24 }, { wch: 26 }, { wch: 13 }, { wch: 14 }, { wch: 24 },
    { wch: 22 }, { wch: 46 }
  ];

  // 美化表头（nexfab 品牌蓝 #2f6bff）
  for (let c = 0; c < headers.length; c++) {
    const addr = XLSX.utils.encode_cell({ r: 0, c });
    if (ws1[addr]) {
      ws1[addr].s = {
        font: { bold: true, color: { rgb: "FFFFFF" }, sz: 11 },
        fill: { fgColor: { rgb: c === 1 ? "1D4FD8" : "0C1220" } },
        alignment: { horizontal: "center", vertical: "center", wrapText: true }
      };
    }
  }
  XLSX.utils.book_append_sheet(wb, ws1, "供应商批量导入表");

  // Sheet 2: 供应商准入需提供资料清单
  const checklistRows = [
    ["模块", "必须提供的资料项", "具体要求 / 格式", "用途说明", "是否必填"],
    ["1. 主体与财务资质", "营业执照副本扫描件", "PDF / 高清图片（加盖公章）", "核验主体合法性、写入营业执照全称", "必填"],
    ["1. 主体与财务资质", "开票与收款信息", "可开13%专票/普票说明、对公账号、税点差", "外贸出口退税核算与财务打款", "必填"],
    ["2. 产品与阶梯报价", "标准产品目录与阶梯价表", "Excel（含未税/含13%专票价、10/100/500/1000+阶梯）", "导入 CRM 产品库与快速报价台核价", "必填"],
    ["2. 产品与阶梯报价", "SKU 编码、颜色与型号清单", "明确直径/克重/线轴材质（纸盘/塑盘/无盘）", "避免颜色/规格混淆，支撑快速报价", "必填"],
    ["3. 物流与包装参数", "单件净重 / 毛重 / 彩盒尺寸 / 外箱箱规", "N.W.(kg)、G.W.(kg)、外箱长宽高(cm)、每箱装箱数", "计算海运/空运体积重、装柜量与 DDP 运费", "必填"],
    ["3. 物流与包装参数", "HS 编码与报关要素", "8-10位参考 HS 编码、材质成分说明", "外贸报关与出口单证（PI/CI/PL）", "建议提供"],
    ["4. 质量与合规认证", "产品检测报告与认证", "ISO 9001 / RoHS / REACH(SVHC) / CE / UL / MSDS", "欧美客户准入、快速报价台一键附证", "重点必填"],
    ["4. 质量与合规认证", "物性表 TDS & 打印参数", "PDF 或 Excel（熔融指数、拉伸强度、推荐喷嘴/热床温度）", "客户技术答疑与高阶工程料推销", "重点必填"],
    ["5. 交付与 OEM 政策", "起订量 MOQ 与常规交期", "现货交期、定制色 MOQ、贴牌包装 MOQ 与打样费/退样政策", "核对业务员报价底线与交期承诺", "必填"],
    ["6. 营销与验厂素材", "产品高清白底图 & 工厂实拍", "无水印 PNG/JPG、产线/质检/仓库视频或照片", "用于官网展示、客户背景背书与报价单插图", "选填"]
  ];
  const ws2 = XLSX.utils.aoa_to_sheet(checklistRows);
  ws2["!cols"] = [{ wch: 20 }, { wch: 28 }, { wch: 46 }, { wch: 36 }, { wch: 12 }];
  for (let c = 0; c < 5; c++) {
    const addr = XLSX.utils.encode_cell({ r: 0, c });
    if (ws2[addr]) {
      ws2[addr].s = {
        font: { bold: true, color: { rgb: "FFFFFF" }, sz: 11 },
        fill: { fgColor: { rgb: "2F6BFF" } },
        alignment: { horizontal: "center", vertical: "center" }
      };
    }
  }
  XLSX.utils.book_append_sheet(wb, ws2, "新供应商准入资料清单");

  return wb;
}

async function importRowsToCrm(rows, token) {
  let created = 0;
  let skipped = 0;
  let failed = 0;
  for (const row of rows) {
    const resp = await fetch(`${CRM_URL}/api/suppliers`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`
      },
      body: JSON.stringify(row)
    });
    if (resp.ok) {
      created++;
      console.log(`  [新增] ${row.code || ""} ${row.company}`);
    } else if (resp.status === 409) {
      skipped++;
      console.log(`  [已存在跳过] ${row.company}`);
    } else {
      failed++;
      console.error(`  [失败] ${row.company}: HTTP ${resp.status} ${await resp.text()}`);
    }
  }
  return { created, skipped, failed };
}

function parseExcelFile(filePath) {
  const wb = XLSX.readFile(filePath);
  const ws = wb.Sheets[wb.SheetNames[0]];
  const rows = XLSX.utils.sheet_to_json(ws, { defval: "" });
  const pick = (r, keys) => {
    for (const k of keys) {
      if (r[k] !== undefined && String(r[k]).trim() !== "") return String(r[k]).trim();
    }
    return "";
  };
  return rows
    .map((r) => {
      const company = pick(r, ["供应商简称(必填)", "供应商名称", "company"]);
      if (!company) return null;
      const gradeRaw = pick(r, ["等级(A/B/C/D)", "等级", "grade"]).toUpperCase();
      const statusRaw = pick(r, ["状态(active/evaluating/paused)", "状态", "status"]).toLowerCase();
      const leadDays = Number(pick(r, ["常规交期(天)", "交期", "leadTimeDays"]));
      return {
        code: pick(r, ["供应商编码(选填)", "编码", "code"]) || undefined,
        company,
        companyFullName: pick(r, ["营业执照全称", "公司全称", "companyFullName"]),
        country: pick(r, ["国家/地区", "国家", "country"]) || "中国",
        category: pick(r, ["主营产品大类", "主营品类", "category"]),
        contact: pick(r, ["业务联系人", "联系人", "contact"]),
        phone: pick(r, ["联系电话", "电话", "phone"]),
        email: pick(r, ["联系邮箱", "邮箱", "email"]),
        wechat: pick(r, ["微信/企微", "微信", "wechat"]),
        website: pick(r, ["官网/1688店铺", "官网", "website"]),
        address: pick(r, ["工厂/发货地址", "地址", "address"]),
        paymentTerm: pick(r, ["结算与开票方式", "付款方式", "paymentTerm"]),
        leadTimeDays: Number.isFinite(leadDays) && leadDays >= 0 ? Math.round(leadDays) : undefined,
        grade: ["A", "B", "C", "D"].includes(gradeRaw) ? gradeRaw : "B",
        status: ["active", "evaluating", "paused"].includes(statusRaw) ? statusRaw : "evaluating",
        source: pick(r, ["来源渠道", "来源", "source"]) || "Excel批量导入",
        remark: pick(r, ["备注与资质(MOQ/OEM/证书/税点)", "备注", "remark"])
      };
    })
    .filter(Boolean);
}

async function main() {
  const args = process.argv.slice(2);
  const repoTemplatesDir = path.resolve("templates");
  fs.mkdirSync(repoTemplatesDir, { recursive: true });
  const repoTemplatePath = path.join(repoTemplatesDir, "nexfab_供应商批量导入标准模板.xlsx");
  const desktopTemplatePath = "C:/Users/Administrator/Desktop/nexfab_供应商批量导入标准模板.xlsx";

  // 1. 若未指定 --file，则生成标准模板（含已有 7 家示例）
  const fileIdx = args.indexOf("--file");
  let rowsToImport = EXISTING_SUPPLIERS;
  if (fileIdx >= 0 && args[fileIdx + 1]) {
    const excelPath = path.resolve(args[fileIdx + 1]);
    console.log(`[供应商批量导入] 读取 Excel: ${excelPath}`);
    rowsToImport = parseExcelFile(excelPath);
  } else {
    const wb = buildTemplateWorkbook();
    XLSX.writeFile(wb, repoTemplatePath);
    try { XLSX.writeFile(wb, desktopTemplatePath); } catch {}
    console.log(`[模板已生成] ${repoTemplatePath}`);
    console.log(`[桌面副本]   ${desktopTemplatePath}`);
  }

  if (args.includes("--template-only")) return;

  const email = process.env.CRM_ADMIN_EMAIL || "superadmin@goodjob.com";
  const password = process.env.CRM_ADMIN_PASSWORD || "";
  if (!password) {
    throw new Error("请通过环境变量 CRM_ADMIN_PASSWORD 传入管理员密码");
  }
  const loginResp = await fetch(`${CRM_URL}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password })
  });
  if (!loginResp.ok) throw new Error(`CRM 登录失败: HTTP ${loginResp.status}`);
  const { token } = await loginResp.json();

  console.log(`[供应商批量导入] 开始导入 ${rowsToImport.length} 家供应商到 ${CRM_URL}...`);
  const summary = await importRowsToCrm(rowsToImport, token);
  console.log(`[供应商批量导入完成] 新增 ${summary.created} 家，跳过重复 ${summary.skipped} 家，失败 ${summary.failed} 家。`);
}

main().catch((err) => {
  console.error("[ERROR]", err instanceof Error ? err.message : err);
  process.exit(1);
});
