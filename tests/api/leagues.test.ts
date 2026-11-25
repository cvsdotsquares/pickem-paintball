// League routes act as the signed-in caller only; admin-only actions need a league admin.
// Every test seeds its own league (unique id) and user docs, and nothing here clears the
// emulator, so this file can run alongside the other route test files.
import { db, params, req, signUp } from "./helpers";
import { POST as create } from "@/src/app/api/leagues/create/route";
import { POST as join } from "@/src/app/api/leagues/join/route";
import { GET as search } from "@/src/app/api/leagues/search/route";
import { GET as userLeagues } from "@/src/app/api/leagues/user/[userId]/route";
import { GET as getLeague, PATCH as patchLeague, DELETE as deleteLeague } from "@/src/app/api/leagues/[leagueId]/route";
import { POST as leave } from "@/src/app/api/leagues/[leagueId]/leave/route";
import { POST as members } from "@/src/app/api/leagues/[leagueId]/members/route";
import { POST as regenerate } from "@/src/app/api/leagues/[leagueId]/regenerate-code/route";
import { POST as requestJoin } from "@/src/app/api/leagues/[leagueId]/request/route";
import { PUT as settingsPut } from "@/src/app/api/leagues/[leagueId]/settings/route";
import { POST as transfer } from "@/src/app/api/leagues/[leagueId]/transfer/route";
import { POST as uploadIcon } from "@/src/app/api/leagues/upload-icon/route";

type U = { uid: string; token: string };
let admin: U; // league admin
let bob: U; // member
let carol: U; // outsider
let dave: U; // second outsider

