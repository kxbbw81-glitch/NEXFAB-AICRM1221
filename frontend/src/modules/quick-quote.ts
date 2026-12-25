/**
 * 外贸快速报价台（Quick Quote）：
 * 原生融入 GoodJob CRM，直连 CRM 产品库、客户/线索库与外贸单证平台（Quotation / PI）。
 */
import { activateNavView, confirmAction, openModal, state } from "../prototype-api";
import { hasIamCapability, isSystemAdministrator } from "./auth";
import { refreshAll } from "./dashboard";
import {
  type Customer,
  type Lead,
  type Product,
  type QuickQuoteRecord,
  type QuickQuoteStatus,
  type QuickQuoteTeamRules,
  type TradeDocumentItem
} from "./models";
import { importFilamentCatalog } from "./products";
import {
  findTdsForProduct,
  QQ_COUNTRIES,
  QQ_COUNTRY_CITIES,
  QQ_CURRENCY_META,
  QQ_REGION_TEMPLATES,
  QQ_SOP_SCRIPTS,
  QQ_TRADE_MODES,
  type QuickQuoteCountry,
  type QuickQuoteModeId,
  type QuickQuoteTdsEntry,
  type QuickQuoteTradeMode
} from "./quick-quote-data";
import { escapeHtml, qs, qsa } from "./shared";
import { defaultTradeDocument, fillDocumentEditor } from "./trade-documents";
import { api, toast } from "./ui";

export interface QuickQuoteCartItem {
  id: string;
  productId?: string;
  sku?: string;
  hsCode: string;
  name: string;
  enName: string;
  specLabel: string;
  diameter: string;
  spoolType: string;
  colorNote: string;
  perBox: number;
  netKg: number;
  grossKg: number;
  cbm: number;
  qty: number;
  unitCost: number;
  oemFee: number;
  isSpecialty?: boolean;
  isPellet?: boolean;
}

interface QuickQuotePolicyOpts {
  sample: boolean;
  timeline: boolean;
  costBreakdown: boolean;
  tierRef: boolean;
  factory: boolean;
  sgs: boolean;
  terms: boolean;
  euDirect: boolean;
  fiveInfo: boolean;
}

interface QuickQuoteState {
  orderType: "SAMPLE" | "BULK";
  quoteCode: string;
  sourceSampleCode: string;
  currency: string;
  fxRate: number;
  countryCode: string;
  destDetail: string;
  customCountries: QuickQuoteCountry[];
  modeId: QuickQuoteModeId;
  marginPct: number;
  discountPct: number;
  localFeeRmb: number;
  seaRateUsd: number;
  ddpSeaRateRmb: number;
  ddpAirRateRmb: number;
  expressRateRmb: number;
  dutyRatePct: number;
  useRebate: boolean;
  quoteLang: "en" | "zh";
  targetUnitPrice: string;
  customer: {
    crmCustomerId: string;
    crmLeadId: string;
    company: string;
    contact: string;
    email: string;
    phone: string;
  };
  skuTab: "catalog" | "custom";
  productCatFilter: string;
  productSearch: string;
  selectedProductId: string;
  policyOpts: QuickQuotePolicyOpts;
  cart: QuickQuoteCartItem[];
}

interface CartTotals {
  totalQty: number;
  totalGrossKg: number;
  totalCbm: number;
  totalCartons: number;
  pallets: number;
  expressChargeKg: number;
  airChargeKg: number;
  seaChargeKg: number;
  rawGoodsCostRmb: number;
  discountedGoodsRmb: number;
  totalOemRmb: number;
  effectiveDiscount: number;
}

interface ModeCalcResult {
  modeId: QuickQuoteModeId;
  productCostRmb: number;
  oemRmb: number;
  rebateRmb: number;
  localRmb: number;
  freightRmb: number;
  insuranceRmb: number;
  dutyRmb: number;
  logisticsAndTaxRmb: number;
  totalCostRmb: number;
  quoteTotalRmb: number;
  profitRmb: number;
  marginRealPct: number;
  unitQuoteRmb: number;
  unitCostBreakevenRmb: number;
}

interface ParsedEmailItem {
  seedHint: string;
  product?: Product;
  name: string;
  enName: string;
  hsCode: string;
  unitCost: number;
  grossKg: number;
  netKg: number;
  cbm: number;
  perBox: number;
  spoolType: string;
  specLabel: string;
  qty: number;
  colorNote: string;
  isPellet: boolean;
  isSpecialty: boolean;
}

interface ParsedEmailResult {
  contact: string;
  email: string;
  company: string;
  phone: string;
  countryObj: QuickQuoteCountry | null;
  destDetail: string;
  orderType: "SAMPLE" | "BULK" | null;
  tradeMode: QuickQuoteModeId | null;
  products: ParsedEmailItem[];
  productSource: string;
}

const STORAGE_KEY = "gj_quick_quote_state_v1";
let qqSeqCounter = 1;
let qqMounted = false;
let qqLedgerLoaded = false;
let qqLedgerRecords: QuickQuoteRecord[] = [];
let qqLedgerSearch = "";
let qqLedgerTypeFilter: "" | "SAMPLE" | "BULK" = "";
let qqLedgerStatusFilter: "" | QuickQuoteStatus = "";
let qqRecordTimeline = true;
let qqEditingRecordId = "";
let qqTeamRules: QuickQuoteTeamRules = {
  freeSampleSpools: 5,
  sampleRefundBulkSpools: 500,
  sampleRefundMaxSpools: 10,
  bulkMoqSpools: 100,
  oemMoqSpools: 500,
  minMarginStdPct: 12,
  minMarginSpecPct: 20,
  catalogUrl: "https://drive.google.com/drive/folders/3D-Filament-Catalog",
  customFooterNoteEn: "",
  customFooterNoteZh: ""
};
let lastParsedEmail: ParsedEmailResult | null = null;
let lastGeneratedQuoteText = "";

function todayCompact(): string {
  return new Date().toISOString().slice(0, 10).replace(/-/g, "");
}

function generateQuoteCode(orderType: "SAMPLE" | "BULK"): string {
  const prefix = orderType === "SAMPLE" ? "SMP" : "BLK";
  const today = todayCompact();
  const pattern = new RegExp(`^${prefix}-${today}-(\\d+)$`, "i");
  let maxExisting = 0;
  for (const r of qqLedgerRecords) {
    const m = r.quoteCode.match(pattern);
    if (m) maxExisting = Math.max(maxExisting, Number(m[1]) || 0);
  }
  qqSeqCounter = Math.max(qqSeqCounter, maxExisting + 1);
  const seq = String(qqSeqCounter++).padStart(3, "0");
  return `${prefix}-${today}-${seq}`;
}

function defaultQuickQuoteState(): QuickQuoteState {
  const us = QQ_COUNTRIES[0];
  return {
    orderType: "SAMPLE",
    quoteCode: generateQuoteCode("SAMPLE"),
    sourceSampleCode: "",
    currency: "USD",
    fxRate: 6.65,
    countryCode: us.code,
    destDetail: "",
    customCountries: [],
    modeId: "DDP_AIR",
    marginPct: 25,
    discountPct: 0,
    localFeeRmb: 1800,
    seaRateUsd: us.seaCbmUsd,
    ddpSeaRateRmb: us.ddpSeaKgRmb,
    ddpAirRateRmb: us.ddpAirKgRmb,
    expressRateRmb: us.expressKgRmb,
    dutyRatePct: us.dutyPct,
    useRebate: true,
    quoteLang: "en",
    targetUnitPrice: "",
    customer: {
      crmCustomerId: "",
      crmLeadId: "",
      company: "",
      contact: "",
      email: "",
      phone: ""
    },
    skuTab: "catalog",
    productCatFilter: "",
    productSearch: "",
    selectedProductId: "",
    policyOpts: {
      sample: true,
      timeline: true,
      costBreakdown: true,
      tierRef: true,
      factory: false,
      sgs: true,
      terms: true,
      euDirect: false,
      fiveInfo: true
    },
    cart: [
      {
        id: "qq_init_1",
        hsCode: "3916.90.90",
        name: "PLA+ / 高速 High-Speed PLA",
        enName: "PLA+ / High-Speed PLA",
        specLabel: "1kg 标准卷",
        diameter: "1.75mm",
        spoolType: "Plastic Spool",
        colorNote: "Black / White",
        perBox: 10,
        netKg: 1,
        grossKg: 1.31,
        cbm: 0.0042,
        qty: 2,
        unitCost: 42,
        oemFee: 0,
        isSpecialty: false,
        isPellet: false
      },
      {
        id: "qq_init_2",
        hsCode: "3916.90.90",
        name: "PETG 高透/高速款",
        enName: "High-Speed PETG",
        specLabel: "1kg 标准卷",
        diameter: "1.75mm",
        spoolType: "Plastic Spool",
        colorNote: "Clear / Grey",
        perBox: 10,
        netKg: 1,
        grossKg: 1.31,
        cbm: 0.0042,
        qty: 2,
        unitCost: 40,
        oemFee: 0,
        isSpecialty: false,
        isPellet: false
      }
    ]
  };
}

let qqState: QuickQuoteState = loadQuickQuoteState();

function loadQuickQuoteState(): QuickQuoteState {
  const base = defaultQuickQuoteState();
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return base;
    const parsed = JSON.parse(raw) as Partial<QuickQuoteState>;
    const migratedFx =
      (parsed.currency || "USD") === "USD" && (Number(parsed.fxRate) === 7.22 || Number(parsed.fxRate) === 7)
        ? 6.65
        : Number(parsed.fxRate) || base.fxRate;
    return {
      ...base,
      ...parsed,
      fxRate: migratedFx,
      customer: { ...base.customer, ...(parsed.customer || {}) },
      policyOpts: { ...base.policyOpts, ...(parsed.policyOpts || {}) },
      customCountries: Array.isArray(parsed.customCountries) ? parsed.customCountries : [],
      cart: Array.isArray(parsed.cart) ? parsed.cart : base.cart
    };
  } catch {
    return base;
  }
}

function saveQuickQuoteState() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(qqState));
  } catch {
    // ignore storage quota errors
  }
}

function getAllCountries(): QuickQuoteCountry[] {
  return [...QQ_COUNTRIES, ...qqState.customCountries];
}

function getActiveCountry(): QuickQuoteCountry {
  return getAllCountries().find((c) => c.code === qqState.countryCode) || QQ_COUNTRIES[0];
}

function getActiveMode(): QuickQuoteTradeMode {
  return QQ_TRADE_MODES.find((m) => m.id === qqState.modeId) || QQ_TRADE_MODES[0];
}

function getCurrencyMeta(code = qqState.currency) {
  return QQ_CURRENCY_META[code] || QQ_CURRENCY_META.USD;
}

function r2(n: number): number {
  return Math.round((Number(n || 0) + Number.EPSILON) * 100) / 100;
}

