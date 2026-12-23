// === CUSTOM: 09 单证中心 (QT/PI/SC/CI/PL) <-> 获客邮件 & 快速报价单智能联动 ===
import { activateNavView, state } from "../prototype-api";
import { escapeHtml, qs } from "./shared";
import { renderTradeDocuments, setDocumentType } from "./trade-documents/editor";
import { api, toast } from "./ui";

export type CoreDocType = "QUOTATION" | "PI" | "CONTRACT" | "CI" | "PL";

export interface DocTriggerItem {
  threadId: string;
  customerEmail: string;
  customerName: string;
  company: string;
  country: string;
  mailbox: string;
  lastMessageAt: string;
  subjectLatest: string;
  requestedDocTypes: CoreDocType[];
  primaryDocType: CoreDocType;
  evidenceSnippet: string;
  matchedQuote: {
    id: string;
    quoteNo: string;
    orderType: string;
    countryName: string;
    totalUsd: number;
    itemsCount: number;
    createdAt: string;
  } | null;
  existingDocsCount: number;
}

const DOC_LABELS: Record<CoreDocType, string> = {
  QUOTATION: "报价单 QT",
  PI: "形式发票 PI",
  CONTRACT: "销售合同 SC",
  CI: "商业发票 CI",
  PL: "装箱单 PL"
};

const MAIL_DOC_RULES: Array<{ type: CoreDocType; label: string; regex: RegExp }> = [
  { type: "PL", label: "装箱单 PL", regex: /\bpacking\s*list\b|\bp\/l\b|\bpl\b|装箱单|箱单|箱规明细/i },
  { type: "PI", label: "形式发票 PI", regex: /\bproforma\s*invoice\b|\bproforma\b|\bformal\s*pi\b|\bpi\b|形式发票/i },
  { type: "CI", label: "商业发票 CI", regex: /\bcommercial\s*invoice\b|\bcustoms\s*invoice\b|\bci\b|商业发票/i },
  { type: "CONTRACT", label: "销售合同 SC", regex: /\bsales\s*contract\b|\bformal\s*contract\b|销售合同|正式合同/i },
  { type: "QUOTATION", label: "报价单 QT", regex: /\bformal\s*quote\b|\bquotation\b|\bquote\s*sheet\b|\bprice\s*list\b|正式报价单|报价单/i }
];

export function detectMailDocRequests(
  subject: string,
  snippet: string,
  messages: Array<{ direction?: string; subject?: string; bodyText?: string }>
): { types: CoreDocType[]; primary: CoreDocType | null; evidence: string } {
  const found = new Set<CoreDocType>();
  let evidence = "";
  const inbound = [...messages].reverse().filter((m) => m.direction === "inbound").slice(0, 4);
  for (const m of inbound) {
    const text = `${m.subject || ""} ${m.bodyText || ""}`;
    for (const r of MAIL_DOC_RULES) {
      if (r.regex.test(text)) {
        found.add(r.type);
        if (!evidence) evidence = (m.bodyText || m.subject || "").replace(/\s+/g, " ").trim().slice(0, 120);
      }
    }
  }
  if (!found.size) {
    const hay = `${subject || ""} ${snippet || ""}`;
    for (const r of MAIL_DOC_RULES) {
      if (r.regex.test(hay)) {
        found.add(r.type);
        if (!evidence) evidence = (snippet || subject || "").trim().slice(0, 120);
      }
    }
  }
  const types = [...found];
  return { types, primary: types[0] || null, evidence };
}

export function openDocumentCenterWithType(docType: CoreDocType) {
  activateNavView("documents");
  window.setTimeout(() => {
    setDocumentType(docType);
    const tabBtn = qs<HTMLButtonElement>(`#documentTypeTabs [data-doc-type="${docType}"]`);
    if (tabBtn) tabBtn.click();
    void renderDocCenterBridge(docType);
  }, 60);
}

export async function generateDocumentFromTrigger(params: {
  docType: CoreDocType;
  threadId?: string;
  quoteId?: string;
  company?: string;
  customerName?: string;
  customerEmail?: string;
  country?: string;
}) {
  try {
    const res = await api<{
      ok: boolean;
      document: { id: string; type: CoreDocType; number: string };
      linkedQuoteNo?: string;
    }>("/api/documents/from-trigger", {
      method: "POST",
      body: JSON.stringify(params)
    });
    if (!res?.ok || !res.document) {
      toast("生成单证草稿失败");
      return;
    }
    const docsRes = await api<{ items?: unknown[]; documents?: unknown[] }>("/api/documents").catch(() => null);
    const list = (docsRes?.items || docsRes?.documents || null) as typeof state.tradeDocuments | null;
    if (Array.isArray(list)) {
      state.tradeDocuments = list;
    }
    state.selectedDocumentId = res.document.id;
    activateNavView("documents");
    window.setTimeout(() => {
      setDocumentType(res.document.type);
      renderTradeDocuments(state.tradeDocuments);
      void renderDocCenterBridge(res.document.type);
    }, 80);
    toast(
      res.linkedQuoteNo
        ? `已关联快速报价单 ${res.linkedQuoteNo} 生成 ${DOC_LABELS[res.document.type]}（${res.document.number}）`
        : `已按客户邮件信息生成 ${DOC_LABELS[res.document.type]}（${res.document.number}）`
    );
  } catch (err) {
    toast(err instanceof Error ? err.message : "一键生成单证失败");
  }
}

