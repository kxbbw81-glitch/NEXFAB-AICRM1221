/**
 * 外贸快速报价台基础数据：35 国运费/税率/时效预设、UN/LOCODE 城市归属库、6 种贸易模式与 SOP 政策话术库。
 */

export type QuickQuoteModeId = "EXW" | "FOB" | "CIF" | "DDP_SEA" | "DDP_AIR" | "EXPRESS";

export interface QuickQuoteCountry {
  code: string;
  name: string;
  keywords?: string[];
  port: string;
  seaCbmUsd: number;
  ddpSeaKgRmb: number;
  ddpAirKgRmb: number;
  expressKgRmb: number;
  dutyPct: number;
  vatPct: number;
  transit: Record<QuickQuoteModeId, string>;
  note: string;
  custom?: boolean;
}

export interface QuickQuoteRegionTemplate {
  label: string;
  keywords: string[];
  seaCbmUsd: number;
  ddpSeaKgRmb: number;
  ddpAirKgRmb: number;
  expressKgRmb: number;
  dutyPct: number;
  vatPct: number;
  transit: Record<QuickQuoteModeId, string>;
}

export interface QuickQuoteCityItem {
  en: string;
  zh: string;
  code: string;
}

export interface QuickQuoteSopScript {
  id: number;
  mod: string;
  title: string;
  rule: string;
  zh: string;
  en: string;
}

export interface QuickQuoteTradeMode {
  id: QuickQuoteModeId;
  label: string;
  enLabel: string;
  incoterm: string;
  shippingMethod: string;
  shortDesc: string;
}

export const QQ_TRADE_MODES: QuickQuoteTradeMode[] = [
  { id: "EXW", label: "EXW 工厂交货", enLabel: "EXW Zhongshan", incoterm: "EXW", shippingMethod: "Buyer Pickup / Collect", shortDesc: "不含国内港杂与国际运费" },
  { id: "FOB", label: "FOB 离岸价", enLabel: "FOB Shenzhen/Guangzhou", incoterm: "FOB", shippingMethod: "Sea freight", shortDesc: "含国内拖车报关港杂" },
  { id: "CIF", label: "CIF 到岸价", enLabel: "CIF Destination Port", incoterm: "CIF", shippingMethod: "Sea freight", shortDesc: "含海运费与海运保险" },
  { id: "DDP_SEA", label: "DDP 海派/铁派（仅内部测算）", enLabel: "Internal Sea/Rail Reference Only", incoterm: "EXW", shippingMethod: "EXW/FOB Product + Separate Freight", shortDesc: "⚠️ v6.9红线：对外回信严禁提海运/铁运DDP双清包税，大货只报EXW/FOB裸价" },
  { id: "DDP_AIR", label: "DDP 空派包税", enLabel: "DDP Air (Door-to-Door)", incoterm: "DDP", shippingMethod: "DDP Air Door-to-Door", shortDesc: "双清包税空派（样品/急单）" },
  { id: "EXPRESS", label: "国际快递 (DDU/DAP)", enLabel: "International Express (DDU/DAP)", incoterm: "DAP", shippingMethod: "Express (DHL/UPS/FedEx)", shortDesc: "DHL/UPS/FedEx 直发不含税" }
];

export const QQ_CURRENCY_META: Record<string, { symbol: string; rate: number; label: string }> = {
  USD: { symbol: "$", rate: 6.65, label: "USD 美元 (v6.9标准)" },
  EUR: { symbol: "€", rate: 7.82, label: "EUR 欧元" },
  GBP: { symbol: "£", rate: 9.15, label: "GBP 英镑" },
  AUD: { symbol: "A$", rate: 4.72, label: "AUD 澳元" },
  JPY: { symbol: "JP¥", rate: 0.048, label: "JPY 日元" },
  CNY: { symbol: "¥", rate: 1.0, label: "CNY 人民币" }
};

