// === CUSTOM: AI Product/TDS Structured Extractor + 3D Filament Glossary + Multilingual Pitch Generator UI ===
import { state } from "../prototype-api";
import { escapeHtml, qs } from "./shared";
import { api, toast } from "./ui";

interface GlossaryEntry {
  id: string;
  zh: string;
  en: string;
  de?: string;
  es?: string;
  category: string;
  note?: string;
  isBuiltin?: boolean;
}

interface ParsedProductCandidate {
  sku: string;
  nameZh: string;
  nameEn: string;
  category: string;
  costRmb: number;
  moq: number;
  diameter: string;
  spoolWeight: string;
  nozzleTemp: string;
  bedTemp: string;
  hdt: string;
  tensileStrength: string;
  certifications: string;
  hsCode: string;
  notes: string;
}

const aktState = {
  tab: "parser" as "parser" | "glossary" | "pitch",
  supplierCode: "KLD",
  rawText: "",
  parsing: false,
  committing: false,
  parseTip: "",
  candidates: [] as ParsedProductCandidate[],
  glossary: [] as GlossaryEntry[],
  showAddGlossary: false,
  pitchProductText: "",
  pitchLang: "English",
  pitchChannel: "外贸开发信",
  pitchExtra: "",
  pitchOutput: "",
  pitchModel: "",
  pitching: false
};

export async function renderAiKnowledgeTools(containerSelector = "#tdsAiToolsMount"): Promise<void> {
  const host = qs<HTMLElement>(containerSelector);
  if (!host) return;

  if (!aktState.glossary.length) {
    const res = await api<{ ok: boolean; items: GlossaryEntry[] }>("/api/ai-tools/glossary").catch(() => null);
    if (res?.items) aktState.glossary = res.items;
  }

  draw(host);
}

