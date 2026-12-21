// === CUSTOM: Samples Lifecycle Types (ported from AICRM-good) ===
export type SampleStatus =
  | "pending"
  | "approved"
  | "sent"
  | "in_transit"
  | "delivered"
  | "testing"
  | "confirmed"
  | "rejected";

export interface SampleRecord {
  id: string;
  sampleNo: string;
  teamId: string;
  ownerId: string;
  ownerName: string;
  customerId: string;
  customerName: string;
  country: string;
  dealId: string;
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
