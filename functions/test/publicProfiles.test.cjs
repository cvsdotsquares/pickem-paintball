// profiles/{uid} must never carry private fields.
const test = require('node:test');
const assert = require('node:assert');
const { publicProfile, mirrorUser } = require('../publicProfiles');

const user = {
  email: 'someone@example.com',
  stripeCustomerId: 'cus_1', stripeSubscriptionId: 'sub_1',
  subscriptionStatus: 'active', subscriptionTier: 'monthly', subscriptionCurrentPeriodEnd: 'x',
  subscriptionCancelAtPeriodEnd: false, lastPaymentDate: 'x', lastPaymentAmount: 999,
  paymentFailed: false, lastPaymentFailedDate: 'x', lastCountry: 'GB', lastCurrency: 'gbp',
  welcomedAt: 1, welcomedBy: 'agent', shareId: 'abc', leagues: ['l1'], adminLeagues: [], leagueRequests: [],
  createdAt: 'x', updatedAt: 'x',
  username: 'jg', firstName: 'James', lastName: 'G', name: 'James G', profilePicture: 'p.png',
  badges: ['b'], displayBadges: ['b'], isSubscribed: true, pickemData: { a: 1 },
  world_cup_2026Rank: 3, world_cup_2026PTS: 120, world_cup_2026MVP: 'x', world_cup_2026MVPPTS: 30,
  pickems: { world_cup_2026: ['1', '2'], world_cup_2026_captain: '1', world_cup_2026_draft: ['9'], world_cup_2026_draft_captain: '9' },
};

test('copies public fields and per-event results', () => {
  const p = publicProfile(user);
  for (const f of ['username', 'firstName', 'lastName', 'name', 'profilePicture', 'badges', 'displayBadges', 'isSubscribed', 'pickemData',
    'world_cup_2026Rank', 'world_cup_2026PTS', 'world_cup_2026MVP', 'world_cup_2026MVPPTS']) {
    assert.deepStrictEqual(p[f], user[f], f);
  }
  assert.deepStrictEqual(p.pickems, { world_cup_2026: ['1', '2'], world_cup_2026_captain: '1' });
});

test('never copies private fields or drafts', () => {
  const p = publicProfile(user);
  for (const f of ['email', 'stripeCustomerId', 'stripeSubscriptionId', 'subscriptionStatus', 'subscriptionTier',
    'subscriptionCurrentPeriodEnd', 'subscriptionCancelAtPeriodEnd', 'lastPaymentDate', 'lastPaymentAmount', 'paymentFailed',
    'lastPaymentFailedDate', 'lastCountry', 'lastCurrency', 'welcomedAt', 'welcomedBy', 'shareId', 'leagues', 'adminLeagues',
    'leagueRequests', 'createdAt', 'updatedAt']) {
    assert.ok(!(f in p), `${f} leaked`);
  }
  assert.ok(!('world_cup_2026_draft' in p.pickems));
});

test('mirrorUser writes, and deletes with the user', async () => {
  const calls = [];
  const db = { doc: (path) => ({ set: async (d) => calls.push(['set', path, d]), delete: async () => calls.push(['delete', path]) }) };
  await mirrorUser(db, 'u1', { username: 'a', email: 'x@y.z' });
  await mirrorUser(db, 'u1', null);
  assert.deepStrictEqual(calls, [['set', 'profiles/u1', { username: 'a' }], ['delete', 'profiles/u1']]);
});