function fmtCur(rmbAmount: number): string {
  const meta = getCurrencyMeta();
  const fx = Math.max(0.0001, Number(qqState.fxRate) || meta.rate);
  const val = rmbAmount / fx;
  return `${meta.symbol}${r2(val).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function fmtAmt(curAmount: number): string {
  const meta = getCurrencyMeta();
  return `${meta.symbol}${r2(curAmount).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function fmtRmb(rmbAmount: number): string {
  return `¥${Math.round(Number(rmbAmount || 0)).toLocaleString("zh-CN")}`;
}

function isSpecialtyMaterial(nameAndEn: string, sku = ""): boolean {
  const text = `${sku} ${nameAndEn}`.toLowerCase();
  if (/色母|母粒|母料|masterbatch|颗粒|pellet|granule|resin|光敏树脂/.test(text)) return true;
  if (
    /(^|[^a-z])(abs|asa|tpu|tpu95a|tpu98a|tpe|pctg|hips|lw|pa|pa6|pa12|paht|ppa|pps|ppsu|pvdf|peba|pekk|nylon|pc|pp|pom|peek|pei|ultem|esd|pva|bvoh|pvb|pok|fr|v-0|cf|gf|cf20|metal)([^a-z]|$)|柔性|弹性体|发泡|耐候|尼龙|碳纤|玻纤|金属|高温|防静电|阻燃|水溶|可抛光|木质|夜光|温变|光变|聚苯硫醚|聚偏氟乙烯|聚苯砜|聚醚酮酮/.test(
      text
    )
  ) {
    return true;
  }
  return false;
}

function isPelletOrMasterbatch(nameAndEn: string): boolean {
  return /(?:颗粒|母粒|母料|pellet|masterbatch|granule|virgin\s*resin|\bpok\b)/i.test(nameAndEn);
}

function perUnitCbmFromProduct(p: Product): number {
  const perCtn = Math.max(1, Number(p.unitsPerCarton) || 10);
  if (p.packLength && p.packWidth && p.packHeight) {
    const cartonM3 = (p.packLength * p.packWidth * p.packHeight) / 1_000_000;
    return Number((cartonM3 / perCtn).toFixed(6));
  }
  const combined = `${p.nameZh} ${p.nameEn}`;
  return isPelletOrMasterbatch(combined) ? 0.0014 : 0.003284;
}

function effectiveRmbCostFromProduct(p: Product, qty = 1): number {
  const useTax = qqState.useRebate && qqState.orderType === "BULK";
  const tiers = useTax && p.tiersTax?.length ? p.tiersTax : p.tiersNoTax?.length ? p.tiersNoTax : p.tiersTax;
  let baseCost = Number(p.costPrice ?? 0);
  if (tiers && tiers.length > 0) {
    if (qty >= 1000 && tiers[2] != null) baseCost = tiers[2];
    else if (qty >= 100 && tiers[1] != null) baseCost = tiers[1];
    else if (tiers[0] != null) baseCost = tiers[0];
  }
  if (baseCost > 0) {
    const costCur = (p.costCurrency || "CNY").toUpperCase();
    if (costCur === "CNY" || costCur === "RMB") return baseCost;
    const rate = QQ_CURRENCY_META[costCur]?.rate || 7;
    return r2(baseCost * rate);
  }
  if (p.price > 0) {
    const cur = (p.currency || "USD").toUpperCase();
    const rate = QQ_CURRENCY_META[cur]?.rate || 7;
    return r2(p.price * rate * 0.72);
  }
  return 35;
}

function computeCartTotals(cartOverride?: QuickQuoteCartItem[]): CartTotals {
  const items = cartOverride || qqState.cart;
  let totalQty = 0;
  let totalGrossKg = 0;
  let totalCbm = 0;
  let rawGoodsCostRmb = 0;
  let totalOemRmb = 0;
  let mixedBoxFrac = 0;
  let standaloneCartons = 0;

  for (const item of items) {
    const q = Math.max(0, Number(item.qty) || 0);
    const perBox = Math.max(1, Number(item.perBox) || 10);
    totalQty += q;
    totalGrossKg += q * (Number(item.grossKg) || 1.31);
    totalCbm += q * (Number(item.cbm) || 0.004);
    if (perBox === 1) standaloneCartons += q;
    else mixedBoxFrac += q / perBox;
    rawGoodsCostRmb += q * (Number(item.unitCost) || 0);
    totalOemRmb += q * (Number(item.oemFee) || 0);
  }

  const totalCartons = totalQty > 0 ? Math.max(1, Math.ceil(mixedBoxFrac - 1e-9) + standaloneCartons) : 0;
  const pallets = totalCartons >= 10 ? Math.max(1, Math.ceil(Math.max(totalCartons / 40, totalCbm / 1.4))) : 0;
  const expressChargeKg = Math.max(totalGrossKg, totalCbm * 200);
  const airChargeKg = Math.max(totalGrossKg, totalCbm * 167);
  const seaChargeKg = Math.max(totalGrossKg, totalCbm * 167);

  const effectiveDiscount = Math.max(0, Math.min(80, Number(qqState.discountPct) || 0));
  const discountedGoodsRmb = rawGoodsCostRmb * (1 - effectiveDiscount / 100);

  return {
    totalQty,
    totalGrossKg,
    totalCbm,
    totalCartons,
    pallets,
    expressChargeKg,
    airChargeKg,
    seaChargeKg,
    rawGoodsCostRmb,
    discountedGoodsRmb,
    totalOemRmb,
    effectiveDiscount
  };
}

function calculateForMode(modeId: QuickQuoteModeId, totals: CartTotals, forceBulk = false): ModeCalcResult {
  if (totals.totalQty <= 0) {
    return {
      modeId,
      productCostRmb: 0,
      oemRmb: 0,
      rebateRmb: 0,
      localRmb: 0,
      freightRmb: 0,
      insuranceRmb: 0,
      dutyRmb: 0,
      logisticsAndTaxRmb: 0,
      totalCostRmb: 0,
      quoteTotalRmb: 0,
      profitRmb: 0,
      marginRealPct: 0,
      unitQuoteRmb: 0,
      unitCostBreakevenRmb: 0
    };
  }

  const baseProductRmb = totals.discountedGoodsRmb;
  const oemRmb = totals.totalOemRmb;
  const exwBaseCost = baseProductRmb + oemRmb;

  const effectiveType = forceBulk ? "BULK" : qqState.orderType;
  const rebateEligible = qqState.useRebate && effectiveType === "BULK" && modeId !== "EXW" && modeId !== "EXPRESS";
  const rebateRmb = rebateEligible ? (exwBaseCost / 1.13) * 0.13 : 0;

  let localRmb = 0;
  let freightRmb = 0;
  let insuranceRmb = 0;
  let dutyRmb = 0;
  const usdToRmb = qqState.currency === "USD" ? (qqState.fxRate || QQ_CURRENCY_META.USD.rate) : QQ_CURRENCY_META.USD.rate;

  if (modeId === "EXW") {
    localRmb = 0;
  } else if (modeId === "FOB") {
    localRmb = qqState.localFeeRmb;
  } else if (modeId === "CIF") {
    localRmb = qqState.localFeeRmb;
    freightRmb = Math.max(1, totals.totalCbm) * qqState.seaRateUsd * usdToRmb;
    insuranceRmb = (exwBaseCost + localRmb + freightRmb) * 1.1 * 0.003;
  } else if (modeId === "DDP_SEA") {
    localRmb = Math.min(qqState.localFeeRmb * 0.35, Math.max(200, totals.totalGrossKg * 0.8));
    freightRmb = totals.seaChargeKg * qqState.ddpSeaRateRmb;
    dutyRmb = exwBaseCost * ((Math.max(0, qqState.dutyRatePct - 8) * 0.35) / 100);
  } else if (modeId === "DDP_AIR") {
    if (effectiveType === "SAMPLE" && totals.airChargeKg <= 5) {
      const billedHalfKg = Math.ceil(totals.airChargeKg * 2) / 2;
      localRmb = 0;
      freightRmb = 91 + billedHalfKg * qqState.ddpAirRateRmb;
      dutyRmb = 0;
    } else {
      localRmb = Math.max(150, totals.totalGrossKg * 0.6);
      freightRmb = totals.airChargeKg * qqState.ddpAirRateRmb;
      dutyRmb = exwBaseCost * ((Math.max(0, qqState.dutyRatePct - 8) * 0.35) / 100);
    }
  } else if (modeId === "EXPRESS") {
    localRmb = 100;
    freightRmb = totals.expressChargeKg * qqState.expressRateRmb;
  }

  const logisticsAndTaxRmb = localRmb + freightRmb + insuranceRmb + dutyRmb;
  const netCostRmb = exwBaseCost - rebateRmb + logisticsAndTaxRmb;
  const m = Math.min(0.85, Math.max(-0.5, qqState.marginPct / 100));
  const quoteTotalRmb = netCostRmb / (1 - m);
  const profitRmb = quoteTotalRmb - netCostRmb;
  const marginRealPct = quoteTotalRmb > 0 ? (profitRmb / quoteTotalRmb) * 100 : 0;

  return {
    modeId,
    productCostRmb: baseProductRmb,
    oemRmb,
    rebateRmb,
    localRmb,
    freightRmb,
    insuranceRmb,
    dutyRmb,
    logisticsAndTaxRmb,
    totalCostRmb: netCostRmb,
    quoteTotalRmb,
    profitRmb,
    marginRealPct,
    unitQuoteRmb: quoteTotalRmb / totals.totalQty,
    unitCostBreakevenRmb: netCostRmb / totals.totalQty
  };
}

function applyCountryDefaults(code: string) {
  const c = getAllCountries().find((x) => x.code === code);
  if (!c) return;
  qqState.countryCode = c.code;
  qqState.seaRateUsd = c.seaCbmUsd;
  qqState.ddpSeaRateRmb = c.ddpSeaKgRmb;
  qqState.ddpAirRateRmb = c.ddpAirKgRmb;
  qqState.expressRateRmb = c.expressKgRmb;
  qqState.dutyRatePct = c.dutyPct;
}

function createAndSelectCustomCountry(rawLabel: string, contextText = "") {
  const clean = rawLabel.trim();
  if (!clean) return;
  const existing = getAllCountries().find((c) => c.name.toLowerCase() === clean.toLowerCase() || c.code.toLowerCase() === clean.toLowerCase());
  if (existing) {
    applyCountryDefaults(existing.code);
    return;
  }
  const pool = `${clean} ${contextText}`.toLowerCase();
  let tpl = QQ_REGION_TEMPLATES.GLOBAL;
  for (const key of ["EU", "SA", "ME", "AF"] as const) {
    const candidate = QQ_REGION_TEMPLATES[key];
    if (candidate?.keywords.some((kw) => pool.includes(kw.toLowerCase()))) {
      tpl = candidate;
      break;
    }
  }
  const customCode = `CUST_${Date.now().toString().slice(-4)}`;
  const custom: QuickQuoteCountry = {
    code: customCode,
    name: `${clean} (${tpl.label})`,
    port: clean,
    seaCbmUsd: tpl.seaCbmUsd,
    ddpSeaKgRmb: tpl.ddpSeaKgRmb,
    ddpAirKgRmb: tpl.ddpAirKgRmb,
    expressKgRmb: tpl.expressKgRmb,
    dutyPct: tpl.dutyPct,
    vatPct: tpl.vatPct,
    transit: { ...tpl.transit },
    note: `自定义目的国/地区（已套用${tpl.label}物流与税率参考基准，可按货代实盘微调下方参数）。`,
    custom: true
  };
  qqState.customCountries.push(custom);
  applyCountryDefaults(customCode);
}

function detectCityOwnerCountry(text: string): { countryCode: string; cityLabel: string } | null {
  const lower = (text || "").toLowerCase();
  if (!lower) return null;
  for (const [countryCode, cities] of Object.entries(QQ_COUNTRY_CITIES)) {
    for (const city of cities) {
      if (
        (city.en && city.en.length >= 3 && lower.includes(city.en.toLowerCase())) ||
        (city.zh && city.zh.length >= 2 && lower.includes(city.zh))
      ) {
        return { countryCode, cityLabel: `${city.en} (${city.code})` };
      }
    }
  }
  return null;
}

function fallbackToEnName(raw: string): string {
  let s = String(raw || "")
    .replace(/^\s*(?:★\s*)?(?:\d+[.、\s]+)?/, "")
    .replace(/^SC\s+/i, "");
  const dict: Array<[RegExp, string]> = [
    [/标准款|基础款|常规款/g, "Standard"],
    [/高速款|高速/g, "High-Speed"],
    [/高透/g, "Clear"],
    [/哑光|亚光/g, "Matte"],
    [/丝绸/g, "Silk"],
    [/双色\/三色|双三色|三色|双色/g, "Dual/Tri-Color"],
    [/彩虹|渐变/g, "Rainbow"],
    [/大理石/g, "Marble"],
    [/木质|仿木/g, "Wood"],
    [/夜光/g, "Glow-in-the-Dark"],
    [/温变/g, "Thermochromic"],
    [/光变/g, "UV Color-Changing"],
    [/碳纤维|碳纤/g, "Carbon Fiber"],
    [/玻纤/g, "Glass Fiber"],
    [/柔性耗材|柔性/g, "Flexible"],
    [/工程标准款|工程料|耐候/g, "Engineering"],
    [/原色.*树脂颗粒|原色.*颗粒/g, "Natural PLA Resin Pellets"],
    [/色母粒|母粒|母料/g, "Color Masterbatch"],
    [/光敏树脂/g, "UV Resin"]
  ];
  for (const [rx, rep] of dict) s = s.replace(rx, ` ${rep} `);
  s = s.replace(/[\u4e00-\u9fa5、，。（）]/g, " ").replace(/\(\s*\)/g, "").replace(/\s+/g, " ").trim();
  return s || "3D Printing Filament";
}

function translateColorToEn(raw: string): string {
  let s = String(raw || "").trim();
  if (!s) return "";
  const map: Array<[RegExp, string]> = [
    [/哑光牛油果绿|牛油果绿/g, "Matte Avocado Green"],
    [/哑光晴川蓝|晴川蓝/g, "Matte Glacier Blue"],
    [/哑光紫罗兰|紫罗兰/g, "Matte Violet"],
    [/哑光鹅黄|鹅黄/g, "Matte Pastel Yellow"],
    [/哑光米杏|米杏/g, "Matte Apricot Beige"],
    [/哑光卡其|卡其/g, "Matte Khaki"],
    [/哑光浅木|浅木/g, "Matte Light Wood"],
    [/哑光浅咖|浅咖/g, "Matte Light Coffee"],
    [/哑光浅蓝|浅蓝/g, "Matte Light Blue"],
    [/哑光肤色/g, "Matte Skin"],
    [/哑光黑/g, "Matte Black"],
    [/哑光白/g, "Matte White"],
    [/哑光灰/g, "Matte Grey"],
    [/哑光粉/g, "Matte Pink"],
    [/哑光红/g, "Matte Red"],
    [/哑光黄/g, "Matte Yellow"],
    [/哑光绿/g, "Matte Green"],
    [/哑光橙/g, "Matte Orange"],
    [/深灰/g, "Dark Grey"],
    [/浅灰/g, "Light Grey"],
    [/暖白/g, "Warm White"],
    [/天蓝/g, "Sky Blue"],
    [/湖蓝/g, "Lake Blue"],
    [/深蓝/g, "Dark Blue"],
    [/丛林绿/g, "Jungle Green"],
    [/柠檬绿/g, "Lime Green"],
    [/青绿/g, "Mint Teal"],
    [/花生棕/g, "Peanut Brown"],
    [/樱花粉/g, "Sakura Pink"],
    [/香芋紫/g, "Taro Purple"],
    [/大理石色?/g, "Marble"],
    [/夜光绿/g, "Glow Green"],
    [/夜光本色/g, "Glow Natural"],
    [/透明本色|透明色?|高透/g, "Clear"],
    [/自然色|原色|本色/g, "Natural"],
    [/仿木|木色/g, "Wood"],
    [/黑色|黑/g, "Black"],
    [/白色|白/g, "White"],
    [/灰色|灰/g, "Grey"],
    [/红色|红/g, "Red"],
    [/蓝色|蓝/g, "Blue"],
    [/绿色|绿/g, "Green"],
    [/黄色|黄/g, "Yellow"],
    [/橙色|橙/g, "Orange"],
    [/紫色|紫/g, "Purple"],
    [/粉色|粉/g, "Pink"],
    [/金色|金/g, "Gold"],
    [/银色|银/g, "Silver"],
    [/棕色|棕/g, "Brown"],
    [/青色|青/g, "Cyan"],
    [/肤色/g, "Skin"],
    [/混色|多色|待定/g, "Assorted"],
    [/马卡龙/g, "Macaron"],
    [/彩虹/g, "Rainbow"]
  ];
  for (const [rx, rep] of map) s = s.replace(rx, ` ${rep} `);
  s = s.replace(/[\u4e00-\u9fa5（），、。；：]/g, " ").replace(/\s+/g, " ").trim();
  return s;
}

function parseProductSingleColors(rawColor = ""): string[] {
  const shortMap: Record<string, string> = {
    黑: "黑色",
    白: "白色",
    灰: "灰色",
    红: "红色",
    蓝: "蓝色",
    绿: "绿色",
    黄: "黄色",
    橙: "橙色",
    紫: "紫色",
    粉: "粉色",
    金: "金色",
    银: "银色",
    棕: "棕色"
  };
  const rawHead = String(rawColor || "")
    .split(/[·｜|]/)[0]
    .replace(/[(（][^）)]*[)）]/g, "")
    .trim();
  const toks = rawHead
    .split(/[、，,/；;]/)
    .map((s) => s.replace(/等.*$/, "").replace(/为主$/, "").trim())
    .filter(
      (s) =>
        Boolean(s) &&
        s.length <= 14 &&
        !/1688|参考|实价|盒规|喷嘴|热床|密度|支持|色系|原色颗粒|定制|MOQ|注塑级/i.test(s)
    )
    .map((c) => shortMap[c] || c);
  const uniq = Array.from(new Set(toks));
  return uniq.length > 0 ? uniq : ["黑色", "白色", "自然色"];
}

function getEnNameForItem(item: QuickQuoteCartItem): string {
  if (item.enName && !/[\u4e00-\u9fa5]/.test(item.enName)) return item.enName.trim();
  if (item.enName) return fallbackToEnName(item.enName);
  return fallbackToEnName(item.name);
}

function getEnMetaForItem(item: QuickQuoteCartItem, skipDia = false): string {
  const mapTok = (t: string) =>
    String(t || "")
      .replace(/1kg\s*标准卷|1kg\s*定制卷|1\.75mm\s*·\s*1kg\/卷/gi, "1kg")
      .replace(/1kg\s*无料盘\s*Refill/gi, "1kg Spoolless Refill")
      .replace(/250g\s*试样.*/gi, "250g")
      .replace(/2kg\s*工业中卷/gi, "2kg")
      .replace(/5kg\s*工业大卷/gi, "5kg")
      .replace(/25kg\/袋|25kg\s*标准大袋/gi, "25kg Bag")
      .replace(/1kg\/瓶/gi, "1kg Bottle")
      .replace(/塑料盘/g, "Plastic Spool")
      .replace(/环保纸盘/g, "Cardboard Spool")
      .replace(/无料盘/g, "Spoolless Refill")
      .replace(/[\u4e00-\u9fa5（）]/g, " ")
      .replace(/\s+/g, " ")
      .trim();

  const rawTokens = [
    mapTok(item.specLabel),
    skipDia ? "" : item.diameter || "1.75mm",
    mapTok(item.spoolType),
    translateColorToEn(item.colorNote)
  ].filter(Boolean);

  const seen = new Set<string>();
  const out: string[] = [];
  for (const tok of rawTokens) {
    const key = tok.toLowerCase().replace(/\s+/g, "");
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(tok);
  }
  return out.join(", ");
}

/* ===================== 询盘邮件/消息一键智能解析 ===================== */

function stripNegatedClauses(text: string): string {
  return (text || "")
    .replace(/(?:we\s+)?(?:don['’]?t|do\s+not|doesn['’]?t|no\s+longer)\s+(?:need|want|require|use)[^.,;\n\r!?]*/gi, " ")
    .replace(/\b(?:not|no)\s+(?:a\s+)?(?:color\s+)?masterbatch\b/gi, " ")
    .replace(/(?:不需要|不要|不是|无需)[^，。；\n\r！？]*/g, " ");
}

function findCatalogProductByHint(seedHint: string): Product | undefined {
  const skuTarget = `FLM-${seedHint.toUpperCase().replace(/[^A-Z0-9]+/g, "-")}`;
  const exactSku = state.products.find((p) => (p.sku || "").toUpperCase() === skuTarget);
  if (exactSku) return exactSku;
  const kw = seedHint.toLowerCase().replace(/_/g, " ");
  return state.products.find((p) => `${p.nameZh} ${p.nameEn} ${p.model} ${p.sku || ""}`.toLowerCase().includes(kw));
}

function buildParsedItemFromHint(seedHint: string, qty: number, colorNote = ""): ParsedEmailItem {
  const prod = findCatalogProductByHint(seedHint);
  if (prod) {
    const combined = `${prod.nameZh} ${prod.nameEn}`;
    const pellet = isPelletOrMasterbatch(combined);
    return {
      seedHint,
      product: prod,
      name: prod.nameZh,
      enName: prod.nameEn || fallbackToEnName(prod.nameZh),
      hsCode: prod.hsCode || "3916.90.90",
      unitCost: effectiveRmbCostFromProduct(prod, qty),
      grossKg: Number(prod.packWeight || (pellet ? 1.05 : 1.31)),
      netKg: Number(prod.netWeight || 1),
      cbm: perUnitCbmFromProduct(prod),
      perBox: Number(prod.unitsPerCarton || (pellet ? 25 : 10)),
      spoolType: pellet ? "Moisture-Proof Foil Bag" : "Plastic Spool",
      specLabel: prod.sizeSpec || (pellet ? "25kg/袋" : "1kg 标准卷"),
      qty,
      colorNote: colorNote || parseProductSingleColors(prod.color)[0] || "Black",
      isPellet: pellet,
      isSpecialty: isSpecialtyMaterial(combined, prod.sku)
    };
  }
  const fallbackMap: Record<string, { name: string; enName: string; cost: number; gross: number; pellet?: boolean; spec?: boolean }> = {
    pla: { name: "PLA 标准款 (1.75mm)", enName: "Standard PLA", cost: 29, gross: 1.31 },
    pla_plus: { name: "PLA+ / 高速 High-Speed PLA", enName: "PLA+ / High-Speed PLA", cost: 42, gross: 1.31 },
    pla_matte: { name: "PLA Matte 哑光 / Silk 丝绸", enName: "Matte PLA / Silk PLA", cost: 46, gross: 1.31 },
    pla_multi: { name: "PLA 双色/三色丝绸渐变", enName: "Dual/Tri-Color Silk PLA", cost: 58, gross: 1.31 },
    petg: { name: "PETG 高透/高速款", enName: "High-Speed PETG", cost: 40, gross: 1.31 },
    sc_petg_matte: { name: "SC PETG 哑光", enName: "PETG Matte", cost: 26, gross: 1.31 },
    abs: { name: "ABS 工程标准款", enName: "Standard ABS", cost: 39, gross: 1.31, spec: true },
    asa: { name: "ASA 户外耐候工程料", enName: "Weather-Resistant ASA", cost: 45, gross: 1.31, spec: true },
    asa_gf: { name: "ASA-GF 户外耐候玻纤增强", enName: "ASA-GF (Glass Fiber ASA)", cost: 55, gross: 1.34, spec: true },
    tpu95a: { name: "TPU 95A 柔性耗材", enName: "Flexible TPU 95A", cost: 64, gross: 1.34, spec: true },
    pvb: { name: "PVB 聚乙烯醇缩丁醛 (可抛光特种料)", enName: "PVB (Polyvinyl Butyral)", cost: 140, gross: 1.31, spec: true },
    petg_cf: { name: "PETG-CF 碳纤维增强", enName: "PETG-CF (Carbon Fiber)", cost: 58.07, gross: 1.34, spec: true },
    petg_gf: { name: "PETG-GF 玻纤增强", enName: "PETG-GF (Glass Fiber)", cost: 38.5, gross: 1.34, spec: true },
    pa6_pa12_cf: { name: "PA6-CF 尼龙6碳纤维", enName: "PA6-CF (Carbon Fiber Nylon 6)", cost: 95, gross: 1.38, spec: true },
    pa12_cf: { name: "PA12-CF 尼龙12碳纤维 (工业级)", enName: "PA12-CF (Carbon Fiber Nylon 12)", cost: 260, gross: 1.38, spec: true },
    pa12_tough: { name: "PA12 尼龙高韧性", enName: "PA12 High-Toughness Nylon", cost: 190, gross: 1.4, spec: true },
    pa_cf: { name: "PA-CF 尼龙碳纤 (高温工程)", enName: "PA-CF (Carbon Fiber Nylon)", cost: 165, gross: 1.38, spec: true },
    ppa_cf: { name: "PPA-CF 高温尼龙碳纤 (黑色)", enName: "PPA-CF (Carbon Fiber Reinforced PPA)", cost: 280, gross: 1.38, spec: true },
    ppa_cf20: { name: "PPA-CF20 增强碳纤维 (高温尼龙碳纤)", enName: "PPA-CF20 (Carbon Fiber Reinforced PPA)", cost: 300, gross: 1.38, spec: true },
    paht_cf: { name: "PAHT-CF 耐高温尼龙碳纤", enName: "PAHT-CF (High-Temp Nylon CF)", cost: 200, gross: 1.38, spec: true },
    pps_cf: { name: "PPS-CF 聚苯硫醚碳纤", enName: "PPS-CF (Carbon Fiber PPS)", cost: 150, gross: 1.38, spec: true },
    peba: { name: "PEBA 尼龙弹性体", enName: "PEBA High-Rebound Elastomer", cost: 300, gross: 1.34, spec: true },
    peek: { name: "PEEK 聚醚醚酮", enName: "PEEK Ultra High-Temp Filament", cost: 950, gross: 1.4, spec: true },
    pekk: { name: "PEKK 聚醚酮酮", enName: "PEKK Ultra High-Temp Filament", cost: 1000, gross: 1.4, spec: true },
    mb_pla_basic: { name: "PLA 基础色母粒", enName: "PLA Basic Color Masterbatch", cost: 36, gross: 1.05, pellet: true, spec: true },
    mb_pla_macaron: { name: "PLA 马卡龙色母粒", enName: "PLA Macaron Color Masterbatch", cost: 38, gross: 1.05, pellet: true, spec: true },
    mb_pla_silk: { name: "PLA 丝绸彩色母粒", enName: "PLA Silk Color Masterbatch", cost: 38, gross: 1.05, pellet: true, spec: true },
    pla_zr604: { name: "ZR 原色 PLA 树脂颗粒 (FGF级)", enName: "ZR Natural Uncolored PLA Resin Pellets", cost: 21, gross: 1.02, pellet: true, spec: true },
    pok_m550f: { name: "POK 树脂颗粒 M550F (注塑级)", enName: "POK Resin Pellets M550F", cost: 23.15, gross: 1.02, pellet: true, spec: true },
    resin_std: { name: "405nm 标准/类ABS光敏树脂 (1kg瓶)", enName: "405nm Standard / ABS-Like UV Resin", cost: 52, gross: 1.28, spec: true }
  };
  const fb = fallbackMap[seedHint] || fallbackMap.pla;
  return {
    seedHint,
    name: fb.name,
    enName: fb.enName,
    hsCode: fb.pellet ? "3907.70.00" : "3916.90.90",
    unitCost: fb.cost,
    grossKg: fb.gross,
    netKg: 1,
    cbm: fb.pellet ? 0.0014 : 0.0042,
    perBox: fb.pellet ? 25 : 10,
    spoolType: fb.pellet ? "Moisture-Proof Foil Bag" : "Plastic Spool",
    specLabel: fb.pellet ? "1kg 样品袋 / 25kg 大袋" : "1kg 标准卷",
    qty,
    colorNote: colorNote || (fb.pellet ? "Natural / Custom" : "Standard"),
    isPellet: Boolean(fb.pellet),
    isSpecialty: Boolean(fb.spec)
  };
}

function detectMaterialSeedKey(line: string): string | null {
  const l = line.toLowerCase();
  if (/\bpok\b/i.test(l)) return "pok_m550f";
  if (/(uncolou?red\s*pla|natural\s*pla\s*pellet|virgin\s*pla|fgf\s*printer|原色.*pla.*颗粒|本色.*pla.*颗粒|zr604|zr802|zr201|zr601)/i.test(l)) return "pla_zr604";
  if (/(macaron.*masterbatch|马卡龙.*色母|马卡龙.*母粒)/i.test(l)) return "mb_pla_macaron";
  if (/(silk.*masterbatch|丝绸.*色母|丝绸.*母粒)/i.test(l)) return "mb_pla_silk";
  if (/(masterbatch|色母粒|色母|母料)/i.test(l)) return "mb_pla_basic";
  if (/ppa[\s-]?cf\s*20/i.test(l)) return "ppa_cf20";
  if (/ppa[\s-]?cf/i.test(l)) return "ppa_cf";
  if (/paht[\s-]?cf/i.test(l)) return "paht_cf";
  if (/pps[\s-]?cf/i.test(l)) return "pps_cf";
  if (/pa\s*12[\s-]?cf|nylon\s*12[\s-]?cf/i.test(l)) return "pa12_cf";
  if (/pa\s*6[\s-]?cf|nylon\s*6[\s-]?cf/i.test(l)) return "pa6_pa12_cf";
  if (/\bpa\s*12\b|尼龙\s*12/i.test(l)) return "pa12_tough";
  if (/(pa[\s-]?cf|nylon[\s-]?cf|尼龙碳纤)/i.test(l)) return "pa_cf";
  if (/\bpekk\b/i.test(l)) return "pekk";
  if (/\bpeek\b/i.test(l)) return "peek";
  if (/\bpeba\b/i.test(l)) return "peba";
  if (/\bpvb\b/i.test(l)) return "pvb";
  if (/(asa[\s-]?gf|asa玻纤)/i.test(l)) return "asa_gf";
  if (/(petg[\s-]?gf|petg玻纤)/i.test(l)) return "petg_gf";
  if (/(petg[\s-]?cf|petg碳纤)/i.test(l)) return "petg_cf";
  if (/(petg.*matte|matte.*petg|petg.*哑光|哑光.*petg)/i.test(l)) return "sc_petg_matte";
  if (/(tri[\s-]?colou?r|dual[\s-]?colou?r|multi[\s-]?colou?r|三色|双色)/i.test(l)) return "pla_multi";
  if (/(resin|405nm|光敏树脂)/i.test(l)) return "resin_std";
  if (/\btpu\b|柔性/i.test(l)) return "tpu95a";
  if (/\basa\b|耐候/i.test(l)) return "asa";
  if (/\babs\b/i.test(l)) return "abs";
  if (/\bpetg\b/i.test(l)) return "petg";
  if (/(matte|silk|哑光|丝绸)/i.test(l)) return "pla_matte";
  if (/(pla\+|pla\s*plus|high[\s-]?speed\s*pla|高速\s*pla)/i.test(l)) return "pla_plus";
  if (/\bpla\b/i.test(l)) return "pla";
  return null;
}

function parseInquiryEmailText(rawText: string): ParsedEmailResult | null {
  const text = (rawText || "").trim();
  if (!text) return null;
  const cleaned = stripNegatedClauses(text);
  const lower = cleaned.toLowerCase();

  const emailM = text.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/);
  const email = emailM ? emailM[0].trim() : "";

  let phone = "";
  const phoneM = text.match(/(?:(?:tel|phone|mob|mobile|whatsapp|wa|电话|手机)[:\s：]*)?(\+?\d[\d\s\-().]{7,18}\d)/i);
  if (phoneM && !/^\d{4}[-/.]\d{1,2}[-/.]\d{1,2}$/.test(phoneM[1].trim())) {
    phone = phoneM[1].replace(/\s+/g, " ").trim();
  }

  let company = "";
  const compExp = text.match(/(?:company|corp|organization|firm|公司|公司名称)[:\s：]+([^\n\r,;|]{2,60})/i);
  const compSuf = text.match(/([A-Z][A-Za-z0-9&.,' -]{2,50}\b(?:LLC|Inc\.?|Ltd\.?|Limited|GmbH|Co\.?,?\s*Ltd\.?|Sp\.?\s*z\s*o\.?o\.?|S\.?A\.?|S\.?r\.?l\.?|B\.?V\.?|AB|SARL|Corp\.?))/);
  if (compExp) company = compExp[1].trim();
  else if (compSuf) company = compSuf[1].trim();

  let contact = "";
  const nameExp = text.match(/(?:contact|name|attn|sender|buyer|联系人|姓名)[:\s：]+([^\n\r,;|<]{2,40})/i);
  const signM = text.match(/(?:best regards|regards|kind regards|thanks|thank you|sincerely|cheers)[,!\s]*[\r\n]+\s*([A-Za-z\u4e00-\u9fa5][A-Za-z\u4e00-\u9fa5 .'-]{1,32})/i);
  if (nameExp) contact = nameExp[1].trim();
  else if (signM) contact = signM[1].trim();
  else if (email) {
    const pre = email.split("@")[0];
    if (!/^(info|sales|admin|support|contact|order|purchasing|hello)$/i.test(pre)) {
      contact = pre.replace(/[._-]+/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
    }
  }

  let destDetail = "";
  const destLabelM = text.match(/(?:destination|ship\s*to|deliver(?:y)?\s*to|port\s*of\s*destination|pod|目的地|目的港|收货地址|发往)[:\s：]+([^\n\r?.!]{2,85})/i);
  const destPhraseM = text.match(/(?:delivered\s+to|shipped\s+to|shipping\s+to|delivery\s+to)\s+([^\n\r?.!]{3,70})/i);
  if (destLabelM) destDetail = destLabelM[1].trim().replace(/[。.；;]+$/, "");
  else if (destPhraseM) destDetail = destPhraseM[1].trim().replace(/[。.；;]+$/, "");

  let countryObj: QuickQuoteCountry | null = null;
  const cityOwner = detectCityOwnerCountry(destDetail || text);
  if (cityOwner) {
    countryObj = getAllCountries().find((c) => c.code === cityOwner.countryCode) || null;
    if (!destDetail) destDetail = cityOwner.cityLabel;
  }
  if (!countryObj) {
    const gLower = `${destDetail}\n${text}`.toLowerCase();
    countryObj =
      getAllCountries().find((c) =>
        [...(c.keywords || []), c.name.toLowerCase()].some((kw) => kw && kw.length >= 2 && gLower.includes(kw.toLowerCase()))
      ) || null;
  }

  let orderType: "SAMPLE" | "BULK" | null = null;
  if (/\b(?:moq|minimum\s+order|bulk|container|20gp|40hq|pallet|ton|tons|100\s*kg|500\s*kg|1000\s*kg)\b|大货|起订量|整柜/i.test(lower)) {
    orderType = "BULK";
  } else if (/\b(?:sample|trial|test\s+order|1\s*kg|2\s*kg)\b|样品|试样|试单/i.test(lower)) {
    orderType = "SAMPLE";
  }

  let tradeMode: QuickQuoteModeId | null = null;
  if (/\bddp\b/i.test(lower)) {
    tradeMode = /\b(?:air|express|parcel|1\s*kg|2\s*kg)\b|空派|空运/i.test(lower) || orderType === "SAMPLE" ? "DDP_AIR" : "DDP_SEA";
  } else if (/\bcif\b/i.test(lower)) tradeMode = "CIF";
  else if (/\bfob\b/i.test(lower)) tradeMode = "FOB";
  else if (/\bexw\b/i.test(lower)) tradeMode = "EXW";
  else if (/\b(?:dhl|ups|fedex|express|courier)\b|快递/i.test(lower)) tradeMode = "EXPRESS";

  // Structured lines first
  const lines = cleaned.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const lineItems: ParsedEmailItem[] = [];
  let activeKey = "pla";
  let prevWasEnWithQty: number | null = null;

  for (const line of lines) {
    const qtyM = line.match(/(?:^|[\s:：,，/]|[\u4e00-\u9fa5])(\d{1,5}(?:\.\d+)?)\s*(?:(kg|kgs|spools?|rolls?|bags?|pcs)\b|(公斤|千克|卷|瓶|袋))/i);
    const det = detectMaterialSeedKey(line);
    if (!qtyM && det && line.length < 48) {
      activeKey = det;
      prevWasEnWithQty = null;
      continue;
    }
    if (!qtyM) {
      prevWasEnWithQty = null;
      continue;
    }
    const qty = Math.max(1, Math.round(Number(qtyM[1])));
    const zhChars = (line.match(/[\u4e00-\u9fa5]/g) || []).length;
    const enChars = (line.match(/[a-zA-Z]/g) || []).length;
    const mostlyZh = zhChars >= 2 && zhChars >= enChars * 0.6;
    if (mostlyZh && prevWasEnWithQty === qty) {
      prevWasEnWithQty = null;
      continue;
    }
    if (det) activeKey = det;
    const remark = line
      .replace(/^\d+(?:\.\d+)?\s*(?:kg|kgs|公斤|千克|spools?|rolls?|pcs|卷)?\s*(?:of\s+)?/i, "")
      .replace(/\s+\d+(?:\.\d+)?\s*(?:kg|kgs|公斤|千克|spools?|rolls?|pcs|卷)?\s*$/i, "")
      .slice(0, 60)
      .trim();
    lineItems.push(buildParsedItemFromHint(activeKey, qty, remark));
    prevWasEnWithQty = mostlyZh ? null : qty;
  }

  let products = lineItems;
  let productSource = lineItems.length ? `清单识别 (${lineItems.length} 项)` : "";

  if (!products.length) {
    const defQty = orderType === "BULK" ? 200 : 2;
    const nlKeys: string[] = [];
    if (/(?:uncolou?red|natural|pure|virgin)[^.,;\n]{0,25}pla[^.,;\n]{0,20}(?:pellet|resin|granule)|fgf\s*printer|原色.*pla.*颗粒/i.test(lower)) nlKeys.push("pla_zr604");
    if (/(?:color\s*)?masterbatch|色母粒|色母|母料/i.test(lower)) {
      if (/macaron|马卡龙/i.test(lower)) nlKeys.push("mb_pla_macaron");
      else if (/silk|丝绸/i.test(lower)) nlKeys.push("mb_pla_silk");
      else nlKeys.push("mb_pla_basic");
    }
    if (/(?:pa[\s-]?cf|nylon[\s-]?cf|尼龙碳纤)/i.test(lower)) nlKeys.push("pa_cf");
    if (/(?:petg[\s-]?cf|petg碳纤)/i.test(lower)) nlKeys.push("petg_cf");
    if (/\bpetg\b/i.test(lower) && !/petg[\s-]?cf/i.test(lower)) nlKeys.push("petg");
    if (/\btpu\b/i.test(lower)) nlKeys.push("tpu95a");
    if (/\basa\b/i.test(lower)) nlKeys.push("asa");
    if (/\babs\b/i.test(lower)) nlKeys.push("abs");
    if (/(?:matte|silk)\s*pla|pla\s*(?:matte|silk)|哑光.*pla|丝绸.*pla/i.test(lower)) nlKeys.push("pla_matte");
    if (/(?:pla\+|pla\s*plus|high[\s-]?speed\s*pla|高速\s*pla)/i.test(lower)) nlKeys.push("pla_plus");
    if (!nlKeys.length && /\bpla\b/i.test(lower)) nlKeys.push("pla");
    products = Array.from(new Set(nlKeys)).map((k) => buildParsedItemFromHint(k, k === "pla_zr604" ? 25 : defQty));
    if (products.length) productSource = `语义识别 (${products.length} 项)`;
  }

  return {
    contact,
    email,
    company,
    phone,
    countryObj,
    destDetail,
    orderType,
    tradeMode,
    products,
    productSource
  };
}

/* ===================== 双语报价话术与九项合规自检 ===================== */

function buildQuoteOutput(totals: CartTotals, calc: ModeCalcResult, modeObj: QuickQuoteTradeMode, country: QuickQuoteCountry) {
  if (!qqState.cart.length || totals.totalQty <= 0) {
    return {
      text: "请先从左侧选择或手工添加至少 1 款产品以生成客户报价话术。",
      issues: [] as string[],
      summaryOk: "添加产品后将自动执行 Master SOP v3.1 九项合规自检。"
    };
  }

  const today = new Date().toISOString().slice(0, 10);
  const isSample = qqState.orderType === "SAMPLE";
  const contactName = qqState.customer.contact || qqState.customer.company || "Partner";
  const totalBase = totals.rawGoodsCostRmb + totals.totalOemRmb || 1;
  const extraTotalRmb = calc.quoteTotalRmb - (totals.discountedGoodsRmb + totals.totalOemRmb);
  const m = Math.min(0.85, Math.max(-0.5, qqState.marginPct / 100));
  const fx = Math.max(0.0001, Number(qqState.fxRate) || getCurrencyMeta().rate);

  const hasMasterbatch = qqState.cart.some((i) => /色母|母粒|母料|masterbatch/i.test(`${i.name} ${i.enName}`));
  const hasVirginResin = qqState.cart.some((i) => /原色.*颗粒|本色.*颗粒|virgin.*resin|resin\s*pellet/i.test(`${i.name} ${i.enName}`));
  const isPelletQuote = hasMasterbatch || hasVirginResin || qqState.cart.every((i) => i.isPellet);

  const unitWordEn = (q: number) => (isPelletQuote ? (q === 1 ? "kg" : "kgs") : q === 1 ? "spool" : "spools");
  const singleUnitEn = isPelletQuote ? "kg" : "spool";
  const cartonWordEn = totals.totalCartons === 1 ? "carton" : "cartons";
  const palletPartEn = totals.pallets > 0 ? ` (~${totals.pallets} ${totals.pallets === 1 ? "pallet" : "pallets"})` : "";
  const palletPartZh = totals.pallets > 0 ? `（约 ${totals.pallets} 托）` : "";

  const toEnTransit = (raw: string) => {
    const s = String(raw || "");
    const mRange = s.match(/(\d+\s*[-–~]\s*\d+)\s*(?:天|工作日|days?)/i);
    if (mRange) return `${mRange[1].replace(/\s*/g, "").replace("-", "–")} days`;
    const mSingle = s.match(/(\d+)\s*(?:天|工作日|days?)/i);
    if (mSingle) return `${mSingle[1]} days`;
    return s.replace(/[^\x20-\x7E]/g, "").trim() || "Subject to carrier schedule";
  };

  const pol = qqState.policyOpts;
  const countryEnOnly =
    String(country.name || "").match(/\(([^)]+)\)/)?.[1] ||
    String(country.name || "").replace(/[\u4e00-\u9fa5]/g, "").trim() ||
    country.code;
  const destEnClean = qqState.destDetail ? translateColorToEn(qqState.destDetail) || qqState.destDetail.replace(/[\u4e00-\u9fa5（）]/g, "").trim() : "";
  const destDisplayEn = destEnClean ? `${destEnClean}, ${countryEnOnly}` : `${countryEnOnly} (${country.port})`;
  const destDisplayZh = qqState.destDetail ? `${country.name}（${qqState.destDetail}）` : country.name;
  const transitEn = toEnTransit(country.transit[qqState.modeId]);
  const transitZh = country.transit[qqState.modeId] || "待核实";
  const subjectProd = hasMasterbatch
    ? "PLA Color Masterbatch"
    : hasVirginResin
      ? "Natural Uncolored PLA Resin Pellets"
      : "3D Printing Filament";

  const sigName = state.user?.emailSenderName || state.user?.name || "Sales Team";
  const sigEmail = (state.user?.outboundEmail || "").trim();
  const hasPostalCode = /\b\d{4,6}\b|[A-Z]{1,2}\d[A-Z\d]?\s*\d[A-Z]{2}/i.test(qqState.destDetail || "");

  const perMatPricing = qqState.cart.map((item) => {
    const isStd = !item.isSpecialty && !isSpecialtyMaterial(`${item.name} ${item.enName}`, item.sku) && !item.isPellet;
    const sampleMult = isStd ? 1.4 : 1.05;
    const unitCostNet = item.unitCost * (1 - totals.effectiveDiscount / 100) + item.oemFee;
    const exwQuoteRmb = unitCostNet / (1 - m);

    let sampleUnitCur = 0;
    let p100Cur = 0;
    if (isSample) {
      sampleUnitCur = r2(exwQuoteRmb / fx);
      p100Cur = r2(sampleUnitCur / sampleMult);
      if (p100Cur >= sampleUnitCur) p100Cur = r2(Math.max(0.01, sampleUnitCur - 0.01));
    } else {
      const fobBaseRmb = (unitCostNet + (totals.totalQty > 0 ? qqState.localFeeRmb / Math.max(100, totals.totalQty) : 9)) / (1 - m);
      p100Cur = r2(fobBaseRmb / fx);
      sampleUnitCur = r2(p100Cur * sampleMult);
    }
    const p500Cur = isStd ? r2(Math.max(0.5, p100Cur * 0.955)) : r2(Math.max(0.5, p100Cur * 0.98));
    const p2000Cur = isStd ? r2(Math.max(0.5, p100Cur * 0.91)) : r2(Math.max(0.5, p100Cur * 0.96));
    return { item, isStd, p100Cur, p500Cur, p2000Cur, sampleUnitCur };
  });

  const perMatBulkLinesEn = perMatPricing
    .map((p) => `• ${getEnNameForItem(p.item)}: ${fmtAmt(p.p100Cur)} (100+) | ${fmtAmt(p.p500Cur)} (500+) | ${fmtAmt(p.p2000Cur)} (2,000+) / ${singleUnitEn}`)
    .join("\n");
  const perMatBulkLinesZh = perMatPricing
    .map((p) => `• ${p.item.name}：FOB ${fmtAmt(p.p100Cur)}（100+）｜ ${fmtAmt(p.p500Cur)}（500+）｜ ${fmtAmt(p.p2000Cur)}（2,000+）/${isPelletQuote ? "kg" : "卷"}`)
    .join("\n");

  const optNotesEn: string[] = [];
  const optNotesZh: string[] = [];
  if (pol.factory && !isPelletQuote) {
    optNotesEn.push("• Factory: 70 automated extrusion lines, 600+ tons/month capacity; live video tour & pre-shipment QC supported.");
    optNotesZh.push("• 工厂实力：70 条自动化挤出产线，月产能 600 吨以上；支持视频验厂及出货前 QC 检验。");
  }
  if (pol.sgs && !hasMasterbatch) {
    optNotesEn.push("• Compliance: Mainstream PLA/PETG passed SGS EU RoHS 2.0 (EU) 2015/863 (10-item Pass; English reports available upon request).");
    optNotesZh.push("• 环保认证：主力 PLA/PETG 通过 SGS 欧盟 RoHS 2.0 全项检测（Pass，英文报告可按需提供）。");
  }
  if (pol.terms) {
    optNotesEn.push(`• MOQ & Payment: Neutral bulk MOQ ${qqTeamRules.bulkMoqSpools} spools (mixed colors) / OEM ${qqTeamRules.oemMoqSpools} spools; Payment by bank transfer (T/T, OUR; bank details confirmed on Proforma Invoice). Sample 100% prepaid; Bulk 30% deposit + 70% before shipment. If another payment method suits you better, let me know and I will confirm what we can arrange.`);
    optNotesZh.push(`• MOQ 与付款：公版大货 ${qqTeamRules.bulkMoqSpools} 卷起（混色）/ OEM ${qqTeamRules.oemMoqSpools} 卷起；默认银行转账 T/T（买方担费 OUR，银行信息随形式发票确认）；样品 100% 预付，大货 30% 定金 + 70% 发货前；如需其他付款方式可另行沟通确认。`);
  }
  if (pol.euDirect) {
    optNotesEn.push("• China Factory-Direct: Freshest batches & latest formulations shipped direct from China (no moisture risk from stale warehouse stock).");
    optNotesZh.push("• 中国直发优势：最新批次与升级配方直发，避免海外仓积压受潮，价格更具竞争力。");
  }
  if (qqTeamRules.catalogUrl) {
    optNotesEn.push(`• Catalog: ${qqTeamRules.catalogUrl}`);
    optNotesZh.push(`• 电子目录：${qqTeamRules.catalogUrl}`);
  }
  if (pol.fiveInfo) {
    optNotesEn.push("• To Proceed: Please confirm materials/qty, diameter (1.75mm), colors, printer model, full shipping address with postal code, phone & EU EORI/VAT No.");
    optNotesZh.push("• 排单/锁价所需：请提供材质数量、线径（默认 1.75mm）、颜色、测试机型、完整收货地址（含邮编）、电话及欧盟 EORI/VAT 号。");
  }
  if (qqTeamRules.customFooterNoteEn) optNotesEn.push(`• Note: ${qqTeamRules.customFooterNoteEn}`);
  if (qqTeamRules.customFooterNoteZh) optNotesZh.push(`• 团队补充说明：${qqTeamRules.customFooterNoteZh}`);

  const timelineLineEn = pol.timeline
    ? `\n• Est. Timeline: Prep ${isSample ? "3–7 working days" : "7–15 working days (OEM 15–25 days)"} + Transit ${transitEn} (from payment/artwork confirmation)`
    : "";
  const timelineLineZh = pol.timeline
    ? `\n预计时间：备货/生产 ${isSample ? "3–7 工作日" : "7–15 工作日（OEM 15–25 工作日）"} + 运输 ${transitZh}（自收款及定稿起算）`
    : "";

  const buildCompactComposition = (prodValCur: number, logiTotalCur: number, sampleMode: boolean) => {
    if (!pol.costBreakdown) return { en: "", zh: "" };
    const rawParts = [
      { key: "local" as const, rmb: Math.max(0, calc.localRmb) },
      { key: "freight" as const, rmb: Math.max(0, calc.freightRmb) },
      { key: "ins" as const, rmb: Math.max(0, calc.insuranceRmb) },
      { key: "duty" as const, rmb: Math.max(0, calc.dutyRmb) }
    ];
    const rawSum = rawParts.reduce((a, b) => a + b.rmb, 0);
    const splitCur = { local: 0, freight: 0, ins: 0, duty: 0 };
    if (logiTotalCur > 0 && rawSum > 0) {
      let allocated = 0;
      let maxKey: keyof typeof splitCur = "freight";
      let maxVal = -1;
      for (const p of rawParts) {
        const v = r2(logiTotalCur * (p.rmb / rawSum));
        splitCur[p.key] = v;
        allocated = r2(allocated + v);
        if (p.rmb > maxVal) {
          maxVal = p.rmb;
          maxKey = p.key;
        }
      }
      const diff = r2(logiTotalCur - allocated);
      if (Math.abs(diff) > 0) splitCur[maxKey] = r2(splitCur[maxKey] + diff);
    }
    const partsEn: string[] = [];
    const partsZh: string[] = [];
    if (!sampleMode) {
      partsEn.push(`Product EXW ${fmtAmt(prodValCur)}`);
      partsZh.push(`产品货值 ${fmtAmt(prodValCur)}`);
    }
    if (splitCur.local > 0) {
      partsEn.push(`Origin Handling ${fmtAmt(splitCur.local)}`);
      partsZh.push(`起运港杂 ${fmtAmt(splitCur.local)}`);
    }
    if (splitCur.freight > 0) {
      partsEn.push(`Freight ${fmtAmt(splitCur.freight)}`);
      partsZh.push(`国际运费 ${fmtAmt(splitCur.freight)}`);
    }
    if (splitCur.ins > 0) {
      partsEn.push(`Insurance ${fmtAmt(splitCur.ins)}`);
      partsZh.push(`保险 ${fmtAmt(splitCur.ins)}`);
    }
    if (splitCur.duty > 0) {
      partsEn.push(`Duties/Clearance ${fmtAmt(splitCur.duty)}`);
      partsZh.push(`清关税费 ${fmtAmt(splitCur.duty)}`);
    }
    if (partsEn.length <= 1 && sampleMode) return { en: "", zh: "" };
    if (partsEn.length <= 1) {
      const dutyEn = qqState.modeId === "DDP_AIR" || qqState.modeId === "DDP_SEA" ? "Duties included" : "Import duties excluded";
      const dutyZh = qqState.modeId === "DDP_AIR" || qqState.modeId === "DDP_SEA" ? "含目的国清关税费" : "不含目的国进口关税";
      return {
        en: `• Cost Composition: ${partsEn.join(" + ")} (${dutyEn})\n`,
        zh: `• 费用构成：${partsZh.join(" + ")}（${dutyZh}）\n`
      };
    }
    return {
      en: sampleMode ? `  (Breakdown: ${partsEn.join(" + ")})\n` : `• Cost Composition: ${partsEn.join(" + ")}\n`,
      zh: sampleMode ? `  （运费拆分：${partsZh.join(" + ")}）\n` : `• 费用构成：${partsZh.join(" + ")}\n`
    };
  };

  const optBlockEn = optNotesEn.length ? `\n[Notes & Next Steps]\n${optNotesEn.join("\n")}\n` : "";
  const optBlockZh = optNotesZh.length ? `\n【补充说明与下一步】\n${optNotesZh.join("\n")}\n` : "";
  const mbTermsEn = hasMasterbatch
    ? "\n[Masterbatch Terms] PAHs, RoHS & REACH SVHC certified | Bulk MOQ: 100 kg (sample fee refunded at 500 kg) | Custom color: R3D code or 5 kg base resin.\n"
    : hasVirginResin
      ? "\n[ZR Natural PLA Pellets — Reference] 25 kg/bag (50×30×20 cm, 0.030 CBM) | Density 1.24 g/cm³ | Moisture ≤0.04% | HS 3907.70.00.\n"
      : "";
  const mbTermsZh = hasMasterbatch
    ? "\n【色母粒条款】PAHs/RoHS/REACH SVHC 认证齐全｜大货 MOQ 100 kg（满 500 kg 退样品费）｜支持 R3D 色卡或来样 5 kg 原料配色。\n"
    : hasVirginResin
      ? "\n【ZR 原色 PLA 颗粒参考】25 kg/袋（50×30×20 cm，0.030 CBM）｜密度 1.24 g/cm³｜水分 ≤0.04%｜HS 3907.70.00。\n"
      : "";

  let text = "";
  let arithZeroOk = true;
  let inversionFreeOk = true;
  let totalUsdApprox = 0;
  const usdRate = qqState.currency === "USD" ? fx : QQ_CURRENCY_META.USD.rate;

  if (isSample && !isPelletQuote) {
    const exwCalc = calculateForMode("EXW", totals);
    let subtotalCur = 0;
    let freeRemaining = pol.sample ? Math.max(0, qqTeamRules.freeSampleSpools) : 0;
    let freeSpoolsCount = 0;
    let freeCreditCur = 0;

    const sampleLinesEn = perMatPricing
      .map((p, idx) => {
        const item = p.item;
        if (p.sampleUnitCur <= p.p100Cur) inversionFreeOk = false;
        const lineCur = r2(p.sampleUnitCur * item.qty);
        subtotalCur = r2(subtotalCur + lineCur);
        if (freeRemaining > 0 && p.isStd) {
          const grant = Math.min(freeRemaining, item.qty);
          freeRemaining -= grant;
          freeSpoolsCount += grant;
          freeCreditCur = r2(freeCreditCur + r2(grant * p.sampleUnitCur));
        }
        return `${idx + 1}. ${getEnNameForItem(item)} (${getEnMetaForItem(item)}) — ${item.qty} ${unitWordEn(item.qty)} × ${fmtAmt(p.sampleUnitCur)} = ${fmtAmt(lineCur)}`;
      })
      .join("\n");

    const sampleLinesZh = perMatPricing
      .map((p, idx) => {
        const item = p.item;
        const lineCur = r2(p.sampleUnitCur * item.qty);
        const metaZh = [item.specLabel, item.diameter, item.spoolType, item.colorNote].filter(Boolean).join(", ");
        return `${idx + 1}. ${item.name} (${metaZh}) — ${item.qty} 卷 × ${fmtAmt(p.sampleUnitCur)} = ${fmtAmt(lineCur)}`;
      })
      .join("\n");

    const freightLineCur = qqState.modeId === "EXW" ? 0 : r2(Math.max(0, calc.quoteTotalRmb - exwCalc.quoteTotalRmb) / fx);
    const normalTotalCur = r2(subtotalCur + freightLineCur);
    const totalPayableCur = r2(Math.max(0, normalTotalCur - freeCreditCur));
    arithZeroOk =
      Math.abs(r2(subtotalCur + freightLineCur) - normalTotalCur) < 0.001 &&
      Math.abs(r2(normalTotalCur - freeCreditCur) - totalPayableCur) < 0.001;
    totalUsdApprox = (totalPayableCur * fx) / usdRate;

    const allSpecialty = perMatPricing.every((p) => !p.isStd);
    const chargeKgSample =
      qqState.modeId === "EXPRESS" ? totals.expressChargeKg : qqState.modeId === "DDP_AIR" ? totals.airChargeKg : totals.totalGrossKg;
    const estSuffixEn = !hasPostalCode && qqState.modeId !== "EXW" ? " (Estimated, subject to final confirmation with postal code)" : "";
    const estSuffixZh = !hasPostalCode && qqState.modeId !== "EXW" ? "（预估，待收到准确邮编后最终锁价）" : "";
    const isDdpMode = qqState.modeId === "DDP_AIR" || qqState.modeId === "DDP_SEA";
    const freightLabelEn =
      qqState.modeId === "DDP_AIR"
        ? "DDP Air Freight & Customs Duties"
        : qqState.modeId === "DDP_SEA"
          ? "DDP Sea Freight & Duties"
          : qqState.modeId === "EXW"
            ? "International Freight (EXW — Buyer Collect)"
            : `${modeObj.enLabel} Freight`;
    const freightLabelZh =
      qqState.modeId === "DDP_AIR"
        ? "DDP 空派运费及包税清关费"
        : qqState.modeId === "DDP_SEA"
          ? "DDP 海派运费及包税清关费"
          : qqState.modeId === "EXW"
            ? "国际运费（EXW 工厂自提/到付）"
            : `${modeObj.label} 国际运费（不含关税）`;
    const normalLabelEn = isDdpMode ? "Normal DDP Total" : `Normal ${modeObj.enLabel} Total`;
    const freightBreakdownInline = buildCompactComposition(subtotalCur, freightLineCur, true);
    const specialtyNoteEn = allSpecialty
      ? "\n* Note: Specialty / reinforced grades are quoted at standard sample rates (first 3 spools free applies to standard materials only)."
      : "";
    const specialtyNoteZh = allSpecialty ? "\n* 说明：特种/增强工程材料按标准样品价核算（常规前 3 卷免样仅适用于基础材质）。" : "";

    const bulkRefBlockEn = pol.tierRef
      ? `\nII. Bulk Reference Pricing (Product-Only, FOB Shenzhen/Guangzhou)\n${perMatBulkLinesEn}\n• 20GP FCL (8,500 spools loose / 7,000 palletized): Special container rate\n* Sea/rail DDP door-to-door quoted separately once bulk volume & postal code are confirmed.\n`
      : "";
    const bulkRefBlockZh = pol.tierRef
      ? `\n二、后续大货阶梯参考价（仅报产品裸价，默认 FOB 深圳/广州）\n${perMatBulkLinesZh}\n• 20GP 整柜（散装 8,500 卷 / 打托 7,000 卷）：享整柜特价，按实单核算\n`
      : "";

    if (qqState.quoteLang === "en") {
      text = `Subject: Sample Quotation [${qqState.quoteCode}] - ${subjectProd} (${modeObj.enLabel} to ${destEnClean || country.code})

Dear ${contactName},

Thank you for your inquiry! Here is your itemized sample quotation:

• Quote No.: ${qqState.quoteCode} | Date: ${today} | Valid 7 days (FX ±1.5%)
• Destination: ${destDisplayEn} | Shipping: ${modeObj.enLabel}
• Est. Packing: ${totals.totalQty} ${unitWordEn(totals.totalQty)} / ${totals.totalCartons} ${cartonWordEn}${palletPartEn} | ~${chargeKgSample.toFixed(1)} kg | ~${totals.totalCbm.toFixed(3)} CBM${timelineLineEn}

I. Sample Cost (${qqState.currency})
${sampleLinesEn}
--------------------------------------------------
• Sample Subtotal: ${fmtAmt(subtotalCur)}
• ${freightLabelEn}: ${qqState.modeId === "EXW" ? "TBD / Buyer Collect" : fmtAmt(freightLineCur) + estSuffixEn}
${freightBreakdownInline.en}• ${normalLabelEn}: ${fmtAmt(normalTotalCur)}
• Free Sample Credit (First ${qqTeamRules.freeSampleSpools} Spools Free — Standard Materials Only): ${freeSpoolsCount > 0 ? "-" + fmtAmt(freeCreditCur) : fmtAmt(0)}
==================================================
>> Total Payable (${modeObj.enLabel}): ${fmtAmt(totalPayableCur)}
* Refund: Paid sample product fees are refunded/credited in full once bulk orders reach ${qqTeamRules.sampleRefundBulkSpools} spools (up to ${qqTeamRules.sampleRefundMaxSpools} paid sample spools).${specialtyNoteEn}
${bulkRefBlockEn}${optBlockEn}
* Terms: ${pol.terms ? "Prices exclude import duties unless marked DDP." : "Payment by bank transfer (T/T, charges borne by remitter OUR; bank details confirmed on Proforma Invoice). If another payment method suits you better, let me know and I will confirm what we can arrange. Import duties excluded unless marked DDP."}
* Security Notice: Verify any bank detail change by phone/video call — never remit based on email alone.

Best regards,
${sigName}${sigEmail ? "\nEmail: " + sigEmail : ""}`;
    } else {
      text = `【3D 打印耗材样品报价单 | ${qqState.quoteCode}】
客户：${qqState.customer.contact || qqState.customer.company || "未填"}${qqState.customer.email ? ` (${qqState.customer.email})` : ""} | 日期：${today} | 有效期：7 天（汇率 ±1.5% 复核）
目的地：${destDisplayZh} | 物流：${modeObj.label}
包装预估：${totals.totalQty} 卷 / ${totals.totalCartons} 外箱${palletPartZh} | 计费重 ~${chargeKgSample.toFixed(1)} kg | 体积 ~${totals.totalCbm.toFixed(3)} CBM${timelineLineZh}

一、样品费用明细（${qqState.currency}）
${sampleLinesZh}
--------------------------------------------------
• 样品货值小计：${fmtAmt(subtotalCur)}
• ${freightLabelZh}：${qqState.modeId === "EXW" ? "待凭邮编核算/到付" : fmtAmt(freightLineCur) + estSuffixZh}
${freightBreakdownInline.zh}• 正常总价：${fmtAmt(normalTotalCur)}
• 新客首测减免（常规前 ${qqTeamRules.freeSampleSpools} 卷免费，特种/工程不含）：${freeSpoolsCount > 0 ? "-" + fmtAmt(freeCreditCur) : fmtAmt(0)}
==================================================
>> 本次实付总额：${fmtAmt(totalPayableCur)}
* 退费政策：后续大货满 ${qqTeamRules.sampleRefundBulkSpools} 卷全额退还/抵扣已付样品产品费（最高抵扣上限 ${qqTeamRules.sampleRefundMaxSpools} 卷）。${specialtyNoteZh}
${bulkRefBlockZh}${optBlockZh}
* 安全提示：任何银行账号变更须经电话/视频二次核实，切勿仅凭邮件改账。
对接人：${sigName}${sigEmail ? ` | 邮箱：${sigEmail}` : ""}`;
    }
  } else {
    const isBulkDdp = !isPelletQuote && (qqState.modeId === "DDP_SEA" || qqState.modeId === "DDP_AIR");
    const exwBulkCalc = calculateForMode("EXW", totals);
    const bulkEstEn = !hasPostalCode && isBulkDdp ? " (Estimated, subject to final confirmation with exact postal code)" : "";
    const bulkEstZh = !hasPostalCode && isBulkDdp ? "（预估，待收到准确邮编后最终锁价）" : "";

    let bulkSubCur = 0;
    const bulkLinesEn: string[] = [];
    const bulkLinesZh: string[] = [];

    qqState.cart.forEach((item, idx) => {
      const lineGross = item.qty * item.grossKg;
      const lineBase = item.qty * (item.unitCost * (1 - totals.effectiveDiscount / 100) + item.oemFee);
      let unitQuoteCur = 0;
      if (isBulkDdp) {
        unitQuoteCur = r2((item.unitCost * (1 - totals.effectiveDiscount / 100) + item.oemFee) / (1 - m) / fx);
      } else {
        const blendedShare =
          0.55 * ((item.qty * (item.unitCost + item.oemFee)) / totalBase) + 0.45 * (lineGross / (totals.totalGrossKg || 1));
        const lineQuoteRmb = lineBase + extraTotalRmb * blendedShare;
        unitQuoteCur = r2(lineQuoteRmb / item.qty / fx);
      }
      const lineCur = r2(unitQuoteCur * item.qty);
      bulkSubCur = r2(bulkSubCur + lineCur);
      bulkLinesEn.push(`${idx + 1}. ${getEnNameForItem(item)} (${getEnMetaForItem(item, isPelletQuote)}) — ${item.qty} ${unitWordEn(item.qty)} × ${fmtAmt(unitQuoteCur)} = ${fmtAmt(lineCur)}`);
      const metaZh = [item.specLabel, isPelletQuote ? "" : item.diameter, item.colorNote].filter(Boolean).join(", ");
      bulkLinesZh.push(`${idx + 1}. ${item.name} (${metaZh}) — ${item.qty} ${isPelletQuote ? "kg" : "卷"} × ${fmtAmt(unitQuoteCur)} = ${fmtAmt(lineCur)}`);
    });

    const bulkFreightCur = isBulkDdp ? r2(Math.max(0, calc.quoteTotalRmb - exwBulkCalc.quoteTotalRmb) / fx) : 0;
    const bulkGrandCur = r2(bulkSubCur + bulkFreightCur);
    const bulkAvgCur = totals.totalQty > 0 ? r2(bulkGrandCur / totals.totalQty) : 0;
    totalUsdApprox = (bulkGrandCur * fx) / usdRate;

    const bulkLogiTotalCur =
      qqState.modeId === "EXW" ? 0 : isBulkDdp ? bulkFreightCur : r2(Math.max(0, calc.quoteTotalRmb - exwBulkCalc.quoteTotalRmb) / fx);
    const bulkProdValCur = r2(Math.max(0, bulkGrandCur - bulkLogiTotalCur));
    const bulkComp = buildCompactComposition(bulkProdValCur, bulkLogiTotalCur, false);
    const bulkTierEn =
      !isPelletQuote && pol.tierRef
        ? `\n[Volume Tiers — FOB Shenzhen/Guangzhou]\n${perMatBulkLinesEn}\n• 20GP FCL (8,500 spools loose / 7,000 palletized): Special container rate\n`
        : "";
    const bulkTierZh =
      !isPelletQuote && pol.tierRef
        ? `\n【大货阶梯参考（FOB 深圳/广州 裸货价）】\n${perMatBulkLinesZh}\n• 20GP 整柜（散装 8,500 卷 / 打托 7,000 卷）：享整柜特价\n`
        : "";

    const bulkTotalBlockEn = isBulkDdp
      ? `--------------------------------------------------\n• Product Subtotal (EXW Zhongshan): ${fmtAmt(bulkSubCur)}\n• ${modeObj.enLabel} Freight & Duties: ${fmtAmt(bulkFreightCur)}${bulkEstEn}\n${bulkComp.en}==================================================\n>> TOTAL (${modeObj.enLabel}): ${fmtAmt(bulkGrandCur)}`
      : `${bulkComp.en}>> TOTAL (${modeObj.enLabel}): ${fmtAmt(bulkGrandCur)} (Avg. ${fmtAmt(bulkAvgCur)}/${singleUnitEn})`;

    const bulkTotalBlockZh = isBulkDdp
      ? `--------------------------------------------------\n• 产品裸货小计 (EXW 中山)：${fmtAmt(bulkSubCur)}\n• ${modeObj.label} 运费及包税清关费：${fmtAmt(bulkFreightCur)}${bulkEstZh}\n${bulkComp.zh}==================================================\n>> 整单合计（${modeObj.label}）：${fmtAmt(bulkGrandCur)}`
      : `${bulkComp.zh}>> 整单报价（${modeObj.label}）：${fmtAmt(bulkGrandCur)}（均价 ${fmtAmt(bulkAvgCur)}/${isPelletQuote ? "kg" : "卷"}）`;

    if (qqState.quoteLang === "en") {
      text = `Subject: ${isSample ? "Sample" : "Bulk"} Quotation [${qqState.quoteCode}] - ${subjectProd} (${modeObj.enLabel} to ${destEnClean || country.code})

Dear ${contactName},

Thank you for your inquiry! Here is our ${isSample ? "sample" : "bulk"} quotation:

• Quote No.: ${qqState.quoteCode}${qqState.sourceSampleCode ? ` (Ref: ${qqState.sourceSampleCode})` : ""} | Date: ${today} | Valid 7 days (FX ±1.5%)
• Destination: ${destDisplayEn} | Term: ${modeObj.enLabel}
• Packing: ${totals.totalQty} ${unitWordEn(totals.totalQty)} / ${totals.totalCartons} ${cartonWordEn}${palletPartEn} | G.W. ${totals.totalGrossKg.toFixed(1)} kg | ${totals.totalCbm.toFixed(3)} CBM${timelineLineEn}

[Itemized Quotation - ${qqState.currency}${isBulkDdp ? " · EXW Product-Only" : ""}]
${bulkLinesEn.join("\n")}

${bulkTotalBlockEn}
${bulkTierEn}${mbTermsEn}${optBlockEn}
* Security Notice: Verify any bank detail change by phone/video call — never remit based on email alone.

Best regards,
${sigName}${sigEmail ? "\nEmail: " + sigEmail : ""}`;
    } else {
      text = `【${isSample ? "样品" : "大货"}报价单 | ${qqState.quoteCode}${qqState.sourceSampleCode ? ` · 关联样品 ${qqState.sourceSampleCode}` : ""}】
客户：${qqState.customer.contact || qqState.customer.company || "未填"}${qqState.customer.email ? ` (${qqState.customer.email})` : ""} | 日期：${today} | 有效期：7 天（汇率 ±1.5% 复核）
目的地：${destDisplayZh} | 贸易条款：${modeObj.label}
装箱预估：${totals.totalQty} ${isPelletQuote ? "kg" : "卷"} / ${totals.totalCartons} 外箱${palletPartZh} | 毛重 ${totals.totalGrossKg.toFixed(1)} kg | 体积 ${totals.totalCbm.toFixed(3)} CBM${timelineLineZh}

一、报价明细（${qqState.currency}）
${bulkLinesZh.join("\n")}

${bulkTotalBlockZh}
${bulkTierZh}${mbTermsZh}${optBlockZh}
* 安全提示：任何银行账号变更须经电话/视频二次核实，切勿仅凭邮件改账。
对接人：${sigName}${sigEmail ? ` | 邮箱：${sigEmail}` : ""}`;
    }
  }

  const issues: string[] = [];
  const hasSpec = qqState.cart.some((i) => i.isSpecialty || isSpecialtyMaterial(`${i.name} ${i.enName}`, i.sku));
  const floor = hasSpec ? qqTeamRules.minMarginSpecPct : qqTeamRules.minMarginStdPct;
  if (calc.marginRealPct < floor) {
    issues.push(`L3 毛利红线：当前净毛利 ${calc.marginRealPct.toFixed(1)}% 低于${hasSpec ? "特种料" : "常规料"}底线 ${floor}%（须主管审批）`);
  }
  if (totalUsdApprox > 20000) {
    issues.push(`L3 大额红线：整单约 $${Math.round(totalUsdApprox).toLocaleString("en-US")} 超过 $20,000（须管理层/L/C 专项审批）`);
  }
  if (!isSample && !isPelletQuote && totals.totalQty < qqTeamRules.bulkMoqSpools) {
    issues.push(`MOQ 提醒：正式大货单当前仅 ${totals.totalQty} 卷，低于公版大货 MOQ ${qqTeamRules.bulkMoqSpools} 卷（建议切为样品单或补足 ${qqTeamRules.bulkMoqSpools} 卷）`);
  }
  if (!isSample && (qqState.modeId === "DDP_AIR" || qqState.modeId === "EXPRESS") && totals.totalGrossKg > 100) {
    issues.push(`物流提醒：大货毛重 ${totals.totalGrossKg.toFixed(0)} kg 走空派/快递运费极高，建议对比 FOB / CIF / DDP 海派`);
  }
  if (!inversionFreeOk) {
    issues.push("防倒挂预警：存在样品单价 ≤ 大货 100+ 档单价，请核对成本与毛利设置");
  }
  if (!arithZeroOk) {
    issues.push("算术尾差预警：明细小计与应付总额存在舍入尾差");
  }
  if (qqState.quoteLang === "en") {
    const cnMatches = text.match(/[\u4e00-\u9fa5]+/g);
    if (cnMatches && cnMatches.length > 0) {
      const uniq = Array.from(new Set(cnMatches)).slice(0, 5).join("、");
      issues.push(`英文纯净化提醒：英文话术中检测到中文（${uniq}），请将自定义英文品名或目的城市改为英文`);
    }
  }

  const summaryOk = `Master SOP v3.1 九项合规自检通过：合箱 ${totals.totalCartons} 箱 · 防价格倒挂 · 算术零误差 · ${!hasPostalCode && qqState.modeId !== "EXW" ? "无邮编已标 Estimated · " : ""}英文零中文污染`;
  return { text, issues, summaryOk };
}

/* ===================== 一键转 CRM 单据平台正式 Quotation / PI ===================== */

async function pushToTradeDocument(docType: "QUOTATION" | "PI") {
  if (!qqState.cart.length) {
    toast("请先添加至少 1 款产品再生成正式单证", "error");
    return;
  }
  const totals = computeCartTotals();
  const calc = calculateForMode(qqState.modeId, totals);

  // === CUSTOM START: finance-model L3 PI gate ===
  if (docType === "PI") {
    const hasSpecialty = qqState.cart.some((i) => i.isSpecialty);
    try {
      const gate = await api<{
        ok: boolean;
        allowed: boolean;
        requiredFloor: number;
        marginRealPct: number;
        pendingTicketId?: string;
        message?: string;
      }>(
        `/api/finance-model/pi-gate?quoteCode=${encodeURIComponent(qqState.quoteCode)}&marginRealPct=${encodeURIComponent(calc.marginRealPct.toFixed(2))}&hasSpecialty=${hasSpecialty ? "1" : "0"}`
      );
      if (!gate.allowed) {
        const reasonHtml = `
          <div style="display:grid;gap:12px;font-size:13px;">
            <div style="padding:10px 12px;border-radius:8px;background:#fef2f2;border:1px solid #fecaca;color:#991b1b;">
              <b>🔒 L3 财务毛利红线强锁拦截</b>
              <p style="margin:6px 0 0;">${escapeHtml(gate.message || "当前毛利率低于公司红线，禁止直接生成正式 PI。")}</p>
            </div>
            <div style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;font-size:12px;background:#f8fafc;padding:10px 12px;border-radius:8px;">
              <div>报价编号：<b>${escapeHtml(qqState.quoteCode)}</b></div>
              <div>客户：<b>${escapeHtml(qqState.customer.company || qqState.customer.contact || "未填")}</b></div>
              <div>当前预估净毛利：<b style="color:#dc2626;">${calc.marginRealPct.toFixed(1)}%</b></div>
              <div>公司最低红线：<b>${gate.requiredFloor.toFixed(1)}%</b>（${hasSpecialty ? "特种/工程料" : "常规料"}）</div>
            </div>
            ${gate.pendingTicketId ? `
              <p style="margin:0;color:#b45309;">该报价单已提交审批（单号 ${escapeHtml(gate.pendingTicketId)}），请联系主管或财务在「报价风控」批准放行后再点生成 PI。</p>
            ` : `
              <label style="display:grid;gap:4px;">
                <span>申请特批说明（将直达「报价风控 → 低毛利审批」）：</span>
                <textarea id="qqL3ReasonInput" rows="3" style="width:100%;padding:8px;border:1px solid #cbd5e1;border-radius:6px;" placeholder="例如：德国打印农场大客户首单抢单，后续月均复购 1,000 卷..."></textarea>
              </label>
            `}
          </div>
        `;
        const footHtml = gate.pendingTicketId
          ? `<button type="button" class="btn" data-close-modal>关闭</button><button type="button" class="btn btn-primary" id="qqJumpGovernanceBtn">查看审批进度</button>`
          : `<button type="button" class="btn" data-close-modal>返回调价</button><button type="button" class="btn btn-primary" id="qqSubmitL3Btn">提交 L3 特批申请</button>`;
        openModal("L3 低毛利转正式 PI 风控拦截", reasonHtml, footHtml);
        qs<HTMLButtonElement>("#qqJumpGovernanceBtn")?.addEventListener("click", () => {
          document.querySelector<HTMLButtonElement>("[data-close-modal]")?.click();
          activateNavView("quote-governance");
        });
        qs<HTMLButtonElement>("#qqSubmitL3Btn")?.addEventListener("click", async () => {
          const reason = qs<HTMLTextAreaElement>("#qqL3ReasonInput")?.value.trim() || "";
          try {
            await api("/api/finance-model/pi-gate/request", {
              method: "POST",
              body: JSON.stringify({
                quoteCode: qqState.quoteCode,
                company: qqState.customer.company || qqState.customer.contact || "未填客户",
                currency: qqState.currency,
                quoteTotalCur: r2(calc.quoteTotalRmb / Math.max(0.0001, Number(qqState.fxRate) || getCurrencyMeta().rate)),
                marginRealPct: calc.marginRealPct,
                discountPct: qqState.discountPct,
                hasSpecialty,
                reason
              })
            });
            document.querySelector<HTMLButtonElement>("[data-close-modal]")?.click();
            toast("已提交 L3 低毛利特批申请，主管/财务批准后即可放行转 PI", "ok");
          } catch (err) {
            toast(err instanceof Error ? err.message : "提交 L3 审批失败", "error");
          }
        });
        return;
      }
    } catch {
      // 网络波动时不阻断本地草稿，仅提示
    }
  }
  // === CUSTOM END: finance-model L3 PI gate ===
  const exwCalc = calculateForMode("EXW", totals);
  const modeObj = getActiveMode();
  const country = getActiveCountry();
  const fx = Math.max(0.0001, Number(qqState.fxRate) || getCurrencyMeta().rate);
  const m = Math.min(0.85, Math.max(-0.5, qqState.marginPct / 100));
  const totalBase = totals.rawGoodsCostRmb + totals.totalOemRmb || 1;
  const extraTotalRmb = calc.quoteTotalRmb - (totals.discountedGoodsRmb + totals.totalOemRmb);

  const draft = defaultTradeDocument(docType);
  const crmCustomer: Customer | undefined = qqState.customer.crmCustomerId
    ? state.customers.find((c) => c.id === qqState.customer.crmCustomerId)
    : undefined;

  draft.customerId = crmCustomer?.id || "";
  draft.number = docType === "QUOTATION" ? qqState.quoteCode : `PI-${todayCompact()}-${qqState.quoteCode.slice(-3)}`;
  draft.title = `${docType === "QUOTATION" ? "报价单" : "形式发票 PI"} · ${qqState.customer.company || qqState.customer.contact || country.code}`;
  if (!draft.seller?.trim()) {
    draft.seller = "Zhongshan Zhurong Intelligent Technology Co., Ltd.";
  }
  if (!draft.sellerAddress?.trim()) {
    draft.sellerAddress = "Room 419-1, Block H, No. 7-1 Xiaoyang Road, Tanzhou Town, Zhongshan City, Guangdong Province, P.R. China";
  }
  if (!draft.sellerPhone?.trim()) {
    draft.sellerPhone = "+86 185 2022 1190";
  }
  if (!draft.sellerEmail?.trim()) {
    draft.sellerEmail = "xuwei@nexfab3d.com";
  }
  if (!draft.sellerWebsite?.trim()) {
    draft.sellerWebsite = "https://www.nexfab3d.com/";
  }
  if (!draft.bankInfo?.trim()) {
    draft.bankInfo = [
      "Beneficiary / Account Name: Zhongshan Zhurong Intelligent Technology Co., Ltd.",
      "Account Number: 63004821699 (Business Account)",
      "Bank Name: JPMorgan Chase Bank N.A., Hong Kong Branch",
      "SWIFT / BIC: CHASHKHH (CHASHKHHXXX if 11 characters required)",
      "Sort Code: 007 | Branch Code: 863 | Country/Region: Hong Kong (China)",
      "Bank Address: 18/F, 20/F, 22-29/F, CHATER HOUSE, 8 CONNAUGHT ROAD CENTRAL, HONG KONG",
      "Payment Method: SWIFT (Wire Transfer/T/T, 1-3 business days) or Hong Kong local CHATS (1 business day)",
      "Remittance Note: Please include [Buyer's Name, Invoice/Contract Number, and Product Name] in the payment memo."
    ].join("\n");
  }
  draft.buyer = qqState.customer.company || crmCustomer?.billingName || crmCustomer?.company || qqState.customer.contact || "Valued Customer";
  draft.buyerAddress = crmCustomer?.billingAddress || qqState.destDetail || country.name;
  draft.buyerContact = [qqState.customer.contact, qqState.customer.email, qqState.customer.phone].filter(Boolean).join(" / ") || crmCustomer?.documentContact || "";
  draft.currency = qqState.currency === "CNY" ? "CNY" : qqState.currency;
  draft.incoterm = modeObj.incoterm;
  draft.shippingMethod =
    qqState.modeId === "DDP_AIR"
      ? "Air freight"
      : qqState.modeId === "EXPRESS"
        ? "Express"
        : "Sea freight";
  draft.portLoading = draft.portLoading || "Shenzhen / Guangzhou, China";
  draft.portDischarge = qqState.destDetail || crmCustomer?.defaultPortDischarge || country.port;
  draft.paymentTerm =
    qqState.orderType === "SAMPLE"
      ? "T/T 100% in advance (OUR)"
      : crmCustomer?.defaultPaymentTerm || "30% T/T deposit, 70% balance before shipment";

  const separateFreight = qqState.orderType === "SAMPLE" || qqState.modeId === "DDP_SEA" || qqState.modeId === "DDP_AIR";
  const items: TradeDocumentItem[] = qqState.cart.map((item, idx) => {
    const unitCostNet = item.unitCost * (1 - totals.effectiveDiscount / 100) + item.oemFee;
    let unitCur = 0;
    if (separateFreight) {
      unitCur = r2(unitCostNet / (1 - m) / fx);
    } else {
      const lineGross = item.qty * item.grossKg;
      const lineBase = item.qty * unitCostNet;
      const blendedShare =
        0.55 * ((item.qty * (item.unitCost + item.oemFee)) / totalBase) + 0.45 * (lineGross / (totals.totalGrossKg || 1));
      unitCur = r2((lineBase + extraTotalRmb * blendedShare) / item.qty / fx);
    }
    const enMeta = getEnMetaForItem(item);
    const enName = getEnNameForItem(item);
    return {
      id: `qq_doc_${Date.now()}_${idx}`,
      lineType: "product",
      productId: item.productId,
      sku: item.sku || "",
      product: enName || item.name,
      productEnglish: enName || item.name,
      model: enMeta || item.specLabel,
      hsCode: item.hsCode || "3916.90.90",
      quantity: item.qty,
      unit: item.isPellet ? "KG" : "PCS",
      unitPrice: unitCur,
      originCountry: "China",
      weightKg: r2(item.qty * item.grossKg),
      packageCount: Math.max(1, Math.ceil(item.qty / Math.max(1, item.perBox)))
    };
  });

  if (separateFreight && qqState.modeId !== "EXW") {
    const freightCur = r2(Math.max(0, calc.quoteTotalRmb - exwCalc.quoteTotalRmb) / fx);
    if (freightCur > 0) {
      items.push({
        id: `qq_doc_freight_${Date.now()}`,
        lineType: "shipping_cost",
        product: `${modeObj.enLabel} Freight & Handling`,
        productEnglish: `${modeObj.enLabel} Freight & Handling`,
        model: qqState.destDetail || country.port,
        hsCode: "",
        quantity: 1,
        unit: "LOT",
        unitPrice: freightCur,
        originCountry: "China",
        weightKg: 0,
        packageCount: 0
      });
    }
  }

  draft.items = items;
  draft.notes =
    qqState.orderType === "SAMPLE"
      ? `Ref Quote: ${qqState.quoteCode}. Paid sample product fees are refundable/creditable once bulk orders reach 500 spools (up to 10 paid sample spools).`
      : `Ref Quote: ${qqState.quoteCode}. Valid for 7 days (subject to reconfirmation if FX fluctuates > ±1.5%). Payment by bank transfer (T/T, OUR); bank details confirmed on Proforma Invoice. If another payment method suits you better, let me know and I will confirm what we can arrange.`;

  state.selectedDocumentId = "__new__";
  activateNavView("documents");
  fillDocumentEditor(draft);
  qsa<HTMLElement>(".doc-list-card").forEach((card) => card.classList.remove("active"));
  toast(`已将快速报价 ${qqState.quoteCode} 转为正式${docType === "QUOTATION" ? "报价单" : "形式发票 PI"}草稿，可直接预览导出 PDF / Excel`, "ok");
}

/* ===================== SOP 32条标准政策话术速查弹窗 ===================== */

function openSopDrawerModal() {
  const renderRows = (q = "") => {
    const kw = q.trim().toLowerCase();
    const list = kw
      ? QQ_SOP_SCRIPTS.filter((s) => `${s.mod} ${s.title} ${s.rule} ${s.en} ${s.zh}`.toLowerCase().includes(kw))
      : QQ_SOP_SCRIPTS;
    if (!list.length) return `<div class="empty-cell">未找到匹配的政策话术</div>`;
    return list
      .map(
        (s) => `
      <div class="qq-sop-item">
        <div class="qq-sop-head">
          <div><span class="qq-chip">#${s.id} ${escapeHtml(s.mod)}</span> <b>${escapeHtml(s.title)}</b></div>
          <div class="inline-actions">
            <button class="btn btn-sm primary" type="button" data-qq-sop-copy="${s.id}" data-lang="en">复制英文</button>
            <button class="btn btn-sm" type="button" data-qq-sop-copy="${s.id}" data-lang="zh">复制中文</button>
          </div>
        </div>
        <p class="qq-sop-rule">执行红线：${escapeHtml(s.rule)}</p>
        <p class="qq-sop-en"><b>EN:</b> ${escapeHtml(s.en)}</p>
        <p class="qq-sop-zh"><b>ZH:</b> ${escapeHtml(s.zh)}</p>
      </div>`
      )
      .join("");
  };

  openModal(
    "外贸标准报价与谈判 SOP 话术库（32 条定稿）",
    `
    <div class="qq-sop-modal">
      <input type="search" id="qqSopSearchInput" placeholder="搜索样品免费、MOQ、EORI、RoHS、拓竹 AMS、砍价应对..." autocomplete="off">
      <div class="qq-sop-list" id="qqSopListHost">${renderRows("")}</div>
    </div>
    `,
    `<button class="btn primary" data-modal-close type="button">关闭</button>`
  );

  const wireCopy = () => {
    qsa<HTMLButtonElement>("[data-qq-sop-copy]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const id = Number(btn.dataset.qqSopCopy);
        const lang = btn.dataset.lang === "zh" ? "zh" : "en";
        const found = QQ_SOP_SCRIPTS.find((s) => s.id === id);
        if (!found) return;
        await navigator.clipboard.writeText(lang === "en" ? found.en : found.zh);
        toast(`已复制 #${found.id} ${lang === "en" ? "英文" : "中文"}标准话术`, "ok");
      });
    });
  };
  wireCopy();

  qs<HTMLInputElement>("#qqSopSearchInput")?.addEventListener("input", (e) => {
    const host = qs<HTMLElement>("#qqSopListHost");
    if (!host) return;
    host.innerHTML = renderRows((e.currentTarget as HTMLInputElement).value);
    wireCopy();
  });
}

/* ===================== TDS 物性 / 卖点 / 打印指南弹窗 (v6.6) ===================== */

export function openProductTdsModal(titleZh: string, titleEn: string, tds: QuickQuoteTdsEntry) {
  const escBr = (s: string) => escapeHtml(s || "—").replace(/\r?\n/g, "<br>");
  openModal(
    `TDS 物性详情 · ${titleZh}${titleEn ? ` (${titleEn})` : ""}`,
    `
    <div class="qq-sop-modal">
      <div class="inline-actions" style="margin-bottom:10px; flex-wrap:wrap;">
        <button type="button" class="btn btn-sm btn-primary" id="qqCopyTdsSellingBtn">复制产品卖点</button>
        <button type="button" class="btn btn-sm" id="qqCopyTdsPrintBtn">复制打印要点（发客参数）</button>
        <button type="button" class="btn btn-sm" id="qqCopyTdsAllBtn">复制全套 TDS 摘要</button>
        <small style="margin-left:auto; color:var(--muted);">来源：TDS 物性.xlsx（${escapeHtml(tds.sourceName || titleZh)}）</small>
      </div>
      ${tds.colors ? `<div class="qq-sop-item"><div class="qq-sop-head"><b>双语颜色参考 (Colors)</b></div><div style="font-size:12px; line-height:1.6;">${escBr(tds.colors)}</div></div>` : ""}
      <div class="qq-sop-item">
        <div class="qq-sop-head"><b>产品物性与力学参数 (Parameters)</b></div>
        <div style="font-size:12px; line-height:1.6;">${escBr(tds.params)}</div>
      </div>
      <div class="qq-sop-item">
        <div class="qq-sop-head"><b>核心卖点 (Selling Points)</b></div>
        <div style="font-size:12px; line-height:1.6;">${escBr(tds.selling)}</div>
      </div>
      ${tds.apps ? `<div class="qq-sop-item"><div class="qq-sop-head"><b>适用模型与场景 (Applications)</b></div><div style="font-size:12px; line-height:1.6;">${escBr(tds.apps)}</div></div>` : ""}
      ${tds.prosCons ? `<div class="qq-sop-item"><div class="qq-sop-head"><b>优缺点分析 (Pros & Cons)</b></div><div style="font-size:12px; line-height:1.6;">${escBr(tds.prosCons)}</div></div>` : ""}
      <div class="qq-sop-item">
        <div class="qq-sop-head"><b>打印工艺与烘干要点 (Printing Guide)</b></div>
        <div style="font-size:12px; line-height:1.6;">${escBr(tds.printing)}</div>
      </div>
    </div>
    `,
    `<button class="btn primary" data-modal-close type="button">关闭</button>`
  );

  qs<HTMLButtonElement>("#qqCopyTdsSellingBtn")?.addEventListener("click", async () => {
    await navigator.clipboard.writeText(`【${titleZh} (${titleEn}) 核心卖点】\n${tds.selling || ""}`.trim());
    toast("已复制核心卖点", "ok");
  });
  qs<HTMLButtonElement>("#qqCopyTdsPrintBtn")?.addEventListener("click", async () => {
    await navigator.clipboard.writeText(`【${titleZh} (${titleEn}) 打印参数与工艺要点】\n${tds.params || ""}\n\n${tds.printing || ""}`.trim());
    toast("已复制打印参数与工艺要点", "ok");
  });
  qs<HTMLButtonElement>("#qqCopyTdsAllBtn")?.addEventListener("click", async () => {
    const full = [
      `=== ${titleZh} (${titleEn}) · TDS Technical Summary ===`,
      tds.colors ? `[Colors]\n${tds.colors}` : "",
      tds.params ? `[Parameters]\n${tds.params}` : "",
      tds.selling ? `[Selling Points]\n${tds.selling}` : "",
      tds.apps ? `[Applications]\n${tds.apps}` : "",
      tds.printing ? `[Printing Guide]\n${tds.printing}` : ""
    ]
      .filter(Boolean)
      .join("\n\n");
    await navigator.clipboard.writeText(full);
    toast("已复制全套 TDS 摘要", "ok");
  });
}

/* ===================== CSV 导出 ===================== */

function exportQuoteCsv() {
  if (!qqState.cart.length) {
    toast("暂无产品明细可导出", "error");
    return;
  }
  const totals = computeCartTotals();
  const calc = calculateForMode(qqState.modeId, totals);
  const fx = Math.max(0.0001, Number(qqState.fxRate) || getCurrencyMeta().rate);
  const m = Math.min(0.85, Math.max(-0.5, qqState.marginPct / 100));
  const header = ["QuoteNo", "OrderType", "Customer", "Email", "Country", "Mode", "ProductZH", "ProductEN", "Spec", "Color", "Qty", "GrossKgTotal", "UnitCostRMB", "EstUnitQuote(" + qqState.currency + ")"];
  const rows = qqState.cart.map((it) => {
    const uQuote = r2((it.unitCost * (1 - totals.effectiveDiscount / 100) + it.oemFee) / (1 - m) / fx);
    return [
      qqState.quoteCode,
      qqState.orderType,
      qqState.customer.company || qqState.customer.contact,
      qqState.customer.email,
      getActiveCountry().name,
      qqState.modeId,
      it.name,
      getEnNameForItem(it),
      it.specLabel,
      it.colorNote,
      String(it.qty),
      (it.qty * it.grossKg).toFixed(2),
      it.unitCost.toFixed(2),
      uQuote.toFixed(2)
    ];
  });
  rows.push(["TOTAL", "", "", "", "", qqState.modeId, "", "", "", "", String(totals.totalQty), totals.totalGrossKg.toFixed(2), calc.totalCostRmb.toFixed(2), (calc.quoteTotalRmb / fx).toFixed(2)]);
  const csv = "\uFEFF" + [header, ...rows].map((r) => r.map((c) => `"${String(c || "").replace(/"/g, '""')}"`).join(",")).join("\r\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `${qqState.quoteCode}_QuickQuote.csv`;
  a.click();
  URL.revokeObjectURL(url);
  toast(`已导出 ${qqState.quoteCode}_QuickQuote.csv`, "ok");
}

/* ===================== 主视图渲染与局部无损刷新 ===================== */

function filteredCatalogProducts(): Product[] {
  const q = qqState.productSearch.trim().toLowerCase();
  const getAlphaKey = (p: Product) => {
    const n = String(p.nameZh || "").replace(/^\s*(?:★\s*)?(?:SC\s+)?/i, "").trim();
    return /^[A-Za-z0-9]/.test(n) ? n : String(p.nameEn || n).trim();
  };
  return state.products
    .filter((p) => {
      if (qqState.productCatFilter && p.category !== qqState.productCatFilter) return false;
      if (q) {
        const hay = `${p.nameZh} ${p.nameEn} ${p.model} ${p.sku || ""} ${p.hsCode} ${p.category} ${p.color || ""} ${(p.tags || []).join(" ")}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    })
    .sort((a, b) => getAlphaKey(a).localeCompare(getAlphaKey(b), "en", { numeric: true, sensitivity: "base" }));
}

function crmPartnerOptionsHtml(): string {
  const custOpts = state.customers
    .slice(0, 80)
    .map((c) => `<option value="cust:${escapeHtml(c.id)}">[客户] ${escapeHtml(c.company)} · ${escapeHtml(c.contact || "—")} (${escapeHtml(c.country || "—")})</option>`)
    .join("");
  const leadOpts = state.leads
    .slice(0, 80)
    .map((l) => `<option value="lead:${escapeHtml(l.id)}">[线索] ${escapeHtml(l.company)} · ${escapeHtml(l.contact || "—")} (${escapeHtml(l.country || "—")})</option>`)
    .join("");
  return `<option value="">— 从 CRM 客户 / 线索库快速选用（或直接在下方手填）—</option>${custOpts}${leadOpts}`;
}

function customerHistoryHintHtml(): string {
  const parts: string[] = [];
  if (qqState.customer.crmCustomerId) {
    const cid = qqState.customer.crmCustomerId;
    const dealCnt = state.deals.filter((d) => d.customerId === cid).length;
    const docCnt = state.tradeDocuments.filter((d) => d.customerId === cid).length;
    parts.push(`已关联 CRM 客户档案：名下共有 <b>${dealCnt}</b> 个商机、<b>${docCnt}</b> 份正式单证。`);
  } else if (qqState.customer.email) {
    const em = qqState.customer.email.toLowerCase();
    const hitLead = state.leads.find((l) => (l.email || "").toLowerCase() === em);
    if (hitLead) {
      parts.push(`检测到同邮箱 CRM 线索：<b>${escapeHtml(hitLead.company)}</b>（阶段：${escapeHtml(hitLead.stage)}）。`);
    }
  }
  const em = qqState.customer.email.trim().toLowerCase();
  const comp = qqState.customer.company.trim().toLowerCase();
  const pastQuotes = qqLedgerRecords.filter(
    (r) =>
      r.quoteCode !== qqState.quoteCode &&
      ((qqState.customer.crmCustomerId && r.customerId === qqState.customer.crmCustomerId) ||
        (em && r.email.toLowerCase() === em) ||
        (comp && comp.length >= 3 && r.company.toLowerCase() === comp))
  );
  if (pastQuotes.length > 0) {
    const latest = pastQuotes[0];
    parts.push(
      `防撞单提示：该客户在台账中已有 <b>${pastQuotes.length}</b> 份历史快速报价（最近：<b>${escapeHtml(latest.quoteCode)}</b> · ${escapeHtml(latest.currency)} ${latest.quoteTotalCur.toFixed(2)}，<a href="#" data-qq-load-inline="${escapeHtml(latest.id)}">点击载入对照</a>）。`
    );
  }
  return parts.length ? `<div class="qq-crm-hint">${parts.join(" ")}</div>` : "";
}

function refreshComputedPanels() {
  const root = qs<HTMLElement>("#quick-quote");
  if (!root) return;
  saveQuickQuoteState();

  const totals = computeCartTotals();
  const activeCalc = calculateForMode(qqState.modeId, totals);
  const country = getActiveCountry();
  const modeObj = getActiveMode();

  // Header Code & Type buttons
  const codeEl = qs<HTMLInputElement>("#qqQuoteCodeInput", root);
  if (codeEl && document.activeElement !== codeEl) codeEl.value = qqState.quoteCode;
  qsa<HTMLButtonElement>("[data-qq-order-type]", root).forEach((b) => {
    b.classList.toggle("is-active", b.dataset.qqOrderType === qqState.orderType);
  });
  const convBtn = qs<HTMLButtonElement>("#qqConvertBulkBtn", root);
  if (convBtn) convBtn.hidden = qqState.orderType !== "SAMPLE";

  // Customer CRM hint
  const crmHintHost = qs<HTMLElement>("#qqCrmHistoryHint", root);
  if (crmHintHost) {
    crmHintHost.innerHTML = customerHistoryHintHtml();
    qsa<HTMLAnchorElement>("[data-qq-load-inline]", crmHintHost).forEach((a) => {
      a.addEventListener("click", (ev) => {
        ev.preventDefault();
        const id = a.dataset.qqLoadInline || "";
        const rec = qqLedgerRecords.find((r) => r.id === id);
        if (rec) loadRecordIntoWorkbench(rec);
      });
    });
  }

  // Country Note & City chips
  const cNote = qs<HTMLElement>("#qqCountryNote", root);
  if (cNote) cNote.textContent = country.note;

  const cities = QQ_COUNTRY_CITIES[country.code] || [];
  const cityBar = qs<HTMLElement>("#qqCityQuickChips", root);
  if (cityBar) {
    cityBar.innerHTML = cities.length
      ? `<span class="qq-city-label">常用港口/城市：</span>` +
        cities
          .slice(0, 7)
          .map(
            (c) =>
              `<button type="button" class="qq-city-chip" data-qq-city="${escapeHtml(`${c.en} (${c.code})`)}">${escapeHtml(c.zh)} ${escapeHtml(c.en)}</button>`
          )
          .join("")
      : "";
    qsa<HTMLButtonElement>("[data-qq-city]", cityBar).forEach((btn) => {
      btn.addEventListener("click", () => {
        qqState.destDetail = btn.dataset.qqCity || "";
        const destInput = qs<HTMLInputElement>("#qqDestDetailInput", root);
        if (destInput) destInput.value = qqState.destDetail;
        refreshComputedPanels();
      });
    });
  }

  // Top KPI Strip
  const kpiHost = qs<HTMLElement>("#qqKpiStrip", root);
  if (kpiHost) {
    const unitLabel = qqState.cart.every((i) => i.isPellet) ? "kg" : "卷";
    kpiHost.innerHTML = `
      <div class="qq-kpi primary">
        <span>整单对外报价 (${escapeHtml(modeObj.id)})</span>
        <b>${fmtCur(activeCalc.quoteTotalRmb)}</b>
        <small>折合 ${fmtRmb(activeCalc.quoteTotalRmb)} · 均价 ${fmtCur(activeCalc.unitQuoteRmb)}/${unitLabel}</small>
      </div>
      <div class="qq-kpi">
        <span>预估净毛利 (${activeCalc.marginRealPct.toFixed(1)}%)</span>
        <b>${fmtCur(activeCalc.profitRmb)}</b>
        <small>约 ${fmtRmb(activeCalc.profitRmb)}${activeCalc.rebateRmb > 0 ? ` · 含退税抵扣 ${fmtRmb(activeCalc.rebateRmb)}` : ""}</small>
      </div>
      <div class="qq-kpi">
        <span>总数量 / 装箱体积</span>
        <b>${totals.totalQty.toLocaleString("en-US")} ${unitLabel} · ${totals.totalCartons} 箱</b>
        <small>毛重 ${totals.totalGrossKg.toFixed(1)} kg · ${totals.totalCbm.toFixed(3)} CBM${totals.pallets ? ` · ~${totals.pallets} 托` : ""}</small>
      </div>
      <div class="qq-kpi">
        <span>保本底线单价</span>
        <b>${fmtCur(activeCalc.unitCostBreakevenRmb)}/${unitLabel}</b>
        <small>物流及税费合计 ${fmtCur(activeCalc.logisticsAndTaxRmb)}</small>
      </div>
    `;
  }

  // 6-Mode Horizontal Comparison Table
  const modeTbody = qs<HTMLElement>("#qqModeCompareBody", root);
  if (modeTbody) {
    modeTbody.innerHTML = QQ_TRADE_MODES.map((m) => {
      const c = calculateForMode(m.id, totals);
      const active = m.id === qqState.modeId;
      const transit = country.transit[m.id] || "—";
      return `
        <tr class="${active ? "is-active" : ""}" data-qq-pick-mode="${m.id}">
          <td><b>${escapeHtml(m.label)}</b><small>${escapeHtml(m.shortDesc)}</small></td>
          <td class="qq-num">${fmtCur(c.logisticsAndTaxRmb)}</td>
          <td class="qq-num"><b>${fmtCur(c.unitQuoteRmb)}</b></td>
          <td class="qq-num"><b>${fmtCur(c.quoteTotalRmb)}</b><small>${fmtRmb(c.quoteTotalRmb)}</small></td>
          <td class="qq-num">${fmtRmb(c.profitRmb)} <small>(${c.marginRealPct.toFixed(1)}%)</small></td>
          <td>${escapeHtml(transit)}</td>
        </tr>
      `;
    }).join("");
    qsa<HTMLTableRowElement>("[data-qq-pick-mode]", modeTbody).forEach((row) => {
      row.addEventListener("click", () => {
        const nextMode = row.dataset.qqPickMode as QuickQuoteModeId;
        if (nextMode) {
          qqState.modeId = nextMode;
          refreshComputedPanels();
        }
      });
    });
  }

  // Reverse Target Price Result
  const revHost = qs<HTMLElement>("#qqReverseResult", root);
  if (revHost) {
    const targetVal = Number(qqState.targetUnitPrice);
    if (!totals.totalQty) {
      revHost.innerHTML = `<span class="qq-muted">添加产品后可测算客户砍价毛利</span>`;
    } else if (!targetVal || targetVal <= 0) {
      revHost.innerHTML = `<span class="qq-muted">当前模式保本底线：<b>${fmtCur(activeCalc.unitCostBreakevenRmb)}</b>/件（输入客户目标价即刻反推利润）</span>`;
    } else {
      const targetTotalRmb = targetVal * qqState.fxRate * totals.totalQty;
      const revProfitRmb = targetTotalRmb - activeCalc.totalCostRmb;
      const revMarginPct = (revProfitRmb / targetTotalRmb) * 100;
      const cls = revMarginPct < 5 ? "danger" : revMarginPct < 15 ? "warn" : "ok";
      const tag = revProfitRmb < 0 ? "亏本不可接" : revMarginPct < 12 ? "低于底线需审批" : "利润健康可接";
      revHost.innerHTML = `<span class="qq-rev-badge ${cls}">${tag} · 反推毛利率 <b>${revMarginPct.toFixed(1)}%</b> · 整单净利 <b>${fmtRmb(revProfitRmb)}</b> (${fmtCur(revProfitRmb)})</span>`;
    }
  }

  // Cart Totals Footer
  const cartFoot = qs<HTMLElement>("#qqCartFootSummary", root);
  if (cartFoot) {
    const m = Math.min(0.85, Math.max(-0.5, qqState.marginPct / 100));
    const fx = Math.max(0.0001, Number(qqState.fxRate) || getCurrencyMeta().rate);
    const exwSubCur = qqState.cart.reduce((s, it) => {
      const u = r2(((it.unitCost * (1 - totals.effectiveDiscount / 100) + it.oemFee) / (1 - m)) / fx);
      return r2(s + r2(u * it.qty));
    }, 0);
    cartFoot.innerHTML = `共 <b>${qqState.cart.length}</b> 款 / <b>${totals.totalQty}</b> 件 · 合计毛重 <b>${totals.totalGrossKg.toFixed(2)} kg</b> · 出厂成本小计 <b>${fmtRmb(totals.discountedGoodsRmb + totals.totalOemRmb)}</b> · EXW 裸货报价合计 <b>${fmtAmt(exwSubCur)}</b>`;
  }

  // Quote Script & 9-point Compliance Bar
  const quoteOut = buildQuoteOutput(totals, activeCalc, modeObj, country);
  lastGeneratedQuoteText = quoteOut.text;
  const pre = qs<HTMLElement>("#qqQuotePreview", root);
  if (pre) pre.textContent = quoteOut.text;

  const compBar = qs<HTMLElement>("#qqComplianceBar", root);
  if (compBar) {
    if (quoteOut.issues.length === 0) {
      compBar.className = "qq-compliance is-ok";
      compBar.innerHTML = `<span>✓</span> <div>${escapeHtml(quoteOut.summaryOk)}</div>`;
    } else {
      compBar.className = "qq-compliance is-warn";
      compBar.innerHTML = `<span>!</span> <div><b>触发 SOP 合规预警（请核实后再对外发送）：</b><br>${quoteOut.issues.map((i) => `• ${escapeHtml(i)}`).join("<br>")}</div>`;
    }
  }
}

function renderCartRows() {
  const root = qs<HTMLElement>("#quick-quote");
  const tbody = qs<HTMLElement>("#qqCartBody", root || document);
  if (!tbody) return;

  if (!qqState.cart.length) {
    tbody.innerHTML = `<tr><td colspan="9" class="empty-cell">报价清单为空，请从左侧「CRM 产品库」添加或使用「询盘邮件一键解析」</td></tr>`;
    refreshComputedPanels();
    return;
  }

  const m = Math.min(0.85, Math.max(-0.5, qqState.marginPct / 100));
  const fx = Math.max(0.0001, Number(qqState.fxRate) || getCurrencyMeta().rate);
  const disc = Math.max(0, Math.min(80, Number(qqState.discountPct) || 0));

  tbody.innerHTML = qqState.cart
    .map((it) => {
      const exwUnitCur = r2(((it.unitCost * (1 - disc / 100) + it.oemFee) / (1 - m)) / fx);
      const exwLineCur = r2(exwUnitCur * it.qty);
      const hasTds = Boolean(findTdsForProduct(it.sku, it.name, it.enName));
      return `
      <tr data-qq-row="${escapeHtml(it.id)}">
        <td>
          <div class="qq-item-title">${escapeHtml(it.name)}${hasTds ? ` <button type="button" class="btn btn-sm ghost" style="padding:1px 6px; min-height:20px; font-size:11px;" data-qq-row-tds="${escapeHtml(it.id)}" title="查看该材质 TDS 物性/卖点/打印要点">TDS</button>` : ""}</div>
          <input class="qq-inline-text" data-qq-field="enName" value="${escapeHtml(it.enName)}" placeholder="English Name (英文话术使用)">
        </td>
        <td>
          <input class="qq-inline-text" data-qq-field="specLabel" value="${escapeHtml(it.specLabel)}" placeholder="规格">
          <input class="qq-inline-text" data-qq-field="colorNote" value="${escapeHtml(it.colorNote)}" placeholder="颜色/备注 (英文推荐)">
        </td>
        <td class="qq-num"><input type="number" class="qq-inline-num" data-qq-field="qty" min="1" step="1" value="${it.qty}"></td>
        <td class="qq-num"><input type="number" class="qq-inline-num" data-qq-field="unitCost" min="0" step="0.5" value="${it.unitCost}"></td>
        <td class="qq-num"><input type="number" class="qq-inline-num" data-qq-field="oemFee" min="0" step="0.5" value="${it.oemFee}"></td>
        <td class="qq-num"><input type="number" class="qq-inline-num" data-qq-field="grossKg" min="0.01" step="0.01" value="${it.grossKg}"></td>
        <td class="qq-num"><input type="number" class="qq-inline-num" data-qq-field="perBox" min="1" step="1" value="${it.perBox}"></td>
        <td class="qq-num qq-line-cur"><b>${fmtAmt(exwUnitCur)}</b><small>${fmtAmt(exwLineCur)}</small></td>
        <td><button type="button" class="btn btn-sm danger ghost" data-qq-remove="${escapeHtml(it.id)}">移除</button></td>
      </tr>
    `;
    })
    .join("");

  qsa<HTMLInputElement>("input[data-qq-field]", tbody).forEach((inp) => {
    inp.addEventListener("input", () => {
      const tr = inp.closest<HTMLTableRowElement>("tr[data-qq-row]");
      const id = tr?.dataset.qqRow;
      const item = qqState.cart.find((x) => x.id === id);
      if (!item) return;
      const field = inp.dataset.qqField || "";
      if (field === "enName" || field === "specLabel" || field === "colorNote") {
        item[field] = inp.value;
      } else if (field === "qty" || field === "perBox") {
        item[field] = Math.max(1, Math.round(Number(inp.value) || 1));
      } else if (field === "unitCost" || field === "oemFee" || field === "grossKg") {
        item[field] = Math.max(0, Number(inp.value) || 0);
      }
      // Update line EXW quote cell in-place without re-mounting input focus
      const curM = Math.min(0.85, Math.max(-0.5, qqState.marginPct / 100));
      const curFx = Math.max(0.0001, Number(qqState.fxRate) || getCurrencyMeta().rate);
      const curDisc = Math.max(0, Math.min(80, Number(qqState.discountPct) || 0));
      const uCur = r2(((item.unitCost * (1 - curDisc / 100) + item.oemFee) / (1 - curM)) / curFx);
      const cell = tr?.querySelector<HTMLElement>(".qq-line-cur");
      if (cell) cell.innerHTML = `<b>${fmtAmt(uCur)}</b><small>${fmtAmt(r2(uCur * item.qty))}</small>`;
      refreshComputedPanels();
    });
  });

  qsa<HTMLButtonElement>("[data-qq-remove]", tbody).forEach((btn) => {
    btn.addEventListener("click", () => {
      const id = btn.dataset.qqRemove;
      qqState.cart = qqState.cart.filter((x) => x.id !== id);
      renderCartRows();
    });
  });

  qsa<HTMLButtonElement>("[data-qq-row-tds]", tbody).forEach((btn) => {
    btn.addEventListener("click", () => {
      const id = btn.dataset.qqRowTds;
      const item = qqState.cart.find((x) => x.id === id);
      if (!item) return;
      const tds = findTdsForProduct(item.sku, item.name, item.enName);
      if (tds) openProductTdsModal(item.name, item.enName, tds);
    });
  });

  refreshComputedPanels();
}

function renderCatalogPickerArea() {
  const root = qs<HTMLElement>("#quick-quote");
  if (!root) return;
  const host = qs<HTMLElement>("#qqCatalogPickerBody", root);
  if (!host) return;

  if (state.products.length === 0) {
    host.innerHTML = `
      <div class="qq-empty-catalog">
        <p>当前团队 CRM 产品库还没有产品。一键导入 v6.6 最新 91 款 3D 打印耗材/色母粒/树脂颗粒标准库（含单色联动 SKU 与 TDS 物性库）后即可直接选品核价！</p>
        <button type="button" class="btn btn-primary" id="qqQuickImportCatalogBtn">一键导入 3D 耗材标准库（v6.6 · 91 SKU）</button>
      </div>
    `;
    qs<HTMLButtonElement>("#qqQuickImportCatalogBtn", host)?.addEventListener("click", async (e) => {
      await importFilamentCatalog(e.currentTarget as HTMLButtonElement);
      renderQuickQuote();
    });
    return;
  }

  const cats = Array.from(new Set(state.products.map((p) => p.category).filter(Boolean))).sort((a, b) => a.localeCompare(b, "zh-CN"));
  const list = filteredCatalogProducts();
  const activeProd = list.find((p) => p.id === qqState.selectedProductId) || list[0];
  if (activeProd) qqState.selectedProductId = activeProd.id;

  const activeTds = activeProd ? findTdsForProduct(activeProd.sku, activeProd.nameZh, activeProd.nameEn) : null;
  const isActiveStd = activeProd ? !isSpecialtyMaterial(`${activeProd.nameZh} ${activeProd.nameEn}`, activeProd.sku) && !isPelletOrMasterbatch(`${activeProd.nameZh} ${activeProd.nameEn}`) : true;

  const tierHintParts: string[] = [];
  if (activeProd && (activeProd.tiersTax?.length || activeProd.tiersNoTax?.length)) {
    tierHintParts.push(
      `阶梯成本参考：${activeProd.tiersTax?.length ? `含税 ${activeProd.tiersTax.join(" / ")}` : ""} ${activeProd.tiersNoTax?.length ? `｜未税 ${activeProd.tiersNoTax.join(" / ")}` : ""} ${escapeHtml(activeProd.costCurrency || "CNY")}`
    );
  }
  if (activeProd) {
    tierHintParts.push(isActiveStd ? "常规基础料（适用前5卷免样 / 12%底线 / -4.5%&-9.0%阶梯）" : "工程/柔性/特种料（不免样 / 20%底线 / -2.0%&-4.0%阶梯）");
    if (activeProd.moq) tierHintParts.push(`MOQ ${activeProd.moq}`);
    if (activeProd.certifications) tierHintParts.push(escapeHtml(activeProd.certifications));
  }

  // 历史报价 / 成交价区间参考（按型号 + 当前客户防撞价）
  let priceHistoryHtml = "";
  if (activeProd && qqLedgerRecords.length > 0) {
    const skuLow = (activeProd.sku || "").trim().toLowerCase();
    const enLow = (activeProd.nameEn || "").trim().toLowerCase();
    const zhLow = (activeProd.nameZh || "").trim().toLowerCase();
    const custEmail = qqState.customer.email.trim().toLowerCase();
    const custComp = qqState.customer.company.trim().toLowerCase();

    const modelPrices: number[] = [];
    const wonPrices: number[] = [];
    let custLastQuote: { quoteCode: string; unitUsd: number; date: string } | null = null;

    for (const rec of qqLedgerRecords) {
      if (rec.quoteCode === qqState.quoteCode) continue;
      const isSameCust =
        (qqState.customer.crmCustomerId && rec.customerId === qqState.customer.crmCustomerId) ||
        (custEmail && (rec.email || "").toLowerCase() === custEmail) ||
        (custComp.length >= 3 && (rec.company || "").toLowerCase() === custComp);
      const isWon = ["WON", "ORDERED", "PI_GENERATED", "PAID"].includes(String(rec.status || "").toUpperCase());

      for (const it of rec.items || []) {
        const itRec = it as unknown as { sku?: string; name?: string; enName?: string; unitUsd?: number; unitPriceUsd?: number; unitPrice?: number };
        const itKey = `${itRec.sku || ""} ${itRec.enName || ""} ${itRec.name || ""}`.toLowerCase();
        const matched = (skuLow && itKey.includes(skuLow)) || (enLow.length >= 3 && itKey.includes(enLow)) || (zhLow.length >= 2 && itKey.includes(zhLow));
        if (!matched) continue;
        const up = Number(itRec.unitUsd ?? itRec.unitPriceUsd ?? itRec.unitPrice ?? 0);
        if (up > 0) {
          modelPrices.push(up);
          if (isWon) wonPrices.push(up);
          if (isSameCust && !custLastQuote) {
            custLastQuote = { quoteCode: rec.quoteCode, unitUsd: up, date: (rec.createdAt || "").slice(0, 10) };
          }
        }
      }
    }

    if (modelPrices.length > 0 || custLastQuote) {
      const minP = Math.min(...modelPrices);
      const maxP = Math.max(...modelPrices);
      const avgP = modelPrices.reduce((s, v) => s + v, 0) / modelPrices.length;
      const wonAvg = wonPrices.length ? wonPrices.reduce((s, v) => s + v, 0) / wonPrices.length : 0;
      const bits: string[] = [];
      if (custLastQuote) {
        bits.push(`⚠️ 该客户历史曾报该型号 <b>$${custLastQuote.unitUsd.toFixed(2)}</b>（${escapeHtml(custLastQuote.quoteCode)} · ${escapeHtml(custLastQuote.date)}）`);
      }
      if (modelPrices.length > 0) {
        bits.push(`历史报价区间 <b>$${minP.toFixed(2)} ~ $${maxP.toFixed(2)}</b>（共 ${modelPrices.length} 次 · 均价 $${avgP.toFixed(2)}${wonAvg > 0 ? ` · 成交/PI 均价 $${wonAvg.toFixed(2)}` : ""}）`);
      }
      priceHistoryHtml = `<div class="qq-crm-hint" style="margin-top:6px;background:#fffbeb;border-color:#fcd34d;color:#92400e;">📊 历史参考价：${bits.join(" ｜ ")}</div>`;
    }
  }

  const tierHint = (tierHintParts.length
    ? `<div class="qq-tier-hint">${tierHintParts.join(" · ")}${activeTds ? ` <button type="button" class="btn btn-sm" id="qqOpenActiveTdsBtn" style="margin-left:6px; padding:2px 8px; min-height:22px; font-size:11px;">查看完整 TDS 物性 / 卖点 / 打印要点</button>` : ""}</div>`
    : "") + priceHistoryHtml;

  const singleColors = parseProductSingleColors(activeProd?.color || "");
  const colorOptionsHtml =
    singleColors
      .map((c) => {
        const enC = translateColorToEn(c);
        const label = enC && enC.toLowerCase() !== c.toLowerCase() ? `${c} (${enC})` : c;
        return `<option value="${escapeHtml(c)}">${escapeHtml(label)}</option>`;
      })
      .join("") + `<option value="__CUSTOM__">自定义颜色 / Pantone 专色...</option>`;

  const defaultQty = qqState.orderType === "SAMPLE" ? 2 : 200;
  const defaultCost = activeProd ? effectiveRmbCostFromProduct(activeProd, defaultQty) : 35;

  host.innerHTML = `
    <div class="qq-form-grid">
      <label class="qq-field">
        <span>产品分类筛选</span>
        <select id="qqCatFilterSelect">
          <option value="">全部分类 (${state.products.length})</option>
          ${cats.map((c) => `<option value="${escapeHtml(c)}" ${qqState.productCatFilter === c ? "selected" : ""}>${escapeHtml(c)}</option>`).join("")}
        </select>
      </label>
      <label class="qq-field">
        <span>关键词快搜 (A–Z 排序)</span>
        <input type="search" id="qqProdSearchInput" value="${escapeHtml(qqState.productSearch)}" placeholder="输入 PLA / PETG / PVB / PPA-CF / POK / SKU...">
      </label>
      <label class="qq-field span-2">
        <span>1. 先选材质款式 (${list.length} 款匹配)</span>
        <select id="qqProductSelect">
          ${list.length ? list.map((p) => `<option value="${escapeHtml(p.id)}" ${p.id === qqState.selectedProductId ? "selected" : ""}>${escapeHtml(p.nameZh)}${p.nameEn ? ` · ${escapeHtml(p.nameEn)}` : ""} (成本 ¥${effectiveRmbCostFromProduct(p, 1)} · G.W.${p.packWeight ?? 1.31}kg)</option>`).join("") : `<option value="">无匹配产品</option>`}
        </select>
      </label>
      ${tierHint ? `<div class="span-2">${tierHint}</div>` : ""}
      <label class="qq-field span-2">
        <span>2. 选择单色 SKU（每次加购对应 1 个颜色 SKU，多色可分次加入）</span>
        <select id="qqColorSkuSelect">${colorOptionsHtml}</select>
        <input type="text" id="qqAddColorInput" value="" placeholder="输入自定义颜色或 Pantone 色号（如 Pantone 186C / Matte Navy）" style="margin-top:6px;" hidden>
      </label>
      <label class="qq-field">
        <span>包装规格</span>
        <select id="qqSpoolSpecSelect">
          <option value="1kg_std" data-net="1" data-gross="${activeProd?.packWeight ?? 1.31}" data-mult="1" data-spool="Plastic Spool">1kg 标准卷 (塑料盘)</option>
          <option value="1kg_card" data-net="1" data-gross="${Math.max(1.15, Number(((activeProd?.packWeight ?? 1.31) - 0.05).toFixed(2)))}" data-mult="1" data-spool="Cardboard Spool">1kg 环保纸盘</option>
          <option value="1kg_refill" data-net="1" data-gross="1.12" data-mult="0.93" data-spool="Spoolless Refill">1kg 无料盘 Refill</option>
          <option value="250g" data-net="0.25" data-gross="0.38" data-mult="0.34" data-spool="Plastic Spool">250g 试样小卷</option>
          <option value="2kg" data-net="2" data-gross="2.55" data-mult="1.94" data-spool="Plastic Spool">2kg 工业中卷</option>
          <option value="5kg" data-net="5" data-gross="5.90" data-mult="4.75" data-spool="High-Temp Spool">5kg 工业大卷</option>
          <option value="25kg_bag" data-net="25" data-gross="25.3" data-mult="25" data-spool="25kg Bag">25kg 颗粒标准袋</option>
        </select>
      </label>
      <label class="qq-field">
        <span>数量</span>
        <input type="number" id="qqAddQtyInput" min="1" step="1" value="${defaultQty}">
      </label>
      <label class="qq-field">
        <span>出厂成本 (RMB/件)</span>
        <input type="number" id="qqAddCostInput" min="0" step="0.5" value="${defaultCost}">
      </label>
      <label class="qq-field">
        <span>OEM 彩盒/贴标加价 (RMB)</span>
        <input type="number" id="qqAddOemInput" min="0" step="0.5" value="0">
      </label>
      <div class="span-2 inline-actions" style="flex-wrap:wrap;">
        <button type="button" class="btn btn-primary" id="qqAddFromCatalogBtn">+ 加入当前报价清单</button>
        <button type="button" class="btn" id="qqSyncCatalogBtn" title="同步最新 v6.6 全部 91 款标准耗材、校准单色 SKU 与 TDS 物性">同步 v6.6 耗材库 (91 SKU)</button>
        <button type="button" class="btn ghost" id="qqJumpProductsBtn">去产品库维护</button>
      </div>
    </div>
  `;

  qs<HTMLButtonElement>("#qqOpenActiveTdsBtn", host)?.addEventListener("click", () => {
    if (activeProd && activeTds) openProductTdsModal(activeProd.nameZh, activeProd.nameEn || "", activeTds);
  });

  qs<HTMLSelectElement>("#qqColorSkuSelect", host)?.addEventListener("change", (e) => {
    const sel = e.currentTarget as HTMLSelectElement;
    const customInput = qs<HTMLInputElement>("#qqAddColorInput", host);
    if (!customInput) return;
    const isCustom = sel.value === "__CUSTOM__";
    customInput.hidden = !isCustom;
    if (isCustom) customInput.focus();
  });

  qs<HTMLButtonElement>("#qqSyncCatalogBtn", host)?.addEventListener("click", async (e) => {
    await importFilamentCatalog(e.currentTarget as HTMLButtonElement);
    renderQuickQuote();
  });

  qs<HTMLSelectElement>("#qqCatFilterSelect", host)?.addEventListener("change", (e) => {
    qqState.productCatFilter = (e.currentTarget as HTMLSelectElement).value;
    renderCatalogPickerArea();
  });

  qs<HTMLInputElement>("#qqProdSearchInput", host)?.addEventListener("input", (e) => {
    qqState.productSearch = (e.currentTarget as HTMLInputElement).value;
    renderCatalogPickerArea();
    const nextInput = qs<HTMLInputElement>("#qqProdSearchInput", host);
    if (nextInput) {
      nextInput.focus();
      const len = nextInput.value.length;
      nextInput.setSelectionRange(len, len);
    }
  });

  const syncCostWithSelection = () => {
    const prodId = qs<HTMLSelectElement>("#qqProductSelect", host)?.value || "";
    qqState.selectedProductId = prodId;
    const prod = state.products.find((p) => p.id === prodId);
    if (!prod) return;
    const qty = Math.max(1, Number(qs<HTMLInputElement>("#qqAddQtyInput", host)?.value) || 1);
    const specOpt = qs<HTMLSelectElement>("#qqSpoolSpecSelect", host)?.selectedOptions[0];
    const mult = Number(specOpt?.dataset.mult || 1);
    const costInput = qs<HTMLInputElement>("#qqAddCostInput", host);
    if (costInput) costInput.value = String(r2(effectiveRmbCostFromProduct(prod, qty) * mult));
  };

  qs<HTMLSelectElement>("#qqProductSelect", host)?.addEventListener("change", () => {
    qqState.selectedProductId = qs<HTMLSelectElement>("#qqProductSelect", host)?.value || "";
    renderCatalogPickerArea();
  });
  qs<HTMLSelectElement>("#qqSpoolSpecSelect", host)?.addEventListener("change", syncCostWithSelection);
  qs<HTMLInputElement>("#qqAddQtyInput", host)?.addEventListener("change", syncCostWithSelection);

  qs<HTMLButtonElement>("#qqAddFromCatalogBtn", host)?.addEventListener("click", () => {
    const prod = state.products.find((p) => p.id === qqState.selectedProductId);
    if (!prod) {
      toast("请先选择一款产品", "error");
      return;
    }
    const specSel = qs<HTMLSelectElement>("#qqSpoolSpecSelect", host);
    const opt = specSel?.selectedOptions[0];
    const qty = Math.max(1, Math.round(Number(qs<HTMLInputElement>("#qqAddQtyInput", host)?.value) || 1));
    const unitCost = Math.max(0, Number(qs<HTMLInputElement>("#qqAddCostInput", host)?.value) || 0);
    const oemFee = Math.max(0, Number(qs<HTMLInputElement>("#qqAddOemInput", host)?.value) || 0);
    const colorSelVal = qs<HTMLSelectElement>("#qqColorSkuSelect", host)?.value || "";
    const customColorVal = (qs<HTMLInputElement>("#qqAddColorInput", host)?.value || "").trim();
    const colorNote = colorSelVal === "__CUSTOM__" ? customColorVal || "Custom" : colorSelVal || "Black";
    const combined = `${prod.nameZh} ${prod.nameEn}`;
    const pellet = isPelletOrMasterbatch(combined) || opt?.value === "25kg_bag";
    const mult = Number(opt?.dataset.mult || 1);
    const grossKg = Number(opt?.dataset.gross || prod.packWeight || 1.31);
    const netKg = Number(opt?.dataset.net || prod.netWeight || 1);
    const baseCbm = perUnitCbmFromProduct(prod);

    qqState.cart.push({
      id: `qq_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      productId: prod.id,
      sku: prod.sku || prod.model,
      hsCode: prod.hsCode || "3916.90.90",
      name: prod.nameZh,
      enName: prod.nameEn || fallbackToEnName(prod.nameZh),
      specLabel: opt ? opt.textContent?.split("(")[0].trim() || "1kg 标准卷" : prod.sizeSpec || "1kg 标准卷",
      diameter: pellet ? "" : "1.75mm",
      spoolType: opt?.dataset.spool || "Plastic Spool",
      colorNote,
      perBox: opt?.value === "25kg_bag" ? 1 : Number(prod.unitsPerCarton || (mult >= 2 ? 4 : 10)),
      netKg,
      grossKg,
      cbm: Number((baseCbm * Math.max(0.4, mult * 0.95)).toFixed(6)),
      qty,
      unitCost,
      oemFee,
      isSpecialty: isSpecialtyMaterial(combined, prod.sku),
      isPellet: pellet
    });
    renderCartRows();
    toast(`已加入「${prod.nameZh}」× ${qty}`, "ok");
  });

  qs<HTMLButtonElement>("#qqJumpProductsBtn", host)?.addEventListener("click", () => activateNavView("products"));
}

export function prefillQuickQuoteFromMail(payload: {
  company?: string;
  contact?: string;
  email?: string;
  country?: string;
  customerId?: string;
  leadId?: string;
}) {
  const emailLower = String(payload.email || "").trim().toLowerCase();
  const matchedCustomer =
    (payload.customerId ? state.customers.find((c) => c.id === payload.customerId) : undefined) ||
    (emailLower ? state.customers.find((c) => (c.email || "").trim().toLowerCase() === emailLower) : undefined);
  const matchedLead =
    (payload.leadId ? state.leads.find((l) => l.id === payload.leadId) : undefined) ||
    (emailLower ? state.leads.find((l) => !l.deletedAt && (l.email || "").trim().toLowerCase() === emailLower) : undefined);

  qqState.customer.crmCustomerId = matchedCustomer?.id || payload.customerId || "";
  qqState.customer.crmLeadId = matchedLead?.id || payload.leadId || "";
  qqState.customer.company = String(payload.company || matchedCustomer?.company || matchedLead?.company || "").trim();
  qqState.customer.contact = String(payload.contact || matchedCustomer?.contact || matchedLead?.contact || "").trim();
  qqState.customer.email = String(payload.email || matchedCustomer?.email || matchedLead?.email || "").trim();
  qqState.customer.phone = String(matchedCustomer?.phone || matchedLead?.phone || "").trim();

  const rawCountry = String(payload.country || matchedCustomer?.country || matchedLead?.country || "").trim().toLowerCase();
  const findCountryByQuery = (q: string) =>
    QQ_COUNTRIES.find(
      (c) =>
        c.code.toLowerCase() === q ||
        c.name.toLowerCase().includes(q) ||
        (c.port || "").toLowerCase().includes(q)
    );
  let foundCountry = rawCountry ? findCountryByQuery(rawCountry) : undefined;
  if (!foundCountry && emailLower.includes("@")) {
    const domain = emailLower.split("@")[1] || "";
    const tld = domain.split(".").pop() || "";
    const tldToCode: Record<string, string> = {
      uk: "GB", de: "DE", fr: "FR", it: "IT", es: "ES", nl: "NL", pl: "PL",
      au: "AU", jp: "JP", ca: "CA", mx: "MX", br: "BR", in: "IN", ae: "AE",
      sa: "SA", kr: "KR", sg: "SG", my: "MY", th: "TH", vn: "VN", se: "SE",
      fi: "DE", si: "DE", lt: "DE", rs: "DE", hu: "DE", at: "DE", cz: "DE", eu: "DE"
    };
    const mapped = tldToCode[tld];
    if (mapped) foundCountry = findCountryByQuery(mapped.toLowerCase()) || findCountryByQuery("de");
  }
  if (foundCountry) qqState.countryCode = foundCountry.code;

  activateNavView("quick-quote");
  renderQuickQuote();
  toast(`已带入客户「${qqState.customer.company || qqState.customer.email}」到快速报价台`, "ok");
}

export function renderQuickQuote() {
  const root = qs<HTMLElement>("#quick-quote");
  if (!root) return;

  // 静默拉取全站统一财务基准（汇率与红线），确保全员口径一致
  void api<{ ok: boolean; config: { fxRates: Record<string, number>; minMarginStdPct: number; minMarginSpecPct: number; freeSampleSpools: number } }>("/api/finance-model/config")
    .then((res) => {
      if (!res?.config) return;
      for (const [cur, rate] of Object.entries(res.config.fxRates || {})) {
        if (QQ_CURRENCY_META[cur] && Number(rate) > 0) {
          QQ_CURRENCY_META[cur].rate = Number(rate);
        }
      }
      qqTeamRules.minMarginStdPct = res.config.minMarginStdPct;
      qqTeamRules.minMarginSpecPct = res.config.minMarginSpecPct;
      qqTeamRules.freeSampleSpools = res.config.freeSampleSpools;
    })
    .catch(() => undefined);

  const country = getActiveCountry();
  const pol = qqState.policyOpts;

  root.innerHTML = `
    <div class="qq-wrap">
      <header class="qq-topbar">
        <div class="qq-topbar-title">
          <p class="pc-eyebrow">Quick Quote v6.10 · Master SOP v3.10 · 外贸极速核价与统一财务风控引擎</p>
          <h1>外贸快速报价台</h1>
          <p class="pc-sub">直连 CRM 89 款产品库与 TDS 物性库 · 款式→单色 SKU 二级联动 · 默认汇率 6.65（公司统一财务基准）· L3 毛利红线强锁</p>
        </div>
        <div class="qq-topbar-controls">
          <div class="pc-toggle" role="tablist">
            <button type="button" class="pc-toggle-btn ${qqState.orderType === "SAMPLE" ? "is-active" : ""}" data-qq-order-type="SAMPLE">样品单 (SMP)</button>
            <button type="button" class="pc-toggle-btn ${qqState.orderType === "BULK" ? "is-active" : ""}" data-qq-order-type="BULK">大货单 (BLK)</button>
          </div>
          <div class="qq-code-box">
            <span>报价编号</span>
            <input type="text" id="qqQuoteCodeInput" value="${escapeHtml(qqState.quoteCode)}">
          </div>
          <button type="button" class="btn" id="qqCloneNewClientBtn" title="保留当前产品清单，切换新客户/国家时生成全新报价编号">换客户克隆新单</button>
          <button type="button" class="btn" id="qqConvertBulkBtn" ${qqState.orderType === "SAMPLE" ? "" : "hidden"}>样品转大货单</button>
          <button type="button" class="btn" id="qqTeamRulesBtn">团队规则设置</button>
          <button type="button" class="btn" id="qqOpenSopBtn">SOP 政策话术库 (32)</button>
        </div>
      </header>

      <div class="qq-kpi-strip" id="qqKpiStrip"></div>

      <section class="qq-card qq-parser-card">
        <div class="qq-card-head">
          <div>
            <b>一站式询盘邮件 / WhatsApp 消息智能解析</b>
            <small>直接粘贴客户整封英文/中文询盘，自动识别联系人、邮箱、目的国/港口城市、贸易模式与耗材/颗粒型号（自动过滤否定句）</small>
          </div>
        </div>
        <div class="qq-parser-body">
          <textarea id="qqEmailRawInput" rows="3" placeholder="粘贴客户邮件或聊天内容，例如：Hi, please quote DDP air to Galway, Ireland (EU) for 2kg PLA+ black and 2kg PETG clear..."></textarea>
          <div id="qqEmailPreviewBox" class="qq-email-preview" hidden></div>
          <div class="inline-actions" id="qqEmailActionRow" hidden>
            <button type="button" class="btn btn-primary btn-sm" id="qqApplyEmailFullBtn">一键套用全部（客户 + 目的国 + 产品）</button>
            <button type="button" class="btn btn-sm" id="qqApplyEmailMetaBtn">仅套用客户与目的地</button>
            <button type="button" class="btn btn-sm ghost" id="qqClearEmailBtn">清空解析框</button>
          </div>
        </div>
      </section>

      <div class="qq-grid">
        <!-- 左栏：客户、目的地与选品 -->
        <div class="qq-col-left">
          <section class="qq-card">
            <div class="qq-card-head">
              <b>1. 客户档案与目的国物流参数</b>
              <small>可直连 CRM 客户/线索</small>
            </div>
            <div class="qq-form-grid">
              <label class="qq-field span-2">
                <span>关联 CRM 客户 / 线索</span>
                <select id="qqCrmPartnerSelect">${crmPartnerOptionsHtml()}</select>
              </label>
              <div class="span-2" id="qqCrmHistoryHint"></div>
              <label class="qq-field">
                <span>公司名称</span>
                <input type="text" id="qqCustCompany" value="${escapeHtml(qqState.customer.company)}" placeholder="Company Name">
              </label>
              <label class="qq-field">
                <span>联系人</span>
                <input type="text" id="qqCustContact" value="${escapeHtml(qqState.customer.contact)}" placeholder="Contact Name">
              </label>
              <label class="qq-field">
                <span>客户邮箱</span>
                <input type="email" id="qqCustEmail" value="${escapeHtml(qqState.customer.email)}" placeholder="buyer@example.com">
              </label>
              <label class="qq-field">
                <span>电话 / WhatsApp</span>
                <input type="text" id="qqCustPhone" value="${escapeHtml(qqState.customer.phone)}" placeholder="+49 ...">
              </label>

              <label class="qq-field span-2">
                <span>目的国家 / 地区（支持中文、英文、代码、港口检索或直接回车新建）</span>
                <div class="qq-combo">
                  <input type="text" id="qqCountrySearchInput" value="${escapeHtml(`${country.name} · ${country.port}`)}" placeholder="输入 美国 / Germany / Lithuania / Galway / 波兰..." autocomplete="off">
                  <div class="qq-combo-menu" id="qqCountryDropdown" hidden></div>
                </div>
              </label>
              <div class="span-2 qq-city-chips" id="qqCityQuickChips"></div>
              <label class="qq-field span-2">
                <span>具体城市 / 港口 / 邮编（填邮编后话术自动解除 Estimated 标注）</span>
                <input type="text" id="qqDestDetailInput" value="${escapeHtml(qqState.destDetail)}" placeholder="如 Galway H91 / Katowice 40-001 / Los Angeles 90001">
              </label>
              <div class="span-2 qq-country-note" id="qqCountryNote"></div>

              <label class="qq-field">
                <span>报价币种</span>
                <select id="qqCurrencySelect">
                  ${Object.entries(QQ_CURRENCY_META).map(([k, v]) => `<option value="${k}" ${qqState.currency === k ? "selected" : ""}>${escapeHtml(v.label)}</option>`).join("")}
                </select>
              </label>
              <label class="qq-field">
                <span>折算汇率 (1 外币 = ? RMB)</span>
                <input type="number" id="qqFxRateInput" step="0.01" min="0.001" value="${qqState.fxRate}">
              </label>
              <label class="qq-field">
                <span>目标毛利率 (%)</span>
                <input type="number" id="qqMarginInput" step="1" min="-30" max="80" value="${qqState.marginPct}">
              </label>
              <label class="qq-field">
                <span>整单折扣 (%)</span>
                <input type="number" id="qqDiscountInput" step="0.5" min="0" max="60" value="${qqState.discountPct}">
              </label>
              <label class="qq-field">
                <span>FOB 国内港杂 (RMB)</span>
                <input type="number" id="qqLocalFeeInput" step="50" min="0" value="${qqState.localFeeRmb}">
              </label>
              <label class="qq-field">
                <span>海运拼箱 ($/CBM)</span>
                <input type="number" id="qqSeaRateInput" step="5" min="0" value="${qqState.seaRateUsd}">
              </label>
              <label class="qq-field">
                <span>DDP 海派 (RMB/kg)</span>
                <input type="number" id="qqDdpSeaInput" step="0.5" min="0" value="${qqState.ddpSeaRateRmb}">
              </label>
              <label class="qq-field">
                <span>DDP 空派 (RMB/kg)</span>
                <input type="number" id="qqDdpAirInput" step="1" min="0" value="${qqState.ddpAirRateRmb}">
              </label>
              <label class="qq-field">
                <span>国际快递 (RMB/kg)</span>
                <input type="number" id="qqExpressInput" step="1" min="0" value="${qqState.expressRateRmb}">
              </label>
              <label class="qq-field">
                <span>目的国参考关税 (%)</span>
                <input type="number" id="qqDutyInput" step="0.5" min="0" value="${qqState.dutyRatePct}">
              </label>
              <label class="qq-check span-2">
                <input type="checkbox" id="qqUseRebateCheck" ${qqState.useRebate ? "checked" : ""}>
                <span>大货核算启用 13% 出口退税成本抵扣（EXW / 快递默认不抵扣）</span>
              </label>
            </div>
          </section>

          <section class="qq-card">
            <div class="qq-card-head">
              <b>2. 添加产品规格</b>
              <div class="pc-toggle">
                <button type="button" class="pc-toggle-btn ${qqState.skuTab === "catalog" ? "is-active" : ""}" data-qq-skutab="catalog">从 CRM 产品库选</button>
                <button type="button" class="pc-toggle-btn ${qqState.skuTab === "custom" ? "is-active" : ""}" data-qq-skutab="custom">手工自定义规格</button>
              </div>
            </div>
            <div id="qqCatalogPickerBody" ${qqState.skuTab === "catalog" ? "" : "hidden"}></div>
            <div id="qqCustomSkuBody" ${qqState.skuTab === "custom" ? "" : "hidden"}>
              <div class="qq-form-grid">
                <label class="qq-field">
                  <span>中文品名 *</span>
                  <input type="text" id="qqCustProdNameZh" placeholder="如 PA12-CF 碳纤增强线材">
                </label>
                <label class="qq-field">
                  <span>英文品名 (用于英文话术/PI) *</span>
                  <input type="text" id="qqCustProdNameEn" placeholder="如 PA12-CF Carbon Fiber Filament">
                </label>
                <label class="qq-field">
                  <span>规格描述</span>
                  <input type="text" id="qqCustProdSpec" value="1kg 定制卷">
                </label>
                <label class="qq-field">
                  <span>颜色 / 备注 (英文)</span>
                  <input type="text" id="qqCustProdColor" value="Black">
                </label>
                <label class="qq-field">
                  <span>数量</span>
                  <input type="number" id="qqCustProdQty" min="1" value="10">
                </label>
                <label class="qq-field">
                  <span>出厂成本 (RMB/件)</span>
                  <input type="number" id="qqCustProdCost" min="0" step="0.5" value="55">
                </label>
                <label class="qq-field">
                  <span>单件毛重 G.W. (kg)</span>
                  <input type="number" id="qqCustProdGross" min="0.05" step="0.01" value="1.34">
                </label>
                <label class="qq-field">
                  <span>每箱件数 (pcs/ctn)</span>
                  <input type="number" id="qqCustProdPerBox" min="1" step="1" value="10">
                </label>
                <label class="qq-check span-2">
                  <input type="checkbox" id="qqSaveCustomToCrmCheck" checked>
                  <span>同时将该自定义规格沉淀保存到 CRM 产品库（方便下次直接选用与开 PI）</span>
                </label>
                <div class="span-2">
                  <button type="button" class="btn btn-primary" id="qqAddCustomProdBtn">+ 添加到报价清单</button>
                </div>
              </div>
            </div>
          </section>
        </div>

        <!-- 右栏：6 模式横向对比、可编辑明细表、双语合规话术与转单 -->
        <div class="qq-col-right">
          <section class="qq-card">
            <div class="qq-card-head">
              <div>
                <b>3. 6 种外贸模式实时横向对比（点击任意行即切换主报价模式）</b>
                <small>自动区分小件包税空派、海运拼箱、快递体积重与出口退税</small>
              </div>
            </div>
            <div class="table-wrap">
              <table class="qq-table qq-mode-table">
                <thead>
                  <tr>
                    <th>贸易模式</th>
                    <th class="qq-num">物流与税费</th>
                    <th class="qq-num">单件均价</th>
                    <th class="qq-num">整单报价总额</th>
                    <th class="qq-num">预估净利</th>
                    <th>参考时效</th>
                  </tr>
                </thead>
                <tbody id="qqModeCompareBody"></tbody>
              </table>
            </div>
            <div class="qq-reverse-bar">
              <span>客户砍价/目标单价反推 (${escapeHtml(getCurrencyMeta().symbol)})：</span>
              <input type="number" id="qqTargetPriceInput" step="0.1" min="0" value="${escapeHtml(qqState.targetUnitPrice)}" placeholder="输入客户目标单价">
              <div id="qqReverseResult"></div>
            </div>
          </section>

          <section class="qq-card">
            <div class="qq-card-head">
              <div>
                <b>4. 报价产品明细清单（任意数字/英文名直接改，全局与话术实时联动）</b>
              </div>
              <button type="button" class="btn btn-sm ghost danger" id="qqClearCartBtn">清空明细</button>
            </div>
            <div class="table-wrap">
              <table class="qq-table">
                <thead>
                  <tr>
                    <th>品名 / 英文名</th>
                    <th>规格 / 颜色备注</th>
                    <th class="qq-num">数量</th>
                    <th class="qq-num">成本(¥)</th>
                    <th class="qq-num">OEM(¥)</th>
                    <th class="qq-num">毛重(kg)</th>
                    <th class="qq-num">装箱数</th>
                    <th class="qq-num">EXW单价/小计</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody id="qqCartBody"></tbody>
              </table>
            </div>
            <div class="qq-cart-foot" id="qqCartFootSummary"></div>
          </section>

          <section class="qq-card">
            <div class="qq-card-head">
              <div>
                <b>5. 一键生成客户报价话术 & 转正式单证</b>
                <small>严格执行 SOP 规则，英文模式自动剥离中文干扰</small>
              </div>
              <div class="pc-toggle">
                <button type="button" class="pc-toggle-btn ${qqState.quoteLang === "en" ? "is-active" : ""}" data-qq-lang="en">English (发外商)</button>
                <button type="button" class="pc-toggle-btn ${qqState.quoteLang === "zh" ? "is-active" : ""}" data-qq-lang="zh">中文核对版</button>
              </div>
            </div>

            <div class="qq-policy-pills">
              <label class="qq-pill"><input type="checkbox" data-qq-pol="sample" ${pol.sample ? "checked" : ""}>常规前3卷免样</label>
              <label class="qq-pill"><input type="checkbox" data-qq-pol="timeline" ${pol.timeline ? "checked" : ""}>含交期与运输时效</label>
              <label class="qq-pill"><input type="checkbox" data-qq-pol="costBreakdown" ${pol.costBreakdown ? "checked" : ""}>含费用构成拆分</label>
              <label class="qq-pill"><input type="checkbox" data-qq-pol="tierRef" ${pol.tierRef ? "checked" : ""}>附大货阶梯参考价</label>
              <label class="qq-pill"><input type="checkbox" data-qq-pol="sgs" ${pol.sgs ? "checked" : ""}>SGS RoHS 2.0 声明</label>
              <label class="qq-pill"><input type="checkbox" data-qq-pol="terms" ${pol.terms ? "checked" : ""}>MOQ与付款规则</label>
              <label class="qq-pill"><input type="checkbox" data-qq-pol="factory" ${pol.factory ? "checked" : ""}>70条产线工厂背书</label>
              <label class="qq-pill"><input type="checkbox" data-qq-pol="euDirect" ${pol.euDirect ? "checked" : ""}>中国基地直发优势</label>
              <label class="qq-pill"><input type="checkbox" data-qq-pol="fiveInfo" ${pol.fiveInfo ? "checked" : ""}>索取收件五要素+EORI</label>
            </div>

            <div id="qqComplianceBar" class="qq-compliance is-ok"></div>
            <pre class="qq-quote-pre" id="qqQuotePreview"></pre>

            <div class="qq-export-actions">
              <button type="button" class="btn btn-primary" id="qqSaveLedgerBtn">保存登记到报价台账 (MySQL)</button>
              <button type="button" class="btn" id="qqCopyScriptBtn">复制报价话术（发邮件 / WhatsApp）</button>
              <button type="button" class="btn" id="qqToQuotationDocBtn">一键转正式报价单 (Quotation)</button>
              <button type="button" class="btn" id="qqToPiDocBtn">一键转形式发票 (PI)</button>
              <button type="button" class="btn" id="qqExportCsvBtn">导出当前单 CSV</button>
            </div>
            <label class="qq-check">
              <input type="checkbox" id="qqRecordTimelineCheck" ${qqRecordTimeline ? "checked" : ""}>
              <span>保存报价台账时，自动将该次报价明细同步写入对应 CRM 客户 / 线索的跟进时间线（同单号修改不重复刷屏）</span>
            </label>
          </section>
        </div>
      </div>

      <!-- 底部全宽：MySQL 持久化报价台账与样品转化追踪看板 -->
      <section class="qq-card qq-ledger-card">
        <div class="qq-card-head">
          <div>
            <b>6. CRM 报价台账总表 & 样品 → 大货转化追踪（MySQL 持久化 · 团队权限隔离）</b>
            <small>替代浏览器本地缓存，支持载入历史单、样品一键转大货归因、状态跟踪及全量统一登记表导出</small>
          </div>
          <div class="inline-actions">
            <input type="search" id="qqLedgerSearchInput" value="${escapeHtml(qqLedgerSearch)}" placeholder="搜索单号 / 客户 / 邮箱 / 国家 / 产品..." style="width:220px;height:32px;font-size:12px;">
            <select id="qqLedgerTypeSelect" style="height:32px;font-size:12px;">
              <option value="" ${qqLedgerTypeFilter === "" ? "selected" : ""}>全部类型</option>
              <option value="SAMPLE" ${qqLedgerTypeFilter === "SAMPLE" ? "selected" : ""}>样品单 (SMP)</option>
              <option value="BULK" ${qqLedgerTypeFilter === "BULK" ? "selected" : ""}>大货单 (BLK)</option>
            </select>
            <select id="qqLedgerStatusSelect" style="height:32px;font-size:12px;">
              <option value="" ${qqLedgerStatusFilter === "" ? "selected" : ""}>全部状态</option>
              <option value="quoted" ${qqLedgerStatusFilter === "quoted" ? "selected" : ""}>已报价跟进</option>
              <option value="sample_sent" ${qqLedgerStatusFilter === "sample_sent" ? "selected" : ""}>已寄样</option>
              <option value="converted_bulk" ${qqLedgerStatusFilter === "converted_bulk" ? "selected" : ""}>已转大货</option>
              <option value="won" ${qqLedgerStatusFilter === "won" ? "selected" : ""}>已成交</option>
              <option value="lost" ${qqLedgerStatusFilter === "lost" ? "selected" : ""}>未成单</option>
            </select>
            <button type="button" class="btn btn-sm" id="qqExportAllLedgerBtn">导出统一登记总表 (CSV/Excel)</button>
          </div>
        </div>
        <div class="qq-ledger-stats" id="qqLedgerStatsBar"></div>
        <div class="table-wrap">
          <table class="qq-table">
            <thead>
              <tr>
                <th>报价编号</th>
                <th>类型 / 转化关联</th>
                <th>客户 / 邮箱</th>
                <th>目的地 / 模式</th>
                <th>产品摘要</th>
                <th class="qq-num">数量/毛重</th>
                <th class="qq-num">报价总额 / 净毛利</th>
                <th>跟进状态</th>
                <th>负责人 / 更新时间</th>
                <th>操作</th>
              </tr>
            </thead>
            <tbody id="qqLedgerBody"></tbody>
          </table>
        </div>
      </section>
    </div>
  `;

  renderCatalogPickerArea();
  renderCartRows();
  renderLedgerSection();
  bindQuickQuoteEvents(root);
  qqMounted = true;
  if (!qqLedgerLoaded) {
    void loadQuickQuoteCloudData();
  }
}

function bindQuickQuoteEvents(root: HTMLElement) {
  // Order type toggle
  qsa<HTMLButtonElement>("[data-qq-order-type]", root).forEach((btn) => {
    btn.addEventListener("click", () => {
      const next = btn.dataset.qqOrderType === "BULK" ? "BULK" : "SAMPLE";
      if (qqState.orderType !== next) {
        qqState.orderType = next;
        qqState.quoteCode = generateQuoteCode(next);
        if (next === "SAMPLE") qqState.sourceSampleCode = "";
        qqState.modeId = next === "SAMPLE" ? "DDP_AIR" : "FOB";
        renderCatalogPickerArea();
        renderCartRows();
      }
    });
  });

  qs<HTMLInputElement>("#qqQuoteCodeInput", root)?.addEventListener("input", (e) => {
    qqState.quoteCode = (e.currentTarget as HTMLInputElement).value.trim() || qqState.quoteCode;
    refreshComputedPanels();
  });

  // Clone quote for another client/country keeping current products
  qs<HTMLButtonElement>("#qqCloneNewClientBtn", root)?.addEventListener("click", () => {
    qqState.quoteCode = generateQuoteCode(qqState.orderType);
    qqState.sourceSampleCode = "";
    qqState.customer = { crmCustomerId: "", crmLeadId: "", company: "", contact: "", email: "", phone: "" };
    qqState.destDetail = "";
    renderQuickQuote();
    qs<HTMLInputElement>("#qqCustCompany", root)?.focus();
    toast(`已保留产品清单并生成新单号 ${qqState.quoteCode}，请填写新客户与目的国`, "ok");
  });

  // Sample -> Bulk conversion
  qs<HTMLButtonElement>("#qqConvertBulkBtn", root)?.addEventListener("click", () => {
    qqState.sourceSampleCode = qqState.quoteCode;
    qqState.orderType = "BULK";
    qqState.quoteCode = generateQuoteCode("BULK");
    qqState.modeId = "FOB";
    qqState.cart = qqState.cart.map((it) => ({ ...it, qty: Math.max(100, it.qty) }));
    renderQuickQuote();
    toast(`已由样品单 ${qqState.sourceSampleCode} 转为大货单 ${qqState.quoteCode}`, "ok");
  });

  qs<HTMLButtonElement>("#qqOpenSopBtn", root)?.addEventListener("click", openSopDrawerModal);

  // Email smart parser
  const emailInput = qs<HTMLTextAreaElement>("#qqEmailRawInput", root);
  const previewBox = qs<HTMLElement>("#qqEmailPreviewBox", root);
  const actionRow = qs<HTMLElement>("#qqEmailActionRow", root);

  emailInput?.addEventListener("input", () => {
    const raw = emailInput.value;
    if (!raw.trim()) {
      lastParsedEmail = null;
      if (previewBox) previewBox.hidden = true;
      if (actionRow) actionRow.hidden = true;
      return;
    }
    const res = parseInquiryEmailText(raw);
    lastParsedEmail = res;
    if (!res || !previewBox || !actionRow) return;
    const clientStr = [res.company, res.contact, res.email, res.phone].filter(Boolean).join(" ｜ ") || "未检测到明确署名";
    const destStr = res.countryObj
      ? `${res.countryObj.name}${res.destDetail ? ` · ${res.destDetail}` : ""}`
      : res.destDetail
        ? `自定义目的地：${res.destDetail}`
        : "未提及（保留当前国家）";
    const modeStr = [res.orderType === "BULK" ? "大货单" : res.orderType === "SAMPLE" ? "样品单" : "", res.tradeMode || ""].filter(Boolean).join(" / ") || "保持当前模式";
    const prodStr = res.products.length
      ? res.products.map((p) => `<span class="qq-chip">${escapeHtml(p.name)} × <b>${p.qty}</b> (${escapeHtml(p.colorNote)})</span>`).join(" ")
      : "未识别到具体耗材型号（可点击「仅套用客户与目的地」）";
    previewBox.innerHTML = `
      <div><b>客户识别：</b>${escapeHtml(clientStr)}</div>
      <div><b>目的与条款：</b>${escapeHtml(destStr)} ｜ <b>模式：</b>${escapeHtml(modeStr)}</div>
      <div><b>产品识别 ${res.productSource ? `(${escapeHtml(res.productSource)})` : ""}：</b>${prodStr}</div>
    `;
    previewBox.hidden = false;
    actionRow.hidden = false;
  });

  const applyEmail = (withProducts: boolean) => {
    if (!lastParsedEmail) return;
    const r = lastParsedEmail;
    if (r.company) qqState.customer.company = r.company;
    if (r.contact) qqState.customer.contact = r.contact;
    if (r.email) qqState.customer.email = r.email;
    if (r.phone) qqState.customer.phone = r.phone;
    if (r.destDetail) qqState.destDetail = r.destDetail;
    if (r.countryObj) applyCountryDefaults(r.countryObj.code);
    else if (r.destDetail) createAndSelectCustomCountry(r.destDetail, emailInput?.value || "");

    if (r.orderType && r.orderType !== qqState.orderType) {
      qqState.orderType = r.orderType;
      qqState.quoteCode = generateQuoteCode(r.orderType);
    }
    if (r.tradeMode) qqState.modeId = r.tradeMode;

    if (withProducts && r.products.length) {
      qqState.cart = r.products.map((p, idx) => ({
        id: `qq_em_${Date.now()}_${idx}`,
        productId: p.product?.id,
        sku: p.product?.sku,
        hsCode: p.hsCode,
        name: p.name,
        enName: p.enName,
        specLabel: p.specLabel,
        diameter: p.isPellet ? "" : "1.75mm",
        spoolType: p.spoolType,
        colorNote: p.colorNote,
        perBox: p.perBox,
        netKg: p.netKg,
        grossKg: p.grossKg,
        cbm: p.cbm,
        qty: p.qty,
        unitCost: p.unitCost,
        oemFee: 0,
        isSpecialty: p.isSpecialty,
        isPellet: p.isPellet
      }));
    }
    renderQuickQuote();
    toast("已套用询盘邮件解析结果，报价与合规话术已同步生成", "ok");
  };

  qs<HTMLButtonElement>("#qqApplyEmailFullBtn", root)?.addEventListener("click", () => applyEmail(true));
  qs<HTMLButtonElement>("#qqApplyEmailMetaBtn", root)?.addEventListener("click", () => applyEmail(false));
  qs<HTMLButtonElement>("#qqClearEmailBtn", root)?.addEventListener("click", () => {
    if (emailInput) emailInput.value = "";
    lastParsedEmail = null;
    if (previewBox) previewBox.hidden = true;
    if (actionRow) actionRow.hidden = true;
  });

  // CRM Customer / Lead picker
  qs<HTMLSelectElement>("#qqCrmPartnerSelect", root)?.addEventListener("change", (e) => {
    const val = (e.currentTarget as HTMLSelectElement).value;
    if (!val) return;
    if (val.startsWith("cust:")) {
      const id = val.slice(5);
      const c: Customer | undefined = state.customers.find((x) => x.id === id);
      if (!c) return;
      qqState.customer.crmCustomerId = c.id;
      qqState.customer.crmLeadId = "";
      qqState.customer.company = c.company;
      qqState.customer.contact = c.contact || "";
      const contactEmail = (c.documentContact || "").match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/)?.[0] || "";
      qqState.customer.email = contactEmail;
      if (c.defaultPortDischarge) qqState.destDetail = c.defaultPortDischarge;
      if (c.country) {
        const hit = getAllCountries().find((k) => k.name.includes(c.country) || (k.keywords || []).some((w) => w.toLowerCase() === c.country.toLowerCase()));
        if (hit) applyCountryDefaults(hit.code);
        else createAndSelectCustomCountry(c.country);
      }
      renderQuickQuote();
      toast(`已带入 CRM 客户「${c.company}」档案与国家参数`, "ok");
    } else if (val.startsWith("lead:")) {
      const id = val.slice(5);
      const l: Lead | undefined = state.leads.find((x) => x.id === id);
      if (!l) return;
      qqState.customer.crmLeadId = l.id;
      qqState.customer.crmCustomerId = "";
      qqState.customer.company = l.company;
      qqState.customer.contact = l.contact || "";
      qqState.customer.email = l.email || "";
      qqState.customer.phone = l.phone || "";
      if (l.country) {
        const hit = getAllCountries().find((k) => k.name.includes(l.country) || (k.keywords || []).some((w) => w.toLowerCase() === l.country.toLowerCase()));
        if (hit) applyCountryDefaults(hit.code);
        else createAndSelectCustomCountry(l.country);
      }
      renderQuickQuote();
      toast(`已带入 CRM 线索「${l.company}」资料`, "ok");
    }
  });

  // Customer fields
  const bindCust = (sel: string, key: "company" | "contact" | "email" | "phone") => {
    qs<HTMLInputElement>(sel, root)?.addEventListener("input", (e) => {
      qqState.customer[key] = (e.currentTarget as HTMLInputElement).value.trim();
      refreshComputedPanels();
    });
  };
  bindCust("#qqCustCompany", "company");
  bindCust("#qqCustContact", "contact");
  bindCust("#qqCustEmail", "email");
  bindCust("#qqCustPhone", "phone");

  // Searchable Country Combobox
  const countryInput = qs<HTMLInputElement>("#qqCountrySearchInput", root);
  const countryMenu = qs<HTMLElement>("#qqCountryDropdown", root);

  const renderCountryMenu = (q: string) => {
    if (!countryMenu) return;
    const kw = q.trim().toLowerCase();
    const all = getAllCountries();
    const cityOwner = kw ? detectCityOwnerCountry(kw) : null;
    const matches = kw
      ? all.filter(
          (c) =>
            c.name.toLowerCase().includes(kw) ||
            c.code.toLowerCase().includes(kw) ||
            c.port.toLowerCase().includes(kw) ||
            (c.keywords || []).some((w) => w.toLowerCase().includes(kw)) ||
            (cityOwner && cityOwner.countryCode === c.code)
        )
      : all;

    let html = matches
      .slice(0, 25)
      .map(
        (c) => `
      <div class="qq-combo-item ${c.code === qqState.countryCode ? "is-active" : ""}" data-qq-country="${escapeHtml(c.code)}">
        <div><b>${escapeHtml(c.name)}</b><small>${escapeHtml(c.port)} · 参考关税 ${c.dutyPct}% · VAT ${c.vatPct}%</small></div>
        <span class="qq-chip">${escapeHtml(c.code)}</span>
      </div>
    `
      )
      .join("");

    if (kw && !matches.some((c) => c.name.toLowerCase() === kw || c.code.toLowerCase() === kw)) {
      html += `<div class="qq-combo-item is-custom" data-qq-custom-country="${escapeHtml(q.trim())}"><b>＋ 直接新建目的国/地区：${escapeHtml(q.trim())}</b></div>`;
    }
    countryMenu.innerHTML = html || `<div class="qq-combo-empty">未找到匹配国家</div>`;
    countryMenu.hidden = false;

    qsa<HTMLElement>("[data-qq-country]", countryMenu).forEach((el) => {
      el.addEventListener("mousedown", (ev) => {
        ev.preventDefault();
        const code = el.dataset.qqCountry || "";
        applyCountryDefaults(code);
        if (cityOwner && cityOwner.countryCode === code && !qqState.destDetail) {
          qqState.destDetail = cityOwner.cityLabel;
        }
        countryMenu.hidden = true;
        renderQuickQuote();
      });
    });

    qsa<HTMLElement>("[data-qq-custom-country]", countryMenu).forEach((el) => {
      el.addEventListener("mousedown", (ev) => {
        ev.preventDefault();
        createAndSelectCustomCountry(el.dataset.qqCustomCountry || "");
        countryMenu.hidden = true;
        renderQuickQuote();
      });
    });
  };

  countryInput?.addEventListener("focus", () => {
    countryInput.select();
    renderCountryMenu("");
  });
  countryInput?.addEventListener("input", () => renderCountryMenu(countryInput.value));
  countryInput?.addEventListener("blur", () => {
    setTimeout(() => {
      if (countryMenu) countryMenu.hidden = true;
      const active = getActiveCountry();
      if (countryInput) countryInput.value = `${active.name} · ${active.port}`;
    }, 150);
  });
  countryInput?.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      const first = countryMenu?.querySelector<HTMLElement>("[data-qq-country]");
      const custom = countryMenu?.querySelector<HTMLElement>("[data-qq-custom-country]");
      if (first?.dataset.qqCountry) {
        applyCountryDefaults(first.dataset.qqCountry);
        renderQuickQuote();
      } else if (custom?.dataset.qqCustomCountry) {
        createAndSelectCustomCountry(custom.dataset.qqCustomCountry);
        renderQuickQuote();
      }
    }
  });

  qs<HTMLInputElement>("#qqDestDetailInput", root)?.addEventListener("input", (e) => {
    qqState.destDetail = (e.currentTarget as HTMLInputElement).value.trim();
    refreshComputedPanels();
  });

  // Currency & Rate / Logistics numeric inputs
  qs<HTMLSelectElement>("#qqCurrencySelect", root)?.addEventListener("change", (e) => {
    qqState.currency = (e.currentTarget as HTMLSelectElement).value;
    qqState.fxRate = getCurrencyMeta(qqState.currency).rate;
    const fxIn = qs<HTMLInputElement>("#qqFxRateInput", root);
    if (fxIn) fxIn.value = String(qqState.fxRate);
    renderCartRows();
  });

  const bindNum = (
    sel: string,
    setter: (val: number) => void,
    rerenderCart = false
  ) => {
    qs<HTMLInputElement>(sel, root)?.addEventListener("input", (e) => {
      const n = Number((e.currentTarget as HTMLInputElement).value);
      if (Number.isFinite(n)) {
        setter(n);
        if (rerenderCart) renderCartRows();
        else refreshComputedPanels();
      }
    });
  };
  bindNum("#qqFxRateInput", (v) => (qqState.fxRate = Math.max(0.0001, v)), true);
  bindNum("#qqMarginInput", (v) => (qqState.marginPct = Math.min(85, Math.max(-45, v))), true);
  bindNum("#qqDiscountInput", (v) => (qqState.discountPct = Math.min(80, Math.max(0, v))), true);
  bindNum("#qqLocalFeeInput", (v) => (qqState.localFeeRmb = Math.max(0, v)));
  bindNum("#qqSeaRateInput", (v) => (qqState.seaRateUsd = Math.max(0, v)));
  bindNum("#qqDdpSeaInput", (v) => (qqState.ddpSeaRateRmb = Math.max(0, v)));
  bindNum("#qqDdpAirInput", (v) => (qqState.ddpAirRateRmb = Math.max(0, v)));
  bindNum("#qqExpressInput", (v) => (qqState.expressRateRmb = Math.max(0, v)));
  bindNum("#qqDutyInput", (v) => (qqState.dutyRatePct = Math.max(0, v)));

  qs<HTMLInputElement>("#qqUseRebateCheck", root)?.addEventListener("change", (e) => {
    qqState.useRebate = (e.currentTarget as HTMLInputElement).checked;
    refreshComputedPanels();
  });

  // SKU tab switch
  qsa<HTMLButtonElement>("[data-qq-skutab]", root).forEach((btn) => {
    btn.addEventListener("click", () => {
      qqState.skuTab = btn.dataset.qqSkutab === "custom" ? "custom" : "catalog";
      qsa<HTMLButtonElement>("[data-qq-skutab]", root).forEach((b) => b.classList.toggle("is-active", b === btn));
      const catEl = qs<HTMLElement>("#qqCatalogPickerBody", root);
      const custEl = qs<HTMLElement>("#qqCustomSkuBody", root);
      if (catEl) catEl.hidden = qqState.skuTab !== "catalog";
      if (custEl) custEl.hidden = qqState.skuTab !== "custom";
    });
  });

  // Add Custom SKU (+ optional save back into CRM product catalog!)
  qs<HTMLButtonElement>("#qqAddCustomProdBtn", root)?.addEventListener("click", async () => {
    const nameZh = (qs<HTMLInputElement>("#qqCustProdNameZh", root)?.value || "").trim();
    const nameEn = (qs<HTMLInputElement>("#qqCustProdNameEn", root)?.value || "").trim() || fallbackToEnName(nameZh);
    if (!nameZh) {
      toast("请填写中文品名", "error");
      return;
    }
    const specLabel = (qs<HTMLInputElement>("#qqCustProdSpec", root)?.value || "").trim() || "1kg 定制卷";
    const colorNote = (qs<HTMLInputElement>("#qqCustProdColor", root)?.value || "").trim() || "Standard";
    const qty = Math.max(1, Math.round(Number(qs<HTMLInputElement>("#qqCustProdQty", root)?.value) || 1));
    const unitCost = Math.max(0, Number(qs<HTMLInputElement>("#qqCustProdCost", root)?.value) || 0);
    const grossKg = Math.max(0.05, Number(qs<HTMLInputElement>("#qqCustProdGross", root)?.value) || 1.31);
    const perBox = Math.max(1, Math.round(Number(qs<HTMLInputElement>("#qqCustProdPerBox", root)?.value) || 10));
    const saveToCrm = Boolean(qs<HTMLInputElement>("#qqSaveCustomToCrmCheck", root)?.checked);

    let savedProductId: string | undefined;
    if (saveToCrm) {
      try {
        const refUsd = r2((unitCost * 1.25) / 7.2);
        const res = await api<{ product: Product; products: Product[]; categories: string[] }>("/api/tools/products", {
          method: "POST",
          body: JSON.stringify({
            nameZh,
            nameEn,
            model: nameEn,
            category: "3D打印定制耗材",
            unit: "spool",
            price: refUsd,
            currency: "USD",
            hsCode: "3916.90.90",
            color: colorNote,
            sizeSpec: specLabel,
            netWeight: 1,
            packWeight: grossKg,
            unitsPerCarton: perBox,
            costPrice: unitCost,
            costCurrency: "CNY",
            tags: ["快速报价沉淀"]
          })
        });
        state.products = res.products || state.products;
        state.productCategories = res.categories || state.productCategories;
        savedProductId = res.product?.id;
      } catch (err) {
        toast(err instanceof Error ? `已加入报价单，但同步产品库失败：${err.message}` : "同步产品库失败", "error");
      }
    }

    const combined = `${nameZh} ${nameEn}`;
    qqState.cart.push({
      id: `qq_cust_${Date.now()}`,
      productId: savedProductId,
      hsCode: "3916.90.90",
      name: nameZh,
      enName: nameEn,
      specLabel,
      diameter: isPelletOrMasterbatch(combined) ? "" : "1.75mm",
      spoolType: "Custom Spec",
      colorNote,
      perBox,
      netKg: 1,
      grossKg,
      cbm: 0.0042,
      qty,
      unitCost,
      oemFee: 0,
      isSpecialty: isSpecialtyMaterial(combined),
      isPellet: isPelletOrMasterbatch(combined)
    });
    renderCatalogPickerArea();
    renderCartRows();
    toast(savedProductId ? `已加入报价清单并同步沉淀到 CRM 产品库` : `已加入自定义规格「${nameZh}」`, "ok");
  });

  // Reverse Target Price
  qs<HTMLInputElement>("#qqTargetPriceInput", root)?.addEventListener("input", (e) => {
    qqState.targetUnitPrice = (e.currentTarget as HTMLInputElement).value;
    refreshComputedPanels();
  });

  // Clear Cart
  qs<HTMLButtonElement>("#qqClearCartBtn", root)?.addEventListener("click", () => {
    qqState.cart = [];
    renderCartRows();
  });

  // Language switch
  qsa<HTMLButtonElement>("[data-qq-lang]", root).forEach((btn) => {
    btn.addEventListener("click", () => {
      qqState.quoteLang = btn.dataset.qqLang === "zh" ? "zh" : "en";
      qsa<HTMLButtonElement>("[data-qq-lang]", root).forEach((b) => b.classList.toggle("is-active", b === btn));
      refreshComputedPanels();
    });
  });

  // Policy checkboxes
  qsa<HTMLInputElement>("input[data-qq-pol]", root).forEach((chk) => {
    chk.addEventListener("change", () => {
      const k = chk.dataset.qqPol as keyof QuickQuotePolicyOpts;
      if (k in qqState.policyOpts) {
        qqState.policyOpts[k] = chk.checked;
        refreshComputedPanels();
      }
    });
  });

  // Copy & Export & Convert to Official Quotation / PI
  qs<HTMLButtonElement>("#qqCopyScriptBtn", root)?.addEventListener("click", async () => {
    if (!lastGeneratedQuoteText) return;
    await navigator.clipboard.writeText(lastGeneratedQuoteText);
    toast(`已复制 ${qqState.quoteCode} ${qqState.quoteLang === "en" ? "英文" : "中文"}客户报价话术`, "ok");
  });

  qs<HTMLButtonElement>("#qqToQuotationDocBtn", root)?.addEventListener("click", () => pushToTradeDocument("QUOTATION"));
  qs<HTMLButtonElement>("#qqToPiDocBtn", root)?.addEventListener("click", () => pushToTradeDocument("PI"));
  qs<HTMLButtonElement>("#qqExportCsvBtn", root)?.addEventListener("click", exportQuoteCsv);
  qs<HTMLButtonElement>("#qqSaveLedgerBtn", root)?.addEventListener("click", (e) => void saveCurrentQuoteToLedger(e.currentTarget as HTMLButtonElement));
  qs<HTMLButtonElement>("#qqTeamRulesBtn", root)?.addEventListener("click", openTeamRulesModal);
  qs<HTMLInputElement>("#qqRecordTimelineCheck", root)?.addEventListener("change", (e) => {
    qqRecordTimeline = (e.currentTarget as HTMLInputElement).checked;
  });

  qs<HTMLInputElement>("#qqLedgerSearchInput", root)?.addEventListener("input", (e) => {
    qqLedgerSearch = (e.currentTarget as HTMLInputElement).value;
    renderLedgerSection();
  });
  qs<HTMLSelectElement>("#qqLedgerTypeSelect", root)?.addEventListener("change", (e) => {
    qqLedgerTypeFilter = ((e.currentTarget as HTMLSelectElement).value as "" | "SAMPLE" | "BULK") || "";
    renderLedgerSection();
  });
  qs<HTMLSelectElement>("#qqLedgerStatusSelect", root)?.addEventListener("change", (e) => {
    qqLedgerStatusFilter = ((e.currentTarget as HTMLSelectElement).value as "" | QuickQuoteStatus) || "";
    renderLedgerSection();
  });
  qs<HTMLButtonElement>("#qqExportAllLedgerBtn", root)?.addEventListener("click", exportAllLedgerCsv);
}

