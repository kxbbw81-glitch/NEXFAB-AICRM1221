/**
 * === CUSTOM: 样品全生命周期管理视图 (ported from AICRM-good) ===
 */
import { openModal, closeModal, state } from "../prototype-api";
import { escapeHtml, qs } from "./shared";
import { api, toast } from "./ui";

type SampleStatus =
  | "pending"
  | "approved"
  | "sent"
  | "in_transit"
  | "delivered"
  | "testing"
  | "confirmed"
  | "rejected";

interface SampleRecord {
  id: string;
  sampleNo: string;
  ownerName: string;
  customerId: string;
  customerName: string;
  country: string;
  productName: string;
  sku: string;
  color: string;
  quantity: number;
  unit: string;
  status: SampleStatus;
  shippingMethod: string;
  trackingNo: string;
  sentAt: string;
  deliveredAt: string;
  testResult: string;
  notes: string;
  createdAt: string;
  updatedAt: string;
}

interface SamplesResponse {
  items: SampleRecord[];
  stats: {
    total: number;
    pending: number;
    inTransit: number;
    testing: number;
    confirmed: number;
    rejected: number;
    passRate: number;
  };
}

const STATUS_META: Record<SampleStatus, { label: string; badge: string; next?: SampleStatus; nextLabel?: string }> = {
  pending: { label: "待审批", badge: "gray", next: "approved", nextLabel: "批准寄样" },
  approved: { label: "已批准", badge: "blue", next: "sent", nextLabel: "标记已寄出" },
  sent: { label: "已寄出", badge: "blue", next: "in_transit", nextLabel: "运输中" },
  in_transit: { label: "运输中", badge: "amber", next: "delivered", nextLabel: "标记签收" },
  delivered: { label: "已签收", badge: "purple", next: "testing", nextLabel: "进入打印测试" },
  testing: { label: "客户测试中", badge: "purple", next: "confirmed", nextLabel: "测试通过" },
  confirmed: { label: "测试通过", badge: "green" },
  rejected: { label: "未通过", badge: "red" }
};

let filterStatus = "all";
let filterSearch = "";

function shortDate(iso?: string): string {
  return iso ? iso.slice(0, 10) : "-";
}

