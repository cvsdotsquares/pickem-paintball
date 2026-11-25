// The Stripe webhook keeps subscribers' access in sync. It now writes with the admin SDK,
// so it keeps working once the users rules are owner-only. Stripe itself is faked here.
import { db } from "./helpers";

const subs: Record<string, any> = {};
jest.mock("stripe", () => {
  class FakeStripe {
    webhooks = {
      constructEvent: (body: string, sig: string) => {
        if (sig !== "good-signature") throw new Error("bad signature");
        return JSON.parse(body);
      },
    };
    subscriptions = { retrieve: async (id: string) => subs[id] };
  }
  return { __esModule: true, default: FakeStripe };
});

import { POST as webhook } from "@/src/app/api/stripe/webhook/route";
import { POST as webhookAlias } from "@/src/app/api/webhooks/stripe/route";
import { NextRequest } from "next/server";

const send = (event: unknown, sig = "good-signature", handler = webhook) =>
  handler(
    new NextRequest("http://localhost:3000/api/stripe/webhook", {
      method: "POST",
      headers: { "stripe-signature": sig },
      body: JSON.stringify(event),
    }),
  );

const tag = `wh${Date.now()}`;
const uid = `${tag}_user`;
const price = { id: "price_x", recurring: { interval: "month", interval_count: 1 }, product: { name: "Monthly Pro" }, nickname: null };
const sub = (status: string) => ({
  id: `sub_${tag}`,
  status,
  customer: `cus_${tag}`,
  cancel_at_period_end: false,
  metadata: {},
  items: { data: [{ price, current_period_end: 1893456000 }] },
});

beforeAll(async () => {
  await db().collection("users").doc(uid).set({ username: "webhook-tester", isSubscribed: false });
});

it("refuses a bad signature and changes nothing", async () => {
  subs[`sub_${tag}`] = sub("active");
  const r = await send({ type: "customer.subscription.updated", data: { object: { id: `sub_${tag}` } } }, "forged");
  expect(r.status).toBe(400);
  expect((await db().collection("users").doc(uid).get()).data()?.isSubscribed).toBe(false);
});

it("checkout completed → user subscribed + a 'paid' funnel row", async () => {
  subs[`sub_${tag}`] = sub("active");
  const r = await send({
    type: "checkout.session.completed",
    data: { object: { metadata: { userId: uid, subscribeReason: "test" }, subscription: `sub_${tag}`, currency: "gbp", amount_total: 999 } },
  });
  expect(r.status).toBe(200);
  const u = (await db().collection("users").doc(uid).get()).data()!;
  expect(u.isSubscribed).toBe(true);
  expect(u.subscriptionStatus).toBe("active");
  expect(u.stripeCustomerId).toBe(`cus_${tag}`);
  expect(u.stripeSubscriptionId).toBe(`sub_${tag}`);
  const rows = await db().collection("subscribeEvents").where("uid", "==", uid).get();
  expect(rows.docs.map((d) => d.data().step)).toEqual(["paid"]);
});

it("payment failed, then succeeded → flags follow (found by subscription id)", async () => {
  await send({ type: "invoice.payment_failed", data: { object: { customer: `cus_${tag}`, created: 1764000000, subscription: `sub_${tag}` } } });
  expect((await db().collection("users").doc(uid).get()).data()?.paymentFailed).toBe(true);
  await send({ type: "invoice.payment_succeeded", data: { object: { customer: `cus_${tag}`, created: 1764000100, amount_paid: 999, subscription: `sub_${tag}` } } });
  const u = (await db().collection("users").doc(uid).get()).data()!;
  expect(u.paymentFailed).toBe(false);
  expect(u.lastPaymentAmount).toBe(999);
});

it("subscription cancelled (via the second webhook URL) → access removed", async () => {
  subs[`sub_${tag}`] = sub("canceled");
  const r = await send({ type: "customer.subscription.deleted", data: { object: { id: `sub_${tag}` } } }, "good-signature", webhookAlias);
  expect(r.status).toBe(200);
  const u = (await db().collection("users").doc(uid).get()).data()!;
  expect(u.isSubscribed).toBe(false);
  expect(u.subscriptionStatus).toBe("canceled");
});
