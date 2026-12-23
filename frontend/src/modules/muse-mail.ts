/**
 * === CUSTOM: Muse 邮件协同与多封往来 AI 客户分析看板 ===
 * 独立外挂模块：打破 Muse 自动回信暗箱，按客户串联 1~N 封往来邮件，
 * 自动提炼客户意向/需求/Muse 已承诺事项，并支持一键人工接管刹车。
 */
import { activateNavView, openModal, state } from "../prototype-api";
import { prefillQuickQuoteFromMail } from "./quick-quote";
import { detectMailDocRequests, generateDocumentFromTrigger, type CoreDocType } from "./doc-center-bridge";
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
  bodyHtml?: string;
  museRuleName: string;
  museDecision: string;
  museRawMeta?: Record<string, unknown>;
  sentAt: string;
}

interface MuseSyncStatus {
  online: boolean;
  syncRunning: boolean;
  lastHeartbeatAt: string;
  lastTriggerAt: string;
  latestMessageAt: string;
  pendingOutboxCount: number;
  failedOutboxCount: number;
  sentCount: number;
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
    totalOutboundCount?: number;
    inboxPendingCount?: number;
  };
  syncStatus?: MuseSyncStatus;
  mailboxes: string[];
  owners?: Array<{ id: string; name: string }>;
  pendingThreadIds?: string[];
  threads: MuseMailThread[];
}

interface MuseMailOutboxItem {
  id: string;
  threadId?: string;
  mailbox: string;
  toEmail: string;
  subject: string;
  bodyText?: string;
  status: "pending" | "sent" | "failed";
  errorMessage: string;
  createdByName: string;
  createdAt: string;
  sentAt: string;
}

type MailBoxViewTab = "all" | "inbox" | "sent" | "queue";
type MuseAccountPurpose = "prospecting" | "customer_reply" | "fulfillment" | "monitor_only";

interface MuseExternalAccount {
  id: string;
  name: string;
  purpose: MuseAccountPurpose;
  enabled: boolean;
  webhookSecret: string;
  mailboxes: string[];
  autoCreateLead: boolean;
  onlyLeadOnInbound: boolean;
  autoAnalyzeOnNewMessage: boolean;
  allowAutoReply: boolean;
  notes: string;
  lastActiveAt: string;
  totalEvents: number;
  lastRuleName: string;
}

interface MuseReplyRule {
  id: string;
  name: string;
  category: string;
  enabled: boolean;
  triggerKeywords: string[];
  requiredPoints: string;
  forbiddenPoints: string;
  tone: string;
  templateEn: string;
  isBuiltin?: boolean;
}

interface MuseReplyDraft {
  subject: string;
  bodyText: string;
  zhSummary: string;
  matchedRuleId: string;
  matchedRuleName: string;
  commitmentsChecked: string[];
  modelName: string;
}

interface MuseWebhookConfigPayload {
  webhookSecret: string;
  autoCreateLead: boolean;
  autoAnalyzeOnNewMessage: boolean;
  autoDraftOnTakeover?: boolean;
  accounts?: MuseExternalAccount[];
  replyRules?: MuseReplyRule[];
}

const PURPOSE_META: Record<MuseAccountPurpose, { label: string; badgeCls: string; desc: string }> = {
  prospecting: { label: "获客开发型", badgeCls: "ai", desc: "专跑冷开发信，仅客户回信时建线索并分析" },
  customer_reply: { label: "客户回复型", badgeCls: "grade-A", desc: "全量收发同步 + 自动建线索 + AI复盘 + 防乱回刹车" },
  fulfillment: { label: "样品/售后型", badgeCls: "grade-B", desc: "归档老客与样品跟进，不重复新建陌生线索" },
  monitor_only: { label: "纯监听归档", badgeCls: "grade-C", desc: "仅同步存档白盒化，不建线索、禁止自动回复" }
};

let mmAutoPollTimer: number | null = null;
let mmSearchDebounceTimer: number | null = null;

const mmState = {
  loading: false,
  analyzing: false,
  translating: false,
  sendingReply: false,
  generatingReply: false,
  syncingNow: false,
  isSupervisor: false,
  bilingualEnabled: {} as Record<string, boolean>,
  showHtmlByMsgId: {} as Record<string, boolean>,
  translationsByMsgId: {} as Record<string, { subjectZh: string; bodyZh: string; engine: string; alreadyChinese: boolean }>,
  replyRules: [] as MuseReplyRule[],
  autoDraftOnTakeover: true,
  selectedRuleId: "auto",
  draftInstruction: "",
  draftByThread: {} as Record<string, MuseReplyDraft>,
  viewTab: "all" as MailBoxViewTab,
  stats: {
    totalThreads: 0,
    todayActive: 0,
    gradeACount: 0,
    suggestTakeoverCount: 0,
    humanTakeoverCount: 0,
    totalMuseReplies: 0,
    totalOutboundCount: 0,
    inboxPendingCount: 0
  },
  syncStatus: {
    online: false,
    syncRunning: false,
    lastHeartbeatAt: "",
    lastTriggerAt: "",
    latestMessageAt: "",
    pendingOutboxCount: 0,
    failedOutboxCount: 0,
    sentCount: 0
  } as MuseSyncStatus,
  mailboxes: [] as string[],
  owners: [] as Array<{ id: string; name: string }>,
  pendingThreadIds: [] as string[],
  threads: [] as MuseMailThread[],
  outboxList: [] as MuseMailOutboxItem[],
  sentMessages: [] as MuseMailMessage[],
  sentLimit: 200,
  hasMoreSent: false,
  selectedThreadId: "",
  activeThread: null as MuseMailThread | null,
  activeMessages: [] as MuseMailMessage[],
  activeOutbox: [] as MuseMailOutboxItem[],
  filterMailbox: "",
  filterOwner: "",
  filterGrade: "",
  filterStatus: "",
  filterDateFrom: "",
  filterDateTo: "",
  filterUnreadOnly: false,
  filterQuery: ""
};

function sanitizeEmailHtml(rawHtml: string): string {
  if (!rawHtml) return "";
  try {
    const parser = new DOMParser();
    const doc = parser.parseFromString(rawHtml, "text/html");
    const blockedTags = ["script", "iframe", "object", "embed", "form", "style", "meta", "link", "base", "applet"];
    blockedTags.forEach((tag) => doc.querySelectorAll(tag).forEach((el) => el.remove()));
    doc.body.querySelectorAll("*").forEach((el) => {
      for (const attr of Array.from(el.attributes)) {
        const name = attr.name.toLowerCase();
        const val = attr.value.trim().toLowerCase();
        if (name.startsWith("on") || name === "srcdoc") {
          el.removeAttribute(attr.name);
        } else if ((name === "href" || name === "src" || name === "action") && (val.startsWith("javascript:") || val.startsWith("vbscript:") || val.startsWith("data:text/html"))) {
          el.removeAttribute(attr.name);
        }
      }
      if (el.tagName === "A") {
        el.setAttribute("target", "_blank");
        el.setAttribute("rel", "noopener noreferrer");
      }
    });
    return doc.body.innerHTML;
  } catch {
    return escapeHtml(rawHtml);
  }
}

