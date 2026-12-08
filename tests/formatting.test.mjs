import assert from "node:assert/strict";
import test from "node:test";
import { loadBackend } from "./helpers/backend.mjs";

class PracticeError extends Error {
  constructor(message, status) {
    super(message);
    this.status = status;
  }
}

test("restoration adds matching original formatting without replacing personal edits", async () => {
  const id = "000000000000000000000001";
  const question = {
    id,
    type: "tossup",
    leadin: "",
    parts: ["Read the book."],
    answerLines: ["a book"],
    answers: ["a book"],
  };
  const card = {
    originalQuestion: question,
    question: { ...question, parts: ["My edited front."] },
    notes: "Private note",
  };
  const document = (path) => ({
    path,
    collection: (name) => ({ doc: (id) => document(`${path}/${name}/${id}`) }),
  });
  const path = "users/owner/decks/deck/questions/card";
  const writes = [];
  const db = {
    doc: document,
    runTransaction: (fn) =>
      fn({
        getAll: async () => [
          { exists: true, data: () => ({}) },
          { exists: true, data: () => card },
        ],
        update: (ref, data) => writes.push({ path: ref.path, data }),
      }),
  };
  let source = "Read the book.";
  const { POST } = loadBackend("src/app/api/decks/formatting/route.ts", {
    "@/lib/firebase/admin": {
      getFirebaseAdmin: () => ({
        auth: { getUser: async () => ({ emailVerified: true }) },
      }),
    },
    "@/lib/server/practice-persistence": {
      authenticatePractice: async () => ({ db, uid: "owner" }),
      PracticeError,
    },
    "@/lib/server/deck-permissions": { requireDeckEditor: async () => {} },
    "@/lib/server/history": { documentId: (value) => value },
    "@/lib/server/qbreader": {
      qbreader: async (type, params) => {
        assert.equal(type, "tossup");
        assert.equal(params.get("_id"), id);
        return {
          tossup: {
            _id: id,
            question: "Read the <i>book</i>.",
            question_sanitized: source,
            answer: "a book",
          },
        };
      },
    },
  });
  const request = () =>
    new Request("http://localhost/api/decks/formatting", {
      method: "POST",
      body: JSON.stringify({ deckId: "deck", cardId: "card" }),
    });
  const matched = await POST(request());
  assert.equal(matched.status, 200);
  assert.equal(writes[0].path, path);
  assert.equal(
    writes[0].data.originalQuestion.formattedParts[0],
    "Read the <i>book</i>.",
  );
  assert.deepEqual(Object.keys(writes[0].data), ["originalQuestion"]);
  source = "The upstream question has changed.";
  const changed = await POST(request());
  assert.equal(changed.status, 409);
  assert.equal(writes.length, 1);
});