export const QQ_COUNTRIES: QuickQuoteCountry[] = [
  {
    "code": "US",
    "name": "美国 (USA)",
    "keywords": [
      "usa",
      "u.s.",
      "united states",
      "america",
      "los angeles",
      "new york",
      "texas",
      "california",
      "美国"
    ],
    "port": "Los Angeles / New York",
    "seaCbmUsd": 140,
    "ddpSeaKgRmb": 11.5,
    "ddpAirKgRmb": 46,
    "expressKgRmb": 62,
    "dutyPct": 25,
    "vatPct": 0,
    "transit": {
      "EXW": "工厂自提",
      "FOB": "国内交仓 2-4天",
      "CIF": "美西/美东海运 25-40天",
      "DDP_SEA": "海派双清到门 25-40天",
      "DDP_AIR": "空派双清 7-12天",
      "EXPRESS": "DHL/UPS 3-6工作日"
    },
    "note": "🇺🇸 美国提示：LCL 参考 $80-$180/CBM，海运时效 25-40 天（快船更快）；塑料单丝 HS 3916.90 涉及 301 加征关税参考 25%，小件(<21kg)快递单价偏高。"
  },
  {
    "code": "DE",
    "name": "德国 / 欧盟 (Germany / EU)",
    "keywords": [
      "germany",
      "deutschland",
      "berlin",
      "munich",
      "hamburg",
      "gmbh",
      "德国"
    ],
    "port": "Hamburg / Rotterdam",
    "seaCbmUsd": 145,
    "ddpSeaKgRmb": 13.5,
    "ddpAirKgRmb": 47,
    "expressKgRmb": 62,
    "dutyPct": 6.5,
    "vatPct": 19,
    "transit": {
      "EXW": "工厂自提",
      "FOB": "国内交仓 2-4天",
      "CIF": "欧线海运(绕好望角) 35-50天",
      "DDP_SEA": "欧线海派/卡航 35-50天",
      "DDP_AIR": "欧线空派 7-12天",
      "EXPRESS": "DHL/UPS 3-6工作日"
    },
    "note": "🇪🇺 欧盟提示：受红海绕行好望角影响，欧线海运 LCL 参考 $90-$190/CBM、时效 35-50 天；常规关税约 6.5% + VAT (德国19%)，需准备 RoHS/REACH/MSDS。"
  },
  {
    "code": "UK",
    "name": "英国 (United Kingdom)",
    "keywords": [
      "united kingdom",
      "uk",
      "britain",
      "london",
      "england",
      "英国"
    ],
    "port": "Felixstowe / Southampton",
    "seaCbmUsd": 140,
    "ddpSeaKgRmb": 14,
    "ddpAirKgRmb": 47,
    "expressKgRmb": 60,
    "dutyPct": 6,
    "vatPct": 20,
    "transit": {
      "EXW": "工厂自提",
      "FOB": "国内交仓 2-4天",
      "CIF": "英线海运(港到港) 28-40天",
      "DDP_SEA": "英国海派到门 35-50天",
      "DDP_AIR": "英国空派 7-12天",
      "EXPRESS": "DHL/UPS 3-5工作日"
    },
    "note": "🇬🇧 英国提示：海运港到港约 28-40 天、门到门 35-50 天；快递 3-5 工作日（21kg+约45-58元/kg，10kg以下单价偏高）；标准 VAT 20%。"
  },
  {
    "code": "JP",
    "name": "日本 (Japan)",
    "keywords": [
      "japan",
      "tokyo",
      "osaka",
      "日本"
    ],
    "port": "Tokyo / Osaka",
    "seaCbmUsd": 55,
    "ddpSeaKgRmb": 8.5,
    "ddpAirKgRmb": 28,
    "expressKgRmb": 40,
    "dutyPct": 4.5,
    "vatPct": 10,
    "transit": {
      "EXW": "工厂自提",
      "FOB": "国内交仓 2-3天",
      "CIF": "中日海运(港到港) 4-8天",
      "DDP_SEA": "日本海派到门 10-15天",
      "DDP_AIR": "日本空派 3-5天",
      "EXPRESS": "DHL/佐川 2-4工作日"
    },
    "note": "🇯🇵 日本提示：近洋海运港到港 4-8 天、门到门 10-15 天，LCL 参考 $25-$60/CBM；消费税 10%。"
  },
  {
    "code": "AU",
    "name": "澳大利亚 (Australia)",
    "keywords": [
      "australia",
      "sydney",
      "melbourne",
      "澳洲",
      "澳大利亚"
    ],
    "port": "Sydney / Melbourne",
    "seaCbmUsd": 95,
    "ddpSeaKgRmb": 11.5,
    "ddpAirKgRmb": 40,
    "expressKgRmb": 54,
    "dutyPct": 0,
    "vatPct": 10,
    "transit": {
      "EXW": "工厂自提",
      "FOB": "国内交仓 2-4天",
      "CIF": "澳新海运(港到港) 12-25天",
      "DDP_SEA": "澳洲海派到门 21-35天",
      "DDP_AIR": "澳洲空派 6-10天",
      "EXPRESS": "DHL/UPS 3-6工作日"
    },
    "note": "🇦🇺 澳洲提示：海运港到港 12-25 天、门到门 21-35 天；凭中澳原产地证 (ChAFTA) 大部分塑料耗材可享 0 关税，仅需 10% GST。"
  },
  {
    "code": "CA",
    "name": "加拿大 (Canada)",
    "keywords": [
      "canada",
      "toronto",
      "vancouver",
      "加拿大"
    ],
    "port": "Vancouver / Toronto",
    "seaCbmUsd": 150,
    "ddpSeaKgRmb": 13,
    "ddpAirKgRmb": 47,
    "expressKgRmb": 60,
    "dutyPct": 6.5,
    "vatPct": 5,
    "transit": {
      "EXW": "工厂自提",
      "FOB": "国内交仓 2-4天",
      "CIF": "加西海运 18-26天",
      "DDP_SEA": "加拿大海派 24-35天",
      "DDP_AIR": "加拿大空派 8-12天",
      "EXPRESS": "UPS/DHL 4-7天"
    },
    "note": "🇨🇦 加拿大提示：联邦 GST 5%（各省另有 PST/HST），温哥华海运快，多伦多内陆转运需增加 7-10 天。"
  },
  {
    "code": "SEA",
    "name": "东南亚 (新加坡/马来/泰国)",
    "keywords": [
      "singapore",
      "malaysia",
      "thailand",
      "新加坡",
      "马来",
      "泰国",
      "东南亚"
    ],
    "port": "Singapore / Port Klang",
    "seaCbmUsd": 55,
    "ddpSeaKgRmb": 7.5,
    "ddpAirKgRmb": 26,
    "expressKgRmb": 35,
    "dutyPct": 0,
    "vatPct": 8,
    "transit": {
      "EXW": "工厂自提",
      "FOB": "国内交仓 2-3天",
      "CIF": "东南亚海运 6-10天",
      "DDP_SEA": "双清海运/陆运 8-14天",
      "DDP_AIR": "空运专线 3-5天",
      "EXPRESS": "顺丰/DHL 2-4天"
    },
    "note": "🇸🇬 东南亚提示：凭 FORM E 原产地证可享东盟自贸区 0 关税；雨季高温高湿，务必加强真空铝箔袋与双干燥剂包装。"
  },
  {
    "code": "AE",
    "name": "中东 (阿联酋 / 迪拜)",
    "keywords": [
      "uae",
      "dubai",
      "abu dhabi",
      "阿联酋",
      "迪拜"
    ],
    "port": "Jebel Ali / Dubai",
    "seaCbmUsd": 110,
    "ddpSeaKgRmb": 14.5,
    "ddpAirKgRmb": 42,
    "expressKgRmb": 55,
    "dutyPct": 5,
    "vatPct": 5,
    "transit": {
      "EXW": "工厂自提",
      "FOB": "国内交仓 2-4天",
      "CIF": "中东海运 20-26天",
      "DDP_SEA": "中东双清海派 25-35天",
      "DDP_AIR": "中东空派 6-10天",
      "EXPRESS": "Aramex/DHL 4-6天"
    },
    "note": "🇦🇪 中东提示：迪拜转口枢纽关税约 5% + VAT 5%，清关效率高。"
  },
  {
    "code": "BR",
    "name": "巴西 (Brazil)",
    "keywords": [
      "brazil",
      "brasil",
      "sao paulo",
      "巴西"
    ],
    "port": "Santos / Paranagua",
    "seaCbmUsd": 185,
    "ddpSeaKgRmb": 26,
    "ddpAirKgRmb": 72,
    "expressKgRmb": 82,
    "dutyPct": 20,
    "vatPct": 17,
    "transit": {
      "EXW": "工厂自提",
      "FOB": "国内交仓 2-4天",
      "CIF": "南美海运 35-48天",
      "DDP_SEA": "巴西专线 40-55天",
      "DDP_AIR": "空运专线 12-18天",
      "EXPRESS": "DHL/FedEx 6-9天"
    },
    "note": "🇧🇷 巴西提示：清关严格且综合税负极高，B2B 强烈建议报 FOB 或 CIF 由当地有资质的进口商自行清关，需要 CNPJ 税号。"
  },
  {
    "code": "MX",
    "name": "墨西哥 (Mexico)",
    "keywords": [
      "mexico",
      "墨西哥"
    ],
    "port": "Manzanillo / Lazaro Cardenas",
    "seaCbmUsd": 165,
    "ddpSeaKgRmb": 18,
    "ddpAirKgRmb": 58,
    "expressKgRmb": 68,
    "dutyPct": 15,
    "vatPct": 16,
    "transit": {
      "EXW": "工厂自提",
      "FOB": "国内交仓 2-4天",
      "CIF": "墨西哥海运 22-30天",
      "DDP_SEA": "墨线海派双清 28-38天",
      "DDP_AIR": "墨线空派 9-14天",
      "EXPRESS": "DHL/UPS 5-7天"
    },
    "note": "🇲🇽 墨西哥提示：美客多/亚马逊墨西哥站需求增长快，DDP 专线双清较成熟，需提供 RFC 税号或走包税渠道。"
  },
  {
    "code": "FR",
    "name": "法国 (France)",
    "keywords": [
      "france",
      "paris",
      "法国"
    ],
    "port": "Le Havre / Fos-sur-Mer",
    "seaCbmUsd": 132,
    "ddpSeaKgRmb": 13.5,
    "ddpAirKgRmb": 46,
    "expressKgRmb": 58,
    "dutyPct": 6.5,
    "vatPct": 20,
    "transit": {
      "EXW": "工厂自提",
      "FOB": "国内交仓 2-4天",
      "CIF": "欧线海运 32-40天",
      "DDP_SEA": "法国海派/卡航 28-38天",
      "DDP_AIR": "法国空派 8-12天",
      "EXPRESS": "DHL/FedEx 4-7天"
    },
    "note": "🇫🇷 法国提示：欧盟标准关税约 6.5% + VAT 20%，外箱与彩盒需留意法国包装 EPR（Triman 环保回收标志）。"
  },
  {
    "code": "IT",
    "name": "意大利 (Italy)",
    "keywords": [
      "italy",
      "italia",
      "milan",
      "意大利"
    ],
    "port": "Genoa / La Spezia",
    "seaCbmUsd": 135,
    "ddpSeaKgRmb": 13.8,
    "ddpAirKgRmb": 46,
    "expressKgRmb": 58,
    "dutyPct": 6.5,
    "vatPct": 22,
    "transit": {
      "EXW": "工厂自提",
      "FOB": "国内交仓 2-4天",
      "CIF": "地中海海运 30-38天",
      "DDP_SEA": "意大利海派/卡航 28-38天",
      "DDP_AIR": "意大利空派 8-12天",
      "EXPRESS": "DHL/UPS 4-7天"
    },
    "note": "🇮🇹 意大利提示：欧盟 VAT 22%，3D打印创客与农场市场活跃，B2B 客户多提供 VAT/EORI 自行清关或走欧线卡航 DDP。"
  },
  {
    "code": "ES",
    "name": "西班牙 (Spain)",
    "keywords": [
      "spain",
      "madrid",
      "barcelona",
      "西班牙"
    ],
    "port": "Valencia / Barcelona",
    "seaCbmUsd": 135,
    "ddpSeaKgRmb": 13.8,
    "ddpAirKgRmb": 46,
    "expressKgRmb": 58,
    "dutyPct": 6.5,
    "vatPct": 21,
    "transit": {
      "EXW": "工厂自提",
      "FOB": "国内交仓 2-4天",
      "CIF": "西地中海海运 32-40天",
      "DDP_SEA": "西班牙海派 30-40天",
      "DDP_AIR": "西班牙空派 8-12天",
      "EXPRESS": "DHL/UPS 4-7天"
    },
    "note": "🇪🇸 西班牙提示：VAT 21%，瓦伦西亚/巴塞罗那港清关较快，可走海派或铁路/卡航双清包税。"
  },
  {
    "code": "NL",
    "name": "荷兰 (Netherlands)",
    "keywords": [
      "netherlands",
      "holland",
      "rotterdam",
      "amsterdam",
      "荷兰"
    ],
    "port": "Rotterdam",
    "seaCbmUsd": 125,
    "ddpSeaKgRmb": 12.5,
    "ddpAirKgRmb": 44,
    "expressKgRmb": 56,
    "dutyPct": 6.5,
    "vatPct": 21,
    "transit": {
      "EXW": "工厂自提",
      "FOB": "国内交仓 2-4天",
      "CIF": "鹿特丹海运 30-38天",
      "DDP_SEA": "荷兰海派递延 26-36天",
      "DDP_AIR": "荷兰空派 7-11天",
      "EXPRESS": "DHL/UPS 4-6天"
    },
    "note": "🇳🇱 荷兰提示：欧洲最大中转枢纽，支持 VAT 递延清关（Article 23），欧洲海外仓补货首选港口之一。"
  },
  {
    "code": "PL",
    "name": "波兰 (Poland)",
    "keywords": [
      "poland",
      "warsaw",
      "katowice",
      "swietochlowice",
      "świętochłowice",
      "波兰",
      "圣托霍沃维采",
      "卡托维兹"
    ],
    "port": "Gdansk / Warsaw / Katowice",
    "seaCbmUsd": 138,
    "ddpSeaKgRmb": 13.5,
    "ddpAirKgRmb": 46,
    "expressKgRmb": 58,
    "dutyPct": 6.5,
    "vatPct": 23,
    "transit": {
      "EXW": "工厂自提",
      "FOB": "国内交仓 2-4天",
      "CIF": "波兰海运 35-45天",
      "DDP_SEA": "中欧班列铁派/海派 18-35天",
      "DDP_AIR": "欧线空派/DDP小包 7-12工作日",
      "EXPRESS": "DHL/UPS 3-6工作日"
    },
    "note": "🇵🇱 波兰提示：中欧班列铁派(18-28天)性价比极高，1-5kg 样品可走欧洲包税小包 DDP(7-12工作日)；欧盟关税 6.5% + 波兰 VAT 23%，大货托盘建议 EUR 欧标托盘(120×80cm)。"
  },
  {
    "code": "KR",
    "name": "韩国 (South Korea)",
    "keywords": [
      "korea",
      "seoul",
      "busan",
      "韩国"
    ],
    "port": "Busan / Incheon",
    "seaCbmUsd": 55,
    "ddpSeaKgRmb": 7,
    "ddpAirKgRmb": 25,
    "expressKgRmb": 34,
    "dutyPct": 0,
    "vatPct": 10,
    "transit": {
      "EXW": "工厂自提",
      "FOB": "国内交仓 2-3天",
      "CIF": "中韩快船 3-5天",
      "DDP_SEA": "韩国海派双清 5-8天",
      "DDP_AIR": "韩国空派 2-4天",
      "EXPRESS": "顺丰/DHL 2-3天"
    },
    "note": "🇰🇷 韩国提示：凭中韩自贸协定原产地证可享优惠/零关税，VAT 10%；海运极快且便宜。"
  },
  {
    "code": "RU",
    "name": "俄罗斯 (Russia)",
    "keywords": [
      "russia",
      "moscow",
      "俄罗斯"
    ],
    "port": "Vladivostok / Moscow",
    "seaCbmUsd": 160,
    "ddpSeaKgRmb": 16.5,
    "ddpAirKgRmb": 48,
    "expressKgRmb": 65,
    "dutyPct": 6.5,
    "vatPct": 20,
    "transit": {
      "EXW": "工厂自提",
      "FOB": "国内交仓 2-4天",
      "CIF": "远东海运 12-20天",
      "DDP_SEA": "中俄陆运/铁派双清 18-28天",
      "DDP_AIR": "俄线空派 8-14天",
      "EXPRESS": "俄线专递 7-12天"
    },
    "note": "🇷🇺 俄罗斯提示：收汇建议使用人民币结算，物流多走陆运汽运或铁路双清到莫斯科。"
  },
  {
    "code": "IN",
    "name": "印度 (India)",
    "keywords": [
      "india",
      "mumbai",
      "delhi",
      "印度"
    ],
    "port": "Nhava Sheva / Chennai",
    "seaCbmUsd": 95,
    "ddpSeaKgRmb": 15,
    "ddpAirKgRmb": 38,
    "expressKgRmb": 48,
    "dutyPct": 10,
    "vatPct": 18,
    "transit": {
      "EXW": "工厂自提",
      "FOB": "国内交仓 2-4天",
      "CIF": "印巴海运 14-20天",
      "DDP_SEA": "印度海派双清 22-30天",
      "DDP_AIR": "印度空派 6-10天",
      "EXPRESS": "DHL/FedEx 4-6天"
    },
    "note": "🇮🇳 印度提示：进口关税 + IGST(18%) 较高，B2B 多走 FOB/CIF，需提前确认客户 IEC 进出口权。"
  },
  {
    "code": "VN",
    "name": "越南 (Vietnam)",
    "keywords": [
      "vietnam",
      "hanoi",
      "ho chi minh",
      "越南"
    ],
    "port": "Ho Chi Minh / Haiphong",
    "seaCbmUsd": 50,
    "ddpSeaKgRmb": 6.5,
    "ddpAirKgRmb": 24,
    "expressKgRmb": 32,
    "dutyPct": 0,
    "vatPct": 10,
    "transit": {
      "EXW": "工厂自提",
      "FOB": "国内交仓 2-3天",
      "CIF": "中越海运 4-7天",
      "DDP_SEA": "越南陆运双清 4-7天",
      "DDP_AIR": "越南空运 2-4天",
      "EXPRESS": "顺丰/DHL 2-4天"
    },
    "note": "🇻🇳 越南提示：广西/云南陆运双清极快且便宜，凭 FORM E 可享 0 关税；注意防潮真空包装。"
  },
  {
    "code": "SA",
    "name": "沙特阿拉伯 (Saudi Arabia)",
    "keywords": [
      "saudi",
      "riyadh",
      "jeddah",
      "沙特"
    ],
    "port": "Dammam / Jeddah",
    "seaCbmUsd": 118,
    "ddpSeaKgRmb": 16,
    "ddpAirKgRmb": 44,
    "expressKgRmb": 56,
    "dutyPct": 5,
    "vatPct": 15,
    "transit": {
      "EXW": "工厂自提",
      "FOB": "国内交仓 2-4天",
      "CIF": "红海/波斯湾海运 22-28天",
      "DDP_SEA": "沙特海派双清 28-38天",
      "DDP_AIR": "沙特空派 7-11天",
      "EXPRESS": "Aramex/DHL 5-7天"
    },
    "note": "🇸🇦 沙特提示：关税 5% + VAT 15%，商业清关需留意 SABER 认证及标注 Made in China。"
  },
  {
    "code": "TR",
    "name": "土耳其 (Turkey)",
    "keywords": [
      "turkey",
      "istanbul",
      "土耳其"
    ],
    "port": "Istanbul / Izmir",
    "seaCbmUsd": 125,
    "ddpSeaKgRmb": 16,
    "ddpAirKgRmb": 45,
    "expressKgRmb": 56,
    "dutyPct": 6.5,
    "vatPct": 20,
    "transit": {
      "EXW": "工厂自提",
      "FOB": "国内交仓 2-4天",
      "CIF": "地中海海运 26-34天",
      "DDP_SEA": "土耳其海派 32-42天",
      "DDP_AIR": "土耳其空派 8-12天",
      "EXPRESS": "DHL/UPS 4-7天"
    },
    "note": "🇹🇷 土耳其提示：清关对原产地证明及发票申报审核较严，B2B 大货建议报 FOB/CIF。"
  },
  {
    "code": "NZ",
    "name": "新西兰 (New Zealand)",
    "keywords": [
      "new zealand",
      "auckland",
      "新西兰"
    ],
    "port": "Auckland",
    "seaCbmUsd": 125,
    "ddpSeaKgRmb": 13,
    "ddpAirKgRmb": 42,
    "expressKgRmb": 54,
    "dutyPct": 0,
    "vatPct": 15,
    "transit": {
      "EXW": "工厂自提",
      "FOB": "国内交仓 2-4天",
      "CIF": "澳新海运 18-24天",
      "DDP_SEA": "新西兰海派 22-30天",
      "DDP_AIR": "新西兰空派 6-10天",
      "EXPRESS": "DHL/FedEx 4-6天"
    },
    "note": "🇳🇿 新西兰提示：凭中新自贸协定原产地证享 0 关税，GST 15%；严格检查木质包装检疫。"
  },
  {
    "code": "ZA",
    "name": "南非 (South Africa)",
    "keywords": [
      "south africa",
      "johannesburg",
      "durban",
      "南非"
    ],
    "port": "Durban / Cape Town",
    "seaCbmUsd": 130,
    "ddpSeaKgRmb": 17.5,
    "ddpAirKgRmb": 52,
    "expressKgRmb": 64,
    "dutyPct": 10,
    "vatPct": 15,
    "transit": {
      "EXW": "工厂自提",
      "FOB": "国内交仓 2-4天",
      "CIF": "非洲海运 24-32天",
      "DDP_SEA": "南非海派双清 30-40天",
      "DDP_AIR": "南非空派 8-12天",
      "EXPRESS": "DHL/FedEx 5-8天"
    },
    "note": "🇿🇦 南非提示：德班港为主要枢纽，关税约 10% + VAT 15%，旺季港口偶有拥堵建议预留船期。"
  },
  {
    "code": "IE",
    "name": "爱尔兰 (Ireland / EU)",
    "keywords": [
      "ireland",
      "dublin",
      "galway",
      "cork",
      "爱尔兰",
      "戈尔韦",
      "都柏林"
    ],
    "port": "Dublin / Cork",
    "seaCbmUsd": 150,
    "ddpSeaKgRmb": 14.5,
    "ddpAirKgRmb": 48,
    "expressKgRmb": 64,
    "dutyPct": 6.5,
    "vatPct": 23,
    "transit": {
      "EXW": "工厂自提",
      "FOB": "国内交仓 2-4天",
      "CIF": "欧线海运(绕好望角/中转) 38-52天",
      "DDP_SEA": "欧线海派/卡航到门 35-50天",
      "DDP_AIR": "欧线空派 7-12天",
      "EXPRESS": "DHL/UPS 4-7工作日"
    },
    "note": "🇮🇪 爱尔兰提示：受绕行好望角影响，海运门到门参考 35-50 天（LCL 约 $90-$190/CBM）；属欧盟成员国，关税约 6.5% + VAT 23%；发往 Galway 需预留 1-2 天内陆尾程派送。"
  },
  {
    "code": "BE",
    "name": "比利时 (Belgium / EU)",
    "keywords": [
      "belgium",
      "antwerp",
      "brussels",
      "比利时",
      "安特卫普"
    ],
    "port": "Antwerp",
    "seaCbmUsd": 128,
    "ddpSeaKgRmb": 12.8,
    "ddpAirKgRmb": 44,
    "expressKgRmb": 56,
    "dutyPct": 6.5,
    "vatPct": 21,
    "transit": {
      "EXW": "工厂自提",
      "FOB": "国内交仓 2-4天",
      "CIF": "欧线海运 30-38天",
      "DDP_SEA": "比利时海派/递延 26-36天",
      "DDP_AIR": "欧线空派 7-11天",
      "EXPRESS": "DHL/UPS 4-6天"
    },
    "note": "🇧🇪 比利时提示：安特卫普港与列日机场均为欧洲重要清关枢纽，标准 VAT 21%。"
  },
  {
    "code": "SE",
    "name": "瑞典 (Sweden / EU)",
    "keywords": [
      "sweden",
      "stockholm",
      "gothenburg",
      "瑞典"
    ],
    "port": "Gothenburg / Stockholm",
    "seaCbmUsd": 145,
    "ddpSeaKgRmb": 14.5,
    "ddpAirKgRmb": 48,
    "expressKgRmb": 60,
    "dutyPct": 6.5,
    "vatPct": 25,
    "transit": {
      "EXW": "工厂自提",
      "FOB": "国内交仓 2-4天",
      "CIF": "北欧海运 35-44天",
      "DDP_SEA": "欧线海派/卡航 30-42天",
      "DDP_AIR": "欧线空派 8-12天",
      "EXPRESS": "DHL/UPS 4-7天"
    },
    "note": "🇸🇪 瑞典提示：欧盟成员国，VAT 25%，对环保包装和材料合规要求较高。"
  },
  {
    "code": "CH",
    "name": "瑞士 (Switzerland)",
    "keywords": [
      "switzerland",
      "zurich",
      "geneva",
      "瑞士"
    ],
    "port": "Basel / Zurich (via Rotterdam)",
    "seaCbmUsd": 155,
    "ddpSeaKgRmb": 16,
    "ddpAirKgRmb": 48,
    "expressKgRmb": 60,
    "dutyPct": 0,
    "vatPct": 8.1,
    "transit": {
      "EXW": "工厂自提",
      "FOB": "国内交仓 2-4天",
      "CIF": "海铁联运 36-45天",
      "DDP_SEA": "瑞士双清海派 32-42天",
      "DDP_AIR": "瑞士空派 7-11天",
      "EXPRESS": "DHL/UPS 4-6天"
    },
    "note": "🇨🇭 瑞士提示：非欧盟成员国，需独立清关；工业品进口已普遍免关税，VAT 仅 8.1%（中瑞自贸协定）。"
  },
  {
    "code": "AT",
    "name": "奥地利 (Austria / EU)",
    "keywords": [
      "austria",
      "vienna",
      "奥地利",
      "维也纳"
    ],
    "port": "Vienna (via Hamburg/Koper)",
    "seaCbmUsd": 142,
    "ddpSeaKgRmb": 13.8,
    "ddpAirKgRmb": 46,
    "expressKgRmb": 58,
    "dutyPct": 6.5,
    "vatPct": 20,
    "transit": {
      "EXW": "工厂自提",
      "FOB": "国内交仓 2-4天",
      "CIF": "海铁联运 34-42天",
      "DDP_SEA": "欧线卡航/铁派 25-35天",
      "DDP_AIR": "欧线空派 8-12天",
      "EXPRESS": "DHL/UPS 4-7天"
    },
    "note": "🇦🇹 奥地利提示：内陆欧盟国，卡航或中欧班列直达时效优于纯海运，VAT 20%。"
  },
  {
    "code": "CZ",
    "name": "捷克 (Czechia / EU)",
    "keywords": [
      "czech",
      "czechia",
      "prague",
      "捷克",
      "布拉格"
    ],
    "port": "Prague (via Hamburg)",
    "seaCbmUsd": 140,
    "ddpSeaKgRmb": 13.5,
    "ddpAirKgRmb": 46,
    "expressKgRmb": 58,
    "dutyPct": 6.5,
    "vatPct": 21,
    "transit": {
      "EXW": "工厂自提",
      "FOB": "国内交仓 2-4天",
      "CIF": "海铁联运 34-42天",
      "DDP_SEA": "欧线铁派/卡航 24-34天",
      "DDP_AIR": "欧线空派 8-12天",
      "EXPRESS": "DHL/UPS 4-7天"
    },
    "note": "🇨🇿 捷克提示：3D打印发源重镇之一（Prusa 所在地），创客与耗材需求旺盛，欧盟 VAT 21%。"
  },
  {
    "code": "DK",
    "name": "丹麦 (Denmark / EU)",
    "keywords": [
      "denmark",
      "copenhagen",
      "aarhus",
      "丹麦"
    ],
    "port": "Aarhus / Copenhagen",
    "seaCbmUsd": 142,
    "ddpSeaKgRmb": 14.2,
    "ddpAirKgRmb": 47,
    "expressKgRmb": 59,
    "dutyPct": 6.5,
    "vatPct": 25,
    "transit": {
      "EXW": "工厂自提",
      "FOB": "国内交仓 2-4天",
      "CIF": "北欧海运 35-43天",
      "DDP_SEA": "欧线海派/卡航 30-40天",
      "DDP_AIR": "欧线空派 8-12天",
      "EXPRESS": "DHL/UPS 4-7天"
    },
    "note": "🇩🇰 丹麦提示：欧盟成员国，VAT 25%，经德国汉堡转运卡航或海运都很成熟。"
  },
  {
    "code": "NO",
    "name": "挪威 (Norway)",
    "keywords": [
      "norway",
      "oslo",
      "挪威"
    ],
    "port": "Oslo",
    "seaCbmUsd": 150,
    "ddpSeaKgRmb": 16.5,
    "ddpAirKgRmb": 50,
    "expressKgRmb": 62,
    "dutyPct": 0,
    "vatPct": 25,
    "transit": {
      "EXW": "工厂自提",
      "FOB": "国内交仓 2-4天",
      "CIF": "北欧海运 36-45天",
      "DDP_SEA": "挪威海派 32-44天",
      "DDP_AIR": "挪威空派 8-12天",
      "EXPRESS": "DHL/UPS 4-7天"
    },
    "note": "🇳🇴 挪威提示：非欧盟成员国，独立清关，VAT 25%，塑料工业品一般免关税。"
  },
  {
    "code": "FI",
    "name": "芬兰 (Finland / EU)",
    "keywords": [
      "finland",
      "helsinki",
      "芬兰"
    ],
    "port": "Helsinki",
    "seaCbmUsd": 148,
    "ddpSeaKgRmb": 14.8,
    "ddpAirKgRmb": 48,
    "expressKgRmb": 60,
    "dutyPct": 6.5,
    "vatPct": 25.5,
    "transit": {
      "EXW": "工厂自提",
      "FOB": "国内交仓 2-4天",
      "CIF": "北欧海运 36-45天",
      "DDP_SEA": "欧线海派/卡航 30-42天",
      "DDP_AIR": "欧线空派 8-12天",
      "EXPRESS": "DHL/UPS 4-7天"
    },
    "note": "🇫🇮 芬兰提示：欧盟成员国，标准 VAT 25.5%。"
  },
  {
    "code": "PT",
    "name": "葡萄牙 (Portugal / EU)",
    "keywords": [
      "portugal",
      "lisbon",
      "porto",
      "葡萄牙"
    ],
    "port": "Lisbon / Leixoes",
    "seaCbmUsd": 138,
    "ddpSeaKgRmb": 14.2,
    "ddpAirKgRmb": 47,
    "expressKgRmb": 59,
    "dutyPct": 6.5,
    "vatPct": 23,
    "transit": {
      "EXW": "工厂自提",
      "FOB": "国内交仓 2-4天",
      "CIF": "欧线海运 33-42天",
      "DDP_SEA": "欧线海派 30-40天",
      "DDP_AIR": "欧线空派 8-12天",
      "EXPRESS": "DHL/UPS 4-7天"
    },
    "note": "🇵🇹 葡萄牙提示：欧盟成员国，VAT 23%，常用港口里斯本/莱克索斯。"
  },
  {
    "code": "GR",
    "name": "希腊 (Greece / EU)",
    "keywords": [
      "greece",
      "athens",
      "piraeus",
      "希腊"
    ],
    "port": "Piraeus / Thessaloniki",
    "seaCbmUsd": 128,
    "ddpSeaKgRmb": 14,
    "ddpAirKgRmb": 46,
    "expressKgRmb": 58,
    "dutyPct": 6.5,
    "vatPct": 24,
    "transit": {
      "EXW": "工厂自提",
      "FOB": "国内交仓 2-4天",
      "CIF": "地中海海运 26-34天",
      "DDP_SEA": "希腊海派 28-38天",
      "DDP_AIR": "欧线空派 8-12天",
      "EXPRESS": "DHL/UPS 4-7天"
    },
    "note": "🇬🇷 希腊提示：比雷埃夫斯港直航船多、海运时效较北欧快，欧盟 VAT 24%。"
  },
  {
    "code": "IL",
    "name": "以色列 (Israel)",
    "keywords": [
      "israel",
      "tel aviv",
      "haifa",
      "以色列"
    ],
    "port": "Ashdod / Haifa",
    "seaCbmUsd": 135,
    "ddpSeaKgRmb": 16.5,
    "ddpAirKgRmb": 48,
    "expressKgRmb": 60,
    "dutyPct": 0,
    "vatPct": 17,
    "transit": {
      "EXW": "工厂自提",
      "FOB": "国内交仓 2-4天",
      "CIF": "中东海运 25-35天",
      "DDP_SEA": "以色列专线 30-42天",
      "DDP_AIR": "以色列空派 7-12天",
      "EXPRESS": "DHL/FedEx 4-7天"
    },
    "note": "🇮🇱 以色列提示：3D打印科技企业密集，VAT 17%，留意红海航线船期波动。"
  },
  {
    "code": "CL",
    "name": "智利 (Chile)",
    "keywords": [
      "chile",
      "santiago",
      "valparaiso",
      "智利"
    ],
    "port": "San Antonio / Valparaiso",
    "seaCbmUsd": 170,
    "ddpSeaKgRmb": 21,
    "ddpAirKgRmb": 62,
    "expressKgRmb": 74,
    "dutyPct": 0,
    "vatPct": 19,
    "transit": {
      "EXW": "工厂自提",
      "FOB": "国内交仓 2-4天",
      "CIF": "南美西海运 30-40天",
      "DDP_SEA": "智利海派 35-48天",
      "DDP_AIR": "智利空派 10-15天",
      "EXPRESS": "DHL/FedEx 5-8天"
    },
    "note": "🇨🇱 智利提示：凭中智自贸协定原产地证 (FORM F) 可享 0 关税，仅需 19% IVA 增值税。"
  },
  {
    "code": "CO",
    "name": "哥伦比亚 (Colombia)",
    "keywords": [
      "colombia",
      "bogota",
      "buenaventura",
      "哥伦比亚"
    ],
    "port": "Buenaventura / Cartagena",
    "seaCbmUsd": 175,
    "ddpSeaKgRmb": 22,
    "ddpAirKgRmb": 64,
    "expressKgRmb": 75,
    "dutyPct": 10,
    "vatPct": 19,
    "transit": {
      "EXW": "工厂自提",
      "FOB": "国内交仓 2-4天",
      "CIF": "南美海运 30-42天",
      "DDP_SEA": "哥伦比亚专线 36-48天",
      "DDP_AIR": "空运专线 10-15天",
      "EXPRESS": "DHL/FedEx 5-8天"
    },
    "note": "🇨🇴 哥伦比亚提示：关税约 10% + IVA 19%，B2B 建议报 FOB/CIF。"
  },
  {
    "code": "ID",
    "name": "印度尼西亚 (Indonesia)",
    "keywords": [
      "indonesia",
      "jakarta",
      "surabaya",
      "印尼",
      "印度尼西亚"
    ],
    "port": "Jakarta / Surabaya",
    "seaCbmUsd": 65,
    "ddpSeaKgRmb": 9.5,
    "ddpAirKgRmb": 30,
    "expressKgRmb": 40,
    "dutyPct": 0,
    "vatPct": 11,
    "transit": {
      "EXW": "工厂自提",
      "FOB": "国内交仓 2-3天",
      "CIF": "东南亚海运 8-14天",
      "DDP_SEA": "印尼海派双清 14-22天",
      "DDP_AIR": "印尼空派 5-8天",
      "EXPRESS": "DHL/顺丰 3-5天"
    },
    "note": "🇮🇩 印尼提示：清关较严，中小单强烈建议走包税海派/空派双清专线，大货需客户具备正式进口牌照。"
  },
  {
    "code": "PH",
    "name": "菲律宾 (Philippines)",
    "keywords": [
      "philippines",
      "manila",
      "菲律宾",
      "马尼拉"
    ],
    "port": "Manila",
    "seaCbmUsd": 60,
    "ddpSeaKgRmb": 8.5,
    "ddpAirKgRmb": 28,
    "expressKgRmb": 38,
    "dutyPct": 0,
    "vatPct": 12,
    "transit": {
      "EXW": "工厂自提",
      "FOB": "国内交仓 2-3天",
      "CIF": "东南亚海运 5-9天",
      "DDP_SEA": "菲律宾海派双清 10-16天",
      "DDP_AIR": "菲律宾空派 3-6天",
      "EXPRESS": "DHL/顺丰 3-5天"
    },
    "note": "🇵🇭 菲律宾提示：马尼拉海派双清成熟且运费低，凭 FORM E 可享关税优惠。"
  },
  {
    "code": "MY",
    "name": "马来西亚 (Malaysia)",
    "keywords": [
      "malaysia",
      "kuala lumpur",
      "port klang",
      "penang",
      "马来西亚",
      "马来"
    ],
    "port": "Port Klang / Penang",
    "seaCbmUsd": 55,
    "ddpSeaKgRmb": 7.5,
    "ddpAirKgRmb": 26,
    "expressKgRmb": 35,
    "dutyPct": 0,
    "vatPct": 8,
    "transit": {
      "EXW": "工厂自提",
      "FOB": "国内交仓 2-3天",
      "CIF": "东南亚海运 6-10天",
      "DDP_SEA": "马来海派双清 10-15天",
      "DDP_AIR": "马来空派 3-5天",
      "EXPRESS": "DHL/顺丰 2-4天"
    },
    "note": "🇲🇾 马来西亚提示：巴生港海运/海派非常便宜，凭 FORM E 享 0 关税。"
  },
  {
    "code": "TH",
    "name": "泰国 (Thailand)",
    "keywords": [
      "thailand",
      "bangkok",
      "laem chabang",
      "泰国",
      "曼谷"
    ],
    "port": "Bangkok / Laem Chabang",
    "seaCbmUsd": 55,
    "ddpSeaKgRmb": 7.5,
    "ddpAirKgRmb": 26,
    "expressKgRmb": 35,
    "dutyPct": 0,
    "vatPct": 7,
    "transit": {
      "EXW": "工厂自提",
      "FOB": "国内交仓 2-3天",
      "CIF": "东南亚海运 6-10天",
      "DDP_SEA": "泰国陆运/海派双清 6-12天",
      "DDP_AIR": "泰国空派 3-5天",
      "EXPRESS": "DHL/顺丰 2-4天"
    },
    "note": "🇹🇭 泰国提示：陆运双清专线性价比高，VAT 7%，凭 FORM E 享 0 关税。"
  },
  {
    "code": "SG",
    "name": "新加坡 (Singapore)",
    "keywords": [
      "singapore",
      "新加坡"
    ],
    "port": "Singapore",
    "seaCbmUsd": 55,
    "ddpSeaKgRmb": 8,
    "ddpAirKgRmb": 26,
    "expressKgRmb": 35,
    "dutyPct": 0,
    "vatPct": 9,
    "transit": {
      "EXW": "工厂自提",
      "FOB": "国内交仓 2-3天",
      "CIF": "东南亚海运 5-8天",
      "DDP_SEA": "新加坡海派双清 8-12天",
      "DDP_AIR": "新加坡空派 3-5天",
      "EXPRESS": "DHL/顺丰 2-4天"
    },
    "note": "🇸🇬 新加坡提示：自由港 0 关税，仅需 9% GST，清关极快。"
  },
  {
    "code": "LT",
    "name": "立陶宛 (Lithuania / EU)",
    "keywords": [
      "lithuania",
      "lietuva",
      "vilnius",
      "kaunas",
      "klaipeda",
      "klaipėda",
      ".lt",
      "立陶宛",
      "维尔纽斯",
      "克莱佩达",
      "考纳斯"
    ],
    "port": "Klaipėda / Vilnius",
    "seaCbmUsd": 145,
    "ddpSeaKgRmb": 14.5,
    "ddpAirKgRmb": 47,
    "expressKgRmb": 60,
    "dutyPct": 6.5,
    "vatPct": 21,
    "transit": {
      "EXW": "工厂自提",
      "FOB": "国内交仓 2-4天",
      "CIF": "波罗的海海运 38-52天",
      "DDP_SEA": "欧线海派/铁派卡航 26-42天",
      "DDP_AIR": "欧线空派 7-12工作日",
      "EXPRESS": "DHL/UPS 4-7工作日"
    },
    "note": "🇱🇹 立陶宛提示：欧盟成员国，关税约 6.5% + 标准 VAT 21%；克莱佩达港(LTKLJ)为波罗的海不冻港，也可经波兰中欧班列卡航中转至维尔纽斯/考纳斯。"
  },
  {
    "code": "LV",
    "name": "拉脱维亚 (Latvia / EU)",
    "keywords": [
      "latvia",
      "riga",
      "ventspils",
      "拉脱维亚",
      "里加"
    ],
    "port": "Riga / Ventspils",
    "seaCbmUsd": 148,
    "ddpSeaKgRmb": 14.8,
    "ddpAirKgRmb": 48,
    "expressKgRmb": 60,
    "dutyPct": 6.5,
    "vatPct": 21,
    "transit": {
      "EXW": "工厂自提",
      "FOB": "国内交仓 2-4天",
      "CIF": "波罗的海海运 38-52天",
      "DDP_SEA": "欧线海派/铁派 28-44天",
      "DDP_AIR": "欧线空派 7-12工作日",
      "EXPRESS": "DHL/UPS 4-7工作日"
    },
    "note": "🇱🇻 拉脱维亚提示：欧盟成员国，关税约 6.5% + 标准 VAT 21%，里加港为主要门户。"
  },
  {
    "code": "EE",
    "name": "爱沙尼亚 (Estonia / EU)",
    "keywords": [
      "estonia",
      "tallinn",
      "muuga",
      "爱沙尼亚",
      "塔林"
    ],
    "port": "Tallinn / Muuga",
    "seaCbmUsd": 148,
    "ddpSeaKgRmb": 14.8,
    "ddpAirKgRmb": 48,
    "expressKgRmb": 60,
    "dutyPct": 6.5,
    "vatPct": 22,
    "transit": {
      "EXW": "工厂自提",
      "FOB": "国内交仓 2-4天",
      "CIF": "波罗的海海运 38-52天",
      "DDP_SEA": "欧线海派/铁派 28-44天",
      "DDP_AIR": "欧线空派 7-12工作日",
      "EXPRESS": "DHL/UPS 4-7工作日"
    },
    "note": "🇪🇪 爱沙尼亚提示：欧盟成员国，关税约 6.5% + 标准 VAT 22%。"
  },
  {
    "code": "HU",
    "name": "匈牙利 (Hungary / EU)",
    "keywords": [
      "hungary",
      "budapest",
      "debrecen",
      "匈牙利",
      "布达佩斯"
    ],
    "port": "Budapest (Rail/Inland)",
    "seaCbmUsd": 142,
    "ddpSeaKgRmb": 13.8,
    "ddpAirKgRmb": 46,
    "expressKgRmb": 58,
    "dutyPct": 6.5,
    "vatPct": 27,
    "transit": {
      "EXW": "工厂自提",
      "FOB": "国内交仓 2-4天",
      "CIF": "海铁联运 34-46天",
      "DDP_SEA": "中欧班列铁派/卡航 22-34天",
      "DDP_AIR": "欧线空派 7-12工作日",
      "EXPRESS": "DHL/UPS 4-7工作日"
    },
    "note": "🇭🇺 匈牙利提示：中欧物流枢纽，布达佩斯中欧班列与空派清关极为便利，欧盟 VAT 27%。"
  },
  {
    "code": "RO",
    "name": "罗马尼亚 (Romania / EU)",
    "keywords": [
      "romania",
      "bucharest",
      "constanta",
      "罗马尼亚",
      "布加勒斯特"
    ],
    "port": "Constanța / Bucharest",
    "seaCbmUsd": 136,
    "ddpSeaKgRmb": 14.5,
    "ddpAirKgRmb": 47,
    "expressKgRmb": 59,
    "dutyPct": 6.5,
    "vatPct": 19,
    "transit": {
      "EXW": "工厂自提",
      "FOB": "国内交仓 2-4天",
      "CIF": "黑海海运 30-42天",
      "DDP_SEA": "欧线海派/卡航 30-42天",
      "DDP_AIR": "欧线空派 7-12工作日",
      "EXPRESS": "DHL/UPS 4-7工作日"
    },
    "note": "🇷🇴 罗马尼亚提示：欧盟成员国，康斯坦察港为黑海最大港口，标准 VAT 19%。"
  },
  {
    "code": "SK",
    "name": "斯洛伐克 (Slovakia / EU)",
    "keywords": [
      "slovakia",
      "bratislava",
      "kosice",
      "斯洛伐克"
    ],
    "port": "Bratislava (Inland)",
    "seaCbmUsd": 142,
    "ddpSeaKgRmb": 13.8,
    "ddpAirKgRmb": 46,
    "expressKgRmb": 58,
    "dutyPct": 6.5,
    "vatPct": 23,
    "transit": {
      "EXW": "工厂自提",
      "FOB": "国内交仓 2-4天",
      "CIF": "海铁联运 34-44天",
      "DDP_SEA": "欧线铁派/卡航 24-35天",
      "DDP_AIR": "欧线空派 7-12工作日",
      "EXPRESS": "DHL/UPS 4-7工作日"
    },
    "note": "🇸🇰 斯洛伐克提示：欧盟成员国，走波兰/匈牙利中欧班列与卡航最便捷，VAT 23%。"
  }
];

