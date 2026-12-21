/**
 * === CUSTOM: Muse 邮件协同与多封往来 AI 客户分析看板 ===
 * 独立外挂模块：打破 Muse 自动回信暗箱，按客户串联 1~N 封往来邮件，
 * 自动提炼客户意向/需求/Muse 已承诺事项，并支持一键人工接管刹车。
 */
import { activateNavView, openModal } from "../prototype-api";
import { escapeHtml, qs } from "./shared";
import { api, toast } from "./ui";

interface MuseThreadAiAnalysis {
  intentGrade: "A" | "B" | "C";
  stage: string;
  summary: string;
  customerNeeds: string[];
  museCommitments: string[];
  risksAndBlockers: string[];
  nextActions: string[];
  suggestTakeover: boolean;
  suggestTakeoverReason: string;
  analyzedMessageCount: number;
  modelName: string;
  updatedAt: string;
}

interface MuseMailThread {
  id: string;
  mailbox: string;
  customerEmail: string;
  customerDomain: string;
  customerName: string;
  company: string;
  country: string;
  customerId: string;
  leadId: string;
  ownerId: string;
  ownerName: string;
  takeoverStatus: "ai_active" | "human_takeover" | "paused";
  takeoverBy: string;
  takeoverAt: string;
  takeoverReason: string;
  subjectLatest: string;
  snippetLatest: string;
  lastDirection: string;
  lastMessageAt: string;
  messageCount: number;
  inboundCount: number;
  museReplyCount: number;
  humanReplyCount: number;
  unreadCount: number;
  intentGrade: "A" | "B" | "C" | "";
  stageLabel: string;
  aiAnalysis: MuseThreadAiAnalysis | null;
  aiAnalyzedAt: string;
}

interface MuseMailMessage {
  id: string;
  threadId: string;
  mailbox: string;
  direction: "inbound" | "outbound_muse" | "outbound_human" | "draft_muse";
  fromEmail: string;
  fromName: string;
  toEmail: string;
  subject: string;
  bodyText: string;
  museRuleName: string;
  museDecision: string;
  sentAt: string;
}

interface MuseOverviewResponse {
  isSupervisor: boolean;
  stats: {
    totalThreads: number;
    todayActive: number;
    gradeACount: number;
    suggestTakeoverCount: number;
    humanTakeoverCount: number;
    totalMuseReplies: number;
  };
  mailboxes: string[];
  threads: MuseMailThread[];
}

interface MuseMailOutboxItem {
  id: string;
  mailbox: string;
  toEmail: string;
  subject: string;
  status: "pending" | "sent" | "failed";
  errorMessage: string;
  createdByName: string;
  createdAt: string;
  sentAt: string;
}

const mmState = {
  loading: false,
  analyzing: false,
  sendingReply: false,
  isSupervisor: false,
  stats: {
    totalThreads: 0,
    todayActive: 0,
    gradeACount: 0,
    suggestTakeoverCount: 0,
    humanTakeoverCount: 0,
    totalMuseReplies: 0
  },
  mailboxes: [] as string[],
  threads: [] as MuseMailThread[],
  selectedThreadId: "",
  activeThread: null as MuseMailThread | null,
  activeMessages: [] as MuseMailMessage[],
  activeOutbox: [] as MuseMailOutboxItem[],
  filterMailbox: "",
  filterGrade: "",
  filterStatus: "",
  filterQuery: ""
};

function fmtTime(iso: string): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 16);
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  const hh = String(d.getHours()).padStart(2, "0");
  const mi = String(d.getMinutes()).padStart(2, "0");
  return `${mm}-${dd} ${hh}:${mi}`;
}

function takeoverBadge(status: MuseMailThread["takeoverStatus"]): string {
  if (status === "human_takeover") return `<span class="mm-badge human">人工已接管</span>`;
  if (status === "paused") return `<span class="mm-badge paused">已暂停 AI</span>`;
  return `<span class="mm-badge ai">Muse 自动运行</span>`;
}

function directionLabel(dir: MuseMailMessage["direction"]): string {
  if (dir === "inbound") return "客户来信";
  if (dir === "outbound_muse") return "我方发信 / 自动回复";
  if (dir === "outbound_human") return "业务员人工回复";
  return "待审草稿";
}

