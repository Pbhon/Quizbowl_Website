import { randomUUID } from "node:crypto";
import type { Auth } from "firebase-admin/auth";
import {
  FieldValue,
  type Firestore,
  type Transaction,
} from "firebase-admin/firestore";
import { getFirebaseAdmin } from "@/lib/firebase/admin";
import { shareId } from "@/lib/server/deck-sharing";
import { documentId } from "@/lib/server/history";
import {
  authenticatePractice,
  PracticeError,
} from "@/lib/server/practice-persistence";
import { siteTeam } from "@/lib/server/site-team";

export const runtime = "nodejs";
export const maxDuration = 300;
const headers = { "Cache-Control": "private, no-store", Vary: "Authorization" };

async function requireAdmin(
  db: Firestore,
  tx: Transaction,
  teamId: string,
  uid: string,
  verified: boolean,
) {
  const [staff, member, deleting] = await tx.getAll(
    db.doc(`staff/${uid}`),
    db.doc(`teams/${teamId}/members/${uid}`),
    db.doc(`privacyJobs/${uid}`),
  );
  if (
    !verified ||
    staff.data()?.role !== "admin" ||
    staff.data()?.teamId !== teamId ||
    !member.exists ||
    deleting.exists
  )
    throw new PracticeError(
      "Current verified school administrator access is required.",
      403,
    );
}

async function recoverableSource(
  db: Firestore,
  auth: Auth,
  tx: Transaction,
  teamId: string,
  id: string,
) {
  const pointer = db.doc(`teams/${teamId}/sharedDecks/${id}`);
  const data = (await tx.get(pointer)).data();
  if (!data) return null;
  const ownerUid = documentId(data.ownerUid);
  const deckId = documentId(data.deckId);
  const [deck, staff, member] = await tx.getAll(
    db.doc(`users/${ownerUid}/decks/${deckId}`),
    db.doc(`staff/${ownerUid}`),
    db.doc(`teams/${teamId}/members/${ownerUid}`),
  );
  const source = deck.data();
  const role = staff.data();
  if (
    !source ||
    source.curatedBy !== ownerUid ||
    source.teamId !== teamId ||
    source.visibility !== "team" ||
    id !== (source.recoveredShareId || shareId(ownerUid, deckId))
  )
    return null;
  if (
    member.exists &&
    role?.teamId === teamId &&
    ["teacher", "admin"].includes(role.role)
  ) {
    try {
      const creator = await auth.getUser(ownerUid);
      if (creator.emailVerified && !creator.disabled) return null;
    } catch (error) {
      if ((error as { code?: string }).code !== "auth/user-not-found")
        throw error;
    }
  }
  return { deck, source, pointer };
}

function failure(error: unknown) {
  const expected = error instanceof PracticeError;
  return Response.json(
    {
      error: expected
        ? error.message
        : "Teacher deck recovery could not be completed. Please retry.",
    },
    {
      status: expected
        ? error.status
        : error instanceof SyntaxError
          ? 400
          : 503,
      headers,
    },
  );
}

export async function GET(request: Request) {
  try {
    const { uid, db } = (await authenticatePractice(request))!;
    const { auth } = getFirebaseAdmin();
    const verified = (await auth.getUser(uid)).emailVerified;
    const teamId = siteTeam().id;
    const list = await db.runTransaction(async (tx) => {
      await requireAdmin(db, tx, teamId, uid, verified);
      const shares = await tx.get(db.collection(`teams/${teamId}/sharedDecks`));
      const rows = await Promise.all(
        shares.docs.map(async ({ id }) => {
          const value = await recoverableSource(db, auth, tx, teamId, id);
          return value
            ? { id, name: String(value.source.name || "Teacher deck") }
            : null;
        }),
      );
      return rows.filter((row) => row !== null);
    });
    return Response.json({ decks: list }, { headers });
  } catch (error) {
    return failure(error);
  }
}

export async function POST(request: Request) {
  try {
    const { uid, db } = (await authenticatePractice(request))!;
    const text = await request.text();
    if (text.length > 1024) throw new PracticeError("Request too large.", 413);
    const id = documentId(JSON.parse(text)?.recoveryId);
    if (!/^[a-f0-9]{64}$/.test(id))
      throw new PracticeError("Select a shared teacher deck.", 400);
    const auth = getFirebaseAdmin().auth;
    const verified = (await auth.getUser(uid)).emailVerified;
    const teamId = siteTeam().id;
    const lease = randomUUID();
    // A distinct destination keeps the original deck intact during the copy.
    const target = db.collection(`users/${uid}/decks`).doc();
    const claim = db.doc(`teams/${teamId}/deckRecovery/${id}`);
    const original = await db.runTransaction(async (tx) => {
      await requireAdmin(db, tx, teamId, uid, verified);
      const source = await recoverableSource(db, auth, tx, teamId, id);
      const previous = (await tx.get(claim)).data();
      if (!source)
        throw new PracticeError(
          "This shared teacher deck is no longer eligible for recovery.",
          409,
        );
      if (previous && previous.until > Date.now())
        throw new PracticeError("Recovery is already in progress.", 409);
      tx.set(claim, {
        lease,
        until: Date.now() + 6 * 60_000,
        targetPath: target.path,
      });
      tx.create(target, {
        handoffPending: true,
        createdAt: FieldValue.serverTimestamp(),
      });
      return {
        ...source,
        previousPath: previous?.targetPath as string | undefined,
      };
    });
    let committed = false;
    try {
      if (original.previousPath)
        await db.recursiveDelete(db.doc(original.previousPath));
      const cards = await original.deck.ref.collection("questions").get();
      const writer = db.bulkWriter();
      const copies = Promise.all(
        cards.docs.map((card) =>
          writer.set(target.collection("questions").doc(card.id), card.data()),
        ),
      );
      await Promise.all([writer.close(), copies]);
      const stillVerified = (await auth.getUser(uid)).emailVerified;
      await db.runTransaction(async (tx) => {
        await requireAdmin(db, tx, teamId, uid, stillVerified);
        const current = await recoverableSource(db, auth, tx, teamId, id);
        const activeClaim = (await tx.get(claim)).data();
        if (
          !current ||
          !activeClaim ||
          activeClaim.lease !== lease ||
          !current.deck.updateTime?.isEqual(original.deck.updateTime!)
        )
          throw new PracticeError(
            "The original deck changed during recovery. Please retry.",
            409,
          );
        tx.set(target, {
          ...current.source,
          curatedBy: uid,
          recoveredShareId: id,
          updatedAt: FieldValue.serverTimestamp(),
        });
        tx.update(current.deck.ref, {
          visibility: "private",
          teamId: null,
          updatedAt: FieldValue.serverTimestamp(),
        });
        tx.set(current.pointer, { ownerUid: uid, deckId: target.id });
        tx.delete(claim);
      });
      committed = true;
    } finally {
      if (!committed) {
        // Recover only an unpublished target. A successful commit can be ambiguous after a network failure.
        const state = (await target.get()).data();
        if (state?.handoffPending) {
          await db.recursiveDelete(target);
          await db.runTransaction(async (tx) => {
            if ((await tx.get(claim)).data()?.lease === lease) tx.delete(claim);
          });
        }
      }
    }
    return Response.json({ deckId: target.id }, { headers });
  } catch (error) {
    return failure(error);
  }
}