export async function renderDocCenterBridge(highlightType?: CoreDocType): Promise<void> {
  const archiveBtn = qs<HTMLButtonElement>("#archiveCurrentDocButton");
  if (archiveBtn && !archiveBtn.dataset.boundArchive) {
    archiveBtn.dataset.boundArchive = "1";
    archiveBtn.addEventListener("click", async () => {
      const docId = state.selectedDocumentId || state.tradeDocuments[0]?.id || "";
      if (!docId) { toast("请先选择或新建一份单证"); return; }
      try {
        const res = await api<{ ok: boolean; record: { relativePath: string } }>("/api/archive-vault/archive-document", {
          method: "POST",
          body: JSON.stringify({ documentId: docId })
        });
        toast(`已永久归档至：${res.record.relativePath}`);
      } catch (err) {
        toast(err instanceof Error ? err.message : "归档失败");
      }
    });
  }

  const host = qs<HTMLElement>("#docCenterBridgeMount");
  if (!host) return;
  try {
    const res = await api<{ ok: boolean; triggers: DocTriggerItem[] }>("/api/documents/doc-triggers");
    const triggers = res?.triggers || [];
    const filtered = highlightType
      ? triggers.filter((t) => t.requestedDocTypes.includes(highlightType))
      : triggers;
    const showList = (filtered.length ? filtered : triggers).slice(0, 6);

    host.innerHTML = `
      <section class="dcb-panel">
        <div class="dcb-head">
          <div>
            <b>📩 获客邮件待出单证提醒 & 快速报价单联动（${triggers.length} 位客户提出出单需求）</b>
            <small>自动扫描客户邮件中的 QT / PI / 销售合同 / CI / PL 装箱单要求，并匹配历史快速报价单，一键带出商品明细</small>
          </div>
          <div class="dcb-type-pills">
            ${(["QUOTATION", "PI", "CONTRACT", "CI", "PL"] as CoreDocType[]).map((dt) => {
              const cnt = triggers.filter((t) => t.requestedDocTypes.includes(dt)).length;
              return `<button type="button" class="dcb-pill ${highlightType === dt ? "is-active" : ""}" data-dcb-type="${dt}">${DOC_LABELS[dt]}${cnt > 0 ? ` <em>${cnt}</em>` : ""}</button>`;
            }).join("")}
          </div>
        </div>
        ${showList.length ? `
          <div class="dcb-list">
            ${showList.map((t) => {
              const targetDoc = (highlightType && t.requestedDocTypes.includes(highlightType)) ? highlightType : t.primaryDocType;
              return `
                <div class="dcb-row">
                  <div class="dcb-info">
                    <div class="dcb-row-top">
                      <b>${escapeHtml(t.company)}</b>
                      ${t.requestedDocTypes.map((dt) => `<span class="dcb-badge is-doc">要求出 ${DOC_LABELS[dt]}</span>`).join("")}
                      ${t.matchedQuote
                        ? `<span class="dcb-badge is-quote">已关联快报 ${escapeHtml(t.matchedQuote.quoteNo)} · ${t.matchedQuote.itemsCount}款 / $${Math.round(t.matchedQuote.totalUsd)}</span>`
                        : `<span class="dcb-badge is-none">尚未建快速报价单</span>`}
                    </div>
                    <p>${escapeHtml(t.evidenceSnippet || t.subjectLatest)}</p>
                  </div>
                  <div class="dcb-ops">
                    <button type="button" class="btn btn-primary nf-xs-btn"
                      data-dcb-gen="${targetDoc}"
                      data-dcb-thread="${escapeHtml(t.threadId)}"
                      data-dcb-quote="${escapeHtml(t.matchedQuote?.id || "")}"
                      data-dcb-company="${escapeHtml(t.company)}"
                      data-dcb-contact="${escapeHtml(t.customerName)}"
                      data-dcb-email="${escapeHtml(t.customerEmail)}"
                      data-dcb-country="${escapeHtml(t.country)}">
                      一键出 ${DOC_LABELS[targetDoc]} →
                    </button>
                  </div>
                </div>
              `;
            }).join("")}
          </div>
        ` : `<div class="dcb-empty">当前客户邮件中暂未检测到待处理的 QT / PI / 合同 / CI / PL 正式出单请求。</div>`}
      </section>
    `;

    host.querySelectorAll<HTMLButtonElement>("[data-dcb-type]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const dt = (btn.dataset.dcbType || "PI") as CoreDocType;
        setDocumentType(dt);
        qs<HTMLButtonElement>(`#documentTypeTabs [data-doc-type="${dt}"]`)?.click();
        void renderDocCenterBridge(dt);
      });
    });

    host.querySelectorAll<HTMLButtonElement>("[data-dcb-gen]").forEach((btn) => {
      btn.addEventListener("click", () => {
        void generateDocumentFromTrigger({
          docType: (btn.dataset.dcbGen || "PL") as CoreDocType,
          threadId: btn.dataset.dcbThread || "",
          quoteId: btn.dataset.dcbQuote || "",
          company: btn.dataset.dcbCompany || "",
          customerName: btn.dataset.dcbContact || "",
          customerEmail: btn.dataset.dcbEmail || "",
          country: btn.dataset.dcbCountry || ""
        });
      });
    });
  } catch {
    host.innerHTML = "";
  }
}
