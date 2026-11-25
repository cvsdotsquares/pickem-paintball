// One shared admin ("Door 2") connection for server routes, plus the sign-in check.
// Server routes use this instead of the browser SDK, so the Firestore rules can be locked
// without breaking them (admin bypasses rules). See SECURITY_HARDENING.md, stage 2.
import { cert, getApps, initializeApp, type App } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore, type Firestore } from "firebase-admin/firestore";
import { NextResponse } from "next/server";

function adminApp(): App | null {
  const existing = getApps().find((a) => a.name === "[DEFAULT]");
  if (existing) return existing;
  const projectId = process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID;
  // Local tests against the Firebase emulator need no key.
  if (process.env.FIRESTORE_EMULATOR_HOST && projectId) {
    return initializeApp({ projectId });
  }
  const privateKey = process.env.FIREBASE_PRIVATE_KEY;
  const clientEmail = process.env.FIREBASE_CLIENT_EMAIL;
  if (!privateKey || !clientEmail || !projectId) return null;
  return initializeApp({
    credential: cert({ projectId, clientEmail, privateKey: privateKey.replace(/\\n/g, "\n") }),
  });
}

/** The admin Firestore, or null when the server has no admin key (route should answer 503). */
export function adminDb(): Firestore | null {
  const app = adminApp();
  return app ? getFirestore(app) : null;
}

export const adminUnavailable = () =>
  NextResponse.json({ error: "Admin SDK unavailable" }, { status: 503 });

export const unauthorized = () => NextResponse.json({ error: "Unauthorized" }, { status: 401 });

export const forbidden = () => NextResponse.json({ error: "Forbidden" }, { status: 403 });

/**
 * The signed-in caller's uid from `Authorization: Bearer <Firebase ID token>`, or null.
 * Routes must use this uid and ignore any userId sent in the body.
 */
export async function callerUid(request: Request): Promise<string | null> {
  const header = request.headers.get("Authorization");
  if (!header?.startsWith("Bearer ")) return null;
  const app = adminApp();
  if (!app) return null;
  try {
    const decoded = await getAuth(app).verifyIdToken(header.slice("Bearer ".length));
    return decoded.uid;
  } catch {
    return null;
  }
}
