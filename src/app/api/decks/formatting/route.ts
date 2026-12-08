import { getFirebaseAdmin } from "@/lib/firebase/admin";
import type { Transaction } from "firebase-admin/firestore";
import {
  canRestoreQuestionFormatting,
  normalizeQuestion,
  type Question,
} from "@/lib/practice";
import { requireDeckEditor } from "@/lib/server/deck-permissions";
import { documentId } from "@/lib/server/history";
import {
  authenticatePractice,
  PracticeError,
} from "@/lib/server/practice-persistence";
import { qbreader } from "@/lib/server/qbreader";

export const runtime = "nodejs";
const headers = { "Cache-Control": "private, no-store", Vary: "Authorization" };

export async function POST(request: Request) {
  try {
    const { db, uid } = (await authenticatePractice(request))!;
    const body = await request.text();
    if (body.length > 1024) throw new PracticeError("Request too large.", 413);
    const selectors = JSON.parse(body);
    if (
      !selectors ||
      Object.keys(selectors).some((key) => !["deckId", "cardId"].includes(key))
    )
      throw new PracticeError("Choose a saved card.", 400);
    const deck = db.doc(`users/${uid}/decks/${documentId(selectors.deckId)}`);
    const card = deck.collection("questions").doc(documentId(selectors.cardId));
    const { auth } = getFirebaseAdmin();
    const canEdit = async (transaction: Transaction, verified: boolean) => {
      const [parent, saved] = await transaction.getAll(deck, card);
      if (!parent.exists || !saved.exists)
        throw new PracticeError("Saved card not found.", 404);
      await requireDeckEditor(db, transaction, uid, parent.data()!, verified);
      return (saved.data()!.originalQuestion ||
        saved.data()!.question) as Question;
    };
    const verified = (await auth.getUser(uid)).emailVerified;
    const stored = await db.runTransaction((transaction) =>
      canEdit(transaction, verified),
    );
    if (
      !canRestoreQuestionFormatting(stored) ||
      !["tossup", "bonus"].includes(stored.type)
    )
      throw new PracticeError(
        "No missing QBReader formatting could be restored.",
        409,
      );
    const data = await qbreader(
      stored.type,
      new URLSearchParams({ _id: stored.id }),
    );
    const raw = data[stored.type];
    const original =
      raw && typeof raw === "object"
        ? normalizeQuestion(raw as Record<string, unknown>, stored.type)
        : null;
    const stillVerified = (await auth.getUser(uid)).emailVerified;
    await db.runTransaction(async (transaction) => {
      const current = await canEdit(transaction, stillVerified);
      if (
        !original ||
        current.id !== original.id ||
        current.type !== original.type ||
        original.leadin !== current.leadin ||
        JSON.stringify(original.parts) !== JSON.stringify(current.parts) ||
        JSON.stringify(original.answerLines) !==
          JSON.stringify(current.answerLines)
      )
        throw new PracticeError(
          "The current QBReader text differs from this saved question. Its text and formatting were kept.",
          409,
        );
      const formatting = {
        ...(!current.formattedParts && original.formattedParts
          ? { formattedParts: original.formattedParts }
          : {}),
        ...(!current.formattedLeadin && original.formattedLeadin
          ? { formattedLeadin: original.formattedLeadin }
          : {}),
      };
      if (!Object.keys(formatting).length)
        throw new PracticeError(
          "There is no additional formatting for this question.",
          409,
        );
      transaction.update(card, {
        originalQuestion: { ...current, ...formatting },
      });
    });
    return Response.json({ restored: true }, { headers });
  } catch (error) {
    const validation = error instanceof PracticeError;
    return Response.json(
      {
        error: validation
          ? error.message
          : error instanceof SyntaxError
            ? "Choose a saved card."
            : "QBReader formatting could not be restored. Please retry.",
      },
      {
        status: validation
          ? error.status
          : error instanceof SyntaxError
            ? 400
            : 503,
        headers,
      },
    );
  }
}
