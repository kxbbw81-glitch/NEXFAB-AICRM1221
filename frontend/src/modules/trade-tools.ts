// === CUSTOM: Foreign Trade Toolkit (Migrated from tradehubkit.com: 单证生成 / 计算换算 / 查询验证，不含服装鞋码) ===
import { escapeHtml, qs } from "./shared";
import { toast } from "./ui";

type ToolCategory = "all" | "doc" | "calc" | "query";

interface TradeToolDef {
  id: string;
  cat: Exclude<ToolCategory, "all">;
  icon: string;
  title: string;
  desc: string;
}

const TRADE_TOOLS: TradeToolDef[] = [
  // 1. 单证与物料生成
  { id: "doc-pi-ci", cat: "doc", icon: "🧾", title: "PI / CI 发票生成", desc: "形式发票与商业发票一键切换，自动汇总金额与英文大写，支持打印" },
  { id: "doc-pl", cat: "doc", icon: "📦", title: "装箱单 Packing List", desc: "多行箱数、净重、毛重、体积 CBM 自动汇总，实时预览打印" },
  { id: "doc-sc-po", cat: "doc", icon: "📜", title: "销售合同 SC / 采购单 PO", desc: "标准中英文外贸条款、付款与装运港模板，直接打印签章" },
  { id: "doc-quote-dn", cat: "doc", icon: "📋", title: "报价单 / 送货单生成", desc: "快速出具标准英文报价单或国内送货单，含 7 天有效期条款" },
  { id: "doc-marks", cat: "doc", icon: "🏷️", title: "外贸唛头 Shipping Marks", desc: "正唛 + 侧唛箱号、净毛重、尺码、防潮易碎标识一键生成打印" },
  { id: "doc-signature", cat: "doc", icon: "✍️", title: "外贸邮件签名生成", desc: "专业双栏 HTML 英文商务签名，一键复制贴入邮箱或 Muse" },

  // 2. 计算换算（已剔除服装鞋码）
  { id: "calc-incoterms", cat: "calc", icon: "🚢", title: "FOB / CIF / DDP 换算", desc: "按出厂价、退税、运保费、汇率与利润率一键核算各贸易术语报价" },
  { id: "calc-profit", cat: "calc", icon: "💹", title: "外贸利润 & 出口退税", desc: "含税采购、13% 增值税、退税率与换汇成本精准测算净利与毛利率" },
  { id: "calc-duty", cat: "calc", icon: "🏛️", title: "进口关税 & VAT 估算", desc: "输入 CIF 货值、关税率与目的国 VAT，秒算完税总落地成本" },
  { id: "calc-volweight", cat: "calc", icon: "✈️", title: "空运/快递体积重计算", desc: "÷5000 / ÷6000 体积重与实重自动取大，支持多箱 CBM 与运费估算" },
  { id: "calc-fx", cat: "calc", icon: "💱", title: "多币种汇率换算", desc: "USD / EUR / GBP / AUD / CAD / JPY / HKD / RMB 双向即时换算" },
  { id: "calc-units", cat: "calc", icon: "📐", title: "公英制外贸单位换算", desc: "长度、重量、体积、温度双向换算（附 3D 耗材 1.75mm/1kg 快捷参考）" },
  { id: "calc-lc", cat: "calc", icon: "🏦", title: "L/C 信用证交单期计算", desc: "根据装船日 B/L Date、交单期限与效期自动核算最晚交单日" },
  { id: "calc-timezone", cat: "calc", icon: "🕒", title: "全球客户时差 & 最佳发信", desc: "同步显示欧美日澳中东实时时间，绿灯标注客户上班黄金窗口" },

  // 3. 查询验证
  { id: "query-hs", cat: "query", icon: "🔎", title: "HS 编码速查", desc: "内置 3D 打印耗材/设备/芯片/原料及外贸高频 HS 编码与退税率" },
  { id: "query-customs", cat: "query", icon: "📑", title: "报关参数代码查询", desc: "单一窗口常用贸易方式、成交方式、运输方式、包装种类代码速查" },
  { id: "query-dial", cat: "query", icon: "🌍", title: "国际区号 & 国家代码", desc: "35+ 主流外贸国 ISO 代码、国际电话区号、货币、主力港口与电压" },
  { id: "query-vat", cat: "query", icon: "💳", title: "各国 VAT / 税率速查", desc: "欧美澳加日及新兴市场标准 VAT/GST 税率、免税起征点与税号要求" },
  { id: "query-holidays", cat: "query", icon: "📅", title: "全球外贸节假日查询", desc: "欧美日韩中东南美全年公共假日与备货错峰节点速查" },
  { id: "query-email", cat: "query", icon: "✅", title: "客户邮箱批量校验", desc: "批量校验语法、区分企业邮箱与免费邮箱、自动提取官网与角色号预警" },
  { id: "query-terms", cat: "query", icon: "📘", title: "外贸术语 & 缩写速查", desc: "Incoterms 2020 责任划分及 B/L、CO、T/T、L/C、TDS 等高频缩写" }
];

const HS_DATA = [
  { code: "3916909000", name: "3D打印耗材丝（PLA/PETG/PA/ABS 等其他塑料单丝 >1mm）", en: "3D Printing Filament (Monofilament >1mm, PLA/PETG/PA/TPU)", refund: "13%", reg: "无特殊监管" },
  { code: "3916200000", name: "氯乙烯聚合物制单丝/条/杆（PVC 类线材）", en: "Monofilament of polymers of vinyl chloride", refund: "13%", reg: "无特殊监管" },
  { code: "3916901000", name: "聚酰胺（尼龙 PA6/PA12/PAHT）单丝", en: "Monofilament of polyamides (Nylon)", refund: "13%", reg: "无特殊监管" },
  { code: "8485200000", name: "塑料或橡胶增材制造机器（FDM/SLA 3D打印机）", en: "Additive manufacturing machines for plastics (3D Printer)", refund: "13%", reg: "法检/机电审视" },
  { code: "8485909000", name: "3D打印机零部件（喷嘴/挤出机/热床/主板）", en: "Parts of additive manufacturing machines", refund: "13%", reg: "无特殊监管" },
  { code: "8443999090", name: "打印机耗材芯片 / 墨盒碳粉盒零件", en: "Printer cartridge chips & consumables parts", refund: "13%", reg: "注意品牌知识产权" },
  { code: "3215190000", name: "喷墨打印机用墨水（彩色/黑色）", en: "Printing ink for inkjet printers", refund: "13%", reg: "危包/MSDS鉴定" },
  { code: "3707902000", name: "激光打印机用碳粉（化学制剂）", en: "Toner powder for laser printers", refund: "13%", reg: "MSDS非危鉴定" },
  { code: "3907700000", name: "初级形状聚乳酸（PLA 粒子原料）", en: "Poly(lactic acid) in primary forms", refund: "13%", reg: "无特殊监管" },
  { code: "3903309000", name: "初级形状 ABS 树脂粒子", en: "ABS copolymers in primary forms", refund: "13%", reg: "无特殊监管" },
  { code: "6815110000", name: "碳纤维（CF 短切纤维/增强料）", en: "Carbon fibres", refund: "13%", reg: "注意两用物项核查" },
  { code: "4819100000", name: "瓦楞纸或纸板制的箱、盒、匣（外贸包装纸箱）", en: "Cartons, boxes and cases of corrugated paperboard", refund: "13%", reg: "木托盘需熏蒸IPPC" }
];

const CUSTOMS_CODES = [
  { group: "贸易方式", code: "0110", name: "一般贸易", note: "最常用 B2B 正式出口报关，可正常申请出口退税" },
  { group: "贸易方式", code: "9710", name: "跨境电商 B2B 直接出口", note: "跨境平台/独立站 B2B 订单出口" },
  { group: "贸易方式", code: "9810", name: "跨境电商出口海外仓", note: "先发往美国/欧洲海外仓再分拨销售" },
  { group: "贸易方式", code: "3010", name: "货样广告品 A", note: "有进出口经营权企业寄送的免费样品" },
  { group: "贸易方式", code: "0615", name: "进料对口", note: "进料加工贸易" },
  { group: "成交方式", code: "1", name: "CIF（成本+保险+运费）", note: "报关单需同时填运费和保费" },
  { group: "成交方式", code: "2", name: "C&F / CFR（成本+运费）", note: "报关单需填运费，保费不填" },
  { group: "成交方式", code: "3", name: "FOB（装运港船上交货）", note: "外贸最常用，报关单运费/保费免填" },
  { group: "成交方式", code: "7", name: "EXW（工厂交货）", note: "需填境内段杂费或按报关行指导折算" },
  { group: "运输方式", code: "2", name: "水路运输（海运）", note: "整柜 FCL / 拼箱 LCL" },
  { group: "运输方式", code: "5", name: "航空运输（空运/快递）", note: "空派 DDP / DHL / FedEx / UPS" },
  { group: "运输方式", code: "4", name: "铁路运输", note: "中欧班列卡航/铁派" },
  { group: "包装种类", code: "22", name: "纸制或纤维板制盒/箱（纸箱）", note: "Carton（3D耗材标准外箱）" },
  { group: "包装种类", code: "92", name: "再生木托 / 胶合板托盘", note: "免熏蒸出口托盘推荐" }
];