function csvCell(value: unknown): string {
  const s = String(value ?? "").replace(/\r?\n/g, " | ");
  return `"${s.replace(/"/g, '""')}"`;
}

function exportThreadsToCsv() {
  if (!mmState.threads.length) {
    toast("当前筛选条件下没有可导出的客户会话");
    return;
  }
  const headers = [
    "公司/名称", "客户邮箱", "接待邮箱", "负责人", "意向等级", "当前阶段",
    "往来总封数", "客户来信", "我方发信/AI回", "人工登记", "接管状态", "建议接管",
    "最近往来时间", "最新主题", "AI综合总结", "客户核心需求", "已承诺/已报价事项",
    "风险与卡点", "下一步建议"
  ];
  const lines = [headers.map(csvCell).join(",")];
  for (const t of mmState.threads) {
    const ai = t.aiAnalysis;
    const takeoverText = t.takeoverStatus === "human_takeover" ? "人工已接管" : t.takeoverStatus === "paused" ? "已暂停AI" : "自动运行";
    lines.push([
      t.company || t.customerName || t.customerEmail,
      t.customerEmail,
      t.mailbox,
      t.ownerName || "待分配",
      t.intentGrade || "未评级",
      t.stageLabel || ai?.stage || "",
      t.messageCount,
      t.inboundCount,
      t.museReplyCount,
      t.humanReplyCount,
      takeoverText,
      ai?.suggestTakeover ? `是(${ai.suggestTakeoverReason || ""})` : "否",
      t.lastMessageAt ? t.lastMessageAt.slice(0, 19).replace("T", " ") : "",
      t.subjectLatest,
      ai?.summary || "",
      (ai?.customerNeeds || []).join("；"),
      (ai?.museCommitments || []).join("；"),
      (ai?.risksAndBlockers || []).join("；"),
      (ai?.nextActions || []).join("；")
    ].map(csvCell).join(","));
  }
  const blob = new Blob(["\uFEFF" + lines.join("\r\n")], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `邮件协同客户分析总表_${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
  toast(`已导出 ${mmState.threads.length} 位客户分析总表（Excel 可直接打开）`);
}

async function fetchOverview() {
  mmState.loading = true;
  const params = new URLSearchParams();
  if (mmState.filterMailbox) params.set("mailbox", mmState.filterMailbox);
  if (mmState.filterGrade) params.set("grade", mmState.filterGrade);
  if (mmState.filterStatus) params.set("status", mmState.filterStatus);
  if (mmState.filterQuery) params.set("q", mmState.filterQuery);
  try {
    const data = await api<MuseOverviewResponse>(`/api/muse-mail/overview?${params.toString()}`);
    mmState.isSupervisor = Boolean(data.isSupervisor);
    mmState.stats = data.stats;
    mmState.mailboxes = data.mailboxes || [];
    mmState.threads = data.threads || [];
    if (!mmState.selectedThreadId && mmState.threads.length) {
      mmState.selectedThreadId = mmState.threads[0].id;
    } else if (mmState.selectedThreadId && !mmState.threads.some((t) => t.id === mmState.selectedThreadId)) {
      mmState.selectedThreadId = mmState.threads[0]?.id || "";
    }
  } finally {
    mmState.loading = false;
  }
}

async function fetchThreadDetail(threadId: string) {
  if (!threadId) {
    mmState.activeThread = null;
    mmState.activeMessages = [];
    mmState.activeOutbox = [];
    return;
  }
  const data = await api<{ thread: MuseMailThread; messages: MuseMailMessage[]; outbox?: MuseMailOutboxItem[] }>(
    `/api/muse-mail/threads/${encodeURIComponent(threadId)}`
  );
  mmState.activeThread = data.thread;
  mmState.activeMessages = data.messages || [];
  mmState.activeOutbox = data.outbox || [];
}

async function openMuseConfigModal() {
  try {
    const { config } = await api<{
      config: {
        webhookSecret: string;
        autoCreateLead: boolean;
        autoAnalyzeOnNewMessage: boolean;
      };
    }>("/api/muse-mail/config");

    const baseUrl = window.location.origin;
    const eventsUrl = `${baseUrl}/api/muse/events`;
    const policyUrl = `${baseUrl}/api/muse/policy?customerEmail=buyer@example.com`;
    const samplePayload = JSON.stringify(
      {
        mailbox: "sales@yourcompany.com",
        direction: "outbound_muse",
        externalMessageId: "msg_20261214_001",
        customerEmail: "buyer@client.com",
        customerName: "John Smith",
        company: "Client Trading Ltd",
        subject: "Re: PLA+ 1.75mm Inquiry",
        bodyText: "Dear John, thanks for your inquiry...",
        museRuleName: "标准询盘自动首响规则",
        museDecision: "客户询问常规型号价格，自动回复参考价与样板政策",
        sentAt: new Date().toISOString()
      },
      null,
      2
    );

    const html = `
      <div class="mm-config-modal">
        <p style="margin:0;color:var(--muted,#64748b);">
          在 Muse 外部 HTTP 规则里配置以下两个接口，即可把所有收发邮件实时白盒化同步到 CRM，并在回复前自动检查是否已被业务员人工接管。
        </p>
        <div>
          <strong>1. Webhook 鉴权密钥（Header: <code>X-Muse-Token</code>）</strong>
          <div class="mm-config-row" style="margin-top:6px;">
            <input type="text" id="mmSecretInput" readonly value="${escapeHtml(config.webhookSecret)}" />
            <button class="btn" type="button" id="mmCopySecret">复制密钥</button>
            <button class="btn btn-ghost danger" type="button" id="mmRotateSecret">重置密钥</button>
          </div>
        </div>
        <div>
          <strong>2. 自动化开关</strong>
          <div class="mm-config-row" style="margin-top:6px;">
            <label style="display:flex;align-items:center;gap:6px;cursor:pointer;">
              <input type="checkbox" id="mmAutoLead" ${config.autoCreateLead ? "checked" : ""} />
              <span>收到陌生询盘自动新建 CRM 线索</span>
            </label>
            <label style="display:flex;align-items:center;gap:6px;cursor:pointer;">
              <input type="checkbox" id="mmAutoAnalyze" ${config.autoAnalyzeOnNewMessage ? "checked" : ""} />
              <span>每收到/发出新邮件自动触发多封往来 AI 客户分析</span>
            </label>
            <button class="btn btn-primary" type="button" id="mmSaveConfig">保存开关</button>
          </div>
        </div>
        <div>
          <strong>3. Muse 上报收信 / 回信接口（POST）</strong>
          <pre>POST ${escapeHtml(eventsUrl)}
Header: X-Muse-Token: ${escapeHtml(config.webhookSecret)}
Header: Content-Type: application/json

${escapeHtml(samplePayload)}</pre>
          <small style="color:var(--muted,#64748b);">提示：<code>direction</code> 填 <code>inbound</code>（客户来信）、<code>outbound_muse</code>（Muse 自动回）或 <code>outbound_human</code>（人工回）；也支持传 <code>{ "events": [ ... ] }</code> 批量上报。</small>
        </div>
        <div>
          <strong>4. Muse 回信前「防乱回刹车」查询接口（GET）</strong>
          <pre>GET ${escapeHtml(policyUrl)}
Header: X-Muse-Token: ${escapeHtml(config.webhookSecret)}

// 返回示例：
{ "ok": true, "allowAutoReply": false, "takeoverStatus": "human_takeover", "customerContext": { ... } }</pre>
        </div>
      </div>
    `;

    openModal(
      "Muse 外部 HTTP API 接入配置",
      html,
      `<button class="btn" type="button" data-close-modal>关闭</button>`
    );

    qs<HTMLButtonElement>("#mmCopySecret")?.addEventListener("click", async () => {
      const val = qs<HTMLInputElement>("#mmSecretInput")?.value || "";
      await navigator.clipboard.writeText(val);
      toast("已复制 X-Muse-Token 密钥");
    });

    qs<HTMLButtonElement>("#mmRotateSecret")?.addEventListener("click", async () => {
      const res = await api<{ config: { webhookSecret: string } }>("/api/muse-mail/config/rotate-token", { method: "POST" });
      const inp = qs<HTMLInputElement>("#mmSecretInput");
      if (inp) inp.value = res.config.webhookSecret;
      toast("已生成新密钥，请同步更新 Muse 侧配置");
    });

    qs<HTMLButtonElement>("#mmSaveConfig")?.addEventListener("click", async () => {
      const autoCreateLead = Boolean(qs<HTMLInputElement>("#mmAutoLead")?.checked);
      const autoAnalyzeOnNewMessage = Boolean(qs<HTMLInputElement>("#mmAutoAnalyze")?.checked);
      await api("/api/muse-mail/config", {
        method: "PUT",
        body: JSON.stringify({ autoCreateLead, autoAnalyzeOnNewMessage })
      });
      toast("Muse 自动化配置已保存");
    });
  } catch (err) {
    toast(err instanceof Error ? err.message : "加载 Muse 接入配置失败");
  }
}

function renderPanelHtml() {
  const root = qs<HTMLElement>("#muse-mail");
  if (!root) return;

  const { stats, mailboxes, threads, activeThread, activeMessages, isSupervisor } = mmState;
  const ai = activeThread?.aiAnalysis || null;

  root.innerHTML = `
    <div class="mm-wrap">
      <header class="mm-topbar">
        <div>
          <p class="eyebrow" style="margin:0;font-size:11.5px;color:var(--brand,#0f766e);font-weight:600;">MAIL COLLABORATION · 全邮箱白盒协同与 AI 客户分析</p>
          <h1>邮件协同与客户分析</h1>
          <p class="mm-sub">
            ${isSupervisor ? "主管/管理员视图：全团队全部邮箱透明可见 · 自动串联同一客户全部来信与发信并提炼 AI 洞察" : "业务员视图：展示归属您的客户往来邮件、自动回复记录与 AI 分析"}
          </p>
        </div>
        <div class="mm-actions">
          <button class="btn" type="button" id="mmExportCsvBtn">导出分析总表 (Excel)</button>
          <button class="btn" type="button" id="mmBatchAnalyzeBtn">批量 AI 复盘</button>
          ${isSupervisor ? `<button class="btn" type="button" id="mmSimulateBtn">模拟联调</button>` : ""}
          ${isSupervisor ? `<button class="btn btn-primary" type="button" id="mmConfigBtn">同步密钥 / 接入配置</button>` : ""}
          <button class="btn" type="button" id="mmRefreshBtn">刷新</button>
        </div>
      </header>

      <div class="mm-kpis">
        <div class="mm-kpi"><span>全部客户会话</span><b>${stats.totalThreads}</b></div>
        <div class="mm-kpi brand"><span>A 类高意向客户</span><b>${stats.gradeACount}</b></div>
        <div class="mm-kpi warn"><span>建议人工接管</span><b>${stats.suggestTakeoverCount}</b></div>
        <div class="mm-kpi"><span>已人工接管</span><b>${stats.humanTakeoverCount}</b></div>
        <div class="mm-kpi"><span>Muse 累计自动回复</span><b>${stats.totalMuseReplies}</b></div>
      </div>

      <div class="mm-filters">
        <input type="search" id="mmSearchInput" placeholder="搜索公司 / 客户邮箱 / 邮件主题 / 内容关键词..." value="${escapeHtml(mmState.filterQuery)}" />
        <select id="mmMailboxFilter" class="select">
          <option value="">全部邮箱 (${mailboxes.length})</option>
          ${mailboxes.map((b) => `<option value="${escapeHtml(b)}" ${mmState.filterMailbox === b ? "selected" : ""}>${escapeHtml(b)}</option>`).join("")}
        </select>
        <select id="mmGradeFilter" class="select">
          <option value="">全部意向等级</option>
          <option value="A" ${mmState.filterGrade === "A" ? "selected" : ""}>A 类（高意向）</option>
          <option value="B" ${mmState.filterGrade === "B" ? "selected" : ""}>B 类（评估中）</option>
          <option value="C" ${mmState.filterGrade === "C" ? "selected" : ""}>C 类（初步了解）</option>
        </select>
        <select id="mmStatusFilter" class="select">
          <option value="">全部接管状态</option>
          <option value="ai_active" ${mmState.filterStatus === "ai_active" ? "selected" : ""}>Muse 自动运行</option>
          <option value="human_takeover" ${mmState.filterStatus === "human_takeover" ? "selected" : ""}>已人工接管</option>
          <option value="paused" ${mmState.filterStatus === "paused" ? "selected" : ""}>已暂停 AI</option>
        </select>
      </div>

      <div class="mm-board">
        <!-- 左栏：按客户聚合的会话列表 -->
        <div class="mm-panel">
          <div class="mm-panel-head">
            <div>
              <b>客户会话列表 (${threads.length})</b>
              <small>同一客户多封往来自动合并</small>
            </div>
          </div>
          <div class="mm-panel-body" id="mmThreadList">
            ${threads.length ? threads.map((t) => `
              <div class="mm-thread-item ${t.id === mmState.selectedThreadId ? "is-active" : ""}" data-thread-id="${escapeHtml(t.id)}">
                <div class="mm-thread-top">
                  <span class="mm-thread-company">${escapeHtml(t.company || t.customerName || t.customerEmail)}</span>
                  <span style="font-size:11px;color:var(--muted,#64748b);white-space:nowrap;">${escapeHtml(fmtTime(t.lastMessageAt))}</span>
                </div>
                <div class="mm-thread-meta">
                  ${t.intentGrade ? `<span class="mm-badge grade-${t.intentGrade}">${t.intentGrade}类</span>` : ""}
                  ${takeoverBadge(t.takeoverStatus)}
                  ${t.takeoverStatus === "ai_active" && t.aiAnalysis?.suggestTakeover ? `<span class="mm-badge alert">建议接管</span>` : ""}
                  <span>共 ${t.messageCount} 封（客${t.inboundCount} / AI${t.museReplyCount}）</span>
                </div>
                <div class="mm-thread-subject">${escapeHtml(t.subjectLatest)}</div>
                <div class="mm-thread-snippet">${escapeHtml(t.snippetLatest || t.customerEmail)}</div>
                <div class="mm-thread-meta">
                  <span>邮箱: ${escapeHtml(t.mailbox || "—")}</span>
                  <span>·</span>
                  <span>负责人: ${escapeHtml(t.ownerName || "待分配")}</span>
                </div>
              </div>
            `).join("") : `
              <div class="mm-empty">
                <p>暂无 Muse 同步过来的客户邮件会话。</p>
                ${isSupervisor ? `<p>点击右上角 <strong>「Muse 接入配置 / Token」</strong> 获取 Webhook 地址，或点 <strong>「模拟推入多轮对话」</strong> 立即体验效果。</p>` : ""}
              </div>
            `}
          </div>
        </div>

        <!-- 中栏：同一客户 1~N 封完整往来对话流 -->
        <div class="mm-panel">
          ${activeThread ? `
            <div class="mm-panel-head">
              <div>
                <b>${escapeHtml(activeThread.company || activeThread.customerName || activeThread.customerEmail)}</b>
                <small>
                  客户邮箱：${escapeHtml(activeThread.customerEmail)} · 接待邮箱：${escapeHtml(activeThread.mailbox || "—")} · 阶段：${escapeHtml(activeThread.stageLabel || "沟通中")}
                </small>
              </div>
              <div class="mm-actions">
                ${activeThread.takeoverStatus === "ai_active"
                  ? `<button class="btn btn-primary" type="button" id="mmTakeoverBtn">一键人工接管（刹车）</button>`
                  : `<button class="btn" type="button" id="mmResumeAiBtn">恢复 Muse 自动回复</button>`
                }
                <button class="btn" type="button" id="mmGoQuoteBtn">去快速报价台</button>
              </div>
            </div>
            <div class="mm-panel-body">
              ${activeMessages.map((m, idx) => `
                <article class="mm-msg ${escapeHtml(m.direction)}">
                  <div class="mm-msg-head">
                    <div>
                      <strong>#${idx + 1} ${escapeHtml(directionLabel(m.direction))}</strong>
                      <span style="color:var(--muted,#64748b);margin-left:6px;">${escapeHtml(m.fromName ? `${m.fromName} <${m.fromEmail}>` : m.fromEmail)}</span>
                    </div>
                    <span style="color:var(--muted,#64748b);">${escapeHtml(fmtTime(m.sentAt))}</span>
                  </div>
                  ${m.museRuleName || m.museDecision ? `
                    <div class="mm-msg-rule">
                      <strong>Muse 规则透明记录：</strong>${escapeHtml(m.museRuleName || "默认规则")}${m.museDecision ? ` — ${escapeHtml(m.museDecision)}` : ""}
                    </div>
                  ` : ""}
                  <div class="mm-msg-subject">${escapeHtml(m.subject)}</div>
                  <div class="mm-msg-body">${escapeHtml(m.bodyText || "(空正文)")}</div>
                </article>
              `).join("")}
            </div>
            <div class="mm-composer">
              ${mmState.activeOutbox.length ? `
                <div style="display:flex;flex-wrap:wrap;gap:6px;font-size:11.5px;">
                  ${mmState.activeOutbox.slice(0, 3).map((ob) => {
                    const cls = ob.status === "sent" ? "grade-A" : ob.status === "failed" ? "alert" : "human";
                    const label = ob.status === "sent" ? "已投递 Hostinger" : ob.status === "failed" ? `发送失败: ${ob.errorMessage || "未知错误"}` : "Hostinger 排队发送中...";
                    return `<span class="mm-badge ${cls}">${escapeHtml(ob.mailbox)} → ${escapeHtml(label)}</span>`;
                  }).join("")}
                </div>
              ` : ""}
              <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;">
                <input type="text" id="mmReplySubject" style="flex:1;min-width:220px;height:32px;font-size:12px;" placeholder="邮件主题" value="${escapeHtml(activeThread.subjectLatest.startsWith("Re:") ? activeThread.subjectLatest : `Re: ${activeThread.subjectLatest}`)}" />
                <span style="font-size:11.5px;color:var(--muted,#64748b);">发件箱：<strong>${escapeHtml(activeThread.mailbox || "—")}</strong></span>
              </div>
              <textarea id="mmNoteInput" placeholder="输入回复给客户的邮件正文（点击「立即发送邮件」将通过 Hostinger 自动发给客户并切换为人工接管）..."></textarea>
              <div class="mm-composer-foot">
                <small style="color:var(--muted,#64748b);">状态：${escapeHtml(activeThread.takeoverReason || (activeThread.takeoverStatus === "ai_active" ? "自动同步中" : "已人工接管"))}</small>
                <div class="mm-actions">
                  <button class="btn" type="button" id="mmSubmitNoteBtn">仅登记内部备注</button>
                  <button class="btn btn-primary" type="button" id="mmSendRealReplyBtn" ${mmState.sendingReply ? "disabled" : ""}>${mmState.sendingReply ? "提交发送中..." : "立即发送邮件给客户"}</button>
                </div>
              </div>
            </div>
          ` : `
            <div class="mm-panel-body">
              <div class="mm-empty">请在左侧选择一个客户会话查看完整往来邮件。</div>
            </div>
          `}
        </div>

        <!-- 右栏：多封往来邮件 AI 客户分析 -->
        <div class="mm-panel">
          <div class="mm-panel-head">
            <div>
              <b>多封往来 AI 客户分析</b>
              <small>${ai ? `已分析 ${ai.analyzedMessageCount} 封往来 · ${escapeHtml(fmtTime(ai.updatedAt))}` : "点击按钮基于全部往来邮件生成复盘"}</small>
            </div>
            ${activeThread ? `<button class="btn" type="button" id="mmAnalyzeBtn" ${mmState.analyzing ? "disabled" : ""}>${mmState.analyzing ? "分析中..." : "立即 AI 复盘"}</button>` : ""}
          </div>
          <div class="mm-panel-body">
            ${activeThread && ai ? `
              ${ai.suggestTakeover ? `
                <div class="mm-ai-card warn">
                  <h4>⚠ 建议立刻人工接管</h4>
                  <p>${escapeHtml(ai.suggestTakeoverReason || "该客户已进入关键洽谈阶段，建议业务员人工接管。")}</p>
                </div>
              ` : ""}

              <div class="mm-ai-card">
                <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
                  <h4>综合判断 · ${escapeHtml(ai.stage)}</h4>
                  <span class="mm-badge grade-${ai.intentGrade}">${ai.intentGrade} 类意向</span>
                </div>
                <p>${escapeHtml(ai.summary)}</p>
              </div>

              <div class="mm-ai-card">
                <h4>客户核心需求提取</h4>
                <ul class="mm-ai-list">
                  ${ai.customerNeeds.map((x) => `<li>${escapeHtml(x)}</li>`).join("")}
                </ul>
              </div>

              <div class="mm-ai-card commit">
                <h4>Muse 已承诺 / 已报价事项（接手防打架）</h4>
                <ul class="mm-ai-list">
                  ${ai.museCommitments.map((x) => `<li>${escapeHtml(x)}</li>`).join("")}
                </ul>
              </div>

              ${ai.risksAndBlockers.length ? `
                <div class="mm-ai-card warn">
                  <h4>风险与卡点提示</h4>
                  <ul class="mm-ai-list">
                    ${ai.risksAndBlockers.map((x) => `<li>${escapeHtml(x)}</li>`).join("")}
                  </ul>
                </div>
              ` : ""}

              <div class="mm-ai-card">
                <h4>下一步推进建议</h4>
                <ul class="mm-ai-list">
                  ${ai.nextActions.map((x) => `<li>${escapeHtml(x)}</li>`).join("")}
                </ul>
              </div>
              <small style="color:var(--muted,#64748b);font-size:11px;">分析引擎：${escapeHtml(ai.modelName)}</small>
            ` : `
              <div class="mm-empty">
                ${activeThread ? "尚未生成 AI 分析，请点击右上角「立即 AI 复盘」。" : "选择左侧客户会话后，此处将自动呈现该客户 1~N 封往来邮件的综合洞察与 Muse 已承诺清单。"}
              </div>
            `}
          </div>
        </div>
      </div>
    </div>
  `;

  bindMuseEvents();
}

function bindMuseEvents() {
  qs<HTMLButtonElement>("#mmRefreshBtn")?.addEventListener("click", () => {
    void renderMuseMail();
  });

  qs<HTMLButtonElement>("#mmExportCsvBtn")?.addEventListener("click", () => {
    exportThreadsToCsv();
  });

  qs<HTMLButtonElement>("#mmBatchAnalyzeBtn")?.addEventListener("click", async () => {
    try {
      const res = await api<{ queued: number; totalVisible: number }>("/api/muse-mail/analyze-pending", {
        method: "POST",
        body: JSON.stringify({ forceAll: false })
      });
      if (res.queued > 0) {
        toast(`已将 ${res.queued} 位待复盘客户加入后台 AI 分析队列，请稍后点击「刷新」查看结果`);
      } else {
        toast(`当前 ${res.totalVisible} 位客户均已完成最新 AI 复盘`);
      }
    } catch (err) {
      toast(err instanceof Error ? err.message : "批量复盘启动失败");
    }
  });

  qs<HTMLButtonElement>("#mmConfigBtn")?.addEventListener("click", () => {
    void openMuseConfigModal();
  });

  qs<HTMLButtonElement>("#mmSimulateBtn")?.addEventListener("click", async () => {
    try {
      const res = await api<{ threadId: string }>("/api/muse-mail/simulate", { method: "POST" });
      mmState.selectedThreadId = res.threadId || "";
      toast("已模拟推入 1 组 3 轮客户往来邮件并完成 AI 分析");
      await renderMuseMail();
    } catch (err) {
      toast(err instanceof Error ? err.message : "模拟联调失败");
    }
  });

  qs<HTMLInputElement>("#mmSearchInput")?.addEventListener("change", (e) => {
    mmState.filterQuery = (e.target as HTMLInputElement).value.trim();
    void renderMuseMail();
  });

  qs<HTMLSelectElement>("#mmMailboxFilter")?.addEventListener("change", (e) => {
    mmState.filterMailbox = (e.target as HTMLSelectElement).value;
    void renderMuseMail();
  });

  qs<HTMLSelectElement>("#mmGradeFilter")?.addEventListener("change", (e) => {
    mmState.filterGrade = (e.target as HTMLSelectElement).value;
    void renderMuseMail();
  });

  qs<HTMLSelectElement>("#mmStatusFilter")?.addEventListener("change", (e) => {
    mmState.filterStatus = (e.target as HTMLSelectElement).value;
    void renderMuseMail();
  });

  qs<HTMLElement>("#mmThreadList")?.querySelectorAll<HTMLElement>("[data-thread-id]").forEach((el) => {
    el.addEventListener("click", async () => {
      const id = el.dataset.threadId || "";
      if (!id) return;
      mmState.selectedThreadId = id;
      await fetchThreadDetail(id);
      renderPanelHtml();
    });
  });

  qs<HTMLButtonElement>("#mmAnalyzeBtn")?.addEventListener("click", async () => {
    if (!mmState.activeThread || mmState.analyzing) return;
    mmState.analyzing = true;
    renderPanelHtml();
    try {
      const res = await api<{ thread: MuseMailThread }>(`/api/muse-mail/threads/${encodeURIComponent(mmState.activeThread.id)}/analyze`, {
        method: "POST"
      });
      mmState.activeThread = res.thread;
      const idx = mmState.threads.findIndex((t) => t.id === res.thread.id);
      if (idx >= 0) mmState.threads[idx] = res.thread;
      toast("AI 客户复盘已更新");
    } catch (err) {
      toast(err instanceof Error ? err.message : "AI 复盘失败");
    } finally {
      mmState.analyzing = false;
      renderPanelHtml();
    }
  });

  qs<HTMLButtonElement>("#mmTakeoverBtn")?.addEventListener("click", async () => {
    if (!mmState.activeThread) return;
    const res = await api<{ thread: MuseMailThread }>(`/api/muse-mail/threads/${encodeURIComponent(mmState.activeThread.id)}/takeover`, {
      method: "PATCH",
      body: JSON.stringify({ status: "human_takeover" })
    });
    mmState.activeThread = res.thread;
    toast("已切换为人工接管，Muse 查询策略时将自动刹车");
    await renderMuseMail();
  });

  qs<HTMLButtonElement>("#mmResumeAiBtn")?.addEventListener("click", async () => {
    if (!mmState.activeThread) return;
    const res = await api<{ thread: MuseMailThread }>(`/api/muse-mail/threads/${encodeURIComponent(mmState.activeThread.id)}/takeover`, {
      method: "PATCH",
      body: JSON.stringify({ status: "ai_active" })
    });
    mmState.activeThread = res.thread;
    toast("已恢复 Muse 自动回复");
    await renderMuseMail();
  });

  qs<HTMLButtonElement>("#mmGoQuoteBtn")?.addEventListener("click", () => {
    activateNavView("quick-quote");
  });

  qs<HTMLButtonElement>("#mmSendRealReplyBtn")?.addEventListener("click", async () => {
    if (!mmState.activeThread || mmState.sendingReply) return;
    const input = qs<HTMLTextAreaElement>("#mmNoteInput");
    const subjEl = qs<HTMLInputElement>("#mmReplySubject");
    const bodyText = input?.value.trim() || "";
    const subject = subjEl?.value.trim() || "";
    if (!bodyText) {
      toast("请先输入要发送给客户的邮件正文");
      return;
    }
    mmState.sendingReply = true;
    renderPanelHtml();
    try {
      const res = await api<{ thread: MuseMailThread; messages: MuseMailMessage[]; outbox: MuseMailOutboxItem[] }>(
        `/api/muse-mail/threads/${encodeURIComponent(mmState.activeThread.id)}/reply`,
        {
          method: "POST",
          body: JSON.stringify({ subject, bodyText, mailbox: mmState.activeThread.mailbox })
        }
      );
      mmState.activeThread = res.thread;
      mmState.activeMessages = res.messages;
      mmState.activeOutbox = res.outbox || [];
      toast("已加入 Hostinger 发信队列，约 20 秒内自动投递给客户");
    } catch (err) {
      toast(err instanceof Error ? err.message : "发送邮件失败");
    } finally {
      mmState.sendingReply = false;
      renderPanelHtml();
    }
  });

  qs<HTMLButtonElement>("#mmSubmitNoteBtn")?.addEventListener("click", async () => {
    if (!mmState.activeThread) return;
    const input = qs<HTMLTextAreaElement>("#mmNoteInput");
    const content = input?.value.trim() || "";
    if (!content) {
      toast("请先输入回复或跟进内容");
      return;
    }
    const res = await api<{ thread: MuseMailThread; messages: MuseMailMessage[] }>(
      `/api/muse-mail/threads/${encodeURIComponent(mmState.activeThread.id)}/note`,
      {
        method: "POST",
        body: JSON.stringify({ content })
      }
    );
    mmState.activeThread = res.thread;
    mmState.activeMessages = res.messages;
    toast("已登记人工回复并自动切换为人工接管");
    renderPanelHtml();
  });
}

export async function renderMuseMail() {
  try {
    await fetchOverview();
    await fetchThreadDetail(mmState.selectedThreadId);
    renderPanelHtml();
  } catch (err) {
    const root = qs<HTMLElement>("#muse-mail");
    if (root) {
      root.innerHTML = `<div class="mm-empty"><p>加载 Muse 邮件协同看板失败：${escapeHtml(err instanceof Error ? err.message : String(err))}</p></div>`;
    }
  }
}
