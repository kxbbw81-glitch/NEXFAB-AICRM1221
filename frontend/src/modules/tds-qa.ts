/**
 * === CUSTOM: P1 TDS & 产品知识库严格溯源问答视图 + 官方 13 款完整 TDS 物性表 & 公司收款资料 ===
 */
import { escapeHtml, qs } from "./shared";
import { api, toast } from "./ui";
import { renderAiKnowledgeTools } from "./ai-knowledge-tools";

interface OfficialTdsMaterial {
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

interface TdsSummaryResponse {
  catalogSkuCount: number;
  officialTdsCount?: number;
  crmProductCount: number;
  approvedDocCount: number;
  aiEnabled: boolean;
  sampleQuestions: string[];
  companyInfo?: {
    brand: string;
    companyNameZh: string;
    companyNameEn: string;
    email: string;
    whatsappWechat: string;
    website: string;
    factoryAddressZh: string;
    factoryAddressEn: string;
    disclaimer: string;
  };
  bankInfo?: {
    label: string;
    accountName: string;
    accountNumber: string;
    bankName: string;
    swiftBic: string;
    swiftBic11: string;
    sortCode: string;
    branchCode: string;
    bankAddress: string;
    paymentMethod: string;
    notes: string;
    formattedText: string;
  };
  officialTdsMaterials?: OfficialTdsMaterial[];
}

interface TdsCitation {
  index: number;
  sourceType: "SKU_TDS" | "CRM_PRODUCT" | "KNOWLEDGE_DOC";
  sourceId: string;
  title: string;
  snippet: string;
}

interface TdsAskResponse {
  grounded: boolean;
  refused: boolean;
  mode: string;
  answer: string;
  citations: TdsCitation[];
}

let lastQuestion = "";
let lastResponse: TdsAskResponse | null = null;
let isAsking = false;
let tdsCategoryFilter = "ALL";

function formatEnglishTdsCopy(m: OfficialTdsMaterial, disclaimer?: string): string {
  return [
    `NexFab Official Technical Data Sheet (TDS) — ${m.code} ${m.nameEn}`,
    `Category: ${m.category}`,
    `Physical: Density ${m.density} g/cm³ | MFR ${m.mfr} | Tg ${m.tg}°C | Tm ${m.tm}°C | Water Absorption ${m.waterAbsorption}`,
    `Thermal: HDT (0.45 MPa) ${m.hdt045}°C | HDT (1.8 MPa) ${m.hdt18}°C`,
    `Mechanical: Tensile Strength XY ${m.tensileStrengthXY} MPa (Z ${m.tensileStrengthZ} MPa) | Tensile Modulus ${m.tensileModulusXY} MPa | Elongation ${m.elongationXY}`,
    `Flexural & Impact: Flexural Strength ${m.flexuralStrengthXY} MPa | Flexural Modulus ${m.flexuralModulusXY} MPa | Impact XY ${m.impactStrengthXY} kJ/m²`,
    `Print Settings: Nozzle ${m.nozzleTemp}°C | Bed ${m.bedTemp}°C | Chamber ${m.chamberTemp} | Speed ${m.printSpeed} mm/s | Fan ${m.coolingFan} | Nozzle ${m.nozzleMaterialSize}`,
    `Handling: Drying ${m.dryingCondition} | Bed Adhesion ${m.bedAdhesion} | Annealing ${m.annealingCondition}`,
    `Key Applications: ${m.applicationsEn}`,
    disclaimer ? `Note: ${disclaimer}` : ""
  ].filter(Boolean).join("\n");
}

export async function renderTdsQa(): Promise<void> {
  const host = qs<HTMLElement>("#tds-qa");
  if (!host) return;

  try {
    const summary = await api<TdsSummaryResponse>("/api/tds-qa/summary");
    const materials = summary.officialTdsMaterials || [];
    const categories = ["ALL", ...Array.from(new Set(materials.map((m) => m.category)))];
    const filteredMaterials =
      tdsCategoryFilter === "ALL" ? materials : materials.filter((m) => m.category === tdsCategoryFilter);

    host.innerHTML = `
      <div class="p0-wrap">
        <div class="p0-topbar">
          <div>
            <h1>TDS 产品物性库 & 严格溯源问答</h1>
            <p class="p0-sub">已导入 NexFab 官方 13 款耗材 30 项实测物性参数（PLA ～ PPA-CF15）+ 91-SKU 出口包装库；支持一键复制英文 TDS 与公司官方收款资料</p>
          </div>
          <div class="p0-actions">
            <span class="p0-badge ${summary.aiEnabled ? "green" : "blue"}">
              ${summary.aiEnabled ? "已接入大模型严格溯源模式" : "本地 TDS 知识检索模式（零幻觉）"}
            </span>
          </div>
        </div>

        <div class="p0-kpis">
          <div class="p0-kpi brand"><span>官方实验室 TDS 材质</span><b>${summary.officialTdsCount ?? materials.length}</b><small>含 30 项物理/力学/打印/烘干参数</small></div>
          <div class="p0-kpi"><span>标准 3D 耗材 SKU 库</span><b>${summary.catalogSkuCount}</b><small>含 HS 编码/净毛重/装箱</small></div>
          <div class="p0-kpi"><span>CRM 自定义产品</span><b>${summary.crmProductCount}</b></div>
          <div class="p0-kpi"><span>安全红线</span><b>100% 溯源</b><small>无依据直接拒答</small></div>
        </div>

        <div class="p0-card">
          <div class="p0-card-head">
            <b>向产品知识库提问</b>
            <small>支持查热变形 HDT、拉伸/弯曲强度、喷嘴/热床/腔温、烘干退火条件、HS 编码与装箱</small>
          </div>
          <div class="p0-card-body" style="display:grid;gap:12px;">
            <div style="display:flex;gap:8px;flex-wrap:wrap;">
              ${summary.sampleQuestions.map((q) => `
                <button type="button" class="btn secondary" data-sample-q="${escapeHtml(q)}" style="font-size:12px;">${escapeHtml(q)}</button>
              `).join("")}
            </div>
            <div style="display:flex;gap:8px;">
              <input type="text" id="tdsQaInput" placeholder="输入产品型号、材质、力学参数或打印烘干要求，如：PA6-CF 热变形温度和退火条件？" value="${escapeHtml(lastQuestion)}" style="flex:1;height:38px;padding:0 12px;border:1px solid var(--line,#cbd5e1);border-radius:8px;font-size:13px;" />
              <button type="button" class="btn" id="tdsQaAskBtn" ${isAsking ? "disabled" : ""}>${isAsking ? "检索中…" : "溯源问答"}</button>
            </div>
          </div>
        </div>

        ${lastResponse ? renderAnswerCard(lastResponse) : ""}

        ${materials.length ? `
          <div class="p0-card">
            <div class="p0-card-head" style="flex-wrap:wrap;gap:10px;">
              <div>
                <b>NexFab 官方 13 款耗材 TDS 物性总表（CRM_Import_Data）</b>
                <small style="margin-left:8px;">点击右侧按钮可一键复制标准英文 TDS 发给海外客户</small>
              </div>
              <div style="display:flex;gap:6px;flex-wrap:wrap;">
                ${categories.map((cat) => `
                  <button type="button" class="btn ${tdsCategoryFilter === cat ? "" : "secondary"}" data-tds-cat="${escapeHtml(cat)}" style="height:28px;font-size:11.5px;padding:0 10px;">
                    ${cat === "ALL" ? `全部 (${materials.length})` : escapeHtml(cat)}
                  </button>
                `).join("")}
              </div>
            </div>
            <div class="p0-card-body" style="overflow-x:auto;padding:0;">
              <table class="p0-table" style="min-width:1180px;">
                <thead>
                  <tr>
                    <th>编码 / 材质</th>
                    <th>分类</th>
                    <th>密度 / HDT(0.45)</th>
                    <th>拉伸 XY / Z (MPa)</th>
                    <th>弯曲强度 / 模量</th>
                    <th>喷嘴 / 热床 / 腔温</th>
                    <th>烘干 & 退火条件</th>
                    <th>典型应用</th>
                    <th>快捷操作</th>
                  </tr>
                </thead>
                <tbody>
                  ${filteredMaterials.map((m) => `
                    <tr>
                      <td>
                        <b>${escapeHtml(m.code)}</b><br/>
                        <span style="font-size:12px;color:#0f172a;font-weight:600;">${escapeHtml(m.nameEn)}</span>
                        <small style="display:block;color:#64748b;">${escapeHtml(m.nameZh)}</small>
                      </td>
                      <td><span class="p0-badge blue">${escapeHtml(m.category)}</span></td>
                      <td>
                        <div>${escapeHtml(m.density)} g/cm³</div>
                        <small style="color:#64748b;">HDT: ${escapeHtml(m.hdt045)}°C</small>
                      </td>
                      <td>
                        <b>${escapeHtml(m.tensileStrengthXY)}</b> / ${escapeHtml(m.tensileStrengthZ)}
                        <small style="display:block;color:#64748b;">伸长 ${escapeHtml(m.elongationXY)}</small>
                      </td>
                      <td>
                        <div>${escapeHtml(m.flexuralStrengthXY)} MPa</div>
                        <small style="color:#64748b;">模量 ${escapeHtml(m.flexuralModulusXY)}</small>
                      </td>
                      <td>
                        <div>${escapeHtml(m.nozzleTemp)}°C / ${escapeHtml(m.bedTemp)}°C</div>
                        <small style="color:#64748b;">${escapeHtml(m.chamberTemp)} · ${escapeHtml(m.nozzleMaterialSize)}</small>
                      </td>
                      <td>
                        <div style="font-size:11.5px;">烘: ${escapeHtml(m.dryingCondition)}</div>
                        <small style="color:#64748b;">退: ${escapeHtml(m.annealingCondition)}</small>
                      </td>
                      <td style="max-width:220px;font-size:11.5px;">
                        <div>${escapeHtml(m.applicationsZh)}</div>
                        <small style="color:#64748b;">${escapeHtml(m.applicationsEn)}</small>
                      </td>
                      <td>
                        <button type="button" class="btn secondary" data-copy-tds="${escapeHtml(m.code)}" style="height:28px;font-size:11.5px;white-space:nowrap;">复制英文TDS</button>
                      </td>
                    </tr>
                  `).join("")}
                </tbody>
              </table>
            </div>
          </div>
        ` : ""}

        ${(summary.companyInfo || summary.bankInfo) ? `
          <div class="p0-grid-2">
            ${summary.companyInfo ? `
              <div class="p0-card">
                <div class="p0-card-head">
                  <b>官方公司档案（中英文抬头）</b>
                  <button type="button" class="btn secondary" id="tdsCopyCompanyBtn" style="height:28px;font-size:11.5px;">复制公司英文资料</button>
                </div>
                <div class="p0-card-body" style="font-size:12.5px;display:grid;gap:6px;line-height:1.55;">
                  <div><strong>中文全称：</strong>${escapeHtml(summary.companyInfo.companyNameZh)}（品牌：${escapeHtml(summary.companyInfo.brand)}）</div>
                  <div><strong>英文全称：</strong>${escapeHtml(summary.companyInfo.companyNameEn)}</div>
                  <div><strong>联系邮箱 / WhatsApp：</strong>${escapeHtml(summary.companyInfo.email)} · ${escapeHtml(summary.companyInfo.whatsappWechat)}</div>
                  <div><strong>官网：</strong>${escapeHtml(summary.companyInfo.website)}</div>
                  <div><strong>工厂地址(ZH)：</strong>${escapeHtml(summary.companyInfo.factoryAddressZh)}</div>
                  <div><strong>工厂地址(EN)：</strong>${escapeHtml(summary.companyInfo.factoryAddressEn)}</div>
                </div>
              </div>
            ` : ""}
            ${summary.bankInfo ? `
              <div class="p0-card">
                <div class="p0-card-head">
                  <b>官方收款银行（香港摩根大通 · SWIFT / CHATS）</b>
                  <button type="button" class="btn secondary" id="tdsCopyBankBtn" style="height:28px;font-size:11.5px;">一键复制英文银行资料</button>
                </div>
                <div class="p0-card-body" style="font-size:12.5px;display:grid;gap:6px;line-height:1.55;">
                  <div><strong>Account Name：</strong>${escapeHtml(summary.bankInfo.accountName)}</div>
                  <div><strong>Account No.：</strong><b>${escapeHtml(summary.bankInfo.accountNumber)}</b>（Business Account）</div>
                  <div><strong>Bank Name：</strong>${escapeHtml(summary.bankInfo.bankName)}</div>
                  <div><strong>SWIFT / BIC：</strong><b>${escapeHtml(summary.bankInfo.swiftBic)}</b>（11位：${escapeHtml(summary.bankInfo.swiftBic11)}） | Sort: ${escapeHtml(summary.bankInfo.sortCode)} | Branch: ${escapeHtml(summary.bankInfo.branchCode)}</div>
                  <div><strong>Bank Address：</strong>${escapeHtml(summary.bankInfo.bankAddress)}</div>
                  <div style="color:#b45309;"><strong>付款附言要求：</strong>${escapeHtml(summary.bankInfo.notes)}</div>
                </div>
              </div>
            ` : ""}
          </div>
        ` : ""}
        <div id="tdsAiToolsMount"></div>
      </div>
    `;

    void renderAiKnowledgeTools("#tdsAiToolsMount");

    const submitQuestion = async (q: string) => {
      const trimmed = q.trim();
      if (!trimmed || isAsking) return;
      lastQuestion = trimmed;
      isAsking = true;
      void renderTdsQa();
      try {
        lastResponse = await api<TdsAskResponse>("/api/tds-qa/ask", {
          method: "POST",
          body: JSON.stringify({ question: trimmed })
        });
      } catch (err) {
        toast(err instanceof Error ? err.message : "知识库问答请求失败", "error");
      } finally {
        isAsking = false;
        void renderTdsQa();
      }
    };

    host.querySelector("#tdsQaAskBtn")?.addEventListener("click", () => {
      const val = qs<HTMLInputElement>("#tdsQaInput", host)?.value || "";
      void submitQuestion(val);
    });
    qs<HTMLInputElement>("#tdsQaInput", host)?.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        void submitQuestion((e.currentTarget as HTMLInputElement).value);
      }
    });
    host.querySelectorAll<HTMLButtonElement>("[data-sample-q]").forEach((btn) => {
      btn.addEventListener("click", () => {
        void submitQuestion(btn.dataset.sampleQ || "");
      });
    });
    host.querySelectorAll<HTMLButtonElement>("[data-tds-cat]").forEach((btn) => {
      btn.addEventListener("click", () => {
        tdsCategoryFilter = btn.dataset.tdsCat || "ALL";
        void renderTdsQa();
      });
    });
    host.querySelectorAll<HTMLButtonElement>("[data-copy-tds]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const code = btn.dataset.copyTds || "";
        const found = materials.find((x) => x.code === code);
        if (!found) return;
        const txt = formatEnglishTdsCopy(found, summary.companyInfo?.disclaimer);
        void navigator.clipboard?.writeText(txt).then(
          () => toast(`已复制 ${found.code} (${found.nameEn}) 标准英文 TDS`),
          () => toast("复制失败，请手动选中复制", "error")
        );
      });
    });
    host.querySelector("#tdsCopyBankBtn")?.addEventListener("click", () => {
      if (!summary.bankInfo?.formattedText) return;
      void navigator.clipboard?.writeText(summary.bankInfo.formattedText).then(
        () => toast("已复制香港摩根大通完整英文银行收款资料"),
        () => toast("复制失败", "error")
      );
    });
    host.querySelector("#tdsCopyCompanyBtn")?.addEventListener("click", () => {
      const c = summary.companyInfo;
      if (!c) return;
      const txt = [
        `Company: ${c.companyNameEn} (Brand: ${c.brand})`,
        `Address: ${c.factoryAddressEn}`,
        `Email: ${c.email} | WhatsApp/WeChat: ${c.whatsappWechat}`,
        `Website: ${c.website}`
      ].join("\n");
      void navigator.clipboard?.writeText(txt).then(
        () => toast("已复制官方公司英文抬头资料"),
        () => toast("复制失败", "error")
      );
    });
  } catch (err) {
    host.innerHTML = `<div class="p0-wrap"><div class="p0-card"><div class="p0-card-body">加载失败：${escapeHtml(err instanceof Error ? err.message : String(err))}</div></div></div>`;
  }
}

