// League notifications written by the server (admin SDK). Used by /api/notifications and by the
// league routes that notify people (members, request), so those routes no longer call
// /api/notifications over HTTP (no NEXT_PUBLIC_APP_URL, no token needed).
import { FieldValue, type Firestore } from "firebase-admin/firestore";

export interface LeagueNotificationInput {
  /** Who receives it. */
  userId: string;
  type: string;
  leagueId: string;
  leagueName?: string | null;
  message: string;
  /** Who caused it (the signed-in uid), or null. */
  fromUser?: string | null;
  fromUserName?: string | null;
  /** league_request only: the requester, so the admin's Accept/Decline acts on the right person. */
  requestUserId?: string | null;
}

/** Writes one notification doc and returns { id, ...fields } (createdAt as an ISO string). */
export async function createLeagueNotification(db: Firestore, n: LeagueNotificationInput) {
  const fields: Record<string, unknown> = {
    userId: n.userId,
    type: n.type,
    leagueId: n.leagueId,
    leagueName: n.leagueName ?? null,
    fromUser: n.fromUser || null,
    fromUserName: n.fromUserName || null,
    message: n.message,
    read: false,
  };
  if (n.requestUserId) fields.requestUserId = n.requestUserId;
  const ref = await db.collection("notifications").add({ ...fields, createdAt: FieldValue.serverTimestamp() });
  return { id: ref.id, ...fields, createdAt: new Date().toISOString() };
}
