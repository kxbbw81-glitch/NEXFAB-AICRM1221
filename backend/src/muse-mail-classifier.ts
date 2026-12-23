// === CUSTOM: P0-2 Inbound Mail Classifier & P0-3 Single-Source-of-Truth Pending Reply ===
import type { MuseMailMessage, MuseMailThread } from "./types.js";

export type MailType =
  | "bounce"
  | "auto_reply"
  | "ticket_receipt"
  | "marketing"
  | "verification"
  | "human";

export interface MailClassificationResult {
  mailType: MailType;
  label: string;
  reason: string;
}

const BOUNCE_SENDER_RE =
  /^(mailer-daemon|postmaster|bounce|bounces|mail-daemon|ndr|delivery-status)@/i;
const BOUNCE_SUBJECT_RE =
  /(undeliverable|delivery status notification|mail delivery failed|returned mail|failure notice|deferred|message not delivered|address not found|delivery failure|could not be delivered|postmaster|退信|无法投递)/i;

const AUTO_REPLY_RE =
  /(automatic reply|auto[\s-]?reply|automatisch|out of office|\booo\b|abwesenheitsnotiz|r[eé]ponse automatique|risposta automatica|respuesta autom[aá]tica|dziękujemy za kontakt|thank you for contacting|currently out of the office|on vacation|away from (?:the )?office|will respond when i return|merry christmas|happy new year|season'?s greetings|happy holidays|自动回复|休假|假期自动)/i;

const TICKET_RECEIPT_RE =
  /(\[\s*support\s*\]|ticket\s*(?:id|#|no\.?)?\s*[:#]?\s*\d+|case\s*(?:id|#|no\.?)?\s*[:#]?\s*\d+|request\s*#\s*\d+|we have received your (?:message|request|inquiry|email)|your (?:support )?(?:ticket|request) has been (?:created|received|opened)|do not reply above this line|工单已创建|已收到您的工单)/i;

const MARKETING_SENDER_RE =
  /^(no-?reply|noreply|donotreply|newsletter|marketing|notifications?|news|digest|promo|updates|billing|security)@/i;
const MARKETING_BODY_RE =
  /(unsubscribe|manage (?:your )?(?:email )?preferences|view (?:this email )?in (?:your )?browser|you are receiving this email because|opt[- ]out|退订)/i;

const VERIFICATION_RE =
  /(mailinblack|verify your email|human verification|confirm you are human|anti-?spam verification|click here to validate|challenge-response|验证您不是机器人)/i;

const DECLINED_RE =
  /(not interested|no thank(?:s| you)|no need|don'?t need|do not need|already have (?:a |our )?(?:local |european )?supplier|existing supplier|currently not looking|not looking for|pass for now|no longer (?:need|in business)|remove (?:us|me) from|stop email|please remove|婉拒|不需要|暂不考虑|无需跟进)/i;

const HUMAN_INQUIRY_SIGNAL_RE =
  /(price|quote|quotation|pricelist|price list|proforma|\bpi\b|sample|spool|filament|pla\b|petg|abs\b|asa\b|tpu|pa6|pa12|ppa|nylon|moq|ddp|fob|cif|shipping|kg\b|ton\b|报价|样品|单价|采购)/i;

export function mailTypeLabel(mailType: MailType): string {
  switch (mailType) {
    case "bounce":
      return "退信/投递失败";
    case "auto_reply":
      return "自动回复/休假回执";
    case "ticket_receipt":
      return "工单系统回执";
    case "marketing":
      return "营销/通知邮件";
    case "verification":
      return "反垃圾验证挑战";
    default:
      return "真人客户来信";
  }
}

export function classifyInboundMail(input: {
  fromEmail?: string;
  subject?: string;
  bodyText?: string;
  headers?: Record<string, string | undefined>;
}): MailClassificationResult {
  const from = String(input.fromEmail || "").trim().toLowerCase();
  const subj = String(input.subject || "").trim();
  const body = String(input.bodyText || "").trim();
  const subjAndBody = `${subj}\n${body.slice(0, 1200)}`;
  const headers = input.headers || {};

  // 1. bounce
  if (BOUNCE_SENDER_RE.test(from) || BOUNCE_SUBJECT_RE.test(subj)) {
    return { mailType: "bounce", label: mailTypeLabel("bounce"), reason: "发件人或主题命中退信/DSN规则" };
  }

  // 2. auto_reply
  const autoSubmitted = String(headers["auto-submitted"] || headers["Auto-Submitted"] || "").toLowerCase();
  const xAutoreply = String(headers["x-autoreply"] || headers["X-Autoreply"] || "").toLowerCase();
  if ((autoSubmitted && autoSubmitted !== "no") || xAutoreply || AUTO_REPLY_RE.test(subj) || (AUTO_REPLY_RE.test(body.slice(0, 400)) && body.length < 600)) {
    return { mailType: "auto_reply", label: mailTypeLabel("auto_reply"), reason: "命中自动回复/休假/节日问候规则" };
  }

  // 3. verification
  if (VERIFICATION_RE.test(subjAndBody)) {
    return { mailType: "verification", label: mailTypeLabel("verification"), reason: "命中 Mailinblack/反垃圾验证挑战" };
  }

  // 4. ticket_receipt (without genuine human inquiry content)
  if (TICKET_RECEIPT_RE.test(subjAndBody) && !HUMAN_INQUIRY_SIGNAL_RE.test(body.slice(0, 500))) {
    return { mailType: "ticket_receipt", label: mailTypeLabel("ticket_receipt"), reason: "命中工单/客服系统自动回执" };
  }

  // 5. marketing
  const listUnsub = headers["list-unsubscribe"] || headers["List-Unsubscribe"];
  if (listUnsub || MARKETING_SENDER_RE.test(from) || (MARKETING_BODY_RE.test(body) && !HUMAN_INQUIRY_SIGNAL_RE.test(subj))) {
    return { mailType: "marketing", label: mailTypeLabel("marketing"), reason: "命中营销订阅/退订头规则" };
  }

  // 6. human
  return { mailType: "human", label: mailTypeLabel("human"), reason: "真实客户来信" };
}

export function isDeclinedText(text: string): boolean {
  return DECLINED_RE.test(String(text || ""));
}

export function getThreadMailType(thread: MuseMailThread): MailType {
  const saved = (thread.aiAnalysis as { mailType?: MailType } | null)?.mailType;
  if (saved && ["bounce", "auto_reply", "ticket_receipt", "marketing", "verification", "human"].includes(saved)) {
    return saved;
  }
  return classifyInboundMail({
    fromEmail: thread.customerEmail,
    subject: thread.subjectLatest,
    bodyText: thread.snippetLatest
  }).mailType;
}

export function isThreadDeclined(thread: MuseMailThread): boolean {
  const stage = String(thread.stageLabel || "");
  if (stage.includes("婉拒") || stage.includes("无意向")) return true;
  return isDeclinedText(`${thread.subjectLatest || ""} ${thread.snippetLatest || ""}`);
}

/**
 * P0-3 单一口径待回复判定：
 * 1) 必须为 human 真人客户会话（排除 bounce / auto_reply / ticket_receipt / marketing / verification）
 * 2) 未明确婉拒、未人工接管关闭（takeoverStatus !== 'paused'）
 * 3) 最后一条有效消息为客户来信（lastDirection === 'inbound'）
 */
export function isThreadPendingReply(thread: MuseMailThread): boolean {
  if (thread.takeoverStatus === "paused") return false;
  if (thread.lastDirection !== "inbound") return false;
  if (getThreadMailType(thread) !== "human") return false;
  if (isThreadDeclined(thread)) return false;
  return true;
}

export function computePendingReplySummary(threads: MuseMailThread[], nowMs = Date.now()) {
  const hoursAgo = (iso?: string) => {
    const ts = iso ? Date.parse(iso) : NaN;
    return Number.isFinite(ts) ? Math.max(0, (nowMs - ts) / 3600_000) : 999;
  };

  const pendingThreads: MuseMailThread[] = [];
  const overdue24hThreads: MuseMailThread[] = [];
  const recent48hThreads: MuseMailThread[] = [];
  const legacy48hThreads: MuseMailThread[] = [];
  let nonHumanCount = 0;
  let declinedCount = 0;

  for (const t of threads) {
    const mt = getThreadMailType(t);
    if (mt !== "human") {
      nonHumanCount++;
      continue;
    }
    if (isThreadDeclined(t)) {
      declinedCount++;
      continue;
    }
    if (!isThreadPendingReply(t)) continue;
    pendingThreads.push(t);
    const hrs = hoursAgo(t.lastMessageAt);
    if (hrs >= 24) overdue24hThreads.push(t);
    if (hrs <= 48) recent48hThreads.push(t);
    else legacy48hThreads.push(t);
  }

  return {
    pendingThreads,
    pendingCount: pendingThreads.length,
    overdue24hThreads,
    overdue24hCount: overdue24hThreads.length,
    recent48hThreads,
    recent48hCount: recent48hThreads.length,
    legacy48hThreads,
    legacy48hCount: legacy48hThreads.length,
    nonHumanCount,
    declinedCount
  };
}

export function classifyThreadMessages(thread: MuseMailThread, messages: MuseMailMessage[]): {
  primaryMailType: MailType;
  humanInboundMessages: MuseMailMessage[];
  lastHumanInboundAt: string;
  lastOutboundAt: string;
} {
  const inbound = messages.filter((m) => m.direction === "inbound");
  const outbound = messages.filter((m) => m.direction === "outbound_muse" || m.direction === "outbound_human");
  const humanInboundMessages: MuseMailMessage[] = [];
  let nonHumanType: MailType = "human";

  for (const m of inbound) {
    const cls = classifyInboundMail({
      fromEmail: m.fromEmail || thread.customerEmail,
      subject: m.subject || thread.subjectLatest,
      bodyText: m.bodyText || ""
    });
    if (cls.mailType === "human") {
      humanInboundMessages.push(m);
    } else if (nonHumanType === "human") {
      nonHumanType = cls.mailType;
    }
  }

  const primaryMailType: MailType =
    humanInboundMessages.length > 0
      ? "human"
      : inbound.length > 0
        ? nonHumanType
        : getThreadMailType(thread);

  const lastHumanInboundAt = humanInboundMessages.length
    ? humanInboundMessages[humanInboundMessages.length - 1].sentAt
    : "";
  const lastOutboundAt = outbound.length ? outbound[outbound.length - 1].sentAt : "";

  return { primaryMailType, humanInboundMessages, lastHumanInboundAt, lastOutboundAt };
}

/** P1-5：清洗邮件主题用于线程归并（去 Re:/Fwd:/方括号标签/SMP 编号后缀/尾随空白） */
export function cleanThreadSubject(raw: string): string {
  return String(raw || "")
    .replace(/^(?:\s*(?:re|fwd|fw|aw|vs|odp|sv)\s*:\s*)+/gi, "")
    .replace(/\[(?:support|external|ticket[^\]]*|case[^\]]*)\]\s*/gi, "")
    .replace(/\s*\(?\s*SMP-\d{8}-\d{3,4}\s*\)?/gi, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** P1-6：防止主题反复追加 SMP 编号（只保留最后一个 SMP 编号） */
export function dedupeSmpSuffix(subject: string): string {
  const s = String(subject || "").trim();
  const matches = s.match(/SMP-\d{8}-\d{3,4}/gi);
  if (!matches || matches.length <= 1) return s;
  const keep = matches[matches.length - 1].toUpperCase();
  const stripped = s.replace(/\s*\(?\s*SMP-\d{8}-\d{3,4}\s*\)?/gi, "").replace(/\s+/g, " ").trim();
  return `${stripped} (${keep})`;
}