export const QQ_REGION_TEMPLATES: Record<string, QuickQuoteRegionTemplate> = {
  "EU": {
    "label": "欧盟 (EU)",
    "keywords": [
      "(eu)",
      "（欧盟",
      "欧盟",
      "europe",
      "european union"
    ],
    "seaCbmUsd": 138,
    "ddpSeaKgRmb": 14,
    "ddpAirKgRmb": 46,
    "expressKgRmb": 58,
    "dutyPct": 6.5,
    "vatPct": 21,
    "transit": {
      "EXW": "工厂自提",
      "FOB": "国内交仓 2-4天",
      "CIF": "欧线海运 32-42天",
      "DDP_SEA": "欧线海派/卡航 28-40天",
      "DDP_AIR": "欧线空派 8-12天",
      "EXPRESS": "DHL/UPS 4-7天"
    }
  },
  "SA": {
    "label": "拉丁美洲",
    "keywords": [
      "south america",
      "latin america",
      "南美",
      "拉美"
    ],
    "seaCbmUsd": 175,
    "ddpSeaKgRmb": 22,
    "ddpAirKgRmb": 64,
    "expressKgRmb": 75,
    "dutyPct": 15,
    "vatPct": 18,
    "transit": {
      "EXW": "工厂自提",
      "FOB": "国内交仓 2-4天",
      "CIF": "南美海运 32-46天",
      "DDP_SEA": "南美专线 38-52天",
      "DDP_AIR": "空运专线 10-16天",
      "EXPRESS": "DHL/FedEx 5-9天"
    }
  },
  "ME": {
    "label": "中东",
    "keywords": [
      "middle east",
      "中东",
      "gcc"
    ],
    "seaCbmUsd": 118,
    "ddpSeaKgRmb": 15.5,
    "ddpAirKgRmb": 44,
    "expressKgRmb": 56,
    "dutyPct": 5,
    "vatPct": 10,
    "transit": {
      "EXW": "工厂自提",
      "FOB": "国内交仓 2-4天",
      "CIF": "中东海运 20-28天",
      "DDP_SEA": "中东海派 26-36天",
      "DDP_AIR": "中东空派 6-10天",
      "EXPRESS": "Aramex/DHL 4-7天"
    }
  },
  "AF": {
    "label": "非洲",
    "keywords": [
      "africa",
      "非洲"
    ],
    "seaCbmUsd": 145,
    "ddpSeaKgRmb": 19,
    "ddpAirKgRmb": 56,
    "expressKgRmb": 68,
    "dutyPct": 12,
    "vatPct": 15,
    "transit": {
      "EXW": "工厂自提",
      "FOB": "国内交仓 2-4天",
      "CIF": "非洲海运 28-40天",
      "DDP_SEA": "非洲专线 35-48天",
      "DDP_AIR": "非洲空派 8-14天",
      "EXPRESS": "DHL/FedEx 5-8天"
    }
  },
  "GLOBAL": {
    "label": "国际通用",
    "keywords": [],
    "seaCbmUsd": 135,
    "ddpSeaKgRmb": 14.5,
    "ddpAirKgRmb": 46,
    "expressKgRmb": 58,
    "dutyPct": 8,
    "vatPct": 12,
    "transit": {
      "EXW": "工厂自提",
      "FOB": "国内交仓 2-4天",
      "CIF": "国际海运 20-35天",
      "DDP_SEA": "海派双清 25-38天",
      "DDP_AIR": "空派双清 7-12天",
      "EXPRESS": "国际快递 4-7天"
    }
  }
};

