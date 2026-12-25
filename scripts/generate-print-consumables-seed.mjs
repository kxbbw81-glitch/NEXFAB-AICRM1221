/**
 * 将《三家打印耗材货盘合并去重总表_Starink_ASTA_ORINK.xlsx》转换为 CRM 产品库标准 Seed 模块
 * backend/src/print-consumables-catalog-seed.ts
 */
import fs from "node:fs";
import path from "node:path";
import XLSX from "xlsx-js-style";

const DEFAULT_EXCEL =
  "C:/Users/Administrator/.gemini/antigravity/brain/47e7d4c2-d852-4789-8274-80b6b1c41932/.user_uploaded/media_1798207437837_302af985.xlsx";

const excelPath = path.resolve(process.argv[2] || DEFAULT_EXCEL);
const outPath = path.resolve("backend/src/print-consumables-catalog-seed.ts");

const SUPPLIER_META = [
  { match: /starink/i, code: "STK", shortName: "Starink", supplierName: "STK Starink" },
  { match: /asta/i, code: "AST", shortName: "ASTA", supplierName: "AST ASTA" },
  { match: /orink/i, code: "ORK", shortName: "ORINK", supplierName: "ORK ORINK" }
];

const CATEGORY_META = {
  "硒鼓 / 碳粉盒": {
    category: "传统打印耗材 · 硒鼓/碳粉盒",
    catCode: "TC",
    unit: "pcs",
    hsCode: "8443999090",
    moq: 50,
    enFallback: "Toner Cartridge"
  },
  "墨盒": {
    category: "传统打印耗材 · 墨盒",
    catCode: "IJ",
    unit: "pcs",
    hsCode: "8443999090",
    moq: 50,
    enFallback: "Inkjet Cartridge"
  },
  "墨水 / 填充墨水": {
    category: "传统打印耗材 · 墨水",
    catCode: "IK",
    unit: "bottle",
    hsCode: "3215190000",
    moq: 100,
    enFallback: "Refill Ink"
  },
  "打印机": {
    category: "传统打印耗材 · 打印机",
    catCode: "PR",
    unit: "unit",
    hsCode: "8443321300",
    moq: 5,
    enFallback: "Printer"
  },
  "标签": {
    category: "传统打印耗材 · 标签",
    catCode: "LB",
    unit: "roll",
    hsCode: "4821100000",
    moq: 100,
    enFallback: "Label Tape"
  },
  "碳粉": {
    category: "传统打印耗材 · 碳粉",
    catCode: "RT",
    unit: "bottle",
    hsCode: "3707902000",
    moq: 50,
    enFallback: "Refill Toner"
  }
};

function clean(v) {
  return String(v ?? "").replace(/\r?\n+/g, " ").replace(/\s+/g, " ").trim();
}

function isMeaningful(v) {
  const s = clean(v);
  return Boolean(s && !/^(见备注\/待补充|见产品\/系列名称|未标明\/全球|未标明\/通用|未标明|-|N\/A)$/i.test(s));
}

const wb = XLSX.readFile(excelPath);
const sheetName = wb.SheetNames.find((n) => n.includes("全量明细")) || wb.SheetNames[1] || wb.SheetNames[0];
const rows = XLSX.utils.sheet_to_json(wb.Sheets[sheetName], { defval: "" });

const seqBySupplier = new Map();
const seenSkus = new Set();
const items = [];

