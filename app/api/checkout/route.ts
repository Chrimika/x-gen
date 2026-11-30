import { adminDb } from "@/lib/firebase-admin";
import {
  createSasPayCheckout,
  detectCountryFromPhone,
  getCurrencyForCountry,
} from "@/lib/saspay";
import type { PaymentProvider } from "@/lib/types";

/**
 * POST /api/checkout
 * 
 * Unified checkout API that routes to NotchPay or SasPay based on configuration
 * 
 * Body: {
 *   planId: string,
 *   amount: number,
 *   email: string,
 *   displayName: string,
 *   phone?: string,
 *   emailToAdd: string,
 *   heardAboutUs: string,
 *   uid: string,
 *   type: "join" | "renewal" | "new_plan",
 *   reference: string
 * }
 */
export async function POST(request: Request) {
  console.log("[Checkout] Request received");
  
  try {
    const body = await request.json();
    console.log("[Checkout] Body parsed:", Object.keys(body));
    
    const {
      planId,
      amount,
      email,
      displayName,
      phone,
      emailToAdd,
      heardAboutUs,
      uid,
      type,
      callback,
    } = body;

    // Validation
    if (!planId || !amount || !email || !displayName || !emailToAdd || !heardAboutUs || !uid || !type) {
      console.error("[Checkout] Missing fields:", {
        planId: !!planId,
        amount: !!amount,
        email: !!email,
        displayName: !!displayName,
        emailToAdd: !!emailToAdd,
        heardAboutUs: !!heardAboutUs,
        uid: !!uid,
        type: !!type,
      });
      return Response.json(
        { error: "Missing required fields" },
        { status: 400 }
      );
    }

    // Generate unique reference
    const reference = `xgen_${planId}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
    console.log("[Checkout] Reference generated:", reference);

    // Get payment provider from Firestore config
    console.log("[Checkout] Fetching payment provider config...");
    const configDoc = await adminDb.collection("config").doc("payment").get();
    const provider: PaymentProvider =
      (configDoc.data()?.provider as PaymentProvider) ||
      (process.env.PAYMENT_PROVIDER as PaymentProvider) ||
      "saspay";

    console.log("[Checkout] Using payment provider:", provider);

    const callbackUrl = callback || `${request.headers.get("origin") || "https://x-gen.vercel.app"}/checkout/${planId}?success=true`;
    
    const description = planId === "new-plan"
      ? "Nouveau plan Claude AI Team - Liste d'attente"
      : type === "renewal"
        ? `Renouvellement Claude AI Team`
        : `Abonnement Claude AI Team`;

    // Create payment record in Firestore
    await adminDb.collection("payments").doc(reference).set({
      id: reference,
      reference,
      memberEmail: email,
      memberUid: uid,
      planId,
      amount,
      type,
      status: "pending",
      provider,
      heardAboutUs,
      emailToAdd,
      displayName,
      webhookVerified: false,
      createdAt: new Date().toISOString(),
    });

    // If new plan, also create waiting list entry
    if (planId === "new-plan") {
      await adminDb.collection("waitingList").add({
        email,
        displayName,
        uid,
        amount,
        paymentRef: reference,
        emailToAdd,
        heardAboutUs,
        status: "waiting",
        createdAt: new Date().toISOString(),
      });
    }

    // Route to appropriate payment provider
    if (provider === "saspay") {
      return await handleSasPayCheckout({
        reference,
        amount,
        email,
        displayName,
        phone,
        callbackUrl,
        description,
        planId,
        emailToAdd,
        heardAboutUs,
        uid,
        type,
      });
    } else {
      return await handleNotchPayCheckout({
        reference,
        amount,
        email,
        callbackUrl,
        description,
        planId,
        emailToAdd,
        heardAboutUs,
        uid,
        type,
      });
    }
  } catch (error) {
    console.error("[Checkout] Error:", error);
    return Response.json(
      { error: error instanceof Error ? error.message : "Internal server error" },
      { status: 500 }
    );
  }
}

async function handleSasPayCheckout(params: {
  reference: string;
  amount: number;
  email: string;
  displayName: string;
  phone?: string;
  callbackUrl: string;
  description: string;
  planId: string;
  emailToAdd: string;
  heardAboutUs: string;
  uid: string;
  type: string;
}) {
  const {
    reference,
    amount,
    email,
    displayName,
    phone,
    callbackUrl,
    description,
    planId,
    emailToAdd,
    heardAboutUs,
    uid,
    type,
  } = params;

  // Detect country from phone if provided, default to CM (Cameroon)
  const country = phone ? detectCountryFromPhone(phone) || "CM" : "CM";
  const currency = getCurrencyForCountry(country);

  console.log("[SasPay] Creating checkout:", {
    reference,
    amount,
    currency,
    country,
    email,
  });

  const checkoutSession = await createSasPayCheckout({
    amount: amount.toFixed(2),
    currency,
    customer_email: email,
    customer_name: displayName,
    customer_phone: phone,
    description,
    country,
    return_url: callbackUrl,
    metadata: {
      reference,
      planId,
      emailToAdd,
      heardAboutUs,
      uid,
      type,
    },
  });

  console.log("[SasPay] Checkout session response:", checkoutSession);

  // Update payment record with SasPay session ID (only if present)
  const updateData: Record<string, any> = {
    saspayCheckoutUrl: checkoutSession.checkout_url,
  };
  
  if (checkoutSession.id) {
    updateData.saspayTransactionId = checkoutSession.id;
  }

  await adminDb.collection("payments").doc(reference).update(updateData);

  return Response.json({
    provider: "saspay",
    checkout_url: checkoutSession.checkout_url,
    session_id: checkoutSession.id || reference,
    reference,
  });
}

async function handleNotchPayCheckout(params: {
  reference: string;
  amount: number;
  email: string;
  callbackUrl: string;
  description: string;
  planId: string;
  emailToAdd: string;
  heardAboutUs: string;
  uid: string;
  type: string;
}) {
  const {
    reference,
    amount,
    email,
    callbackUrl,
    description,
    planId,
    emailToAdd,
    heardAboutUs,
    uid,
    type,
  } = params;

  const notchPayKey = process.env.NEXT_PUBLIC_NOTCHPAY_PUBLIC_KEY;
  if (!notchPayKey) {
    throw new Error("NotchPay API key not configured");
  }

  console.log("[NotchPay] Creating payment:", {
    reference,
    amount,
    email,
  });

  const response = await fetch("https://api.notchpay.co/payments/initialize", {
    method: "POST",
    headers: {
      Authorization: notchPayKey,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      email,
      amount,
      currency: "XAF",
      description,
      reference,
      callback: callbackUrl,
      metadata: {
        planId,
        emailToAdd,
        heardAboutUs,
        uid,
        type,
      },
    }),
  });

  if (!response.ok) {
    const errorData = await response.json().catch(() => ({}));
    throw new Error(errorData.message || `NotchPay error: ${response.status}`);
  }

  const data = await response.json();

  // NotchPay returns authorization_url in different places depending on API version
  const authUrl = data.authorization_url || data.transaction?.authorization_url;

  if (!authUrl) {
    throw new Error("NotchPay did not return authorization URL");
  }

  // Update payment record with NotchPay reference
  await adminDb.collection("payments").doc(reference).update({
    notchPayRef: data.reference || data.transaction?.reference,
  });

  return Response.json({
    provider: "notchpay",
    authorization_url: authUrl,
    reference: data.reference || data.transaction?.reference || reference,
  });
}