export const QQ_COUNTRY_CITIES: Record<string, QuickQuoteCityItem[]> = {
  "US": [
    {
      "en": "Los Angeles",
      "zh": "洛杉矶",
      "code": "USLAX"
    },
    {
      "en": "Long Beach",
      "zh": "长滩港",
      "code": "USLGB"
    },
    {
      "en": "New York",
      "zh": "纽约",
      "code": "USNYC"
    },
    {
      "en": "Chicago",
      "zh": "芝加哥",
      "code": "USCHI"
    },
    {
      "en": "Houston",
      "zh": "休斯顿",
      "code": "USHOU"
    },
    {
      "en": "Savannah",
      "zh": "萨凡纳港",
      "code": "USSAV"
    },
    {
      "en": "Seattle",
      "zh": "西雅图",
      "code": "USSEA"
    },
    {
      "en": "Miami",
      "zh": "迈阿密",
      "code": "USMIA"
    },
    {
      "en": "Dallas",
      "zh": "达拉斯",
      "code": "USDAL"
    },
    {
      "en": "Atlanta",
      "zh": "亚特兰大",
      "code": "USATL"
    },
    {
      "en": "San Francisco",
      "zh": "旧金山",
      "code": "USSFO"
    },
    {
      "en": "Austin",
      "zh": "奥斯汀",
      "code": "USAUS"
    },
    {
      "en": "Boston",
      "zh": "波士顿",
      "code": "USBOS"
    }
  ],
  "DE": [
    {
      "en": "Hamburg",
      "zh": "汉堡港",
      "code": "DEHAM"
    },
    {
      "en": "Berlin",
      "zh": "柏林",
      "code": "DEBER"
    },
    {
      "en": "Munich",
      "zh": "慕尼黑",
      "code": "DEMUC"
    },
    {
      "en": "Frankfurt",
      "zh": "法兰克福",
      "code": "DEFRA"
    },
    {
      "en": "Bremen",
      "zh": "不来梅港",
      "code": "DEBRE"
    },
    {
      "en": "Cologne",
      "zh": "科隆",
      "code": "DECGN"
    },
    {
      "en": "Stuttgart",
      "zh": "斯图加特",
      "code": "DESTR"
    },
    {
      "en": "Düsseldorf",
      "zh": "杜塞尔多夫",
      "code": "DEDUS"
    }
  ],
  "IE": [
    {
      "en": "Dublin",
      "zh": "都柏林",
      "code": "IEDUB"
    },
    {
      "en": "Cork",
      "zh": "科克",
      "code": "IECOR"
    },
    {
      "en": "Galway",
      "zh": "戈尔韦",
      "code": "IEGWY"
    },
    {
      "en": "Limerick",
      "zh": "利默里克",
      "code": "IELMK"
    },
    {
      "en": "Waterford",
      "zh": "沃特福德",
      "code": "IEWAT"
    },
    {
      "en": "Shannon",
      "zh": "香农",
      "code": "IESNN"
    }
  ],
  "UK": [
    {
      "en": "London",
      "zh": "伦敦",
      "code": "GBLON"
    },
    {
      "en": "Felixstowe",
      "zh": "费利克斯托港",
      "code": "GBFXT"
    },
    {
      "en": "Southampton",
      "zh": "南安普顿港",
      "code": "GBSOU"
    },
    {
      "en": "Manchester",
      "zh": "曼彻斯特",
      "code": "GBMNC"
    },
    {
      "en": "Birmingham",
      "zh": "伯明翰",
      "code": "GBBHX"
    },
    {
      "en": "Liverpool",
      "zh": "利物浦",
      "code": "GBLIV"
    },
    {
      "en": "Bristol",
      "zh": "布里斯托",
      "code": "GBBRS"
    },
    {
      "en": "Glasgow",
      "zh": "格拉斯哥",
      "code": "GBGLW"
    }
  ],
  "JP": [
    {
      "en": "Tokyo",
      "zh": "东京",
      "code": "JPTYO"
    },
    {
      "en": "Osaka",
      "zh": "大阪",
      "code": "JPOSA"
    },
    {
      "en": "Yokohama",
      "zh": "横滨港",
      "code": "JPYOK"
    },
    {
      "en": "Nagoya",
      "zh": "名古屋",
      "code": "JPNGO"
    },
    {
      "en": "Kobe",
      "zh": "神户港",
      "code": "JPUKB"
    },
    {
      "en": "Fukuoka",
      "zh": "福冈",
      "code": "JPFUK"
    }
  ],
  "AU": [
    {
      "en": "Sydney",
      "zh": "悉尼",
      "code": "AUSYD"
    },
    {
      "en": "Melbourne",
      "zh": "墨尔本",
      "code": "AUMEL"
    },
    {
      "en": "Brisbane",
      "zh": "布里斯班",
      "code": "AUBNE"
    },
    {
      "en": "Perth",
      "zh": "珀斯",
      "code": "AUPER"
    },
    {
      "en": "Fremantle",
      "zh": "弗里曼特尔港",
      "code": "AUFRE"
    },
    {
      "en": "Adelaide",
      "zh": "阿德莱德",
      "code": "AUADL"
    }
  ],
  "CA": [
    {
      "en": "Vancouver",
      "zh": "温哥华",
      "code": "CAVAN"
    },
    {
      "en": "Toronto",
      "zh": "多伦多",
      "code": "CATOR"
    },
    {
      "en": "Montreal",
      "zh": "蒙特利尔",
      "code": "CAMTR"
    },
    {
      "en": "Calgary",
      "zh": "卡尔加里",
      "code": "CACAL"
    },
    {
      "en": "Halifax",
      "zh": "哈利法克斯港",
      "code": "CAHAL"
    }
  ],
  "FR": [
    {
      "en": "Le Havre",
      "zh": "勒阿弗尔港",
      "code": "FRLEH"
    },
    {
      "en": "Paris",
      "zh": "巴黎",
      "code": "FRPAR"
    },
    {
      "en": "Fos-sur-Mer",
      "zh": "福斯港",
      "code": "FRFOS"
    },
    {
      "en": "Marseille",
      "zh": "马赛",
      "code": "FRMRS"
    },
    {
      "en": "Lyon",
      "zh": "里昂",
      "code": "FRLIO"
    },
    {
      "en": "Toulouse",
      "zh": "图卢兹",
      "code": "FRTLS"
    }
  ],
  "IT": [
    {
      "en": "Genoa",
      "zh": "热那亚港",
      "code": "ITGOA"
    },
    {
      "en": "La Spezia",
      "zh": "拉斯佩齐亚港",
      "code": "ITSPE"
    },
    {
      "en": "Milan",
      "zh": "米兰",
      "code": "ITMIL"
    },
    {
      "en": "Rome",
      "zh": "罗马",
      "code": "ITROM"
    },
    {
      "en": "Naples",
      "zh": "那不勒斯",
      "code": "ITNAP"
    },
    {
      "en": "Trieste",
      "zh": "的里雅斯特港",
      "code": "ITTRS"
    }
  ],
  "ES": [
    {
      "en": "Valencia",
      "zh": "瓦伦西亚港",
      "code": "ESVLC"
    },
    {
      "en": "Barcelona",
      "zh": "巴塞罗那",
      "code": "ESBCN"
    },
    {
      "en": "Madrid",
      "zh": "马德里",
      "code": "ESMAD"
    },
    {
      "en": "Algeciras",
      "zh": "阿尔赫西拉斯港",
      "code": "ESALG"
    },
    {
      "en": "Bilbao",
      "zh": "毕尔巴鄂",
      "code": "ESBIO"
    }
  ],
  "NL": [
    {
      "en": "Rotterdam",
      "zh": "鹿特丹港",
      "code": "NLRTM"
    },
    {
      "en": "Amsterdam",
      "zh": "阿姆斯特丹",
      "code": "NLAMS"
    },
    {
      "en": "The Hague",
      "zh": "海牙",
      "code": "NLHAG"
    },
    {
      "en": "Eindhoven",
      "zh": "埃因霍温",
      "code": "NLEIN"
    },
    {
      "en": "Vlissingen",
      "zh": "弗利辛恩港",
      "code": "NLVLI"
    }
  ],
  "BE": [
    {
      "en": "Antwerp",
      "zh": "安特卫普港",
      "code": "BEANR"
    },
    {
      "en": "Brussels",
      "zh": "布鲁塞尔",
      "code": "BEBRU"
    },
    {
      "en": "Zeebrugge",
      "zh": "泽布吕赫港",
      "code": "BEZEE"
    },
    {
      "en": "Ghent",
      "zh": "根特",
      "code": "BEGNE"
    },
    {
      "en": "Liège",
      "zh": "列日",
      "code": "BELGG"
    }
  ],
  "PL": [
    {
      "en": "Świętochłowice",
      "zh": "圣托霍沃维采",
      "code": "PLSWC"
    },
    {
      "en": "Katowice",
      "zh": "卡托维兹",
      "code": "PLKTW"
    },
    {
      "en": "Gdańsk",
      "zh": "格但斯克港",
      "code": "PLGDN"
    },
    {
      "en": "Gdynia",
      "zh": "格丁尼亚港",
      "code": "PLGDY"
    },
    {
      "en": "Warsaw",
      "zh": "华沙",
      "code": "PLWAW"
    },
    {
      "en": "Łódź",
      "zh": "罗兹",
      "code": "PLLOD"
    },
    {
      "en": "Szczecin",
      "zh": "什切青",
      "code": "PLSZZ"
    }
  ],
  "CZ": [
    {
      "en": "Prague",
      "zh": "布拉格",
      "code": "CZPRG"
    },
    {
      "en": "Brno",
      "zh": "布尔诺",
      "code": "CZBRQ"
    },
    {
      "en": "Ostrava",
      "zh": "俄斯特拉发",
      "code": "CZOSR"
    },
    {
      "en": "Plzeň",
      "zh": "比尔森",
      "code": "CZPLZ"
    }
  ],
  "AT": [
    {
      "en": "Vienna",
      "zh": "维也纳",
      "code": "ATVIE"
    },
    {
      "en": "Linz",
      "zh": "林茨",
      "code": "ATLNZ"
    },
    {
      "en": "Graz",
      "zh": "格拉茨",
      "code": "ATGRZ"
    },
    {
      "en": "Salzburg",
      "zh": "萨尔茨堡",
      "code": "ATSZG"
    }
  ],
  "SE": [
    {
      "en": "Gothenburg",
      "zh": "哥德堡港",
      "code": "SEGOT"
    },
    {
      "en": "Stockholm",
      "zh": "斯德哥尔摩",
      "code": "SESTO"
    },
    {
      "en": "Malmö",
      "zh": "马尔默",
      "code": "SEMMA"
    },
    {
      "en": "Helsingborg",
      "zh": "赫尔辛堡",
      "code": "SEHEL"
    }
  ],
  "CH": [
    {
      "en": "Basel",
      "zh": "巴塞尔",
      "code": "CHBSL"
    },
    {
      "en": "Zürich",
      "zh": "苏黎世",
      "code": "CHZRH"
    },
    {
      "en": "Geneva",
      "zh": "日内瓦",
      "code": "CHGVA"
    },
    {
      "en": "Bern",
      "zh": "伯尔尼",
      "code": "CHBRN"
    }
  ],
  "DK": [
    {
      "en": "Aarhus",
      "zh": "奥胡斯港",
      "code": "DKAAR"
    },
    {
      "en": "Copenhagen",
      "zh": "哥本哈根",
      "code": "DKCPH"
    },
    {
      "en": "Odense",
      "zh": "欧登塞",
      "code": "DKODE"
    }
  ],
  "NO": [
    {
      "en": "Oslo",
      "zh": "奥斯陆",
      "code": "NOOSL"
    },
    {
      "en": "Bergen",
      "zh": "卑尔根",
      "code": "NOBGO"
    },
    {
      "en": "Stavanger",
      "zh": "斯塔万格",
      "code": "NOSVG"
    }
  ],
  "FI": [
    {
      "en": "Helsinki",
      "zh": "赫尔辛基",
      "code": "FIHEL"
    },
    {
      "en": "Kotka",
      "zh": "科特卡港",
      "code": "FIKTK"
    },
    {
      "en": "Turku",
      "zh": "图尔库",
      "code": "FITKU"
    }
  ],
  "PT": [
    {
      "en": "Lisbon",
      "zh": "里斯本",
      "code": "PTLIS"
    },
    {
      "en": "Leixões",
      "zh": "莱克索斯港",
      "code": "PTLEI"
    },
    {
      "en": "Porto",
      "zh": "波尔图",
      "code": "PTOPO"
    },
    {
      "en": "Sines",
      "zh": "锡尼什港",
      "code": "PTSIE"
    }
  ],
  "GR": [
    {
      "en": "Piraeus",
      "zh": "比雷埃夫斯港",
      "code": "GRPIR"
    },
    {
      "en": "Athens",
      "zh": "雅典",
      "code": "GRATH"
    },
    {
      "en": "Thessaloniki",
      "zh": "塞萨洛尼基",
      "code": "GRSKG"
    }
  ],
  "KR": [
    {
      "en": "Busan",
      "zh": "釜山港",
      "code": "KRPUS"
    },
    {
      "en": "Incheon",
      "zh": "仁川",
      "code": "KRINC"
    },
    {
      "en": "Seoul",
      "zh": "首尔",
      "code": "KRSEL"
    },
    {
      "en": "Gwangyang",
      "zh": "光阳港",
      "code": "KRKAN"
    }
  ],
  "RU": [
    {
      "en": "Moscow",
      "zh": "莫斯科",
      "code": "RUMOW"
    },
    {
      "en": "Vladivostok",
      "zh": "海参崴港",
      "code": "RUVVO"
    },
    {
      "en": "Saint Petersburg",
      "zh": "圣彼得堡",
      "code": "RULED"
    },
    {
      "en": "Novorossiysk",
      "zh": "新罗西斯克港",
      "code": "RUNVS"
    }
  ],
  "IN": [
    {
      "en": "Nhava Sheva",
      "zh": "那瓦舍瓦港",
      "code": "INNSA"
    },
    {
      "en": "Mumbai",
      "zh": "孟买",
      "code": "INBOM"
    },
    {
      "en": "Chennai",
      "zh": "钦奈港",
      "code": "INMAA"
    },
    {
      "en": "New Delhi",
      "zh": "新德里",
      "code": "INDEL"
    },
    {
      "en": "Bengaluru",
      "zh": "班加罗尔",
      "code": "INBLR"
    }
  ],
  "VN": [
    {
      "en": "Ho Chi Minh City",
      "zh": "胡志明市",
      "code": "VNSGN"
    },
    {
      "en": "Haiphong",
      "zh": "海防港",
      "code": "VNHPH"
    },
    {
      "en": "Hanoi",
      "zh": "河内",
      "code": "VNHAN"
    },
    {
      "en": "Da Nang",
      "zh": "岘港",
      "code": "VNDAD"
    }
  ],
  "AE": [
    {
      "en": "Jebel Ali",
      "zh": "杰贝阿里港",
      "code": "AEJEA"
    },
    {
      "en": "Dubai",
      "zh": "迪拜",
      "code": "AEDXB"
    },
    {
      "en": "Abu Dhabi",
      "zh": "阿布扎比",
      "code": "AEAUH"
    },
    {
      "en": "Sharjah",
      "zh": "沙迦",
      "code": "AESHJ"
    }
  ],
  "SA": [
    {
      "en": "Dammam",
      "zh": "达曼港",
      "code": "SADMM"
    },
    {
      "en": "Jeddah",
      "zh": "吉达港",
      "code": "SAJED"
    },
    {
      "en": "Riyadh",
      "zh": "利雅得",
      "code": "SARUH"
    }
  ],
  "IL": [
    {
      "en": "Ashdod",
      "zh": "阿什杜德港",
      "code": "ILASH"
    },
    {
      "en": "Haifa",
      "zh": "海法港",
      "code": "ILHFA"
    },
    {
      "en": "Tel Aviv",
      "zh": "特拉维夫",
      "code": "ILTLV"
    }
  ],
  "TR": [
    {
      "en": "Istanbul",
      "zh": "伊斯坦布尔",
      "code": "TRIST"
    },
    {
      "en": "Izmir",
      "zh": "伊兹密尔",
      "code": "TRIZM"
    },
    {
      "en": "Mersin",
      "zh": "梅尔辛港",
      "code": "TRMER"
    }
  ],
  "BR": [
    {
      "en": "Santos",
      "zh": "桑托斯港",
      "code": "BRSSZ"
    },
    {
      "en": "Paranaguá",
      "zh": "巴拉那瓜港",
      "code": "BRPNG"
    },
    {
      "en": "São Paulo",
      "zh": "圣保罗",
      "code": "BRSAO"
    },
    {
      "en": "Rio de Janeiro",
      "zh": "里约热内卢",
      "code": "BRRIO"
    }
  ],
  "MX": [
    {
      "en": "Manzanillo",
      "zh": "曼萨尼约港",
      "code": "MXZLO"
    },
    {
      "en": "Lázaro Cárdenas",
      "zh": "拉萨罗卡德纳斯港",
      "code": "MXLZC"
    },
    {
      "en": "Mexico City",
      "zh": "墨西哥城",
      "code": "MXMEX"
    },
    {
      "en": "Monterrey",
      "zh": "蒙特雷",
      "code": "MXMTY"
    },
    {
      "en": "Veracruz",
      "zh": "韦拉克鲁斯港",
      "code": "MXVER"
    }
  ],
  "CL": [
    {
      "en": "San Antonio",
      "zh": "圣安东尼奥港",
      "code": "CLSAI"
    },
    {
      "en": "Valparaíso",
      "zh": "瓦尔帕莱索港",
      "code": "CLVAP"
    },
    {
      "en": "Santiago",
      "zh": "圣地亚哥",
      "code": "CLSCL"
    },
    {
      "en": "Antofagasta",
      "zh": "安托法加斯塔",
      "code": "CLANF"
    }
  ],
  "CO": [
    {
      "en": "Buenaventura",
      "zh": "布埃纳文图拉港",
      "code": "COBUN"
    },
    {
      "en": "Cartagena",
      "zh": "卡塔赫纳港",
      "code": "COCTG"
    },
    {
      "en": "Bogotá",
      "zh": "波哥大",
      "code": "COBOG"
    },
    {
      "en": "Medellín",
      "zh": "麦德林",
      "code": "COMDE"
    }
  ],
  "ID": [
    {
      "en": "Jakarta",
      "zh": "雅加达",
      "code": "IDJKT"
    },
    {
      "en": "Surabaya",
      "zh": "泗水",
      "code": "IDSUB"
    },
    {
      "en": "Semarang",
      "zh": "三宝垄",
      "code": "IDSRG"
    }
  ],
  "PH": [
    {
      "en": "Manila",
      "zh": "马尼拉",
      "code": "PHMNL"
    },
    {
      "en": "Cebu",
      "zh": "宿务",
      "code": "PHCEB"
    },
    {
      "en": "Davao",
      "zh": "达沃",
      "code": "PHDVO"
    }
  ],
  "MY": [
    {
      "en": "Port Klang",
      "zh": "巴生港",
      "code": "MYPKG"
    },
    {
      "en": "Kuala Lumpur",
      "zh": "吉隆坡",
      "code": "MYKUL"
    },
    {
      "en": "Penang",
      "zh": "槟城",
      "code": "MYPEN"
    },
    {
      "en": "Johor Bahru",
      "zh": "新山",
      "code": "MYJHB"
    }
  ],
  "TH": [
    {
      "en": "Bangkok",
      "zh": "曼谷",
      "code": "THBKK"
    },
    {
      "en": "Laem Chabang",
      "zh": "林查班港",
      "code": "THLCH"
    }
  ],
  "SG": [
    {
      "en": "Singapore",
      "zh": "新加坡",
      "code": "SGSIN"
    }
  ],
  "SEA": [
    {
      "en": "Singapore",
      "zh": "新加坡",
      "code": "SGSIN"
    },
    {
      "en": "Port Klang",
      "zh": "巴生港",
      "code": "MYPKG"
    },
    {
      "en": "Bangkok",
      "zh": "曼谷",
      "code": "THBKK"
    }
  ],
  "NZ": [
    {
      "en": "Auckland",
      "zh": "奥克兰",
      "code": "NZAKL"
    },
    {
      "en": "Tauranga",
      "zh": "陶朗加港",
      "code": "NZTRG"
    },
    {
      "en": "Wellington",
      "zh": "惠灵顿",
      "code": "NZWLG"
    },
    {
      "en": "Christchurch",
      "zh": "基督城",
      "code": "NZCHC"
    }
  ],
  "ZA": [
    {
      "en": "Durban",
      "zh": "德班港",
      "code": "ZADUR"
    },
    {
      "en": "Cape Town",
      "zh": "开普敦",
      "code": "ZACPT"
    },
    {
      "en": "Johannesburg",
      "zh": "约翰内斯堡",
      "code": "ZAJNB"
    }
  ],
  "LT": [
    {
      "en": "Vilnius",
      "zh": "维尔纽斯",
      "code": "LTVNO"
    },
    {
      "en": "Klaipėda",
      "zh": "克莱佩达港",
      "code": "LTKLJ"
    },
    {
      "en": "Kaunas",
      "zh": "考纳斯",
      "code": "LTKUN"
    },
    {
      "en": "Šiauliai",
      "zh": "希奥利艾",
      "code": "LTSQQ"
    }
  ],
  "LV": [
    {
      "en": "Riga",
      "zh": "里加港",
      "code": "LVRIX"
    },
    {
      "en": "Ventspils",
      "zh": "文茨皮尔斯港",
      "code": "LVVNT"
    }
  ],
  "EE": [
    {
      "en": "Tallinn",
      "zh": "塔林港",
      "code": "EETLL"
    },
    {
      "en": "Muuga",
      "zh": "穆加港",
      "code": "EEMUG"
    }
  ],
  "HU": [
    {
      "en": "Budapest",
      "zh": "布达佩斯",
      "code": "HUBUD"
    },
    {
      "en": "Debrecen",
      "zh": "德布勒森",
      "code": "HUDEB"
    }
  ],
  "RO": [
    {
      "en": "Constanța",
      "zh": "康斯坦察港",
      "code": "ROCND"
    },
    {
      "en": "Bucharest",
      "zh": "布加勒斯特",
      "code": "ROBUH"
    }
  ],
  "SK": [
    {
      "en": "Bratislava",
      "zh": "布拉迪斯拉发",
      "code": "SKBTS"
    },
    {
      "en": "Košice",
      "zh": "科希策",
      "code": "SKKSC"
    }
  ]
};

