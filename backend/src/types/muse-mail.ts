// === CUSTOM: Muse Mail Collaboration & Customer Analysis Types ===

export type MuseMailDirection = "inbound" | "outbound_muse" | "outbound_human" | "draft_muse";

export type MuseTakeoverStatus = "ai_active" | "human_takeover" | "paused";

export type MuseIntentGrade = "A" | "B" | "C" | "";

export interface MuseThreadAiAnalysis {
  mailType?: "test" | "bounce" | "deferred" | "unsubscribe" | "verification" | "auto_reply" | "ticket_receipt" | "marketing" | "human";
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

export interface MuseMailThread {
  id: string;
  teamId: string;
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
  takeoverStatus: MuseTakeoverStatus;
  takeoverBy: string;
  takeoverAt: string;
  takeoverReason: string;
  subjectLatest: string;
  snippetLatest: string;
  lastDirection: MuseMailDirection;
  lastMessageAt: string;
  messageCount: number;
  inboundCount: number;
  museReplyCount: number;
  humanReplyCount: number;
  unreadCount: number;
  intentGrade: MuseIntentGrade;
  stageLabel: string;
  aiAnalysis: MuseThreadAiAnalysis | null;
  aiAnalyzedAt: string;
  createdAt: string;
  updatedAt: string;
}

export interface MuseMailMessage {
  id: string;
  threadId: string;
  teamId: string;
  mailbox: string;
  externalMessageId: string;
  externalThreadId: string;
  direction: MuseMailDirection;
  fromEmail: string;
  fromName: string;
  toEmail: string;
  ccEmails: string[];
  subject: string;
  bodyText: string;
  bodyHtml: string;
  museRuleName: string;
  museDecision: string;
  museRawMeta?: Record<string, unknown>;
  sentAt: string;
  createdAt: string;
}

export type MuseAccountPurpose = "prospecting" | "customer_reply" | "fulfillment" | "monitor_only";

export interface MuseExternalAccount {
  id: string;
  name: string;
  purpose: MuseAccountPurpose;
  enabled: boolean;
  webhookSecret: string;
  mailboxes: string[];
  defaultOwnerId: string;
  defaultOwnerName: string;
  autoCreateLead: boolean;
  onlyLeadOnInbound: boolean;
  autoAnalyzeOnNewMessage: boolean;
  allowAutoReply: boolean;
  notes: string;
  lastActiveAt: string;
  totalEvents: number;
  lastRuleName: string;
  createdAt: string;
  updatedAt: string;
}

export type MuseReplyRuleCategory =
  | "inquiry_quote"
  | "sample_confirm"
  | "price_objection"
  | "pi_close"
  | "gentle_followup"
  | "custom";

export interface MuseReplyRule {
  id: string;
  name: string;
  category: MuseReplyRuleCategory;
  enabled: boolean;
  triggerKeywords: string[];
  requiredPoints: string;
  forbiddenPoints: string;
  tone: string;
  templateEn: string;
  isBuiltin?: boolean;
  updatedAt: string;
}

export interface MuseReplyDraftResult {
  subject: string;
  bodyText: string;
  zhSummary: string;
  matchedRuleId: string;
  matchedRuleName: string;
  commitmentsChecked: string[];
  modelName: string;
}

export interface MuseWebhookConfig {
  webhookSecret: string;
  previousWebhookSecret?: string;
  previousSecretExpiresAt?: string;
  autoCreateLead: boolean;
  autoAnalyzeOnNewMessage: boolean;
  autoDraftOnTakeover?: boolean;
  draftModeForGradeA?: boolean;
  defaultTeamId: string;
  accounts?: MuseExternalAccount[];
  replyRules?: MuseReplyRule[];
  updatedAt: string;
}
