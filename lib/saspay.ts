import type {
  SasPayCheckoutRequest,
  SasPayCheckoutResponse,
  SasPayTransactionStatus,
} from "./types";

const SASPAY_API_BASE = "https://api.saspay.me/api/v1";
const SASPAY_API_KEY = process.env.SASPAY_API_KEY;

if (!SASPAY_API_KEY) {
  console.warn("[SasPay] SASPAY_API_KEY not configured");
}

/**
 * Create a checkout session with SasPay
 * Returns checkout_url where the customer should be redirected
 */
export async function createSasPayCheckout(
  request: SasPayCheckoutRequest
): Promise<SasPayCheckoutResponse> {
  if (!SASPAY_API_KEY) {
    throw new Error("SASPAY_API_KEY is not configured");
  }

  console.log("[SasPay] Creating checkout session with request:", JSON.stringify(request, null, 2));

  const response = await fetch(`${SASPAY_API_BASE}/checkout-sessions/`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${SASPAY_API_KEY}`,
    },
    body: JSON.stringify(request),
  });

  const responseText = await response.text();
  console.log("[SasPay] Raw response:", {
    status: response.status,
    statusText: response.statusText,
    headers: Object.fromEntries(response.headers.entries()),
    body: responseText.substring(0, 500), // First 500 chars
  });

  if (!response.ok) {
    let errorData;
    try {
      errorData = JSON.parse(responseText);
    } catch {
      errorData = { raw: responseText };
    }
    console.error("[SasPay] Checkout creation failed:", {
      status: response.status,
      error: errorData,
    });
    throw new Error(
      errorData.message || errorData.detail || `SasPay API error: ${response.status}`
    );
  }

  const data = JSON.parse(responseText);
  console.log("[SasPay] Checkout session created:", {
    fullResponse: data,
  });

  // SasPay wraps response in { success: true, data: {...} }
  const checkoutData = data.data || data;
  
  if (!checkoutData.checkout_url) {
    console.error("[SasPay] No checkout_url in response:", data);
    throw new Error("SasPay did not return a checkout URL");
  }

  console.log("[SasPay] Extracted checkout data:", {
    id: checkoutData.id,
    status: checkoutData.status,
    checkout_url: checkoutData.checkout_url,
  });

  // Return the inner data object which matches our SasPayCheckoutResponse type
  return checkoutData;
}

/**
 * Verify a payment transaction by ID
 * Always re-checks with gateway if status is PENDING
 */
export async function verifySasPayTransaction(
  paymentId: string
): Promise<SasPayTransactionStatus> {
  if (!SASPAY_API_KEY) {
    throw new Error("SASPAY_API_KEY is not configured");
  }

  console.log("[SasPay] Verifying transaction:", paymentId);

  const response = await fetch(
    `${SASPAY_API_BASE}/payments/${paymentId}/verify/`,
    {
      method: "GET",
      headers: {
        Authorization: `Bearer ${SASPAY_API_KEY}`,
      },
    }
  );

  if (!response.ok) {
    const errorData = await response.json().catch(() => ({}));
    console.error("[SasPay] Verification failed:", {
      paymentId,
      status: response.status,
      error: errorData,
    });
    throw new Error(
      errorData.message || `SasPay API error: ${response.status}`
    );
  }

  const data = await response.json();
  console.log("[SasPay] Transaction verified:", {
    id: data.id,
    status: data.status,
    reference: data.reference,
  });

  return data;
}

/**
 * Get checkout session status
 * Use this for polling if no webhook is configured
 */
export async function getSasPayCheckoutStatus(
  sessionId: string
): Promise<{
  id: string;
  status: "PENDING" | "PAID" | "EXPIRED" | "CANCELLED";
  transaction_id: string | null;
  transaction_status: string | null;
}> {
  if (!SASPAY_API_KEY) {
    throw new Error("SASPAY_API_KEY is not configured");
  }

  console.log("[SasPay] Getting checkout status:", sessionId);

  const response = await fetch(
    `${SASPAY_API_BASE}/checkout-sessions/${sessionId}/status/`,
    {
      method: "GET",
      headers: {
        Authorization: `Bearer ${SASPAY_API_KEY}`,
      },
    }
  );

  if (!response.ok) {
    const errorData = await response.json().catch(() => ({}));
    console.error("[SasPay] Status check failed:", {
      sessionId,
      status: response.status,
      error: errorData,
    });
    throw new Error(
      errorData.message || `SasPay API error: ${response.status}`
    );
  }

  const data = await response.json();
  console.log("[SasPay] Checkout status:", {
    id: data.id,
    status: data.status,
    transaction_status: data.transaction_status,
  });

  return data;
}

/**
 * Verify webhook signature
 * SasPay uses HMAC-SHA256 with X-Webhook-Signature and X-Webhook-Timestamp headers
 */
export function verifySasPayWebhookSignature(
  payload: string,
  signature: string,
  timestamp: string,
  secret: string
): boolean {
  try {
    // Check timestamp is within 5 minutes (300 seconds)
    const now = Math.floor(Date.now() / 1000);
    const webhookTime = parseInt(timestamp, 10);

    if (Math.abs(now - webhookTime) > 300) {
      console.error("[SasPay] Webhook timestamp too old:", {
        now,
        webhookTime,
        diff: Math.abs(now - webhookTime),
      });
      return false;
    }

    // Verify HMAC signature
    const crypto = require("crypto");
    const signedPayload = `${timestamp}.${payload}`;
    const expectedSignature = crypto
      .createHmac("sha256", secret)
      .update(signedPayload)
      .digest("hex");

    const isValid = crypto.timingSafeEqual(
      Buffer.from(signature),
      Buffer.from(expectedSignature)
    );

    if (!isValid) {
      console.error("[SasPay] Webhook signature mismatch");
    }

    return isValid;
  } catch (error) {
    console.error("[SasPay] Webhook signature verification error:", error);
    return false;
  }
}

/**
 * Map SasPay status to our internal status
 */
export function mapSasPayStatus(
  saspayStatus: string
): "pending" | "complete" | "failed" | "cancelled" {
  switch (saspayStatus.toUpperCase()) {
    case "SUCCESS":
    case "PAID":
      return "complete";
    case "PENDING":
      return "pending";
    case "FAILED":
      return "failed";
    case "CANCELLED":
    case "EXPIRED":
      return "cancelled";
    default:
      console.warn("[SasPay] Unknown status:", saspayStatus);
      return "pending";
  }
}

/**
 * Get countries supported by SasPay (cached reference)
 * Full list includes: BJ, BF, CI, CM, CG, GA, GN, ML, NE, SN, TG, etc.
 */
export const SASPAY_COUNTRIES = {
  BJ: { name: "Bénin", currency: "XOF", phoneCode: "+229" },
  BF: { name: "Burkina Faso", currency: "XOF", phoneCode: "+226" },
  CI: { name: "Côte d'Ivoire", currency: "XOF", phoneCode: "+225" },
  CM: { name: "Cameroun", currency: "XAF", phoneCode: "+237" },
  CG: { name: "Congo-Brazzaville", currency: "XAF", phoneCode: "+242" },
  GA: { name: "Gabon", currency: "XAF", phoneCode: "+241" },
  GN: { name: "Guinée", currency: "GNF", phoneCode: "+224" },
  ML: { name: "Mali", currency: "XOF", phoneCode: "+223" },
  NE: { name: "Niger", currency: "XOF", phoneCode: "+227" },
  SN: { name: "Sénégal", currency: "XOF", phoneCode: "+221" },
  TG: { name: "Togo", currency: "XOF", phoneCode: "+228" },
} as const;

/**
 * Detect country from phone number
 */
export function detectCountryFromPhone(
  phone: string
): keyof typeof SASPAY_COUNTRIES | null {
  // Remove all non-digit characters
  const cleaned = phone.replace(/\D/g, "");

  for (const [code, info] of Object.entries(SASPAY_COUNTRIES)) {
    const phoneCode = info.phoneCode.replace("+", "");
    if (cleaned.startsWith(phoneCode)) {
      return code as keyof typeof SASPAY_COUNTRIES;
    }
  }

  return null;
}

/**
 * Get currency for country
 */
export function getCurrencyForCountry(
  country: keyof typeof SASPAY_COUNTRIES
): string {
  return SASPAY_COUNTRIES[country]?.currency || "XAF";
}
