import { adminAuth, adminDb } from "@/lib/firebase-admin";

export async function GET() {
  try {
    // Test Firebase Admin connection
    const hasProjectId = !!process.env.FIREBASE_ADMIN_PROJECT_ID;
    const hasClientEmail = !!process.env.FIREBASE_ADMIN_CLIENT_EMAIL;
    const hasPrivateKey = !!process.env.FIREBASE_ADMIN_PRIVATE_KEY;
    const privateKeyLength = process.env.FIREBASE_ADMIN_PRIVATE_KEY?.length || 0;
    const privateKeyStart = process.env.FIREBASE_ADMIN_PRIVATE_KEY?.substring(0, 50);

    // Try to fetch a plan
    let plansCount = 0;
    let plansError = null;
    try {
      const plansSnap = await adminDb.collection("plans").limit(1).get();
      plansCount = plansSnap.size;
    } catch (err: any) {
      plansError = err.message;
    }

    return Response.json({
      environment: process.env.NODE_ENV,
      config: {
        hasProjectId,
        hasClientEmail,
        hasPrivateKey,
        privateKeyLength,
        privateKeyStart,
        projectId: process.env.FIREBASE_ADMIN_PROJECT_ID,
      },
      firestore: {
        connected: plansError === null,
        plansCount,
        error: plansError,
      },
      timestamp: new Date().toISOString(),
    });
  } catch (error: any) {
    return Response.json(
      {
        error: error.message,
        stack: error.stack,
        type: error.constructor.name,
      },
      { status: 500 }
    );
  }
}
