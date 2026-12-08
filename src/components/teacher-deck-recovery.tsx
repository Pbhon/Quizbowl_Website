"use client";

import { useState } from "react";
import type { User } from "firebase/auth";
import { Button } from "./ui/button";
import { Notice } from "./form-field";

type RecoveryDeck = { id: string; name: string };

export function TeacherDeckRecovery({
  user,
  refresh,
}: {
  user: User;
  refresh: () => void;
}) {
  const [decks, setDecks] = useState<RecoveryDeck[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [confirm, setConfirm] = useState<string | null>(null);
  async function request(deck?: RecoveryDeck) {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const response = await fetch("/api/decks/recover", {
        method: deck ? "POST" : "GET",
        cache: "no-store",
        headers: {
          Authorization: `Bearer ${await user.getIdToken()}`,
          ...(deck ? { "Content-Type": "application/json" } : {}),
        },
        ...(deck ? { body: JSON.stringify({ recoveryId: deck.id }) } : {}),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error);
      if (deck) {
        setDecks(
          (current) => current?.filter((row) => row.id !== deck.id) ?? null,
        );
        setConfirm(null);
        setMessage(
          `You can now edit “${deck.name}”. The school’s sharing link still works.`,
        );
        refresh();
      } else setDecks(result.decks);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Please retry.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <details className="rounded-lg border p-4">
      <summary className="cursor-pointer font-medium">
        Recover shared teacher decks
      </summary>
      <div className="mt-4 space-y-3">
        <p className="text-sm text-muted-foreground">
          Recover a shared deck when its creator has lost staff access. You will
          become the editor of the school’s shared copy.
        </p>
        <Button
          variant="outline"
          disabled={busy}
          onClick={() => void request()}
        >
          Find recoverable decks
        </Button>
        {decks?.length === 0 && <p>No shared decks need recovery.</p>}
        {decks?.map((deck) => (
          <div key={deck.id} className="flex flex-wrap items-center gap-2">
            <span>{deck.name}</span>
            {confirm === deck.id ? (
              <>
                <Button disabled={busy} onClick={() => void request(deck)}>
                  Confirm recovery
                </Button>
                <Button
                  variant="ghost"
                  disabled={busy}
                  onClick={() => setConfirm(null)}
                >
                  Cancel
                </Button>
              </>
            ) : (
              <Button
                variant="outline"
                disabled={busy}
                onClick={() => setConfirm(deck.id)}
              >
                Recover deck
              </Button>
            )}
          </div>
        ))}
        {message && <Notice>{message}</Notice>}
        {error && <Notice error>{error}</Notice>}
      </div>
    </details>
  );
}