const COUNTRY_DIAL_DATA = [
  { cn: "美国", en: "United States", iso: "US / USA", dial: "+1", cur: "USD", port: "Los Angeles / Long Beach / New York", volt: "120V / 60Hz (A/B)" },
  { cn: "德国", en: "Germany", iso: "DE / DEU", dial: "+49", cur: "EUR", port: "Hamburg / Bremerhaven", volt: "230V / 50Hz (C/F)" },
  { cn: "英国", en: "United Kingdom", iso: "GB / GBR", dial: "+44", cur: "GBP", port: "Felixstowe / Southampton", volt: "230V / 50Hz (G)" },
  { cn: "法国", en: "France", iso: "FR / FRA", dial: "+33", cur: "EUR", port: "Le Havre / Marseille", volt: "230V / 50Hz (C/E)" },
  { cn: "意大利", en: "Italy", iso: "IT / ITA", dial: "+39", cur: "EUR", port: "Genoa / La Spezia", volt: "230V / 50Hz (C/F/L)" },
  { cn: "西班牙", en: "Spain", iso: "ES / ESP", dial: "+34", cur: "EUR", port: "Valencia / Barcelona", volt: "230V / 50Hz (C/F)" },
  { cn: "荷兰", en: "Netherlands", iso: "NL / NLD", dial: "+31", cur: "EUR", port: "Rotterdam", volt: "230V / 50Hz (C/F)" },
  { cn: "波兰", en: "Poland", iso: "PL / POL", dial: "+48", cur: "PLN", port: "Gdansk / Gdynia", volt: "230V / 50Hz (C/E)" },
  { cn: "捷克", en: "Czech Republic", iso: "CZ / CZE", dial: "+420", cur: "CZK", port: "经汉堡/鹿特丹转运", volt: "230V / 50Hz (C/E)" },
  { cn: "加拿大", en: "Canada", iso: "CA / CAN", dial: "+1", cur: "CAD", port: "Vancouver / Montreal", volt: "120V / 60Hz (A/B)" },
  { cn: "澳大利亚", en: "Australia", iso: "AU / AUS", dial: "+61", cur: "AUD", port: "Sydney / Melbourne", volt: "230V / 50Hz (I)" },
  { cn: "日本", en: "Japan", iso: "JP / JPN", dial: "+81", cur: "JPY", port: "Tokyo / Yokohama / Osaka", volt: "100V / 50-60Hz (A/B)" },
  { cn: "韩国", en: "South Korea", iso: "KR / KOR", dial: "+82", cur: "KRW", port: "Busan / Incheon", volt: "220V / 60Hz (C/F)" },
  { cn: "阿联酋", en: "UAE", iso: "AE / ARE", dial: "+971", cur: "AED", port: "Jebel Ali (Dubai)", volt: "230V / 50Hz (G)" },
  { cn: "沙特阿拉伯", en: "Saudi Arabia", iso: "SA / SAU", dial: "+966", cur: "SAR", port: "Jeddah / Dammam", volt: "230V / 60Hz (G)" },
  { cn: "巴西", en: "Brazil", iso: "BR / BRA", dial: "+55", cur: "BRL", port: "Santos / Paranagua", volt: "127/220V (N)" },
  { cn: "墨西哥", en: "Mexico", iso: "MX / MEX", dial: "+52", cur: "MXN", port: "Manzanillo / Veracruz", volt: "127V / 60Hz (A/B)" },
  { cn: "新加坡", en: "Singapore", iso: "SG / SGP", dial: "+65", cur: "SGD", port: "Singapore", volt: "230V / 50Hz (G)" },
  { cn: "马来西亚", en: "Malaysia", iso: "MY / MYS", dial: "+60", cur: "MYR", port: "Port Klang", volt: "240V / 50Hz (G)" },
  { cn: "印度", en: "India", iso: "IN / IND", dial: "+91", cur: "INR", port: "Nhava Sheva / Chennai", volt: "230V / 50Hz (D/M)" }
];

const VAT_DATA = [
  { country: "美国 (US)", vat: "0% 联邦 VAT（各州销售税 0%~10.25%）", threshold: "$800（注意 301/对等关税变化）", tip: "商业进口需 EIN / SSN；3D打印耗材重点核对 301 关税及 DDP 包税渠道" },
  { country: "德国 (DE)", vat: "19% VAT", threshold: "€0（取消 €22 免税，€150 下免关税仍征 VAT）", tip: "必须提供收件人 EORI 号及 VAT 号；包装需关注德国包装法 LUCID" },
  { country: "英国 (GB)", vat: "20% VAT", threshold: "£135（以下平台/卖家代缴，以上清关缴）", tip: "脱欧后需独立 GB EORI 号，不可用欧盟 EORI" },
  { country: "法国 (FR)", vat: "20% VAT", threshold: "€0（€150 以下免关税）", tip: "需提供法国 VAT / EORI；高货值建议走双清包税 DDP" },
  { country: "意大利 (IT)", vat: "22% VAT", threshold: "€0（€150 以下免关税）", tip: "清关较严，务必在商业发票写明收件人 Partita IVA / Codice Fiscale" },
  { country: "荷兰 (NL)", vat: "21% VAT", threshold: "€0（€150 以下免关税）", tip: "欧洲主要递延清关口岸，支持 Article 23 VAT 递延" },
  { country: "澳大利亚 (AU)", vat: "10% GST", threshold: "AUD 1,000（以上征关税+GST）", tip: "木质包装检疫极严，出口托盘务必使用免熏蒸胶合板" },
  { country: "加拿大 (CA)", vat: "5% GST（部分省合并 HST 13%~15%）", threshold: "CAD 20（快递低起征点）", tip: "商业件建议提供收件人 BN / RM 进口账号" },
  { country: "日本 (JP)", vat: "10% 消费税", threshold: "JPY 10,000", tip: "商业发票需写清品名材质用途，切忌低报" },
  { country: "巴西 (BR)", vat: "综合税负高（关税+ICMS 等常达 60%+）", threshold: "几乎无商业免税额度", tip: "所有包裹必须提供收件人 CNPJ（公司）或 CPF（个人）税号，否则必退件" },
  { country: "阿联酋 (AE)", vat: "5% VAT", threshold: "AED 300", tip: "发票及产地证 CO 规范要求高，大货建议提前确认是否需贸促会认证" }
];

const HOLIDAY_DATA = [
  { region: "🇺🇸 美国", month: "1月/7月/11月/12月", items: "元旦(1/1)、阵亡将士纪念日(5月尾)、独立日(7/4)、感恩节(11月第4周四)、黑五网一、圣诞(12/25)" },
  { region: "🇪🇺 欧洲（德/法/意/英）", month: "4月/7-8月/12月", items: "复活节(3-4月连休4天)、7-8月欧洲暑期大休假（回复极慢）、圣诞新年(12/20-1/5 普遍停工)" },
  { region: "🇯🇵 日本", month: "1月/5月/8月", items: "新年(1/1-1/3)、黄金周(4/29-5/5)、盂兰盆节(8/13-8/16)" },
  { region: "🇦🇺 澳大利亚", month: "1月/4月/12月", items: "国庆日(1/26)、澳新军团日(4/25)、圣诞及节礼日(12/25-1/2 长假)" },
  { region: "🇸🇦 中东（阿联酋/沙特）", month: "斋月/开斋节/宰牲节", items: "伊斯兰历斋月期间工作时间缩短；周五为公休日（部分国家改周六日），开斋节与宰牲节连休 4-7 天" },
  { region: "🇧🇷 巴西 / 拉美", month: "2月/12月", items: "巴西狂欢节(2-3月停摆约1周)、圣周(4月)、圣诞新年(12月下旬)" }
];

const TRADE_TERMS_DATA = [
  { term: "EXW", full: "Ex Works（工厂交货）", desc: "卖方在工厂交货即可，买方承担装车、出口报关、全部国际运费与风险。" },
  { term: "FOB", full: "Free On Board（装运港船上交货）", desc: "卖方负责国内运费与出口报关并将货装上买方指定船只，越过船舷后风险转移给买方。" },
  { term: "CFR", full: "Cost and Freight（成本加运费）", desc: "卖方承担出口报关及至目的港海运费，但货物装船后风险即转移给买方（不含保险）。" },
  { term: "CIF", full: "Cost, Insurance and Freight（成本+保险+运费）", desc: "卖方承担至目的港的海运费及基础货运险，装船后风险仍归买方。" },
  { term: "DAP", full: "Delivered at Place（目的地交货）", desc: "卖方送到买方指定目的地（不含卸货与进口清关关税）。" },
  { term: "DDP", full: "Delivered Duty Paid（完税后交货）", desc: "卖方包办全程门到门运输、进口清关与全部关税/VAT，3D耗材中小单最受欢迎。" },
  { term: "PI / CI / PL", full: "Proforma Invoice / Commercial Invoice / Packing List", desc: "形式发票（确认订单付款用）/ 商业发票（清关收汇用）/ 装箱单（毛净重体积明细）。" },
  { term: "B/L / AWB", full: "Bill of Lading / Air Waybill", desc: "海运提单（物权凭证，可正本或电放 Telex Release）/ 空运单（非物权凭证）。" },
  { term: "T/T", full: "Telegraphic Transfer（电汇）", desc: "NexFab 标准付款方式：通常 30% 定金安排生产，70% 见提单副本或出货前付清。" },
  { term: "L/C", full: "Letter of Credit（信用证）", desc: "银行信用担保，需严格做到「单单一致、单证一致」，并在交单期内交单。" },
  { term: "TDS / MSDS / RoHS", full: "技术参数表 / 化学品安全说明书 / 欧盟环保指令", desc: "3D 打印耗材出口欧美 B2B 客户必查的核心合规与物性文件。" }
];

const FX_RATES_TO_RMB: Record<string, { label: string; rate: number }> = {
  USD: { label: "美元 USD", rate: 6.65 },
  EUR: { label: "欧元 EUR", rate: 7.25 },
  GBP: { label: "英镑 GBP", rate: 8.55 },
  AUD: { label: "澳元 AUD", rate: 4.38 },
  CAD: { label: "加元 CAD", rate: 4.82 },
  JPY: { label: "日元 JPY", rate: 0.044 },
  HKD: { label: "港币 HKD", rate: 0.855 },
  RMB: { label: "人民币 RMB", rate: 1 }
};

