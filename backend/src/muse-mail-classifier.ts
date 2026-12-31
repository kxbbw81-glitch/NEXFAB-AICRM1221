// === CUSTOM: Inbound Mail Classifier v2.0 (Hostinger Webhook 9-Type Priority + DSN Parser + P0-3 Pending Reply) ===
import type { MuseMailMessage, MuseMailThread } from "./types.js";

export const CLASSIFIER_VERSION = "v2.0-hostinger-webhook";

export type MailType =
  | "test"
  | "bounce"
  | "deferred"
  | "unsubscribe"
  | "verification"
  | "auto_reply"
  | "ticket_receipt"
  | "marketing"
  | "human";

export interface MailClassificationResult {
  mailType: MailType;
  label: string;
  reason: string;
  classifierVersion: string;
  complaint?: boolean;
  spoofSuspect?: boolean;
  bounceSeverity?: "hard" | "soft";
  bounceRecipient?: string;
}

const SYSTEM_DAEMON_LOCAL_RE =
  /^(mailer-daemon|postmaster|mail-daemon|delivery|bounce|bounces|ndr|delivery-status)$/i;

const DEFERRED_RE =
  /(delivery delayed|will be retried|temporarily deferred|warning:\s*message .* delayed|deferred|延迟投递|投递延迟)/i;

const BOUNCE_HARD_CODE_RE =
  /(?:\b5[0-5]\d\b|5\.\d+\.\d+|user unknown|no such user|mailbox not found|does not exist|domain not found|recipient rejected|address not found|unknown user|invalid recipient|mailbox unavailable|550\b|551\b|552\b|553\b|554\b)/i;

const BOUNCE_SOFT_CODE_RE =
  /(?:\b4[25]\d\b|4\.\d+\.\d+|mailbox full|over quota|temporarily unavailable|try again later|quota exceeded)/i;

const BOUNCE_SUBJECT_RE =
  /(undeliverable|delivery status notification|mail delivery failed|returned mail|failure notice|message not delivered|address not found|delivery failure|could not be delivered|postmaster|退信|无法投递)/i;

const BOUNCE_BODY_DSN_RE =
  /(final-recipient\s*:|diagnostic-code\s*:|original-recipient\s*:|action\s*:\s*failed|\b550[\s-]|\b554[\s-])/i;

const UNSUBSCRIBE_INTENT_RE =
  /(\bunsubscribe\b|remove\s+(?:me|us|my\s+email)\b|opt[\s-]?out\b|stop\s+(?:emailing|sending|contacting)|please\s+remove|do\s+not\s+contact|take\s+me\s+off|退订|取消订阅|不要再发)/i;

const COMPLAINT_RE =
  /(\bspam\b|\breport(?:ed|ing)?\b|\babuse\b|\bgdpr\b|\bharass|\bblacklist|投诉|举报|垃圾邮件)/i;

const VERIFICATION_RE =
  /(mailinblack|verify your email|human verification|confirm you are human|anti-?spam verification|click here to validate|challenge-response|click the link below to (?:verify|confirm) your|验证您不是机器人)/i;