function extractMessageAttachments(meta?: Record<string, unknown>): Array<{ filename: string; size?: number; url?: string }> {
  if (!meta || !Array.isArray(meta.attachments)) return [];
  return meta.attachments
    .map((item) => {
      if (typeof item === "string") return { filename: item };
      if (item && typeof item === "object") {
        const obj = item as Record<string, unknown>;
        const filename = String(obj.filename || obj.name || "").trim();
        if (!filename) return null;
        return {
          filename,
          size: typeof obj.size === "number" ? obj.size : undefined,
          url: typeof obj.url === "string" && /^https?:\/\//i.test(obj.url) ? obj.url : undefined
        };
      }
      return null;
    })
    .filter((x): x is { filename: string; size?: number; url?: string } => Boolean(x));
}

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
  if (mmState.filterOwner) params.set("owner", mmState.filterOwner);
  if (mmState.filterGrade) params.set("grade", mmState.filterGrade);
  if (mmState.filterStatus) params.set("status", mmState.filterStatus);
  if (mmState.filterDateFrom) params.set("dateFrom", mmState.filterDateFrom);
  if (mmState.filterDateTo) params.set("dateTo", mmState.filterDateTo);
  if (mmState.filterUnreadOnly) params.set("unreadOnly", "1");
  if (mmState.filterQuery) params.set("q", mmState.filterQuery);
  try {
    const data = await api<MuseOverviewResponse>(`/api/muse-mail/overview?${params.toString()}`);
    mmState.isSupervisor = Boolean(data.isSupervisor);
    mmState.stats = {
      ...mmState.stats,
      ...data.stats,
      totalOutboundCount: data.stats.totalOutboundCount ?? data.stats.totalMuseReplies ?? 0,
      inboxPendingCount: data.stats.inboxPendingCount ?? 0
    };
    if (data.syncStatus) mmState.syncStatus = data.syncStatus;
    mmState.mailboxes = data.mailboxes || [];
    mmState.owners = data.owners || [];
    mmState.pendingThreadIds = data.pendingThreadIds || [];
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

async function fetchOutboxAndSent() {
  const data = await api<{
    outbox: MuseMailOutboxItem[];
    sentMessages: MuseMailMessage[];
    hasMoreSent?: boolean;
    syncStatus?: MuseSyncStatus;
  }>(`/api/muse-mail/outbox?limit=${mmState.sentLimit}`);
  mmState.outboxList = data.outbox || [];
  mmState.sentMessages = data.sentMessages || [];
  mmState.hasMoreSent = Boolean(data.hasMoreSent);
  if (data.syncStatus) mmState.syncStatus = data.syncStatus;
}

async function openSyncOpsModal() {
  try {
    const [eventsRes, dupRes] = await Promise.all([
      api<{
        stats24h?: { lastCallbackAt?: string; created?: number; duplicate?: number; skipped?: number; failed?: number; consecutiveFailures?: number };
        deadLetters?: Array<{ id: string; externalMessageId: string; mailbox: string; direction: string; customerEmail: string; errorMessage: string; receivedAt: string }>;
      }>("/api/muse-mail/sync-events?limit=60"),
      api<{
        duplicateGroupCount?: number;
        groups?: Array<{ groupKey: string; count?: number; threads: Array<{ id: string; customerEmail: string; company: string; mailbox: string; messageCount: number; lastMessageAt: string }> }>;
      }>("/api/muse-mail/threads/duplicates")
    ]);

    const s = eventsRes.stats24h || {};
    const deadLetters = eventsRes.deadLetters || [];
    const groups = dupRes.groups || [];

    const html = `
      <div class="mm-config-modal" id="mmOpsModalRoot">
        <div class="mm-cfg-section">
          <div class="mm-cfg-bar">
            <strong>1. Muse 同步事件与死信队列（近 24 小时）</strong>
            <button class="btn" type="button" id="mmOpsReclassifyBtn">🔄 一键重分类存量会话</button>
          </div>
          <div class="mm-ops-kpis">
            <div class="mm-ops-kpi"><span>24h 新增入库</span><b>${s.created ?? 0}</b></div>
            <div class="mm-ops-kpi"><span>24h 幂等去重</span><b>${s.duplicate ?? 0}</b></div>
            <div class="mm-ops-kpi"><span>24h 失败 / 死信</span><b style="color:${(s.failed ?? 0) > 0 ? "#b91c1c" : "#0f172a"};">${s.failed ?? 0}</b></div>
            <div class="mm-ops-kpi"><span>最近回调时间</span><b style="font-size:13px;">${s.lastCallbackAt ? escapeHtml(fmtTime(s.lastCallbackAt)) : "暂无"}</b></div>
          </div>
          ${deadLetters.length ? `
            <div style="max-height:180px;overflow:auto;border:1px solid #e2e8f0;border-radius:8px;">
              <table class="mm-outbox-table">
                <thead><tr><th>时间</th><th>邮箱 / 客户</th><th>失败原因</th><th>操作</th></tr></thead>
                <tbody>
                  ${deadLetters.map((d) => `
                    <tr>
                      <td style="white-space:nowrap;">${escapeHtml(fmtTime(d.receivedAt))}</td>
                      <td><div>${escapeHtml(d.mailbox || "—")}</div><small style="color:#64748b;">${escapeHtml(d.customerEmail || d.externalMessageId)}</small></td>
                      <td style="color:#b91c1c;">${escapeHtml(d.errorMessage || "未知错误")}</td>
                      <td><button class="btn btn-sm btn-primary" type="button" data-ops-replay="${escapeHtml(d.id)}">重放</button></td>
                    </tr>
                  `).join("")}
                </tbody>
              </table>
            </div>
          ` : `<div class="mm-cfg-hint">✅ 当前无失败死信事件。</div>`}
        </div>

        <div class="mm-cfg-section">
          <strong>2. 重复拆分会话检测与合并（共 ${groups.length} 组）</strong>
          ${groups.length ? `
            <div class="mm-acc-list">
              ${groups.map((g) => {
                const primary = g.threads[0];
                const secondaries = g.threads.slice(1);
                return `
                  <div class="mm-acc-card" style="cursor:default;">
                    <div class="mm-acc-top">
                      <b>${escapeHtml(g.groupKey)}（主会话：${escapeHtml(primary.customerEmail)} · ${primary.messageCount} 封）</b>
                      ${secondaries.map((sec) => `
                        <button class="btn btn-sm btn-primary" type="button" data-ops-merge-primary="${escapeHtml(primary.id)}" data-ops-merge-secondary="${escapeHtml(sec.id)}">
                          合并 ${escapeHtml(sec.customerEmail)} (${sec.messageCount}封) → 主会话
                        </button>
                      `).join("")}
                    </div>
                    <div class="mm-acc-meta">
                      ${g.threads.map((t) => `<span>${escapeHtml(t.customerEmail)} (${t.messageCount}封 · ${escapeHtml(fmtTime(t.lastMessageAt))})</span>`).join(" / ")}
                    </div>
                  </div>
                `;
              }).join("")}
            </div>
          ` : `<div class="mm-cfg-hint">✅ 当前无重复拆分的客户会话。</div>`}
        </div>
      </div>
    `;

    openModal("📡 同步观测 · 死信重放与重复会话合并", html, `<button class="btn" type="button" data-close-modal>关闭</button>`);

    const root = qs<HTMLElement>("#mmOpsModalRoot");
    root?.querySelector<HTMLButtonElement>("#mmOpsReclassifyBtn")?.addEventListener("click", async (e) => {
      const btn = e.currentTarget as HTMLButtonElement;
      btn.disabled = true;
      btn.textContent = "重分类执行中...";
      try {
        const res = await api<{ after: { pendingCount: number; gradeA: number } }>("/api/muse-mail/reclassify-all", { method: "POST" });
        toast(`存量会话重分类完成：真实待回复 ${res.after?.pendingCount ?? 0} 家，A 类 ${res.after?.gradeA ?? 0} 家`);
        await renderMuseMail();
      } catch (err) {
        toast(err instanceof Error ? err.message : "重分类失败");
      } finally {
        btn.disabled = false;
        btn.textContent = "🔄 一键重分类存量会话";
      }
    });

    root?.querySelectorAll<HTMLButtonElement>("[data-ops-replay]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const id = btn.dataset.opsReplay || "";
        btn.disabled = true;
        try {
          await api(`/api/muse-mail/sync-events/${encodeURIComponent(id)}/replay`, { method: "POST" });
          toast("死信事件重放成功");
          await openSyncOpsModal();
          await renderMuseMail();
        } catch (err) {
          toast(err instanceof Error ? err.message : "重放失败");
          btn.disabled = false;
        }
      });
    });

    root?.querySelectorAll<HTMLButtonElement>("[data-ops-merge-primary]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const primaryThreadId = btn.dataset.opsMergePrimary || "";
        const secondaryThreadId = btn.dataset.opsMergeSecondary || "";
        btn.disabled = true;
        try {
          const res = await api<{ movedMessages: number; totalMessages: number }>("/api/muse-mail/threads/merge", {
            method: "POST",
            body: JSON.stringify({ primaryThreadId, secondaryThreadId })
          });
          toast(`合并成功：迁移 ${res.movedMessages} 封，主会话现共 ${res.totalMessages} 封`);
          await openSyncOpsModal();
          await renderMuseMail();
        } catch (err) {
          toast(err instanceof Error ? err.message : "合并失败");
          btn.disabled = false;
        }
      });
    });
  } catch (err) {
    toast(err instanceof Error ? err.message : "加载同步观测数据失败");
  }
}

