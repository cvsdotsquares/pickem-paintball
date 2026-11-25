/**
 * Fill profiles/{uid} (the public copy of users/{uid}) for every existing user.
 * After this, the mirrorPublicProfile Cloud Function keeps it current.
 *
 *   node scripts/backfill-public-profiles.mjs           # dry run: counts, a sample, writes nothing
 *   node scripts/backfill-public-profiles.mjs --apply   # write every profile
 *   node scripts/backfill-public-profiles.mjs --check   # every user has a profile with exactly the public fields
 *
 * Signs in as your gcloud login (gcloud auth application-default login), like the agents.
 * Field list: functions/publicProfiles.js. SECURITY_HARDENING.md, stage 3.
 */
import { createRequire } from "node:module";
import { initializeApp, applicationDefault } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
const require = createRequire(import.meta.url);
const { publicProfile } = require("../functions/publicProfiles.js");

const apply = process.argv.includes("--apply");
const check = process.argv.includes("--check");

initializeApp({ credential: applicationDefault(), projectId: "fantasy-paintball" });
const db = getFirestore();

const users = await db.collection("users").get();
console.log(`${users.size} users`);

if (check) {
  const profiles = await db.collection("profiles").get();
  const byId = new Map(profiles.docs.map((d) => [d.id, d.data()]));
  let missing = 0, differ = 0, orphan = 0;
  const stable = (o) => JSON.stringify(o, Object.keys(o).sort());
  for (const u of users.docs) {
    const p = byId.get(u.id);
    if (!p) { missing++; continue; }
    const want = publicProfile(u.data());
    if (stable(want) !== stable(p)) differ++;
    byId.delete(u.id);
  }
  orphan = byId.size;
  console.log(`profiles: ${profiles.size} · missing ${missing} · different ${differ} · without a user ${orphan}`);
  process.exit(missing || differ || orphan ? 1 : 0);
}

const sample = users.docs.find((d) => d.data().email) ?? users.docs[0];
if (sample) {
  const p = publicProfile(sample.data());
  console.log(`sample ${sample.id}: copies [${Object.keys(p).sort().join(", ")}]`);
  console.log(`  leaves out [${Object.keys(sample.data()).filter((k) => !(k in p)).sort().join(", ")}]`);
}
if (!apply) {
  console.log("Dry run: nothing written. Add --apply to write.");
  process.exit(0);
}

let written = 0;
for (let i = 0; i < users.docs.length; i += 400) {
  const batch = db.batch();
  for (const u of users.docs.slice(i, i + 400)) {
    batch.set(db.collection("profiles").doc(u.id), publicProfile(u.data()));
    written++;
  }
  await batch.commit();
  console.log(`  ${written}/${users.size}`);
}
console.log(`Done: ${written} profiles written. Run with --check to confirm.`);
