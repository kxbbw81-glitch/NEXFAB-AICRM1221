/**
 * === CUSTOM: nexfab 融合工作台（合并晨会简报）+ 增强待办清单 + 5角色体系 ===
 */
import { activateNavView, state } from "../prototype-api";
import { escapeHtml, qs } from "./shared";
import { api, toast } from "./ui";

export interface NexfabRoleMeta {
  code: "super_admin" | "management" | "sales_manager" | "sales" | "finance";
  label: string;
  scopeLabel: string;
}

export function resolveFiveRoleMeta(): NexfabRoleMeta {
  const user = state.user;
  const email = String(user?.email || "").toLowerCase();
  const name = String(user?.name || "");
  const role = String(user?.role || "sales");

  if (email.includes("finance") || name.includes("财务")) {
    return { code: "finance", label: "财务人员", scopeLabel: "财务与订单全局视角" };
  }
  if (role === "super_admin") {
    return { code: "super_admin", label: "超级管理员", scopeLabel: "全系统最高权限" };
  }
  if (role === "admin") {
    return { code: "management", label: "管理层", scopeLabel: "公司全局经营视角" };
  }
  if (role === "manager") {
    return { code: "sales_manager", label: "销售经理", scopeLabel: "销售团队全局视角" };
  }
  return { code: "sales", label: "销售专员", scopeLabel: "个人客户与业务视角" };
}

function fmtUsd(n: number): string {
  return `$${Math.round(Number(n) || 0).toLocaleString("en-US")}`;
}

interface MorningBriefApi {
  scope: "team" | "self";
  morning: {
    priorityConclusion: string;
    highRiskAmount: number;
    collabCount: number;
    todayActionCount: number;
    suggestTakeoverCount: number;
    repurchaseOverdueCount: number;
    testingSamplesCount: number;
    overdueTodosCount: number;
  };
  overview: {
    customerCount: number;
    openDealCount: number;
    pipelineAmount: number;
    orderTotalAmount: number;
    activeSamplesCount: number;
  };
  followupStats: {
    pending: number;
    todayDue: number;
    overdue: number;
    done: number;
  };
}

interface TodoItem {
  id: string;
  title: string;
  type: string;
  priority: "urgent" | "high" | "normal" | "low" | string;
  dueAt: string;
  related: string;
  done: boolean;
  status?: string;
}

interface MailOverviewMini {
  stats?: {
    totalThreads: number;
    gradeACount: number;
    suggestTakeoverCount: number;
    totalMuseReplies: number;
  };
  threads?: Array<{
    id: string;
    company: string;
    customerEmail: string;
    mailbox: string;
    intentGrade: string;
    messageCount: number;
    subjectLatest: string;
    lastMessageAt: string;
  }>;
}

function isOverdue(dueAt: string, done: boolean): boolean {
  if (done || !dueAt) return false;
  const ts = Date.parse(dueAt.replace(" ", "T"));
  if (Number.isNaN(ts)) return false;
  return ts < Date.now();
}

function isToday(dueAt: string): boolean {
  if (!dueAt) return false;
  const todayStr = new Date().toISOString().slice(0, 10);
  return dueAt.startsWith(todayStr);
}

