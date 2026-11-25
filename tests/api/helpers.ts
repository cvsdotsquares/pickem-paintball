import { adminDb } from "@/src/lib/firebaseAdmin";

const PROJECT = "demo-pickem";
const AUTH = () => `http://${process.env.FIREBASE_AUTH_EMULATOR_HOST}`;
const FS = () => `http://${process.env.FIRESTORE_EMULATOR_HOST}`;

/** A signed-in test user in the Auth emulator: { uid, token }. */
export async function signUp(name: string): Promise<{ uid: string; token: string }> {
  const r = await fetch(`${AUTH()}/identitytoolkit.googleapis.com/v1/accounts:signUp?key=demo-key`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: `${name}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}@test.local`, password: "test-pass-123", returnSecureToken: true }),
  });
  const j = await r.json();
  if (!j.idToken) throw new Error(`signUp failed: ${JSON.stringify(j)}`);
  return { uid: j.localId, token: j.idToken };
}

export async function clearFirestore() {
  await fetch(`${FS()}/emulator/v1/projects/${PROJECT}/databases/(default)/documents`, { method: "DELETE" });
}

export function db() {
  const d = adminDb();
  if (!d) throw new Error("admin db unavailable in tests");
  return d;
}

/** A Request to a route, optionally signed in as `token`. */
export function req(url: string, opts: { method?: string; token?: string; body?: unknown } = {}): any {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (opts.token) headers.Authorization = `Bearer ${opts.token}`;
  const { NextRequest } = require("next/server");
  return new NextRequest(new URL(url, "http://localhost:3000"), {
    method: opts.method ?? (opts.body ? "POST" : "GET"),
    headers,
    body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
  });
}

export const params = <T extends object>(p: T) => ({ params: Promise.resolve(p) });
