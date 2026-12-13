"use client";

import { useState } from "react";
import { SignInButton, useAuth } from "@clerk/nextjs";
import { useMutation } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { errorMessage } from "../lib/format";

function isoIn(days: number): string {
  return new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
}

export function RequestControl({
  toolId,
  toolName,
}: {
  toolId: Id<"tools">;
  toolName: string;
}) {
  const { isLoaded, isSignedIn } = useAuth();
  const request = useMutation(api.loans.request);
  const [open, setOpen] = useState(false);
  const [startDate, setStartDate] = useState(isoIn(1));
  const [endDate, setEndDate] = useState(isoIn(3));
  const [note, setNote] = useState("");
  const [state, setState] = useState<"idle" | "sending" | "sent">("idle");
  const [error, setError] = useState<string | null>(null);

  if (!isLoaded) return null;
  if (!isSignedIn) {
    return (
      <SignInButton mode="modal">
        <button className="btn sm" type="button">
          Sign in to request
        </button>
      </SignInButton>
    );
  }

  if (state === "sent") {
    return <span className="badge">Request sent</span>;
  }

  if (!open) {
    return (
      <button
        className="btn primary sm"
        type="button"
        onClick={() => setOpen(true)}
      >
        Request
      </button>
    );
  }

  return (
    <form
      className="form"
      style={{ width: "100%" }}
      onSubmit={async (event) => {
        event.preventDefault();
        setState("sending");
        setError(null);
        try {
          await request({
            toolId,
            startDate,
            endDate,
            note: note.trim() || undefined,
          });
          setState("sent");
        } catch (caught) {
          setError(errorMessage(caught));
          setState("idle");
        }
      }}
    >
      <div className="row">
        <div className="field">
          <label htmlFor={`start-${toolId}`}>From</label>
          <input
            id={`start-${toolId}`}
            type="date"
            value={startDate}
            min={isoIn(0)}
            onChange={(event) => setStartDate(event.target.value)}
            required
          />
        </div>
        <div className="field">
          <label htmlFor={`end-${toolId}`}>Until</label>
          <input
            id={`end-${toolId}`}
            type="date"
            value={endDate}
            min={startDate}
            onChange={(event) => setEndDate(event.target.value)}
            required
          />
        </div>
      </div>
      <div className="field">
        <label htmlFor={`note-${toolId}`}>
          Note to {toolName}&apos;s owner (optional)
        </label>
        <input
          id={`note-${toolId}`}
          value={note}
          maxLength={500}
          placeholder="What do you need it for?"
          onChange={(event) => setNote(event.target.value)}
        />
      </div>
      {error && <p className="notice error">{error}</p>}
      <div className="inline">
        <button className="btn primary sm" disabled={state === "sending"}>
          {state === "sending" ? "Sending…" : "Send request"}
        </button>
        <button
          className="btn ghost sm"
          type="button"
          onClick={() => setOpen(false)}
        >
          Cancel
        </button>
      </div>
      <p className="small muted">
        The owner is notified automatically. Notes stay in LendLoop and are
        never forwarded to the automation workflow.
      </p>
    </form>
  );
}
