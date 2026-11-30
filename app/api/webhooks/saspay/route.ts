import { adminDb } from "@/lib/firebase-admin";
import {
  verifySasPayWebhookSignature,
  mapSasPayStatus,
  verifySasPayTransaction,
} from "@/lib/saspay";
import type { SasPayWebhookPayload } from "@/lib/types";

/**
 * POST /api/webhooks/saspay
 * 
 * SasPay webhook handler with signature verification
 * 
 * Headers:
 * - X-Webhook-Signature: HMAC-SHA256 signature
 * - X-Webhook-Timestamp: Unix timestamp (must be within 5 minutes)
 * 
 * Events:
 * - transaction.success: Payment succeeded
 * - transaction.failed: Payment failed
 * - checkout.paid: Checkout session was paid
 * - checkout.expired: Checkout session expired
 */
export async function POST(request: Request) {
  try {
    // Get webhook secret from env
    const webhookSecret = process.env.SASPAY_WEBHOOK_SECRET;
    if (!webhookSecret) {
      console.error("[SasPay Webhook] SASPAY_WEBHOOK_SECRET not configured");
      return Response.json(
        { error: "Webhook secret not configured" },
        { status: 500 }
      );
    }

    // Get headers
    const signature = request.headers.get("X-Webhook-Signature");
    const timestamp = request.headers.get("X-Webhook-Timestamp");

    if (!signature || !timestamp) {
      console.error("[SasPay Webhook] Missing signature or timestamp headers");
      return Response.json(
        { error: "Missing webhook headers" },
        { status: 400 }
      );
    }

    // Get raw body for signature verification
    const rawBody = await request.text();

    // Verify signature
    const isValid = verifySasPayWebhookSignature(
      rawBody,
      signature,
      timestamp,
      webhookSecret
    );

    if (!isValid) {
      console.error("[SasPay Webhook] Invalid signature");
      return Response.json(
        { error: "Invalid webhook signature" },
        { status: 401 }
      );
    }

    // Parse payload
    const payload: SasPayWebhookPayload = JSON.parse(rawBody);
    console.log("[SasPay Webhook] Received event:", {
      event: payload.event,
      transactionId: payload.data.id,
      status: payload.data.status,
      reference: payload.data.reference,
    });

    // Handle different event types
    switch (payload.event) {
      case "transaction.success":
      case "checkout.paid":
        await handleSuccessfulPayment(payload);
        break;

      case "transaction.failed":
        await handleFailedPayment(payload);
        break;

      case "checkout.expired":
        await handleExpiredCheckout(payload);
        break;

      default:
        console.log("[SasPay Webhook] Unhandled event type:", payload.event);
    }

    return Response.json({ received: true });
  } catch (error) {
    console.error("[SasPay Webhook] Error:", error);
    return Response.json(
      {
        error: error instanceof Error ? error.message : "Internal server error",
      },
      { status: 500 }
    );
  }
}