const ttState = {
  cat: "all" as ToolCategory,
  activeToolId: "doc-pi-ci"
};

function numToEnWords(amount: number): string {
  const n = Math.max(0, Number(amount) || 0);
  const whole = Math.floor(n);
  const cents = Math.round((n - whole) * 100);
  const ones = ["ZERO", "ONE", "TWO", "THREE", "FOUR", "FIVE", "SIX", "SEVEN", "EIGHT", "NINE", "TEN", "ELEVEN", "TWELVE", "THIRTEEN", "FOURTEEN", "FIFTEEN", "SIXTEEN", "SEVENTEEN", "EIGHTEEN", "NINETEEN"];
  const tens = ["", "", "TWENTY", "THIRTY", "FORTY", "FIFTY", "SIXTY", "SEVENTY", "EIGHTY", "NINETY"];
  const below1000 = (x: number): string => {
    if (x === 0) return "";
    if (x < 20) return ones[x];
    if (x < 100) return tens[Math.floor(x / 10)] + (x % 10 ? " " + ones[x % 10] : "");
    return ones[Math.floor(x / 100)] + " HUNDRED" + (x % 100 ? " AND " + below1000(x % 100) : "");
  };
  let w = "";
  if (whole === 0) w = "ZERO";
  else {
    const scales = ["", " THOUSAND", " MILLION", " BILLION"];
    let rem = whole;
    let i = 0;
    while (rem > 0) {
      const chunk = rem % 1000;
      if (chunk) w = below1000(chunk) + scales[i] + (w ? " " + w : "");
      rem = Math.floor(rem / 1000);
      i++;
    }
  }
  return cents > 0 ? `SAY US DOLLARS ${w} AND CENTS ${below1000(cents)} ONLY` : `SAY US DOLLARS ${w} ONLY`;
}

