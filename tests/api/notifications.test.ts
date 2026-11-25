// /api/notifications: signed-in only, the sender is the token uid, and only the three types
// the browser sends, each only with the relationship it implies. Unique ids, no emulator wipe.
import { db, req, signUp } from "./helpers";
import { POST as notify } from "@/src/app/api/notifications/route";

type U = { uid: string; token: string };
let admin: U;
let member: U;
let requester: U;
let outsider: U;

const RUN = `nt${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
let n = 0;

beforeAll(async () => {
  [admin, member, requester, outsider] = await Promise.all([signUp("nadmin"), signUp("nmember"), signUp("nreq"), signUp("nout")]);
});

async function league() {
  const id = `${RUN}-${++n}`;
  await db().collection("leagues").doc(id).set({
    name: `Real ${id}`,
    admins: [admin.uid],
    members: [admin.uid, member.uid],
    memberCount: 2,
    pendingRequests: [requester.uid],
    settings: { visibility: "public", access: "private" },
    inviteCode: "ZZZZZZ",
    isActive: true,
  });
  return id;
}
const notes = async (leagueId: string) =>
  (await db().collection("notifications").where("leagueId", "==", leagueId).get()).docs.map((d) => d.data());
const send = (token: string | undefined, body: Record<string, unknown>) => notify(req("/api/notifications", { token, body }));

describe("notifications POST", () => {
  it("refuses a signed-out caller", async () => {
    const id = await league();
    const r = await send(undefined, { userId: outsider.uid, type: "league_invite", leagueId: id, message: "hi" });
    expect(r.status).toBe(401);
    expect(await notes(id)).toEqual([]);
  });

  it("league_invite: an admin may invite anyone; sender is the token uid", async () => {
    const id = await league();
    const r = await send(admin.token, { userId: outsider.uid, type: "league_invite", leagueId: id, leagueName: "Fake name", fromUser: member.uid, message: `You have been invited to join "x" league` });
    expect(r.status).toBe(200);
    const j = await r.json();
    expect(j).toMatchObject({ userId: outsider.uid, type: "league_invite", leagueId: id, leagueName: `Real ${id}`, fromUser: admin.uid, read: false });
    expect(typeof j.id).toBe("string");
    const saved = await notes(id);
    expect(saved).toHaveLength(1);
    expect(saved[0]).toMatchObject({ userId: outsider.uid, fromUser: admin.uid, leagueName: `Real ${id}`, read: false });
    expect(saved[0].createdAt).toBeDefined();
  });

  it("league_invite: a member or outsider may not invite", async () => {
    const id = await league();
    expect((await send(member.token, { userId: outsider.uid, type: "league_invite", leagueId: id, message: "x" })).status).toBe(403);
    expect((await send(outsider.token, { userId: outsider.uid, type: "league_invite", leagueId: id, message: "x" })).status).toBe(403);
    expect(await notes(id)).toEqual([]);
  });

  it("league_approved: only an admin, only to a member", async () => {
    const id = await league();
    expect((await send(admin.token, { userId: member.uid, type: "league_approved", leagueId: id, message: "ok" })).status).toBe(200);
    expect((await send(admin.token, { userId: outsider.uid, type: "league_approved", leagueId: id, message: "ok" })).status).toBe(403);
    expect((await send(member.token, { userId: member.uid, type: "league_approved", leagueId: id, message: "ok" })).status).toBe(403);
    expect((await notes(id)).map((x) => x.userId)).toEqual([member.uid]);
  });

  it("league_request: a pending requester may notify the admins (requestUserId = sender)", async () => {
    const id = await league();
    const r = await send(requester.token, { userId: admin.uid, type: "league_request", leagueId: id, requestUserId: outsider.uid, message: "Req wants in" });
    expect(r.status).toBe(200);
    expect((await notes(id))[0]).toMatchObject({ userId: admin.uid, type: "league_request", requestUserId: requester.uid, fromUser: requester.uid });
    // not to a non-admin, and not by someone with no pending request
    expect((await send(requester.token, { userId: member.uid, type: "league_request", leagueId: id, message: "x" })).status).toBe(403);
    expect((await send(outsider.token, { userId: admin.uid, type: "league_request", leagueId: id, message: "x" })).status).toBe(403);
    expect(await notes(id)).toHaveLength(1);
  });

  it("server-only and unknown types are refused; missing fields 400; unknown league 404", async () => {
    const id = await league();
    expect((await send(admin.token, { userId: member.uid, type: "league_removed", leagueId: id, message: "x" })).status).toBe(400);
    expect((await send(admin.token, { userId: member.uid, type: "player_status_changed", leagueId: id, message: "x" })).status).toBe(400);
    expect((await send(admin.token, { userId: member.uid, type: "league_invite", leagueId: id })).status).toBe(400);
    expect((await send(admin.token, { userId: member.uid, type: "league_invite", leagueId: `${RUN}-none`, message: "x" })).status).toBe(404);
    expect(await notes(id)).toEqual([]);
  });
});