export const QQ_SOP_SCRIPTS: QuickQuoteSopScript[] = [
  {
    "id": 1,
    "mod": "样品政策与规格",
    "title": "免费样品政策（常规前3卷免/特种自费/满500卷退·上限10卷）",
    "rule": "常规基础材质（PLA/PETG/ABS/ASA/TPU等）前3卷免费，超3卷按100–499卷单价1.4倍收费（采购总数不限10卷）；特种/高温/增强/金属色不含免费；大货满500卷全额退还/抵扣样品费（最高抵扣上限10卷）；先汇总Normal DDP Total再扣减免费额度。",
    "zh": "我们为潜在合作客户提供常规基础材质（如 PLA、PETG、ABS、ASA、TPU 等）前 3 卷免费测试样品（3D 线材与平面线材政策一致），超过 3 卷的部分按样品单价收取；特种/高温/增强类材料不含免费，按样品单价核算。报价单中我们将清晰列明产品原价、运费及免费减免金额，运费与关税由客户承担。后续正式大货订单满 500 卷时，我们将全额退还或抵扣您此前支付的样品产品费（最高抵扣上限 10 卷）。",
    "en": "We offer the first 3 spools of our standard materials (e.g., PLA, PETG, ABS, ASA, TPU) free of charge for testing — the same policy applies to both our 3D printing filaments and flat-line printing consumables. Additional spools are charged at our standard sample rate (specialty, engineering, and high-temperature grades are excluded from free samples and quoted at sample rates). On your sample quotation, we itemize the standard product value alongside the free-sample credit so the savings are transparent, while international shipping and destination import duties are borne by the buyer. Once your subsequent bulk order reaches 500 spools, the sample product fees you paid will be refunded or credited in full (up to a maximum of 10 paid sample spools)."
  },
  {
    "id": 2,
    "mod": "样品政策与规格",
    "title": "可提供的材质、颜色与直径范围",
    "rule": "常备1.75mm现货；2.85mm非标需确认库存或MOQ 100–300卷/色；工程/CF/GF/金属/PEEK/PEI/ESD/阻燃等特种料原则上不适用前3卷免费。",
    "zh": "我们提供全系列 1.75mm 标准线径、多色系及可定制规格的 3D 打印线材，覆盖基础与耐候款（PLA/PLA+/高速PLA/PETG/PCTG/ABS/ASA/HIPS）、柔性弹性体（TPU/TPE/发泡TPU）、工程与增强复合材料（PA尼龙/PC/PP/POM及CF碳纤/GF玻纤）、特种功能级（PEEK/PEI/ESD/阻燃/PVA水溶）及特殊质感美学款（丝绸/哑光/金属/木质/大理石/双三色/变色/LW-PLA）。请告知计划测试的具体材质、颜色及设备型号。",
    "en": "We supply a comprehensive range of 1.75 mm FDM 3D printing filaments across multiple colors and custom specifications, covering Standard & Weather-Resistant (PLA, PLA+, High-Speed PLA, PETG, PCTG, ABS, ASA, HIPS), Flexible Elastomers (TPU, TPE, Foaming TPU), Engineering & Reinforced Composites (PA Nylon, PC, PP, POM, CF/GF), Specialty & Functional Grades (PEEK/PEI, ESD-safe, UL94 V-0 FR, PVA/BVOH), and Aesthetic/Special-Effect (Silk, Matte, Metal, Wood, Marble, Dual-/Tri-Color, Color-Changing, LW-PLA). Please let us know your target materials, colors, and printer models."
  },
  {
    "id": 3,
    "mod": "样品政策与规格",
    "title": "默认克重/卷重与退费抵扣上限（1kg标准卷/抵扣上限10卷）",
    "rule": "默认1kg/卷标准卷；常规前3卷免费（特殊/工程/高温不含），超3卷按1.4倍拿样价（购买数量不限10卷）；大货满500卷全额退还/抵扣（最高抵扣上限10卷）；对外不暴露1.4x。",
    "zh": "样品默认按 1kg/卷标准卷提供。常规材质前 3 卷免费（特殊/工程/高温材质不含免费，按样品单价核算），超过 3 卷的部分按样品单价收费；后续正式大货订单满 500 卷后，此前支付的样品产品费将全额退还或抵扣（最高抵扣上限 10 卷）。",
    "en": "Test samples are supplied as standard 1 kg spools. The first 3 spools of standard materials are free of charge (specialty, engineering, and high-temperature materials are excluded from free samples and billed at sample rates), and any additional spools are billed at our standard sample rate. Once your subsequent bulk order reaches 500 spools, the sample product fees you paid will be refunded or credited in full (up to a maximum of 10 paid sample spools)."
  },
  {
    "id": 4,
    "mod": "样品政策与规格",
    "title": "样品寄出前置条件（五要素 + 欧盟 EORI/VAT）",
    "rule": "收齐①材质与数量②线径③颜色④测试机型/工况⑤完整收货地址含邮编及电话（欧盟客户加收 EORI/VAT 号）后再备样核价。",
    "zh": "为确保精准发样并快速核算运费，请先提供以下信息：1. 所需材质及数量；2. 线径（默认 1.75mm）；3. 目标颜色；4. 测试机型及打印工况条件；5. 完整收货地址（含国家、城市、街道、邮编）、收件人电话（欧盟商业清关请同时提供公司 EORI / VAT 号）。",
    "en": "To prepare the exact samples and calculate accurate freight costs, could you please share: (1) Target materials and quantity; (2) Filament diameter (standard 1.75 mm); (3) Preferred colors; (4) Test printer model(s) and printing conditions; (5) Complete shipping address (country, city, street, postal code), contact phone number, and company EORI/VAT number (for EU commercial customs clearance)."
  },
  {
    "id": 5,
    "mod": "运费与关税规则",
    "title": "样品是否包邮（外部费用100%客户承担）",
    "rule": "样品一律不包邮，运费/关税/清关杂费全由客户承担，支持预付运费代发或客户 DHL/FedEx/UPS 到付账号。",
    "zh": "常规样品本体免费提供，但不包含国际运费、目的国关税及清关等外部费用（您可选择预付运费由我司代发，或提供您的 DHL/FedEx/UPS 到付账号）。",
    "en": "While the qualifying sample spools themselves are free of charge, international freight, destination customs duties, and clearance fees are borne by the buyer. You may either prepay the shipping cost for us to arrange dispatch, or provide your DHL/FedEx/UPS collect account."
  },
  {
    "id": 6,
    "mod": "运费与关税规则",
    "title": "运费确认与发货流程",
    "rule": "严禁未确认运费直接发货；核算实重与体积重并书面确认收款后再寄出。",
    "zh": "收到您的具体样品清单和完整收货地址后，我们会第一时间向物流商核算并发送预估运费与税费明细，待您确认并完成费用支付后立即安排寄出。",
    "en": "Once we receive your sample list and complete shipping address, we will immediately check with our courier and send you an estimated shipping and tax breakdown. Dispatch will be arranged as soon as you confirm and complete the payment."
  },
  {
    "id": 7,
    "mod": "运费与关税规则",
    "title": "关税与进口税条款（样品 DDU/DAP 或 DDP单列 vs 大货）",
    "rule": "样品默认 DDU/DAP 不包税；若走 DDP 空派须单独列行由客户全额预付；大货可协商 EXW/FOB/CIF/DDP。",
    "zh": "样品阶段默认不包税（DDU/DAP），目的国关税由收件方自行承担（如需 DDP 空派包税到门，运费及清关税费将单独列明由客户预付）；后续正式大货订单可根据您的需求灵活协商 EXW、FOB、CIF 或 DDP（双清包税到门）条款。",
    "en": "Sample shipments are sent on DDU/DAP terms by default (duties and taxes unpaid, borne by the consignee; if DDP air delivery is requested, the shipping and duty-paid clearance fee will be itemized separately for buyer prepayment). For subsequent bulk orders, we can flexibly negotiate EXW, FOB, CIF, or DDP (Delivered Duty Paid, door-to-door) terms based on your preference."
  },
  {
    "id": 8,
    "mod": "运费与关税规则",
    "title": "运费报价前置条件（首轮预估 vs 凭邮编锁价）",
    "rule": "两阶段：①无准确邮编可先按目的国框架预估抢时效，必标 Estimated；②最终锁价发货须收齐完整地址+邮编+电话（欧盟加收EORI/VAT）向货代核实偏远费。",
    "zh": "我们可以先按目的国为您提供一个参考预估运费（最终准确运费与偏远地区附加费需凭准确邮编核实）。为尽快为您锁价并安排发样，请提供包含国家、城市、街道及邮编（Postal Code）的完整收货地址与联系电话。",
    "en": "We can provide an initial estimated freight quote by destination country first; however, final courier rates and any remote-area surcharges depend on the exact postal code. To finalize the exact freight cost and arrange dispatch, please share your complete shipping address (country, city, street, and postal code) along with a contact phone number."
  },
  {
    "id": 9,
    "mod": "目录与商务条款",
    "title": "最新电子目录发送方式（附件 + Google Drive 双通道）",
    "rule": "邮件附件（精简 PDF）+ Google Drive 双通道；更新目录时务必用「管理版本」覆盖原文件保持链接不变。",
    "zh": "随信附上我司最新版产品电子目录（邮件附件及云盘链接均可直接查看/下载）：https://drive.google.com/drive/folders/3D-Filament-Catalog",
    "en": "Please find our latest product catalog attached to this email, or view/download it directly via Google Drive: https://drive.google.com/drive/folders/3D-Filament-Catalog"
  },
  {
    "id": 10,
    "mod": "目录与商务条款",
    "title": "单价报价策略与首轮回复红线（100卷起阶梯 / 仅报裸货价）",
    "rule": "100–499 / 500–1,999 / 2,000+ 阶梯，默认 EXW 中山 / FOB 深圳或广州，15天有效（±1.5%重算）；首轮大货仅报裸货价，严禁揉进DDP运费，特种料须分材质报价。",
    "zh": "我们采用按数量分档的阶梯报价（公版大货 100 卷起订，按 100–499 / 500–1,999 / 2,000+ 卷分档，首轮默认提供 EXW 中山或 FOB 深圳/广州产品裸价，报价有效期 15 天）。我们也支持海运/铁运 DDP 双清包税到门服务，确认大货数量与收货邮编后可为您单独核算透明运费与关税明细。请告知目标材质、预计采购量及是否需要 OEM 贴牌包装，确认后我将为您出具正式报价单。",
    "en": "We offer tiered pricing based on order volume (bulk MOQ starts at 100 spools, tiered at 100–499 / 500–1,999 / 2,000+ spools; initial quotations are provided on EXW Zhongshan or FOB Shenzhen/Guangzhou product-only terms, valid for 15 days). Sea/rail DDP door-to-door delivery is also available, with transparent freight and duty breakdowns quoted separately once your order volume and delivery postal code are confirmed. Please share your target materials, estimated volume, and any OEM packaging requirements so I can prepare a formal quotation."
  },
  {
    "id": 11,
    "mod": "目录与商务条款",
    "title": "MOQ 起订量标准（样品1卷起/公版100卷/OEM 500卷/退样上限10卷）",
    "rule": "样品1卷起测（常规前3卷免费，特殊/工程/高温不含，大货满500卷退费抵扣上限10卷）；公版常规大货100卷起（混色混款）；OEM贴牌/彩盒500卷起；专色500卷/色起。",
    "zh": "样品单与正式订单分开计算：样品单支持 1 卷起测（常规材质前 3 卷免费，特殊/工程/高温材质不含免费，超出部分按样品单价收费，运费与关税自理；后续正式大货满 500 卷全额退还/抵扣已付样品产品费，最高抵扣上限 10 卷）；正式订单公版常规款 MOQ 仅需 100 卷起（支持混色混款），OEM 贴牌/定制包装为 500 卷起，专色定制为 500 卷/色起（不足 500 卷需另收调色开机费）。",
    "en": "Sample orders and bulk orders are handled separately: Sample orders (from 1 spool) include the first 3 spools of standard materials free (specialty, engineering, and high-temperature materials are excluded from free samples), with additional spools charged at the sample rate and shipping/duties borne by the buyer (paid sample product fees are 100% refunded or credited once bulk orders reach 500 spools, up to a maximum of 10 paid sample spools). Bulk MOQ is 100 spools for standard neutral stock models (mixed colors/models allowed), 500 spools for OEM private-label/custom packaging, and 500 spools per color for custom Pantone/RAL matching (orders below 500 spools incur a color-matching setup fee)."
  },
  {
    "id": 12,
    "mod": "目录与商务条款",
    "title": "付款方式、手续费铁律（T/T OUR / PayPal +5%）与防诈骗声明",
    "rule": "样品100%预付；大货T/T 30%+70%；L/C限2万-3万美元以上买方担费；无OA；T/T手续费买方承担(OUR)，PayPal加收5%；所有正式PI必附防改账号声明。",
    "zh": "样品单需 100% 预付运费、预估税费及超量样品费（支持 T/T、PayPal 或阿里信保；PayPal 需加收 5% 平台手续费，T/T 银行手续费由汇款方承担以确保全额到账）；正式大货默认 T/T 30% 定金 + 70% 发货前付清。单笔 2 万–3 万美元以上可接受不可撤销即期信用证（L/C at sight，银行费买方承担），新客暂不支持 OA 账期。*安全提示：我司任何银行账号变更均须通过电话/视频二次核实，切勿仅凭邮件更改汇款账户。*",
    "en": "For sample orders, 100% prepayment of shipping, estimated taxes, and any applicable sample fees is required prior to dispatch (via T/T, PayPal with a 5% transaction fee, or Alibaba Trade Assurance; T/T bank charges are borne by the remitter on an OUR basis to ensure full net receipt). For bulk orders, our standard term is T/T (30% deposit, 70% balance before shipment). Irrevocable L/C at sight is acceptable for orders over USD 20,000–30,000 (bank charges borne by buyer). OA credit terms are not available for new accounts. *Security Notice: Any change to our bank details must be verified via phone or video call — never remit funds to an altered account based on email instructions alone.*"
  },
  {
    "id": 13,
    "mod": "目录与商务条款",
    "title": "交期标准（现货 3–7 / 大货 7–15 / OEM 15–25 工作日）",
    "rule": "自收到款项/定金及包装设计稿定稿起算；专色或特殊配方额外 +1–2 周。",
    "zh": "交期自收到款项/定金及确认包装设计稿后起算：①样品及常规现货：3–7 个工作日；②公版常规大货：7–15 个工作日；③OEM 贴牌/定制包装订单：15–25 个工作日；④专色定制或特殊配方需额外增加约 1–2 周打样及色母备料周期。",
    "en": "Lead times (counted from receipt of payment/deposit and artwork confirmation) are: (1) Samples & standard stock: 3–7 working days; (2) Standard neutral bulk orders: 7–15 working days; (3) OEM private-label / custom packaging: 15–25 working days; (4) Custom color matching or special formulations require an additional 1–2 weeks for color proofing and raw material preparation."
  },
  {
    "id": 14,
    "mod": "物流与海外仓",
    "title": "无欧洲海外仓 — 中国生产基地直发优势话术",
    "rule": "全部中国基地直发，转化为最新批次、最新配方、无海外仓积压受潮风险及更具竞争力出厂价。",
    "zh": "目前我们所有订单均由中国生产基地直发（支持空运快递及海运/铁运 DDP 双清包税门到门）。由于 3D 打印新材料及特种配方迭代速度很快，中国直发不仅能为您提供更具竞争力的出厂价格，还能确保您每次收到的都是最新生产批次和最新升级配方的产品，避免海外仓积压带来的受潮或型号滞后问题。",
    "en": "Currently, all orders are shipped directly from our manufacturing base in China worldwide (supporting express air freight as well as sea/rail DDP door-to-door delivery). Because 3D printing materials and specialty formulations evolve rapidly, shipping factory-direct not only gives you more competitive pricing, but also ensures you always receive the freshest production batches and latest formulations — without the risk of moisture absorption or outdated stock from overseas warehousing."
  },
  {
    "id": 15,
    "mod": "发信与跟进规范",
    "title": "发信规范与对外统一署名（Xu Wei / 不设固定展示邮箱）",
    "rule": "直接按原客户邮件线程回复（不设固定展示邮箱）；对外统一署名 Xu Wei。",
    "zh": "顺颂商祺，\nXu Wei",
    "en": "Best regards,\nXu Wei"
  },
  {
    "id": 16,
    "mod": "发信与跟进规范",
    "title": "高意向但背景未核实客户跟进节奏（内部流程）",
    "rule": "先破冰抢时效（组合调用 #1/#4/#9），待客户回复需求/域名/社媒后同步背调，再定制报价与谈判策略。",
    "zh": "【内部执行流程，无对外话术；首轮破冰请直接组合调用第 1、4、9 题话术】",
    "en": "[Internal workflow only — do not send to clients. For the first reply, combine templates #1, #4, and #9.]"
  },
  {
    "id": 17,
    "mod": "产品资质与认证",
    "title": "欧盟 RoHS 2.0 环保认证（SGS · 首轮不暴露编号）",
    "rule": "PLA (SZXEC25002570602) & PETG (SZXEC25003416701) 均10项全检Pass；首轮不直接暴露编号，抬头为惠州三慈（OEM敏感先发脱敏版，原件按关联制造主体说明）。",
    "zh": "我们的主力耗材（PLA 及 PETG 系列）均已通过国际权威机构 SGS 的欧盟 RoHS 2.0 环保指令（(EU) 2015/863）全项检测（10 项重金属及邻苯二甲酸酯均未检出，结论 Pass），完全符合欧美市场的环保准入与清关要求。如需合规备案或清关审核，我们可随时按需提供英文版 SGS 检测报告及合规证明。",
    "en": "Our mainstream filaments (PLA and PETG series) are fully compliant with the EU RoHS 2.0 Directive (EU) 2015/863, tested and verified by SGS (all 10 restricted hazardous substances, including heavy metals and phthalates, are Not Detected / Pass), meeting environmental compliance and customs clearance requirements for Europe and North America. English SGS test reports and compliance documentation are available upon request for your records."
  },
  {
    "id": 18,
    "mod": "技术参数与兼容性",
    "title": "线径公差、整齐排线与拓竹 Bambu Lab AMS 兼容性",
    "rule": "1.75mm 公差 ±0.02–0.03mm；标准塑料盘 (200mm×65–68mm) 直插 AMS；纸盘建议加护边环；明确不含原厂 RFID 芯片，选 Generic 预设。",
    "zh": "我们的 1.75mm 线材严格控制公差在 ±0.02–0.03mm 以内，采用整齐排线工艺防止打印打结缠绕。标准塑料线盘（外径 200mm，宽 65–68mm）可直接适配 Bambu Lab AMS 等主流多色系统（不含原厂 RFID 芯片，装机后选择对应材质的 Generic 预设即可正常使用）；如选用环保纸盘，建议在 AMS 中搭配护边环使用以防纸屑磨损。",
    "en": "Our 1.75 mm filaments are manufactured to a tight tolerance of ±0.02–0.03 mm with neat mechanical winding to prevent tangling. Our standard plastic spools (200 mm OD × 65–68 mm width) are fully compatible with Bambu Lab AMS and other mainstream multi-color systems (please note they do not include Bambu RFID tags — simply select the corresponding Generic material profile). If you choose cardboard spools, we recommend using spool rim adapters in the AMS to prevent edge wear."
  },
  {
    "id": 19,
    "mod": "技术参数与兼容性",
    "title": "高速打印适配（300–600mm/s）与防潮烘干建议",
    "rule": "区分普通 PLA 与高速 PLA；高吸湿材质（PA/CF 70–80℃ 6–12h，PETG/TPU 50–65℃ 4–6h）须提醒防潮与烘干。",
    "zh": "我们提供专为高速打印机（如 Bambu Lab、K1、Voron 等）优化的高速线材系列，支持最高 300–600mm/s 高速挤出。所有线材出厂均采用真空+干燥剂密封；对于 PA（尼龙）、CF/GF 增强料、PETG、TPU 等易吸湿材料，建议开封后密封防潮存放，打印前充分烘干以获得最佳力学与表面效果。",
    "en": "We offer high-speed filament series specifically formulated for high-speed printers (such as Bambu Lab, Creality K1, and Voron), supporting print speeds up to 300–600 mm/s. Every spool is vacuum-sealed with desiccant before shipment. For hygroscopic materials such as PA (Nylon), CF/GF composites, PETG, and TPU, we recommend dry storage after opening and pre-drying before printing for optimal mechanical strength and surface finish."
  },
  {
    "id": 20,
    "mod": "OEM 与定制规范",
    "title": "OEM 贴牌流程、矢量稿要求与亚马逊 FBA 贴标",
    "rule": "矢量源文件（AI/PDF/CDR，300 DPI，文字转曲）→ 刀版定稿 → 排产；满 500 卷免费代贴 FNSKU/Made in China/外箱 FBA 标（单箱 13.1kg <15kg）。",
    "zh": "OEM 贴牌与定制包装流程为：确认订单并付定金 → 您提供矢量设计文件（AI/PDF/CDR 格式）→ 我们出具刀版效果图供您书面定稿 → 安排印刷与生产。针对亚马逊卖家，我们支持免费代贴 FNSKU 条码、Made in China 标及外箱 FBA 标（满 500 卷免费，符合单箱 <15kg 入仓标准）。",
    "en": "Our OEM customization workflow is straightforward: order & deposit confirmation → you provide vector artwork files (AI/PDF/CDR) → we prepare die-line proofs for your written approval → printing & mass production. For Amazon sellers, we also support applying FNSKU labels, \"Made in China\" stickers, and FBA carton labels (free for orders of 500+ spools, with standard cartons under 15 kg for FBA compliance)."
  },
  {
    "id": 21,
    "mod": "OEM 与定制规范",
    "title": "打样费、专色调色开机费与知识产权声明",
    "rule": "专色不足 500 卷/色收调色开机费（约 $150–$300/色）；彩盒打样费实报实销（满 500 卷可退）；客户须确保商标合法授权。",
    "zh": "如需在批量前安排定制彩盒打样或不足 500 卷/色的 Pantone 专色调色，将按实际制版/开机成本收取打样调色费（后续达到起订量要求可按约定抵扣大货款）。同时请确保您提供的 OEM 商标、Logo 及包装设计拥有合法使用权，以保障顺利生产与清关。",
    "en": "If pre-production custom box proofing or Pantone color matching below 500 spools/color is required, a proofing/setup fee applies based on actual tooling costs (which may be credited toward qualifying bulk orders as agreed). Please also ensure that all logos, trademarks, and packaging designs provided for OEM orders are legally authorized for your use to ensure smooth production and customs clearance."
  },
  {
    "id": 22,
    "mod": "产品资质与合规",
    "title": "MSDS、原产地证 CO/Form E、HS 编码与食品级边界",
    "rule": "常备英文 MSDS/SDS；严禁承诺 FDA/食品接触认证；大货可办 CO/Form E；参考 HS Code 3916.90（以清关行为准）。",
    "zh": "除主力材质的 SGS 欧盟 RoHS 2.0 报告外，我们可按需提供英文版 MSDS/SDS 安全数据表（用于空海运订舱及平台合规审核），并可为大货订单协助办理原产地证（CO / Form E 等）。出口参考 HS 编码一般为 3916.90（具体以目的国清关行最终归类为准）。另请注意，常规 3D 打印线材属工业/消费级材料，不建议直接用于食品接触场景。",
    "en": "In addition to our SGS EU RoHS 2.0 test reports for mainstream materials, we can provide English MSDS/SDS sheets upon request for air/sea freight booking and marketplace compliance, as well as assist with Certificates of Origin (CO / Form E, etc.) for bulk orders. The reference HS Code for 3D printing filament is typically 3916.90 (subject to final classification by your local customs broker). Please note that standard 3D printing filaments are not certified for direct food contact."
  },
  {
    "id": 23,
    "mod": "质量标准与售后",
    "title": "客诉判定、质保期与“受潮 vs 品质”防火墙（L3 严禁承诺退款）",
    "rule": "未开封常规 12–18 个月、高吸湿料 6–12 个月；先区分是否真空完好，拆封发脆先烘干复测；收货 15 天内凭批次号+视频核实后人工审批补货/抵扣，严禁 AI 承诺全额退款或海外退货运费。",
    "zh": "我们对每一批次产品实行严格质检（未开封真空状态下常规材质保质期 12–18 个月）。如您在收货后发现任何品质异常（如真空漏气、排线打结、线径异常等），请在收货后 15 天内提供线盘批次号、问题照片/视频及涉及数量（如已拆封后出现发脆或拉丝，通常为吸湿导致，建议先按对应材质烘干后复测）。经质检团队核实确属生产问题的，我们将为您安排免费补发或在下次订单中直接抵扣货款。",
    "en": "We conduct strict quality inspections on every batch (shelf life is 12–18 months unopened in vacuum-sealed condition for standard materials). If you encounter any manufacturing defects upon receipt (such as broken vacuum seals, tangling, or diameter deviations), please contact us within 15 days of delivery with the spool batch number, photos/videos, and affected quantity (note: brittleness or stringing after opening is typically caused by moisture absorption and can be resolved by drying). Once verified by our QC team as a production defect, we will provide free replacements or credit the amount toward your next order."
  },
  {
    "id": 24,
    "mod": "商务谈判与边界",
    "title": "独家代理权、区域保护与超 15 天锁价（L3 强制转人工）",
    "rule": "严禁 AI 承诺独家代理、区域保护或超 15 天锁价；礼貌承接并说明需基于首单表现及年度采购计划由管理层专项评估。",
    "zh": "非常感谢您对长期深度合作的认可。关于区域独家代理、市场保护或年度框架协议，我们持开放态度，但需在双方完成首轮试单合作后，结合目标市场的年度采购计划由管理层专项评估敲定。建议我们先从样品测试与首批试单启动合作。",
    "en": "Thank you for your interest in a long-term strategic partnership. We are open to discussing regional exclusivity, market protection, or annual framework agreements; however, these require management review based on initial trial order performance and committed annual volume. We recommend starting with sample testing and an initial trial order first."
  },
  {
    "id": 25,
    "mod": "商务谈判与边界",
    "title": "客户砍价、比价与索要底价应对（守住 12%/20% 毛利底线）",
    "rule": "常规毛利底线 ≥12%，特种 ≥20%；先问 Target Price 与量 → 引导靠提升阶梯/Refill 无盘/简化包装/整柜降本 → 破底线转人工。",
    "zh": "理解您对采购成本的考量。我们的报价基于全新优质原料、严格 ±0.02mm 激光测径公差控制及稳定排线品控，避免低价回料导致的堵头和售后损失。如您有明确的目标价位，欢迎告知目标价及预计采购规模，我们可以看看是否能通过优化采购阶梯、选用 Refill 无盘装/简化包装或整柜出货为您争取更有竞争力的方案。",
    "en": "We fully understand the importance of cost competitiveness. Our pricing reflects 100% virgin raw materials, strict ±0.02 mm laser-monitored tolerance, and consistent neat winding — helping you avoid nozzle clogs and customer returns common with recycled low-cost filaments. If you have a specific target price in mind, please share your target price and projected volume so we can explore optimizing cost through higher volume tiers, refill/simplified packaging options, or full-container loading."
  },
  {
    "id": 26,
    "mod": "发信与跟进规范",
    "title": "样品签收后标准化跟进节奏（D+3 / D+7 / D+14）",
    "rule": "签收 D+3 确认收货附参数 → D+7 问上机表现 → D+14 推进首批 100 卷公版试单或 500 卷退样费方案。",
    "zh": "【签收后第 7 天跟进参考】您好，查到样品已于上周签收，想跟进一下您的上机测试进展——线材在流畅度、层纹表现和设备适配方面是否符合预期？如需任何打印参数建议，随时告知；如果测试满意，我们可以为您核算首批 100 卷公版试单或 500 卷（享样品费全额退还）的正式报价。",
    "en": "[Day-7 Follow-Up Template] Hi [Name], I saw that the samples were delivered last week and wanted to check in on your testing progress. How are the filaments performing in terms of extrusion consistency, surface finish, and printer compatibility? Please let me know if you need any printing parameter recommendations. Once testing meets your expectations, I would be happy to prepare a formal quotation for your first 100-spool stock order or a 500-spool order (which qualifies for a full refund of your sample product fees)."
  },
  {
    "id": 27,
    "mod": "工厂实力与验厂",
    "title": "工厂规模、70 条产线、月产 600 吨与视频验厂背书",
    "rule": "统一口径：70 条自动化挤出生产线，月产能 600 吨以上（约 60 万卷/月）；全线激光测径；支持视频看厂、出货前 QC 及 SGS/TUV 第三方验货。",
    "zh": "我们是源头规模化制造工厂，拥有 70 条自动化 3D 打印耗材挤出生产线，月产能超过 600 吨，全线配备在线激光测径仪与自动化排线品控，能够稳定保障大批量订单的交付与批次一致性。我们随时欢迎预约视频验厂，大货出货前可提供实拍质检报告/视频，也完全支持您指定的第三方机构（如 SGS/TUV）验货。",
    "en": "We are a direct large-scale manufacturer operating 70 automated 3D filament extrusion lines with a monthly production capacity exceeding 600 tons. Every line is equipped with real-time laser diameter gauges and automated neat-winding systems to guarantee batch-to-batch consistency and reliable lead times. We welcome live video factory tours anytime, provide pre-shipment QC photos/videos before dispatch, and fully support third-party inspections (e.g., SGS/TUV) arranged by the buyer."
  },
  {
    "id": 28,
    "mod": "产品形态与创新",
    "title": "Refill 无盘替换装支持与降本环保优势",
    "rule": "支持 Refill 无盘装（配纸芯+固定扎带，适配拓竹复用盘），比塑料盘省约 $0.20–$0.40/卷；提醒装盘后再剪扎带防散线。",
    "zh": "我们支持 Refill 无盘替换装（兼容 Bambu Lab 等主流可复用线盘，配标准纸芯及定位扎带），不仅符合欧美环保趋势，还能有效降低单卷包材成本与物流重量。如您计划面向环保市场或打印农场出货，可随时告知需求，我们为您提供 Refill 专项阶梯报价。",
    "en": "We support spoolless Refill filaments (compatible with Bambu Lab and other mainstream reusable spools, supplied with a cardboard core and securing ties). Refill options align with European sustainability preferences while reducing packaging cost and shipping weight. Please let us know if you would like tiered pricing for Refill packs alongside spooled options."
  },
  {
    "id": 29,
    "mod": "欧盟清关红线",
    "title": "样品申报价值（绝不写 $0）与 EORI / VAT 号",
    "rule": "绝不写 $0 商业发票！按合理样品价值申报并注明 Samples of no commercial value, value for customs purposes only；坚持低报须书面自担扣关罚款风险。",
    "zh": "为确保样品在欧盟海关顺利放行、避免因零申报或极低申报触发查验扣关，商业发票将按合理样品价值如实申报并注明“仅供测试无商业价值（value for customs purposes only）”。同时请提供贵司的 EORI / VAT 号，以便快递商快速清关（若选择 DDP 空派包税渠道则由我司物流商统一清关）。",
    "en": "To ensure smooth EU customs clearance and avoid inspection delays or penalties caused by zero/under-declaration, our commercial invoice will declare a reasonable sample value marked \"Samples of no commercial value — value for customs purposes only.\" Please also share your company EORI / VAT number for express clearance (or choose our DDP air service if you prefer all-inclusive door-to-door clearance)."
  },
  {
    "id": 30,
    "mod": "欧盟合规新规",
    "title": "欧盟 GPSR（欧代）与 EPR 包装法（严禁承诺我司提供欧代）",
    "rule": "严禁 AI 承诺由我司提供欧代！欧代信息、德国 LUCID / 法国 Triman 标须由进口商自行提供，我司可在 OEM 环节代印代贴（满 500 卷免费）。",
    "zh": "针对欧盟 GPSR 通用产品安全法规及德/法 EPR 包装法要求，您只需提供贵司的欧盟负责人（欧代）信息、产品警示语及环保回收标（如德国绿点/法国 Triman 标志），我们可在 OEM 包装印刷或外盒贴标环节为您精准代印或代贴（满 500 卷免费服务）。",
    "en": "To support your compliance with the EU GPSR and EPR packaging regulations (such as German LUCID and French Triman), simply provide your EU Responsible Person details, safety warnings, and recycling symbols — we can print them directly onto your OEM packaging or apply them as labels during production (free for orders of 500+ spools)."
  },
  {
    "id": 31,
    "mod": "品质一致性",
    "title": "批次色差控制（ΔE ≤ 1.5–2.0）与彩虹/渐变换色周期",
    "rule": "同色批次 ΔE ≤ 1.5–2.0；复购提醒提供上批批次号比对留样；渐变/彩虹料下单前主动确认短渐变 15–30g vs 长渐变 50–100g 周期。",
    "zh": "我们对同色系大货严格执行批次色差管控（ΔE ≤ 1.5–2.0），建议您在复购补单时提供上一批次编号，我们将调取留样进行色母比对，确保不同批次颜色高度一致。对于彩虹/渐变类线材，我们也可提前告知换色克重周期（如短渐变/长渐变），确保匹配您的终端打印场景。",
    "en": "We enforce strict batch-to-batch color consistency (ΔE ≤ 1.5–2.0). For repeat orders, simply reference your previous batch number so our QC team can match the masterbatch against retained samples. For rainbow/gradient filaments, we also specify the color-transition cycle (short vs. long gradient) upfront to ensure it fits your end-use applications."
  },
  {
    "id": 32,
    "mod": "客户分型策略",
    "title": "客户画像识别：打印农场 vs 品牌商/亚马逊/分销商（内部指引）",
    "rule": "打印农场主推 2kg–5kg 大卷/Refill 无盘/简化包装/600吨不断供；品牌/亚马逊/分销商主推 OEM 彩盒/FNSKU与欧代代贴/单箱<15kg FBA/SGS RoHS+MSDS/差异化特种料。",
    "zh": "【内部销售策略指引，无对外固定话术；AI 须根据客户邮件关键词自动识别客户类型并切换卖点】",
    "en": "[Internal sales positioning guide — tailor value propositions automatically based on whether the buyer is a Print Farm or Brand/Reseller.]"
  }
];

