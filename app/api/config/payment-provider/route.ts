import { adminDb } from "@/lib/firebase-admin";
import type { PaymentProvider } from "@/lib/types";

/**
 * GET /api/config/payment-provider
 * 
 * Public endpoint to get the current payment provider
 */
export async function GET() {
  console.log("[Payment Provider] GET request received");
  
  try {
    console.log("[Payment Provider] Fetching from Firestore...");
    const configDoc = await adminDb.collection("config").doc("payment").get();
    
    console.log("[Payment Provider] Config doc exists:", configDoc.exists);
    
    const provider: PaymentProvider =
      (configDoc.data()?.provider as PaymentProvider) ||
      (process.env.PAYMENT_PROVIDER as PaymentProvider) ||
      "saspay";

    console.log("[Payment Provider] Returning provider:", provider);
    return Response.json({ provider });
  } catch (error) {
    console.error("[Payment Provider] Error fetching:", error);
    // Fallback to environment variable or default
    const fallbackProvider = (process.env.PAYMENT_PROVIDER as PaymentProvider) || "saspay";
    console.log("[Payment Provider] Using fallback:", fallbackProvider);
    return Response.json({ 
      provider: fallbackProvider
    });
  }
}