function renderAnswerCard(res: TdsAskResponse): string {
  return `
    <div class="p0-card" style="border-color:${res.refused ? "#f59e0b" : "#10b981"};">
      <div class="p0-card-head" style="background:${res.refused ? "#fffbeb" : "#ecfdf5"};">
        <b>${res.refused ? "已触发防幻觉拒答（资料未覆盖）" : "溯源回答"}</b>
        <small>模式：${escapeHtml(res.mode)} · 引用 ${res.citations.length} 条依据</small>
      </div>
      <div class="p0-card-body" style="display:grid;gap:12px;">
        <div style="white-space:pre-wrap;font-size:13.5px;line-height:1.65;color:#0f172a;">${escapeHtml(res.answer)}</div>
        ${res.citations.length ? `
          <div style="border-top:1px solid var(--line,#e2e8f0);padding-top:10px;display:grid;gap:8px;">
            <strong style="font-size:12px;color:#475569;">引用来源证据：</strong>
            ${res.citations.map((c) => `
              <div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;padding:8px 10px;">
                <div style="font-size:12px;font-weight:600;color:#0f172a;">[${c.index}] ${escapeHtml(c.title)} <span class="p0-badge gray" style="margin-left:6px;">${escapeHtml(c.sourceType)}</span></div>
                <pre style="margin:6px 0 0;white-space:pre-wrap;font-family:inherit;font-size:11.5px;color:#475569;">${escapeHtml(c.snippet)}</pre>
              </div>
            `).join("")}
          </div>
        ` : ""}
      </div>
    </div>
  `;
}