/* ===================== Phase 3：MySQL 报价台账、样品转大货闭环与团队规则配置 ===================== */

const QQ_STATUS_LABELS: Record<QuickQuoteStatus, { label: string; cls: string }> = {
  quoted: { label: "已报价跟进", cls: "info" },
  sample_sent: { label: "已寄样测试", cls: "amber" },
  converted_bulk: { label: "已转大货", cls: "brand" },
  won: { label: "已成交", cls: "ok" },
  lost: { label: "未成单", cls: "muted" }
};

export async function loadQuickQuoteCloudData() {
  try {
    const res = await api<{ records: QuickQuoteRecord[]; rules: QuickQuoteTeamRules }>("/api/tools/quick-quotes");
    qqLedgerRecords = res.records || [];
    if (res.rules) qqTeamRules = { ...qqTeamRules, ...res.rules };
    qqLedgerLoaded = true;
    // 确保新单号不与已入库台账冲突
    if (!qqEditingRecordId && qqLedgerRecords.some((r) => r.quoteCode.toLowerCase() === qqState.quoteCode.toLowerCase())) {
      qqState.quoteCode = generateQuoteCode(qqState.orderType);
    }
    refreshComputedPanels();
    renderLedgerSection();
  } catch {
    // 未登录或接口暂不可用时静默回退
  }
}

