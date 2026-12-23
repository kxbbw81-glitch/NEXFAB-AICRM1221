// === CUSTOM: NexFab Official Company Profile, JPMorgan HK Bank Info & 13-Material TDS Database ===

export interface NexfabCompanyInfo {
  brand: string;
  companyNameZh: string;
  companyNameEn: string;
  email: string;
  altEmail: string;
  whatsappWechat: string;
  website: string;
  factoryAddressZh: string;
  factoryAddressEn: string;
  disclaimer: string;
}

export interface NexfabBankAccount {
  label: string;
  accountName: string;
  accountNumber: string;
  bankName: string;
  swiftBic: string;
  swiftBic11: string;
  sortCode: string;
  branchCode: string;
  bankAddress: string;
  countryRegion: string;
  accountType: string;
  paymentMethod: string;
  notes: string;
  formattedText: string;
}

export interface NexfabOfficialTdsMaterial {
  code: string;
  nameEn: string;
  nameZh: string;
  category: string;
  density: string;
  mfr: string;
  tg: string;
  tm: string;
  hdt045: string;
  hdt18: string;
  waterAbsorption: string;
  tensileStrengthXY: string;
  tensileStrengthZ: string;
  tensileModulusXY: string;
  elongationXY: string;
  flexuralStrengthXY: string;
  flexuralModulusXY: string;
  impactStrengthXY: string;
  impactStrengthZ: string;
  nozzleTemp: string;
  bedTemp: string;
  chamberTemp: string;
  printSpeed: string;
  coolingFan: string;
  nozzleMaterialSize: string;
  dryingCondition: string;
  bedAdhesion: string;
  annealingCondition: string;
  applicationsEn: string;
  applicationsZh: string;
}

export const NEXFAB_COMPANY_INFO: NexfabCompanyInfo = {
  brand: "NexFab",
  companyNameZh: "中山铸融智能科技有限公司",
  companyNameEn: "Zhongshan Zhurong Intelligent Technology Co., Ltd.",
  email: "xuwei@nexfab3d.com",
  altEmail: "kxbbw81@gmail.com",
  whatsappWechat: "+86 185 2022 1190",
  website: "https://www.nexfab3d.com/",
  factoryAddressZh: "广东省中山市坦洲镇晓阳路 7-1 号 H 栋 419-1 室",
  factoryAddressEn:
    "Room 419-1, Block H, No. 7-1 Xiaoyang Road, Tanzhou Town, Zhongshan City, Guangdong Province, P.R. China",
  disclaimer:
    "Typical engineering reference values listed are based on standardized test specimens and internal/industry benchmarks. Actual 3D printed part performance varies depending on printer hardware, slicing parameters, print orientation, moisture conditioning, and operating environment. Users are responsible for verifying suitability for specific end-use applications."
};

export const NEXFAB_BANK_ACCOUNT: NexfabBankAccount = {
  label: "JPMorgan Chase Bank N.A., Hong Kong Branch (Global USD/SWIFT/CHATS)",
  accountName: "Zhongshan Zhurong Intelligent Technology Co., Ltd.",
  accountNumber: "63004821699",
  bankName: "JPMorgan Chase Bank N.A., Hong Kong Branch",
  swiftBic: "CHASHKHH",
  swiftBic11: "CHASHKHHXXX",
  sortCode: "007",
  branchCode: "863",
  bankAddress: "18/F, 20/F, 22-29/F, CHATER HOUSE, 8 CONNAUGHT ROAD CENTRAL, HONG KONG",
  countryRegion: "Hong Kong (China)",
  accountType: "Business Account",
  paymentMethod: "SWIFT (Wire Transfer/T/T, 1-3 business days) / Hong Kong Local CHATS (1 business day)",
  notes: "Please include [Buyer's Name, Invoice/Contract Number, and Product Name] in the memo or note section when making the payment.",
  formattedText: [
    "Beneficiary / Account Name: Zhongshan Zhurong Intelligent Technology Co., Ltd.",
    "Account Number: 63004821699 (Business Account)",
    "Bank Name: JPMorgan Chase Bank N.A., Hong Kong Branch",
    "SWIFT / BIC: CHASHKHH (CHASHKHHXXX if 11 characters required)",
    "Sort Code: 007 | Branch Code: 863 | Country/Region: Hong Kong (China)",
    "Bank Address: 18/F, 20/F, 22-29/F, CHATER HOUSE, 8 CONNAUGHT ROAD CENTRAL, HONG KONG",
    "Payment Method: SWIFT (T/T, 1-3 business days) or Hong Kong local CHATS (1 business day)",
    "Remittance Note: Please include [Buyer's Name, Invoice/Contract Number, and Product Name] in the payment memo."
  ].join("\n")
};

