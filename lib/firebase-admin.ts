import { initializeApp, getApps, cert, type ServiceAccount } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore } from "firebase-admin/firestore";

function getAdminApp() {
  if (getApps().length > 0) {
    console.log('[Firebase Admin] Reusing existing app');
    return getApps()[0];
  }

  console.log('[Firebase Admin] Initializing new app');
  const projectId = process.env.FIREBASE_ADMIN_PROJECT_ID;
  const clientEmail = process.env.FIREBASE_ADMIN_CLIENT_EMAIL;
  const privateKey = process.env.FIREBASE_ADMIN_PRIVATE_KEY?.replace(/\\n/g, "\n");

  console.log('[Firebase Admin] Config check:', {
    hasProjectId: !!projectId,
    hasClientEmail: !!clientEmail,
    hasPrivateKey: !!privateKey,
  });

  if (clientEmail && privateKey) {
    console.log('[Firebase Admin] Using service account credentials');
    return initializeApp({
      credential: cert({ projectId, clientEmail, privateKey } as ServiceAccount),
    });
  }

  // Fallback: uses GOOGLE_APPLICATION_CREDENTIALS or default credentials
  console.log('[Firebase Admin] Using default credentials fallback');
  return initializeApp({ projectId });
}

const adminApp = getAdminApp();
export const adminAuth = getAuth(adminApp);
export const adminDb = getFirestore(adminApp);