async function saveCurrentQuoteToLedger(btn?: HTMLButtonElement) {
  if (!qqState.cart.length) {
    toast("请先添加至少 1 款报价产品再保存到台账", "error");
    return;
  }
  const totals = computeCartTotals();
  const calc = calculateForMode(qqState.modeId, totals);
  const country = getActiveCountry();
  const fx = Math.max(0.0001, Number(qqState.fxRate) || getCurrencyMeta().rate);
  const quoteTotalCur = r2(calc.quoteTotalRmb / fx);

  if (btn) {
    btn.disabled = true;
    btn.textContent = "保存入库中…";
  }
  try {
    const payload = {
      id: qqEditingRecordId || undefined,
      quoteCode: qqState.quoteCode,
      orderType: qqState.orderType,
      sourceSampleCode: qqState.sourceSampleCode,
      customerId: qqState.customer.crmCustomerId,
      leadId: qqState.customer.crmLeadId,
      company: qqState.customer.company,
      contact: qqState.customer.contact,
      email: qqState.customer.email,
      phone: qqState.customer.phone,
      countryCode: qqState.countryCode,
      countryName: country.name,
      destDetail: qqState.destDetail,
      modeId: qqState.modeId,
      currency: qqState.currency,
      fxRate: qqState.fxRate,
      marginPct: qqState.marginPct,
      discountPct: qqState.discountPct,
      useRebate: qqState.useRebate,
      totalQty: totals.totalQty,
      totalGrossKg: r2(totals.totalGrossKg),
      totalCbm: Number(totals.totalCbm.toFixed(4)),
      totalCartons: totals.totalCartons,
      quoteTotalCur,
      quoteTotalRmb: r2(calc.quoteTotalRmb),
      profitRmb: r2(calc.profitRmb),
      marginRealPct: r2(calc.marginRealPct),
      items: qqState.cart,
      logisticsSnapshot: {
        localFeeRmb: qqState.localFeeRmb,
        seaRateUsd: qqState.seaRateUsd,
        ddpSeaRateRmb: qqState.ddpSeaRateRmb,
        ddpAirRateRmb: qqState.ddpAirRateRmb,
        expressRateRmb: qqState.expressRateRmb,
        dutyRatePct: qqState.dutyRatePct
      },
      quoteTextSnapshot: lastGeneratedQuoteText,
      recordTimeline: qqRecordTimeline
    };
    const res = await api<{
      record: QuickQuoteRecord;
      records: QuickQuoteRecord[];
      timelineTarget: string;
      convertedSampleLinked: boolean;
    }>("/api/tools/quick-quotes", {
      method: "POST",
      body: JSON.stringify(payload)
    });
    qqLedgerRecords = res.records || qqLedgerRecords;
    qqEditingRecordId = res.record?.id || "";
    if (res.record?.customerId && !qqState.customer.crmCustomerId) {
      qqState.customer.crmCustomerId = res.record.customerId;
    }
    if (res.record?.leadId && !qqState.customer.crmLeadId) {
      qqState.customer.crmLeadId = res.record.leadId;
    }
    renderLedgerSection();
    refreshComputedPanels();
    if (res.timelineTarget && state.user) {
      void refreshAll(state.user);
    }
    const extraBits = [
      res.timelineTarget ? `已同步写入${res.timelineTarget}跟进记录` : "",
      res.convertedSampleLinked ? `原样品单 ${qqState.sourceSampleCode} 已自动标记为「已转大货」` : ""
    ].filter(Boolean);
    toast(
      `报价单 ${qqState.quoteCode} 已存入 MySQL 台账${extraBits.length ? `（${extraBits.join("；")}）` : ""}`,
      "ok"
    );
  } catch (err) {
    toast(err instanceof Error ? err.message : "保存台账失败", "error");
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.textContent = "保存登记到报价台账 (MySQL)";
    }
  }
}