function openComposeEmailModal() {
  const boxOptions = mmState.mailboxes.length
    ? mmState.mailboxes
    : ["sales@nexfab3d.com", "info@nexfab3d.com", "support@nexfab3d.com"];
  openModal(
    "✉️ 写新邮件（通过 Hostinger 通道直接发出）",
    `
      <div style="display:grid;gap:12px;">
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;">
          <label style="display:grid;gap:4px;font-size:12.5px;">
            <span>选择发件邮箱</span>
            <select id="mmComposeMailbox" class="select">
              ${boxOptions.map((b) => `<option value="${escapeHtml(b)}">${escapeHtml(b)}</option>`).join("")}
            </select>
          </label>
          <label style="display:grid;gap:4px;font-size:12.5px;">
            <span>收件人邮箱 *</span>
            <input type="email" id="mmComposeTo" placeholder="buyer@company.com" />
          </label>
        </div>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;">
          <label style="display:grid;gap:4px;font-size:12.5px;">
            <span>客户公司名称（选填）</span>
            <input type="text" id="mmComposeCompany" placeholder="如 Acme 3D Ltd" />
          </label>
          <label style="display:grid;gap:4px;font-size:12.5px;">
            <span>邮件主题 *</span>
            <input type="text" id="mmComposeSubject" placeholder="Quotation / Follow-up for 3D Printing Filament" />
          </label>
        </div>
        <label style="display:grid;gap:4px;font-size:12.5px;">
          <span>邮件正文 *</span>
          <textarea id="mmComposeBody" rows="8" placeholder="Dear ...&#10;&#10;Thank you for your inquiry..."></textarea>
        </label>
        <p style="margin:0;font-size:12px;color:var(--muted,#64748b);">提交后将立即进入 Hostinger 发信队列（约 20 秒内投递），并自动归入「发件箱」与客户往来会话。</p>
      </div>
    `,
    `<button class="btn" type="button" data-close-modal>取消</button><button class="btn btn-primary" type="button" id="mmComposeSubmitBtn">立即发送邮件</button>`
  );

  qs<HTMLButtonElement>("#mmComposeSubmitBtn")?.addEventListener("click", async (e) => {
    const btn = e.currentTarget as HTMLButtonElement;
    const mailbox = qs<HTMLSelectElement>("#mmComposeMailbox")?.value.trim() || "";
    const toEmail = qs<HTMLInputElement>("#mmComposeTo")?.value.trim() || "";
    const company = qs<HTMLInputElement>("#mmComposeCompany")?.value.trim() || "";
    const subject = qs<HTMLInputElement>("#mmComposeSubject")?.value.trim() || "";
    const bodyText = qs<HTMLTextAreaElement>("#mmComposeBody")?.value.trim() || "";
    if (!toEmail || !subject || !bodyText) {
      toast("请填写完整的收件人邮箱、主题与正文");
      return;
    }
    btn.disabled = true;
    btn.textContent = "提交发送中...";
    try {
      const res = await api<{ ok: boolean; threadId: string }>("/api/muse-mail/compose", {
        method: "POST",
        body: JSON.stringify({ mailbox, toEmail, company, subject, bodyText })
      });
      toast("已加入 Hostinger 发信队列，约 20 秒内投递");
      qs<HTMLButtonElement>("[data-close-modal]")?.click();
      mmState.selectedThreadId = res.threadId || mmState.selectedThreadId;
      mmState.viewTab = "queue";
      await renderMuseMail();
    } catch (err) {
      toast(err instanceof Error ? err.message : "发送失败");
      btn.disabled = false;
      btn.textContent = "立即发送邮件";
    }
  });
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

async function fetchReplyRules() {
  try {
    const res = await api<{ rules: MuseReplyRule[]; autoDraftOnTakeover?: boolean }>("/api/muse-mail/reply-rules");
    mmState.replyRules = Array.isArray(res.rules) ? res.rules : [];
    mmState.autoDraftOnTakeover = res.autoDraftOnTakeover !== false;
  } catch {
    // ignore if unavailable
  }
}

const lastGeneratedDraftByThread: Record<string, string> = {};

async function generateReplyForActiveThread(options?: { forceFresh?: boolean; silent?: boolean }) {
  const thread = mmState.activeThread;
  if (!thread || mmState.generatingReply) return;
  const tid = thread.id;
  const currentBody = qs<HTMLTextAreaElement>("#mmNoteInput")?.value.trim() || mmState.draftByThread[tid]?.bodyText?.trim() || "";
  const isRevise = !options?.forceFresh && Boolean(currentBody);
  const previousDraft = lastGeneratedDraftByThread[tid] || "";

  mmState.generatingReply = true;
  renderPanelHtml();
  try {
    const res = await api<{ ok: boolean; draft: MuseReplyDraft }>(
      `/api/muse-mail/threads/${encodeURIComponent(tid)}/generate-reply`,
      {
        method: "POST",
        body: JSON.stringify(
          isRevise
            ? { ruleId: "auto", previousDraft, editedDraft: currentBody }
            : { ruleId: "auto" }
        )
      }
    );
    if (res.draft) {
      mmState.draftByThread[tid] = res.draft;
      lastGeneratedDraftByThread[tid] = res.draft.bodyText || "";
      if (!options?.silent) {
        toast(isRevise ? "已按你的修改重新生成整封回复草稿" : `已按规则「${res.draft.matchedRuleName}」生成回复草稿`);
      }
    }
  } catch (err) {
    if (!options?.silent) {
      toast(err instanceof Error ? err.message : "按规则生成回复失败");
    }
  } finally {
    mmState.generatingReply = false;
    renderPanelHtml();
  }
}

async function openMuseConfigModal(initialTab: "accounts" | "rules" = "accounts") {
  try {
    const resp = await api<{ config: MuseWebhookConfigPayload }>("/api/muse-mail/config");
    let currentConfig: MuseWebhookConfigPayload = resp.config;
    let activeTab: "accounts" | "rules" = initialTab;
    let selectedAccountId = "default";
    let showAddAccountForm = false;
    let showAddRuleForm = false;
    let editingRuleId = "";

    const baseUrl = window.location.origin;
    const eventsUrl = `${baseUrl}/api/muse/events`;

    const buildSnippet = (secret: string, sampleMailbox: string) => {
      const policyUrl = `${baseUrl}/api/muse/policy?customerEmail=buyer@example.com${sampleMailbox ? `&mailbox=${encodeURIComponent(sampleMailbox)}` : ""}`;
      const samplePayload = JSON.stringify(
        {
          mailbox: sampleMailbox || "sales@nexfab3d.com",
          direction: "outbound_muse",
          externalMessageId: "msg_20261222_001",
          customerEmail: "buyer@client.com",
          customerName: "John Smith",
          company: "Client Trading Ltd",
          subject: "Re: PLA+ 1.75mm Inquiry",
          bodyText: "Dear John, thanks for your inquiry...",
          museRuleName: "标准询盘自动首响规则",
          sentAt: new Date().toISOString()
        },
        null,
        2
      );
      return { policyUrl, samplePayload, secret };
    };

    const renderModalBody = (): string => {
      const accounts = currentConfig.accounts || [];
      const rules = currentConfig.replyRules || [];
      const selectedAcc = accounts.find((a) => a.id === selectedAccountId) || null;
      const activeSecret = selectedAcc ? selectedAcc.webhookSecret : currentConfig.webhookSecret;
      const sampleMailbox = selectedAcc?.mailboxes?.[0] || "sales@nexfab3d.com";
      const snippet = buildSnippet(activeSecret, sampleMailbox);

      const accountsTabHtml = `
        <div class="mm-cfg-section">
          <div class="mm-cfg-bar">
            <div>
              <strong>已接入的 Muse 账号通道（共 ${accounts.length + 1} 个）</strong>
              <div class="mm-cfg-hint">不同 Muse 账号按功能隔离密钥、邮箱白名单与自动建线索/AI分析策略，互不串号。</div>
            </div>
            <button class="btn btn-primary" type="button" id="mmToggleAddAccBtn">${showAddAccountForm ? "收起表单" : "+ 添加 Muse 账号"}</button>
          </div>

          ${showAddAccountForm ? `
            <div class="mm-cfg-form" id="mmAddAccForm">
              <div class="mm-cfg-form-grid">
                <label>
                  <span>账号名称 *</span>
                  <input type="text" id="mmNewAccName" placeholder="如：Muse-欧美获客组 / Muse-主询盘回复" />
                </label>
                <label>
                  <span>功能定位 *</span>
                  <select id="mmNewAccPurpose">
                    <option value="prospecting">获客开发型（冷开发信 · 仅客户回信才建线索）</option>
                    <option value="customer_reply" selected>客户回复型（全量同步 + 自动建线索 + 防乱回）</option>
                    <option value="fulfillment">样品/售后型（归档跟进 · 不重复建陌生线索）</option>
                    <option value="monitor_only">纯监听归档（仅白盒存档 · 禁止自动回复）</option>
                  </select>
                </label>
              </div>
              <label style="display:grid;gap:4px;">
                <span>绑定邮箱白名单（选填，多个用逗号或换行分隔；留空表示不限制邮箱）</span>
                <textarea id="mmNewAccMailboxes" rows="2" placeholder="例如：xuwei@nexfab3d.com, liqinsu@nexfab3d.com"></textarea>
              </label>
              <div class="mm-config-row">
                <label class="mm-chk"><input type="checkbox" id="mmNewAccAutoLead" checked /><span>自动建线索</span></label>
                <label class="mm-chk"><input type="checkbox" id="mmNewAccOnlyInbound" /><span>仅客户回信时建线索</span></label>
                <label class="mm-chk"><input type="checkbox" id="mmNewAccAutoAi" checked /><span>自动触发 AI 分析</span></label>
                <label class="mm-chk"><input type="checkbox" id="mmNewAccAllowReply" checked /><span>允许自动回复</span></label>
              </div>
              <div class="mm-config-row" style="justify-content:space-between;">
                <input type="text" id="mmNewAccNotes" placeholder="备注说明（选填，如：负责德国/美国区冷开发）" style="flex:1;min-width:200px;" />
                <button class="btn btn-primary" type="button" id="mmCreateAccSubmit">确认添加并生成密钥</button>
              </div>
            </div>
          ` : ""}

          <div class="mm-acc-list">
            <div class="mm-acc-card ${selectedAccountId === "default" ? "is-selected" : ""}" data-select-acc="default">
              <div class="mm-acc-top">
                <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
                  <b>默认主通道（全局兼容）</b>
                  <span class="mm-badge grade-A">系统默认</span>
                  <span class="mm-badge grade-B">启用中</span>
                </div>
                <small style="color:var(--muted,#64748b);">兼容现有 10 邮箱同步脚本</small>
              </div>
              <div class="mm-acc-meta">
                <span>邮箱范围：全部邮箱</span>
                <span>自动建线索：${currentConfig.autoCreateLead ? "开" : "关"}</span>
                <span>自动 AI 复盘：${currentConfig.autoAnalyzeOnNewMessage ? "开" : "关"}</span>
              </div>
            </div>

            ${accounts.map((acc) => {
              const pm = PURPOSE_META[acc.purpose] || PURPOSE_META.customer_reply;
              return `
                <div class="mm-acc-card ${selectedAccountId === acc.id ? "is-selected" : ""}" data-select-acc="${escapeHtml(acc.id)}">
                  <div class="mm-acc-top">
                    <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
                      <b>${escapeHtml(acc.name)}</b>
                      <span class="mm-badge ${pm.badgeCls}">${escapeHtml(pm.label)}</span>
                      <span class="mm-badge ${acc.enabled ? "grade-A" : "paused"}">${acc.enabled ? "启用中" : "已停用"}</span>
                    </div>
                    <div style="display:flex;align-items:center;gap:6px;">
                      <button class="btn nf-xs-btn" type="button" data-toggle-acc="${escapeHtml(acc.id)}" data-next-enabled="${acc.enabled ? "0" : "1"}">${acc.enabled ? "停用" : "启用"}</button>
                      <button class="btn btn-ghost danger nf-xs-btn" type="button" data-del-acc="${escapeHtml(acc.id)}">删除</button>
                    </div>
                  </div>
                  <div class="mm-acc-meta">
                    <span>邮箱范围：${acc.mailboxes.length ? escapeHtml(acc.mailboxes.join(", ")) : "全部邮箱"}</span>
                    <span>累计推送：${acc.totalEvents || 0} 条</span>
                    <span>最近活跃：${acc.lastActiveAt ? escapeHtml(fmtTime(acc.lastActiveAt)) : "尚未推送"}</span>
                  </div>
                  ${acc.notes ? `<div class="mm-cfg-hint" style="margin-top:4px;">备注：${escapeHtml(acc.notes)}</div>` : ""}
                </div>
              `;
            }).join("")}
          </div>
        </div>

        <div class="mm-cfg-section">
          <strong>当前选中账号：${escapeHtml(selectedAcc ? selectedAcc.name : "默认主通道（全局兼容）")} — 专属接入信息</strong>
          <div class="mm-config-row" style="margin-top:6px;">
            <input type="text" id="mmSecretInput" readonly value="${escapeHtml(activeSecret)}" />
            <button class="btn" type="button" id="mmCopySecret">复制 X-Muse-Token</button>
            <button class="btn btn-ghost danger" type="button" id="mmRotateSecret">重置此账号密钥</button>
          </div>
          ${!selectedAcc ? `
            <div class="mm-config-row" style="margin-top:8px;">
              <label class="mm-chk"><input type="checkbox" id="mmAutoLead" ${currentConfig.autoCreateLead ? "checked" : ""} /><span>默认通道：收到陌生询盘自动新建线索</span></label>
              <label class="mm-chk"><input type="checkbox" id="mmAutoAnalyze" ${currentConfig.autoAnalyzeOnNewMessage ? "checked" : ""} /><span>默认通道：自动触发 AI 客户分析</span></label>
              <button class="btn btn-primary nf-xs-btn" type="button" id="mmSaveConfig">保存默认开关</button>
            </div>
          ` : `
            <div class="mm-config-row" style="margin-top:8px;">
              <label class="mm-chk"><input type="checkbox" id="mmSelAccAutoLead" ${selectedAcc.autoCreateLead ? "checked" : ""} /><span>自动建线索</span></label>
              <label class="mm-chk"><input type="checkbox" id="mmSelAccOnlyInbound" ${selectedAcc.onlyLeadOnInbound ? "checked" : ""} /><span>仅客户回信建线索</span></label>
              <label class="mm-chk"><input type="checkbox" id="mmSelAccAutoAi" ${selectedAcc.autoAnalyzeOnNewMessage ? "checked" : ""} /><span>自动 AI 复盘</span></label>
              <label class="mm-chk"><input type="checkbox" id="mmSelAccAllowReply" ${selectedAcc.allowAutoReply ? "checked" : ""} /><span>允许自动回复</span></label>
              <button class="btn btn-primary nf-xs-btn" type="button" id="mmSaveSelAccFlags">保存此账号策略</button>
            </div>
          `}
        </div>

        <div class="mm-cfg-section">
          <strong>Muse 上报收信 / 回信接口（POST）</strong>
          <pre>POST ${escapeHtml(eventsUrl)}
Header: X-Muse-Token: ${escapeHtml(snippet.secret)}
Header: Content-Type: application/json

${escapeHtml(snippet.samplePayload)}</pre>
          <strong style="display:block;margin-top:8px;">Muse 回信前「防乱回刹车」查询接口（GET）</strong>
          <pre>GET ${escapeHtml(snippet.policyUrl)}
Header: X-Muse-Token: ${escapeHtml(snippet.secret)}</pre>
        </div>
      `;

      const editingRule = editingRuleId ? rules.find((r) => r.id === editingRuleId) || null : null;
      const rulesTabHtml = `
        <div class="mm-cfg-section">
          <div class="mm-cfg-bar">
            <label class="mm-chk" style="font-weight:600;">
              <input type="checkbox" id="mmAutoDraftOnTakeover" ${currentConfig.autoDraftOnTakeover !== false ? "checked" : ""} />
              <span>点击「一键人工接管」时，自动按命中规则生成英文回复草稿（填入回复框，人工确认后再发）</span>
            </label>
            <button class="btn btn-primary" type="button" id="mmToggleAddRuleBtn">${showAddRuleForm ? "收起规则表单" : "+ 添加回复规则"}</button>
          </div>

          ${(showAddRuleForm || editingRule) ? `
            <div class="mm-cfg-form" id="mmRuleForm">
              <div class="mm-cfg-form-grid">
                <label>
                  <span>规则名称 *</span>
                  <input type="text" id="mmRuleName" value="${escapeHtml(editingRule?.name || "")}" placeholder="如：大客户 OEM 定制报价回复" />
                </label>
                <label>
                  <span>触发关键词（逗号分隔，用于自动匹配客户来信）</span>
                  <input type="text" id="mmRuleKeywords" value="${escapeHtml((editingRule?.triggerKeywords || []).join(", "))}" placeholder="如：oem, custom box, logo, private label" />
                </label>
              </div>
              <label style="display:grid;gap:4px;">
                <span>必含要点 / SOP 规则</span>
                <textarea id="mmRuleRequired" rows="2" placeholder="如：明确 OEM 起订量 1000 卷、7 天有效期、T/T 30% 定金...">${escapeHtml(editingRule?.requiredPoints || "")}</textarea>
              </label>
              <div class="mm-cfg-form-grid">
                <label>
                  <span>禁区红线</span>
                  <input type="text" id="mmRuleForbidden" value="${escapeHtml(editingRule?.forbiddenPoints || "严禁主动提 PayPal；严禁与 Muse 历史承诺矛盾")}" />
                </label>
                <label>
                  <span>语气风格</span>
                  <input type="text" id="mmRuleTone" value="${escapeHtml(editingRule?.tone || "专业务实、外贸厂家直接口吻")}" />
                </label>
              </div>
              <label style="display:grid;gap:4px;">
                <span>英文参考骨架（支持变量 {{customerName}}、{{company}}、{{senderName}}；AI 不可用时作兜底模板）</span>
                <textarea id="mmRuleTemplate" rows="5" placeholder="Hi {{customerName}},&#10;&#10;Thank you for your email...">${escapeHtml(editingRule?.templateEn || "")}</textarea>
              </label>
              <div class="mm-config-row" style="justify-content:flex-end;">
                <button class="btn" type="button" id="mmCancelRuleBtn">取消</button>
                <button class="btn btn-primary" type="button" id="mmSaveRuleSubmit">${editingRule ? "保存修改" : "确认新增规则"}</button>
              </div>
            </div>
          ` : ""}

          <div class="mm-acc-list">
            ${rules.map((r) => `
              <div class="mm-acc-card">
                <div class="mm-acc-top">
                  <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
                    <b>${escapeHtml(r.name)}</b>
                    <span class="mm-badge ${r.enabled ? "grade-A" : "paused"}">${r.enabled ? "已启用" : "已停用"}</span>
                    ${r.isBuiltin ? `<span class="mm-badge grade-B">SOP 内置</span>` : `<span class="mm-badge ai">自定义</span>`}
                  </div>
                  <div style="display:flex;align-items:center;gap:6px;">
                    <button class="btn nf-xs-btn" type="button" data-edit-rule="${escapeHtml(r.id)}">编辑</button>
                    <button class="btn nf-xs-btn" type="button" data-toggle-rule="${escapeHtml(r.id)}" data-next-enabled="${r.enabled ? "0" : "1"}">${r.enabled ? "停用" : "启用"}</button>
                    ${!r.isBuiltin ? `<button class="btn btn-ghost danger nf-xs-btn" type="button" data-del-rule="${escapeHtml(r.id)}">删除</button>` : ""}
                  </div>
                </div>
                <div class="mm-cfg-hint" style="margin-top:4px;"><b>关键词：</b>${escapeHtml((r.triggerKeywords || []).join(" / ") || "手动选择")}</div>
                <div class="mm-cfg-hint"><b>必含要点：</b>${escapeHtml(r.requiredPoints || "—")}</div>
                <div class="mm-cfg-hint"><b>禁区红线：</b>${escapeHtml(r.forbiddenPoints || "—")}</div>
              </div>
            `).join("")}
          </div>
        </div>
      `;

      return `
        <div class="mm-config-modal" id="mmConfigModalRoot">
          <div class="mm-cfg-tabs">
            <button class="mm-cfg-tab ${activeTab === "accounts" ? "is-active" : ""}" type="button" data-cfg-tab="accounts">1. Muse 多账号接入 (${accounts.length + 1})</button>
            <button class="mm-cfg-tab ${activeTab === "rules" ? "is-active" : ""}" type="button" data-cfg-tab="rules">2. 人工接管回复规则 (${rules.length})</button>
          </div>
          ${activeTab === "accounts" ? accountsTabHtml : rulesTabHtml}
        </div>
      `;
    };

    const mountAndBind = () => {
      const container = qs<HTMLElement>("#mmConfigModalRoot")?.parentElement;
      if (container) {
        container.innerHTML = renderModalBody();
      } else {
        openModal(
          "Muse 外部 HTTP API 多账号接入与回复规则",
          renderModalBody(),
          `<button class="btn" type="button" data-close-modal>关闭</button>`
        );
      }

      const root = qs<HTMLElement>("#mmConfigModalRoot");
      if (!root) return;

      root.querySelectorAll<HTMLButtonElement>("[data-cfg-tab]").forEach((btn) => {
        btn.addEventListener("click", () => {
          activeTab = (btn.dataset.cfgTab === "rules" ? "rules" : "accounts");
          mountAndBind();
        });
      });

      root.querySelector<HTMLButtonElement>("#mmToggleAddAccBtn")?.addEventListener("click", () => {
        showAddAccountForm = !showAddAccountForm;
        mountAndBind();
      });

      root.querySelector<HTMLSelectElement>("#mmNewAccPurpose")?.addEventListener("change", (e) => {
        const val = (e.target as HTMLSelectElement).value as MuseAccountPurpose;
        const autoLead = root.querySelector<HTMLInputElement>("#mmNewAccAutoLead");
        const onlyIn = root.querySelector<HTMLInputElement>("#mmNewAccOnlyInbound");
        const autoAi = root.querySelector<HTMLInputElement>("#mmNewAccAutoAi");
        const allowReply = root.querySelector<HTMLInputElement>("#mmNewAccAllowReply");
        if (val === "prospecting") {
          if (autoLead) autoLead.checked = true;
          if (onlyIn) onlyIn.checked = true;
          if (autoAi) autoAi.checked = true;
          if (allowReply) allowReply.checked = true;
        } else if (val === "fulfillment") {
          if (autoLead) autoLead.checked = false;
          if (onlyIn) onlyIn.checked = true;
          if (autoAi) autoAi.checked = true;
          if (allowReply) allowReply.checked = true;
        } else if (val === "monitor_only") {
          if (autoLead) autoLead.checked = false;
          if (onlyIn) onlyIn.checked = true;
          if (autoAi) autoAi.checked = false;
          if (allowReply) allowReply.checked = false;
        } else {
          if (autoLead) autoLead.checked = true;
          if (onlyIn) onlyIn.checked = false;
          if (autoAi) autoAi.checked = true;
          if (allowReply) allowReply.checked = true;
        }
      });

      root.querySelector<HTMLButtonElement>("#mmCreateAccSubmit")?.addEventListener("click", async () => {
        const name = root.querySelector<HTMLInputElement>("#mmNewAccName")?.value.trim() || "";
        if (!name) { toast("请填写 Muse 账号名称"); return; }
        const purpose = root.querySelector<HTMLSelectElement>("#mmNewAccPurpose")?.value || "customer_reply";
        const mailboxes = root.querySelector<HTMLTextAreaElement>("#mmNewAccMailboxes")?.value || "";
        const notes = root.querySelector<HTMLInputElement>("#mmNewAccNotes")?.value.trim() || "";
        const autoCreateLead = Boolean(root.querySelector<HTMLInputElement>("#mmNewAccAutoLead")?.checked);
        const onlyLeadOnInbound = Boolean(root.querySelector<HTMLInputElement>("#mmNewAccOnlyInbound")?.checked);
        const autoAnalyzeOnNewMessage = Boolean(root.querySelector<HTMLInputElement>("#mmNewAccAutoAi")?.checked);
        const allowAutoReply = Boolean(root.querySelector<HTMLInputElement>("#mmNewAccAllowReply")?.checked);
        try {
          const res = await api<{ account: MuseExternalAccount; config: MuseWebhookConfigPayload }>("/api/muse-mail/accounts", {
            method: "POST",
            body: JSON.stringify({ name, purpose, mailboxes, notes, autoCreateLead, onlyLeadOnInbound, autoAnalyzeOnNewMessage, allowAutoReply })
          });
          currentConfig = res.config;
          selectedAccountId = res.account.id;
          showAddAccountForm = false;
          toast(`已添加 Muse 账号「${res.account.name}」并生成独立密钥`);
          mountAndBind();
        } catch (err) {
          toast(err instanceof Error ? err.message : "添加账号失败");
        }
      });

      root.querySelectorAll<HTMLElement>("[data-select-acc]").forEach((card) => {
        card.addEventListener("click", (e) => {
          if ((e.target as HTMLElement).closest("button")) return;
          selectedAccountId = card.dataset.selectAcc || "default";
          mountAndBind();
        });
      });

      root.querySelectorAll<HTMLButtonElement>("[data-toggle-acc]").forEach((btn) => {
        btn.addEventListener("click", async () => {
          const id = btn.dataset.toggleAcc || "";
          const enabled = btn.dataset.nextEnabled === "1";
          const res = await api<{ config: MuseWebhookConfigPayload }>(`/api/muse-mail/accounts/${encodeURIComponent(id)}`, {
            method: "PUT",
            body: JSON.stringify({ enabled })
          });
          currentConfig = res.config;
          toast(enabled ? "账号已启用" : "账号已停用");
          mountAndBind();
        });
      });

      root.querySelectorAll<HTMLButtonElement>("[data-del-acc]").forEach((btn) => {
        btn.addEventListener("click", async () => {
          const id = btn.dataset.delAcc || "";
          const res = await api<{ config: MuseWebhookConfigPayload }>(`/api/muse-mail/accounts/${encodeURIComponent(id)}`, { method: "DELETE" });
          currentConfig = res.config;
          if (selectedAccountId === id) selectedAccountId = "default";
          toast("已删除该 Muse 账号");
          mountAndBind();
        });
      });

      root.querySelector<HTMLButtonElement>("#mmCopySecret")?.addEventListener("click", async () => {
        const val = root.querySelector<HTMLInputElement>("#mmSecretInput")?.value || "";
        await navigator.clipboard.writeText(val);
        toast("已复制 X-Muse-Token 密钥");
      });

      root.querySelector<HTMLButtonElement>("#mmRotateSecret")?.addEventListener("click", async () => {
        if (selectedAccountId === "default") {
          const res = await api<{ config: MuseWebhookConfigPayload }>("/api/muse-mail/config/rotate-token", { method: "POST" });
          currentConfig = res.config;
        } else {
          const res = await api<{ config: MuseWebhookConfigPayload }>(`/api/muse-mail/accounts/${encodeURIComponent(selectedAccountId)}/rotate-token`, { method: "POST" });
          currentConfig = res.config;
        }
        toast("已重置密钥，请同步更新对应 Muse 侧配置");
        mountAndBind();
      });

      root.querySelector<HTMLButtonElement>("#mmSaveConfig")?.addEventListener("click", async () => {
        const autoCreateLead = Boolean(root.querySelector<HTMLInputElement>("#mmAutoLead")?.checked);
        const autoAnalyzeOnNewMessage = Boolean(root.querySelector<HTMLInputElement>("#mmAutoAnalyze")?.checked);
        const res = await api<{ config: MuseWebhookConfigPayload }>("/api/muse-mail/config", {
          method: "PUT",
          body: JSON.stringify({ autoCreateLead, autoAnalyzeOnNewMessage })
        });
        currentConfig = res.config;
        toast("默认主通道开关已保存");
      });

      root.querySelector<HTMLButtonElement>("#mmSaveSelAccFlags")?.addEventListener("click", async () => {
        if (selectedAccountId === "default") return;
        const autoCreateLead = Boolean(root.querySelector<HTMLInputElement>("#mmSelAccAutoLead")?.checked);
        const onlyLeadOnInbound = Boolean(root.querySelector<HTMLInputElement>("#mmSelAccOnlyInbound")?.checked);
        const autoAnalyzeOnNewMessage = Boolean(root.querySelector<HTMLInputElement>("#mmSelAccAutoAi")?.checked);
        const allowAutoReply = Boolean(root.querySelector<HTMLInputElement>("#mmSelAccAllowReply")?.checked);
        const res = await api<{ config: MuseWebhookConfigPayload }>(`/api/muse-mail/accounts/${encodeURIComponent(selectedAccountId)}`, {
          method: "PUT",
          body: JSON.stringify({ autoCreateLead, onlyLeadOnInbound, autoAnalyzeOnNewMessage, allowAutoReply })
        });
        currentConfig = res.config;
        toast("账号策略已保存");
        mountAndBind();
      });

      // Tab 2: 回复规则管理事件
      root.querySelector<HTMLInputElement>("#mmAutoDraftOnTakeover")?.addEventListener("change", async (e) => {
        const autoDraftOnTakeover = Boolean((e.target as HTMLInputElement).checked);
        const res = await api<{ config: MuseWebhookConfigPayload }>("/api/muse-mail/config", {
          method: "PUT",
          body: JSON.stringify({ autoDraftOnTakeover })
        });
        currentConfig = res.config;
        mmState.autoDraftOnTakeover = autoDraftOnTakeover;
        toast(autoDraftOnTakeover ? "已开启：人工接管时自动生成回复草稿" : "已关闭：人工接管时不自动生成草稿");
      });

      root.querySelector<HTMLButtonElement>("#mmToggleAddRuleBtn")?.addEventListener("click", () => {
        editingRuleId = "";
        showAddRuleForm = !showAddRuleForm;
        mountAndBind();
      });

      root.querySelector<HTMLButtonElement>("#mmCancelRuleBtn")?.addEventListener("click", () => {
        editingRuleId = "";
        showAddRuleForm = false;
        mountAndBind();
      });

      root.querySelector<HTMLButtonElement>("#mmSaveRuleSubmit")?.addEventListener("click", async () => {
        const name = root.querySelector<HTMLInputElement>("#mmRuleName")?.value.trim() || "";
        if (!name) { toast("请填写规则名称"); return; }
        const payload = {
          name,
          triggerKeywords: root.querySelector<HTMLInputElement>("#mmRuleKeywords")?.value || "",
          requiredPoints: root.querySelector<HTMLTextAreaElement>("#mmRuleRequired")?.value || "",
          forbiddenPoints: root.querySelector<HTMLInputElement>("#mmRuleForbidden")?.value || "",
          tone: root.querySelector<HTMLInputElement>("#mmRuleTone")?.value || "",
          templateEn: root.querySelector<HTMLTextAreaElement>("#mmRuleTemplate")?.value || ""
        };
        try {
          if (editingRuleId) {
            const res = await api<{ rules: MuseReplyRule[] }>(`/api/muse-mail/reply-rules/${encodeURIComponent(editingRuleId)}`, {
              method: "PUT",
              body: JSON.stringify(payload)
            });
            currentConfig = { ...currentConfig, replyRules: res.rules };
            mmState.replyRules = res.rules;
            toast("回复规则已更新");
          } else {
            const res = await api<{ rules: MuseReplyRule[] }>("/api/muse-mail/reply-rules", {
              method: "POST",
              body: JSON.stringify(payload)
            });
            currentConfig = { ...currentConfig, replyRules: res.rules };
            mmState.replyRules = res.rules;
            toast("已新增回复规则");
          }
          editingRuleId = "";
          showAddRuleForm = false;
          mountAndBind();
          renderPanelHtml();
        } catch (err) {
          toast(err instanceof Error ? err.message : "保存规则失败");
        }
      });

      root.querySelectorAll<HTMLButtonElement>("[data-edit-rule]").forEach((btn) => {
        btn.addEventListener("click", () => {
          editingRuleId = btn.dataset.editRule || "";
          showAddRuleForm = false;
          mountAndBind();
        });
      });

      root.querySelectorAll<HTMLButtonElement>("[data-toggle-rule]").forEach((btn) => {
        btn.addEventListener("click", async () => {
          const id = btn.dataset.toggleRule || "";
          const enabled = btn.dataset.nextEnabled === "1";
          const res = await api<{ rules: MuseReplyRule[] }>(`/api/muse-mail/reply-rules/${encodeURIComponent(id)}`, {
            method: "PUT",
            body: JSON.stringify({ enabled })
          });
          currentConfig = { ...currentConfig, replyRules: res.rules };
          mmState.replyRules = res.rules;
          toast(enabled ? "规则已启用" : "规则已停用");
          mountAndBind();
          renderPanelHtml();
        });
      });

      root.querySelectorAll<HTMLButtonElement>("[data-del-rule]").forEach((btn) => {
        btn.addEventListener("click", async () => {
          const id = btn.dataset.delRule || "";
          const res = await api<{ rules: MuseReplyRule[] }>(`/api/muse-mail/reply-rules/${encodeURIComponent(id)}`, { method: "DELETE" });
          currentConfig = { ...currentConfig, replyRules: res.rules };
          mmState.replyRules = res.rules;
          toast("已删除该回复规则");
          mountAndBind();
          renderPanelHtml();
        });
      });
    };

    mountAndBind();
  } catch (err) {
    toast(err instanceof Error ? err.message : "加载 Muse 接入配置失败");
  }
}

function renderPanelHtml() {
  const root = qs<HTMLElement>("#muse-mail");
  if (!root) return;

  const { stats, syncStatus, mailboxes, owners, threads, activeThread, activeMessages, isSupervisor, viewTab } = mmState;
  const ai = activeThread?.aiAnalysis || null;
  const pendingSet = new Set(mmState.pendingThreadIds || []);
  const displayThreads = viewTab === "inbox"
    ? threads.filter((t) => (pendingSet.size ? pendingSet.has(t.id) : t.lastDirection === "inbound"))
    : threads;
  const hbLabel = syncStatus.online
    ? `实时同步在线 · 心跳 ${fmtTime(syncStatus.lastHeartbeatAt)}`
    : syncStatus.latestMessageAt
      ? `自动同步待命 · 最新邮件 ${fmtTime(syncStatus.latestMessageAt)}`
      : "同步待连接";

  const sentRows = mmState.sentMessages.filter((m) => {
    if (mmState.filterMailbox && m.mailbox.toLowerCase() !== mmState.filterMailbox.toLowerCase()) return false;
    if (mmState.filterQuery) {
      const q = mmState.filterQuery.toLowerCase();
      if (!`${m.mailbox} ${m.toEmail} ${m.subject} ${m.bodyText}`.toLowerCase().includes(q)) return false;
    }
    return true;
  });

  const queueRows = mmState.outboxList.filter((o) => {
    if (mmState.filterMailbox && o.mailbox.toLowerCase() !== mmState.filterMailbox.toLowerCase()) return false;
    if (mmState.filterQuery) {
      const q = mmState.filterQuery.toLowerCase();
      if (!`${o.mailbox} ${o.toEmail} ${o.subject} ${o.createdByName}`.toLowerCase().includes(q)) return false;
    }
    return true;
  });

  root.innerHTML = `
    <div class="mm-wrap">
      <header class="mm-topbar">
        <div>
          <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:4px;">
            <p class="eyebrow" style="margin:0;font-size:11.5px;color:var(--brand,#185FA5);font-weight:700;">MAIL COLLABORATION · ${mmState.mailboxes.length || 10} 邮箱实时协同</p>
            <span class="mm-sync-pill ${syncStatus.online ? "is-online" : "is-idle"}">
              <i></i>${escapeHtml(hbLabel)}
            </span>
          </div>
          <h1>邮件协同与客户分析</h1>
          <p class="mm-sub">
            ${isSupervisor ? `主管/管理员视图：全团队 ${mmState.mailboxes.length || 10} 邮箱透明可见 · 支持实时同步、独立发件箱、直接写信与多封邮件 AI 洞察` : "业务员视图：展示归属您的客户往来邮件、发件箱记录与 AI 分析"}
          </p>
        </div>
        <div class="mm-actions">
          <button class="btn btn-primary" type="button" id="mmComposeBtn">✉️ 写新邮件</button>
          <button class="btn" type="button" id="mmSyncNowBtn" ${mmState.syncingNow ? "disabled" : ""}>${mmState.syncingNow ? "同步中..." : "⚡ 立即同步"}</button>
          <button class="btn" type="button" id="mmBatchAnalyzeBtn">批量 AI 复盘</button>
          <button class="btn" type="button" id="mmExportCsvBtn">导出 Excel</button>
          ${isSupervisor ? `<button class="btn" type="button" id="mmOpsBtn" title="同步事件日志、死信重放、重复会话合并与存量重分类">📡 同步观测</button>` : ""}
          ${isSupervisor ? `<button class="btn" type="button" id="mmConfigBtn" title="查看同步密钥与 Webhook 接入配置">⚙ 管理员接入</button>` : ""}
        </div>
      </header>

      <div class="mm-kpis">
        <div class="mm-kpi"><span>全部客户会话</span><b>${stats.totalThreads}</b></div>
        <div class="mm-kpi brand"><span>A 类高意向客户</span><b>${stats.gradeACount}</b></div>
        <div class="mm-kpi warn"><span>收件箱待回复</span><b>${stats.inboxPendingCount || 0}</b></div>
        <div class="mm-kpi"><span>发件箱累计已发</span><b>${stats.totalOutboundCount || stats.totalMuseReplies}</b></div>
        <div class="mm-kpi ${syncStatus.failedOutboxCount > 0 ? "warn" : ""}"><span>发送队列待发 / 失败</span><b>${syncStatus.pendingOutboxCount} / ${syncStatus.failedOutboxCount}</b></div>
      </div>

      <div class="mm-view-tabs" role="tablist">
        <button type="button" class="mm-vtab ${viewTab === "all" ? "is-active" : ""}" data-mm-tab="all">全部会话 (${threads.length})</button>
        <button type="button" class="mm-vtab ${viewTab === "inbox" ? "is-active" : ""}" data-mm-tab="inbox">📥 收件箱 · 待回复 (${stats.inboxPendingCount || 0})</button>
        <button type="button" class="mm-vtab ${viewTab === "sent" ? "is-active" : ""}" data-mm-tab="sent">📤 发件箱 · 已发送 (${stats.totalOutboundCount || mmState.sentMessages.length})</button>
        <button type="button" class="mm-vtab ${viewTab === "queue" ? "is-active" : ""}" data-mm-tab="queue">⏳ 发送队列 / 出箱 (${syncStatus.pendingOutboxCount + syncStatus.failedOutboxCount})</button>
      </div>

      <div class="mm-filters">
        <input type="search" id="mmSearchInput" placeholder="输入公司 / 邮箱 / 主题关键词实时筛选（或回车）..." value="${escapeHtml(mmState.filterQuery)}" />
        <select id="mmMailboxFilter" class="select">
          <option value="">全部邮箱 (${mailboxes.length})</option>
          ${mailboxes.map((b) => `<option value="${escapeHtml(b)}" ${mmState.filterMailbox === b ? "selected" : ""}>${escapeHtml(b)}</option>`).join("")}
        </select>
        <select id="mmOwnerFilter" class="select">
          <option value="">全部负责人 (${owners.length})</option>
          ${owners.map((o) => `<option value="${escapeHtml(o.id)}" ${mmState.filterOwner === o.id ? "selected" : ""}>${escapeHtml(o.name)}</option>`).join("")}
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
        <input type="date" id="mmDateFrom" title="起始日期" value="${escapeHtml(mmState.filterDateFrom)}" />
        <span style="font-size:11.5px;color:#64748b;">至</span>
        <input type="date" id="mmDateTo" title="截止日期" value="${escapeHtml(mmState.filterDateTo)}" />
        <button type="button" class="btn ${mmState.filterUnreadOnly ? "mm-btn-active" : ""}" id="mmUnreadFilter" style="height:34px;font-size:12px;">
          ${mmState.filterUnreadOnly ? "● 仅看未读" : "仅看未读"}
        </button>
      </div>

      ${viewTab === "sent" ? `
        <div class="mm-panel" style="max-height:none;">
          <div class="mm-panel-head">
            <div>
              <b>📤 发件箱 · 已发客户回信（已加载 ${sentRows.length} / 共 ${stats.totalOutboundCount || sentRows.length} 封）</b>
              <small>汇总全部 10 个公司邮箱的客户会话回信子集（不含冷开发信），点击「进入会话」查看完整上下文</small>
            </div>
            ${mmState.hasMoreSent ? `<button type="button" class="btn btn-sm" id="mmLoadMoreSentBtn">加载更多历史 (+200)</button>` : ""}
          </div>
          <div style="overflow-x:auto;">
            <table class="mm-outbox-table">
              <thead>
                <tr><th>发信时间</th><th>发件邮箱</th><th>收件人</th><th>邮件主题</th><th>发送方式</th><th>操作</th></tr>
              </thead>
              <tbody>
                ${sentRows.length ? sentRows.map((m) => `
                  <tr>
                    <td style="white-space:nowrap;">${escapeHtml(fmtTime(m.sentAt))}</td>
                    <td>${escapeHtml(m.mailbox || m.fromEmail)}</td>
                    <td>${escapeHtml(m.toEmail)}</td>
                    <td><strong>${escapeHtml(m.subject)}</strong><div style="font-size:11.5px;color:#64748b;">${escapeHtml((m.bodyText || "").replace(/\s+/g, " ").slice(0, 90))}</div></td>
                    <td><span class="mm-badge ${m.direction === "outbound_human" ? "human" : "ai"}">${escapeHtml(directionLabel(m.direction))}</span></td>
                    <td><button type="button" class="btn btn-sm" data-mm-open-thread="${escapeHtml(m.threadId)}">进入会话</button></td>
                  </tr>
                `).join("") : `<tr><td colspan="6" class="mm-empty">暂无已发邮件记录</td></tr>`}
              </tbody>
            </table>
          </div>
        </div>
      ` : viewTab === "queue" ? `
        <div class="mm-panel" style="max-height:none;">
          <div class="mm-panel-head">
            <div>
              <b>⏳ Hostinger 发送队列 / 出箱监控（最近 ${queueRows.length} 条）</b>
              <small>CRM 发出的邮件每 20 秒由 LM-01 常驻通道自动投递；失败记录可一键重试</small>
            </div>
          </div>
          <div style="overflow-x:auto;">
            <table class="mm-outbox-table">
              <thead>
                <tr><th>提交时间</th><th>发件邮箱</th><th>收件人</th><th>主题</th><th>提交人</th><th>投递状态</th><th>操作</th></tr>
              </thead>
              <tbody>
                ${queueRows.length ? queueRows.map((o) => `
                  <tr>
                    <td style="white-space:nowrap;">${escapeHtml(fmtTime(o.createdAt))}</td>
                    <td>${escapeHtml(o.mailbox)}</td>
                    <td>${escapeHtml(o.toEmail)}</td>
                    <td><strong>${escapeHtml(o.subject)}</strong></td>
                    <td>${escapeHtml(o.createdByName || "—")}</td>
                    <td>
                      <span class="mm-badge ${o.status === "sent" ? "grade-A" : o.status === "failed" ? "alert" : "human"}">
                        ${o.status === "sent" ? `已投递 (${fmtTime(o.sentAt)})` : o.status === "failed" ? `失败: ${escapeHtml(o.errorMessage || "请重试")}` : "排队投递中..."}
                      </span>
                    </td>
                    <td style="white-space:nowrap;">
                      ${o.status === "failed" ? `<button type="button" class="btn btn-sm btn-primary" data-mm-retry-outbox="${escapeHtml(o.id)}">重试发送</button>` : ""}
                      ${o.threadId ? `<button type="button" class="btn btn-sm" data-mm-open-thread="${escapeHtml(o.threadId)}">查看会话</button>` : ""}
                    </td>
                  </tr>
                `).join("") : `<tr><td colspan="7" class="mm-empty">当前发信队列为空</td></tr>`}
              </tbody>
            </table>
          </div>
        </div>
      ` : `
      <div class="mm-board">
        <!-- 左栏：按客户聚合的会话列表 -->
        <div class="mm-panel">
          <div class="mm-panel-head">
            <div>
              <b>${viewTab === "inbox" ? "待回复客户会话" : "客户会话列表"} (${displayThreads.length})</b>
              <small>同一客户多封往来自动合并</small>
            </div>
          </div>
          <div class="mm-panel-body" id="mmThreadList">
            ${displayThreads.length ? displayThreads.map((t) => `
              <div class="mm-thread-item ${t.id === mmState.selectedThreadId ? "is-active" : ""} ${t.unreadCount > 0 ? "has-unread" : ""}" data-thread-id="${escapeHtml(t.id)}">
                <div class="mm-thread-top">
                  <span class="mm-thread-company">${escapeHtml(t.company || t.customerName || t.customerEmail)}</span>
                  <span style="display:inline-flex;align-items:center;gap:5px;white-space:nowrap;">
                    ${t.unreadCount > 0 ? `<span class="mm-badge unread">${t.unreadCount} 未读</span>` : ""}
                    <span style="font-size:11px;color:var(--muted,#64748b);">${escapeHtml(fmtTime(t.lastMessageAt))}</span>
                  </span>
                </div>
                <div class="mm-thread-meta">
                  ${t.intentGrade ? `<span class="mm-badge grade-${t.intentGrade}">${t.intentGrade}类</span>` : ""}
                  ${takeoverBadge(t.takeoverStatus)}
                  ${t.takeoverStatus === "ai_active" && t.aiAnalysis?.suggestTakeover ? `<span class="mm-badge alert">建议接管</span>` : ""}
                  <span>共 ${t.messageCount} 封（客${t.inboundCount} / 发${t.museReplyCount + t.humanReplyCount}）</span>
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
                <p>当前筛选下暂无客户邮件会话。</p>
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
                <button class="btn ${mmState.bilingualEnabled[activeThread.id] ? "mm-btn-active" : ""}" type="button" id="mmTranslateBtn" ${mmState.translating ? "disabled" : ""}>
                  ${mmState.translating ? "对照翻译中..." : mmState.bilingualEnabled[activeThread.id] ? "收起对照翻译" : "一键对照翻译"}
                </button>
                ${activeThread.takeoverStatus === "ai_active"
                  ? `<button class="btn btn-primary" type="button" id="mmTakeoverBtn">一键人工接管（刹车）</button>`
                  : `<button class="btn" type="button" id="mmResumeAiBtn">恢复 Muse 自动回复</button>`
                }
                <button class="btn" type="button" id="mmGoQuoteBtn">去快速报价台</button>
              </div>
            </div>
            <div class="mm-panel-body">
              ${(() => {
                const docHit = detectMailDocRequests(activeThread.subjectLatest, activeThread.snippetLatest, activeMessages);
                if (!docHit.primary) return "";
                const labelMap: Record<CoreDocType, string> = {
                  QUOTATION: "报价单 QT",
                  PI: "形式发票 PI",
                  CONTRACT: "销售合同 SC",
                  CI: "商业发票 CI",
                  PL: "装箱单 PL"
                };
                return `
                  <div class="mm-doc-trigger-bar">
                    <div>
                      <b>📄 检测到客户邮件要求出具：${docHit.types.map((t) => `【${labelMap[t]}】`).join(" / ")}</b>
                      <small>系统将自动匹配该客户历史快速报价单的 SKU 与数量，一键带入「09 单证中心」（出 PL 自动剔除运费行）</small>
                    </div>
                    <div style="display:flex;gap:6px;flex-wrap:wrap;">
                      ${docHit.types.map((dt) => `
                        <button type="button" class="btn btn-primary nf-xs-btn" data-mm-gen-doc="${dt}">
                          一键出 ${labelMap[dt]} →
                        </button>
                      `).join("")}
                    </div>
                  </div>
                `;
              })()}
              ${activeMessages.map((m, idx) => {
                const showZh = Boolean(mmState.bilingualEnabled[activeThread.id]);
                const tr = showZh ? mmState.translationsByMsgId[m.id] : undefined;
                const hasHtml = Boolean(m.bodyHtml && m.bodyHtml.trim().length > 10);
                const looksRawHtml = /<(html|body|table|div|p|br)\b/i.test(m.bodyText || "");
                const renderHtmlMode = hasHtml && (mmState.showHtmlByMsgId[m.id] ?? looksRawHtml);
                const attachments = extractMessageAttachments(m.museRawMeta);
                return `
                <article class="mm-msg ${escapeHtml(m.direction)}">
                  <div class="mm-msg-head">
                    <div>
                      <strong>#${idx + 1} ${escapeHtml(directionLabel(m.direction))}</strong>
                      <span style="color:var(--muted,#64748b);margin-left:6px;">${escapeHtml(m.fromName ? `${m.fromName} <${m.fromEmail}>` : m.fromEmail)}</span>
                    </div>
                    <div style="display:flex;align-items:center;gap:8px;">
                      ${hasHtml ? `<button type="button" class="btn nf-xs-btn" data-toggle-html="${escapeHtml(m.id)}">${renderHtmlMode ? "切换纯文本" : "HTML 净化视图"}</button>` : ""}
                      <span style="color:var(--muted,#64748b);">${escapeHtml(fmtTime(m.sentAt))}</span>
                    </div>
                  </div>
                  ${m.museRuleName || m.museDecision ? `
                    <div class="mm-msg-rule" ${String(m.museRuleName || "").includes("代回") ? `style="background:#fffbeb;border-left:3px solid #f59e0b;color:#92400e;"` : ""}>
                      <strong>${String(m.museRuleName || "").includes("代回") ? "🤝 同事代回审计记录：" : "Muse 规则透明记录："}</strong>${escapeHtml(m.museRuleName || "默认规则")}${m.museDecision ? ` — ${escapeHtml(m.museDecision)}` : ""}
                    </div>
                  ` : ""}
                  <div class="mm-msg-subject">${escapeHtml(m.subject)}</div>
                  ${renderHtmlMode
                    ? `<div class="mm-msg-html">${sanitizeEmailHtml(m.bodyHtml || "")}</div>`
                    : `<div class="mm-msg-body">${escapeHtml(m.bodyText || "(空正文)")}</div>`
                  }
                  ${attachments.length ? `
                    <div class="mm-attachments">
                      ${attachments.map((att) => att.url
                        ? `<a class="mm-att-chip" href="${escapeHtml(att.url)}" target="_blank" rel="noopener noreferrer">📎 ${escapeHtml(att.filename)}${att.size ? ` (${Math.max(1, Math.round(att.size / 1024))}KB)` : ""}</a>`
                        : `<span class="mm-att-chip">📎 ${escapeHtml(att.filename)}${att.size ? ` (${Math.max(1, Math.round(att.size / 1024))}KB)` : ""}</span>`
                      ).join("")}
                    </div>
                  ` : ""}
                  ${showZh ? `
                    <div class="mm-msg-zh">
                      <div class="mm-msg-zh-head">
                        <span>中文对照译文</span>
                        <small>${escapeHtml(tr ? (tr.alreadyChinese ? "原文为中文" : tr.engine) : "翻译中...")}</small>
                      </div>
                      ${tr && !tr.alreadyChinese && tr.subjectZh && tr.subjectZh !== m.subject ? `<div class="mm-msg-zh-subject">${escapeHtml(tr.subjectZh)}</div>` : ""}
                      <div class="mm-msg-zh-body">${escapeHtml(tr ? (tr.alreadyChinese ? "（该封邮件原文即为中文，无需翻译）" : tr.bodyZh || "(空译文)") : "正在生成中文译文...")}</div>
                    </div>
                  ` : ""}
                </article>`;
              }).join("")}
            </div>
            <div class="mm-composer">
              ${state.user && activeThread.ownerId && activeThread.ownerId !== state.user.id ? `
                <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;padding:7px 10px;border-radius:8px;background:#fffbeb;border:1px solid #fcd34d;color:#92400e;font-size:12px;">
                  <span>🤝 <strong>同事代班协同模式</strong>：该客户原归属 <strong>${escapeHtml(activeThread.ownerName || activeThread.ownerId)}</strong>，您回复后后台将自动记录代回人与时间轴留痕</span>
                  <input type="text" id="mmSubstituteReason" style="height:26px;min-width:190px;font-size:11.5px;padding:0 8px;border:1px solid #f59e0b;border-radius:6px;background:#fff;" placeholder="代回原因（选填，如：同事休息）" />
                </div>
              ` : ""}
              ${mmState.activeOutbox.length ? `
                <div style="display:flex;flex-wrap:wrap;gap:6px;font-size:11.5px;">
                  ${mmState.activeOutbox.slice(0, 3).map((ob) => {
                    const cls = ob.status === "sent" ? "grade-A" : ob.status === "failed" ? "alert" : "human";
                    const label = ob.status === "sent" ? "已投递 Hostinger" : ob.status === "failed" ? `发送失败: ${ob.errorMessage || "未知错误"}` : "Hostinger 排队发送中...";
                    return `<span class="mm-badge ${cls}">${escapeHtml(ob.mailbox)} → ${escapeHtml(label)}</span>`;
                  }).join("")}
                </div>
              ` : ""}
              ${(() => {
                const activeDraft = mmState.draftByThread[activeThread.id] || null;
                const hasText = Boolean(activeDraft?.bodyText?.trim());
                const defaultSubj = activeDraft?.subject || (activeThread.subjectLatest.startsWith("Re:") ? activeThread.subjectLatest : `Re: ${activeThread.subjectLatest}`);
                return `
                  <div class="mm-draft-bar">
                    <button class="btn ${hasText ? "mm-btn-active" : ""}" type="button" id="mmGenReplyBtn" ${mmState.generatingReply ? "disabled" : ""}>
                      ${mmState.generatingReply ? "正在重新生成..." : (hasText ? "✨ 按修改重新生成" : "✨ 按规则生成草稿")}
                    </button>
                    <small style="color:var(--muted,#64748b);flex:1;min-width:180px;">
                      ${hasText ? "直接在下方改价格/数量或插一句中文备注，改完点左侧按钮按你的修改整篇重写" : "自动结合历史往来、Muse 承诺与公司规则生成 1 份回复草稿"}
                    </small>
                    ${hasText ? `<button class="btn nf-xs-btn" type="button" id="mmClearDraftBtn">清空</button>` : ""}
                  </div>
                  ${activeDraft?.zhSummary ? `
                    <div class="mm-draft-summary">
                      <div>
                        <b>已命中规则：${escapeHtml(activeDraft.matchedRuleName || "智能匹配")}</b>
                        <span class="mm-badge grade-B" style="margin-left:6px;">${escapeHtml(activeDraft.modelName || "规则引擎")}</span>
                        <p style="margin:3px 0 0;">${escapeHtml(activeDraft.zhSummary)}</p>
                      </div>
                    </div>
                  ` : ""}
                  <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;">
                    <input type="text" id="mmReplySubject" style="flex:1;min-width:220px;height:32px;font-size:12px;" placeholder="邮件主题" value="${escapeHtml(defaultSubj)}" />
                    <span style="font-size:11.5px;color:var(--muted,#64748b);">发件箱：<strong>${escapeHtml(activeThread.mailbox || "—")}</strong></span>
                  </div>
                  <textarea id="mmNoteInput" placeholder="输入回复给客户的邮件正文（人工接管后会自动按规则生成 1 份草稿；直接修改其中内容或插入中文备注后，点「按修改重新生成」即可整篇重写）...">${escapeHtml(activeDraft?.bodyText || "")}</textarea>
                `;
              })()}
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
      `}
    </div>
  `;

  bindMuseEvents();
}

function bindMuseEvents() {
  qs<HTMLButtonElement>("#mmComposeBtn")?.addEventListener("click", () => {
    openComposeEmailModal();
  });

  qs<HTMLButtonElement>("#mmSyncNowBtn")?.addEventListener("click", async () => {
    if (mmState.syncingNow) return;
    mmState.syncingNow = true;
    renderPanelHtml();
    try {
      const res = await api<{ message: string; triggered?: boolean }>("/api/muse-mail/sync-now", { method: "POST" });
      toast(res.message || "已触发邮件同步");
      await renderMuseMail();
    } catch (err) {
      toast(err instanceof Error ? err.message : "同步触发失败");
    } finally {
      mmState.syncingNow = false;
      renderPanelHtml();
    }
  });

  qs<HTMLElement>("#muse-mail")?.querySelectorAll<HTMLButtonElement>("[data-mm-tab]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const next = (btn.dataset.mmTab || "all") as MailBoxViewTab;
      mmState.viewTab = next;
      if (next === "sent" || next === "queue") {
        await fetchOutboxAndSent().catch(() => undefined);
      }
      renderPanelHtml();
    });
  });

  qs<HTMLElement>("#muse-mail")?.querySelectorAll<HTMLButtonElement>("[data-mm-open-thread]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const id = btn.dataset.mmOpenThread || "";
      if (!id) return;
      mmState.selectedThreadId = id;
      mmState.viewTab = "all";
      await fetchThreadDetail(id);
      renderPanelHtml();
    });
  });

  qs<HTMLElement>("#muse-mail")?.querySelectorAll<HTMLButtonElement>("[data-mm-retry-outbox]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const id = btn.dataset.mmRetryOutbox || "";
      if (!id) return;
      try {
        await api(`/api/muse-mail/outbox/${encodeURIComponent(id)}/retry`, { method: "POST" });
        toast("已重新加入 Hostinger 发信队列，约 20 秒内重试投递");
        await fetchOutboxAndSent();
        renderPanelHtml();
      } catch (err) {
        toast(err instanceof Error ? err.message : "重试失败");
      }
    });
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

  qs<HTMLButtonElement>("#mmOpsBtn")?.addEventListener("click", () => {
    void openSyncOpsModal();
  });

  qs<HTMLButtonElement>("#mmConfigBtn")?.addEventListener("click", () => {
    void openMuseConfigModal();
  });

  qs<HTMLButtonElement>("#mmLoadMoreSentBtn")?.addEventListener("click", async () => {
    mmState.sentLimit = Math.min(mmState.sentLimit + 200, 2000);
    await fetchOutboxAndSent();
    renderPanelHtml();
  });

  qs<HTMLElement>("#muse-mail")?.querySelectorAll<HTMLButtonElement>("[data-toggle-html]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const msgId = btn.dataset.toggleHtml || "";
      if (!msgId) return;
      const msg = mmState.activeMessages.find((m) => m.id === msgId);
      const looksRaw = msg ? /<(html|body|table|div|p|br)\b/i.test(msg.bodyText || "") : false;
      const cur = mmState.showHtmlByMsgId[msgId] ?? looksRaw;
      mmState.showHtmlByMsgId[msgId] = !cur;
      renderPanelHtml();
    });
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

  const searchInput = qs<HTMLInputElement>("#mmSearchInput");
  searchInput?.addEventListener("input", (e) => {
    const nextVal = (e.target as HTMLInputElement).value.trim();
    if (mmSearchDebounceTimer !== null) window.clearTimeout(mmSearchDebounceTimer);
    mmSearchDebounceTimer = window.setTimeout(() => {
      if (mmState.filterQuery !== nextVal) {
        mmState.filterQuery = nextVal;
        void renderMuseMail();
      }
    }, 350);
  });
  searchInput?.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      if (mmSearchDebounceTimer !== null) window.clearTimeout(mmSearchDebounceTimer);
      mmState.filterQuery = (e.target as HTMLInputElement).value.trim();
      void renderMuseMail();
    }
  });

  qs<HTMLSelectElement>("#mmMailboxFilter")?.addEventListener("change", (e) => {
    mmState.filterMailbox = (e.target as HTMLSelectElement).value;
    void renderMuseMail();
  });

  qs<HTMLSelectElement>("#mmOwnerFilter")?.addEventListener("change", (e) => {
    mmState.filterOwner = (e.target as HTMLSelectElement).value;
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

  qs<HTMLInputElement>("#mmDateFrom")?.addEventListener("change", (e) => {
    mmState.filterDateFrom = (e.target as HTMLInputElement).value;
    void renderMuseMail();
  });

  qs<HTMLInputElement>("#mmDateTo")?.addEventListener("change", (e) => {
    mmState.filterDateTo = (e.target as HTMLInputElement).value;
    void renderMuseMail();
  });

  qs<HTMLButtonElement>("#mmUnreadFilter")?.addEventListener("click", () => {
    mmState.filterUnreadOnly = !mmState.filterUnreadOnly;
    void renderMuseMail();
  });

  qs<HTMLElement>("#mmThreadList")?.querySelectorAll<HTMLElement>("[data-thread-id]").forEach((el) => {
    el.addEventListener("click", async () => {
      const id = el.dataset.threadId || "";
      if (!id) return;
      mmState.selectedThreadId = id;
      const target = mmState.threads.find((t) => t.id === id);
      if (target && target.unreadCount > 0) {
        target.unreadCount = 0;
        void api(`/api/muse-mail/threads/${encodeURIComponent(id)}/read`, { method: "POST" }).catch(() => undefined);
      }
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

  qs<HTMLButtonElement>("#mmTranslateBtn")?.addEventListener("click", async () => {
    if (!mmState.activeThread || mmState.translating) return;
    const tid = mmState.activeThread.id;
    if (mmState.bilingualEnabled[tid]) {
      mmState.bilingualEnabled[tid] = false;
      renderPanelHtml();
      return;
    }
    const allCached = mmState.activeMessages.length > 0 && mmState.activeMessages.every((m) => Boolean(mmState.translationsByMsgId[m.id]));
    mmState.bilingualEnabled[tid] = true;
    if (allCached) {
      renderPanelHtml();
      return;
    }
    mmState.translating = true;
    renderPanelHtml();
    try {
      const res = await api<{
        ok: boolean;
        engine: string;
        translations: Record<string, { subjectZh: string; bodyZh: string; engine: string; alreadyChinese: boolean }>;
      }>(`/api/muse-mail/threads/${encodeURIComponent(tid)}/translate`, {
        method: "POST",
        body: JSON.stringify({})
      });
      Object.assign(mmState.translationsByMsgId, res.translations || {});
      toast(`已完成本会话对照翻译（${res.engine || "自动翻译"}）`);
    } catch (err) {
      mmState.bilingualEnabled[tid] = false;
      toast(err instanceof Error ? err.message : "对照翻译失败");
    } finally {
      mmState.translating = false;
      renderPanelHtml();
    }
  });

  qs<HTMLButtonElement>("#mmGenReplyBtn")?.addEventListener("click", () => {
    void generateReplyForActiveThread({ forceFresh: false });
  });

  qs<HTMLTextAreaElement>("#mmNoteInput")?.addEventListener("input", (e) => {
    if (!mmState.activeThread) return;
    const tid = mmState.activeThread.id;
    const val = (e.target as HTMLTextAreaElement).value;
    const prev = mmState.draftByThread[tid];
    mmState.draftByThread[tid] = {
      subject: prev?.subject || qs<HTMLInputElement>("#mmReplySubject")?.value || "",
      bodyText: val,
      zhSummary: prev?.zhSummary || "",
      matchedRuleId: prev?.matchedRuleId || "",
      matchedRuleName: prev?.matchedRuleName || "",
      commitmentsChecked: prev?.commitmentsChecked || [],
      modelName: prev?.modelName || ""
    };
    const btn = qs<HTMLButtonElement>("#mmGenReplyBtn");
    if (btn && !mmState.generatingReply) {
      btn.textContent = val.trim() ? "✨ 按修改重新生成" : "✨ 按规则生成草稿";
      btn.classList.toggle("mm-btn-active", Boolean(val.trim()));
    }
  });

  qs<HTMLButtonElement>("#mmClearDraftBtn")?.addEventListener("click", () => {
    if (!mmState.activeThread) return;
    delete mmState.draftByThread[mmState.activeThread.id];
    delete lastGeneratedDraftByThread[mmState.activeThread.id];
    renderPanelHtml();
  });

  qs<HTMLButtonElement>("#mmTakeoverBtn")?.addEventListener("click", async () => {
    if (!mmState.activeThread) return;
    const tid = mmState.activeThread.id;
    const res = await api<{ thread: MuseMailThread }>(`/api/muse-mail/threads/${encodeURIComponent(tid)}/takeover`, {
      method: "PATCH",
      body: JSON.stringify({ status: "human_takeover" })
    });
    mmState.activeThread = res.thread;
    const idx = mmState.threads.findIndex((t) => t.id === res.thread.id);
    if (idx >= 0) mmState.threads[idx] = res.thread;
    const existingText = qs<HTMLTextAreaElement>("#mmNoteInput")?.value.trim() || "";
    if (mmState.autoDraftOnTakeover && !existingText && !mmState.draftByThread[tid]) {
      toast("已切换为人工接管，正在按规则自动生成回复草稿...");
      await generateReplyForActiveThread({ forceFresh: true, silent: false });
    } else {
      toast("已切换为人工接管，Muse 查询策略时将自动刹车");
      renderPanelHtml();
    }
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
    if (mmState.activeThread) {
      prefillQuickQuoteFromMail({
        company: mmState.activeThread.company,
        contact: mmState.activeThread.customerName,
        email: mmState.activeThread.customerEmail,
        country: mmState.activeThread.country,
        customerId: mmState.activeThread.customerId,
        leadId: mmState.activeThread.leadId
      });
    } else {
      activateNavView("quick-quote");
    }
  });

  qs<HTMLElement>("#muse-mail")?.querySelectorAll<HTMLButtonElement>("[data-mm-gen-doc]").forEach((btn) => {
    btn.addEventListener("click", () => {
      if (!mmState.activeThread) return;
      const docType = (btn.dataset.mmGenDoc || "PL") as CoreDocType;
      void generateDocumentFromTrigger({
        docType,
        threadId: mmState.activeThread.id,
        company: mmState.activeThread.company,
        customerName: mmState.activeThread.customerName,
        customerEmail: mmState.activeThread.customerEmail,
        country: mmState.activeThread.country
      });
    });
  });

  qs<HTMLButtonElement>("#mmSendRealReplyBtn")?.addEventListener("click", async () => {
    if (!mmState.activeThread || mmState.sendingReply) return;
    const input = qs<HTMLTextAreaElement>("#mmNoteInput");
    const subjEl = qs<HTMLInputElement>("#mmReplySubject");
    const subReasonEl = qs<HTMLInputElement>("#mmSubstituteReason");
    const bodyText = input?.value.trim() || "";
    const subject = subjEl?.value.trim() || "";
    const substituteReason = subReasonEl?.value.trim() || "";
    if (!bodyText) {
      toast("请先输入要发送给客户的邮件正文");
      return;
    }
    mmState.sendingReply = true;
    renderPanelHtml();
    try {
      const res = await api<{ thread: MuseMailThread; messages: MuseMailMessage[]; outbox: MuseMailOutboxItem[]; isSubstitute?: boolean; ownerName?: string }>(
        `/api/muse-mail/threads/${encodeURIComponent(mmState.activeThread.id)}/reply`,
        {
          method: "POST",
          body: JSON.stringify({ subject, bodyText, mailbox: mmState.activeThread.mailbox, substituteReason })
        }
      );
      mmState.activeThread = res.thread;
      mmState.activeMessages = res.messages;
      mmState.activeOutbox = res.outbox || [];
      delete mmState.draftByThread[res.thread.id];
      mmState.draftInstruction = "";
      toast(res.isSubstitute
        ? `已代 ${res.ownerName || "同事"} 发起回复并记录后台代回审计，约 20 秒内投递`
        : "已加入 Hostinger 发信队列，约 20 秒内自动投递给客户");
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

function ensureMuseAutoPoll() {
  if (mmAutoPollTimer !== null) return;
  mmAutoPollTimer = window.setInterval(async () => {
    const view = qs<HTMLElement>("#muse-mail");
    if (!view || !view.classList.contains("active")) return;
    if (document.activeElement && (document.activeElement.id === "mmNoteInput" || document.activeElement.id === "mmReplySubject" || document.activeElement.id === "mmSearchInput")) {
      return;
    }
    try {
      await Promise.all([fetchOverview(), fetchReplyRules()]);
      if (mmState.viewTab === "sent" || mmState.viewTab === "queue") {
        await fetchOutboxAndSent();
      }
      renderPanelHtml();
    } catch {
      // ignore transient background poll errors
    }
  }, 30_000);
}

export async function renderMuseMail() {
  try {
    await Promise.all([fetchOverview(), fetchReplyRules()]);
    if (mmState.viewTab === "sent" || mmState.viewTab === "queue") {
      await fetchOutboxAndSent();
    } else {
      await fetchThreadDetail(mmState.selectedThreadId);
    }
    renderPanelHtml();
    ensureMuseAutoPoll();
  } catch (err) {
    const root = qs<HTMLElement>("#muse-mail");
    if (root) {
      root.innerHTML = `<div class="mm-empty"><p>加载 Muse 邮件协同看板失败：${escapeHtml(err instanceof Error ? err.message : String(err))}</p></div>`;
    }
  }
}
