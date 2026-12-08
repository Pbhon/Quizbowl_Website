import { createHash } from "node:crypto";
import { stableNoteId } from "@/lib/anki-export";
import { savedIdentifiers } from "@/lib/decks";
import { exportDeck } from "@/lib/server/decks";
import {
  authenticatePractice,
  PracticeError,
} from "@/lib/server/practice-persistence";

export const runtime = "nodejs";
const headers = { "Cache-Control": "private, no-store", Vary: "Authorization" };

export async function POST(request: Request) {
  try {
    const { db, uid } = (await authenticatePractice(request))!;
    const text = await request.text();
    if (text.length > 60_000)
      throw new PracticeError("Review batch too large.", 413);
    const body = JSON.parse(text);
    if (
      !body ||
      Object.keys(body).some(
        (key) => !["deckId", "sharedId", "reviews"].includes(key),
      ) ||
      (body.deckId === undefined) === (body.sharedId === undefined) ||
      !Array.isArray(body.reviews) ||
      body.reviews.length < 1 ||
      body.reviews.length > 160
    )
      throw new PracticeError("Choose a deck and a valid review batch.", 400);
    const now = Date.now();
    const days = Number(process.env.DATA_RETENTION_DAYS);
    const earliest = days >= 30 ? now - days * 86400_000 : Date.UTC(2006, 0, 1);
    const reviewed = new Map<string, { noteId: string; reviewedAt: number }>();
    for (const item of body.reviews) {
      if (
        !item ||
        typeof item.noteId !== "string" ||
        !/^qb1-[a-f0-9]{64}$/.test(item.noteId) ||
        !Number.isSafeInteger(item.reviewedAt) ||
        item.reviewedAt > now
      )
        throw new PracticeError(
          "The file contains an invalid Anki review.",
          400,
        );
      if (item.reviewedAt >= earliest)
        reviewed.set(`${item.noteId}:${item.reviewedAt}`, item);
    }
    const { deck, key } = await exportDeck(db, uid, body.deckId, body.sharedId);
    const cards = new Map<string, string>();
    for (const card of deck.cards) {
      cards.set(stableNoteId(card), card.id);
      for (const clue of savedIdentifiers(
        card.identifiers,
        card.originalQuestion,
      ))
        cards.set(stableNoteId(card, clue), card.id);
    }
    const matched = [...reviewed].flatMap(([identity, item]) => {
      const cardId = cards.get(item.noteId);
      if (!cardId) return [];
      const id = createHash("sha256").update(identity).digest("hex");
      return [
        { ref: db.doc(`users/${uid}/studyReviews/anki-${id}`), cardId, item },
      ];
    });
    const imported = matched.length
      ? await db.runTransaction(async (tx) => {
          const snapshots = await tx.getAll(...matched.map(({ ref }) => ref));
          let count = 0;
          matched.forEach(({ ref, cardId, item }, index) => {
            if (snapshots[index].exists) return;
            tx.create(ref, {
              deckPath: key,
              cardId,
              completedAt: new Date(item.reviewedAt),
              source: "anki",
            });
            count++;
          });
          return count;
        })
      : 0;
    return Response.json({ imported, matched: matched.length }, { headers });
  } catch (error) {
    const expected = error instanceof PracticeError;
    return Response.json(
      {
        error: expected
          ? error.message
          : error instanceof SyntaxError
            ? "Choose a valid review file."
            : "Anki reviews could not be imported. Please retry.",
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
}