for (let i = 0; i < rows.length; i += 1) {
  const r = rows[i];
  const supplierRaw = clean(r["供应商"]);
  const catZh = clean(r["品类（中文）"]);
  const catEn = clean(r["品类（英文）"]);
  const prodName = clean(r["产品名称 / 型号"]);
  const brand = clean(r["识别品牌"]);
  const compat = clean(r["兼容机型 / OEM型号 / 规格"]);
  const region = clean(r["适用区域"]);
  const yieldStr = clean(r["印量标识"]);
  const chipStatus = clean(r["芯片状态"]);
  const verifyStatus = clean(r["核实/来源状态"]);
  const remark = clean(r["备注与数据溯源"]);
  const sourceSheet = clean(r["原始来源表"]);

  if (!prodName) continue;

  const sup = SUPPLIER_META.find((m) => m.match.test(supplierRaw)) || {
    code: "PRT",
    shortName: supplierRaw || "Supplier",
    supplierName: supplierRaw || "打印耗材供应商"
  };
  const cat = CATEGORY_META[catZh] || {
    category: `传统打印耗材 · ${catZh || "其他"}`,
    catCode: "OT",
    unit: "pcs",
    hsCode: "8443999090",
    moq: 50,
    enFallback: catEn || "Print Consumable"
  };

  const nextSeq = (seqBySupplier.get(sup.code) || 0) + 1;
  seqBySupplier.set(sup.code, nextSeq);
  const sku = `${sup.code}-${cat.catCode}-${String(nextSeq).padStart(3, "0")}`;
  if (seenSkus.has(sku)) throw new Error(`Duplicate SKU generated: ${sku}`);
  seenSkus.add(sku);

  const brandClean = isMeaningful(brand) ? brand : "";
  const compatClean = isMeaningful(compat) ? compat : "";
  const regionClean = isMeaningful(region) ? region : "";

  const nameZh = `${prodName}（${catZh || "打印耗材"}）`.slice(0, 200);
  const nameEn = prodName.slice(0, 200);
  const model = (compatClean || prodName).slice(0, 200);

  const sizeSpecParts = [];
  if (compatClean) sizeSpecParts.push(`兼容/OEM: ${compatClean}`);
  if (yieldStr) sizeSpecParts.push(`印量: ${yieldStr}`);
  if (chipStatus) sizeSpecParts.push(`芯片: ${chipStatus}`);
  if (regionClean) sizeSpecParts.push(`区域: ${regionClean}`);
  const sizeSpec = sizeSpecParts.join(" | ").slice(0, 200);

  const descZhParts = [
    `供应商：${supplierRaw || sup.supplierName}`,
    brandClean ? `适配品牌：${brandClean}` : "",
    compatClean ? `兼容机型/OEM：${compatClean}` : "",
    regionClean ? `适用区域：${regionClean}` : "",
    yieldStr ? `印量标识：${yieldStr}` : "",
    chipStatus ? `芯片状态：${chipStatus}` : "",
    verifyStatus ? `核实状态：${verifyStatus}` : "",
    remark ? `备注溯源：${remark}` : "",
    sourceSheet ? `来源表：${sourceSheet}` : ""
  ].filter(Boolean);

  const descEnParts = [
    `Supplier: ${sup.shortName}`,
    `Category: ${catEn || cat.enFallback}`,
    brandClean ? `Brand: ${brandClean}` : "",
    compatClean ? `Compatible/OEM: ${compatClean}` : "",
    regionClean ? `Region: ${regionClean}` : "",
    yieldStr ? `Yield: ${yieldStr}` : "",
    chipStatus ? `Chip: ${chipStatus}` : ""
  ].filter(Boolean);

  const rawTags = [
    "传统打印耗材",
    sup.shortName,
    catZh,
    brandClean,
    regionClean ? `区域:${regionClean}` : "",
    chipStatus ? `芯片:${chipStatus}` : ""
  ].filter(Boolean);
  const tags = Array.from(new Set(rawTags)).map((t) => t.slice(0, 60)).slice(0, 12);

  items.push({
    seedKey: `${sup.code.toLowerCase()}_${String(nextSeq).padStart(3, "0")}`,
    sku,
    nameZh,
    nameEn,
    model,
    category: cat.category,
    unit: cat.unit,
    price: 0,
    currency: "USD",
    costPrice: 0,
    costCurrency: "CNY",
    hsCode: cat.hsCode,
    supplierName: sup.supplierName,
    moq: cat.moq,
    sizeSpec,
    descriptionZh: descZhParts.join("｜").slice(0, 3900),
    descriptionEn: descEnParts.join(" | ").slice(0, 3900),
    tags
  });
}

const header = `// Auto-generated from 三家打印耗材货盘合并去重总表_Starink_ASTA_ORINK.xlsx (${items.length} unique SKUs: Starink 200 / ASTA 18 / ORINK 3)
export interface PrintConsumableSeedItem {
  seedKey: string;
  sku: string;
  nameZh: string;
  nameEn: string;
  model: string;
  category: string;
  unit: string;
  price: number;
  currency: string;
  costPrice: number;
  costCurrency: string;
  hsCode: string;
  supplierName: string;
  moq: number;
  sizeSpec: string;
  descriptionZh: string;
  descriptionEn: string;
  tags: string[];
}

export const PRINT_CONSUMABLES_CATALOG_VERSION = "v1.0-starink-asta-orink";
export const PRINT_CONSUMABLES_CATALOG_SEED: PrintConsumableSeedItem[] = ${JSON.stringify(items, null, 2)};
`;

fs.writeFileSync(outPath, header, "utf8");
console.log(`Generated ${items.length} SKUs -> ${outPath}`);
console.log("Supplier counts:", Object.fromEntries(seqBySupplier));
