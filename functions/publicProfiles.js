// profiles/{uid}: the PUBLIC copy of users/{uid}.
//
// users/{uid} holds private details (email, Stripe ids, payment dates and amounts), so once the
// rules make it owner-only, every page that shows OTHER players (leaderboard, league admin,
// share cards, the /t/ share page, username checks) reads profiles/{uid} instead.
// A trigger on users/{uid} rewrites the copy on every change; nothing else writes it.
//
// Only fields on this list are copied. Add a field here before a page shows it for other players.
// SECURITY_HARDENING.md, stage 3.

const PUBLIC_FIELDS = [
  'username',
  'name',
  'firstName',
  'lastName',
  'displayName',
  'profilePicture',
  'photoURL',
  'badges',
  'displayBadges',
  'isSubscribed',
  'pickemData',
];

// Per-event results the leaderboard shows: <eventId>Rank, PTS, MVP, MVPPTS.
const EVENT_RESULT = /^[a-z0-9_]+(Rank|PTS|MVP|MVPPTS)$/;

// Unsaved drafts stay private (only the owner's own pick page uses them).
const isDraftKey = (k) => k.endsWith('_draft') || k.endsWith('_draft_captain');

function publicProfile(user) {
  const out = {};
  if (!user || typeof user !== 'object') return out;
  for (const f of PUBLIC_FIELDS) {
    if (user[f] !== undefined) out[f] = user[f];
  }
  for (const [k, v] of Object.entries(user)) {
    if (EVENT_RESULT.test(k)) out[k] = v;
  }
  if (user.pickems && typeof user.pickems === 'object') {
    const pickems = {};
    for (const [k, v] of Object.entries(user.pickems)) {
      if (!isDraftKey(k)) pickems[k] = v;
    }
    out.pickems = pickems;
  }
  return out;
}

/** Trigger body: copy users/{uid} to profiles/{uid}, or delete the copy with the user. */
async function mirrorUser(db, userId, after) {
  const ref = db.doc(`profiles/${userId}`);
  if (!after) {
    await ref.delete();
    return 'deleted';
  }
  await ref.set(publicProfile(after));
  return 'written';
}

module.exports = { publicProfile, mirrorUser, PUBLIC_FIELDS };
