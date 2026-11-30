import { adminDb } from "@/lib/firebase-admin";
import type { PaymentProvider } from "@/lib/types";

/**
 * GET /api/config/payment-provider
 * 
 * Public endpoint to get the current payment provider
 */
export async function GET() {
  try {
    const configDoc = await adminDb.collection("config").doc("payment").get();
    const provider: PaymentProvider =
      (configDoc.data()?.provider as PaymentProvider) ||
      (process.env.PAYMENT_PROVIDER as PaymentProvider) ||
      "saspay";

    return Response.json({ provider });
  } catch (error) {
    console.error("[Config] Error fetching payment provider:", error);
    // Fallback to environment variable or default
    return Response.json({ 
      provider: (process.env.PAYMENT_PROVIDER as PaymentProvider) || "saspay" 
    });
  }
}