/* ===================== TDS 物性关联库 (v6.6) ===================== */

export interface QuickQuoteTdsEntry {
  sourceName: string;
  colors: string;
  params: string;
  selling: string;
  apps: string;
  prosCons: string;
  printing: string;
}

export const QQ_TDS_LIBRARY: Record<string, QuickQuoteTdsEntry> = {
  "sc_pla_basic": {
    "sourceName": "PLA基础色 24款",
    "colors": "白色 White / 黑色 Black / 红色 Red / 黄色 Yellow / 蓝色 Blue / 绿色 Green / 橙色 Orange / 棕色 Brown / 紫色 Purple / 粉色 Pink / 灰色 Grey / 肤色 Skin Tone / 湖蓝 Lake Blue / 丛林绿 Jungle Green / 花生棕 Peanut Brown / 柠檬绿 Lemon Green / 青色 Cyan / 仿木 Wood Imitation / 深灰 Dark Grey / 天蓝 Sky Blue / 香芋紫 Taro Purple / 樱花粉 Sakura Pink / 青绿 Turquoise Green / 暖白 Warm White",
    "params": "材料：标准 PLA\n净重：1kg / 卷 线材直径：1.75mm 密度：1.24g/cm³\n打印温度：200~220℃ 推荐层高 0.1~0.2mm 热床温度：45~60℃ 打印速度：40~70mm/s\n抗拉强度：56MPa 拉伸模量：2700MPa\n弯曲强度：76.7MPa 弯曲模量：2100MPa\n断裂伸长率：4-6%\n缺口 Izod 冲击：38J/m\n热偏转温度：53℃\n硬度 (邵氏 D):81D",
    "selling": "原生PLA配方，低温成型顺畅，出丝稳定不易堵头。Virgin PLA formula with smooth low-temp printing and stable extrusion.\n色彩饱满均匀，模型表面干净，适合手办、摆件和日常原型。Rich and consistent color, clean model surface for figures, decor and prototypes.\n收缩率低，打印不易翘边开裂，新手和批量打印都好控制。Low shrinkage with less warping or cracking, easy for beginners and batch printing.\n层间结合紧密，细节还原清晰，成品边缘利落。Strong layer adhesion with clear details and crisp edges.",
    "apps": "手办潮玩、建筑沙盘、工业原型、教学模型、桌面摆件、文创礼品、批量打样件",
    "prosCons": "优点： 1. 打印门槛极低，低温成型顺畅，出丝稳定不易堵头，新手友好； 2. 收缩率极低，打印不易翘边开裂，大尺寸模型也能稳定成型； 3. 颜色选择丰富，色彩饱满均匀，模型表面干净整洁； 4. 环保可降解，打印时仅轻微甜味，无刺激性异味； 5. 价格亲民，性价比极高，适合批量打样与日常打印。\n缺点： 1. 耐热性差，热变形温度仅53℃，高温环境易软化变形；2. 韧性较弱，抗冲击性一般，受力磕碰易断裂； 3. 长期接触水、酸碱易缓慢降解，不适合户外长期使用；4. 层间结合力一般，受力易分层，无法通过高温退火强化性能。",
    "printing": "1. 推荐使用0.4mm常规喷嘴，兼容绝大多数FDM打印机，无需封闭腔体即可打印； 2. 冷却风扇全开，提升模型细节还原度与表面质感，减少拉丝现象； 3. 大尺寸模型建议开启裙边或raft，增强首层附着力，降低翘边风险； 4. 受潮后需55℃烘干4-6小时，避免打印起泡、层间虚粘、强度下降； 5. 非功能性模型建议填充率10-20%，兼顾打印效率与成品重量。"
  },
  "pla": {
    "sourceName": "PLA基础色 24款",
    "colors": "白色 White / 黑色 Black / 红色 Red / 黄色 Yellow / 蓝色 Blue / 绿色 Green / 橙色 Orange / 棕色 Brown / 紫色 Purple / 粉色 Pink / 灰色 Grey / 肤色 Skin Tone / 湖蓝 Lake Blue / 丛林绿 Jungle Green / 花生棕 Peanut Brown / 柠檬绿 Lemon Green / 青色 Cyan / 仿木 Wood Imitation / 深灰 Dark Grey / 天蓝 Sky Blue / 香芋紫 Taro Purple / 樱花粉 Sakura Pink / 青绿 Turquoise Green / 暖白 Warm White",
    "params": "材料：标准 PLA\n净重：1kg / 卷 线材直径：1.75mm 密度：1.24g/cm³\n打印温度：200~220℃ 推荐层高 0.1~0.2mm 热床温度：45~60℃ 打印速度：40~70mm/s\n抗拉强度：56MPa 拉伸模量：2700MPa\n弯曲强度：76.7MPa 弯曲模量：2100MPa\n断裂伸长率：4-6%\n缺口 Izod 冲击：38J/m\n热偏转温度：53℃\n硬度 (邵氏 D):81D",
    "selling": "原生PLA配方，低温成型顺畅，出丝稳定不易堵头。Virgin PLA formula with smooth low-temp printing and stable extrusion.\n色彩饱满均匀，模型表面干净，适合手办、摆件和日常原型。Rich and consistent color, clean model surface for figures, decor and prototypes.\n收缩率低，打印不易翘边开裂，新手和批量打印都好控制。Low shrinkage with less warping or cracking, easy for beginners and batch printing.\n层间结合紧密，细节还原清晰，成品边缘利落。Strong layer adhesion with clear details and crisp edges.",
    "apps": "手办潮玩、建筑沙盘、工业原型、教学模型、桌面摆件、文创礼品、批量打样件",
    "prosCons": "优点： 1. 打印门槛极低，低温成型顺畅，出丝稳定不易堵头，新手友好； 2. 收缩率极低，打印不易翘边开裂，大尺寸模型也能稳定成型； 3. 颜色选择丰富，色彩饱满均匀，模型表面干净整洁； 4. 环保可降解，打印时仅轻微甜味，无刺激性异味； 5. 价格亲民，性价比极高，适合批量打样与日常打印。\n缺点： 1. 耐热性差，热变形温度仅53℃，高温环境易软化变形；2. 韧性较弱，抗冲击性一般，受力磕碰易断裂； 3. 长期接触水、酸碱易缓慢降解，不适合户外长期使用；4. 层间结合力一般，受力易分层，无法通过高温退火强化性能。",
    "printing": "1. 推荐使用0.4mm常规喷嘴，兼容绝大多数FDM打印机，无需封闭腔体即可打印； 2. 冷却风扇全开，提升模型细节还原度与表面质感，减少拉丝现象； 3. 大尺寸模型建议开启裙边或raft，增强首层附着力，降低翘边风险； 4. 受潮后需55℃烘干4-6小时，避免打印起泡、层间虚粘、强度下降； 5. 非功能性模型建议填充率10-20%，兼顾打印效率与成品重量。"
  },
  "sc_pla_rainbow": {
    "sourceName": "PLA基础色彩虹 11款",
    "colors": "彩虹糖果 Rainbow Candy / 马卡龙 Macaron / 春日缤纷 Spring Colorful / 夏日清凉 Summer Cool / 秋日炫彩 Autumn Brilliant / 冬日柔韵 Winter Soft / 蓝白 Blue White / 粉白 Pink White / 蓝白橙 Blue White Orange / 蓝绿 Blue Green / 绿白 Green White",
    "params": "材料：PLA 彩虹渐变\n净重：1kg / 卷 线材直径：1.75mm 密度：1.24g/cm³\n打印温度：200~230℃ 推荐层高 0.1~0.2mm 热床温度：50~60℃ 打印速度：40~60mm/s\n抗拉强度：52MPa 拉伸模量：2500MPa\n弯曲强度：72MPa 弯曲模量：2000MPa\n断裂伸长率：4~5%\n缺口 Izod 冲击：32J/m\n热偏转温度：53℃\n硬度 (邵氏 D):80D",
    "selling": "渐变换色自然顺滑，单卷即可打印多色视觉效果。Smooth gradient transition creates multi-color results from one spool.\n色段搭配丰富，适合大件模型、摆件和创意礼品。Rich color combinations for large models, decor and creative gifts.\nPLA基材打印稳定，低翘曲、低收缩，成品不易开裂。Stable PLA base with low warping, low shrinkage and fewer cracks.\n无需换料即可获得连续渐变效果，提升打印效率。Continuous gradient effect without filament changes for easier printing.",
    "apps": "艺术雕塑、装饰摆件、创意礼品、手办潮玩、建筑模型、影视道具、节日装饰件",
    "prosCons": "优点： 1. 渐变换色自然顺滑，单卷耗材即可实现多色视觉效果，无需频繁换料，大幅提升打印效率； 2. 色段搭配丰富，覆盖糖果、马卡龙、四季主题等多种风格，适配不同创意设计需求； 3. 标准PLA基材打印稳定，低翘曲、低收缩，成品不易开裂，参数与基础PLA通用； 4. 层间结合紧密，细节还原清晰，渐变过渡无明显色差断层。\n缺点： 1. 耐热性差，热变形温度仅53℃，高温环境易软化变形；2. 韧性较弱，抗冲击性一般，受力易断裂； 3. 渐变效果受模型尺寸、打印速度影响较大，小尺寸模型难以完整呈现整段色阶； 4. 渐变位置不可精准控制，无法定点实现指定颜色切换。",
    "printing": "1. 推荐打印速度40-60mm/s，速度过慢会导致色段过渡生硬，过快易出现色差不均； 2. 层高建议0.1-0.2mm，可获得更细腻的渐变过渡效果； 3. 大尺寸模型建议关闭自动回缩，减少色段中断与颜色断层； 4. 避免高温环境存放与使用，防止模型变形和色彩褪色； 5. 打印前可先确认色段顺序，提前规划模型尺寸，确保渐变效果符合设计预期。"
  },
  "sc_pla_silk_dual": {
    "sourceName": "PLA+丝绸双色 4款",
    "colors": "红蓝双色 Red Blue Dual Color / 红金双色 Red Gold Dual Color / 蓝绿双色 Blue Green Dual Color / 绿黄双色 Green Yellow Dual Color",
    "params": "材料：PLA 丝绸双色\n净重：1kg / 卷 线材直径：1.75mm 密度：1.25g/cm³\n打印温度：210~230℃ 推荐层高 0.1~0.2mm 热床温度：50~60℃ 打印速度：30~50mm/s\n抗拉强度：53MPa 拉伸模量：2500MPa\n弯曲强度：73MPa 弯曲模量：2000MPa\n断裂伸长率：4~5%\n缺口 Izod 冲击：33J/m\n热偏转温度：54℃\n硬度 (邵氏 D):80D",
    "selling": "丝绸高光质感，打印后表面自带金属般光泽。Silky glossy finish creates a metallic-like surface after printing.\n色彩亮丽，视觉表现强，适合奖杯、装饰件和礼品模型。Bright colors with strong visual impact for trophies, decor and gifts.\n出丝稳定，层纹顺滑，成品无需喷漆也有展示效果。Stable extrusion and smooth layers deliver display-ready prints without painting.\n建议适当降低速度，可获得更均匀的高光表面。A moderate print speed helps achieve a more even glossy surface.",
    "apps": "艺术雕塑、装饰摆件、创意礼品、手办潮玩、影视道具、双色拼接模型、高端礼品",
    "prosCons": "优点：1. 丝绸高光+双色并丝效果，单喷头即可实现双色镜面视觉，无需多色打印机，简化打印流程； 2. 双色对比鲜明，过渡自然，金属珠光双色效果独特，适配创意装饰与礼品场景； 3. 出丝稳定流畅，层纹视觉顺滑，成品边缘利落，细节还原清晰； 4. 标准PLA基材，打印参数宽容度高，兼容绝大多数桌面FDM打印机。\n缺点：1. 耐热性一般，热变形温度仅54℃，高温环境易软化变形； 2. 韧性较弱，抗冲击性一般，受力磕碰易断裂； 3. 双色分布随模型截面变化，精细零件颜色分界不清晰，需提前规划打印方向； 4. 价格偏高，仅适合外观展示件，不适合功能性结构零件。",
    "printing": "1. 推荐打印速度30-50mm/s，速度过慢会导致双色过渡生硬，过快易出现色差与拉丝； 2. 喷嘴温度建议210-230℃，温度过高易拉丝溢料，过低会降低层间结合力； 3. 冷却风扇全开，保证表面快速固化，减少反光不均； 4. 提前规划模型打印方向与截面大小，确保双色分布符合设计预期；5. 模型表面尽量减少支撑，避免拆除后破坏高光双色表面。"
  },
  "pla_multi": {
    "sourceName": "PLA+丝绸双色 4款",
    "colors": "红蓝双色 Red Blue Dual Color / 红金双色 Red Gold Dual Color / 蓝绿双色 Blue Green Dual Color / 绿黄双色 Green Yellow Dual Color",
    "params": "材料：PLA 丝绸双色\n净重：1kg / 卷 线材直径：1.75mm 密度：1.25g/cm³\n打印温度：210~230℃ 推荐层高 0.1~0.2mm 热床温度：50~60℃ 打印速度：30~50mm/s\n抗拉强度：53MPa 拉伸模量：2500MPa\n弯曲强度：73MPa 弯曲模量：2000MPa\n断裂伸长率：4~5%\n缺口 Izod 冲击：33J/m\n热偏转温度：54℃\n硬度 (邵氏 D):80D",
    "selling": "丝绸高光质感，打印后表面自带金属般光泽。Silky glossy finish creates a metallic-like surface after printing.\n色彩亮丽，视觉表现强，适合奖杯、装饰件和礼品模型。Bright colors with strong visual impact for trophies, decor and gifts.\n出丝稳定，层纹顺滑，成品无需喷漆也有展示效果。Stable extrusion and smooth layers deliver display-ready prints without painting.\n建议适当降低速度，可获得更均匀的高光表面。A moderate print speed helps achieve a more even glossy surface.",
    "apps": "艺术雕塑、装饰摆件、创意礼品、手办潮玩、影视道具、双色拼接模型、高端礼品",
    "prosCons": "优点：1. 丝绸高光+双色并丝效果，单喷头即可实现双色镜面视觉，无需多色打印机，简化打印流程； 2. 双色对比鲜明，过渡自然，金属珠光双色效果独特，适配创意装饰与礼品场景； 3. 出丝稳定流畅，层纹视觉顺滑，成品边缘利落，细节还原清晰； 4. 标准PLA基材，打印参数宽容度高，兼容绝大多数桌面FDM打印机。\n缺点：1. 耐热性一般，热变形温度仅54℃，高温环境易软化变形； 2. 韧性较弱，抗冲击性一般，受力磕碰易断裂； 3. 双色分布随模型截面变化，精细零件颜色分界不清晰，需提前规划打印方向； 4. 价格偏高，仅适合外观展示件，不适合功能性结构零件。",
    "printing": "1. 推荐打印速度30-50mm/s，速度过慢会导致双色过渡生硬，过快易出现色差与拉丝； 2. 喷嘴温度建议210-230℃，温度过高易拉丝溢料，过低会降低层间结合力； 3. 冷却风扇全开，保证表面快速固化，减少反光不均； 4. 提前规划模型打印方向与截面大小，确保双色分布符合设计预期；5. 模型表面尽量减少支撑，避免拆除后破坏高光双色表面。"
  },
  "sc_pla_wood": {
    "sourceName": "PLA木质 1款",
    "colors": "木屑仿木 Wood Composite",
    "params": "材料：PLA 木质\n净重：1kg / 卷 线材直径：1.75mm 密度：1.30g/cm³\n打印温度：210~230℃ 推荐层高 0.1~0.2mm 热床温度：50~60℃ 打印速度：40~60mm/s\n抗拉强度：48MPa 拉伸模量：2400MPa\n弯曲强度：70MPa 弯曲模量：2200MPa\n断裂伸长率：5~6%\n缺口 Izod 冲击：28J/m\n热偏转温度：55℃\n硬度 (邵氏 D):82D",
    "selling": "含木质视觉效果，打印件呈现自然仿木纹理。Wood-look finish gives prints a natural timber-like texture.\nPLA基材打印门槛低，适合摆件、模型、灯饰和手作作品。Easy-print PLA base for decor, models, lamps and craft projects.\n表面温润不刺眼，后期可打磨、上色，创作空间更大。Warm surface finish can be sanded or painted for more creative options.\n建议保持稳定温度和中低速度，获得更均匀的仿木效果。Stable temperature and moderate speed help produce a more even wood effect.",
    "apps": "仿木家具模型、建筑沙盘、复古摆件、工艺雕塑、影视道具、文创礼品、实木效果装饰件",
    "prosCons": "优点：1. 添加天然木粉填料，打印后表面呈现逼真实木纹理与温润质感，无需后期上色即可达到仿木效果；2. 标准PLA基材，打印稳定低翘曲，成品不易开裂，参数与基础PLA通用，上手门槛低；3. 后期可打磨、雕刻、上木蜡油，二次创作空间大，能实现高度逼真的实木效果；4. 环保无异味，打印过程散发淡木香，适合室内家居装饰件制作。\n缺点：1. 耐热性一般，热变形温度仅55℃，高温环境易软化变形；2. 韧性较弱，抗冲击性一般，受力磕碰易断裂；3. 木粉填料易磨损喷嘴，长期打印建议使用硬化钢喷嘴，且易造成喷嘴积碳堵头；4. 价格高于基础PLA，仅适合仿木外观件，不适合功能性结构零件。",
    "printing": "1. 推荐使用硬化钢喷嘴，避免木粉长期磨损黄铜喷嘴，定期清理喷嘴防止积碳； 2. 层高建议0.1-0.2mm，木纹呈现更细腻自然； 3. 冷却风扇全开，保证表面固化效果，减少拉丝； 4. 模型壁厚建议≥1.5mm，提升整体韧性，降低断裂风险； 5. 后期可用砂纸逐级打磨，涂抹木蜡油，进一步提升实木质感。"
  },
  "pla_cf": {
    "sourceName": "PLA碳纤 1款",
    "colors": "黑色 Black",
    "params": "材料：PLA 碳纤维增强\n净重：1kg / 卷 线材直径：1.75mm 密度：1.25g/cm³\n打印温度：210~230℃ 推荐层高 0.1~0.2mm 热床温度：50~60℃ 打印速度：40~60mm/s\n抗拉强度：72MPa 拉伸模量：5800MPa\n弯曲强度：105MPa 弯曲模量：5200MPa\n断裂伸长率：1.8%\n缺口 Izod 冲击：35J/m\n热偏转温度：62℃\n硬度 (邵氏 D):82D",
    "selling": "碳纤增强配方，刚性更高，模型更挺括不易变形。Carbon-fiber reinforced formula improves stiffness and dimensional stability.\n哑黑质感专业，适合结构件、无人机配件和工程原型。Professional matte black look for structural parts, drone parts and engineering prototypes.\n低翘曲、尺寸稳定，适合要求强度和外观的打印场景。Low warping and stable dimensions for strength-focused prints.\n建议使用耐磨喷嘴，获得更稳定的长期打印表现。Hardened nozzle is recommended for consistent long-term printing.",
    "apps": "轻载结构件、支架夹具、建筑模型、汽车模型、航空模型、3D打印机配件、工程原型",
    "prosCons": "优点：1. 碳纤维增强改性，刚性、强度与抗变形能力远高于标准PLA，可制作轻载功能性零件；2. 表面呈现专业哑黑质感，能有效弱化层纹，外观精致高级；3. 热变形温度62℃，耐热性优于标准PLA，可在轻度高温环境下短期使用；4. 打印稳定低翘曲，尺寸精度高，参数与基础PLA兼容性好，适配绝大多数FDM打印机。\n缺点：1. 碳纤维填料磨损性强，长期打印必须使用硬化钢/红宝石喷嘴，黄铜喷嘴损耗极快；2. 脆性大，断裂伸长率低，抗冲击性差，受力撞击易断裂；3. 价格高于标准PLA，纯外观展示件使用性价比低；4. 吸潮性略高于纯PLA，打印前必须烘干，否则易出现起泡、层间结合力下降。",
    "printing": "1. 必须使用硬化钢/红宝石喷嘴，避免碳纤维快速磨损黄铜喷嘴；2. 层高建议0.1-0.2mm，兼顾表面细腻度与尺寸精度；3. 打印前需55℃烘干4-6小时，避免受潮打印起泡、层间虚粘；4. 模型壁厚建议≥2mm，提升整体结构强度，降低断裂风险；5. 不建议制作薄壁、细小易断零件，材料脆性大易损坏。"
  },
  "sc_pla_cf": {
    "sourceName": "PLA碳纤 1款",
    "colors": "黑色 Black",
    "params": "材料：PLA 碳纤维增强\n净重：1kg / 卷 线材直径：1.75mm 密度：1.25g/cm³\n打印温度：210~230℃ 推荐层高 0.1~0.2mm 热床温度：50~60℃ 打印速度：40~60mm/s\n抗拉强度：72MPa 拉伸模量：5800MPa\n弯曲强度：105MPa 弯曲模量：5200MPa\n断裂伸长率：1.8%\n缺口 Izod 冲击：35J/m\n热偏转温度：62℃\n硬度 (邵氏 D):82D",
    "selling": "碳纤增强配方，刚性更高，模型更挺括不易变形。Carbon-fiber reinforced formula improves stiffness and dimensional stability.\n哑黑质感专业，适合结构件、无人机配件和工程原型。Professional matte black look for structural parts, drone parts and engineering prototypes.\n低翘曲、尺寸稳定，适合要求强度和外观的打印场景。Low warping and stable dimensions for strength-focused prints.\n建议使用耐磨喷嘴，获得更稳定的长期打印表现。Hardened nozzle is recommended for consistent long-term printing.",
    "apps": "轻载结构件、支架夹具、建筑模型、汽车模型、航空模型、3D打印机配件、工程原型",
    "prosCons": "优点：1. 碳纤维增强改性，刚性、强度与抗变形能力远高于标准PLA，可制作轻载功能性零件；2. 表面呈现专业哑黑质感，能有效弱化层纹，外观精致高级；3. 热变形温度62℃，耐热性优于标准PLA，可在轻度高温环境下短期使用；4. 打印稳定低翘曲，尺寸精度高，参数与基础PLA兼容性好，适配绝大多数FDM打印机。\n缺点：1. 碳纤维填料磨损性强，长期打印必须使用硬化钢/红宝石喷嘴，黄铜喷嘴损耗极快；2. 脆性大，断裂伸长率低，抗冲击性差，受力撞击易断裂；3. 价格高于标准PLA，纯外观展示件使用性价比低；4. 吸潮性略高于纯PLA，打印前必须烘干，否则易出现起泡、层间结合力下降。",
    "printing": "1. 必须使用硬化钢/红宝石喷嘴，避免碳纤维快速磨损黄铜喷嘴；2. 层高建议0.1-0.2mm，兼顾表面细腻度与尺寸精度；3. 打印前需55℃烘干4-6小时，避免受潮打印起泡、层间虚粘；4. 模型壁厚建议≥2mm，提升整体结构强度，降低断裂风险；5. 不建议制作薄壁、细小易断零件，材料脆性大易损坏。"
  },
  "sc_petg_dopamine": {
    "sourceName": "PETG多巴胺 18款",
    "colors": "珊瑚粉 Coral Pink / 冰蓝 Ice Blue / 晴蓝 Clear Blue / 明黄 Bright Yellow / 藤紫 Wisteria Purple / 薄粉 Pale Pink / 桃粉 Peach Pink / 薄荷梦境 Mint Dream / 蜜桃裸粉 Peach Nude Pink / 青提冰沙 Green Grape Sorbet / 鹅黄 Light Goose Yellow / 奶黄 Cream Yellow / 薄绿 Pale Green / 水蓝 Aqua Blue / 淡紫 Light Purple / 嫩青 Fresh Cyan / 奶绿 Cream Green / 薄紫 Pale Violet",
    "params": "材料：PETG 多巴胺\n净重：1kg / 卷 线材直径：1.75mm 密度：1.27g/cm³\n打印温度：240~260℃ 推荐层高 0.1~0.2mm 热床温度：70~90℃ 打印速度：40~60mm/s\n抗拉强度：48MPa 拉伸模量：1100MPa\n弯曲强度：53MPa 弯曲模量：1000MPa\n断裂伸长率：80%\n缺口 Izod 冲击：4.5kJ/m\n热偏转温度：60℃\n硬度 (邵氏 D):79D",
    "selling": "PETG兼具韧性和耐用性，抗冲击表现优于普通PLA。PETG combines toughness and durability with better impact resistance than regular PLA.\n耐温、耐水性更好，适合户外件、工具件和功能模型。Better heat and water resistance for outdoor parts, tools and functional models.\n层间粘合强，成品不易脆裂，结构件更可靠。Strong layer bonding reduces brittle cracking for reliable parts.\n透明和高亮颜色表现好，适合灯罩、收纳件和展示模型。Clear and glossy colors work well for lampshades, storage parts and display prints.",
    "apps": "ins风软装摆件、文创礼品、潮玩手办、摄影道具、简约装饰件、儿童玩具、礼盒包装配件",
    "prosCons": "优点：1. 高饱和多巴胺亮色，色彩鲜艳饱满，视觉冲击力强，适配ins风、多巴胺风等多种潮流装饰风格；2. 标准PETG基材，打印稳定低翘曲，成品不易开裂，参数与基础PETG通用；3. 抗冲击性与韧性优异，受力不易断裂，可制作有轻度强度要求的装饰件与玩具；4. 耐水性好，吸水率低，可长期在潮湿环境下使用。\n缺点：1. 耐热性一般，热变形温度64℃，高温环境易软化变形；2. 打印温度高于PLA，对打印机控温能力有一定要求；3. 冷却不足易出现拉丝、积料，对散热能力要求较高；4. 价格高于基础PETG，仅适合外观展示件，不适合高强度功能零件。",
    "printing": "1. 推荐喷嘴温度240-260℃，热床温度70-90℃，首层温度可提高5-10℃增强附着力；2. 冷却风扇全开，保证表面快速固化，减少拉丝与积料；3. 打印前需65℃烘干3-4小时，避免受潮打印起泡、色彩发花；4. 层高建议0.1-0.2mm，获得细腻表面，保证色彩均匀饱满；5. 避免长期高温暴晒，防止模型变形和色彩褪色。"
  },
  "sc_petg_sparkle": {
    "sourceName": "PETG闪点 3款",
    "colors": "闪点红 Sparkle Red / 闪点绿 Sparkle Green / 闪点黄 Sparkle Yellow",
    "params": "材料：PETG 闪点\n净重：1kg / 卷 线材直径：1.75mm 密度：1.30g/cm³\n打印温度：240~260℃ 推荐层高 0.1~0.2mm 热床温度：70~90℃ 打印速度：40~60mm/s\n抗拉强度：45MPa 拉伸模量：1000MPa\n弯曲强度：50MPa 弯曲模量：900MPa\n断裂伸长率：75%\n缺口 Izod 冲击：4kJ/m\n热偏转温度：60℃\n硬度 (邵氏 D):78D",
    "selling": "闪点颗粒带来细腻亮片效果，成品更有视觉层次。Sparkle particles create a fine glitter effect with extra visual depth.\nPETG基材耐用韧性好，适合装饰件和功能展示件。Durable PETG base is suitable for decorative and functional display parts.\n色彩醒目，灯光下反射效果更明显。Vivid colors show stronger reflective effects under light.\n出丝稳定，兼顾特殊外观和可靠打印表现。Stable extrusion balances special appearance with reliable printing.",
    "apps": "装饰摆件、艺术雕塑、手办潮玩、影视道具、节日装饰件、创意礼品、星空效果模型",
    "prosCons": "优点：1. 内含细闪闪点颗粒，打印后呈现星空碎钻效果，灯光照射下折射感强，视觉层次丰富；2. PETG基材耐用韧性好，成品耐摔不易裂，兼顾特殊外观与实用强度；3. 色彩醒目亮眼，暗光与灯光下视觉效果突出，适合节日与创意装饰场景；4. 出丝稳定，打印表现可靠，参数与基础PETG通用。\n缺点：1. 耐热性一般，热变形温度64℃，高温环境易软化变形；2. 闪点颗粒会轻微磨损喷嘴，长期打印建议使用硬化钢喷嘴；3. 对打印速度与温度较敏感，参数不当易出现拉丝、闪点分布不均；4. 价格较高，仅适合创意外观展示件，不适合功能性零件。",
    "printing": "1. 推荐层高0.1-0.2mm，获得细腻表面，保证闪点分布均匀；2. 冷却风扇全开，保证表面快速固化，减少拉丝与积料；3. 打印前需65℃烘干3-4小时，避免受潮打印起泡；4. 模型表面尽量减少支撑，避免拆除后破坏闪点表面；5. 后期可用软布轻微抛光，进一步提升闪光折射效果。"
  },
  "petg_gf": {
    "sourceName": "PETG玻纤 1款",
    "colors": "白色 White",
    "params": "材料：PETG 玻璃纤维增强\n净重：1kg / 卷 线材直径：1.75mm 密度：1.30g/cm³\n打印温度：240~260℃ 推荐层高 0.1~0.2mm 热床温度：70~90℃ 打印速度：40~60mm/s\n抗拉强度：52MPa 拉伸模量：1800MPa\n弯曲强度：82MPa 弯曲模量：1800MPa\n断裂伸长率：10%\n缺口 Izod 冲击：1.2kJ/㎡\n热偏转温度：63℃\n硬度 (邵氏 D):81D",
    "selling": "玻纤增强PETG提升刚性和耐热表现，结构更稳定。Glass-fiber reinforced PETG improves stiffness and heat resistance.\n白色工程质感，适合外壳、支架、夹具和功能原型。Engineering white finish for shells, brackets, jigs and functional prototypes.\n尺寸稳定，层间结合可靠，适合长期使用件。Stable dimensions and reliable bonding for long-use parts.\n建议充分干燥后打印，获得更平整表面和稳定强度。Dry before printing for a cleaner surface and steadier strength.",
    "apps": "工程原型、工装夹具、外壳支架、户外功能件、电气配件、轻载结构件",
    "prosCons": "优点：1. 玻璃纤维增强，刚性、耐热性与尺寸稳定性优于普通PETG，抗蠕变性能好，适合长期受力件；2. 白色工程质感，外观整洁，适合工业外壳、支架等功能性零件；3. 耐化学、耐候性优异，可长期在户外、潮湿环境下使用；4. 成本低于碳纤维增强PETG，性价比更高，适合批量功能件打印。\n缺点：1. 玻纤填料会磨损喷嘴，长期打印建议使用硬化钢喷嘴；2. 韧性下降，脆性增加，抗冲击性弱于纯PETG，受力撞击易断裂；3. 表面层纹更明显，外观质感不如纯PETG细腻；4. 打印温度更高，对设备控温能力要求更高。",
    "printing": "1. 推荐使用硬化钢喷嘴，避免玻纤磨损黄铜喷嘴；2. 充分烘干后打印，70℃烘干4-6小时，避免起泡与层间虚粘；3. 建议封闭打印环境，减少翘边，保证尺寸稳定；4. 模型壁厚建议≥1.5mm，提升结构强度；5. 可通过退火处理进一步提升零件强度与耐热性。"
  },
  "sc_petg_gf": {
    "sourceName": "PETG玻纤 1款",
    "colors": "白色 White",
    "params": "材料：PETG 玻璃纤维增强\n净重：1kg / 卷 线材直径：1.75mm 密度：1.30g/cm³\n打印温度：240~260℃ 推荐层高 0.1~0.2mm 热床温度：70~90℃ 打印速度：40~60mm/s\n抗拉强度：52MPa 拉伸模量：1800MPa\n弯曲强度：82MPa 弯曲模量：1800MPa\n断裂伸长率：10%\n缺口 Izod 冲击：1.2kJ/㎡\n热偏转温度：63℃\n硬度 (邵氏 D):81D",
    "selling": "玻纤增强PETG提升刚性和耐热表现，结构更稳定。Glass-fiber reinforced PETG improves stiffness and heat resistance.\n白色工程质感，适合外壳、支架、夹具和功能原型。Engineering white finish for shells, brackets, jigs and functional prototypes.\n尺寸稳定，层间结合可靠，适合长期使用件。Stable dimensions and reliable bonding for long-use parts.\n建议充分干燥后打印，获得更平整表面和稳定强度。Dry before printing for a cleaner surface and steadier strength.",
    "apps": "工程原型、工装夹具、外壳支架、户外功能件、电气配件、轻载结构件",
    "prosCons": "优点：1. 玻璃纤维增强，刚性、耐热性与尺寸稳定性优于普通PETG，抗蠕变性能好，适合长期受力件；2. 白色工程质感，外观整洁，适合工业外壳、支架等功能性零件；3. 耐化学、耐候性优异，可长期在户外、潮湿环境下使用；4. 成本低于碳纤维增强PETG，性价比更高，适合批量功能件打印。\n缺点：1. 玻纤填料会磨损喷嘴，长期打印建议使用硬化钢喷嘴；2. 韧性下降，脆性增加，抗冲击性弱于纯PETG，受力撞击易断裂；3. 表面层纹更明显，外观质感不如纯PETG细腻；4. 打印温度更高，对设备控温能力要求更高。",
    "printing": "1. 推荐使用硬化钢喷嘴，避免玻纤磨损黄铜喷嘴；2. 充分烘干后打印，70℃烘干4-6小时，避免起泡与层间虚粘；3. 建议封闭打印环境，减少翘边，保证尺寸稳定；4. 模型壁厚建议≥1.5mm，提升结构强度；5. 可通过退火处理进一步提升零件强度与耐热性。"
  },
  "petg_cf": {
    "sourceName": "PECT-CF(碳纤维增强 PETG)",
    "colors": "黑色 Black",
    "params": "材料：PETG-CF\n净重：1kg / 卷 线材直径：1.75mm 密度：1.26g/cm³\n打印温度：240~250℃ 推荐层高 0.1~0.2mm 热床温度：70~80℃ 打印速度：40~80mm/s\n抗拉强度：35MPa 拉伸模量：参考 PETG-CF TDS\n弯曲强度：55MPa 弯曲模量：2700MPa\n断裂伸长率：30%\n缺口 Izod 冲击：20kJ/㎡\n热偏转温度：70℃\n硬度 (邵氏 D):约76D",
    "selling": "碳纤维增强改性，刚性与尺寸稳定性大幅提升，适配轻载工程结构件。Carbon fiber modified for greatly improved stiffness and dimensional stability, ideal for light-duty engineering structural parts.\n耐水耐化学腐蚀，吸水率低，可长期在潮湿、户外环境下使用。Water and chemical resistant with low water absorption, suitable for long-term use in humid and outdoor environments.\n哑光黑工程外观，层纹低调，兼顾工程性能与外观质感。Professional matte black finish with subtle layer lines, balances engineering performance and aesthetic quality.\n耐热性优于基础 PETG，短期高温工况下不易软化变形。Better heat resistance than basic PETG, resists softening and deformation under short-term high temperature.",
    "apps": "适用模型：工装夹具、结构支架、装配治具、耐热功能件、尺寸稳定的工程样件。",
    "prosCons": "优点：1. 碳纤维增强改性，刚性、弯曲模量与尺寸稳定性显著优于普通 PETG，可制作轻载功能结构件；2. 耐水耐化学腐蚀，吸水率低，可长期在潮湿、户外环境下使用；3. 哑光黑专业外观，层纹低调，兼具工程性能与外观质感；4. 耐热性优于基础 PETG，短期高温工况下不易软化变形；5. 层间结合力强，成品耐摔抗裂，韧性表现优于 PLA-CF。\n缺点：1. 碳纤维磨损性极强，必须使用硬化钢 / 红宝石喷嘴，黄铜喷嘴损耗极快；2. 韧性较纯 PETG 下降，脆性增加，抗冲击性能减弱，受力撞击易断裂；3. 吸湿性强，打印前必须充分烘干，否则易出现打印缺陷、强度下降明显；4. 打印温度高于 PLA，对设备控温与散热有一定要求，上手门槛略高；5. 价格高于基础 PETG，纯外观展示件使用性价比低。",
    "printing": "打印建议：硬化喷嘴；充分烘干；床温70~80℃；承力件增加壁厚并按受力方向摆放；避免普通黄铜喷嘴长时间打印。"
  },
  "sc_petg_cf": {
    "sourceName": "PECT-CF(碳纤维增强 PETG)",
    "colors": "黑色 Black",
    "params": "材料：PETG-CF\n净重：1kg / 卷 线材直径：1.75mm 密度：1.26g/cm³\n打印温度：240~250℃ 推荐层高 0.1~0.2mm 热床温度：70~80℃ 打印速度：40~80mm/s\n抗拉强度：35MPa 拉伸模量：参考 PETG-CF TDS\n弯曲强度：55MPa 弯曲模量：2700MPa\n断裂伸长率：30%\n缺口 Izod 冲击：20kJ/㎡\n热偏转温度：70℃\n硬度 (邵氏 D):约76D",
    "selling": "碳纤维增强改性，刚性与尺寸稳定性大幅提升，适配轻载工程结构件。Carbon fiber modified for greatly improved stiffness and dimensional stability, ideal for light-duty engineering structural parts.\n耐水耐化学腐蚀，吸水率低，可长期在潮湿、户外环境下使用。Water and chemical resistant with low water absorption, suitable for long-term use in humid and outdoor environments.\n哑光黑工程外观，层纹低调，兼顾工程性能与外观质感。Professional matte black finish with subtle layer lines, balances engineering performance and aesthetic quality.\n耐热性优于基础 PETG，短期高温工况下不易软化变形。Better heat resistance than basic PETG, resists softening and deformation under short-term high temperature.",
    "apps": "适用模型：工装夹具、结构支架、装配治具、耐热功能件、尺寸稳定的工程样件。",
    "prosCons": "优点：1. 碳纤维增强改性，刚性、弯曲模量与尺寸稳定性显著优于普通 PETG，可制作轻载功能结构件；2. 耐水耐化学腐蚀，吸水率低，可长期在潮湿、户外环境下使用；3. 哑光黑专业外观，层纹低调，兼具工程性能与外观质感；4. 耐热性优于基础 PETG，短期高温工况下不易软化变形；5. 层间结合力强，成品耐摔抗裂，韧性表现优于 PLA-CF。\n缺点：1. 碳纤维磨损性极强，必须使用硬化钢 / 红宝石喷嘴，黄铜喷嘴损耗极快；2. 韧性较纯 PETG 下降，脆性增加，抗冲击性能减弱，受力撞击易断裂；3. 吸湿性强，打印前必须充分烘干，否则易出现打印缺陷、强度下降明显；4. 打印温度高于 PLA，对设备控温与散热有一定要求，上手门槛略高；5. 价格高于基础 PETG，纯外观展示件使用性价比低。",
    "printing": "打印建议：硬化喷嘴；充分烘干；床温70~80℃；承力件增加壁厚并按受力方向摆放；避免普通黄铜喷嘴长时间打印。"
  },
  "abs": {
    "sourceName": "ABS",
    "colors": "黑色 Black/白色 White",
    "params": "材料：ABS\n净重：1kg / 卷 线材直径：1.75mm 密度：1.05g/cm³\n打印温度：240~270℃ 推荐层高 0.1~0.2mm 热床温度：80~100℃ 打印速度：40~80mm/s\n抗拉强度：33MPa 拉伸模量：2200MPa\n弯曲强度：62MPa 弯曲模量：1880MPa\n断裂伸长率：10.5%\n缺口 Izod 冲击：21.5kJ/㎡（缺口）\n热偏转温度：84℃（1.8MPa）\n硬度 (邵氏 D):约76~80D",
    "selling": "综合力学性能均衡，强度、韧性与抗冲击性兼顾，适配工业级功能零件。Balanced comprehensive mechanical properties, combines strength, toughness and impact resistance for industrial functional parts.\n耐热性优异，热变形温度高，中温环境下可稳定使用不易软化。Excellent heat resistance with high heat deflection temperature, stable for use in medium-temperature environments.\n后处理空间广阔，可打磨、喷漆、电镀、粘接，实现高精度仿真外观。Wide post-processing options: sandable, paintable, electroplatable and bondable for high-precision realistic appearance.\n尺寸稳定性好，收缩率可控，大尺寸模型也能稳定成型。Good dimensional stability with controllable shrinkage, reliable forming for large-format models.",
    "apps": "适用模型：功能外壳、卡扣、汽车/电器原型、可打磨喷漆零件、需要一定耐热性的结构件。",
    "prosCons": "优点：1. 综合力学性能优异，强度、韧性、抗冲击性均衡，是工业级 3D 打印的主流工程材料，可制作功能性结构零件；2. 耐热性好，热变形温度高，可在较高温度环境下使用，不易软化变形；3. 后处理空间大，可打磨、喷漆、电镀、粘接，能实现高精度仿真外观效果；4. 尺寸稳定性好，收缩率可控，大尺寸模型也能稳定成型；5. 耐化学性佳，可耐受多数日常化学品与油污环境。\n缺点：1. 打印门槛较高，需要较高的喷嘴与热床温度，对打印机控温与封闭环境要求高；2. 打印时会释放刺激性异味，必须在通风良好的环境下操作；3. 冷却控制不当易出现拉丝、积料、翘边，对散热与环境温度敏感；4. 耐候性一般，长期户外紫外线照射易脆化褪色，不适合长期户外使用；5. 价格高于 PLA，纯外观展示件批量打印成本偏高。",
    "printing": "打印建议：使用封闭腔体；床温80~100℃并加边缘；关闭或降低风扇；保持通风；大件避免冷风直吹。"
  },
  "asa": {
    "sourceName": "ASA",
    "colors": "黑色 Black/白色 White",
    "params": "材料：ASA\n净重：1kg / 卷 线材直径：1.75mm 密度：1.07g/cm³\n打印温度：250~265℃ 推荐层高 0.1~0.2mm 热床温度：90~110℃ 打印速度：40~80mm/s\n抗拉强度：42MPa 拉伸模量：1600MPa\n弯曲强度：64MPa 弯曲模量：2000MPa\n断裂伸长率：3.4%\n缺口 Izod 冲击：12kJ/㎡（缺口）\n热偏转温度：86℃（1.8MPa）\n硬度 (邵氏 D):78D",
    "selling": "耐候性能极佳，抗紫外线、抗老化，可长期户外阳光直射使用不易脆化。Excellent weather resistance, UV-resistant and anti-aging, suitable for long-term outdoor direct sunlight use.\n力学表现均衡，强度、韧性与抗冲击性兼顾，适合功能性结构零件。Balanced mechanical performance, combines strength, toughness and impact resistance for functional structural parts.\n耐热性突出，高温环境下不易软化变形，适配多种户外工况。Outstanding heat resistance, resists softening and deformation at high temperatures, fits various outdoor applications.\n后处理性能优秀，可打磨、喷漆、电镀，外观表现力强。Excellent post-processing performance, sandable, paintable and electroplatable for strong aesthetic expression.",
    "apps": "适用模型：户外外壳、车用/园艺/招牌零件、耐候功能件、需要抗 UV 的结构样件。",
    "prosCons": "优点：1. 耐候性极佳，抗紫外线、抗老化能力远优于 ABS，可长期户外阳光直射使用，不易褪色、不易脆化；2. 综合力学性能优异，强度、韧性、抗冲击性均衡，可制作功能性结构零件；3. 耐热性好，热变形温度高，可在较高温度环境下稳定使用；4. 后处理性能优秀，可打磨、喷漆、电镀，外观表现力强；5. 打印气味低于 ABS，使用体验更友好，耐化学腐蚀能力出色。\n缺点：1. 打印门槛较高，需要高温热床与封闭腔室，对打印机硬件要求高；2. 仍有轻微刺激性气味，需在通风环境下打印；3. 冷却控制不当易出现拉丝、翘边，打印参数调试难度高于 PETG；4. 价格高于 ABS 与 PLA，纯室内外观件使用性价比低；5. 材料韧性略低于同级别 ABS，极端冲击工况下表现稍弱。",
    "printing": "打印建议：封闭打印并稳定腔温；床温90~110℃；大件加边缘；风扇低速或关闭；打印后缓慢冷却减少开裂。"
  },
  "tpu95a": {
    "sourceName": "TPU95A（PEBA 材质）",
    "colors": "黑色 Black/白色 White/透明色",
    "params": "材料：TPU95A\n净重：1kg / 卷 线材直径：1.75mm 密度：1.22g/cm³\n打印温度：220~240℃ 推荐层高 0.12~0.25mm 热床温度：30~50℃ 打印速度：20~40mm/s\n抗拉强度：23.7~27.3MPa 拉伸模量：67MPa\n弯曲强度：4.1MPa 弯曲模量：62.6MPa\n断裂伸长率：>560%\n缺口 Izod 冲击：36kJ/㎡（缺口）\n热偏转温度：不适合长期高于116℃环境\n硬度 (邵氏 D):48D / 95~96A",
    "selling": "高弹高韧性能优异，断裂伸长率高，拉伸回弹好且永久变形小。Excellent high elasticity and toughness with high elongation at break, good rebound and low permanent deformation.\n耐磨抗冲击表现出色，可承受反复弯折拉伸，使用寿命长。Outstanding wear resistance and impact resistance, withstands repeated bending and stretching for long service life.\n耐热性优于普通 TPU，较高温度环境下仍可保持弹性性能。Better heat resistance than ordinary TPU, maintains elastic performance at relatively high temperatures.\n打印门槛适中，无需超高温热床，兼容绝大多数桌面 FDM 打印机。Moderate printing threshold, no ultra-high temperature bed required, compatible with most desktop FDM printers.",
    "apps": "适用模型：手机壳、护套、脚垫、密封圈、缓冲垫、软铰链、握把、防滑件。",
    "prosCons": "优点：1. 高弹高韧，断裂伸长率优异，拉伸回弹性能好，永久变形小，适合制作柔性弹性零件；2. 抗冲击、耐磨性能优秀，可承受反复弯折拉伸，使用寿命长；3. 热变形温度优于普通 TPU，可在较高温度环境下保持弹性使用；4. 打印门槛适中，无需超高温热床，兼容绝大多数桌面 FDM 打印机；5. 耐油性、耐水性好，可长期在潮湿、油污环境下稳定使用；6. 回弹性佳，反复弯折不易发白开裂，耐疲劳性能突出。\n缺点：1. 刚性差，强度低，完全不适合制作承重、高强度结构件；2. 材料柔软，挤出阻力大，打印速度慢，过快易出现拉丝、堵头；3. 对回抽参数敏感，调试不当易出现拉丝、积料，打印效率偏低；4. 价格高于 PLA，纯外观展示件打印成本偏高；5. 吸潮性略高于硬质耗材，受潮后易出现打印缺陷。",
    "printing": "打印建议：优先直驱挤出；降低速度和回抽；打印前烘干；首层慢速；避免过紧的耗材路径和过大回抽。"
  },
  "peba": {
    "sourceName": "PEBA86A(尼龙弹性体)",
    "colors": "透明色",
    "params": "材料：PEBA86A\n净重：1kg / 卷 线材直径：1.75mm 密度：约1.00g/cm³\n打印温度：230~260℃ 推荐层高 0.12~0.25mm 热床温度：60~100℃ 打印速度：30~80mm/s\n抗拉强度：约28MPa 拉伸模量：低模量弹性体\n弯曲强度：约5MPa 弯曲模量：约80MPa\n断裂伸长率：约905%\n缺口 Izod 冲击：不断裂/高回弹\n热偏转温度：Vicat 91.5℃\n硬度 (邵氏 D):约85~86A",
    "selling": "超高弹性耐疲劳，断裂伸长率达 600%，回弹性能远超普通 TPU。Ultra-high elasticity and fatigue resistance with 600% elongation at break, rebound performance far exceeds ordinary TPU.\n轻量化优势突出，密度低重量轻，适配运动器材与穿戴产品。Outstanding lightweight advantage with low density, suitable for sports equipment and wearable products.\n耐低温性能优异，低温环境下不变硬变脆，适配户外低温工况。Excellent low-temperature resistance, does not harden or become brittle in cold environments, fits outdoor low-temperature conditions.\n耐油耐水性能好，可长期在潮湿、油污环境下稳定使用。Good oil and water resistance, stable for long-term use in humid and oily environments.",
    "apps": "运动器材、护具、弹性缓冲件、密封垫圈、关节软连接、穿戴设备、柔性零件",
    "prosCons": "优点：1. 弹性极强，断裂伸长率可达600%，拉伸模量低，弯折、回弹性能远超普通TPU，反复弯折不发白、不易开裂；2. 轻量化，密度仅1.01g/cm³，比TPU、ABS更轻，3D打印做轻量化运动件优势明显；3. 耐低温、抗冲击，低温环境下不会变硬脆，缺口冲击性能优秀，适合户外、低温工况零件；4. 耐油性、耐水性好，可长期在潮湿、油污环境下使用；5. 打印稳定，低翘曲、低收缩，参数与TPU通用，兼容绝大多数FDM打印机。\n缺点：1. 刚性差，强度低，不适合制作承重、高强度结构件；2. 耐热性一般，高温环境易软化变形，无法在高温环境下使用；3. 吸潮性略高于TPU，打印前需烘干，避免打印起泡；4. 价格高于TPU和PLA，不适合纯外观展示件的批量打印。",
    "printing": "1. 推荐打印速度30-50mm/s，速度过快易出现拉丝、积料，过慢易出现堵头；2. 喷嘴温度建议220-250℃，温度过高易出现拉丝，过低会导致挤出不畅；3. 热床温度50-70℃，增强首层附着力，减少翘边；4. 冷却风扇全开，保证表面固化效果，减少拉丝；5. 打印前需60℃烘干3-4小时，避免受潮打印起泡、层间虚粘；6. 模型壁厚建议≥1mm，提升整体强度，减少断裂风险；7. 避免制作承重、高强度结构件，刚性不足易变形。"
  },
  "ppa_cf": {
    "sourceName": "PPA-CF 高温尼龙碳纤 (ISO 实测)",
    "colors": "黑色 (Black)",
    "params": "材料：PPA-CF 高温尼龙碳纤维\n净重：1kg / 卷  线材直径：1.75mm  ISO 密度：1.26 g/cm³\n热变形温度 (HDT, 0.45MPa)：217℃\n拉伸强度：X-Y 134 MPa / Z 36 MPa（拉伸模量 14,300 / 2,670 MPa）\n断裂伸长率：X-Y 1.3% / Z 1.7%\n弯曲强度：X-Y 207 MPa / Z 59 MPa（弯曲模量 13,230 / 2,482 MPa）\n简支梁冲击强度：缺口 7.7 / 1.7 kJ/m² ｜ 无缺口 24.8 / 7.0 kJ/m²",
    "selling": "超高刚性与耐热性能（HDT 217℃），吸湿率显著低于普通 PA6-CF，尺寸稳定性优异，媲美轻金属结构件替代。",
    "apps": "汽车发动机舱支架、无人机高刚性机臂、工业治具夹具、耐高温结构连接件。",
    "prosCons": "优点：耐热超 215℃、模量超 14GPa、低吸湿低翘曲；注意点：刚性极高因此须顺直低阻力 PTFE 送料防弯折，且必须使用硬化钢喷嘴。",
    "printing": "湿度 <15% 密封存放，打印前 100–120℃ 烘干 6–8h；须配 ≥0.4mm 硬化钢/碳化钨/红宝石喷嘴 + 硬化钢挤出齿轮；建议主动腔温 60℃（大件 70–80℃）关门打印；可选 100–120℃ 退火 4–6h 随炉冷却。"
  },
  "ppa_cf20": {
    "sourceName": "PPA-CF20 增强碳纤维 (20% CF 实测)",
    "colors": "黑色 (Black) · 盒规 21×21×7cm (0.003087 CBM)",
    "params": "材料：PPA-CF20 (20% 碳纤维增强高温尼龙)\n净重：1,000g / 卷  线材直径：1.75mm  密度：1.19 g/cm³\n热变形温度 (HDT)：230℃\n抗拉强度：185 MPa ｜ 弯曲强度：250 MPa\n断裂伸长率：2% ｜ 缺口冲击强度：12 kJ/m²\n打印温度：280–310℃ ｜ 热床温度：100–120℃ ｜ 参考速度：100 mm/s（层高 0.2mm）",
    "selling": "20% 高比例碳纤增强，抗拉 185MPa / 弯曲 250MPa / HDT 230℃ 旗舰级工业力学表现，满足严苛终端承力部件需求。",
    "apps": "高载荷工业齿轮底座、航空航天轻量化结构件、高温流体阀体支架、赛车与机器人承力件。",
    "prosCons": "优点：力学强度与耐温处于 FDM 尼龙碳纤顶端梯队；注意点：需 280–310℃ 高温喷嘴与充分烘干。",
    "printing": "打印前 110–120℃ 烘干 8–12h；喷嘴 280–310℃（≥0.4mm 硬化钢喷嘴），热床 100–120℃，封箱保温打印。"
  }
};

