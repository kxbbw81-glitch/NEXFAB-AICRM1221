/**
 * === CUSTOM: P1 TDS & 产品知识库严格溯源问答视图 (ported from AICRM-good) ===
 */
import { escapeHtml, qs } from "./shared";
import { api, toast } from "./ui";

interface TdsSummaryResponse {
  catalogSkuCount: number;
  crmProductCount: number;
  approvedDocCount: number;
  aiEnabled: boolean;
  sampleQuestions: string[];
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

export async function renderTdsQa(): Promise<void> {
  const host = qs<HTMLElement>("#tds-qa");
  if (!host) return;

  try {
    const summary = await api<TdsSummaryResponse>("/api/tds-qa/summary");

    host.innerHTML = `
      <div class="p0-wrap">
        <div class="p0-topbar">
          <div>
            <h1>TDS 产品知识库问答（严格溯源）</h1>
            <p class="p0-sub">仅依据 91-SKU 标准耗材库、CRM 产品参数与已审核文档作答；资料不足或未登记认证时明确拒答，严禁对外误报参数</p>
          </div>
          <div class="p0-actions">
            <span class="p0-badge ${summary.aiEnabled ? "green" : "blue"}">
              ${summary.aiEnabled ? "已接入大模型严格溯源模式" : "本地 TDS 知识检索模式（零幻觉）"}
            </span>
          </div>
        </div>

        <div class="p0-kpis">
          <div class="p0-kpi brand"><span>标准 3D 耗材 SKU 库</span><b>${summary.catalogSkuCount}</b><small>含 HS 编码/净毛重/装箱/认证</small></div>
          <div class="p0-kpi"><span>CRM 自定义产品</span><b>${summary.crmProductCount}</b></div>
          <div class="p0-kpi"><span>已审核知识文档</span><b>${summary.approvedDocCount}</b></div>
          <div class="p0-kpi"><span>安全红线</span><b>100% 溯源</b><small>无依据直接拒答</small></div>
        </div>

        <div class="p0-card">
          <div class="p0-card-head">
            <b>向产品知识库提问</b>
            <small>支持查材质参数、HS 编码、MOQ、认证合规、装箱体积与毛重</small>
          </div>
          <div class="p0-card-body" style="display:grid;gap:12px;">
            <div style="display:flex;gap:8px;flex-wrap:wrap;">
              ${summary.sampleQuestions.map((q) => `
                <button type="button" class="btn secondary" data-sample-q="${escapeHtml(q)}" style="font-size:12px;">${escapeHtml(q)}</button>
              `).join("")}
            </div>
            <div style="display:flex;gap:8px;">
              <input type="text" id="tdsQaInput" placeholder="输入产品型号、材质、认证或出口合规问题，如：PLA+ 高速耗材的 HS 编码和装箱规格？" value="${escapeHtml(lastQuestion)}" style="flex:1;height:38px;padding:0 12px;border:1px solid var(--line,#cbd5e1);border-radius:8px;font-size:13px;" />
              <button type="button" class="btn" id="tdsQaAskBtn" ${isAsking ? "disabled" : ""}>${isAsking ? "检索中…" : "溯源问答"}</button>
            </div>
          </div>
        </div>

        ${lastResponse ? renderAnswerCard(lastResponse) : ""}
      </div>
    `;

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

    qs<HTMLButtonElement>("#tdsQaAskBtn", host)?.addEventListener("click", () => {
      const val = qs<HTMLInputElement>("#tdsQaInput", host)?.value || "";
      void submitQuestion(val);
    });
    qs<HTMLInputElement>("#tdsQaInput", host)?.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        void submitQuestion((e.target as HTMLInputElement).value);
      }
    });
    host.querySelectorAll<HTMLButtonElement>("[data-sample-q]").forEach((btn) => {
      btn.addEventListener("click", () => {
        void submitQuestion(btn.dataset.sampleQ || "");
      });
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "加载产品知识库失败";
    toast(msg, "error");
    host.innerHTML = `<div class="p0-wrap"><div class="p0-empty">加载失败：${escapeHtml(msg)}</div></div>`;
  }
}

function renderAnswerCard(res: TdsAskResponse): string {
  return `
    <div class="p0-card">
      <div class="p0-card-head">
        <b>回答结果 ${res.refused ? `<span class="p0-badge red" style="margin-left:6px;">资料不足 / 未登记认证拒答</span>` : `<span class="p0-badge green" style="margin-left:6px;">已严格溯源</span>`}</b>
        <small>模式：${escapeHtml(res.mode)} · 引用来源 ${res.citations.length} 条</small>
      </div>
      <div class="p0-card-body" style="display:grid;gap:14px;">
        <div style="white-space:pre-wrap;line-height:1.65;font-size:13.5px;color:var(--ink,#0f172a);background:${res.refused ? "#fef2f2" : "#f8fafc"};padding:14px;border-radius:9px;border:1px solid ${res.refused ? "#fecaca" : "#e2e8f0"};">${escapeHtml(res.answer)}</div>

        ${res.citations.length > 0 ? `
          <div style="display:grid;gap:8px;">
            <b style="font-size:12.5px;color:var(--muted,#475569);">原始溯源证据（${res.citations.length}）</b>
            ${res.citations.map((c) => `
              <details style="border:1px solid var(--line,#e2e8f0);border-radius:8px;padding:8px 12px;background:#fff;">
                <summary style="cursor:pointer;font-size:12.5px;font-weight:600;color:var(--ink,#0f172a);">
                  [来源 ${c.index}] ${escapeHtml(c.title)} <span class="p0-badge gray" style="margin-left:6px;">${escapeHtml(c.sourceType)}</span>
                </summary>
                <pre style="margin:8px 0 0;white-space:pre-wrap;font-size:12px;color:#475569;font-family:inherit;line-height:1.5;">${escapeHtml(c.snippet)}</pre>
              </details>
            `).join("")}
          </div>
        ` : ""}
      </div>
    </div>
  `;
}
