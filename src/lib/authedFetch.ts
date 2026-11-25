"use client";
// fetch() that sends the signed-in user's Firebase ID token, so server routes know who is asking
// (they check it with callerUid in src/lib/firebaseAdmin.ts).
import { auth } from "@/src/lib/firebaseClient";

export async function authedFetch(input: RequestInfo | URL, init: RequestInit = {}): Promise<Response> {
  const user = auth.currentUser;
  const token = user ? await user.getIdToken() : null;
  const headers = new Headers(init.headers);
  if (token) headers.set("Authorization", `Bearer ${token}`);
  // JSON bodies only: FormData / Blob uploads set their own Content-Type (with the boundary).
  if (typeof init.body === "string" && !headers.has("Content-Type")) headers.set("Content-Type", "application/json");
  return fetch(input, { ...init, headers });
}