export async function renderNexfabWorkbenchBanner(): Promise<void> {
  const host = qs<HTMLElement>("#nexfabWorkbenchFusion");
  if (!host || !state.user) return;

  const roleMeta = resolveFiveRoleMeta();
  const [briefRes, mailRes, todosRes, cusRes] = await Promise.all([
    api<MorningBriefApi>("/api/morning-brief").catch(() => null),
    api<MailOverviewMini>("/api/muse-mail/overview").catch(() => null),
    api<{ todos?: TodoItem[]; items?: TodoItem[] }>("/api/todos").catch(() => null),
    api<{ customers?: Array<{ grade?: string }> }>("/api/customers?scope=team").catch(() => null)
  ]);

  const m = briefRes?.morning;
  const todos: TodoItem[] = (todosRes?.todos || todosRes?.items || []) as TodoItem[];
  const pendingTodos = todos.filter((t) => !t.done && t.status !== "completed" && t.status !== "cancelled");
  const overdueCount = pendingTodos.filter((t) => isOverdue(t.dueAt, t.done)).length;

  const customers = cusRes?.customers || [];
  const gradeA = customers.filter((c) => c.grade === "A").length;
  const gradeB = customers.filter((c) => c.grade === "B").length;
  const gradeC = Math.max(0, customers.length - gradeA - gradeB);
  const totalCus = Math.max(1, customers.length);

  const mailStats = mailRes?.stats;
  const hotThreads = (mailRes?.threads || []).slice(0, 5);

  host.innerHTML = `
    <div class="nf-wb-wrap">
      <!-- 1. 5 角色身份条 + 快捷直达 -->
      <div class="nf-wb-rolebar">
        <div class="nf-wb-role-left">
          <span class="nf-role-pill">${escapeHtml(roleMeta.label)}</span>
          <span class="nf-role-pill amber">${escapeHtml(roleMeta.scopeLabel)}</span>
          <span style="font-size:12.5px;color:#cbd5e1;">欢迎回来，<strong>${escapeHtml(state.user.name || state.user.email)}</strong> · 晨会指挥与实时经营已合并至工作台</span>
        </div>
        <div class="nf-wb-quick-links">
          <button type="button" class="nf-wb-quick-btn" data-nf-jump="morning-brief">深度经营简报</button>
          <button type="button" class="nf-wb-quick-btn" data-nf-jump="followup-checklist">待办清单 (${pendingTodos.length})</button>
          <button type="button" class="nf-wb-quick-btn" data-nf-jump="muse-mail">邮件协同 (${mailStats?.totalThreads ?? 0})</button>
          <button type="button" class="nf-wb-quick-btn" data-nf-jump="quick-quote">快速报价台</button>
          <button type="button" class="nf-wb-quick-btn" data-nf-jump="customers">客户分级 (${customers.length})</button>
          <button type="button" class="nf-wb-quick-btn" data-nf-jump="suppliers">供应商</button>
        </div>
      </div>

      <!-- 2. 合并后的晨会四卡 -->
      <div class="nf-wb-morning-grid">
        <div class="nf-wb-card accent-blue">
          <span class="nf-label">晨会优先级结论</span>
          <b class="nf-val sm">${escapeHtml(m?.priorityConclusion || "今日节奏平稳，优先跟进 A 类高意向邮件客户与待办事项")}</b>
          <small>客户分级：A级 ${gradeA} · B级 ${gradeB} · C级 ${gradeC}</small>
        </div>
        <div class="nf-wb-card accent-red">
          <span class="nf-label">高风险金额 / 逾期跟进</span>
          <b class="nf-val">${fmtUsd(m?.highRiskAmount || 0)}</b>
          <small>逾期跟进 ${m?.overdueTodosCount ?? overdueCount} 项 · 复购超期 ${m?.repurchaseOverdueCount ?? 0} 位</small>
        </div>
        <div class="nf-wb-card accent-amber">
          <span class="nf-label">待协同 / 高意向待接管邮件</span>
          <b class="nf-val">${m?.suggestTakeoverCount ?? mailStats?.suggestTakeoverCount ?? 0} 位</b>
          <small>全邮箱会话 ${mailStats?.totalThreads ?? 0} 位 · A类意向 ${mailStats?.gradeACount ?? 0} 位</small>
        </div>
        <div class="nf-wb-card accent-green">
          <span class="nf-label">今日待办动作 / 测试中样品</span>
          <b class="nf-val">${pendingTodos.length} 项</b>
          <small>样品测试中 ${m?.testingSamplesCount ?? 0} 批 · 商机总额 ${fmtUsd(briefRes?.overview?.pipelineAmount || 0)}</small>
        </div>
      </div>

      <!-- 3. 工作台双栏：高意向邮件动态 + 今日待办快处理 -->
      <div class="nf-wb-split">
        <div class="nf-wb-panel">
          <div class="nf-wb-panel-head">
            <h3>最新高意向往来邮件（15 邮箱实时聚合）</h3>
            <button type="button" class="btn" style="height:28px;font-size:12px;" data-nf-jump="muse-mail">进入邮件协同 →</button>
          </div>
          <div class="nf-grade-bar" title="客户分级分布：A级 ${gradeA} / B级 ${gradeB} / C级 ${gradeC}">
            <div class="nf-grade-seg-a" style="width:${Math.round((gradeA / totalCus) * 100)}%"></div>
            <div class="nf-grade-seg-b" style="width:${Math.round((gradeB / totalCus) * 100)}%"></div>
            <div class="nf-grade-seg-c" style="width:${Math.round((gradeC / totalCus) * 100)}%"></div>
          </div>
          <div class="nf-mini-list">
            ${hotThreads.length ? hotThreads.map((t) => `
              <div class="nf-mini-row clickable" data-nf-jump="muse-mail">
                <div style="min-width:0;flex:1;">
                  <div style="font-weight:700;color:#0c1220;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">
                    ${escapeHtml(t.company || t.customerEmail)}
                    <span style="font-weight:400;color:#64748b;margin-left:6px;">(${escapeHtml(t.mailbox)})</span>
                  </div>
                  <div style="font-size:11.5px;color:#5c667a;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(t.subjectLatest || "")}</div>
                </div>
                <span class="nf-prio ${t.intentGrade === "A" ? "high" : "normal"}">${escapeHtml(t.intentGrade || "B")}级 · ${t.messageCount}封</span>
              </div>
            `).join("") : `<div style="font-size:12px;color:#64748b;padding:10px 0;">暂无邮件动态</div>`}
          </div>
        </div>

        <div class="nf-wb-panel">
          <div class="nf-wb-panel-head">
            <h3>今日待办清单（快处理）</h3>
            <button type="button" class="btn" style="height:28px;font-size:12px;" data-nf-jump="followup-checklist">全部待办 →</button>
          </div>
          <div class="nf-mini-list">
            ${pendingTodos.slice(0, 5).map((t) => `
              <div class="nf-mini-row">
                <label style="display:flex;align-items:center;gap:8px;cursor:pointer;flex:1;min-width:0;">
                  <input type="checkbox" class="nf-cl-check" data-wb-complete-todo="${escapeHtml(t.id)}" />
                  <span style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-weight:600;">${escapeHtml(t.title)}</span>
                </label>
                <span class="nf-prio ${isOverdue(t.dueAt, t.done) ? "overdue" : t.priority === "high" || t.priority === "urgent" ? "high" : "normal"}">
                  ${isOverdue(t.dueAt, t.done) ? "已逾期" : escapeHtml(t.dueAt ? t.dueAt.slice(5, 16) : "待安排")}
                </span>
              </div>
            `).join("") || `<div style="font-size:12px;color:#64748b;padding:10px 0;">当前暂无待处理事项，点击「全部待办」可随时新建。</div>`}
          </div>
        </div>
      </div>
    </div>
  `;

  host.querySelectorAll<HTMLElement>("[data-nf-jump]").forEach((el) => {
    el.addEventListener("click", () => {
      const target = el.dataset.nfJump;
      if (target) activateNavView(target);
    });
  });

  host.querySelectorAll<HTMLInputElement>("[data-wb-complete-todo]").forEach((cb) => {
    cb.addEventListener("change", async () => {
      const id = cb.dataset.wbCompleteTodo;
      if (!id) return;
      try {
        await api(`/api/todos/${encodeURIComponent(id)}/complete`, { method: "POST", body: JSON.stringify({}) });
        toast("已完成待办");
        void renderNexfabWorkbenchBanner();
      } catch (err) {
        cb.checked = false;
        toast(err instanceof Error ? err.message : "完成待办失败");
      }
    });
  });
}