function printHtmlPaper(title: string, innerHtml: string) {
  const win = window.open("", "_blank", "width=960,height=780");
  if (!win) { toast("浏览器拦截了打印弹窗，请允许弹窗后重试"); return; }
  win.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>${escapeHtml(title)}</title>
    <style>
      body{font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Arial,sans-serif;padding:24px;color:#0f172a;font-size:12.5px;line-height:1.55;}
      h3{text-align:center;font-size:20px;margin:0 0 12px;letter-spacing:.05em;}
      table{width:100%;border-collapse:collapse;margin:12px 0;}
      th,td{border:1px solid #94a3b8;padding:6px 8px;text-align:left;}
      th{background:#f1f5f9;}
      .tt-mark-box{border:2px dashed #334155;padding:18px;font-family:monospace;display:grid;grid-template-columns:1fr 1fr;gap:18px;}
      @media print{body{padding:0;}}
    </style></head><body>${innerHtml}<script>window.onload=function(){window.print();}</script></body></html>`);
  win.document.close();
}

function renderActiveToolWorkspace(tool: TradeToolDef): string {
  const today = new Date().toISOString().slice(0, 10);

  switch (tool.id) {
    case "doc-pi-ci":
      return `
        <div class="tt-split">
          <div class="tt-form-grid">
            <label class="tt-field"><span>单证类型</span>
              <select id="ttDocType"><option value="PROFORMA INVOICE">形式发票 PROFORMA INVOICE (PI)</option><option value="COMMERCIAL INVOICE">商业发票 COMMERCIAL INVOICE (CI)</option></select>
            </label>
            <label class="tt-field"><span>单证编号</span><input id="ttDocNo" value="NF-${today.replace(/-/g, "")}-001" /></label>
            <label class="tt-field full"><span>卖方 Seller</span><input id="ttSeller" value="NexFab 3D Printing Materials Co., Ltd (Zhongshan, China)" /></label>
            <label class="tt-field full"><span>买方 Buyer</span><input id="ttBuyer" value="Euro3D Print GmbH · Munich, Germany" /></label>
            <label class="tt-field"><span>贸易条款</span><input id="ttTerm" value="DDP Munich (Valid 7 Days)" /></label>
            <label class="tt-field"><span>付款方式</span><input id="ttPay" value="T/T 30% Deposit, 70% Balance before Shipment" /></label>
            <label class="tt-field full"><span>明细行（每行格式：品名规格 | 数量 | 单价USD）</span>
              <textarea id="ttItems" rows="4">PLA+ 1.75mm 1kg Spool (Black/White) | 300 | 6.20
PAHT-CF 1.75mm 1kg Spool (Carbon Fiber) | 100 | 24.50</textarea>
            </label>
            <label class="tt-field"><span>运费 / 杂费 (USD)</span><input type="number" id="ttFreight" value="380" /></label>
            <label class="tt-field"><span>日期</span><input type="date" id="ttDate" value="${today}" /></label>
          </div>
          <div>
            <div class="tt-preview-paper" id="ttDocPreview"></div>
            <div style="margin-top:10px;display:flex;gap:8px;justify-content:flex-end;">
              <button class="btn btn-primary" type="button" id="ttPrintDocBtn">🖨 一键打印 / 另存 PDF</button>
            </div>
          </div>
        </div>`;

    case "doc-pl":
      return `
        <div class="tt-split">
          <div class="tt-form-grid">
            <label class="tt-field"><span>装箱单号</span><input id="ttPlNo" value="PL-${today.replace(/-/g, "")}-001" /></label>
            <label class="tt-field"><span>日期</span><input type="date" id="ttPlDate" value="${today}" /></label>
            <label class="tt-field full"><span>买方 Consignee</span><input id="ttPlBuyer" value="Euro3D Print GmbH · Munich, Germany" /></label>
            <label class="tt-field full"><span>装箱明细（每行：品名 | 箱数CTNS | 每箱卷数 | 单箱净重KG | 单箱毛重KG | 单箱CBM）</span>
              <textarea id="ttPlItems" rows="4">PLA+ 1.75mm 1kg Spool | 25 | 12 | 12.0 | 15.2 | 0.048
PAHT-CF 1.75mm 1kg Spool | 10 | 10 | 10.0 | 13.0 | 0.042</textarea>
            </label>
          </div>
          <div>
            <div class="tt-preview-paper" id="ttPlPreview"></div>
            <div style="margin-top:10px;display:flex;gap:8px;justify-content:flex-end;">
              <button class="btn btn-primary" type="button" id="ttPrintPlBtn">🖨 一键打印 / 另存 PDF</button>
            </div>
          </div>
        </div>`;

    case "doc-sc-po":
      return `
        <div class="tt-split">
          <div class="tt-form-grid">
            <label class="tt-field"><span>单证类型</span>
              <select id="ttScType"><option value="SALES CONTRACT">外贸销售合同 SALES CONTRACT (SC)</option><option value="PURCHASE ORDER">采购订单 PURCHASE ORDER (PO)</option></select>
            </label>
            <label class="tt-field"><span>合同/订单号</span><input id="ttScNo" value="SC-${today.replace(/-/g, "")}-001" /></label>
            <label class="tt-field full"><span>甲方 / 卖方</span><input id="ttScSeller" value="NexFab 3D Printing Materials Co., Ltd" /></label>
            <label class="tt-field full"><span>乙方 / 买方</span><input id="ttScBuyer" value="Client Trading GmbH" /></label>
            <label class="tt-field"><span>装运港</span><input id="ttScPol" value="Shenzhen, China" /></label>
            <label class="tt-field"><span>目的港</span><input id="ttScPod" value="Hamburg, Germany" /></label>
            <label class="tt-field"><span>交期</span><input id="ttScLead" value="Within 10–12 working days after deposit" /></label>
            <label class="tt-field"><span>付款条款</span><input id="ttScPay" value="T/T 30% Deposit, 70% before Shipment" /></label>
            <label class="tt-field full"><span>商品明细（品名 | 数量 | 单价USD）</span>
              <textarea id="ttScItems" rows="3">PLA+ 1.75mm 1kg Spool | 500 | 6.10
PETG 1.75mm 1kg Spool | 300 | 6.60</textarea>
            </label>
          </div>
          <div>
            <div class="tt-preview-paper" id="ttScPreview"></div>
            <div style="margin-top:10px;display:flex;gap:8px;justify-content:flex-end;">
              <button class="btn btn-primary" type="button" id="ttPrintScBtn">🖨 一键打印合同 / PO</button>
            </div>
          </div>
        </div>`;

    case "doc-quote-dn":
      return `
        <div class="tt-split">
          <div class="tt-form-grid">
            <label class="tt-field"><span>单证类型</span>
              <select id="ttQdType"><option value="QUOTATION SHEET">外贸报价单 QUOTATION SHEET</option><option value="DELIVERY NOTE">送货单 DELIVERY NOTE</option></select>
            </label>
            <label class="tt-field"><span>单号</span><input id="ttQdNo" value="QT-${today.replace(/-/g, "")}-001" /></label>
            <label class="tt-field full"><span>客户名称</span><input id="ttQdCustomer" value="Spline Arc LLC (Houston, USA)" /></label>
            <label class="tt-field"><span>有效期 / 交货方式</span><input id="ttQdValid" value="Valid for 7 days · DDP Air / Sea" /></label>
            <label class="tt-field"><span>联系人</span><input id="ttQdContact" value="NexFab Sales Team" /></label>
            <label class="tt-field full"><span>明细（品名 | 数量 | 单价USD）</span>
              <textarea id="ttQdItems" rows="3">PAHT-CF 1.75mm 1kg Spool | 50 | 25.00
ASA 1.75mm 1kg Spool | 100 | 9.20</textarea>
            </label>
          </div>
          <div>
            <div class="tt-preview-paper" id="ttQdPreview"></div>
            <div style="margin-top:10px;display:flex;gap:8px;justify-content:flex-end;">
              <button class="btn btn-primary" type="button" id="ttPrintQdBtn">🖨 一键打印 / 导出 PDF</button>
            </div>
          </div>
        </div>`;

    case "doc-marks":
      return `
        <div class="tt-split">
          <div class="tt-form-grid">
            <label class="tt-field"><span>买方缩写 / 订单号</span><input id="ttMkCode" value="EURO3D / PO-2026-88" /></label>
            <label class="tt-field"><span>目的港</span><input id="ttMkPort" value="HAMBURG, GERMANY" /></label>
            <label class="tt-field"><span>箱号范围</span><input id="ttMkCtn" value="1 - 50" /></label>
            <label class="tt-field"><span>品名 ITEM</span><input id="ttMkItem" value="3D PRINTING FILAMENT PLA+ 1.75MM" /></label>
            <label class="tt-field"><span>单箱净重 N.W. (KG)</span><input id="ttMkNw" value="12.0 KG" /></label>
            <label class="tt-field"><span>单箱毛重 G.W. (KG)</span><input id="ttMkGw" value="15.2 KG" /></label>
            <label class="tt-field full"><span>外箱尺寸 MEAS (CM)</span><input id="ttMkMeas" value="44 × 44 × 25 CM" /></label>
          </div>
          <div>
            <div class="tt-mark-box" id="ttMarkPreview"></div>
            <div style="margin-top:10px;display:flex;gap:8px;justify-content:flex-end;">
              <button class="btn btn-primary" type="button" id="ttPrintMarkBtn">🖨 打印唛头标签</button>
            </div>
          </div>
        </div>`;

    case "doc-signature":
      return `
        <div class="tt-split">
          <div class="tt-form-grid">
            <label class="tt-field"><span>英文名 / 姓名</span><input id="ttSigName" value="Xu Wei" /></label>
            <label class="tt-field"><span>职位 Title</span><input id="ttSigTitle" value="Sales Manager" /></label>
            <label class="tt-field full"><span>公司名称</span><input id="ttSigCo" value="NexFab 3D Printing Materials Co., Ltd" /></label>
            <label class="tt-field"><span>WhatsApp / 手机</span><input id="ttSigPhone" value="+86 185 2022 1190" /></label>
            <label class="tt-field"><span>邮箱 Email</span><input id="ttSigEmail" value="xuwei@nexfab3d.com" /></label>
            <label class="tt-field full"><span>官网 Website</span><input id="ttSigWeb" value="https://www.nexfab3d.com" /></label>
            <label class="tt-field full"><span>地址 Address</span><input id="ttSigAddr" value="Tanzhou Town, Zhongshan City, Guangdong, China" /></label>
          </div>
          <div>
            <div class="tt-preview-paper" id="ttSigPreview"></div>
            <div style="margin-top:10px;display:flex;gap:8px;justify-content:flex-end;">
              <button class="btn btn-primary" type="button" id="ttCopySigHtml">📋 复制签名 HTML 代码</button>
            </div>
          </div>
        </div>`;

    case "calc-incoterms":
      return `
        <div class="tt-form-grid">
          <label class="tt-field"><span>含税采购价 (RMB/件)</span><input type="number" id="ttIncCost" value="42" step="0.5" /></label>
          <label class="tt-field"><span>增值税率 (%)</span><input type="number" id="ttIncVat" value="13" step="1" /></label>
          <label class="tt-field"><span>出口退税率 (%)</span><input type="number" id="ttIncRefund" value="13" step="1" /></label>
          <label class="tt-field"><span>结汇汇率 (USD→RMB)</span><input type="number" id="ttIncFx" value="6.65" step="0.01" /></label>
          <label class="tt-field"><span>国内港杂/拖车/报关 (RMB/件)</span><input type="number" id="ttIncLocal" value="2.5" step="0.5" /></label>
          <label class="tt-field"><span>国际海/空运费 (USD/件)</span><input type="number" id="ttIncFreight" value="1.8" step="0.1" /></label>
          <label class="tt-field"><span>目标毛利率 (%)</span><input type="number" id="ttIncMargin" value="25" step="1" /></label>
          <label class="tt-field"><span>目的国清关关税估算 (USD/件)</span><input type="number" id="ttIncDuty" value="1.2" step="0.1" /></label>
        </div>
        <div class="tt-result-grid" id="ttIncResult"></div>`;

    case "calc-profit":
      return `
        <div class="tt-form-grid">
          <label class="tt-field"><span>含税采购总额 (RMB)</span><input type="number" id="ttPrCost" value="21000" /></label>
          <label class="tt-field"><span>外销总价 FOB (USD)</span><input type="number" id="ttPrRevUsd" value="4500" /></label>
          <label class="tt-field"><span>结汇汇率 (USD→RMB)</span><input type="number" id="ttPrFx" value="6.65" step="0.01" /></label>
          <label class="tt-field"><span>退税率 (%)</span><input type="number" id="ttPrRefund" value="13" /></label>
          <label class="tt-field"><span>国内运杂/报关/银行费 (RMB)</span><input type="number" id="ttPrExp" value="1800" /></label>
          <label class="tt-field"><span>增值税率 (%)</span><input type="number" id="ttPrVat" value="13" /></label>
        </div>
        <div class="tt-result-grid" id="ttPrResult"></div>`;

    case "calc-duty":
      return `
        <div class="tt-form-grid">
          <label class="tt-field"><span>CIF 申报货值 (USD)</span><input type="number" id="ttDuCif" value="3200" /></label>
          <label class="tt-field"><span>目的国进口关税率 (%)</span><input type="number" id="ttDuRate" value="6.5" step="0.1" /></label>
          <label class="tt-field"><span>目的国 VAT / GST 税率 (%)</span><input type="number" id="ttDuVat" value="19" step="0.5" /></label>
          <label class="tt-field"><span>清关代理杂费 (USD)</span><input type="number" id="ttDuFee" value="120" /></label>
        </div>
        <div class="tt-result-grid" id="ttDuResult"></div>`;

    case "calc-volweight":
      return `
        <div class="tt-form-grid">
          <label class="tt-field"><span>单箱长 L (cm)</span><input type="number" id="ttVwL" value="44" /></label>
          <label class="tt-field"><span>单箱宽 W (cm)</span><input type="number" id="ttVwW" value="44" /></label>
          <label class="tt-field"><span>单箱高 H (cm)</span><input type="number" id="ttVwH" value="25" /></label>
          <label class="tt-field"><span>单箱实重 G.W. (kg)</span><input type="number" id="ttVwGw" value="15.2" step="0.1" /></label>
          <label class="tt-field"><span>总箱数 (CTNS)</span><input type="number" id="ttVwQty" value="10" /></label>
          <label class="tt-field"><span>体积除数</span>
            <select id="ttVwDiv"><option value="5000">国际快递 DHL/FedEx/UPS (÷5000)</option><option value="6000">空运专线 / 航空普货 (÷6000)</option></select>
          </label>
          <label class="tt-field"><span>预估单价 (RMB/kg)</span><input type="number" id="ttVwPrice" value="38" /></label>
        </div>
        <div class="tt-result-grid" id="ttVwResult"></div>`;

    case "calc-fx":
      return `
        <div class="tt-form-grid">
          <label class="tt-field"><span>金额</span><input type="number" id="ttFxAmt" value="1000" step="10" /></label>
          <label class="tt-field"><span>源币种</span>
            <select id="ttFxFrom">${Object.entries(FX_RATES_TO_RMB).map(([k, v]) => `<option value="${k}" ${k === "USD" ? "selected" : ""}>${v.label}</option>`).join("")}</select>
          </label>
        </div>
        <div class="tt-result-grid" id="ttFxResult"></div>`;

    case "calc-units":
      return `
        <div class="tt-form-grid">
          <label class="tt-field"><span>换算类型</span>
            <select id="ttUnCat">
              <option value="weight">重量（kg / g / lb / oz）</option>
              <option value="length">长度（mm / cm / m / inch / ft）</option>
              <option value="volume">体积（CBM m³ / 立方英尺 cu.ft / 升 L）</option>
              <option value="temp">温度（°C / °F — 打印喷嘴/热床温度）</option>
            </select>
          </label>
          <label class="tt-field"><span>输入数值（主单位：kg / mm / CBM / °C）</span><input type="number" id="ttUnVal" value="1" step="0.1" /></label>
        </div>
        <div class="tt-result-grid" id="ttUnResult"></div>`;

    case "calc-lc":
      return `
        <div class="tt-form-grid">
          <label class="tt-field"><span>实际装船日 (B/L Date)</span><input type="date" id="ttLcBl" value="${today}" /></label>
          <label class="tt-field"><span>L/C 规定交单期限（天，UCP600 默认 21 天）</span><input type="number" id="ttLcDays" value="21" /></label>
          <label class="tt-field"><span>L/C 信用证有效期 (Expiry Date)</span><input type="date" id="ttLcExp" value="${new Date(Date.now() + 30 * 86400_000).toISOString().slice(0, 10)}" /></label>
        </div>
        <div class="tt-result-grid" id="ttLcResult"></div>`;

    case "calc-timezone":
      return `<div class="tt-clock-grid" id="ttTzGrid"></div>`;

    case "query-hs":
      return `
        <div class="tt-search-row">
          <input type="search" id="ttHsQuery" placeholder="输入品名、材质或编码搜索（如：PLA、3916、打印机、芯片、碳纤维）..." />
        </div>
        <div class="tt-table-wrap"><table class="tt-table"><thead><tr><th>HS 编码</th><th>中文品名</th><th>英文参考</th><th>退税率</th><th>监管/提示</th></tr></thead><tbody id="ttHsBody"></tbody></table></div>`;

    case "query-customs":
      return `
        <div class="tt-search-row">
          <input type="search" id="ttCuQuery" placeholder="搜索代码或名称（如：0110、9710、FOB、纸箱、海运）..." />
        </div>
        <div class="tt-table-wrap"><table class="tt-table"><thead><tr><th>分类</th><th>代码</th><th>名称</th><th>业务说明</th></tr></thead><tbody id="ttCuBody"></tbody></table></div>`;

    case "query-dial":
      return `
        <div class="tt-search-row">
          <input type="search" id="ttDiQuery" placeholder="搜索国家中英文、ISO 码或区号（如：德国、DE、+49、美国）..." />
        </div>
        <div class="tt-table-wrap"><table class="tt-table"><thead><tr><th>国家</th><th>英文</th><th>ISO</th><th>区号</th><th>货币</th><th>主要港口</th><th>电压/插头</th></tr></thead><tbody id="ttDiBody"></tbody></table></div>`;

    case "query-vat":
      return `
        <div class="tt-search-row">
          <input type="search" id="ttVatQuery" placeholder="搜索国家（如：德国、英国、美国、巴西、澳洲）..." />
        </div>
        <div class="tt-table-wrap"><table class="tt-table"><thead><tr><th>国家/地区</th><th>标准 VAT / GST</th><th>免税起征点</th><th>清关与税号注意</th></tr></thead><tbody id="ttVatBody"></tbody></table></div>`;

    case "query-holidays":
      return `
        <div class="tt-table-wrap"><table class="tt-table"><thead><tr><th>国家 / 地区</th><th>重点月份</th><th>主要节假日与外贸错峰提醒</th></tr></thead>
          <tbody>${HOLIDAY_DATA.map((h) => `<tr><td><b>${escapeHtml(h.region)}</b></td><td>${escapeHtml(h.month)}</td><td>${escapeHtml(h.items)}</td></tr>`).join("")}</tbody>
        </table></div>`;

    case "query-email":
      return `
        <label class="tt-field"><span>粘贴待验证的客户邮箱（每行一个，或用逗号分隔）</span>
          <textarea id="ttEmInput" rows="4" placeholder="john@euro3dprint.de&#10;info@printlab.co.uk&#10;buyer123@gmail.com&#10;invalid-email@">hello@splinearc.com
sales@3d-model-print.sk
buyer123@gmail.com
noreply@demo.com</textarea>
        </label>
        <div style="display:flex;gap:8px;"><button class="btn btn-primary" type="button" id="ttEmCheckBtn">✅ 立即批量校验 & 提取企业官网</button></div>
        <div class="tt-table-wrap"><table class="tt-table"><thead><tr><th>邮箱</th><th>语法</th><th>类型</th><th>风险提示</th><th>企业官网</th></tr></thead><tbody id="ttEmBody"></tbody></table></div>`;

    case "query-terms":
      return `
        <div class="tt-search-row">
          <input type="search" id="ttTmQuery" placeholder="搜索术语或缩写（如：DDP、FOB、B/L、T/T、TDS）..." />
        </div>
        <div class="tt-table-wrap"><table class="tt-table"><thead><tr><th>术语/缩写</th><th>英文全称</th><th>外贸实战解释</th></tr></thead><tbody id="ttTmBody"></tbody></table></div>`;

    default:
      return "";
  }
}

function bindToolLogic(mount: HTMLElement, toolId: string) {
  const val = (id: string) => (qs<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>(`#${id}`, mount)?.value || "").trim();
  const num = (id: string) => Number(val(id)) || 0;
  const onAny = (ids: string[], fn: () => void) => {
    ids.forEach((id) => {
      const el = qs<HTMLElement>(`#${id}`, mount);
      el?.addEventListener("input", fn);
      el?.addEventListener("change", fn);
    });
    fn();
  };

  if (toolId === "doc-pi-ci") {
    const update = () => {
      const lines = val("ttItems").split("\n").map((l) => l.split("|").map((s) => s.trim())).filter((p) => p[0]);
      let sub = 0;
      const rows = lines.map((p, i) => {
        const qty = Number(p[1]) || 0;
        const unit = Number(p[2]) || 0;
        const amt = qty * unit;
        sub += amt;
        return `<tr><td>${i + 1}</td><td>${escapeHtml(p[0])}</td><td>${qty}</td><td>$${unit.toFixed(2)}</td><td><b>$${amt.toFixed(2)}</b></td></tr>`;
      }).join("");
      const freight = num("ttFreight");
      const total = sub + freight;
      const html = `
        <h3>${escapeHtml(val("ttDocType"))}</h3>
        <div style="display:flex;justify-content:space-between;margin-bottom:8px;">
          <div><b>Seller:</b> ${escapeHtml(val("ttSeller"))}<br/><b>Buyer:</b> ${escapeHtml(val("ttBuyer"))}</div>
          <div style="text-align:right;"><b>No.:</b> ${escapeHtml(val("ttDocNo"))}<br/><b>Date:</b> ${escapeHtml(val("ttDate"))}</div>
        </div>
        <table><thead><tr><th>#</th><th>Description & Specification</th><th>Qty</th><th>Unit Price</th><th>Amount (USD)</th></tr></thead>
          <tbody>${rows}
            ${freight > 0 ? `<tr><td colspan="4" style="text-align:right;">Freight / Handling</td><td>$${freight.toFixed(2)}</td></tr>` : ""}
            <tr><td colspan="4" style="text-align:right;"><b>TOTAL AMOUNT</b></td><td><b>USD ${total.toFixed(2)}</b></td></tr>
          </tbody>
        </table>
        <p style="margin:6px 0;"><b>Amount in Words:</b> ${escapeHtml(numToEnWords(total))}</p>
        <p style="margin:4px 0;"><b>Trade Term:</b> ${escapeHtml(val("ttTerm"))} &nbsp;|&nbsp; <b>Payment:</b> ${escapeHtml(val("ttPay"))}</p>
      `;
      const prev = qs<HTMLElement>("#ttDocPreview", mount);
      if (prev) prev.innerHTML = html;
    };
    onAny(["ttDocType", "ttDocNo", "ttSeller", "ttBuyer", "ttTerm", "ttPay", "ttItems", "ttFreight", "ttDate"], update);
    qs<HTMLButtonElement>("#ttPrintDocBtn", mount)?.addEventListener("click", () => {
      printHtmlPaper(val("ttDocNo"), qs<HTMLElement>("#ttDocPreview", mount)?.innerHTML || "");
    });
  }

  if (toolId === "doc-pl") {
    const update = () => {
      const lines = val("ttPlItems").split("\n").map((l) => l.split("|").map((s) => s.trim())).filter((p) => p[0]);
      let totCtns = 0, totPcs = 0, totNw = 0, totGw = 0, totCbm = 0;
      const rows = lines.map((p, i) => {
        const ctns = Number(p[1]) || 0, per = Number(p[2]) || 0, nw = Number(p[3]) || 0, gw = Number(p[4]) || 0, cbm = Number(p[5]) || 0;
        const pcs = ctns * per, rNw = ctns * nw, rGw = ctns * gw, rCbm = ctns * cbm;
        totCtns += ctns; totPcs += pcs; totNw += rNw; totGw += rGw; totCbm += rCbm;
        return `<tr><td>${i + 1}</td><td>${escapeHtml(p[0])}</td><td>${ctns}</td><td>${pcs}</td><td>${rNw.toFixed(1)}</td><td>${rGw.toFixed(1)}</td><td>${rCbm.toFixed(3)}</td></tr>`;
      }).join("");
      const prev = qs<HTMLElement>("#ttPlPreview", mount);
      if (prev) prev.innerHTML = `
        <h3>PACKING LIST</h3>
        <div style="display:flex;justify-content:space-between;"><div><b>Consignee:</b> ${escapeHtml(val("ttPlBuyer"))}</div><div><b>No.:</b> ${escapeHtml(val("ttPlNo"))} · ${escapeHtml(val("ttPlDate"))}</div></div>
        <table><thead><tr><th>#</th><th>Goods Description</th><th>CTNS</th><th>Total Qty</th><th>N.W.(KG)</th><th>G.W.(KG)</th><th>CBM(m³)</th></tr></thead>
        <tbody>${rows}<tr><td colspan="2"><b>TOTAL</b></td><td><b>${totCtns}</b></td><td><b>${totPcs}</b></td><td><b>${totNw.toFixed(1)}</b></td><td><b>${totGw.toFixed(1)}</b></td><td><b>${totCbm.toFixed(3)}</b></td></tr></tbody></table>`;
    };
    onAny(["ttPlNo", "ttPlDate", "ttPlBuyer", "ttPlItems"], update);
    qs<HTMLButtonElement>("#ttPrintPlBtn", mount)?.addEventListener("click", () => {
      printHtmlPaper(val("ttPlNo"), qs<HTMLElement>("#ttPlPreview", mount)?.innerHTML || "");
    });
  }

  if (toolId === "doc-sc-po") {
    const update = () => {
      const lines = val("ttScItems").split("\n").map((l) => l.split("|").map((s) => s.trim())).filter((p) => p[0]);
      let tot = 0;
      const rows = lines.map((p, i) => {
        const q = Number(p[1]) || 0, u = Number(p[2]) || 0, a = q * u; tot += a;
        return `<tr><td>${i + 1}</td><td>${escapeHtml(p[0])}</td><td>${q}</td><td>$${u.toFixed(2)}</td><td>$${a.toFixed(2)}</td></tr>`;
      }).join("");
      const prev = qs<HTMLElement>("#ttScPreview", mount);
      if (prev) prev.innerHTML = `
        <h3>${escapeHtml(val("ttScType"))}</h3>
        <p><b>Contract No.:</b> ${escapeHtml(val("ttScNo"))} &nbsp;|&nbsp; <b>Seller:</b> ${escapeHtml(val("ttScSeller"))} &nbsp;|&nbsp; <b>Buyer:</b> ${escapeHtml(val("ttScBuyer"))}</p>
        <table><thead><tr><th>#</th><th>Commodity</th><th>Quantity</th><th>Unit Price</th><th>Total (USD)</th></tr></thead>
        <tbody>${rows}<tr><td colspan="4" style="text-align:right;"><b>GRAND TOTAL</b></td><td><b>USD ${tot.toFixed(2)}</b></td></tr></tbody></table>
        <p><b>Port of Loading:</b> ${escapeHtml(val("ttScPol"))} &nbsp;|&nbsp; <b>Destination:</b> ${escapeHtml(val("ttScPod"))}</p>
        <p><b>Time of Shipment:</b> ${escapeHtml(val("ttScLead"))} &nbsp;|&nbsp; <b>Payment:</b> ${escapeHtml(val("ttScPay"))}</p>
        <div style="display:flex;justify-content:space-between;margin-top:24px;"><span>Seller Signature: __________________</span><span>Buyer Signature: __________________</span></div>`;
    };
    onAny(["ttScType", "ttScNo", "ttScSeller", "ttScBuyer", "ttScPol", "ttScPod", "ttScLead", "ttScPay", "ttScItems"], update);
    qs<HTMLButtonElement>("#ttPrintScBtn", mount)?.addEventListener("click", () => {
      printHtmlPaper(val("ttScNo"), qs<HTMLElement>("#ttScPreview", mount)?.innerHTML || "");
    });
  }

  if (toolId === "doc-quote-dn") {
    const update = () => {
      const lines = val("ttQdItems").split("\n").map((l) => l.split("|").map((s) => s.trim())).filter((p) => p[0]);
      let tot = 0;
      const rows = lines.map((p, i) => {
        const q = Number(p[1]) || 0, u = Number(p[2]) || 0, a = q * u; tot += a;
        return `<tr><td>${i + 1}</td><td>${escapeHtml(p[0])}</td><td>${q}</td><td>$${u.toFixed(2)}</td><td>$${a.toFixed(2)}</td></tr>`;
      }).join("");
      const prev = qs<HTMLElement>("#ttQdPreview", mount);
      if (prev) prev.innerHTML = `
        <h3>${escapeHtml(val("ttQdType"))}</h3>
        <p><b>No.:</b> ${escapeHtml(val("ttQdNo"))} &nbsp;|&nbsp; <b>Customer:</b> ${escapeHtml(val("ttQdCustomer"))} &nbsp;|&nbsp; <b>Prepared By:</b> ${escapeHtml(val("ttQdContact"))}</p>
        <table><thead><tr><th>#</th><th>Item</th><th>Qty</th><th>Unit Price</th><th>Subtotal</th></tr></thead>
        <tbody>${rows}<tr><td colspan="4" style="text-align:right;"><b>TOTAL</b></td><td><b>USD ${tot.toFixed(2)}</b></td></tr></tbody></table>
        <p><b>Terms & Validity:</b> ${escapeHtml(val("ttQdValid"))}</p>`;
    };
    onAny(["ttQdType", "ttQdNo", "ttQdCustomer", "ttQdValid", "ttQdContact", "ttQdItems"], update);
    qs<HTMLButtonElement>("#ttPrintQdBtn", mount)?.addEventListener("click", () => {
      printHtmlPaper(val("ttQdNo"), qs<HTMLElement>("#ttQdPreview", mount)?.innerHTML || "");
    });
  }

  if (toolId === "doc-marks") {
    const update = () => {
      const prev = qs<HTMLElement>("#ttMarkPreview", mount);
      if (prev) prev.innerHTML = `
        <div>
          <div style="font-size:11px;color:#64748b;margin-bottom:6px;">MAIN MARK（正唛）</div>
          <div style="font-size:16px;font-weight:800;">${escapeHtml(val("ttMkCode"))}</div>
          <div>${escapeHtml(val("ttMkPort"))}</div>
          <div>C/NO.: ${escapeHtml(val("ttMkCtn"))}</div>
          <div>MADE IN CHINA</div>
        </div>
        <div>
          <div style="font-size:11px;color:#64748b;margin-bottom:6px;">SIDE MARK（侧唛）</div>
          <div>ITEM: ${escapeHtml(val("ttMkItem"))}</div>
          <div>N.W.: ${escapeHtml(val("ttMkNw"))}</div>
          <div>G.W.: ${escapeHtml(val("ttMkGw"))}</div>
          <div>MEAS: ${escapeHtml(val("ttMkMeas"))}</div>
          <div style="margin-top:8px;font-size:16px;">☂️ KEEP DRY &nbsp; ⬆️ THIS SIDE UP &nbsp; 🍷 FRAGILE</div>
        </div>`;
    };
    onAny(["ttMkCode", "ttMkPort", "ttMkCtn", "ttMkItem", "ttMkNw", "ttMkGw", "ttMkMeas"], update);
    qs<HTMLButtonElement>("#ttPrintMarkBtn", mount)?.addEventListener("click", () => {
      printHtmlPaper("Shipping Marks", `<div class="tt-mark-box">${qs<HTMLElement>("#ttMarkPreview", mount)?.innerHTML || ""}</div>`);
    });
  }

  if (toolId === "doc-signature") {
    const buildSig = () => `
      <table cellpadding="0" cellspacing="0" style="font-family:Arial,sans-serif;font-size:13px;color:#0f172a;border-collapse:collapse;">
        <tr>
          <td style="padding-right:14px;border-right:3px solid #2563eb;vertical-align:top;">
            <strong style="font-size:15px;color:#0f172a;">${escapeHtml(val("ttSigName"))}</strong><br/>
            <span style="color:#475569;font-size:12px;">${escapeHtml(val("ttSigTitle"))}</span><br/>
            <strong style="color:#2563eb;font-size:12.5px;">${escapeHtml(val("ttSigCo"))}</strong>
          </td>
          <td style="padding-left:14px;font-size:12px;color:#334155;line-height:1.6;">
            <div>WhatsApp / Tel: ${escapeHtml(val("ttSigPhone"))}</div>
            <div>Email: <a href="mailto:${escapeHtml(val("ttSigEmail"))}" style="color:#2563eb;">${escapeHtml(val("ttSigEmail"))}</a></div>
            <div>Web: <a href="${escapeHtml(val("ttSigWeb"))}" style="color:#2563eb;">${escapeHtml(val("ttSigWeb"))}</a></div>
            <div style="color:#64748b;">${escapeHtml(val("ttSigAddr"))}</div>
          </td>
        </tr>
      </table>`;
    const update = () => {
      const prev = qs<HTMLElement>("#ttSigPreview", mount);
      if (prev) prev.innerHTML = buildSig();
    };
    onAny(["ttSigName", "ttSigTitle", "ttSigCo", "ttSigPhone", "ttSigEmail", "ttSigWeb", "ttSigAddr"], update);
    qs<HTMLButtonElement>("#ttCopySigHtml", mount)?.addEventListener("click", async () => {
      await navigator.clipboard.writeText(buildSig().trim());
      toast("已复制邮件签名 HTML，可直接粘贴到邮箱签名设置");
    });
  }

  if (toolId === "calc-incoterms") {
    onAny(["ttIncCost", "ttIncVat", "ttIncRefund", "ttIncFx", "ttIncLocal", "ttIncFreight", "ttIncMargin", "ttIncDuty"], () => {
      const cost = num("ttIncCost"), vat = num("ttIncVat") / 100, ref = num("ttIncRefund") / 100;
      const fx = Math.max(0.01, num("ttIncFx")), local = num("ttIncLocal"), fr = num("ttIncFreight");
      const margin = Math.min(0.85, Math.max(0, num("ttIncMargin") / 100)), duty = num("ttIncDuty");
      const netCostRmb = cost - (cost / (1 + vat)) * ref + local;
      const fobUsd = (netCostRmb / fx) / (1 - margin);
      const cfrUsd = fobUsd + fr;
      const cifUsd = cfrUsd * 1.0033;
      const ddpUsd = cifUsd + duty;
      const box = qs<HTMLElement>("#ttIncResult", mount);
      if (box) box.innerHTML = `
        <div class="tt-result-box"><span>退税后净成本</span><b>¥${netCostRmb.toFixed(2)}</b><small>含国内港杂 ¥${local.toFixed(2)}</small></div>
        <div class="tt-result-box brand"><span>建议 FOB 单价</span><b>$${fobUsd.toFixed(2)}</b><small>毛利率 ${(margin * 100).toFixed(0)}%</small></div>
        <div class="tt-result-box"><span>建议 CFR 单价</span><b>$${cfrUsd.toFixed(2)}</b><small>含海/空运费 $${fr.toFixed(2)}</small></div>
        <div class="tt-result-box"><span>建议 CIF 单价</span><b>$${cifUsd.toFixed(2)}</b><small>含 110%×0.3% 基础保险</small></div>
        <div class="tt-result-box ok"><span>建议 DDP 门到门</span><b>$${ddpUsd.toFixed(2)}</b><small>含关税/清关 $${duty.toFixed(2)}</small></div>
        <div class="tt-result-box"><span>单件预期毛利</span><b>¥${(fobUsd * fx - netCostRmb).toFixed(2)}</b><small>按汇率 ${fx} 折算</small></div>`;
    });
  }

  if (toolId === "calc-profit") {
    onAny(["ttPrCost", "ttPrRevUsd", "ttPrFx", "ttPrRefund", "ttPrExp", "ttPrVat"], () => {
      const cost = num("ttPrCost"), revUsd = num("ttPrRevUsd"), fx = num("ttPrFx");
      const ref = num("ttPrRefund") / 100, exp = num("ttPrExp"), vat = num("ttPrVat") / 100;
      const revRmb = revUsd * fx;
      const refundRmb = (cost / (1 + vat)) * ref;
      const profitRmb = revRmb + refundRmb - cost - exp;
      const marginPct = revRmb > 0 ? (profitRmb / revRmb) * 100 : 0;
      const exchCost = revUsd > 0 ? (cost + exp - refundRmb) / revUsd : 0;
      const box = qs<HTMLElement>("#ttPrResult", mount);
      if (box) box.innerHTML = `
        <div class="tt-result-box brand"><span>结汇总收入</span><b>¥${revRmb.toFixed(0)}</b><small>$${revUsd.toFixed(0)} × ${fx}</small></div>
        <div class="tt-result-box"><span>预计出口退税</span><b>¥${refundRmb.toFixed(0)}</b><small>退税率 ${(ref * 100).toFixed(1)}%</small></div>
        <div class="tt-result-box ${profitRmb >= 0 ? "ok" : "danger"}"><span>实盘净利润</span><b>¥${profitRmb.toFixed(0)}</b><small>净毛利率 ${marginPct.toFixed(1)}%</small></div>
        <div class="tt-result-box ${exchCost > fx ? "danger" : "ok"}"><span>实际换汇成本</span><b>${exchCost.toFixed(3)}</b><small>低于汇率 ${fx} 即盈利</small></div>`;
    });
  }

  if (toolId === "calc-duty") {
    onAny(["ttDuCif", "ttDuRate", "ttDuVat", "ttDuFee"], () => {
      const cif = num("ttDuCif"), dr = num("ttDuRate") / 100, vr = num("ttDuVat") / 100, fee = num("ttDuFee");
      const duty = cif * dr;
      const vat = (cif + duty) * vr;
      const total = cif + duty + vat + fee;
      const box = qs<HTMLElement>("#ttDuResult", mount);
      if (box) box.innerHTML = `
        <div class="tt-result-box"><span>预计进口关税</span><b>$${duty.toFixed(2)}</b><small>CIF × ${(dr * 100).toFixed(1)}%</small></div>
        <div class="tt-result-box warn"><span>预计进口 VAT</span><b>$${vat.toFixed(2)}</b><small>(CIF + 关税) × ${(vr * 100).toFixed(1)}%</small></div>
        <div class="tt-result-box brand"><span>完税总落地成本</span><b>$${total.toFixed(2)}</b><small>含清关代理费 $${fee.toFixed(0)}</small></div>`;
    });
  }

  if (toolId === "calc-volweight") {
    onAny(["ttVwL", "ttVwW", "ttVwH", "ttVwGw", "ttVwQty", "ttVwDiv", "ttVwPrice"], () => {
      const l = num("ttVwL"), w = num("ttVwW"), h = num("ttVwH"), gw = num("ttVwGw"), qty = num("ttVwQty"), div = num("ttVwDiv") || 5000, price = num("ttVwPrice");
      const unitVolW = (l * w * h) / div;
      const totGw = gw * qty, totVolW = unitVolW * qty;
      const billW = Math.max(totGw, totVolW);
      const cbm = (l * w * h * qty) / 1_000_000;
      const estFee = billW * price;
      const box = qs<HTMLElement>("#ttVwResult", mount);
      if (box) box.innerHTML = `
        <div class="tt-result-box"><span>总实重 vs 总体积重</span><b>${totGw.toFixed(1)} / ${totVolW.toFixed(1)} kg</b><small>${totVolW > totGw ? "抛货（按体积重计费）" : "重货（按实重计费）"}</small></div>
        <div class="tt-result-box brand"><span>最终计费重</span><b>${billW.toFixed(1)} kg</b><small>总体积 ${cbm.toFixed(3)} CBM</small></div>
        <div class="tt-result-box ok"><span>预估空运/快递费</span><b>¥${estFee.toFixed(0)}</b><small>按 ¥${price}/kg 估算</small></div>`;
    });
  }

  if (toolId === "calc-fx") {
    onAny(["ttFxAmt", "ttFxFrom"], () => {
      const amt = num("ttFxAmt"), from = val("ttFxFrom") || "USD";
      const rmb = amt * (FX_RATES_TO_RMB[from]?.rate || 1);
      const box = qs<HTMLElement>("#ttFxResult", mount);
      if (box) box.innerHTML = Object.entries(FX_RATES_TO_RMB).map(([code, info]) => `
        <div class="tt-result-box ${code === from ? "brand" : ""}">
          <span>${info.label}</span>
          <b>${(rmb / info.rate).toLocaleString("en-US", { maximumFractionDigits: 2 })}</b>
          <small>1 ${code} ≈ ¥${info.rate}</small>
        </div>`).join("");
    });
  }

  if (toolId === "calc-units") {
    onAny(["ttUnCat", "ttUnVal"], () => {
      const cat = val("ttUnCat"), v = num("ttUnVal");
      let items: Array<[string, string, string]> = [];
      if (cat === "weight") {
        items = [["千克 (kg)", v.toFixed(3), "标准线盘 1kg/spool"], ["克 (g)", (v * 1000).toFixed(1), "1kg = 1000g"], ["磅 (lb)", (v * 2.20462).toFixed(3), "美国客户常用 2.2 lb/spool"], ["盎司 (oz)", (v * 35.274).toFixed(2), "小包装单位"]];
      } else if (cat === "length") {
        items = [["毫米 (mm)", v.toFixed(2), "耗材线径 1.75mm / 2.85mm"], ["厘米 (cm)", (v / 10).toFixed(3), "纸箱尺寸常用"], ["米 (m)", (v / 1000).toFixed(4), "1kg PLA ≈ 330m"], ["英寸 (inch)", (v / 25.4).toFixed(4), "1 inch = 25.4 mm"], ["英尺 (ft)", (v / 304.8).toFixed(4), "1 ft = 304.8 mm"]];
      } else if (cat === "volume") {
        items = [["立方米 (CBM m³)", v.toFixed(4), "20GP ≈ 28 CBM / 40HQ ≈ 68 CBM"], ["立方英尺 (cu.ft)", (v * 35.3147).toFixed(2), "欧美海运常用"], ["升 (L)", (v * 1000).toFixed(1), "1 CBM = 1000 L"]];
      } else {
        items = [["摄氏度 (°C)", `${v.toFixed(1)} °C`, "PLA 约 200°C / PAHT-CF 约 290°C"], ["华氏度 (°F)", `${(v * 9 / 5 + 32).toFixed(1)} °F`, "美国客户常用温度"]];
      }
      const box = qs<HTMLElement>("#ttUnResult", mount);
      if (box) box.innerHTML = items.map(([k, b, s]) => `<div class="tt-result-box"><span>${k}</span><b>${b}</b><small>${s}</small></div>`).join("");
    });
  }

  if (toolId === "calc-lc") {
    onAny(["ttLcBl", "ttLcDays", "ttLcExp"], () => {
      const blTs = Date.parse(val("ttLcBl"));
      const expTs = Date.parse(val("ttLcExp"));
      const days = num("ttLcDays") || 21;
      const box = qs<HTMLElement>("#ttLcResult", mount);
      if (!box || Number.isNaN(blTs)) return;
      const presTs = blTs + days * 86400_000;
      const finalTs = !Number.isNaN(expTs) ? Math.min(presTs, expTs) : presTs;
      const daysLeft = Math.ceil((finalTs - Date.now()) / 86400_000);
      const fmt = (ts: number) => new Date(ts).toISOString().slice(0, 10);
      box.innerHTML = `
        <div class="tt-result-box"><span>按交单期推算截止日</span><b>${fmt(presTs)}</b><small>装船日 + ${days} 天</small></div>
        <div class="tt-result-box brand"><span>最晚交单截止日（取早者）</span><b>${fmt(finalTs)}</b><small>不可晚于 L/C 有效期</small></div>
        <div class="tt-result-box ${daysLeft < 0 ? "danger" : daysLeft <= 5 ? "warn" : "ok"}"><span>距今剩余天数</span><b>${daysLeft} 天</b><small>${daysLeft < 0 ? "已逾期，请立即联系银行" : daysLeft <= 5 ? "即将截止，请加急交单" : "时间充裕"}</small></div>`;
    });
  }

  if (toolId === "calc-timezone") {
    const zones = [
      { label: "🇨🇳 中国北京", tz: "Asia/Shanghai" },
      { label: "🇺🇸 美国纽约 (美东)", tz: "America/New_York" },
      { label: "🇺🇸 美国洛杉矶 (美西)", tz: "America/Los_Angeles" },
      { label: "🇩🇪 德国柏林 / 慕尼黑", tz: "Europe/Berlin" },
      { label: "🇬🇧 英国伦敦", tz: "Europe/London" },
      { label: "🇦🇺 澳大利亚悉尼", tz: "Australia/Sydney" },
      { label: "🇯🇵 日本东京", tz: "Asia/Tokyo" },
      { label: "🇦🇪 阿联酋迪拜", tz: "Asia/Dubai" }
    ];
    const now = new Date();
    const grid = qs<HTMLElement>("#ttTzGrid", mount);
    if (grid) {
      grid.innerHTML = zones.map((z) => {
        const str = new Intl.DateTimeFormat("zh-CN", { timeZone: z.tz, month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false }).format(now);
        const hr = Number(new Intl.DateTimeFormat("en-US", { timeZone: z.tz, hour: "2-digit", hour12: false }).format(now));
        const isWork = hr >= 9 && hr < 18;
        return `<div class="tt-clock-card ${isWork ? "is-work" : ""}">
          <span>${z.label}</span><b>${str}</b>
          <small>${isWork ? "🟢 工作时间 · 适合发信/致电" : "🌙 非工作时间 · 建议定时发信"}</small>
        </div>`;
      }).join("");
    }
  }

  if (toolId === "query-hs") {
    const render = () => {
      const q = val("ttHsQuery").toLowerCase();
      const rows = HS_DATA.filter((r) => !q || `${r.code} ${r.name} ${r.en}`.toLowerCase().includes(q));
      const tb = qs<HTMLElement>("#ttHsBody", mount);
      if (tb) tb.innerHTML = rows.map((r) => `<tr><td><b>${r.code}</b></td><td>${escapeHtml(r.name)}</td><td>${escapeHtml(r.en)}</td><td><b>${r.refund}</b></td><td>${escapeHtml(r.reg)}</td></tr>`).join("") || `<tr><td colspan="5">未找到匹配 HS 编码</td></tr>`;
    };
    onAny(["ttHsQuery"], render);
  }

  if (toolId === "query-customs") {
    const render = () => {
      const q = val("ttCuQuery").toLowerCase();
      const rows = CUSTOMS_CODES.filter((r) => !q || `${r.group} ${r.code} ${r.name} ${r.note}`.toLowerCase().includes(q));
      const tb = qs<HTMLElement>("#ttCuBody", mount);
      if (tb) tb.innerHTML = rows.map((r) => `<tr><td>${escapeHtml(r.group)}</td><td><b>${r.code}</b></td><td><b>${escapeHtml(r.name)}</b></td><td>${escapeHtml(r.note)}</td></tr>`).join("");
    };
    onAny(["ttCuQuery"], render);
  }

  if (toolId === "query-dial") {
    const render = () => {
      const q = val("ttDiQuery").toLowerCase();
      const rows = COUNTRY_DIAL_DATA.filter((r) => !q || `${r.cn} ${r.en} ${r.iso} ${r.dial} ${r.cur} ${r.port}`.toLowerCase().includes(q));
      const tb = qs<HTMLElement>("#ttDiBody", mount);
      if (tb) tb.innerHTML = rows.map((r) => `<tr><td><b>${r.cn}</b></td><td>${r.en}</td><td>${r.iso}</td><td><b>${r.dial}</b></td><td>${r.cur}</td><td>${r.port}</td><td>${r.volt}</td></tr>`).join("");
    };
    onAny(["ttDiQuery"], render);
  }

  if (toolId === "query-vat") {
    const render = () => {
      const q = val("ttVatQuery").toLowerCase();
      const rows = VAT_DATA.filter((r) => !q || `${r.country} ${r.vat} ${r.tip}`.toLowerCase().includes(q));
      const tb = qs<HTMLElement>("#ttVatBody", mount);
      if (tb) tb.innerHTML = rows.map((r) => `<tr><td><b>${escapeHtml(r.country)}</b></td><td><b>${escapeHtml(r.vat)}</b></td><td>${escapeHtml(r.threshold)}</td><td>${escapeHtml(r.tip)}</td></tr>`).join("");
    };
    onAny(["ttVatQuery"], render);
  }

  if (toolId === "query-email") {
    const FREE_DOMAINS = new Set(["gmail.com", "yahoo.com", "hotmail.com", "outlook.com", "icloud.com", "qq.com", "163.com", "126.com", "live.com", "aol.com", "proton.me", "protonmail.com"]);
    const ROLE_PREFIX = /^(noreply|no-reply|donotreply|admin|postmaster|mailer-daemon|abuse|spam|webmaster)$/i;
    const run = () => {
      const list = [...new Set(val("ttEmInput").split(/[\s,;]+/).map((s) => s.trim().toLowerCase()).filter(Boolean))];
      const tb = qs<HTMLElement>("#ttEmBody", mount);
      if (!tb) return;
      tb.innerHTML = list.map((email) => {
        const ok = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email);
        const [local = "", domain = ""] = email.split("@");
        const isFree = FREE_DOMAINS.has(domain);
        const isRole = ROLE_PREFIX.test(local);
        const risk = !ok ? "格式错误" : isRole ? "系统/无回复邮箱，建议跳过" : isFree ? "免费个人邮箱，建议核实公司" : "优质企业域名邮箱";
        const site = ok && !isFree ? `<a href="https://${escapeHtml(domain)}" target="_blank" rel="noopener">https://${escapeHtml(domain)}</a>` : "—";
        return `<tr><td><b>${escapeHtml(email)}</b></td><td>${ok ? "✅ 合法" : "❌ 无效"}</td><td>${!ok ? "—" : isFree ? "免费邮箱" : "企业邮箱"}</td><td>${risk}</td><td>${site}</td></tr>`;
      }).join("") || `<tr><td colspan="5">请输入至少一个邮箱</td></tr>`;
    };
    qs<HTMLButtonElement>("#ttEmCheckBtn", mount)?.addEventListener("click", run);
    run();
  }

  if (toolId === "query-terms") {
    const render = () => {
      const q = val("ttTmQuery").toLowerCase();
      const rows = TRADE_TERMS_DATA.filter((r) => !q || `${r.term} ${r.full} ${r.desc}`.toLowerCase().includes(q));
      const tb = qs<HTMLElement>("#ttTmBody", mount);
      if (tb) tb.innerHTML = rows.map((r) => `<tr><td><b>${escapeHtml(r.term)}</b></td><td>${escapeHtml(r.full)}</td><td>${escapeHtml(r.desc)}</td></tr>`).join("");
    };
    onAny(["ttTmQuery"], render);
  }
}

export function renderTradeTools(): void {
  const mount = qs<HTMLElement>("#tradeHubToolsMount");
  if (!mount) return;

  const filtered = ttState.cat === "all" ? TRADE_TOOLS : TRADE_TOOLS.filter((t) => t.cat === ttState.cat);
  const activeTool = TRADE_TOOLS.find((t) => t.id === ttState.activeToolId) || filtered[0] || TRADE_TOOLS[0];
  ttState.activeToolId = activeTool.id;

  const catLabel = (c: TradeToolDef["cat"]) => (c === "doc" ? "单证生成" : c === "calc" ? "计算换算" : "查询验证");

  mount.innerHTML = `
    <div class="tt-header">
      <div>
        <h2>🧰 外贸一站式实战工具箱（共 ${TRADE_TOOLS.length} 款 · 内置免跳转）</h2>
        <p>覆盖单证与物料生成、贸易报价计算换算、海关/税率/邮箱查询验证（已按需剔除服装鞋码换算）</p>
      </div>
      <div class="tt-tabs">
        <button type="button" class="tt-tab ${ttState.cat === "all" ? "is-active" : ""}" data-tt-cat="all">全部 (${TRADE_TOOLS.length})</button>
        <button type="button" class="tt-tab ${ttState.cat === "doc" ? "is-active" : ""}" data-tt-cat="doc">📄 单证生成 (${TRADE_TOOLS.filter((x) => x.cat === "doc").length})</button>
        <button type="button" class="tt-tab ${ttState.cat === "calc" ? "is-active" : ""}" data-tt-cat="calc">🧮 计算换算 (${TRADE_TOOLS.filter((x) => x.cat === "calc").length})</button>
        <button type="button" class="tt-tab ${ttState.cat === "query" ? "is-active" : ""}" data-tt-cat="query">🔍 查询验证 (${TRADE_TOOLS.filter((x) => x.cat === "query").length})</button>
      </div>
    </div>

    <div class="tt-grid">
      ${filtered.map((t) => `
        <button type="button" class="tt-card ${t.id === activeTool.id ? "is-active" : ""}" data-tt-open="${t.id}">
          <div class="tt-card-top">
            <span class="tt-card-icon">${t.icon}</span>
            <span class="tt-card-cat ${t.cat}">${catLabel(t.cat)}</span>
          </div>
          <div>
            <b>${escapeHtml(t.title)}</b>
            <p>${escapeHtml(t.desc)}</p>
          </div>
        </button>
      `).join("")}
    </div>

    <section class="tt-workspace" id="ttActiveWorkspace">
      <div class="tt-ws-head">
        <div>
          <b>${activeTool.icon} ${escapeHtml(activeTool.title)}</b>
          <small>${escapeHtml(activeTool.desc)}</small>
        </div>
        <span class="tt-card-cat ${activeTool.cat}">${catLabel(activeTool.cat)}</span>
      </div>
      <div class="tt-ws-body">
        ${renderActiveToolWorkspace(activeTool)}
      </div>
    </section>
  `;

  mount.querySelectorAll<HTMLButtonElement>("[data-tt-cat]").forEach((btn) => {
    btn.addEventListener("click", () => {
      ttState.cat = (btn.dataset.ttCat || "all") as ToolCategory;
      const nextList = ttState.cat === "all" ? TRADE_TOOLS : TRADE_TOOLS.filter((t) => t.cat === ttState.cat);
      if (nextList.length && !nextList.some((t) => t.id === ttState.activeToolId)) {
        ttState.activeToolId = nextList[0].id;
      }
      renderTradeTools();
    });
  });

  mount.querySelectorAll<HTMLButtonElement>("[data-tt-open]").forEach((btn) => {
    btn.addEventListener("click", () => {
      ttState.activeToolId = btn.dataset.ttOpen || activeTool.id;
      renderTradeTools();
      qs<HTMLElement>("#ttActiveWorkspace", mount)?.scrollIntoView({ behavior: "smooth", block: "nearest" });
    });
  });

  bindToolLogic(mount, activeTool.id);
}