export const NEXFAB_OFFICIAL_TDS_MATERIALS: NexfabOfficialTdsMaterial[] = [
  {
    code: "NF-PLA",
    nameEn: "PLA",
    nameZh: "聚乳酸",
    category: "Standard / 通用",
    density: "1.24",
    mfr: "5–8 (190°C, 2.16kg)",
    tg: "55–60",
    tm: "165–175",
    hdt045: "55–60",
    hdt18: "50–55",
    waterAbsorption: "0.2–0.3%",
    tensileStrengthXY: "50–60",
    tensileStrengthZ: "35–42",
    tensileModulusXY: "2,800–3,200",
    elongationXY: "4–8%",
    flexuralStrengthXY: "75–85",
    flexuralModulusXY: "2,600–3,000",
    impactStrengthXY: "16–20 (unnotched)",
    impactStrengthZ: "8–12",
    nozzleTemp: "190–220",
    bedTemp: "45–60",
    chamberTemp: "Open (20–30°C)",
    printSpeed: "60–200",
    coolingFan: "100%",
    nozzleMaterialSize: "Brass / Hardened (≥0.4mm)",
    dryingCondition: "50°C, 4–6h (optional)",
    bedAdhesion: "Textured/Smooth PEI",
    annealingCondition: "Not recommended",
    applicationsEn: "Prototypes, visual models, light-duty indoor parts",
    applicationsZh: "原型验证、外观模型、常温轻载室内件"
  },
  {
    code: "NF-PLA-P",
    nameEn: "PLA+",
    nameZh: "增强聚乳酸",
    category: "Standard / 通用",
    density: "1.24",
    mfr: "6–10 (190°C, 2.16kg)",
    tg: "58–62",
    tm: "165–175",
    hdt045: "58–63",
    hdt18: "52–56",
    waterAbsorption: "0.2–0.3%",
    tensileStrengthXY: "55–65",
    tensileStrengthZ: "38–45",
    tensileModulusXY: "2,900–3,400",
    elongationXY: "6–12%",
    flexuralStrengthXY: "80–92",
    flexuralModulusXY: "2,700–3,200",
    impactStrengthXY: "22–28 (unnotched)",
    impactStrengthZ: "10–14",
    nozzleTemp: "200–225",
    bedTemp: "50–65",
    chamberTemp: "Open (20–30°C)",
    printSpeed: "60–200",
    coolingFan: "100%",
    nozzleMaterialSize: "Brass / Hardened (≥0.4mm)",
    dryingCondition: "50°C, 4–6h (optional)",
    bedAdhesion: "Textured/Smooth PEI",
    annealingCondition: "Not recommended",
    applicationsEn: "Tough functional prototypes, cosplay, consumer enclosures",
    applicationsZh: "高韧性功能原型、日常外壳、结构展示件"
  },
  {
    code: "NF-PLA-CF",
    nameEn: "PLA-CF",
    nameZh: "碳纤增强聚乳酸",
    category: "Composite / 复合材料",
    density: "1.26–1.29",
    mfr: "4–8 (210°C, 2.16kg)",
    tg: "58–62",
    tm: "165–175",
    hdt045: "60–65",
    hdt18: "54–58",
    waterAbsorption: "0.2–0.3%",
    tensileStrengthXY: "58–68",
    tensileStrengthZ: "34–40",
    tensileModulusXY: "4,500–5,500",
    elongationXY: "2.5–4.0%",
    flexuralStrengthXY: "85–100",
    flexuralModulusXY: "4,200–5,000",
    impactStrengthXY: "12–16 (unnotched)",
    impactStrengthZ: "6–9",
    nozzleTemp: "210–235",
    bedTemp: "50–65",
    chamberTemp: "Open (20–35°C)",
    printSpeed: "60–150",
    coolingFan: "50–100%",
    nozzleMaterialSize: "Hardened Steel (≥0.4mm)",
    dryingCondition: "55°C, 4–6h (recommended)",
    bedAdhesion: "Textured PEI",
    annealingCondition: "Not recommended",
    applicationsEn: "High-stiffness matte aesthetic parts, drone guards, light jigs",
    applicationsZh: "哑光高刚性外观件、无人机护罩、轻型定位治具"
  },
  {
    code: "NF-PETG",
    nameEn: "PETG",
    nameZh: "聚对苯二甲酸乙二醇酯-1,4-环己烷二甲醇酯",
    category: "Standard / 通用",
    density: "1.27",
    mfr: "18–22 (250°C, 2.16kg)",
    tg: "78–80",
    tm: "N/A (Amorphous)",
    hdt045: "68–70",
    hdt18: "62–65",
    waterAbsorption: "0.2–0.3%",
    tensileStrengthXY: "48–52",
    tensileStrengthZ: "32–36",
    tensileModulusXY: "2,000–2,200",
    elongationXY: "12–18%",
    flexuralStrengthXY: "68–74",
    flexuralModulusXY: "1,950–2,150",
    impactStrengthXY: "5.5–7.0 (notched)",
    impactStrengthZ: "3.0–4.0",
    nozzleTemp: "235–255",
    bedTemp: "70–80",
    chamberTemp: "Open (20–35°C)",
    printSpeed: "60–150",
    coolingFan: "30–60%",
    nozzleMaterialSize: "Brass / Hardened (≥0.4mm)",
    dryingCondition: "60°C, 4–6h (optional)",
    bedAdhesion: "Textured PEI",
    annealingCondition: "Not recommended",
    applicationsEn: "Indoor functional parts, snap-fits, chemical-resistant housings",
    applicationsZh: "常温室内功能件、轻载卡扣、耐弱酸碱外壳"
  },
  {
    code: "NF-PETG-CF",
    nameEn: "PETG-CF",
    nameZh: "碳纤增强 PETG",
    category: "Composite / 复合材料",
    density: "1.29",
    mfr: "14–18 (250°C, 2.16kg)",
    tg: "80–82",
    tm: "N/A (Amorphous)",
    hdt045: "78–82",
    hdt18: "72–75",
    waterAbsorption: "0.2–0.3%",
    tensileStrengthXY: "60–68",
    tensileStrengthZ: "34–38",
    tensileModulusXY: "4,200–4,800",
    elongationXY: "4.0–6.0%",
    flexuralStrengthXY: "85–95",
    flexuralModulusXY: "3,800–4,400",
    impactStrengthXY: "5.0–6.5 (notched)",
    impactStrengthZ: "2.8–3.5",
    nozzleTemp: "250–270",
    bedTemp: "75–85",
    chamberTemp: "Open (25–40°C)",
    printSpeed: "60–120",
    coolingFan: "20–50%",
    nozzleMaterialSize: "Hardened Steel (≥0.4mm)",
    dryingCondition: "65°C, 4–6h (recommended)",
    bedAdhesion: "Textured PEI",
    annealingCondition: "65–70°C, 2–3h (optional)",
    applicationsEn: "Low-warp rigid fixtures, drone frames, matte structural parts",
    applicationsZh: "低翘曲高刚性治具、无人机机架、哑光结构件"
  },
  {
    code: "NF-PETG-GF",
    nameEn: "PETG-GF",
    nameZh: "玻纤增强 PETG",
    category: "Composite / 复合材料",
    density: "1.32–1.35",
    mfr: "12–16 (250°C, 2.16kg)",
    tg: "80–82",
    tm: "N/A (Amorphous)",
    hdt045: "76–80",
    hdt18: "70–74",
    waterAbsorption: "0.2–0.3%",
    tensileStrengthXY: "55–62",
    tensileStrengthZ: "32–36",
    tensileModulusXY: "3,400–4,000",
    elongationXY: "4.5–6.5%",
    flexuralStrengthXY: "78–88",
    flexuralModulusXY: "3,200–3,800",
    impactStrengthXY: "6.0–7.5 (notched)",
    impactStrengthZ: "3.0–3.8",
    nozzleTemp: "245–265",
    bedTemp: "75–85",
    chamberTemp: "Open (25–40°C)",
    printSpeed: "50–120",
    coolingFan: "20–40%",
    nozzleMaterialSize: "Hardened Steel (≥0.4mm)",
    dryingCondition: "65°C, 4–6h (recommended)",
    bedAdhesion: "Textured PEI",
    annealingCondition: "65–70°C, 2–3h (optional)",
    applicationsEn: "Rigid colored enclosures, electrical brackets, industrial fixtures",
    applicationsZh: "高刚性彩色外壳、电气支架、通用工业夹具"
  },
  {
    code: "NF-ABS",
    nameEn: "ABS",
    nameZh: "丙烯腈-丁二烯-苯乙烯",
    category: "Engineering / 工程",
    density: "1.05",
    mfr: "34.2±3.8 (260°C, 2.16kg)",
    tg: "N/A",
    tm: "200",
    hdt045: "87",
    hdt18: "84",
    waterAbsorption: "0.65%",
    tensileStrengthXY: "33±3",
    tensileStrengthZ: "28±2",
    tensileModulusXY: "2,200±190",
    elongationXY: "10.5±1.0%",
    flexuralStrengthXY: "62±4",
    flexuralModulusXY: "1,880±110",
    impactStrengthXY: "39.3±3.6 (unnotched) / 21.5±2.2 (notched)",
    impactStrengthZ: "7.4±1.2",
    nozzleTemp: "240–270",
    bedTemp: "80–100",
    chamberTemp: "45–60°C (Enclosed)",
    printSpeed: "<300",
    coolingFan: "0–80%",
    nozzleMaterialSize: "Brass / Hardened (≥0.2mm)",
    dryingCondition: "80°C, 8h (Blast Oven)",
    bedAdhesion: "Engineering / PEI + Glue",
    annealingCondition: "80–90°C, 6–12h",
    applicationsEn: "Impact-resistant housings, automotive interior, mechanical parts",
    applicationsZh: "抗冲击外壳、汽车内饰件、机械结构件"
  },
  {
    code: "NF-ASA",
    nameEn: "ASA",
    nameZh: "丙烯腈-苯乙烯-丙烯酸酯",
    category: "Engineering / 工程",
    density: "1.07",
    mfr: "15–20 (220°C, 10kg)",
    tg: "98–102",
    tm: "N/A (Amorphous)",
    hdt045: "92–96",
    hdt18: "85–88",
    waterAbsorption: "0.2–0.3%",
    tensileStrengthXY: "42–46",
    tensileStrengthZ: "28–32",
    tensileModulusXY: "1,900–2,100",
    elongationXY: "15–25%",
    flexuralStrengthXY: "62–68",
    flexuralModulusXY: "1,850–2,050",
    impactStrengthXY: "8.5–11.0 (notched)",
    impactStrengthZ: "4.0–5.5",
    nozzleTemp: "250–270",
    bedTemp: "95–110",
    chamberTemp: "45–55°C (Enclosed)",
    printSpeed: "60–120",
    coolingFan: "0–20%",
    nozzleMaterialSize: "Brass / Hardened (≥0.4mm)",
    dryingCondition: "65°C, 4–6h (recommended)",
    bedAdhesion: "Smooth/Textured PEI + Glue",
    annealingCondition: "80°C, 2–4h",
    applicationsEn: "Outdoor UV-resistant enclosures, automotive exterior, marine parts",
    applicationsZh: "户外抗紫外线外壳、汽车外部件、船舶配件"
  },
  {
    code: "NF-TPU-95A",
    nameEn: "TPU 95A",
    nameZh: "热塑性聚氨酯 (95A)",
    category: "Flexible / 弹性体",
    density: "1.20",
    mfr: "5.2±0.3 (210°C, 2.16kg)",
    tg: "N/A",
    tm: "185",
    hdt045: "N/A",
    hdt18: "N/A",
    waterAbsorption: "1.16%",
    tensileStrengthXY: "29.6±0.6",
    tensileStrengthZ: "23.2±0.5",
    tensileModulusXY: "9.2±0.4",
    elongationXY: ">700%",
    flexuralStrengthXY: "N/A",
    flexuralModulusXY: "N/A",
    impactStrengthXY: "N/A",
    impactStrengthZ: "N/A",
    nozzleTemp: "220–240",
    bedTemp: "30–35 (or 45–60)",
    chamberTemp: "25–45°C (Open)",
    printSpeed: "<80",
    coolingFan: "100% (or 30–60%)",
    nozzleMaterialSize: "Direct Drive (No AMS)",
    dryingCondition: "70°C, 8h",
    bedAdhesion: "Textured PEI + PVP Glue",
    annealingCondition: "Not recommended",
    applicationsEn: "Seals, gaskets, vibration dampers, grippers, wear-resistant pads",
    applicationsZh: "密封圈、减震垫、机械手防滑夹垫、耐磨弹性件"
  },
  {
    code: "NF-PA6-CF",
    nameEn: "PA6-CF",
    nameZh: "碳纤增强尼龙 6",
    category: "Industrial / 工业级",
    density: "1.24",
    mfr: "12–18 (275°C, 5kg)",
    tg: "65–70 (dry)",
    tm: "220–225",
    hdt045: "190–205 (annealed) / 155–170 (unannealed)",
    hdt18: "165–180 (annealed)",
    waterAbsorption: "1.8–2.5% (eq)",
    tensileStrengthXY: "105–120",
    tensileStrengthZ: "42–50",
    tensileModulusXY: "7,500–8,800",
    elongationXY: "3.0–4.5%",
    flexuralStrengthXY: "155–175",
    flexuralModulusXY: "6,800–7,800",
    impactStrengthXY: "8.0–10.5 (notched)",
    impactStrengthZ: "4.0–5.2",
    nozzleTemp: "280–300",
    bedTemp: "80–100",
    chamberTemp: "45–60°C (Required)",
    printSpeed: "40–80",
    coolingFan: "0–20%",
    nozzleMaterialSize: "Hardened Steel (≥0.6mm)",
    dryingCondition: "80°C, 6–8h (Mandatory) + Dry Box",
    bedAdhesion: "Engineering Plate + PVP/Magigoo PA",
    annealingCondition: "90–100°C, 4–6h",
    applicationsEn: "High-temp jigs, metal replacement, EOAT, heavy-duty fixtures",
    applicationsZh: "高温工装夹具、以塑代钢结构件、机械臂末端执行器"
  },
  {
    code: "NF-PA12",
    nameEn: "PA12",
    nameZh: "尼龙 12",
    category: "Engineering / 工程",
    density: "1.01–1.03",
    mfr: "18–25 (275°C, 5kg)",
    tg: "45–50",
    tm: "178–180",
    hdt045: "110–125",
    hdt18: "85–95",
    waterAbsorption: "0.5–0.8% (eq)",
    tensileStrengthXY: "45–52",
    tensileStrengthZ: "35–42",
    tensileModulusXY: "1,600–1,900",
    elongationXY: "15–30%",
    flexuralStrengthXY: "60–72",
    flexuralModulusXY: "1,400–1,700",
    impactStrengthXY: "12–18 (notched)",
    impactStrengthZ: "6–9",
    nozzleTemp: "260–280",
    bedTemp: "80–100",
    chamberTemp: "40–50°C (Recommended)",
    printSpeed: "50–100",
    coolingFan: "0–30%",
    nozzleMaterialSize: "Brass / Hardened (≥0.4mm)",
    dryingCondition: "75°C, 6–8h (Mandatory)",
    bedAdhesion: "Engineering Plate + PVP/Magigoo PA",
    annealingCondition: "80–90°C, 4–6h",
    applicationsEn: "Low-moisture gears, bearings, fuel/oil-resistant housings",
    applicationsZh: "低吸湿齿轮、轴承、耐油耐化学工业零件"
  },
  {
    code: "NF-PA12-CF",
    nameEn: "PA12-CF",
    nameZh: "碳纤增强尼龙 12",
    category: "Industrial / 工业级",
    density: "1.18",
    mfr: "15–22 (275°C, 5kg)",
    tg: "50–55 (dry)",
    tm: "178–183",
    hdt045: "155–165 (annealed) / 130–140 (unannealed)",
    hdt18: "135–145 (annealed)",
    waterAbsorption: "0.4–0.6% (eq)",
    tensileStrengthXY: "82–95",
    tensileStrengthZ: "38–45",
    tensileModulusXY: "5,200–6,000",
    elongationXY: "4.5–6.5%",
    flexuralStrengthXY: "120–135",
    flexuralModulusXY: "4,600–5,400",
    impactStrengthXY: "9.5–12.0 (notched)",
    impactStrengthZ: "4.8–6.0",
    nozzleTemp: "270–290",
    bedTemp: "80–100",
    chamberTemp: "40–50°C (Recommended)",
    printSpeed: "50–100",
    coolingFan: "0–30%",
    nozzleMaterialSize: "Hardened Steel (≥0.6mm)",
    dryingCondition: "75°C, 6–8h (Mandatory) + Dry Box",
    bedAdhesion: "Engineering Plate + PVP/Magigoo PA",
    annealingCondition: "85–95°C, 4–6h",
    applicationsEn: "High-humidity precision parts, automotive/oil-exposed fixtures",
    applicationsZh: "高湿环境精密结构件、耐油传动件、低公差夹具"
  },
  {
    code: "NF-PPA-CF",
    nameEn: "PPA-CF (PPA-CF15)",
    nameZh: "碳纤增强半芳香族尼龙",
    category: "Ultra-Performance / 特种级",
    density: "1.28–1.32",
    mfr: "10–15 (300°C, 5kg)",
    tg: "120–130",
    tm: "300–310",
    hdt045: "225–245 (annealed)",
    hdt18: "205–220 (annealed)",
    waterAbsorption: "0.3–0.5% (eq)",
    tensileStrengthXY: "115–135",
    tensileStrengthZ: "45–55",
    tensileModulusXY: "9,000–11,000",
    elongationXY: "2.0–3.5%",
    flexuralStrengthXY: "170–195",
    flexuralModulusXY: "8,200–9,800",
    impactStrengthXY: "7.0–9.5 (notched)",
    impactStrengthZ: "3.5–4.8",
    nozzleTemp: "290–320",
    bedTemp: "100–115",
    chamberTemp: "55–65°C (Required)",
    printSpeed: "40–70",
    coolingFan: "0–15%",
    nozzleMaterialSize: "Hardened Steel / Ruby (≥0.6mm)",
    dryingCondition: "90°C, 8–12h (Mandatory) + Dry Box",
    bedAdhesion: "Engineering Plate + Magigoo HT/PA",
    annealingCondition: "120–140°C, 4–6h",
    applicationsEn: "Extreme heat tooling, wave-solder jigs, aerospace/auto brackets",
    applicationsZh: "超高温工装治具、波峰焊夹具、航空及汽车发动机周边支架"
  }
];