function draw(host: HTMLElement) {
  const prods = state.products || [];

  const parserHtml = `
    <div style="display:grid;gap:10px;">
      <div style="font-size:12px;color:#475569;">
        上传供应商报价表（CSV/TXT/PDF）或直接粘贴 Excel/画册文本，AI 自动提取 <b>SKU、成本价、喷嘴/热床温度、HDT、拉伸强度、认证与 HS 编码</b>，人工核对后一键同步入「产品库」与「TDS 问答知识库」。
      </div>
      <div class="av-form-grid">
        <label>
          <span>关联供应商编码（如 KLD / CDW / QFS / APX / MTR / STK）</span>
          <input type="text" id="aktSupCode" value="${escapeHtml(aktState.supplierCode)}" placeholder="例如：KLD" />
        </label>
        <label>
          <span>上传本地文件（CSV / TXT / PDF，选填）</span>
          <input type="file" id="aktFileInput" accept=".csv,.txt,.md,.pdf,.tsv" />
        </label>
      </div>
      <label style="display:grid;gap:4px;font-size:12px;color:#475569;">
        <span>或直接粘贴供应商报价表 / TDS 参数文本（每行一款型号）</span>
        <textarea id="aktRawText" rows="4" style="border:1px solid #cbd5e1;border-radius:8px;padding:8px;font-size:12px;" placeholder="示例：&#10;PAHT-CF | 145元/kg | 1.75mm | 喷嘴 280-300°C | 热床 80-100°C | HDT 185°C | 拉伸 110 MPa | RoHS REACH&#10;PETG-CF | 78元/kg | 1.75mm | 喷嘴 240-260°C | 热床 70-80°C | HDT 76°C | RoHS MSDS">${escapeHtml(aktState.rawText)}</textarea>
      </label>
      <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
        <button type="button" class="btn primary" id="aktParseBtn" ${aktState.parsing ? "disabled" : ""}>${aktState.parsing ? "AI 结构化提取中..." : "🤖 AI 自动提取结构化参数"}</button>
        ${aktState.candidates.length ? `<button type="button" class="btn" id="aktCommitBtn" ${aktState.committing ? "disabled" : ""} style="background:#16a34a;color:#fff;border-color:#16a34a;">${aktState.committing ? "入库中..." : `✅ 确认入库全部 ${aktState.candidates.length} 款到产品库 & TDS`}</button>` : ""}
        ${aktState.parseTip ? `<span style="font-size:12px;color:#0f766e;">${escapeHtml(aktState.parseTip)}</span>` : ""}
      </div>

      ${aktState.candidates.length ? `
        <div style="overflow-x:auto;border:1px solid #e2e8f0;border-radius:9px;">
          <table class="p0-table">
            <thead>
              <tr><th>SKU</th><th>型号名 (中/英)</th><th>分类</th><th>成本 RMB</th><th>核心参数 (喷嘴/热床/HDT/拉伸)</th><th>认证 & HS</th><th>操作</th></tr>
            </thead>
            <tbody>
              ${aktState.candidates.map((c, idx) => `
                <tr>
                  <td><b>${escapeHtml(c.sku)}</b></td>
                  <td><div><b>${escapeHtml(c.nameZh)}</b></div><div style="font-size:11px;color:#64748b;">${escapeHtml(c.nameEn)}</div></td>
                  <td>${escapeHtml(c.category)}</td>
                  <td><b>${c.costRmb > 0 ? `¥${c.costRmb}` : "待填"}</b></td>
                  <td style="font-size:11.5px;">${escapeHtml([c.diameter, c.spoolWeight, c.nozzleTemp && `喷嘴 ${c.nozzleTemp}`, c.bedTemp && `热床 ${c.bedTemp}`, c.hdt && `HDT ${c.hdt}`, c.tensileStrength && `拉伸 ${c.tensileStrength}`].filter(Boolean).join(" · ") || "—")}</td>
                  <td style="font-size:11.5px;"><div>${escapeHtml(c.certifications)}</div><div style="color:#64748b;">HS: ${escapeHtml(c.hsCode)}</div></td>
                  <td><button type="button" class="btn btn-ghost danger nf-xs-btn" data-akt-rm-cand="${idx}">移除</button></td>
                </tr>
              `).join("")}
            </tbody>
          </table>
        </div>
      ` : ""}
    </div>
  `;

  const glossaryHtml = `
    <div style="display:grid;gap:10px;">
      <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">
        <span style="font-size:12px;color:#475569;">共 <b>${aktState.glossary.length}</b> 条 3D 打印耗材标准外贸术语——已自动注入「邮件人工接管回复」与「多语言卖点生成」，确保团队英文口径专业统一。</span>
        <button type="button" class="btn primary" id="aktToggleAddGl">${aktState.showAddGlossary ? "收起表单" : "+ 添加专业术语"}</button>
      </div>
      ${aktState.showAddGlossary ? `
        <div class="av-upload-box">
          <div class="av-form-grid">
            <label><span>中文术语 *</span><input type="text" id="aktGlZh" placeholder="如：碳纤增强尼龙" /></label>
            <label><span>标准英文 *</span><input type="text" id="aktGlEn" placeholder="如：Carbon Fiber Reinforced Nylon" /></label>
            <label><span>德文 DE（选填）</span><input type="text" id="aktGlDe" placeholder="如：Kohlefaserverstärktes Nylon" /></label>
            <label><span>西文 ES（选填）</span><input type="text" id="aktGlEs" placeholder="如：Nylon reforzado con fibra de carbono" /></label>
            <label><span>分类</span>
              <select id="aktGlCat">
                <option value="材质与型号">材质与型号</option>
                <option value="物性与打印">物性与打印</option>
                <option value="包装与质检">包装与质检</option>
                <option value="贸易与条款">贸易与条款</option>
              </select>
            </label>
            <label><span>使用说明</span><input type="text" id="aktGlNote" placeholder="如：不要翻成 plastic wire" /></label>
          </div>
          <div style="display:flex;justify-content:flex-end;margin-top:8px;">
            <button type="button" class="btn primary" id="aktSaveGlBtn">保存术语</button>
          </div>
        </div>
      ` : ""}
      <div style="overflow-x:auto;border:1px solid #e2e8f0;border-radius:9px;max-height:360px;overflow-y:auto;">
        <table class="p0-table">
          <thead><tr><th>分类</th><th>中文术语</th><th>标准英文 EN</th><th>德文 DE / 西文 ES</th><th>操作</th></tr></thead>
          <tbody>
            ${aktState.glossary.map((g) => `
              <tr>
                <td><span class="mm-badge grade-B">${escapeHtml(g.category)}</span></td>
                <td><b>${escapeHtml(g.zh)}</b>${g.note ? `<div style="font-size:11px;color:#64748b;">${escapeHtml(g.note)}</div>` : ""}</td>
                <td><b>${escapeHtml(g.en)}</b></td>
                <td style="font-size:11.5px;color:#475569;">${escapeHtml([g.de && `DE: ${g.de}`, g.es && `ES: ${g.es}`].filter(Boolean).join(" | ") || "—")}</td>
                <td>${!g.isBuiltin ? `<button type="button" class="btn btn-ghost danger nf-xs-btn" data-akt-del-gl="${escapeHtml(g.id)}">删除</button>` : `<span style="font-size:11px;color:#94a3b8;">内置</span>`}</td>
              </tr>
            `).join("")}
          </tbody>
        </table>
      </div>
    </div>
  `;

  const pitchHtml = `
    <div style="display:grid;gap:10px;">
      <div style="font-size:12px;color:#475569;">
        从产品库任选型号，严格按 <b>真实物性参数 + 公司术语表 + SOP 条款（7天有效 / T/T / 5卷免费样品）</b> 一键生成多语言开发信、LinkedIn 推文或 WhatsApp 推品话术。
      </div>
      <div class="av-form-grid">
        <label>
          <span>快速带入产品库型号</span>
          <select id="aktPitchProdSelect">
            <option value="">— 选择产品自动填入参数 —</option>
            ${prods.slice(0, 80).map((p) => `<option value="${escapeHtml(p.id)}">${escapeHtml(`${p.sku} · ${p.nameZh || p.nameEn}`)}</option>`).join("")}
          </select>
        </label>
        <label>
          <span>目标语言</span>
          <select id="aktPitchLang">
            ${["English", "Deutsch (德语)", "Español (西班牙语)", "Français (法语)", "日本語 (日语)", "Русский (俄语)", "العربية (阿拉伯语)"].map((l) => `<option value="${escapeHtml(l)}" ${aktState.pitchLang === l ? "selected" : ""}>${escapeHtml(l)}</option>`).join("")}
          </select>
        </label>
        <label>
          <span>投放渠道 / 文案风格</span>
          <select id="aktPitchChannel">
            ${["外贸开发信", "LinkedIn 专业推文", "WhatsApp 简短推品", "独立站产品卖点 (Bullet Points)"].map((c) => `<option value="${escapeHtml(c)}" ${aktState.pitchChannel === c ? "selected" : ""}>${escapeHtml(c)}</option>`).join("")}
          </select>
        </label>
        <label>
          <span>额外强调卖点（选填）</span>
          <input type="text" id="aktPitchExtra" value="${escapeHtml(aktState.pitchExtra)}" placeholder="如：重点强调欧美 DDP 门到门 & 支持 5 卷免费试样" />
        </label>
      </div>
      <label style="display:grid;gap:4px;font-size:12px;color:#475569;">
        <span>产品核心参数（已选产品自动带出，可补充修改）</span>
        <textarea id="aktPitchProdText" rows="3" style="border:1px solid #cbd5e1;border-radius:8px;padding:8px;font-size:12px;" placeholder="如：PAHT-CF 1.75mm 1kg Spool, HDT 185°C, Tensile 110 MPa, ±0.02mm tolerance, RoHS/REACH/MSDS">${escapeHtml(aktState.pitchProductText)}</textarea>
      </label>
      <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
        <button type="button" class="btn primary" id="aktGenPitchBtn" ${aktState.pitching ? "disabled" : ""}>${aktState.pitching ? "生成中..." : "🌐 一键生成多语言产品文案"}</button>
        ${aktState.pitchOutput ? `<button type="button" class="btn" id="aktCopyPitchBtn">📋 复制文案</button><span style="font-size:11.5px;color:#64748b;">引擎：${escapeHtml(aktState.pitchModel)}</span>` : ""}
      </div>
      ${aktState.pitchOutput ? `
        <pre style="margin:0;padding:12px 14px;border-radius:9px;background:#0f172a;color:#f8fafc;font-size:12px;line-height:1.6;white-space:pre-wrap;">${escapeHtml(aktState.pitchOutput)}</pre>
      ` : ""}
    </div>
  `;

  host.innerHTML = `
    <section class="p0-card" style="margin-top:14px;">
      <div class="p0-card-head">
        <div>
          <b>🚀 AI 资料中枢增强工具（结构化入库 · 3D耗材术语表 · 多语言卖点生成）</b>
          <small>上传供应商报价/TDS 自动入产品库，统一全团队英文术语口径，一键输出多语言推品文案</small>
        </div>
        <div class="mm-cfg-tabs" style="border-bottom:0;padding-bottom:0;">
          <button type="button" class="mm-cfg-tab ${aktState.tab === "parser" ? "is-active" : ""}" data-akt-tab="parser">1. AI 报价/TDS 提取入库</button>
          <button type="button" class="mm-cfg-tab ${aktState.tab === "glossary" ? "is-active" : ""}" data-akt-tab="glossary">2. 3D耗材术语表 (${aktState.glossary.length})</button>
          <button type="button" class="mm-cfg-tab ${aktState.tab === "pitch" ? "is-active" : ""}" data-akt-tab="pitch">3. 多语言卖点生成</button>
        </div>
      </div>
      <div class="p0-card-body">
        ${aktState.tab === "parser" ? parserHtml : aktState.tab === "glossary" ? glossaryHtml : pitchHtml}
      </div>
    </section>
  `;

  bindEvents(host);
}