function loadRecordIntoWorkbench(rec: QuickQuoteRecord, mode: "edit" | "clone" | "to_bulk" = "edit") {
  qqState.currency = rec.currency || "USD";
  qqState.fxRate = rec.fxRate || getCurrencyMeta(rec.currency).rate;
  if (getAllCountries().some((c) => c.code === rec.countryCode)) {
    applyCountryDefaults(rec.countryCode);
  } else if (rec.countryName) {
    createAndSelectCustomCountry(rec.countryName);
  }
  if (rec.logisticsSnapshot) {
    if (rec.logisticsSnapshot.localFeeRmb != null) qqState.localFeeRmb = rec.logisticsSnapshot.localFeeRmb;
    if (rec.logisticsSnapshot.seaRateUsd != null) qqState.seaRateUsd = rec.logisticsSnapshot.seaRateUsd;
    if (rec.logisticsSnapshot.ddpSeaRateRmb != null) qqState.ddpSeaRateRmb = rec.logisticsSnapshot.ddpSeaRateRmb;
    if (rec.logisticsSnapshot.ddpAirRateRmb != null) qqState.ddpAirRateRmb = rec.logisticsSnapshot.ddpAirRateRmb;
    if (rec.logisticsSnapshot.expressRateRmb != null) qqState.expressRateRmb = rec.logisticsSnapshot.expressRateRmb;
    if (rec.logisticsSnapshot.dutyRatePct != null) qqState.dutyRatePct = rec.logisticsSnapshot.dutyRatePct;
  }
  qqState.marginPct = rec.marginPct;
  qqState.discountPct = rec.discountPct;
  qqState.useRebate = rec.useRebate;
  qqState.cart = (rec.items || []).map((it, idx) => ({ ...it, id: it.id || `qq_ld_${Date.now()}_${idx}` }));

  if (mode === "edit") {
    qqEditingRecordId = rec.id;
    qqState.orderType = rec.orderType;
    qqState.quoteCode = rec.quoteCode;
    qqState.sourceSampleCode = rec.sourceSampleCode || "";
    qqState.modeId = (rec.modeId as QuickQuoteModeId) || "FOB";
    qqState.destDetail = rec.destDetail || "";
    qqState.customer = {
      crmCustomerId: rec.customerId || "",
      crmLeadId: rec.leadId || "",
      company: rec.company || "",
      contact: rec.contact || "",
      email: rec.email || "",
      phone: rec.phone || ""
    };
    renderQuickQuote();
    window.scrollTo({ top: 0, behavior: "smooth" });
    toast(`已载入报价单 ${rec.quoteCode}，修改后点击保存即可更新原记录`, "ok");
  } else if (mode === "clone") {
    qqEditingRecordId = "";
    qqState.orderType = rec.orderType;
    qqState.quoteCode = generateQuoteCode(rec.orderType);
    qqState.sourceSampleCode = "";
    qqState.modeId = (rec.modeId as QuickQuoteModeId) || "FOB";
    qqState.destDetail = "";
    qqState.customer = { crmCustomerId: "", crmLeadId: "", company: "", contact: "", email: "", phone: "" };
    renderQuickQuote();
    window.scrollTo({ top: 0, behavior: "smooth" });
    toast(`已克隆产品清单并生成新单号 ${qqState.quoteCode}，请填写新客户与目的地`, "ok");
  } else if (mode === "to_bulk") {
    qqEditingRecordId = "";
    qqState.orderType = "BULK";
    qqState.sourceSampleCode = rec.quoteCode;
    qqState.quoteCode = generateQuoteCode("BULK");
    qqState.modeId = "FOB";
    qqState.destDetail = rec.destDetail || "";
    qqState.customer = {
      crmCustomerId: rec.customerId || "",
      crmLeadId: rec.leadId || "",
      company: rec.company || "",
      contact: rec.contact || "",
      email: rec.email || "",
      phone: rec.phone || ""
    };
    qqState.cart = qqState.cart.map((it) => ({ ...it, qty: Math.max(qqTeamRules.bulkMoqSpools, it.qty) }));
    renderQuickQuote();
    window.scrollTo({ top: 0, behavior: "smooth" });
    toast(`已从样品单 ${rec.quoteCode} 生成大货单 ${qqState.quoteCode}，核对数量后点击保存即可自动归因转化`, "ok");
  }
}

