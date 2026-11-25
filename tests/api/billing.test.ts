// Billing routes act only for the signed-in owner (SECURITY_HARDENING.md §1b).
import { clearFirestore, db, params, req, signUp } from "./helpers";
import { GET as subscription } from "@/src/app/api/users/[userId]/subscription/route";
import { POST as portal } from "@/src/app/api/stripe/customer-portal/route";
import { POST as cancel } from "@/src/app/api/stripe/cancel-subscription/route";
import { GET as history } from "@/src/app/api/stripe/billing-history/route";

let alice: { uid: string; token: string };
let bob: { uid: string; token: string };

beforeAll(async () => {
  await clearFirestore();
  alice = await signUp("alice");
  bob = await signUp("bob");
  await db().collection("users").doc(alice.uid).set({ isSubscribed: false });
  await db().collection("users").doc(bob.uid).set({ isSubscribed: true, stripeCustomerId: "cus_bob", stripeSubscriptionId: "sub_bob" });
});

describe("users/[userId]/subscription", () => {
  it("refuses a stranger", async () => {
    const r = await subscription(req(`/api/users/${bob.uid}/subscription`), params({ userId: bob.uid }));
    expect(r.status).toBe(401);
  });
  it("refuses another signed-in user", async () => {
    const r = await subscription(req(`/api/users/${bob.uid}/subscription`, { token: alice.token }), params({ userId: bob.uid }));
    expect(r.status).toBe(401);
  });
  it("answers the owner", async () => {
    const r = await subscription(req(`/api/users/${alice.uid}/subscription`, { token: alice.token }), params({ userId: alice.uid }));
    expect(r.status).toBe(200);
    expect((await r.json()).isSubscribed).toBe(false);
  });
});

describe("stripe routes ignore a userId in the body", () => {
  it("portal: no sign-in → 401", async () => {
    expect((await portal(req("/api/stripe/customer-portal", { body: { userId: bob.uid } }))).status).toBe(401);
  });
  it("portal: signed in as alice, asking for bob → uses alice (no customer) → 400", async () => {
    expect((await portal(req("/api/stripe/customer-portal", { token: alice.token, body: { userId: bob.uid } }))).status).toBe(400);
  });
  it("cancel: no sign-in → 401", async () => {
    expect((await cancel(req("/api/stripe/cancel-subscription", { body: { userId: bob.uid } }))).status).toBe(401);
  });
  it("cancel: alice asking for bob → uses alice (no subscription) → 400, bob untouched", async () => {
    expect((await cancel(req("/api/stripe/cancel-subscription", { token: alice.token, body: { userId: bob.uid } }))).status).toBe(400);
    expect((await db().collection("users").doc(bob.uid).get()).data()?.subscriptionCancelAtPeriodEnd).toBeUndefined();
  });
  it("billing history: no sign-in → 401, even with a customerId", async () => {
    expect((await history(req("/api/stripe/billing-history?customerId=cus_bob"))).status).toBe(401);
  });
  it("billing history: alice gets her own (empty), never bob's", async () => {
    const r = await history(req("/api/stripe/billing-history?customerId=cus_bob", { token: alice.token }));
    expect(r.status).toBe(200);
    expect((await r.json()).history).toEqual([]);
  });
});