// =========================================================================
// 新版风格「待办清单」独立视图 (#followup-checklist)
// =========================================================================
const clState = {
  filter: "active" as "active" | "today" | "overdue" | "done",
  todos: [] as TodoItem[]
};

export async function renderFollowupChecklist(): Promise<void> {
  const host = qs<HTMLElement>("#followup-checklist");
  if (!host) return;

  try {
    const res = await api<{ todos?: TodoItem[]; items?: TodoItem[] }>("/api/todos");
    clState.todos = (res.todos || res.items || []) as TodoItem[];
  } catch (err) {
    host.innerHTML = `<div class="nf-cl-wrap"><p>加载待办清单失败：${escapeHtml(err instanceof Error ? err.message : String(err))}</p></div>`;
    return;
  }

  const all = clState.todos;
  const active = all.filter((t) => !t.done && t.status !== "completed" && t.status !== "cancelled");
  const todayDue = active.filter((t) => isToday(t.dueAt));
  const overdue = active.filter((t) => isOverdue(t.dueAt, t.done));
  const done = all.filter((t) => t.done || t.status === "completed");

  const list =
    clState.filter === "today" ? todayDue :
    clState.filter === "overdue" ? overdue :
    clState.filter === "done" ? done : active;

  const tomorrow = new Date(Date.now() + 86400_000).toISOString().slice(0, 10) + " 10:00";

  host.innerHTML = `
    <div class="nf-cl-wrap">
      <div class="nf-cl-top">
        <div>
          <p style="margin:0;font-size:11.5px;font-weight:700;color:#2f6bff;letter-spacing:0.08em;">NEXFAB FOLLOW-UP CHECKLIST · 待办清单</p>
          <h1>待办清单与跟进执行</h1>
        </div>
        <button type="button" class="btn" id="nfClRefreshBtn">刷新列表</button>
      </div>

      <div class="nf-cl-stats">
        <div class="nf-wb-card accent-blue"><span class="nf-label">待处理总数</span><b class="nf-val">${active.length}</b></div>
        <div class="nf-wb-card accent-amber"><span class="nf-label">今日到期</span><b class="nf-val">${todayDue.length}</b></div>
        <div class="nf-wb-card accent-red"><span class="nf-label">已逾期未办</span><b class="nf-val">${overdue.length}</b></div>
        <div class="nf-wb-card accent-green"><span class="nf-label">已完成</span><b class="nf-val">${done.length}</b></div>
      </div>

      <div class="nf-cl-addbar">
        <input type="text" id="nfClTitle" placeholder="快速新建待办，例如：给 DELOSPRO 发送 PETG 300kg DDP 正式报价单..." />
        <select id="nfClType" class="select">
          <option value="follow_up">客户跟进</option>
          <option value="email">邮件回复</option>
          <option value="quote">核价/PI</option>
          <option value="sample">寄样追踪</option>
          <option value="aftersales">售后/复购</option>
        </select>
        <select id="nfClPriority" class="select">
          <option value="high">高优先级</option>
          <option value="normal" selected>普通</option>
          <option value="low">低</option>
        </select>
        <input type="text" id="nfClDueAt" value="${escapeHtml(tomorrow)}" placeholder="YYYY-MM-DD HH:mm" />
        <button type="button" class="btn btn-primary" id="nfClAddBtn">+ 新建待办</button>
      </div>

      <div class="nf-cl-tabs">
        <button type="button" class="nf-cl-tab ${clState.filter === "active" ? "is-active" : ""}" data-cl-filter="active">进行中 (${active.length})</button>
        <button type="button" class="nf-cl-tab ${clState.filter === "today" ? "is-active" : ""}" data-cl-filter="today">今日到期 (${todayDue.length})</button>
        <button type="button" class="nf-cl-tab ${clState.filter === "overdue" ? "is-active" : ""}" data-cl-filter="overdue">已逾期 (${overdue.length})</button>
        <button type="button" class="nf-cl-tab ${clState.filter === "done" ? "is-active" : ""}" data-cl-filter="done">已完成 (${done.length})</button>
      </div>

      <div class="nf-cl-list">
        ${list.length ? list.map((t) => {
          const isDone = Boolean(t.done || t.status === "completed");
          const over = isOverdue(t.dueAt, isDone);
          return `
            <div class="nf-cl-item ${isDone ? "is-done" : ""}">
              <div class="nf-cl-item-left">
                <input type="checkbox" class="nf-cl-check" ${isDone ? "checked" : ""} data-cl-toggle="${escapeHtml(t.id)}" />
                <div style="min-width:0;flex:1;">
                  <div class="nf-cl-title">${escapeHtml(t.title)}</div>
                  <div class="nf-cl-meta">
                    <span class="nf-prio ${t.priority === "urgent" || t.priority === "high" ? "high" : t.priority === "low" ? "low" : "normal"}">${t.priority === "urgent" ? "紧急" : t.priority === "high" ? "高" : t.priority === "low" ? "低" : "普通"}</span>
                    ${over ? `<span class="nf-prio overdue">已逾期</span>` : ""}
                    <span>类型：${escapeHtml(t.type || "跟进")}</span>
                    <span>截止：${escapeHtml(t.dueAt || "未设截止")}</span>
                    ${t.related ? `<span>关联：${escapeHtml(t.related)}</span>` : ""}
                  </div>
                </div>
              </div>
              <button type="button" class="btn btn-ghost danger" style="height:28px;font-size:11.5px;" data-cl-del="${escapeHtml(t.id)}">删除</button>
            </div>
          `;
        }).join("") : `<div class="nf-wb-card"><span class="nf-label">当前筛选条件下暂无待办事项。</span></div>`}
      </div>
    </div>
  `;

  qs<HTMLButtonElement>("#nfClRefreshBtn")?.addEventListener("click", () => void renderFollowupChecklist());

  host.querySelectorAll<HTMLButtonElement>("[data-cl-filter]").forEach((btn) => {
    btn.addEventListener("click", () => {
      clState.filter = (btn.dataset.clFilter || "active") as typeof clState.filter;
      void renderFollowupChecklist();
    });
  });

  qs<HTMLButtonElement>("#nfClAddBtn")?.addEventListener("click", async () => {
    const title = qs<HTMLInputElement>("#nfClTitle")?.value.trim() || "";
    const type = qs<HTMLSelectElement>("#nfClType")?.value || "follow_up";
    const priority = qs<HTMLSelectElement>("#nfClPriority")?.value || "normal";
    const dueAt = qs<HTMLInputElement>("#nfClDueAt")?.value.trim() || tomorrow;
    if (!title) { toast("请输入待办事项标题"); return; }
    try {
      await api("/api/todos", {
        method: "POST",
        body: JSON.stringify({ title, type, priority, dueAt, related: "" })
      });
      toast("已新建待办");
      void renderFollowupChecklist();
    } catch (err) {
      toast(err instanceof Error ? err.message : "新建待办失败");
    }
  });

  host.querySelectorAll<HTMLInputElement>("[data-cl-toggle]").forEach((cb) => {
    cb.addEventListener("change", async () => {
      const id = cb.dataset.clToggle;
      if (!id) return;
      try {
        if (cb.checked) {
          await api(`/api/todos/${encodeURIComponent(id)}/complete`, { method: "POST", body: JSON.stringify({}) });
          toast("已标记完成");
        } else {
          await api(`/api/todos/${encodeURIComponent(id)}/restore`, { method: "POST", body: JSON.stringify({}) });
          toast("已恢复为待处理");
        }
        void renderFollowupChecklist();
      } catch (err) {
        cb.checked = !cb.checked;
        toast(err instanceof Error ? err.message : "更新待办状态失败");
      }
    });
  });

  host.querySelectorAll<HTMLButtonElement>("[data-cl-del]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const id = btn.dataset.clDel;
      if (!id) return;
      try {
        await api(`/api/todos/${encodeURIComponent(id)}`, { method: "DELETE" });
        toast("已删除待办");
        void renderFollowupChecklist();
      } catch (err) {
        toast(err instanceof Error ? err.message : "删除待办失败");
      }
    });
  });
}

/** 登录页 5 角色快捷账号填充绑定 */
export function bindLoginFiveRoleChips(): void {
  const box = qs<HTMLElement>("#nfRoleQuickGrid");
  if (!box || box.dataset.bound === "1") return;
  box.dataset.bound = "1";
  box.querySelectorAll<HTMLButtonElement>("[data-role-email]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const email = btn.dataset.roleEmail || "";
      const emailEl = qs<HTMLInputElement>("#loginEmail");
      const passEl = qs<HTMLInputElement>("#loginPassword");
      if (emailEl) emailEl.value = email;
      if (passEl) {
        passEl.focus();
      }
      toast(`已填入「${btn.textContent?.trim() || ""}」账号：${email}`);
    });
  });
}
