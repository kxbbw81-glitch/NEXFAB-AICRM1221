// === CUSTOM: Enterprise Unified Categorized File Archive Vault UI (文件中心 -> 企业分类档案库) ===
import { escapeHtml, qs } from "./shared";
import { api, toast } from "./ui";

interface ArchiveCategoryStat {
  id: string;
  folder: string;
  label: string;
  desc: string;
  protected: boolean;
  adminOnly?: boolean;
  subFolders: string[];
  fileCount: number;
  totalBytes: number;
}

interface ArchiveFileItem {
  id: string;
  category: string;
  categoryFolder: string;
  subFolder: string;
  yearMonth: string;
  relativePath: string;
  storedFileName: string;
  originalName: string;
  fileExt: string;
  fileKind: "pdf" | "excel" | "word" | "image" | "other";
  mimeType: string;
  sizeBytes: number;
  entityName: string;
  refNo: string;
  notes: string;
  protected: boolean;
  ownerName: string;
  createdAt: string;
}

interface ArchiveOverviewResp {
  ok: boolean;
  archiveRoot: string;
  canManageProtected: boolean;
  summary: {
    totalFiles: number;
    totalBytes: number;
    pdfCount: number;
    excelCount: number;
  };
  categories: ArchiveCategoryStat[];
  files: ArchiveFileItem[];
}

const avState = {
  category: "",
  fileKind: "",
  q: "",
  showUpload: false,
  uploading: false,
  data: null as ArchiveOverviewResp | null
};

