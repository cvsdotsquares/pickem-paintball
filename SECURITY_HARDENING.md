# Security Hardening — locking down the database

**Status (25 Nov 2026): Stages 2 and 3 built and tested on branch `security-lockdown`. Not live yet:
release in the order under "Release plan (Nov 2026)" below.** Stage 1 live since 22 Aug 2026.

---

## Release plan (Nov 2026)

What the branch does: every server route uses the admin connection (`src/lib/firebaseAdmin.ts`) and
takes the caller from their sign-in token; `users/{uid}` becomes owner-only, and pages that show other
players read `profiles/{uid}`, a public copy kept by the `mirrorPublicProfile` Cloud Function
(`functions/publicProfiles.js`). Tests: `npm run test:api` (routes on the emulators), `npm run test:rules`,
`cd functions && npm test`.

Order matters: each step works with what's live before it, so the site never breaks in between.

1. **New service-account key (James, ~20 min).** Firebase → Service accounts → Generate new private key.
   Put `FIREBASE_CLIENT_EMAIL` + `FIREBASE_PRIVATE_KEY` in Vercel for **Production, Preview and
   Development** (Preview has none today, so preview builds can't use the admin connection), and in the
   Live Event Apps Script's Script Properties. Keep the old key until step 7. Same sitting: roll
   `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `API_SECRET_KEY` (+ Firebase Functions secret),
   `REVALIDATE_SECRET`, saved as **Secret** in Vercel.
2. **Preview test on real data.** Push `security-lockdown`, open the Vercel preview, sign in as James:
   picks, leaderboard, leagues, share card, Manage subscription.
3. **Cloud Function + backfill (before the site goes live).** Deploy `mirrorPublicProfile` and the
   Firestore indexes (`firebase deploy --only functions:mirrorPublicProfile,firestore:indexes`), then
   `node scripts/backfill-public-profiles.mjs --apply` and `--check` (gcloud login).
4. **Site live.** Merge the PR into `main` (Vercel deploys). Old rules are still on, so nothing that
   reads `users` breaks.
5. **Hub first.** `generator/finals/countdown.py` reads with the gcloud login (pushed to the mini).
6. **Rules live.** `firebase deploy --only firestore:rules`. Check: a signed-out read of `users/<uid>`
   is refused; the site, Email agent sync and a Live Event upload still work.
   Undo = redeploy the previous `firestore.rules` (takes effect in about a minute).
7. **After a day:** delete the old service-account key.

Not affected: Cloud Functions (built-in credentials), every agent and the Email sync (gcloud login, which
skips rules), the broadcast overlay (bucket JSON), Apps Script (service-account key — step 1 updates it).
When `career-update` next catches up with `main`, keep `profiles` in `src/lib/playerCareer.ts`
(`fetchOwnership`).

---

## The problem, in plain terms

Your website talks to the database using a key that ships inside the web page —
`NEXT_PUBLIC_FIREBASE_API_KEY`. That's normal and unavoidable: every Firebase app works
this way, and the key can't be hidden because the browser needs it.

The key identifies the project. It doesn't grant permission. Permission comes entirely
from the **security rules**. And until 22 August those rules said:

```
allow read, write: if true;     // i.e. anyone, anything
```

So anyone on the internet could read and write the whole database without logging in,
without using the website at all. Demonstrated with a single `curl` command that
returned a real user's email address and name.

**What was exposed:**

- 1,600 users' `email`, `firstName`, `lastName`, `stripeCustomerId`, `subscriptionTier`
- Anyone could set their own `isSubscribed: true` — the paywall was not enforced
- Anyone could rewrite their `{eventId}PTS` / `{eventId}Rank` — leaderboard positions
- Anyone could edit *another* user's picks, after lock
- Anyone could change player `Confirmed Kills`

Given European players and likely EU/UK users, the exposed personal data is a GDPR
matter, not just a hardening task.

---

## The two "doors"

| | How it works | Who uses it |
|---|---|---|
| **Door 1** — public API key | No credentials. Controlled only by security rules. | The website, and ~22 server routes |
| **Door 2** — admin credentials | A private key proving "this is our server". Bypasses rules entirely. | 3 server routes (currently failing — see below) |

The Google Sheets stats pipeline uses its own service-account credentials stored inside
Apps Script. It was always on Door 2 and is unaffected by any of this.

---

## Stage 1 — DONE (22 Aug 2026)

Deployed `firestore.rules` making all game data **read-only** to the public. Verified by
probing the REST API directly: reads return 200, every anonymous write returns 403.

Locked read-only: `events`, `events/{id}/players`, `leaderboards`, `long_data`,
`players/**`, `cmsPages`, `stats`. `uploads` is fully sealed. Everything not explicitly
named is denied by default.

Safe because **not one client or server route writes to any of them** — they're written
only by Cloud Functions and Apps Script, which bypass rules. Verified before deploying.

Still open (and still exposed): `users`, `leagues`, `notifications`, `shareCards`.

---

## Next time: start here

### Step 1 — download the credentials

1. Go to [Firebase → Service accounts](https://console.firebase.google.com/project/fantasy-paintball/settings/serviceaccounts/adminsdk)
2. Scroll down, click **Generate new private key**, then **Generate key**
3. A `.json` file downloads — leave it in Downloads, don't open it

### Step 2 — put them on your laptop

Claude reads the two values out of the file and adds them to `.env.local`:

```
FIREBASE_CLIENT_EMAIL=firebase-adminsdk-…@fantasy-paintball.iam.gserviceaccount.com
FIREBASE_PRIVATE_KEY="-----BEGIN PRIVATE KEY-----\n…\n-----END PRIVATE KEY-----\n"
```

The private key must have newlines written as literal `\n` and be wrapped in quotes —
the code does `.replace(/\\n/g, "\n")`. Get it wrong and it fails **silently**.

### Step 3 — put them on Vercel

Vercel → project → Settings → Environment Variables → add the same two.
(Your laptop file is only for testing. The live site reads Vercel's copy.)

⚠️ Note: **`FIREBASE_PRIVATE_KEY` and `FIREBASE_CLIENT_EMAIL` are on neither the Project
nor the Shared tab today** — confirmed 22 Aug. They must be created, not found.

---

## Stage 2 — convert the server routes to Door 2

**17 routes write to Firestore using the client SDK. They need converting to
`firebase-admin`.** 8 further routes only read and can stay as they are.

(17 as of 16 Sep 2026: `share/track` was added after this count was taken. The table
below still reflects the original 16 — the new route adds ~75 lines and none of the
`FieldValue` conversions.)

| | |
|---|---|
| Total size | ~1,204 lines |
| `arrayUnion` / `arrayRemove` → `FieldValue.*` | 34 |
| `serverTimestamp()` → `FieldValue.serverTimestamp()` | 4 |
| `increment()` → `FieldValue.increment()` | 2 |

**The one hazard that fails silently — Timestamp shape:**

```
client SDK  ->  { "seconds": …, "nanoseconds": … }
admin SDK   ->  { "_seconds": …, "_nanoseconds": … }
```

9 of the 16 routes return raw `.data()` as JSON, and `leagues` carries `createdAt` +
`inviteCodeExpiry`, `notifications` carries `createdAt`. **Fix: normalise timestamps to
ISO strings at each response boundary.** (The one place doing timestamp maths on a
response — `leagues/search/route.ts:43` — is a read-only route we're not converting.)

**Order to do it in, least risky first:**
1. Leagues (10 routes)
2. Notifications + share link + share track (3)
3. Stripe: webhook, sync-subscription, cancel-subscription (3) — slowest, most care
4. `user/create-pickem-data` (1)

**Do first:** write a shared `src/lib/firebaseAdmin.ts`. All three existing admin routes
duplicate the same 20-line init block; a shared helper makes each conversion a one-line
import.

**Testing reality:** there is no automated coverage — one Playwright visual spec, no API
tests. Every converted route must be exercised by hand before shipping.

**`share/track` is the easy one to go first.** It writes a single `addDoc` with no
arrays, no timestamps and no response body worth normalising, and nothing client-side
reads `shareEvents` back — so converting it lets that rule go straight to
`read, write: if false` rather than the `allow create: if true` it carries today.
Until then, share counts can be forged by anyone holding a shareId.

---

## Stage 3 — lock the remaining collections

Target: `users`, `leagues`, `notifications`, `shareCards` require authentication, and
server-owned fields (`{event}PTS`, `{event}Rank`, `badges`, `isSubscribed`,
`subscription*`, `stripe*`) become non-writable by clients.

**Design decision to make first.** Firestore rules are all-or-nothing per document —
you cannot hide just the `email` field. But the leaderboard and the username-uniqueness
check both read the whole `users` collection. Two options:

- **(Recommended)** Move PII — `email`, `firstName`, `lastName`, `stripeCustomerId`,
  `stripeSubscriptionId` — into a `users/{uid}/private/` subcollection that rules deny
  outright. The main user doc stays readable, so nothing needs rewriting.
- Or repoint the leaderboard at `leaderboards/{eventId}` (which already holds display
  name, photo, PTS and rank) and move username checks to a `usernames/{name}` collection.

---

## Loose ends found along the way

- **Three routes are failing right now** because the admin credentials don't exist:
  `badges/calculate`, `badges/recalculate-self`, `leaderboard/users`. They return 503.
  Adding the credentials fixes them as a side effect.
- **`NEXT_PUBLIC_DEV_ALLOW_UNVERIFIED_LOGIN`** — if this is ever set to `true` outside
  local development, unverified accounts can sign in (`src/lib/firebasePublicEnv.ts:33`).
  Confirm it is not set in Vercel.
- **6 users have `isSubscribed: true` with no Stripe customer, tier or status** (42 others
  are properly subscribed and tiered `monthly`). Almost certainly accounts you comped
  manually — but worth confirming, since until 22 August anyone could have granted
  themselves exactly that with one HTTP request.
- **Three different URL variables** exist in the code — `APP_URL`, `NEXT_PUBLIC_APP_URL`,
  `NEXT_PUBLIC_URL`. Likely drift; worth consolidating.
- **`firestore.indexes.json` has one index.** Adding rules doesn't change indexes, but
  the career-dashboard work will likely need more.