function bindEvents(host: HTMLElement) {
  host.querySelectorAll<HTMLButtonElement>("[data-akt-tab]").forEach((btn) => {
    btn.addEventListener("click", () => {
      aktState.tab = (btn.dataset.aktTab || "parser") as typeof aktState.tab;
      draw(host);
    });
  });

  // Tab 1: Parser
  qs<HTMLInputElement>("#aktSupCode", host)?.addEventListener("input", (e) => {
    aktState.supplierCode = (e.target as HTMLInputElement).value.trim().toUpperCase();
  });
  qs<HTMLTextAreaElement>("#aktRawText", host)?.addEventListener("input", (e) => {
    aktState.rawText = (e.target as HTMLTextAreaElement).value;
  });
  qs<HTMLButtonElement>("#aktParseBtn", host)?.addEventListener("click", async () => {
    if (aktState.parsing) return;
    const fileInput = qs<HTMLInputElement>("#aktFileInput", host);
    const file = fileInput?.files?.[0];
    let contentBase64 = "";
    let fileName = "";
    if (file) {
      fileName = file.name;
      contentBase64 = await new Promise<string>((resolve) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ""));
        reader.onerror = () => resolve("");
        reader.readAsDataURL(file);
      });
    }
    if (!aktState.rawText.trim() && !contentBase64) {
      toast("请先粘贴供应商报价/TDS 文本，或选择本地文件");
      return;
    }
    aktState.parsing = true;
    draw(host);
    try {
      const res = await api<{ ok: boolean; items: ParsedProductCandidate[]; tip: string }>("/api/ai-tools/parse-product-doc", {
        method: "POST",
        body: JSON.stringify({ supplierCode: aktState.supplierCode, rawText: aktState.rawText, fileName, contentBase64 })
      });
      aktState.candidates = res.items || [];
      aktState.parseTip = res.tip || "";
      toast(res.tip || `已提取 ${aktState.candidates.length} 条产品`);
    } catch (err) {
      toast(err instanceof Error ? err.message : "AI 解析失败");
    } finally {
      aktState.parsing = false;
      draw(host);
    }
  });
  host.querySelectorAll<HTMLButtonElement>("[data-akt-rm-cand]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const idx = Number(btn.dataset.aktRmCand);
      aktState.candidates.splice(idx, 1);
      draw(host);
    });
  });
  qs<HTMLButtonElement>("#aktCommitBtn", host)?.addEventListener("click", async () => {
    if (!aktState.candidates.length || aktState.committing) return;
    aktState.committing = true;
    draw(host);
    try {
      const res = await api<{ ok: boolean; createdCount: number; updatedCount: number }>("/api/ai-tools/commit-products", {
        method: "POST",
        body: JSON.stringify({ supplierCode: aktState.supplierCode, items: aktState.candidates })
      });
      toast(`入库成功：新增 ${res.createdCount} 款，更新 ${res.updatedCount} 款（已同步至产品库与 TDS 问答）`);
      aktState.candidates = [];
      aktState.parseTip = `✅ 已成功入库 ${res.createdCount + res.updatedCount} 款产品`;
    } catch (err) {
      toast(err instanceof Error ? err.message : "入库失败");
    } finally {
      aktState.committing = false;
      draw(host);
    }
  });

  // Tab 2: Glossary
  qs<HTMLButtonElement>("#aktToggleAddGl", host)?.addEventListener("click", () => {
    aktState.showAddGlossary = !aktState.showAddGlossary;
    draw(host);
  });
  qs<HTMLButtonElement>("#aktSaveGlBtn", host)?.addEventListener("click", async () => {
    const zh = qs<HTMLInputElement>("#aktGlZh", host)?.value.trim() || "";
    const en = qs<HTMLInputElement>("#aktGlEn", host)?.value.trim() || "";
    if (!zh || !en) { toast("请填写中文术语与标准英文"); return; }
    const res = await api<{ items: GlossaryEntry[] }>("/api/ai-tools/glossary", {
      method: "POST",
      body: JSON.stringify({
        zh,
        en,
        de: qs<HTMLInputElement>("#aktGlDe", host)?.value.trim() || "",
        es: qs<HTMLInputElement>("#aktGlEs", host)?.value.trim() || "",
        category: qs<HTMLSelectElement>("#aktGlCat", host)?.value || "材质与型号",
        note: qs<HTMLInputElement>("#aktGlNote", host)?.value.trim() || ""
      })
    });
    aktState.glossary = res.items || [];
    aktState.showAddGlossary = false;
    toast("已保存专业术语");
    draw(host);
  });
  host.querySelectorAll<HTMLButtonElement>("[data-akt-del-gl]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const id = btn.dataset.aktDelGl || "";
      const res = await api<{ items: GlossaryEntry[] }>(`/api/ai-tools/glossary/${encodeURIComponent(id)}`, { method: "DELETE" });
      aktState.glossary = res.items || [];
      toast("已删除术语");
      draw(host);
    });
  });

  // Tab 3: Multilingual Pitch
  qs<HTMLSelectElement>("#aktPitchProdSelect", host)?.addEventListener("change", (e) => {
    const pid = (e.target as HTMLSelectElement).value;
    const p = (state.products || []).find((x) => x.id === pid);
    if (!p) return;
    aktState.pitchProductText = [
      `${p.nameEn || p.nameZh} (SKU: ${p.sku})`,
      p.category ? `Category: ${p.category}` : "",
      p.moq ? `MOQ: ${p.moq}` : "",
      p.certifications ? `Certifications: ${p.certifications}` : "",
      p.hsCode ? `HS Code: ${p.hsCode}` : ""
    ].filter(Boolean).join(" | ");
    draw(host);
  });
  qs<HTMLSelectElement>("#aktPitchLang", host)?.addEventListener("change", (e) => {
    aktState.pitchLang = (e.target as HTMLSelectElement).value;
  });
  qs<HTMLSelectElement>("#aktPitchChannel", host)?.addEventListener("change", (e) => {
    aktState.pitchChannel = (e.target as HTMLSelectElement).value;
  });
  qs<HTMLInputElement>("#aktPitchExtra", host)?.addEventListener("input", (e) => {
    aktState.pitchExtra = (e.target as HTMLInputElement).value;
  });
  qs<HTMLTextAreaElement>("#aktPitchProdText", host)?.addEventListener("input", (e) => {
    aktState.pitchProductText = (e.target as HTMLTextAreaElement).value;
  });
  qs<HTMLButtonElement>("#aktGenPitchBtn", host)?.addEventListener("click", async () => {
    if (!aktState.pitchProductText.trim() || aktState.pitching) {
      toast("请先选择产品或填写产品核心参数");
      return;
    }
    aktState.pitching = true;
    draw(host);
    try {
      const res = await api<{ ok: boolean; content: string; model: string }>("/api/ai-tools/multilingual-pitch", {
        method: "POST",
        body: JSON.stringify({
          productText: aktState.pitchProductText,
          language: aktState.pitchLang,
          channel: aktState.pitchChannel,
          extraNote: aktState.pitchExtra
        })
      });
      aktState.pitchOutput = res.content || "";
      aktState.pitchModel = res.model || "";
      toast("多语言文案已生成");
    } catch (err) {
      toast(err instanceof Error ? err.message : "生成失败");
    } finally {
      aktState.pitching = false;
      draw(host);
    }
  });
  qs<HTMLButtonElement>("#aktCopyPitchBtn", host)?.addEventListener("click", async () => {
    if (!aktState.pitchOutput) return;
    await navigator.clipboard.writeText(aktState.pitchOutput);
    toast("已复制多语言文案");
  });
}
