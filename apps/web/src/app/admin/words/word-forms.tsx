"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { addForbiddenWordAction, testUsernameAction } from "../actions";

export function AddWordForm() {
  const [word, setWord] = useState("");
  const [pending, startTransition] = useTransition();
  return (
    <form
      className="flex gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        startTransition(async () => {
          const result = await addForbiddenWordAction(word);
          if (!result.ok) return void toast.error(result.message);
          toast.success(result.message);
          setWord("");
        });
      }}
    >
      <input
        value={word}
        onChange={(e) => setWord(e.target.value)}
        placeholder="Mot à interdire"
        aria-label="Mot à interdire"
        maxLength={40}
        className="h-9 flex-1 rounded-md border bg-background px-3 text-sm"
      />
      <Button type="submit" disabled={pending || !word.trim()}>
        Ajouter
      </Button>
    </form>
  );
}

export function TestUsernameForm() {
  const [username, setUsername] = useState("");
  const [result, setResult] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  return (
    <form
      className="flex flex-col gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        startTransition(async () => {
          const found = await testUsernameAction(username);
          setResult(found ? `Refusé : contient « ${found} ».` : "Accepté.");
        });
      }}
    >
      <div className="flex gap-2">
        <input
          value={username}
          onChange={(e) => {
            setUsername(e.target.value);
            setResult(null);
          }}
          placeholder="Pseudo à tester"
          aria-label="Pseudo à tester"
          maxLength={40}
          className="h-9 flex-1 rounded-md border bg-background px-3 text-sm"
        />
        <Button type="submit" variant="outline" disabled={pending || !username.trim()}>
          Tester
        </Button>
      </div>
      {result && (
        <p role="status" className={result.startsWith("Refusé") ? "text-sm text-destructive" : "text-sm text-primary"}>
          {result}
        </p>
      )}
    </form>
  );
}