function fmtBytes(n: number): string {
  if (!n) return "0 B";
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(2)} MB`;
}

function fmtDate(iso: string): string {
  if (!iso) return "—";
  return iso.slice(0, 16).replace("T", " ");
}

function kindBadge(kind: ArchiveFileItem["fileKind"], ext: string): string {
  const cls = kind === "pdf" ? "is-pdf" : kind === "excel" ? "is-xls" : kind === "word" ? "is-doc" : kind === "image" ? "is-img" : "is-other";
  return `<span class="av-kind ${cls}">${escapeHtml((ext || kind).toUpperCase())}</span>`;
}

function getAuthToken(): string {
  try {
    return localStorage.getItem("goodjob_crm_token") || localStorage.getItem("crm_token") || "";
  } catch {
    return "";
  }
}

async function downloadOrPreviewFile(file: ArchiveFileItem, inline: boolean) {
  try {
    const token = getAuthToken();
    const res = await fetch(`/api/archive-vault/files/${encodeURIComponent(file.id)}/download${inline ? "?inline=1" : ""}`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {}
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    if (inline) {
      window.open(url, "_blank", "noopener");
    } else {
      const a = document.createElement("a");
      a.href = url;
      a.download = file.storedFileName || file.originalName;
      document.body.appendChild(a);
      a.click();
      a.remove();
    }
    window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
  } catch (err) {
    toast(err instanceof Error ? err.message : "文件读取失败");
  }
}

export async function renderArchiveVault(): Promise<void> {
  const host = qs<HTMLElement>("#archiveVaultMount");
  if (!host) return;
  try {
    const params = new URLSearchParams();
    if (avState.category) params.set("category", avState.category);
    if (avState.fileKind) params.set("fileKind", avState.fileKind);
    if (avState.q) params.set("q", avState.q);
    const data = await api<ArchiveOverviewResp>(`/api/archive-vault/overview?${params.toString()}`);
    if (!data?.ok) return;
    avState.data = data;
    draw(host, data);
  } catch (err) {
    host.innerHTML = `<div class="av-empty">加载企业分类档案库失败：${escapeHtml(err instanceof Error ? err.message : String(err))}</div>`;
  }
}

function draw(host: HTMLElement, data: ArchiveOverviewResp) {
  const activeCat = data.categories.find((c) => c.id === avState.category) || null;
  const uploadCat = activeCat || data.categories[0];

  host.innerHTML = `
    <section class="av-shell">
      <div class="av-top">
        <div>
          <h2>📂 企业统一分类档案库（固定目录 · 长期保存 · 防乱放）</h2>
          <p>
            物理归档根目录：<code>${escapeHtml(data.archiveRoot)}</code>
            · 共 <b>${data.summary.totalFiles}</b> 份归档（PDF <b>${data.summary.pdfCount}</b> / Excel <b>${data.summary.excelCount}</b> / 占用 <b>${fmtBytes(data.summary.totalBytes)}</b>）
          </p>
        </div>
        <div class="av-top-actions">
          <button type="button" class="btn" id="avRefreshBtn">刷新档案库</button>
          <button type="button" class="btn primary" id="avToggleUploadBtn">${avState.showUpload ? "收起上传" : "+ 上传文件并分类归档"}</button>
        </div>
      </div>

      ${avState.showUpload ? `
        <div class="av-upload-box" id="avUploadBox">
          <div class="av-form-grid">
            <label>
              <span>归档大类 *</span>
              <select id="avUpCat">
                ${data.categories.map((c) => `<option value="${escapeHtml(c.id)}" ${c.id === uploadCat?.id ? "selected" : ""}>${escapeHtml(c.label)}</option>`).join("")}
              </select>
            </label>
            <label>
              <span>子目录（如 PL_装箱单 / KLD_科雷迪 / TDS_物性表）</span>
              <input type="text" id="avUpSub" list="avSubSuggestions" value="${escapeHtml(uploadCat?.subFolders?.[0] || "")}" placeholder="选填或从下拉选择" />
              <datalist id="avSubSuggestions">
                ${(uploadCat?.subFolders || []).map((s) => `<option value="${escapeHtml(s)}"></option>`).join("")}
              </datalist>
            </label>
            <label>
              <span>关联客户 / 供应商名称</span>
              <input type="text" id="avUpEntity" placeholder="如：Spline Arc LLC / 科雷迪 KLD" />
            </label>
            <label>
              <span>关联单号（PL/PI/合同/报价单号）</span>
              <input type="text" id="avUpRef" placeholder="如：PL-20261223-001" />
            </label>
            <label>
              <span>选择本地文件（PDF / Excel / Word / 图片，≤25MB）*</span>
              <input type="file" id="avUpFile" accept=".pdf,.xls,.xlsx,.csv,.doc,.docx,.png,.jpg,.jpeg,.webp,.html,.zip" />
            </label>
            <label>
              <span>归档备注</span>
              <input type="text" id="avUpNotes" placeholder="如：2026年12月最终确认版装箱单" />
            </label>
          </div>
          <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:8px;">
            <button type="button" class="btn" id="avCancelUpload">取消</button>
            <button type="button" class="btn primary" id="avSubmitUpload" ${avState.uploading ? "disabled" : ""}>${avState.uploading ? "归档写入中..." : "确认永久归档"}</button>
          </div>
        </div>
      ` : ""}

      <div class="av-layout">
        <!-- 左侧：8 大固定分类目录树 -->
        <aside class="av-tree">
          <button type="button" class="av-tree-item ${avState.category === "" ? "is-active" : ""}" data-av-cat="">
            <span>📁 全部归档目录</span>
            <em>${data.summary.totalFiles}</em>
          </button>
          ${data.categories.map((c) => `
            <button type="button" class="av-tree-item ${avState.category === c.id ? "is-active" : ""}" data-av-cat="${escapeHtml(c.id)}" title="${escapeHtml(c.desc)}">
              <span>${c.protected ? "🔒" : "📂"} ${escapeHtml(c.label)}</span>
              <em>${c.fileCount}</em>
            </button>
          `).join("")}
        </aside>

        <!-- 右侧：检索条 + 规范归档台账 -->
        <div class="av-main">
          <div class="av-filter-bar">
            <input type="search" id="avSearchInput" placeholder="搜索文件名、单号、客户、供应商编码或归档路径..." value="${escapeHtml(avState.q)}" />
            <select id="avKindSelect">
              <option value="" ${avState.fileKind === "" ? "selected" : ""}>全部格式</option>
              <option value="pdf" ${avState.fileKind === "pdf" ? "selected" : ""}>PDF 文档</option>
              <option value="excel" ${avState.fileKind === "excel" ? "selected" : ""}>Excel 表格</option>
              <option value="word" ${avState.fileKind === "word" ? "selected" : ""}>Word / HTML</option>
              <option value="image" ${avState.fileKind === "image" ? "selected" : ""}>图片</option>
            </select>
            <button type="button" class="btn" id="avSearchBtn">查询</button>
          </div>

          <div class="av-table-wrap">
            <table class="p0-table">
              <thead>
                <tr>
                  <th>格式</th>
                  <th>归档文件 & 固定保存路径</th>
                  <th>关联对象 / 单号</th>
                  <th>大小</th>
                  <th>归档人 / 时间</th>
                  <th style="text-align:right;">操作</th>
                </tr>
              </thead>
              <tbody>
                ${data.files.length ? data.files.map((f) => `
                  <tr>
                    <td>${kindBadge(f.fileKind, f.fileExt)}</td>
                    <td>
                      <b>${escapeHtml(f.originalName)}</b>
                      ${f.protected ? `<span class="av-lock-tag">归档保护</span>` : ""}
                      <div class="av-path">${escapeHtml(f.relativePath)}</div>
                      ${f.notes ? `<div class="av-note">${escapeHtml(f.notes)}</div>` : ""}
                    </td>
                    <td>
                      <div><b>${escapeHtml(f.entityName || "—")}</b></div>
                      <div style="font-size:11px;color:#64748b;">${escapeHtml(f.refNo || f.subFolder || "")}</div>
                    </td>
                    <td style="white-space:nowrap;">${fmtBytes(f.sizeBytes)}</td>
                    <td style="white-space:nowrap;font-size:11.5px;color:#64748b;">
                      <div>${escapeHtml(f.ownerName)}</div>
                      <div>${escapeHtml(fmtDate(f.createdAt))}</div>
                    </td>
                    <td style="text-align:right;white-space:nowrap;">
                      ${(["pdf", "image", "word"].includes(f.fileKind)) ? `<button type="button" class="btn nf-xs-btn" data-av-preview="${escapeHtml(f.id)}">预览</button>` : ""}
                      <button type="button" class="btn nf-xs-btn" data-av-dl="${escapeHtml(f.id)}">下载</button>
                      ${(!f.protected || data.canManageProtected) ? `<button type="button" class="btn btn-ghost danger nf-xs-btn" data-av-del="${escapeHtml(f.id)}">删除</button>` : ""}
                    </td>
                  </tr>
                `).join("") : `
                  <tr>
                    <td colspan="6" style="text-align:center;padding:28px;color:#64748b;">
                      当前分类暂无归档文件。点击右上角「+ 上传文件并分类归档」，或在「09 单证中心」一键归档 PL / PI / CI / SC / QT。
                    </td>
                  </tr>
                `}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </section>
  `;

  bindEvents(host, data);
}

function bindEvents(host: HTMLElement, data: ArchiveOverviewResp) {
  qs<HTMLButtonElement>("#avRefreshBtn", host)?.addEventListener("click", () => {
    void renderArchiveVault();
    toast("分类档案库已刷新");
  });

  qs<HTMLButtonElement>("#avToggleUploadBtn", host)?.addEventListener("click", () => {
    avState.showUpload = !avState.showUpload;
    draw(host, data);
  });

  qs<HTMLButtonElement>("#avCancelUpload", host)?.addEventListener("click", () => {
    avState.showUpload = false;
    draw(host, data);
  });

  qs<HTMLSelectElement>("#avUpCat", host)?.addEventListener("change", (e) => {
    const cid = (e.target as HTMLSelectElement).value;
    const cat = data.categories.find((c) => c.id === cid);
    const subInput = qs<HTMLInputElement>("#avUpSub", host);
    const dl = qs<HTMLDataListElement>("#avSubSuggestions", host);
    if (subInput) subInput.value = cat?.subFolders?.[0] || "";
    if (dl) dl.innerHTML = (cat?.subFolders || []).map((s) => `<option value="${escapeHtml(s)}"></option>`).join("");
  });

  qs<HTMLButtonElement>("#avSubmitUpload", host)?.addEventListener("click", async () => {
    const fileInput = qs<HTMLInputElement>("#avUpFile", host);
    const file = fileInput?.files?.[0];
    if (!file) { toast("请先选择要归档上传的文件"); return; }
    if (file.size > 25 * 1024 * 1024) { toast("单文件最大支持 25MB"); return; }

    avState.uploading = true;
    draw(host, data);
    try {
      const contentBase64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ""));
        reader.onerror = () => reject(new Error("读取本地文件失败"));
        reader.readAsDataURL(file);
      });
      const res = await api<{ ok: boolean; record: ArchiveFileItem }>("/api/archive-vault/upload", {
        method: "POST",
        body: JSON.stringify({
          category: qs<HTMLSelectElement>("#avUpCat", host)?.value || "other",
          subFolder: qs<HTMLInputElement>("#avUpSub", host)?.value.trim() || "",
          entityName: qs<HTMLInputElement>("#avUpEntity", host)?.value.trim() || "",
          refNo: qs<HTMLInputElement>("#avUpRef", host)?.value.trim() || "",
          notes: qs<HTMLInputElement>("#avUpNotes", host)?.value.trim() || "",
          fileName: file.name,
          mimeType: file.type || "application/octet-stream",
          contentBase64
        })
      });
      avState.showUpload = false;
      toast(`已永久归档至：${res.record.relativePath}`);
      await renderArchiveVault();
    } catch (err) {
      toast(err instanceof Error ? err.message : "上传归档失败");
    } finally {
      avState.uploading = false;
    }
  });

  host.querySelectorAll<HTMLButtonElement>("[data-av-cat]").forEach((btn) => {
    btn.addEventListener("click", () => {
      avState.category = btn.dataset.avCat || "";
      void renderArchiveVault();
    });
  });

  qs<HTMLSelectElement>("#avKindSelect", host)?.addEventListener("change", (e) => {
    avState.fileKind = (e.target as HTMLSelectElement).value;
    void renderArchiveVault();
  });

  const doSearch = () => {
    avState.q = qs<HTMLInputElement>("#avSearchInput", host)?.value.trim() || "";
    void renderArchiveVault();
  };
  qs<HTMLButtonElement>("#avSearchBtn", host)?.addEventListener("click", doSearch);
  qs<HTMLInputElement>("#avSearchInput", host)?.addEventListener("keydown", (e) => {
    if (e.key === "Enter") doSearch();
  });

  host.querySelectorAll<HTMLButtonElement>("[data-av-preview]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const f = data.files.find((x) => x.id === btn.dataset.avPreview);
      if (f) void downloadOrPreviewFile(f, true);
    });
  });

  host.querySelectorAll<HTMLButtonElement>("[data-av-dl]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const f = data.files.find((x) => x.id === btn.dataset.avDl);
      if (f) void downloadOrPreviewFile(f, false);
    });
  });

  host.querySelectorAll<HTMLButtonElement>("[data-av-del]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const id = btn.dataset.avDel || "";
      try {
        await api(`/api/archive-vault/files/${encodeURIComponent(id)}`, { method: "DELETE" });
        toast("已删除该归档文件");
        await renderArchiveVault();
      } catch (err) {
        toast(err instanceof Error ? err.message : "删除失败");
      }
    });
  });
}