export function findTdsForProduct(sku?: string, nameZh?: string, nameEn?: string): QuickQuoteTdsEntry | null {
  if (sku) {
    const cleanKey = sku.trim().replace(/^FLM-/i, "").toLowerCase().replace(/-/g, "_");
    if (QQ_TDS_LIBRARY[cleanKey]) return QQ_TDS_LIBRARY[cleanKey];
  }
  const text = `${nameZh || ""} ${nameEn || ""}`.toLowerCase();
  if (!text.trim()) return null;
  const rules: Array<[RegExp, string]> = [
    [/ppa[\s-]?cf20/, "ppa_cf20"],
    [/ppa[\s-]?cf/, "ppa_cf"],
    [/pla.*彩虹|pla.*rainbow/, "sc_pla_rainbow"],
    [/丝绸双色|三色丝绸|dual.*silk|tri.*silk/, "sc_pla_silk_dual"],
    [/pla.*木|pla.*wood/, "pla_wood" in QQ_TDS_LIBRARY ? "pla_wood" : "sc_pla_wood"],
    [/pla[\s-]?cf|pla.*碳纤/, "pla_cf"],
    [/petg.*多巴胺|petg.*dopamine/, "sc_petg_dopamine"],
    [/petg.*闪点|petg.*sparkle|glitter/, "sc_petg_sparkle"],
    [/petg[\s-]?gf|petg.*玻纤/, "petg_gf"],
    [/petg[\s-]?cf|petg.*碳纤/, "petg_cf"],
    [/tpu\s*95a|\btpu\b/, "tpu95a"],
    [/\bpeba\b/, "peba"],
    [/\basa\b(?!.*[cg]f)/, "asa"],
    [/\babs\b(?!.*(cf|gf|esd|fr))/, "abs"],
    [/sc\s*pla\s*基础|\bstandard\s*pla\b|pla\s*标准款/, "pla"]
  ];
  for (const [rx, key] of rules) {
    if (rx.test(text) && QQ_TDS_LIBRARY[key]) return QQ_TDS_LIBRARY[key];
  }
  return null;
}
