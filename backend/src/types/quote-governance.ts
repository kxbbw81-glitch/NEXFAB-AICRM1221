// === CUSTOM: P1 Quote Version Snapshots & Low-Margin Approvals (ported from AICRM-good) ===
export type QuoteApprovalType = "LOW_MARGIN" | "DISCOUNT";
export type QuoteApprovalStatus = "PENDING" | "APPROVED" | "REJECTED";

export interface QuoteVersionSnapshot {
  id: string;
  teamId: string;
  quoteId: string;
  quoteCode: string;
  version: number;
  company: string;
  countryName: string;
  modeId: string;
  currency: string;
  quoteTotalCur: number;
  quoteTotalRmb: number;
  profitRmb: number;
  marginRealPct: number;
  discountPct: number;
  totalQty: number;
  itemsSummary: string;
  itemsJson: string;
  remark: string;
  createdBy: string;
  createdByName: string;
  createdAt: string;
}

export interface QuoteApprovalTicket {
  id: string;
  teamId: string;
  type: QuoteApprovalType;
  quoteId: string;
  quoteCode: string;
  version: number;
  company: string;
  currency: string;
  quoteTotalCur: number;
  marginRealPct: number;
  requiredMarginPct: number;
  discountPct: number;
  aiRisk: string;
  status: QuoteApprovalStatus;
  requesterId: string;
  requesterName: string;
  approverId: string;
  approverName: string;
  decisionNote: string;
  createdAt: string;
  updatedAt: string;
}