const RUN = `lt${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
let n = 0;

beforeAll(async () => {
  [admin, bob, carol, dave] = await Promise.all([signUp("ladmin"), signUp("lbob"), signUp("lcarol"), signUp("ldave")]);
});

const users = () => db().collection("users");
const leagues = () => db().collection("leagues");
const userDoc = async (uid: string) => (await users().doc(uid).get()).data() || {};
const leagueDoc = async (id: string) => (await leagues().doc(id).get()).data();
const notesFor = async (leagueId: string) =>
  (await db().collection("notifications").where("leagueId", "==", leagueId).get()).docs.map((d) => d.data());

/** Fresh league (admin + bob as members) and fresh user docs for all four users. */
async function world(over: Record<string, unknown> = {}, settings: Record<string, unknown> = {}) {
  const id = `${RUN}-${++n}`;
  const code = `C${n}${RUN.slice(-4)}`.toUpperCase().slice(0, 8);
  await leagues().doc(id).set({
    name: `League ${id}`,
    description: "",
    createdBy: admin.uid,
    settings: { visibility: "public", access: "open", seasonSpecific: false, resetFrequency: "never", ...settings },
    admins: [admin.uid],
    members: [admin.uid, bob.uid],
    memberCount: 2,
    maxMembers: 20,
    pendingRequests: [],
    inviteCode: code,
    isActive: true,
    ...over,
  });
  await Promise.all([
    users().doc(admin.uid).set({ name: "Admin", leagues: [id], adminLeagues: [id], leagueRequests: [] }),
    users().doc(bob.uid).set({ name: "Bob", leagues: [id], adminLeagues: [], leagueRequests: [] }),
    users().doc(carol.uid).set({ name: "Carol", leagues: [], adminLeagues: [], leagueRequests: [] }),
    users().doc(dave.uid).set({ name: "Dave", leagues: [], adminLeagues: [], leagueRequests: [] }),
  ]);
  return { id, code, p: params({ leagueId: id }) };
}

describe("leagues/create", () => {
  it("refuses a signed-out caller", async () => {
    expect((await create(req("/api/leagues/create", { body: { name: "X", userId: carol.uid } }))).status).toBe(401);
  });
  it("creates for the token uid, ignoring a body userId", async () => {
    await world();
    const r = await create(req("/api/leagues/create", { token: carol.token, body: { name: `  New ${RUN}  `, userId: dave.uid, settings: { access: "private" } } }));
    expect(r.status).toBe(200);
    const j = await r.json();
    expect(j.success).toBe(true);
    expect(j.leagueName).toBe(`New ${RUN}`);
    const l = await leagueDoc(j.leagueId);
    expect(l).toMatchObject({ createdBy: carol.uid, admins: [carol.uid], members: [carol.uid], memberCount: 1, inviteCode: j.inviteCode, isActive: true });
    expect(l?.settings).toEqual({ visibility: "public", access: "private", seasonSpecific: false, resetFrequency: "never" });
    expect((await userDoc(carol.uid)).leagues).toEqual([j.leagueId]);
    expect((await userDoc(carol.uid)).adminLeagues).toEqual([j.leagueId]);
    expect((await userDoc(dave.uid)).leagues).toEqual([]);
  });
});

describe("leagues/join", () => {
  it("refuses a signed-out caller", async () => {
    const { code } = await world();
    expect((await join(req("/api/leagues/join", { body: { inviteCode: code, userId: carol.uid } }))).status).toBe(401);
  });
  it("joins by code as the token uid; a body userId is ignored", async () => {
    const { id, code } = await world({}, { access: "private", visibility: "hidden" });
    const r = await join(req("/api/leagues/join", { token: carol.token, body: { inviteCode: code.toLowerCase(), userId: dave.uid } }));
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ success: true, leagueId: id, leagueName: `League ${id}` });
    const l = await leagueDoc(id);
    expect(l?.members).toEqual([admin.uid, bob.uid, carol.uid]);
    expect(l?.memberCount).toBe(3);
    expect((await userDoc(carol.uid)).leagues).toEqual([id]);
    expect((await userDoc(dave.uid)).leagues).toEqual([]);
  });
  it("bad code → 404; already a member → 400; full → 400 isFull", async () => {
    const { code } = await world({ memberCount: 20 });
    expect((await join(req("/api/leagues/join", { token: carol.token, body: { inviteCode: "NOPE00" } }))).status).toBe(404);
    expect((await join(req("/api/leagues/join", { token: bob.token, body: { inviteCode: code } }))).status).toBe(400);
    const full = await join(req("/api/leagues/join", { token: carol.token, body: { inviteCode: code } }));
    expect(full.status).toBe(400);
    expect((await full.json()).isFull).toBe(true);
  });
  it("joins a public open league by id", async () => {
    const { id } = await world();
    expect((await join(req("/api/leagues/join", { token: carol.token, body: { leagueId: id } }))).status).toBe(200);
    expect((await leagueDoc(id))?.memberCount).toBe(3);
  });
  it("private or hidden league by id: refused without an invite, allowed with one", async () => {
    const hidden = await world({}, { visibility: "hidden" });
    expect((await join(req("/api/leagues/join", { token: carol.token, body: { leagueId: hidden.id } }))).status).toBe(403);
    const priv = await world({}, { access: "private" });
    expect((await join(req("/api/leagues/join", { token: carol.token, body: { leagueId: priv.id } }))).status).toBe(403);
    // an invite addressed to someone else does not count
    await db().collection("notifications").add({ userId: dave.uid, type: "league_invite", leagueId: priv.id, message: "x", read: false });
    expect((await join(req("/api/leagues/join", { token: carol.token, body: { leagueId: priv.id } }))).status).toBe(403);
    await db().collection("notifications").add({ userId: carol.uid, type: "league_invite", leagueId: priv.id, message: "x", read: false });
    expect((await join(req("/api/leagues/join", { token: carol.token, body: { leagueId: priv.id } }))).status).toBe(200);
    expect((await leagueDoc(priv.id))?.members).toContain(carol.uid);
    expect((await leagueDoc(priv.id))?.memberCount).toBe(3);
  });
});

describe("leagues/search and [leagueId] GET", () => {
  const find = async (token: string | undefined, id: string) => {
    const r = await search(req(`/api/leagues/search?q=${encodeURIComponent(id)}`, { token }));
    expect(r.status).toBe(200);
    return ((await r.json()).leagues as any[]).find((l) => l.id === id);
  };
  it("signed out: listed, without inviteCode or others' requests; hidden leagues not listed", async () => {
    const { id } = await world({ pendingRequests: [carol.uid] });
    const l = await find(undefined, id);
    expect(l.name).toBe(`League ${id}`);
    expect(l.inviteCode).toBeUndefined();
    expect(l.pendingRequests).toEqual([]);
    const hidden = await world({}, { visibility: "hidden" });
    expect(await find(undefined, hidden.id)).toBeUndefined();
  });
  it("member / requester / admin each see the right fields", async () => {
    const { id, code } = await world({ pendingRequests: [carol.uid, dave.uid] });
    const asBob = await find(bob.token, id);
    expect(asBob.inviteCode).toBeUndefined();
    expect(asBob.pendingRequests).toEqual([]);
    expect((await find(carol.token, id)).pendingRequests).toEqual([carol.uid]);
    const asAdmin = await find(admin.token, id);
    expect(asAdmin.inviteCode).toBe(code);
    expect(asAdmin.pendingRequests).toEqual([carol.uid, dave.uid]);
  });
  it("GET [leagueId]: works signed out without the code; admin gets the code; missing → 404", async () => {
    const { id, code, p } = await world({ pendingRequests: [carol.uid] });
    const out = await getLeague(req(`/api/leagues/${id}`), p);
    expect(out.status).toBe(200);
    const lo = (await out.json()).league;
    expect(lo.id).toBe(id);
    expect(lo.members).toEqual([admin.uid, bob.uid]);
    expect(lo.inviteCode).toBeUndefined();
    expect(lo.pendingRequests).toEqual([]);
    const ad = (await (await getLeague(req(`/api/leagues/${id}`, { token: admin.token }), p)).json()).league;
    expect(ad.inviteCode).toBe(code);
    expect(ad.pendingRequests).toEqual([carol.uid]);
    expect((await getLeague(req(`/api/leagues/${RUN}-none`), params({ leagueId: `${RUN}-none` }))).status).toBe(404);
  });
});

describe("leagues/user/[userId]", () => {
  it("signed out → 401; another user → 403", async () => {
    await world();
    expect((await userLeagues(req(`/api/leagues/user/${bob.uid}`), params({ userId: bob.uid }))).status).toBe(401);
    expect((await userLeagues(req(`/api/leagues/user/${bob.uid}`, { token: carol.token }), params({ userId: bob.uid }))).status).toBe(403);
  });
  it("own leagues: admin sees the code, plain member does not", async () => {
    const { id, code } = await world({ pendingRequests: [carol.uid] });
    const mine = async (u: U) =>
      ((await (await userLeagues(req(`/api/leagues/user/${u.uid}`, { token: u.token }), params({ userId: u.uid }))).json()).leagues as any[]).find((l) => l.id === id);
    const a = await mine(admin);
    expect(a.inviteCode).toBe(code);
    expect(a.pendingRequests).toEqual([carol.uid]);
    const b = await mine(bob);
    expect(b.inviteCode).toBeUndefined();
    expect(b.pendingRequests).toEqual([]);
    expect(typeof b.memberCount).toBe("number");
  });
});

describe("leagues/[leagueId] PATCH + DELETE", () => {
  it("PATCH: 401 signed out, 403 for a member, admin updates whitelisted fields only", async () => {
    const { id, p } = await world();
    const url = `/api/leagues/${id}`;
    expect((await patchLeague(req(url, { method: "PATCH", body: { name: "Hacked" } }), p)).status).toBe(401);
    expect((await patchLeague(req(url, { method: "PATCH", token: bob.token, body: { name: "Hacked", userId: admin.uid } }), p)).status).toBe(403);
    const r = await patchLeague(req(url, { method: "PATCH", token: admin.token, body: { name: "Renamed", description: "D", icon: "https://x/icon.png", memberCount: 999, admins: [carol.uid], inviteCode: "AAAAAA" } }), p);
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ success: true });
    const l = await leagueDoc(id);
    expect(l).toMatchObject({ name: "Renamed", description: "D", icon: "https://x/icon.png", memberCount: 2, admins: [admin.uid] });
    expect(l?.inviteCode).not.toBe("AAAAAA");
    expect((await patchLeague(req(url, { method: "PATCH", token: admin.token, body: { memberCount: 1 } }), p)).status).toBe(400);
  });
  it("DELETE: 401 signed out, 403 for a member claiming to be admin, admin deletes and cleans users", async () => {
    const { id, p } = await world();
    const url = `/api/leagues/${id}`;
    expect((await deleteLeague(req(url, { method: "DELETE", body: { userId: admin.uid } }), p)).status).toBe(401);
    expect((await deleteLeague(req(url, { method: "DELETE", token: bob.token, body: { userId: admin.uid } }), p)).status).toBe(403);
    expect(await leagueDoc(id)).toBeDefined();
    const r = await deleteLeague(req(url, { method: "DELETE", token: admin.token, body: { userId: admin.uid } }), p);
    expect(r.status).toBe(200);
    expect(await leagueDoc(id)).toBeUndefined();
    expect((await userDoc(admin.uid)).leagues).toEqual([]);
    expect((await userDoc(admin.uid)).adminLeagues).toEqual([]);
    expect((await userDoc(bob.uid)).leagues).toEqual([]);
  });
});

describe("leagues/[leagueId]/leave", () => {
  it("401 signed out; a body userId cannot make someone else leave", async () => {
    const { id, p } = await world();
    expect((await leave(req(`/api/leagues/${id}/leave`, { body: { userId: bob.uid } }), p)).status).toBe(401);
    expect((await leave(req(`/api/leagues/${id}/leave`, { token: carol.token, body: { userId: bob.uid } }), p)).status).toBe(400);
    expect((await leagueDoc(id))?.members).toEqual([admin.uid, bob.uid]);
    expect((await leagueDoc(id))?.memberCount).toBe(2);
  });
  it("member leaves; only admin cannot", async () => {
    const { id, p } = await world();
    const r = await leave(req(`/api/leagues/${id}/leave`, { token: bob.token, body: { userId: bob.uid } }), p);
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ success: true });
    expect((await leagueDoc(id))?.members).toEqual([admin.uid]);
    expect((await leagueDoc(id))?.memberCount).toBe(1);
    expect((await userDoc(bob.uid)).leagues).toEqual([]);
    expect((await leave(req(`/api/leagues/${id}/leave`, { token: admin.token, body: {} }), p)).status).toBe(400);
  });
});

describe("leagues/[leagueId]/members", () => {
  const act = (id: string, p: any, token: string | undefined, body: object) => members(req(`/api/leagues/${id}/members`, { token, body }), p);
  it("401 signed out; 403 for a non-admin (even approving themselves)", async () => {
    const { id, p } = await world({ pendingRequests: [carol.uid] });
    expect((await act(id, p, undefined, { action: "approve", userId: carol.uid })).status).toBe(401);
    expect((await act(id, p, carol.token, { action: "approve", userId: carol.uid })).status).toBe(403);
    expect((await act(id, p, bob.token, { action: "approve", userId: carol.uid, adminId: admin.uid })).status).toBe(403);
    expect((await act(id, p, bob.token, { action: "makeAdmin", userId: bob.uid })).status).toBe(403);
    expect((await act(id, p, bob.token, { action: "remove", userId: admin.uid })).status).toBe(403);
    const l = await leagueDoc(id);
    expect(l?.members).toEqual([admin.uid, bob.uid]);
    expect(l?.admins).toEqual([admin.uid]);
  });
  it("approve moves a requester into the league once", async () => {
    const { id, p } = await world({ pendingRequests: [carol.uid] });
    await users().doc(carol.uid).update({ leagueRequests: [id] });
    const r = await act(id, p, admin.token, { action: "approve", userId: carol.uid });
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ success: true });
    const l = await leagueDoc(id);
    expect(l?.members).toEqual([admin.uid, bob.uid, carol.uid]);
    expect(l?.pendingRequests).toEqual([]);
    expect(l?.memberCount).toBe(3);
    expect(await userDoc(carol.uid)).toMatchObject({ leagues: [id], leagueRequests: [] });
    // approving again (no request now) does not inflate memberCount
    expect((await act(id, p, admin.token, { action: "approve", userId: carol.uid })).status).toBe(400);
    expect((await leagueDoc(id))?.memberCount).toBe(3);
  });
  it("reject clears the request", async () => {
    const { id, p } = await world({ pendingRequests: [carol.uid] });
    await users().doc(carol.uid).update({ leagueRequests: [id] });
    expect((await act(id, p, admin.token, { action: "reject", userId: carol.uid })).status).toBe(200);
    expect((await leagueDoc(id))?.pendingRequests).toEqual([]);
    expect((await leagueDoc(id))?.members).toEqual([admin.uid, bob.uid]);
    expect((await userDoc(carol.uid)).leagueRequests).toEqual([]);
  });
  it("remove, makeAdmin, removeAdmin update data and notify the member", async () => {
    const { id, p } = await world({ members: [admin.uid, bob.uid, carol.uid], memberCount: 3 });
    await users().doc(carol.uid).update({ leagues: [id] });
    expect((await act(id, p, admin.token, { action: "remove", userId: carol.uid })).status).toBe(200);
    expect((await leagueDoc(id))?.members).toEqual([admin.uid, bob.uid]);
    expect((await leagueDoc(id))?.memberCount).toBe(2);
    expect((await userDoc(carol.uid)).leagues).toEqual([]);
    expect((await act(id, p, admin.token, { action: "remove", userId: carol.uid })).status).toBe(400);
    expect((await leagueDoc(id))?.memberCount).toBe(2);

    expect((await act(id, p, admin.token, { action: "removeAdmin", userId: admin.uid })).status).toBe(400); // last admin
    expect((await act(id, p, admin.token, { action: "makeAdmin", userId: bob.uid })).status).toBe(200);
    expect((await leagueDoc(id))?.admins).toEqual([admin.uid, bob.uid]);
    expect((await userDoc(bob.uid)).adminLeagues).toEqual([id]);
    expect((await act(id, p, bob.token, { action: "removeAdmin", userId: admin.uid })).status).toBe(200); // bob is admin now
    expect((await leagueDoc(id))?.admins).toEqual([bob.uid]);
    expect((await userDoc(admin.uid)).adminLeagues).toEqual([]);

    const notes = await notesFor(id);
    const byType = (t: string) => notes.filter((x) => x.type === t);
    expect(byType("league_removed")).toEqual([expect.objectContaining({ userId: carol.uid, leagueName: `League ${id}`, fromUser: admin.uid, read: false, message: `You have been removed from "League ${id}"` })]);
    expect(byType("league_admin_granted")).toEqual([expect.objectContaining({ userId: bob.uid, fromUser: admin.uid })]);
    expect(byType("league_admin_removed")).toEqual([expect.objectContaining({ userId: admin.uid, fromUser: bob.uid })]);
  });
});

describe("leagues/[leagueId]/regenerate-code", () => {
  it("401 signed out; 403 for a member naming the admin; admin gets a new code", async () => {
    const { id, code, p } = await world();
    const url = `/api/leagues/${id}/regenerate-code`;
    expect((await regenerate(req(url, { body: { userId: admin.uid } }), p)).status).toBe(401);
    expect((await regenerate(req(url, { token: bob.token, body: { userId: admin.uid } }), p)).status).toBe(403);
    expect((await leagueDoc(id))?.inviteCode).toBe(code);
    const r = await regenerate(req(url, { token: admin.token, body: { userId: admin.uid } }), p);
    expect(r.status).toBe(200);
    const j = await r.json();
    expect(j.success).toBe(true);
    expect((await leagueDoc(id))?.inviteCode).toBe(j.inviteCode);
  });
});

describe("leagues/[leagueId]/request", () => {
  it("401 signed out", async () => {
    const { id, p } = await world({}, { access: "private" });
    expect((await requestJoin(req(`/api/leagues/${id}/request`, { body: { userId: carol.uid } }), p)).status).toBe(401);
  });
  it("records the token uid's request (body userId ignored) and notifies every admin", async () => {
    const { id, p } = await world({ admins: [admin.uid, bob.uid] }, { access: "private" });
    const r = await requestJoin(req(`/api/leagues/${id}/request`, { token: carol.token, body: { userId: dave.uid } }), p);
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ success: true });
    expect((await leagueDoc(id))?.pendingRequests).toEqual([carol.uid]);
    expect((await userDoc(carol.uid)).leagueRequests).toEqual([id]);
    expect((await userDoc(dave.uid)).leagueRequests).toEqual([]);
    const notes = (await notesFor(id)).filter((x) => x.type === "league_join_request");
    expect(notes.map((x) => x.userId).sort()).toEqual([admin.uid, bob.uid].sort());
    expect(notes[0]).toMatchObject({ fromUser: carol.uid, leagueName: `League ${id}`, message: `Carol wants to join "League ${id}"`, read: false });
  });
  it("a member cannot request their own league", async () => {
    const { id, p } = await world({}, { access: "private" });
    expect((await requestJoin(req(`/api/leagues/${id}/request`, { token: bob.token, body: {} }), p)).status).toBe(400);
  });
});

describe("leagues/[leagueId]/settings", () => {
  it("401 signed out; 403 for a member; admin changes known settings only", async () => {
    const { id, p } = await world({}, { legacyKey: 1 });
    const url = `/api/leagues/${id}/settings`;
    const s = { visibility: "hidden", access: "private", seasonSpecific: false, resetFrequency: "never" };
    expect((await settingsPut(req(url, { method: "PUT", body: { settings: s } }), p)).status).toBe(401);
    expect((await settingsPut(req(url, { method: "PUT", token: bob.token, body: { settings: s } }), p)).status).toBe(403);
    expect((await leagueDoc(id))?.settings.visibility).toBe("public");
    const r = await settingsPut(req(url, { method: "PUT", token: admin.token, body: { settings: { ...s, evil: true } } }), p);
    expect(r.status).toBe(200);
    expect((await leagueDoc(id))?.settings).toEqual({ ...s, legacyKey: 1 });
    expect((await settingsPut(req(url, { method: "PUT", token: admin.token, body: { settings: { access: "everyone" } } }), p)).status).toBe(400);
  });
});

describe("leagues/[leagueId]/transfer", () => {
  it("401 signed out; a member naming the admin as fromUserId is refused", async () => {
    const { id, p } = await world();
    const url = `/api/leagues/${id}/transfer`;
    expect((await transfer(req(url, { body: { fromUserId: admin.uid, toUserId: bob.uid } }), p)).status).toBe(401);
    expect((await transfer(req(url, { token: bob.token, body: { fromUserId: admin.uid, toUserId: bob.uid, removeOldAdmin: true } }), p)).status).toBe(403);
    expect((await leagueDoc(id))?.admins).toEqual([admin.uid]);
  });
  it("admin hands over to a member", async () => {
    const { id, p } = await world();
    const url = `/api/leagues/${id}/transfer`;
    expect((await transfer(req(url, { token: admin.token, body: { toUserId: carol.uid } }), p)).status).toBe(400); // not a member
    const r = await transfer(req(url, { token: admin.token, body: { fromUserId: carol.uid, toUserId: bob.uid, removeOldAdmin: true } }), p);
    expect(r.status).toBe(200);
    expect((await leagueDoc(id))?.admins).toEqual([bob.uid]);
    expect((await userDoc(bob.uid)).adminLeagues).toEqual([id]);
    expect((await userDoc(admin.uid)).adminLeagues).toEqual([]);
  });
});

describe("leagues/upload-icon", () => {
  const form = (leagueId: string, token?: string) => {
    const { NextRequest } = require("next/server");
    const fd = new FormData();
    fd.append("leagueId", leagueId);
    return new NextRequest(new URL("/api/leagues/upload-icon", "http://localhost:3000"), {
      method: "POST",
      headers: token ? { Authorization: `Bearer ${token}` } : {},
      body: fd,
    });
  };
  it("401 signed out; 403 for a member; an admin gets past the check (no file → 400)", async () => {
    const { id } = await world();
    expect((await uploadIcon(form(id))).status).toBe(401);
    expect((await uploadIcon(form(id, bob.token))).status).toBe(400); // no file is checked before the league
    const fd = new FormData();
    fd.append("leagueId", id);
    fd.append("icon", new Blob(["x"], { type: "image/png" }), "a.png");
    const { NextRequest } = require("next/server");
    const withFile = (token: string) =>
      new NextRequest(new URL("/api/leagues/upload-icon", "http://localhost:3000"), { method: "POST", headers: { Authorization: `Bearer ${token}` }, body: fd });
    expect((await uploadIcon(withFile(bob.token))).status).toBe(403);
    const notImage = new FormData();
    notImage.append("leagueId", id);
    notImage.append("icon", new Blob(["x"], { type: "text/plain" }), "a.txt");
    const r = await uploadIcon(new NextRequest(new URL("/api/leagues/upload-icon", "http://localhost:3000"), { method: "POST", headers: { Authorization: `Bearer ${admin.token}` }, body: notImage }));
    expect(r.status).toBe(400);
    expect((await r.json()).error).toBe("File must be an image");
  });
});