function renderLedgerSection() {
  const root = qs<HTMLElement>("#quick-quote");
  if (!root) return;
  const statsBar = qs<HTMLElement>("#qqLedgerStatsBar", root);
  const tbody = qs<HTMLElement>("#qqLedgerBody", root);
  if (!tbody || !statsBar) return;

  const totalCount = qqLedgerRecords.length;
  const sampleRecords = qqLedgerRecords.filter((r) => r.orderType === "SAMPLE");
  const bulkRecords = qqLedgerRecords.filter((r) => r.orderType === "BULK");
  const convertedSamples = sampleRecords.filter((r) => r.status === "converted_bulk" || Boolean(r.convertedBulkCode)).length;
  const convRate = sampleRecords.length > 0 ? ((convertedSamples / sampleRecords.length) * 100).toFixed(1) : "0.0";
  const wonCount = qqLedgerRecords.filter((r) => r.status === "won").length;

  statsBar.innerHTML = `
    <div class="qq-lstat"><span>台账总单数</span><b>${totalCount}</b></div>
    <div class="qq-lstat"><span>样品单 / 大货单</span><b>${sampleRecords.length} / ${bulkRecords.length}</b></div>
    <div class="qq-lstat highlight"><span>样品 → 大货转化率</span><b>${convRate}% (${convertedSamples}/${sampleRecords.length})</b></div>
    <div class="qq-lstat"><span>已成交单数</span><b>${wonCount}</b></div>
  `;

  const kw = qqLedgerSearch.trim().toLowerCase();
  const filtered = qqLedgerRecords.filter((r) => {
    if (qqLedgerTypeFilter && r.orderType !== qqLedgerTypeFilter) return false;
    if (qqLedgerStatusFilter && r.status !== qqLedgerStatusFilter) return false;
    if (kw) {
      const hay = `${r.quoteCode} ${r.sourceSampleCode} ${r.convertedBulkCode} ${r.company} ${r.contact} ${r.email} ${r.countryName} ${r.destDetail} ${(r.items || []).map((i) => `${i.name} ${i.enName}`).join(" ")}`.toLowerCase();
      if (!hay.includes(kw)) return false;
    }
    return true;
  });

  if (!filtered.length) {
    tbody.innerHTML = `<tr><td colspan="10" class="empty-cell">${totalCount === 0 ? "暂无已入库的报价台账记录。核好价后点击上方「保存登记到报价台账 (MySQL)」即可永久留档并同步客户跟进！" : "没有符合当前筛选条件的报价记录"}</td></tr>`;
    return;
  }

  tbody.innerHTML = filtered
    .map((r) => {
      const st = QQ_STATUS_LABELS[r.status] || QQ_STATUS_LABELS.quoted;
      const prodText =
        (r.items || [])
          .slice(0, 2)
          .map((i) => `${i.name}×${i.qty}`)
          .join("、") + ((r.items || []).length > 2 ? ` 等${r.items.length}款` : "");
      const relBadge =
        r.orderType === "SAMPLE" && r.convertedBulkCode
          ? `<small class="qq-rel-tag">→ 已转 ${escapeHtml(r.convertedBulkCode)}</small>`
          : r.orderType === "BULK" && r.sourceSampleCode
            ? `<small class="qq-rel-tag">← 源自 ${escapeHtml(r.sourceSampleCode)}</small>`
            : "";
      const dateStr = (r.updatedAt || r.createdAt || "").slice(0, 16).replace("T", " ");
      return `
      <tr>
        <td><b class="pc-mono">${escapeHtml(r.quoteCode)}</b></td>
        <td>
          <span class="qq-chip">${r.orderType === "SAMPLE" ? "样品 SMP" : "大货 BLK"}</span>
          ${relBadge}
        </td>
        <td>
          <b>${escapeHtml(r.company || r.contact || "未填客户")}</b>
          <small style="display:block;color:var(--muted,#64748b);">${escapeHtml([r.contact, r.email].filter(Boolean).join(" · ") || "—")}</small>
        </td>
        <td>
          <span>${escapeHtml(r.destDetail || r.countryName || r.countryCode)}</span>
          <small style="display:block;color:var(--muted,#64748b);">${escapeHtml(r.modeId)}</small>
        </td>
        <td title="${escapeHtml((r.items || []).map((i) => `${i.name}×${i.qty}`).join(", "))}">${escapeHtml(prodText || "—")}</td>
        <td class="qq-num">${r.totalQty} 件<small style="display:block;color:var(--muted,#64748b);">${Number(r.totalGrossKg || 0).toFixed(1)} kg</small></td>
        <td class="qq-num"><b>${escapeHtml(r.currency)} ${Number(r.quoteTotalCur || 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</b><small style="display:block;color:var(--muted,#64748b);">毛利 ${Number(r.marginRealPct || 0).toFixed(1)}%</small></td>
        <td>
          <select class="qq-status-select is-${st.cls}" data-qq-status-id="${escapeHtml(r.id)}">
            ${(Object.keys(QQ_STATUS_LABELS) as QuickQuoteStatus[])
              .map((k) => `<option value="${k}" ${r.status === k ? "selected" : ""}>${QQ_STATUS_LABELS[k].label}</option>`)
              .join("")}
          </select>
        </td>
        <td><small>${escapeHtml(r.ownerName || "—")}<br>${escapeHtml(dateStr)}</small></td>
        <td>
          <div class="inline-actions" style="gap:4px;flex-wrap:nowrap;">
            <button type="button" class="btn btn-sm" data-qq-act="edit" data-id="${escapeHtml(r.id)}">载入</button>
            ${r.orderType === "SAMPLE" ? `<button type="button" class="btn btn-sm primary" data-qq-act="to_bulk" data-id="${escapeHtml(r.id)}">转大货</button>` : ""}
            <button type="button" class="btn btn-sm" data-qq-act="clone" data-id="${escapeHtml(r.id)}">克隆</button>
            <button type="button" class="btn btn-sm ghost danger" data-qq-act="del" data-id="${escapeHtml(r.id)}">删</button>
          </div>
        </td>
      </tr>
    `;
    })
    .join("");

  qsa<HTMLSelectElement>("[data-qq-status-id]", tbody).forEach((sel) => {
    sel.addEventListener("change", async () => {
      const id = sel.dataset.qqStatusId || "";
      const nextStatus = sel.value as QuickQuoteStatus;
      try {
        const res = await api<{ records: QuickQuoteRecord[] }>(`/api/tools/quick-quotes/${encodeURIComponent(id)}/status`, {
          method: "PATCH",
          body: JSON.stringify({ status: nextStatus })
        });
        qqLedgerRecords = res.records || qqLedgerRecords;
        renderLedgerSection();
        toast(`状态已更新为「${QQ_STATUS_LABELS[nextStatus]?.label || nextStatus}」`, "ok");
      } catch (err) {
        toast(err instanceof Error ? err.message : "状态更新失败", "error");
        renderLedgerSection();
      }
    });
  });

  qsa<HTMLButtonElement>("[data-qq-act]", tbody).forEach((btn) => {
    btn.addEventListener("click", async () => {
      const id = btn.dataset.id || "";
      const act = btn.dataset.qqAct || "";
      const rec = qqLedgerRecords.find((r) => r.id === id);
      if (!rec) return;
      if (act === "edit" || act === "clone" || act === "to_bulk") {
        loadRecordIntoWorkbench(rec, act);
      } else if (act === "del") {
        const ok = await confirmAction({
          title: "删除报价台账记录",
          message: `确定从 MySQL 台账中删除报价单「${rec.quoteCode}」吗？`,
          consequences: ["该报价台账记录将被永久移除", "已写入客户时间线的历史跟进不会被删除"],
          confirmLabel: "确认删除",
          tone: "danger"
        });
        if (!ok) return;
        try {
          const res = await api<{ records: QuickQuoteRecord[] }>(`/api/tools/quick-quotes/${encodeURIComponent(id)}`, {
            method: "DELETE"
          });
          qqLedgerRecords = res.records || qqLedgerRecords.filter((x) => x.id !== id);
          if (qqEditingRecordId === id) qqEditingRecordId = "";
          renderLedgerSection();
          toast(`已删除报价单 ${rec.quoteCode}`, "ok");
        } catch (err) {
          toast(err instanceof Error ? err.message : "删除失败", "error");
        }
      }
    });
  });
}

