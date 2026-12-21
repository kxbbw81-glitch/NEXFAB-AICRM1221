/**
 * === CUSTOM: 售后与复购窗口视图 (ported from AICRM-good) ===
 */
import { escapeHtml, qs } from "./shared";
import { api, toast } from "./ui";

interface RepurchaseRow {
  customerId: string;
  company: string;
  country: string;
  grade: string;
  contact: string;
  email: string;
  ownerName: string;
  lastDealAt: string;
  lastDealAmount: number;
  dealCount: number;
  totalAmount: number;
  repurchaseAt: string;
  daysLeft: number;
  window: "overdue" | "near" | "upcoming";
}

interface RepurchaseResponse {
  items: RepurchaseRow[];
  cycleDays: number;
  stats: {
    total: number;
    overdue: number;
    near: number;
    totalAmount: number;
  };
}

let currentCycleDays = 90;
let currentWindow = "all";
let currentSearch = "";

const WINDOW_META: Record<RepurchaseRow["window"], { label: string; badge: string }> = {
  overdue: { label: "已到复购窗口", badge: "red" },
  near: { label: "30天内临期", badge: "amber" },
  upcoming: { label: "观察中", badge: "green" }
};

function fmtUsd(n: number): string {
  return `$${Math.round(Number(n) || 0).toLocaleString("en-US")}`;
}

export async function renderRepurchase(): Promise<void> {
  const host = qs<HTMLElement>("#repurchase");
  if (!host) return;

  const params = new URLSearchParams({
    cycleDays: String(currentCycleDays),
    window: currentWindow
  });
  if (currentSearch.trim()) params.set("search", currentSearch.trim());

  try {
    const data = await api<RepurchaseResponse>(`/api/repurchase?${params.toString()}`);
    const s = data.stats;

    host.innerHTML = `
      <div class="p0-wrap">
        <div class="p0-topbar">
          <div>
            <h1>售后与复购窗口</h1>
            <p class="p0-sub">按历史成交商机与订单自动推算 3D 耗材消耗周期，提前锁定老客户补单机会</p>
          </div>
          <div class="p0-actions">
            <button type="button" class="btn secondary" id="rpRefreshBtn">刷新数据</button>
          </div>
        </div>

        <div class="p0-kpis">
          <div class="p0-kpi"><span>历史成交客户</span><b>${s.total}</b></div>
          <div class="p0-kpi ${s.overdue > 0 ? "danger" : ""}"><span>已到复购窗口</span><b>${s.overdue}</b><small>建议立即发回访邮件</small></div>
          <div class="p0-kpi ${s.near > 0 ? "warn" : ""}"><span>30 天内临期</span><b>${s.near}</b><small>提前核对库存与备货</small></div>
          <div class="p0-kpi brand"><span>累计成交总额</span><b>${fmtUsd(s.totalAmount)}</b></div>
        </div>

        <div class="p0-filters">
          <input type="search" id="rpSearchInput" placeholder="搜索公司、国家、联系人、邮箱、业务员…" value="${escapeHtml(currentSearch)}" />
          <select id="rpCycleSelect">
            ${[30, 60, 90, 120, 180].map((d) => `<option value="${d}" ${currentCycleDays === d ? "selected" : ""}>按 ${d} 天复购周期</option>`).join("")}
          </select>
          <select id="rpWindowSelect">
            <option value="all" ${currentWindow === "all" ? "selected" : ""}>全部窗口</option>
            <option value="overdue" ${currentWindow === "overdue" ? "selected" : ""}>已到复购窗口</option>
            <option value="near" ${currentWindow === "near" ? "selected" : ""}>30 天内临期</option>
            <option value="upcoming" ${currentWindow === "upcoming" ? "selected" : ""}>观察中</option>
          </select>
          <button type="button" class="btn secondary" id="rpSearchBtn">筛选</button>
        </div>

        <div class="p0-card">
          <div class="p0-table-wrap">
            ${data.items.length === 0
              ? `<div class="p0-empty">当前筛选条件下暂无已成交客户复购记录。</div>`
              : `<table class="p0-table">
                  <thead>
                    <tr>
                      <th>客户 / 国家</th>
                      <th>等级</th>
                      <th>联系人 / 邮箱</th>
                      <th>最近成交日</th>
                      <th>历史单数 / 总额</th>
                      <th>预计复购日</th>
                      <th>窗口状态</th>
                      <th>负责人</th>
                      <th>操作</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${data.items.map((r) => {
                      const meta = WINDOW_META[r.window];
                      const daysDesc = r.daysLeft < 0 ? `超期 ${Math.abs(r.daysLeft)} 天` : `剩余 ${r.daysLeft} 天`;
                      return `
                        <tr>
                          <td><b>${escapeHtml(r.company)}</b><div style="font-size:11px;color:#64748b">${escapeHtml(r.country || "-")}</div></td>
                          <td><span class="p0-badge gray">${escapeHtml(r.grade || "B")}</span></td>
                          <td><div>${escapeHtml(r.contact || "-")}</div><div style="font-size:11px;color:#64748b">${escapeHtml(r.email || "")}</div></td>
                          <td>${escapeHtml(r.lastDealAt.slice(0, 10))}</td>
                          <td><b>${fmtUsd(r.totalAmount)}</b><div style="font-size:11px;color:#64748b">${r.dealCount} 单 · 最近 ${fmtUsd(r.lastDealAmount)}</div></td>
                          <td>${escapeHtml(r.repurchaseAt.slice(0, 10))}<div style="font-size:11px;color:#64748b">${daysDesc}</div></td>
                          <td><span class="p0-badge ${meta.badge}">${meta.label}</span></td>
                          <td>${escapeHtml(r.ownerName)}</td>
                          <td>
                            <button type="button" class="btn secondary" data-create-todo="${escapeHtml(r.customerId)}">建回访待办</button>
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

    qs<HTMLButtonElement>("#rpRefreshBtn", host)?.addEventListener("click", () => void renderRepurchase());
    qs<HTMLButtonElement>("#rpSearchBtn", host)?.addEventListener("click", () => {
      currentSearch = qs<HTMLInputElement>("#rpSearchInput", host)?.value || "";
      currentCycleDays = Number(qs<HTMLSelectElement>("#rpCycleSelect", host)?.value) || 90;
      currentWindow = qs<HTMLSelectElement>("#rpWindowSelect", host)?.value || "all";
      void renderRepurchase();
    });
    qs<HTMLSelectElement>("#rpCycleSelect", host)?.addEventListener("change", (e) => {
      currentCycleDays = Number((e.target as HTMLSelectElement).value) || 90;
      void renderRepurchase();
    });
    qs<HTMLSelectElement>("#rpWindowSelect", host)?.addEventListener("change", (e) => {
      currentWindow = (e.target as HTMLSelectElement).value;
      void renderRepurchase();
    });
    qs<HTMLInputElement>("#rpSearchInput", host)?.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        currentSearch = (e.target as HTMLInputElement).value;
        void renderRepurchase();
      }
    });

    host.querySelectorAll<HTMLButtonElement>("[data-create-todo]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const cid = btn.dataset.createTodo || "";
        try {
          await api(`/api/repurchase/${encodeURIComponent(cid)}/create-todo`, { method: "POST" });
          toast("已生成明日复购回访待办（可在待办中心查看）", "success");
        } catch (err) {
          toast(err instanceof Error ? err.message : "创建待办失败", "error");
        }
      });
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "加载复购数据失败";
    toast(msg, "error");
    host.innerHTML = `<div class="p0-wrap"><div class="p0-empty">加载失败：${escapeHtml(msg)}</div></div>`;
  }
}
