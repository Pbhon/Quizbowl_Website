"use client";

import { useId, useState } from "react";
import type { User } from "firebase/auth";
import type { StudyDeck } from "@/lib/decks";
import { FormField, Notice } from "./form-field";
import { Button } from "./ui/button";
import { Input } from "./ui/input";

export function AnkiReviewImport({
  deck,
  user,
}: {
  deck: StudyDeck;
  user: User;
}) {
  const id = useId();
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  async function upload(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const file = new FormData(form).get("reviews");
    if (!(file instanceof File) || !file.size || busy) return;
    setBusy(true);
    setStatus("");
    setError("");
    let imported = 0;
    let matched = 0;
    try {
      if (file.size > 16 * 1024 * 1024)
        throw new Error(
          "Use the script’s --since option to make a smaller review file.",
        );
      const data = JSON.parse(await file.text());
      if (
        data?.format !== "quizbowl-anki-reviews-v1" ||
        !Array.isArray(data.reviews)
      )
        throw new Error(
          "Choose a QuizBowl review file made with the export script.",
        );
      const selector = deck.sharedId
        ? { sharedId: deck.sharedId }
        : { deckId: deck.id };
      for (let start = 0; start < data.reviews.length; start += 160) {
        const response = await fetch("/api/decks/reviews/anki", {
          method: "POST",
          headers: {
            Authorization: `Bearer ${await user.getIdToken()}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            ...selector,
            reviews: data.reviews.slice(start, start + 160),
          }),
        });
        const result = await response.json();
        if (!response.ok) throw new Error(result.error);
        imported += result.imported;
        matched += result.matched;
      }
      setStatus(
        matched
          ? `Imported ${imported} new Anki reviews for this deck.`
          : "No eligible reviews matched this deck.",
      );
      form.reset();
    } catch (failure) {
      const detail =
        failure instanceof SyntaxError
          ? "Choose a valid JSON review file."
          : failure instanceof Error
            ? failure.message
            : "Please retry.";
      setError(
        imported
          ? `${detail} ${imported} reviews were saved. You can retry the same file.`
          : detail,
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <details className="rounded-lg border p-4">
      <summary className="cursor-pointer font-medium">
        Import Anki reviews
      </summary>
      <form className="mt-4 space-y-3" onSubmit={(event) => void upload(event)}>
        <p className="text-sm text-muted-foreground">
          <a
            className="text-primary underline"
            href="/tools/export-anki-reviews.py"
            download
          >
            Download the review export script
          </a>
          . Run it with Python 3.11 or newer using your Anki collection file and
          a new output file.
        </p>
        <code className="block overflow-x-auto text-xs">
          python export-anki-reviews.py collection.anki2 reviews.json
        </code>
        <FormField id={id} label="Anki review file">
          <Input
            id={id}
            type="file"
            name="reviews"
            accept=".json,application/json"
            required
            disabled={busy}
          />
        </FormField>
        <Button variant="outline" type="submit" disabled={busy}>
          {busy ? "Importing…" : "Import matching reviews"}
        </Button>
        {status && <Notice>{status}</Notice>}
        {error && <Notice error>{error}</Notice>}
      </form>
    </details>
  );
}
