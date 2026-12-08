import "server-only";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import type { Firestore } from "firebase-admin/firestore";
import { siteTeam } from "./site-team";
import { PracticeError } from "./practice-persistence";

const secretRef = (db: Firestore, uid: string) =>
  db.doc(`users/${uid}/calendarSubscriptions/feed`);
const digest = (token: string) => createHash("sha256").update(token).digest();

export async function changeCalendarSubscription(
  db: Firestore,
  uid: string,
  action: unknown,
) {
  const ref = secretRef(db, uid);
  if (action === "revoke") {
    await ref.delete();
    return { revoked: true };
  }
  if (action !== "issue")
    throw new PracticeError("Unknown subscription action.", 400);
  const token = randomBytes(32).toString("base64url");
  const teamId = siteTeam().id;
  await db.runTransaction(async (tx) => {
    const [member, deleting] = await tx.getAll(
      db.doc(`teams/${teamId}/members/${uid}`),
      db.doc(`privacyJobs/${uid}`),
    );
    if (!member.exists || deleting.exists)
      throw new PracticeError("School membership required.", 403);
    tx.set(ref, { teamId, digest: digest(token).toString("hex") });
  });
  return {
    path: `/calendar/team.ics?${new URLSearchParams({ account: uid, key: token })}`,
  };
}

export async function subscribedCalendarAccount(db: Firestore, url: URL) {
  const uid = url.searchParams.get("account") || "";
  const token = url.searchParams.get("key") || "";
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(uid) || !/^[A-Za-z0-9_-]{43}$/.test(token))
    return null;
  const [record, deletion] = await db.getAll(
    secretRef(db, uid),
    db.doc(`privacyJobs/${uid}`),
  );
  const saved = record.data();
  if (
    deletion.exists ||
    saved?.teamId !== siteTeam().id ||
    !/^[a-f0-9]{64}$/.test(saved.digest) ||
    !timingSafeEqual(digest(token), Buffer.from(saved.digest, "hex"))
  )
    return null;
  return uid;
}
