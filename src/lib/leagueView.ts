// What a league route may send back about a league, depending on who is asking.
// inviteCode and the full pendingRequests list are for league admins only; anyone else sees
// pendingRequests as just themselves (if they have asked to join), so "Requested" still shows.
// Admin-SDK Timestamps are sent as ISO strings (the client SDK's {seconds,nanoseconds} shape
// differs from admin's {_seconds,_nanoseconds}; nothing on the site reads them from these routes).
import { Timestamp } from "firebase-admin/firestore";

export function isLeagueAdmin(league: { admins?: unknown } | undefined | null, uid: string | null) {
  return !!uid && Array.isArray(league?.admins) && (league!.admins as string[]).includes(uid);
}

export function leagueForCaller(id: string, data: Record<string, any>, uid: string | null) {
  const out: Record<string, any> = { id };
  for (const [k, v] of Object.entries(data)) out[k] = v instanceof Timestamp ? v.toDate().toISOString() : v;
  if (!isLeagueAdmin(data, uid)) {
    delete out.inviteCode;
    const pending: string[] = Array.isArray(data.pendingRequests) ? data.pendingRequests : [];
    out.pendingRequests = uid && pending.includes(uid) ? [uid] : [];
  }
  return out;
}
