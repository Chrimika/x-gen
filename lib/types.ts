export interface Plan {
  id: string;
  name: string;
  startDate: string; // ISO date
  endDate: string;   // ISO date
  totalSeats: number;
  occupiedSeats: number;
  priceUSD: number;
  status: "active" | "expired" | "upcoming";
  createdAt: string;
}

export interface Member {
  id: string;
  uid: string; // Firebase Auth UID
  email: string;
  displayName: string;
  photoURL?: string;
  planId: string;
  planName: string;
  joinDate: string;
  expiryDate: string;
  status: "active" | "expired" | "pending";
  heardAboutUs: string;
  emailToAdd: string; // Email to add to the Claude team plan
  payments: PaymentRef[];
  createdAt: string;
}

export interface PaymentRef {
  paymentId: string;
  amount: number;
  date: string;
  type: "join" | "renewal" | "new_plan";
}

export type PaymentProvider = "notchpay" | "saspay";

export interface Payment {
  id: string;
  reference: string;
  memberEmail: string;
  memberUid?: string;
  planId: string;
  amount: number;
  type: "join" | "renewal" | "new_plan";
  status: "pending" | "complete" | "failed" | "cancelled";
  provider: PaymentProvider; // notchpay or saspay
  notchPayRef?: string; // For NotchPay
  saspayTransactionId?: string; // For SasPay
  heardAboutUs?: string;
  emailToAdd?: string;
  displayName?: string;
  paidAt?: string;
  webhookVerified: boolean;
  createdAt: string;
}

export interface WaitingEntry {
  id: string;
  email: string;
  displayName: string;
  uid: string;
  amount: number;
  paymentRef?: string;
  status: "waiting" | "plan_created" | "refunded";
  createdAt: string;
}

export interface PricingConfig {
  baseCostFCFA: number;      // 18500 — what Anthropic charges (FCFA equiv)
  marginFCFA: number;        // 2000
  notchPayFeePercent: number; // 0.02
  fullPriceFCFA: number;     // computed: (baseCost + margin) * (1 + fee) ≈ 21000
  currency: string;          // XAF
}

export interface AdminUser {
  email: string;
  role: "superadmin" | "admin";
  pinHash?: string;
  createdAt: string;
}

export interface PaymentProviderConfig {
  provider: PaymentProvider;
  updatedAt: string;
  updatedBy: string;
}

// SasPay API Types
export interface SasPayCheckoutRequest {
  amount: string; // decimal string
  currency: string; // XAF, XOF, etc.
  customer_email: string;
  customer_name: string;
  customer_phone?: string;
  description?: string;
  country?: string; // ISO2 code
  return_url?: string;
  metadata?: Record<string, any>;
}

export interface SasPayCheckoutResponse {
  id: string;
  checkout_url: string;
  amount: string;
  currency: string;
  status: "PENDING" | "PAID" | "EXPIRED" | "CANCELLED";
  created_at: string;
}

export interface SasPayTransactionStatus {
  id: string;
  reference: string;
  status: "PENDING" | "SUCCESS" | "FAILED" | "CANCELLED";
  amount: string;
  currency: string;
  customer_email: string;
  created_at: string;
  updated_at: string;
}

export interface SasPayWebhookPayload {
  event: "transaction.success" | "transaction.failed" | "checkout.paid" | "checkout.expired";
  data: {
    id: string;
    reference: string;
    status: string;
    amount: string;
    net_amount: string;
    currency: string;
    customer?: {
      email: string;
      first_name: string;
      last_name: string;
      phone: string;
    };
    metadata?: Record<string, any>;
  };
}