async function handleSuccessfulPayment(payload: SasPayWebhookPayload) {
  const { data } = payload;
  const transactionId = data.id;
  const reference = data.metadata?.reference || data.reference;

  console.log("[SasPay Webhook] Processing successful payment:", {
    transactionId,
    reference,
    amount: data.amount,
  });

  // Verify transaction with SasPay API (double-check)
  let verifiedTransaction;
  try {
    verifiedTransaction = await verifySasPayTransaction(transactionId);
    if (verifiedTransaction.status !== "SUCCESS") {
      console.error(
        "[SasPay Webhook] Transaction verification mismatch:",
        verifiedTransaction.status
      );
      return;
    }
  } catch (error) {
    console.error("[SasPay Webhook] Failed to verify transaction:", error);
    return;
  }

  // Find payment record by reference or transactionId
  let paymentRef;
  let paymentDoc;

  if (reference) {
    paymentRef = adminDb.collection("payments").doc(reference);
    paymentDoc = await paymentRef.get();
  }

  if (!paymentDoc?.exists) {
    // Try finding by saspayTransactionId
    const paymentsSnapshot = await adminDb
      .collection("payments")
      .where("saspayTransactionId", "==", transactionId)
      .limit(1)
      .get();

    if (!paymentsSnapshot.empty) {
      paymentDoc = paymentsSnapshot.docs[0];
      paymentRef = paymentDoc.ref;
    }
  }

  if (!paymentDoc || !paymentDoc.exists) {
    console.error("[SasPay Webhook] Payment not found:", {
      reference,
      transactionId,
    });
    return;
  }

  const paymentData = paymentDoc.data();
  
  // Verify payment data exists
  if (!paymentData) {
    console.error("[SasPay Webhook] Payment data not found:", paymentDoc.id);
    return;
  }

  // Type assertion after null check
  const payment = paymentData as {
    status: string;
    webhookVerified?: boolean;
    planId: string;
    memberUid?: string;
    memberEmail?: string;
    displayName?: string;
    heardAboutUs?: string;
    emailToAdd?: string;
    amount?: number;
    type?: string;
  };

  // Check if already processed
  if (payment.status === "complete" && payment.webhookVerified) {
    console.log(
      "[SasPay Webhook] Payment already processed:",
      paymentDoc.id
    );
    return;
  }

  // Update payment status
  await paymentRef!.update({
    status: "complete",
    webhookVerified: true,
    saspayTransactionId: transactionId,
    paidAt: new Date().toISOString(),
  });

  console.log("[SasPay Webhook] Payment marked as complete:", paymentDoc.id);

  // Handle plan-specific logic
  const planId = payment.planId;

  if (planId === "new-plan") {
    // Update waiting list entry
    const waitingSnapshot = await adminDb
      .collection("waitingList")
      .where("paymentRef", "==", paymentDoc.id)
      .limit(1)
      .get();

    if (!waitingSnapshot.empty) {
      await waitingSnapshot.docs[0].ref.update({
        status: "waiting",
      });
    }

    // Check if we have 2+ people waiting to create a new plan
    const allWaiting = await adminDb
      .collection("waitingList")
      .where("status", "==", "waiting")
      .get();

    if (allWaiting.size >= 2) {
      console.log(
        "[SasPay Webhook] Ready to create new plan with",
        allWaiting.size,
        "members"
      );
      // Note: Actual plan creation should be done by admin or separate job
    }
  } else {
    // Add member to plan
    const planRef = adminDb.collection("plans").doc(planId);
    const planDoc = await planRef.get();

    if (planDoc.exists) {
      const plan = planDoc.data();
      if (!plan) return; // Safety check
      
      const now = new Date();
      const expiryDate = new Date(plan.endDate);

      // Create member record
      await adminDb.collection("members").add({
        uid: payment.memberUid || "",
        email: payment.memberEmail || "",
        displayName: payment.displayName || "",
        planId,
        planName: plan.name,
        joinDate: now.toISOString(),
        expiryDate: expiryDate.toISOString(),
        status: now <= expiryDate ? "active" : "expired",
        heardAboutUs: payment.heardAboutUs || "",
        emailToAdd: payment.emailToAdd || "",
        payments: [
          {
            paymentId: paymentDoc.id,
            amount: payment.amount || 0,
            date: now.toISOString(),
            type: payment.type || "join",
          },
        ],
        createdAt: now.toISOString(),
      });

      // Increment occupied seats
      await planRef.update({
        occupiedSeats: (plan.occupiedSeats || 0) + 1,
      });

      console.log("[SasPay Webhook] Member added to plan:", planId);
    }
  }
}

async function handleFailedPayment(payload: SasPayWebhookPayload) {
  const { data } = payload;
  const transactionId = data.id;
  const reference = data.metadata?.reference || data.reference;

  console.log("[SasPay Webhook] Processing failed payment:", {
    transactionId,
    reference,
  });

  // Find payment record
  let paymentRef;
  let paymentDoc;

  if (reference) {
    paymentRef = adminDb.collection("payments").doc(reference);
    paymentDoc = await paymentRef.get();
  }

  if (!paymentDoc?.exists) {
    const paymentsSnapshot = await adminDb
      .collection("payments")
      .where("saspayTransactionId", "==", transactionId)
      .limit(1)
      .get();

    if (!paymentsSnapshot.empty) {
      paymentDoc = paymentsSnapshot.docs[0];
      paymentRef = paymentDoc.ref;
    }
  }

  if (!paymentDoc || !paymentDoc.exists) {
    console.error("[SasPay Webhook] Payment not found:", {
      reference,
      transactionId,
    });
    return;
  }

  // Update payment status
  await paymentRef!.update({
    status: "failed",
    saspayTransactionId: transactionId,
  });

  console.log("[SasPay Webhook] Payment marked as failed:", paymentDoc.id);
}

async function handleExpiredCheckout(payload: SasPayWebhookPayload) {
  const { data } = payload;
  const reference = data.metadata?.reference;

  console.log("[SasPay Webhook] Processing expired checkout:", reference);

  if (!reference) return;

  const paymentRef = adminDb.collection("payments").doc(reference);
  const paymentDoc = await paymentRef.get();

  if (!paymentDoc.exists) {
    console.error("[SasPay Webhook] Payment not found:", reference);
    return;
  }

  const payment = paymentDoc.data();
  
  if (!payment) {
    console.error("[SasPay Webhook] Payment data not found:", reference);
    return;
  }

  // Only update if still pending
  if (payment.status === "pending") {
    await paymentRef.update({
      status: "cancelled",
    });

    console.log("[SasPay Webhook] Payment marked as cancelled:", reference);
  }
}