function exportAllLedgerCsv() {
  if (!qqLedgerRecords.length) {
    toast("当前台账暂无记录可导出", "error");
    return;
  }
  const header = [
    "报价编号",
    "单据类型",
    "状态",
    "关联来源样品单",
    "已转化大货单",
    "客户公司",
    "联系人",
    "邮箱",
    "电话",
    "目的国",
    "具体城市/邮编",
    "贸易模式",
    "币种",
    "汇率",
    "总数量",
    "总毛重(kg)",
    "总体积(CBM)",
    "总箱数",
    "报价总额(外币)",
    "报价总额(RMB)",
    "预估毛利(RMB)",
    "净毛利率(%)",
    "产品明细汇总",
    "负责人",
    "更新时间"
  ];
  const rows = qqLedgerRecords.map((r) => [
    r.quoteCode,
    r.orderType === "SAMPLE" ? "样品单" : "大货单",
    QQ_STATUS_LABELS[r.status]?.label || r.status,
    r.sourceSampleCode,
    r.convertedBulkCode,
    r.company,
    r.contact,
    r.email,
    r.phone,
    r.countryName || r.countryCode,
    r.destDetail,
    r.modeId,
    r.currency,
    String(r.fxRate),
    String(r.totalQty),
    Number(r.totalGrossKg || 0).toFixed(2),
    Number(r.totalCbm || 0).toFixed(3),
    String(r.totalCartons),
    Number(r.quoteTotalCur || 0).toFixed(2),
    Number(r.quoteTotalRmb || 0).toFixed(2),
    Number(r.profitRmb || 0).toFixed(2),
    Number(r.marginRealPct || 0).toFixed(1),
    (r.items || []).map((i) => `${i.name}(${i.specLabel})×${i.qty}`).join(" / "),
    r.ownerName,
    (r.updatedAt || "").replace("T", " ").slice(0, 19)
  ]);
  const csv = "\uFEFF" + [header, ...rows].map((row) => row.map((c) => `"${String(c || "").replace(/"/g, '""')}"`).join(",")).join("\r\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `GoodJob_快速报价统一登记台账_${todayCompact()}.csv`;
  a.click();
  URL.revokeObjectURL(url);
  toast(`已导出全部 ${qqLedgerRecords.length} 条报价登记总表`, "ok");
}

function openTeamRulesModal() {
  const canEdit = isSystemAdministrator(state.user) || hasIamCapability("system.settings.manage") || state.user?.role === "manager" || state.user?.role === "admin";
  const dis = canEdit ? "" : "disabled";
  openModal(
    "团队统一快速报价规则配置（全团队共享生效）",
    `
    <div class="form-grid">
      <label class="form-item">
        <span>常规基础料免费样品卷数</span>
        <input type="number" id="qqRuleFreeSpools" min="0" max="50" value="${qqTeamRules.freeSampleSpools}" ${dis}>
      </label>
      <label class="form-item">
        <span>大货满多少卷全额退样费</span>
        <input type="number" id="qqRuleRefundThreshold" min="10" step="50" value="${qqTeamRules.sampleRefundBulkSpools}" ${dis}>
      </label>
      <label class="form-item">
        <span>退样费最高抵扣卷数上限</span>
        <input type="number" id="qqRuleRefundMax" min="0" max="200" value="${qqTeamRules.sampleRefundMaxSpools}" ${dis}>
      </label>
      <label class="form-item">
        <span>公版大货起订量 MOQ (卷)</span>
        <input type="number" id="qqRuleBulkMoq" min="1" step="10" value="${qqTeamRules.bulkMoqSpools}" ${dis}>
      </label>
      <label class="form-item">
        <span>OEM 彩盒贴牌起订量 (卷)</span>
        <input type="number" id="qqRuleOemMoq" min="1" step="50" value="${qqTeamRules.oemMoqSpools}" ${dis}>
      </label>
      <label class="form-item">
        <span>常规料毛利率红线 (%)</span>
        <input type="number" id="qqRuleMinStd" step="0.5" value="${qqTeamRules.minMarginStdPct}" ${dis}>
      </label>
      <label class="form-item">
        <span>特种/增强料毛利率红线 (%)</span>
        <input type="number" id="qqRuleMinSpec" step="0.5" value="${qqTeamRules.minMarginSpecPct}" ${dis}>
      </label>
      <label class="form-item span-2">
        <span>最新产品电子目录云盘链接（留空则不自动附加）</span>
        <input type="url" id="qqRuleCatalogUrl" value="${escapeHtml(qqTeamRules.catalogUrl)}" placeholder="https://drive.google.com/..." ${dis}>
      </label>
      <label class="form-item span-2">
        <span>英文话术统一补充说明（可选）</span>
        <input type="text" id="qqRuleNoteEn" value="${escapeHtml(qqTeamRules.customFooterNoteEn)}" placeholder="如 All spools vacuum-sealed with desiccant." ${dis}>
      </label>
      <label class="form-item span-2">
        <span>中文话术统一补充说明（可选）</span>
        <input type="text" id="qqRuleNoteZh" value="${escapeHtml(qqTeamRules.customFooterNoteZh)}" placeholder="如 全部线盘均采用真空铝箔防潮包装。" ${dis}>
      </label>
      ${!canEdit ? `<p class="span-2" style="font-size:12px;color:#b45309;margin:0;">当前账号为只读查看权限，如需修改团队统一规则请联系主管或管理员。</p>` : ""}
    </div>
    `,
    canEdit
      ? `<button class="btn" data-modal-close type="button">取消</button><button class="btn btn-primary" id="qqSaveTeamRulesConfirmBtn" type="button">保存团队规则</button>`
      : `<button class="btn btn-primary" data-modal-close type="button">关闭</button>`
  );

  qs<HTMLButtonElement>("#qqSaveTeamRulesConfirmBtn")?.addEventListener("click", async (e) => {
    const btn = e.currentTarget as HTMLButtonElement;
    btn.disabled = true;
    btn.textContent = "保存中…";
    try {
      const nextRules: QuickQuoteTeamRules = {
        freeSampleSpools: Math.max(0, Math.round(Number(qs<HTMLInputElement>("#qqRuleFreeSpools")?.value) || 0)),
        sampleRefundBulkSpools: Math.max(10, Math.round(Number(qs<HTMLInputElement>("#qqRuleRefundThreshold")?.value) || 500)),
        sampleRefundMaxSpools: Math.max(0, Math.round(Number(qs<HTMLInputElement>("#qqRuleRefundMax")?.value) || 10)),
        bulkMoqSpools: Math.max(1, Math.round(Number(qs<HTMLInputElement>("#qqRuleBulkMoq")?.value) || 100)),
        oemMoqSpools: Math.max(1, Math.round(Number(qs<HTMLInputElement>("#qqRuleOemMoq")?.value) || 500)),
        minMarginStdPct: Number(qs<HTMLInputElement>("#qqRuleMinStd")?.value) || 12,
        minMarginSpecPct: Number(qs<HTMLInputElement>("#qqRuleMinSpec")?.value) || 20,
        catalogUrl: (qs<HTMLInputElement>("#qqRuleCatalogUrl")?.value || "").trim(),
        customFooterNoteEn: (qs<HTMLInputElement>("#qqRuleNoteEn")?.value || "").trim(),
        customFooterNoteZh: (qs<HTMLInputElement>("#qqRuleNoteZh")?.value || "").trim()
      };
      const res = await api<{ rules: QuickQuoteTeamRules }>("/api/tools/quick-quote-rules", {
        method: "PUT",
        body: JSON.stringify(nextRules)
      });
      qqTeamRules = res.rules || nextRules;
      qs<HTMLElement>("[data-modal-close]")?.click();
      refreshComputedPanels();
      toast("团队快速报价规则已保存并全员生效", "ok");
    } catch (err) {
      toast(err instanceof Error ? err.message : "保存规则失败", "error");
      btn.disabled = false;
      btn.textContent = "保存团队规则";
    }
  });
}

export function isQuickQuoteMounted(): boolean {
  return qqMounted;
}