const AUTO_REPLY_RE =
  /(automatic reply|auto[\s-]?reply|automatisch|out of (?:the )?office|\booo\b|abwesenheitsnotiz|r[eé]ponse automatique|risposta automatica|respuesta autom[aá]tica|dziękujemy za kontakt|thank you for contacting|currently out of the office|on vacation|away from (?:the )?office|will respond when i return|i am out of the office|merry christmas|happy new year|season'?s greetings|happy holidays|自动回复|休假|假期自动)/i;

const TICKET_RECEIPT_RE =
  /(\[\s*support\s*\]|ticket\s*(?:id|#|no\.?)?\s*[:#]?\s*\d+|case\s*(?:id|#|no\.?)?\s*[:#]?\s*\d+|request\s*#\s*\d+|we have received your (?:message|request|inquiry|email)|your (?:support )?(?:ticket|request) has been (?:created|received|opened)|do not reply above this line|工单已创建|已收到您的工单)/i;

const MARKETING_SENDER_RE =
  /^(no-?reply|noreply|donotreply|newsletter|marketing|notifications?|news|digest|promo|updates|billing|security|info@mail\.|campaigns?)@/i;

const MARKETING_BODY_RE =
  /(manage (?:your )?(?:email )?preferences|view (?:this email )?in (?:your )?browser|you are receiving this email because|list-unsubscribe|update subscription preferences|newsletter|special offer|click here to unsubscribe)/i;

const DECLINED_RE =
  /(not interested|no thank(?:s| you)|no need|don'?t need|do not need|already have (?:a |our )?(?:local |european )?supplier|existing supplier|currently not looking|not looking for|pass for now|no longer (?:need|in business)|remove (?:us|me) from|stop email|please remove|婉拒|不需要|暂不考虑|无需跟进)/i;

const HUMAN_INQUIRY_SIGNAL_RE =
  /(price|quote|quotation|pricelist|price list|proforma|\bpi\b|sample|spool|filament|pla\b|petg|abs\b|asa\b|tpu|pa6|pa12|ppa|nylon|moq|ddp|fob|cif|shipping|kg\b|ton\b|报价|样品|单价|采购)/i;

const OUR_OWN_DOMAINS = ["nexfab3d.com", "shop.nexfab3d.com", "support.nexfab3d.com", "staging.nexfab3d.com", "carevano.com"];

export function normalizeEmailAddress(raw: unknown): string {
  const s = String(raw || "").trim();
  if (!s) return "";
  const angle = s.match(/<([^>]+)>/);
  const extracted = (angle ? angle[1] : s).replace(/^mailto:/i, "").trim().toLowerCase();
  const match = extracted.match(/[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/i);
  return match ? match[0].toLowerCase() : "";
}

export function extractDomain(email: string): string {
  const idx = email.lastIndexOf("@");
  return idx >= 0 ? email.slice(idx + 1).toLowerCase() : "";
}

export function isSystemDaemonEmail(email: string): boolean {
  const norm = normalizeEmailAddress(email);
  if (!norm) return false;
  const local = norm.split("@")[0] || "";
  return SYSTEM_DAEMON_LOCAL_RE.test(local);
}

/**
 * 解析退信 DSN 中的原收件人（绝不返回 mailer-daemon / postmaster 或我方邮箱）。
 * 解析顺序：
 * 1. Final-Recipient: rfc822; <addr>
 * 2. Original-Recipient: rfc822; <addr>
 * 3. X-Failed-Recipients: <addr>
 * 4. 退信正文段落中匹配到的外部收件人（或已知发件记录匹配）
 */
export function extractBounceRecipient(
  bodyText: string,
  mailboxAddress?: string,
  knownRecipients?: string[]
): string {
  const body = String(bodyText || "");
  const ownMailbox = normalizeEmailAddress(mailboxAddress || "");
  const isCandidateValid = (addr: string): boolean => {
    if (!addr || !addr.includes("@")) return false;
    if (isSystemDaemonEmail(addr)) return false;
    if (ownMailbox && addr === ownMailbox) return false;
    const dom = extractDomain(addr);
    if (OUR_OWN_DOMAINS.includes(dom)) return false;
    return true;
  };

  const patterns = [
    /Final-Recipient\s*:\s*(?:rfc822\s*;\s*)?([^\s<>\r\n,;]+@[^\s<>\r\n,;]+)/i,
    /Original-Recipient\s*:\s*(?:rfc822\s*;\s*)?([^\s<>\r\n,;]+@[^\s<>\r\n,;]+)/i,
    /X-Failed-Recipients\s*:\s*([^\s<>\r\n,;]+@[^\s<>\r\n,;]+)/i,
    /(?:^|[\r\n])\s*<([a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,})>\s*:/i,
    /(?:failed\s+for|deliver(?:ing)?\s+to|recipient\s+address|could\s+not\s+be\s+delivered\s+to|undeliverable\s+to)\s*[:<]?\s*([a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,})/i
  ];

  for (const re of patterns) {
    const m = body.match(re);
    if (m && m[1]) {
      const norm = normalizeEmailAddress(m[1]);
      if (isCandidateValid(norm)) return norm;
    }
  }

  // Fallback: match against known sent recipients if provided
  if (Array.isArray(knownRecipients) && knownRecipients.length) {
    const lowerBody = body.toLowerCase();
    for (const r of knownRecipients) {
      const norm = normalizeEmailAddress(r);
      if (isCandidateValid(norm) && lowerBody.includes(norm)) return norm;
    }
  }

  return "";
}

export function detectSpoofSuspect(fromEmail: string, authenticationResults?: string): boolean {
  const auth = String(authenticationResults || "").toLowerCase();
  const dom = extractDomain(normalizeEmailAddress(fromEmail));
  if (!auth || !dom) return false;
  const impersonatesUs = OUR_OWN_DOMAINS.some((d) => dom === d || dom.endsWith(`.${d}`));
  if (!impersonatesUs) return false;
  const spfFail = /spf=(fail|softfail|permerror)/i.test(auth);
  const dkimFail = /dkim=(fail|permerror|none)/i.test(auth);
  const dmarcFail = /dmarc=(fail|permerror)/i.test(auth);
  return spfFail && dkimFail && dmarcFail;
}

export function mailTypeLabel(mailType: MailType): string {
  switch (mailType) {
    case "test":
      return "Webhook 测试投递";
    case "bounce":
      return "退信/投递失败";
    case "deferred":
      return "投递延迟(Deferred)";
    case "unsubscribe":
      return "客户明确退订";
    case "verification":
      return "反垃圾验证挑战";
    case "auto_reply":
      return "自动回复/休假回执";
    case "ticket_receipt":
      return "工单系统回执";
    case "marketing":
      return "营销/通知邮件";
    default:
      return "真人客户来信";
  }
}

export function classifyInboundMail(input: {
  fromEmail?: string;
  subject?: string;
  bodyText?: string;
  headers?: Record<string, string | undefined>;
  eventId?: string;
  mailboxAddress?: string;
  authenticationResults?: string;
  knownRecipients?: string[];
}): MailClassificationResult {
  const from = normalizeEmailAddress(input.fromEmail || "");
  const fromDomain = extractDomain(from);
  const subj = String(input.subject || "").trim();
  const body = String(input.bodyText || "").trim();
  const subjAndBody = `${subj}\n${body.slice(0, 1800)}`;
  const headers = input.headers || {};
  const spoofSuspect = detectSpoofSuspect(from, input.authenticationResults);

  // 1. test: subject="Test Webhook Delivery" 或 from 域为 example.com 且 eventId 空
  if (
    /^test webhook delivery$/i.test(subj) ||
    (fromDomain === "example.com" && !String(input.eventId || "").trim())
  ) {
    return {
      mailType: "test",
      label: mailTypeLabel("test"),
      reason: "命中 Hostinger Webhook 测试投递规则",
      classifierVersion: CLASSIFIER_VERSION,
      spoofSuspect
    };
  }

  const isDaemon = isSystemDaemonEmail(from);
  const hasHardCode = BOUNCE_HARD_CODE_RE.test(subjAndBody);
  const hasSoftCode = BOUNCE_SOFT_CODE_RE.test(subjAndBody);
  const isDeferredSignal = DEFERRED_RE.test(subjAndBody);

  // 3-ahead check for pure transient deferred from system daemon (no 5xx hard bounce)
  if (isDaemon && isDeferredSignal && !hasHardCode && !BOUNCE_SUBJECT_RE.test(subj)) {
    return {
      mailType: "deferred",
      label: mailTypeLabel("deferred"),
      reason: "系统邮局延迟投递通知 (Deferred)",
      classifierVersion: CLASSIFIER_VERSION,
      bounceRecipient: extractBounceRecipient(body, input.mailboxAddress, input.knownRecipients),
      spoofSuspect
    };
  }

  // 2. bounce
  if (isDaemon || BOUNCE_SUBJECT_RE.test(subj) || BOUNCE_BODY_DSN_RE.test(body.slice(0, 2000))) {
    // If subject/body is purely deferred without permanent failure
    if (isDeferredSignal && !hasHardCode && !BOUNCE_SUBJECT_RE.test(subj)) {
      return {
        mailType: "deferred",
        label: mailTypeLabel("deferred"),
        reason: "系统邮局延迟投递通知 (Deferred)",
        classifierVersion: CLASSIFIER_VERSION,
        bounceRecipient: extractBounceRecipient(body, input.mailboxAddress, input.knownRecipients),
        spoofSuspect
      };
    }
    const bounceSeverity: "hard" | "soft" = hasHardCode || !hasSoftCode ? "hard" : "soft";
    const bounceRecipient = extractBounceRecipient(body, input.mailboxAddress, input.knownRecipients);
    return {
      mailType: "bounce",
      label: mailTypeLabel("bounce"),
      reason: bounceSeverity === "hard" ? "命中硬退信/DSN 5xx 规则" : "命中软退信/DSN 4xx 规则",
      classifierVersion: CLASSIFIER_VERSION,
      bounceSeverity,
      bounceRecipient,
      spoofSuspect
    };
  }

  // 3. deferred (fallback if non-standard daemon address)
  if (isDeferredSignal && /postmaster|daemon|delivery|mail system/i.test(subjAndBody)) {
    return {
      mailType: "deferred",
      label: mailTypeLabel("deferred"),
      reason: "命中邮局延迟投递通知",
      classifierVersion: CLASSIFIER_VERSION,
      bounceRecipient: extractBounceRecipient(body, input.mailboxAddress, input.knownRecipients),
      spoofSuspect
    };
  }

  const listUnsub = headers["list-unsubscribe"] || headers["List-Unsubscribe"];
  const isMarketingSender = MARKETING_SENDER_RE.test(from);
  const hasMarketingFooter = MARKETING_BODY_RE.test(body);

  // 4. unsubscribe (human sender explicitly asking to unsubscribe, not bulk marketing newsletter)
  if (
    !listUnsub &&
    !isMarketingSender &&
    !hasMarketingFooter &&
    UNSUBSCRIBE_INTENT_RE.test(subjAndBody)
  ) {
    const complaint = COMPLAINT_RE.test(subjAndBody);
    return {
      mailType: "unsubscribe",
      label: mailTypeLabel("unsubscribe"),
      reason: complaint ? "客户明确退订且含投诉语气" : "客户明确退订请求",
      classifierVersion: CLASSIFIER_VERSION,
      complaint,
      spoofSuspect
    };
  }

  // 5. verification
  if (VERIFICATION_RE.test(subjAndBody)) {
    return {
      mailType: "verification",
      label: mailTypeLabel("verification"),
      reason: "命中 Mailinblack/反垃圾验证挑战",
      classifierVersion: CLASSIFIER_VERSION,
      spoofSuspect
    };
  }

  // 6. auto_reply
  const autoSubmitted = String(headers["auto-submitted"] || headers["Auto-Submitted"] || "").toLowerCase();
  const xAutoreply = String(headers["x-autoreply"] || headers["X-Autoreply"] || "").toLowerCase();
  if (
    (autoSubmitted && autoSubmitted !== "no") ||
    xAutoreply ||
    AUTO_REPLY_RE.test(subj) ||
    (AUTO_REPLY_RE.test(body.slice(0, 500)) && body.length < 900)
  ) {
    return {
      mailType: "auto_reply",
      label: mailTypeLabel("auto_reply"),
      reason: "命中自动回复/休假/不在办公室规则",
      classifierVersion: CLASSIFIER_VERSION,
      spoofSuspect
    };
  }

  // 7. ticket_receipt (without genuine human inquiry content)
  if (TICKET_RECEIPT_RE.test(subjAndBody) && !HUMAN_INQUIRY_SIGNAL_RE.test(body.slice(0, 500))) {
    return {
      mailType: "ticket_receipt",
      label: mailTypeLabel("ticket_receipt"),
      reason: "命中工单/客服系统自动回执",
      classifierVersion: CLASSIFIER_VERSION,
      spoofSuspect
    };
  }

  // 8. marketing
  if (listUnsub || isMarketingSender || (hasMarketingFooter && !HUMAN_INQUIRY_SIGNAL_RE.test(subj))) {
    return {
      mailType: "marketing",
      label: mailTypeLabel("marketing"),
      reason: "命中营销群发/订阅通知规则",
      classifierVersion: CLASSIFIER_VERSION,
      spoofSuspect
    };
  }

  // 9. human
  return {
    mailType: "human",
    label: mailTypeLabel("human"),
    reason: spoofSuspect ? "疑似伪造发件人(SPF/DKIM/DMARC全失败)" : "真实客户来信",
    classifierVersion: CLASSIFIER_VERSION,
    spoofSuspect
  };
}

export function isDeclinedText(text: string): boolean {
  return DECLINED_RE.test(String(text || ""));
}

export function getThreadMailType(thread: MuseMailThread): MailType {
  const saved = (thread.aiAnalysis as { mailType?: MailType } | null)?.mailType;
  if (
    saved &&
    ["test", "bounce", "deferred", "unsubscribe", "verification", "auto_reply", "ticket_receipt", "marketing", "human"].includes(saved)
  ) {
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
 * 1) 必须为 human 真人客户会话（排除 test / bounce / deferred / unsubscribe / verification / auto_reply / ticket_receipt / marketing）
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
    pendingCount: pendingThreads.length,
    overdue24hCount: overdue24hThreads.length,
    recent48hCount: recent48hThreads.length,
    legacy48hCount: legacy48hThreads.length,
    nonHumanCount,
    declinedCount,
    pendingThreads,
    overdue24hThreads,
    recent48hThreads,
    legacy48hThreads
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