function openSampleFormModal(existing?: SampleRecord): void {
  const customers = (state.customers || []).slice(0, 300);
  const customerOptions = customers
    .map((c) => `<option value="${escapeHtml(c.id)}" ${existing?.customerId === c.id ? "selected" : ""}>${escapeHtml(c.company)}${c.country ? ` (${escapeHtml(c.country)})` : ""}</option>`)
    .join("");

  const statusOptions = (Object.keys(STATUS_META) as SampleStatus[])
    .map((k) => `<option value="${k}" ${(existing?.status || "pending") === k ? "selected" : ""}>${STATUS_META[k].label}</option>`)
    .join("");

  const html = `
    <form id="sampleForm" class="p0-form-grid">
      <label class="full">
        <span>关联客户（或下方手填公司名）</span>
        <select name="customerId">
          <option value="">-- 选择已有客户 --</option>
          ${customerOptions}
        </select>
      </label>
      <label>
        <span>客户公司名 *</span>
        <input name="customerName" required value="${escapeHtml(existing?.customerName || "")}" placeholder="如：Nordic 3D Print AB" />
      </label>
      <label>
        <span>国家/地区</span>
        <input name="country" value="${escapeHtml(existing?.country || "")}" placeholder="如：Sweden / Germany" />
      </label>
      <label class="full">
        <span>样品产品名称 / 材质规格 *</span>
        <input name="productName" required value="${escapeHtml(existing?.productName || "")}" placeholder="如：PLA+ High Speed 1.75mm 1kg" />
      </label>
      <label>
        <span>SKU 编码</span>
        <input name="sku" value="${escapeHtml(existing?.sku || "")}" placeholder="如：NF-PLA-BLK-1KG" />
      </label>
      <label>
        <span>颜色</span>
        <input name="color" value="${escapeHtml(existing?.color || "")}" placeholder="如：Matte Black / White" />
      </label>
      <label>
        <span>数量</span>
        <input type="number" min="1" name="quantity" value="${existing?.quantity || 2}" />
      </label>
      <label>
        <span>单位</span>
        <input name="unit" value="${escapeHtml(existing?.unit || "Roll")}" placeholder="Roll / KG / Box" />
      </label>
      <label>
        <span>当前状态</span>
        <select name="status">${statusOptions}</select>
      </label>
      <label>
        <span>快递渠道</span>
        <input name="shippingMethod" value="${escapeHtml(existing?.shippingMethod || "DHL")}" placeholder="DHL / FedEx / UPS / SF" />
      </label>
      <label class="full">
        <span>国际运单号</span>
        <input name="trackingNo" value="${escapeHtml(existing?.trackingNo || "")}" placeholder="寄出后填写运单号" />
      </label>
      <label class="full">
        <span>客户打印测试反馈</span>
        <textarea name="testResult" rows="2" placeholder="记录客户打印机型号、层纹/粘附/色彩反馈或拒绝原因">${escapeHtml(existing?.testResult || "")}</textarea>
      </label>
      <label class="full">
        <span>内部备注</span>
        <textarea name="notes" rows="2" placeholder="样品费/运费承担方式、特殊包装要求等">${escapeHtml(existing?.notes || "")}</textarea>
      </label>
      <div class="full" style="display:flex;justify-content:flex-end;gap:8px;margin-top:6px;">
        <button type="button" class="btn secondary" id="sampleCancelBtn">取消</button>
        <button type="submit" class="btn">${existing ? "保存修改" : "创建寄样单"}</button>
      </div>
    </form>
  `;

  openModal(existing ? `编辑样品 · ${existing.sampleNo}` : "新建寄样申请", html, "");

  const form = qs<HTMLFormElement>("#sampleForm");
  const selectEl = qs<HTMLSelectElement>('select[name="customerId"]', form || document);
  const nameInput = qs<HTMLInputElement>('input[name="customerName"]', form || document);
  const countryInput = qs<HTMLInputElement>('input[name="country"]', form || document);

  selectEl?.addEventListener("change", () => {
    const picked = customers.find((c) => c.id === selectEl.value);
    if (picked) {
      if (nameInput) nameInput.value = picked.company;
      if (countryInput && picked.country) countryInput.value = picked.country;
    }
  });

  qs<HTMLButtonElement>("#sampleCancelBtn")?.addEventListener("click", () => closeModal());

  form?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const fd = new FormData(form);
    const payload = {
      customerId: String(fd.get("customerId") || "").trim(),
      customerName: String(fd.get("customerName") || "").trim(),
      country: String(fd.get("country") || "").trim(),
      productName: String(fd.get("productName") || "").trim(),
      sku: String(fd.get("sku") || "").trim(),
      color: String(fd.get("color") || "").trim(),
      quantity: Math.max(1, Number(fd.get("quantity")) || 1),
      unit: String(fd.get("unit") || "Roll").trim() || "Roll",
      status: String(fd.get("status") || "pending") as SampleStatus,
      shippingMethod: String(fd.get("shippingMethod") || "").trim(),
      trackingNo: String(fd.get("trackingNo") || "").trim(),
      testResult: String(fd.get("testResult") || "").trim(),
      notes: String(fd.get("notes") || "").trim()
    };
    try {
      if (existing) {
        await api(`/api/samples/${encodeURIComponent(existing.id)}`, { method: "PATCH", body: JSON.stringify(payload) });
        toast("样品记录已更新", "success");
      } else {
        await api("/api/samples", { method: "POST", body: JSON.stringify(payload) });
        toast("寄样申请已创建", "success");
      }
      closeModal();
      void renderSamples();
    } catch (err) {
      toast(err instanceof Error ? err.message : "保存失败", "error");
    }
  });
}

