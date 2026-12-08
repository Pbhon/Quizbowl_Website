import "server-only";
import type { DocumentReference, Firestore } from "firebase-admin/firestore";
import { FieldValue } from "firebase-admin/firestore";
import { PracticeError } from "./practice-persistence";

export function requireRecentAuthentication(
  authTime: number,
  now = Date.now(),
) {
  if (
    !Number.isFinite(authTime) ||
    authTime <= 0 ||
    now / 1000 - authTime > 300 ||
    authTime > now / 1000 + 60
  )
    throw new PracticeError(
      "Sign in again before downloading data or requesting deletion.",
      401,
    );
}
/** Only authenticated-owner references can enter this traversal. No caller paths. */
export async function* accountRecords(db: Firestore, uid: string) {
  async function* visit(
    refs: DocumentReference[],
  ): AsyncGenerator<{ path: string; data: unknown }> {
    const batchSize = 24;
    for (let start = 0; start < refs.length; start += batchSize) {
      const batch = refs.slice(start, start + batchSize);
      const snapshots = await db.getAll(...batch);
      for (const snapshot of snapshots)
        if (snapshot.exists)
          yield { path: snapshot.ref.path, data: snapshot.data() };
      const childCollections = await Promise.all(
        batch.map((ref) => ref.listCollections()),
      );
      // listDocuments includes missing parents with surviving children.
      for (const collection of childCollections.flat())
        yield* visit(await collection.listDocuments());
    }
  }
  yield* visit(
    ["users", "staff", "memberships", "privacyJobs"].map((collection) =>
      db.doc(`${collection}/${uid}`),
    ),
  );
  for (const team of await db.collection("teams").listDocuments()) {
    const [assignments, events] = await Promise.all([
      team.collection("assignments").listDocuments(),
      team.collection("events").listDocuments(),
    ]);
    yield* visit([
      team.collection("members").doc(uid),
      ...assignments.map((assignment) =>
        assignment.collection("progress").doc(uid),
      ),
      ...events.map((event) => event.collection("rsvps").doc(uid)),
    ]);
  }
}
export async function requestAccountDeletion(db: Firestore, uid: string) {
  const ref = db.doc(`privacyJobs/${uid}`);
  return db.runTransaction(async (tx) => {
    const snapshot = await tx.get(ref);
    if (snapshot.exists) return { status: snapshot.data()!.status };
    tx.create(ref, {
      status: "requested",
      requestedAt: FieldValue.serverTimestamp(),
    });
    return { status: "requested" };
  });
}