export async function renderSamples(): Promise<void> {
  const host = qs<HTMLElement>("#samples");
  if (!host) return;

  const params = new URLSearchParams();
  if (filterStatus !== "all") params.set("status", filterStatus);
  if (filterSearch.trim()) params.set("search", filterSearch.trim());

  try {
    const data = await api<SamplesResponse>(`/api/samples?${params.toString()}`);
    const s = data.stats;

    host.innerHTML = `
      <div class="p0-wrap">
        <div class="p0-topbar">
          <div>
            <h1>样品全生命周期管理</h1>
            <p class="p0-sub">追踪 3D 耗材寄样全流程：待审批 → 已寄出 → 在途 → 已签收 → 客户打印测试 → 通过/未通过</p>
          </div>
          <div class="p0-actions">
            <button type="button" class="btn secondary" id="smpRefreshBtn">刷新</button>
            <button type="button" class="btn" id="smpNewBtn">+ 新建寄样申请</button>
          </div>
        </div>

        <div class="p0-kpis p0-kpis-5">
          <div class="p0-kpi"><span>样品总数</span><b>${s.total}</b></div>
          <div class="p0-kpi ${s.pending > 0 ? "warn" : ""}"><span>待审批/待寄出</span><b>${s.pending}</b></div>
          <div class="p0-kpi"><span>运输在途</span><b>${s.inTransit}</b></div>
          <div class="p0-kpi brand"><span>签收/测试中</span><b>${s.testing}</b></div>
          <div class="p0-kpi"><span>测试通过率</span><b>${s.passRate}%</b><small>通过 ${s.confirmed} / 未通过 ${s.rejected}</small></div>
        </div>

        <div class="p0-filters">
          <input type="search" id="smpSearchInput" placeholder="搜索样品单号、客户、产品、SKU、运单号…" value="${escapeHtml(filterSearch)}" />
          <select id="smpStatusSelect">
            <option value="all" ${filterStatus === "all" ? "selected" : ""}>全部状态</option>
            ${(Object.keys(STATUS_META) as SampleStatus[]).map((k) => `<option value="${k}" ${filterStatus === k ? "selected" : ""}>${STATUS_META[k].label}</option>`).join("")}
          </select>
          <button type="button" class="btn secondary" id="smpSearchBtn">筛选</button>
        </div>

        <div class="p0-card">
          <div class="p0-table-wrap">
            ${data.items.length === 0
              ? `<div class="p0-empty">暂无样品记录，点击右上角「+ 新建寄样申请」开始追踪客户试样。</div>`
              : `<table class="p0-table">
                  <thead>
                    <tr>
                      <th>样品单号</th>
                      <th>客户 / 国家</th>
                      <th>产品 / SKU / 颜色</th>
                      <th>数量</th>
                      <th>状态</th>
                      <th>物流 / 运单号</th>
                      <th>测试反馈</th>
                      <th>负责人</th>
                      <th>操作</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${data.items.map((item) => {
                      const meta = STATUS_META[item.status] || STATUS_META.pending;
                      return `
                        <tr>
                          <td><b>${escapeHtml(item.sampleNo)}</b><div style="font-size:11px;color:#64748b">${shortDate(item.createdAt)}</div></td>
                          <td><b>${escapeHtml(item.customerName)}</b><div style="font-size:11px;color:#64748b">${escapeHtml(item.country || "-")}</div></td>
                          <td>
                            <div>${escapeHtml(item.productName)}</div>
                            <div style="font-size:11px;color:#64748b">${escapeHtml([item.sku, item.color].filter(Boolean).join(" · ") || "-")}</div>
                          </td>
                          <td>${item.quantity} ${escapeHtml(item.unit)}</td>
                          <td><span class="p0-badge ${meta.badge}">${meta.label}</span></td>
                          <td>
                            <div>${escapeHtml(item.shippingMethod || "-")}</div>
                            <div style="font-size:11px;color:#64748b">${escapeHtml(item.trackingNo || "未填运单")}</div>
                          </td>
                          <td style="max-width:220px;font-size:12px;color:#475569">${escapeHtml(item.testResult || "-")}</td>
                          <td>${escapeHtml(item.ownerName || "-")}</td>
                          <td style="white-space:nowrap;">
                            ${meta.next ? `<button type="button" class="btn secondary" data-advance="${escapeHtml(item.id)}" data-next="${meta.next}">${meta.nextLabel}</button>` : ""}
                            <button type="button" class="btn secondary" data-edit="${escapeHtml(item.id)}">编辑</button>
                            <button type="button" class="btn secondary" data-del="${escapeHtml(item.id)}">删除</button>
                          </td>
                        </tr>
                      `;
                    }).join("")}
                  </tbody>
                </table>`
            }
          </div>
        </div>
      </div>
    `;

    qs<HTMLButtonElement>("#smpNewBtn", host)?.addEventListener("click", () => openSampleFormModal());
    qs<HTMLButtonElement>("#smpRefreshBtn", host)?.addEventListener("click", () => void renderSamples());
    qs<HTMLButtonElement>("#smpSearchBtn", host)?.addEventListener("click", () => {
      filterSearch = qs<HTMLInputElement>("#smpSearchInput", host)?.value || "";
      filterStatus = qs<HTMLSelectElement>("#smpStatusSelect", host)?.value || "all";
      void renderSamples();
    });
    qs<HTMLSelectElement>("#smpStatusSelect", host)?.addEventListener("change", (e) => {
      filterStatus = (e.target as HTMLSelectElement).value;
      void renderSamples();
    });
    qs<HTMLInputElement>("#smpSearchInput", host)?.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        filterSearch = (e.target as HTMLInputElement).value;
        void renderSamples();
      }
    });

    const byId = new Map(data.items.map((x) => [x.id, x]));
    host.querySelectorAll<HTMLButtonElement>("[data-edit]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const item = byId.get(btn.dataset.edit || "");
        if (item) openSampleFormModal(item);
      });
    });
    host.querySelectorAll<HTMLButtonElement>("[data-advance]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const id = btn.dataset.advance || "";
        const next = btn.dataset.next as SampleStatus;
        try {
          await api(`/api/samples/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify({ status: next }) });
          toast(`状态已推进至「${STATUS_META[next]?.label || next}」`, "success");
          void renderSamples();
        } catch (err) {
          toast(err instanceof Error ? err.message : "推进失败", "error");
        }
      });
    });
    host.querySelectorAll<HTMLButtonElement>("[data-del]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const id = btn.dataset.del || "";
        if (!window.confirm("确认删除这条样品记录吗？")) return;
        try {
          await api(`/api/samples/${encodeURIComponent(id)}`, { method: "DELETE" });
          toast("已删除样品记录", "success");
          void renderSamples();
        } catch (err) {
          toast(err instanceof Error ? err.message : "删除失败", "error");
        }
      });
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "加载样品列表失败";
    toast(msg, "error");
    host.innerHTML = `<div class="p0-wrap"><div class="p0-empty">加载失败：${escapeHtml(msg)}</div></div>`;
  }
}
