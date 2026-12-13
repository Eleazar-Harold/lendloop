"use client";

import { useEffect, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import { categoryLabel, errorMessage, range } from "../lib/format";
import { LoanActivity } from "./loan-activity";

type Tab = "listings" | "requests";

const CATEGORIES = [
  "power_tools",
  "garden",
  "camping",
  "kitchen",
  "sports",
  "other",
] as const;
const CONDITIONS = ["new", "good", "fair", "worn"] as const;

type ToolDraft = {
  name: string;
  category: (typeof CATEGORIES)[number];
  condition: (typeof CONDITIONS)[number];
  description: string;
};

const EMPTY_DRAFT: ToolDraft = {
  name: "",
  category: "power_tools",
  condition: "good",
  description: "",
};

function ToolForm({
  initial,
  submitLabel,
  onSubmit,
  onCancel,
}: {
  initial: ToolDraft;
  submitLabel: string;
  onSubmit: (draft: ToolDraft) => Promise<void>;
  onCancel: () => void;
}) {
  const [draft, setDraft] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  return (
    <form
      className="form"
      onSubmit={async (event) => {
        event.preventDefault();
        setBusy(true);
        setError(null);
        try {
          await onSubmit(draft);
        } catch (caught) {
          setError(errorMessage(caught));
        } finally {
          setBusy(false);
        }
      }}
    >
      <div className="field">
        <label htmlFor="tool-name">Tool name</label>
        <input
          id="tool-name"
          value={draft.name}
          minLength={3}
          maxLength={80}
          required
          placeholder="Bosch hammer drill"
          onChange={(event) => setDraft({ ...draft, name: event.target.value })}
        />
      </div>
      <div className="row">
        <div className="field">
          <label htmlFor="tool-category">Category</label>
          <select
            id="tool-category"
            value={draft.category}
            onChange={(event) =>
              setDraft({
                ...draft,
                category: event.target.value as ToolDraft["category"],
              })
            }
          >
            {CATEGORIES.map((value) => (
              <option key={value} value={value}>
                {categoryLabel(value)}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="tool-condition">Condition</label>
          <select
            id="tool-condition"
            value={draft.condition}
            onChange={(event) =>
              setDraft({
                ...draft,
                condition: event.target.value as ToolDraft["condition"],
              })
            }
          >
            {CONDITIONS.map((value) => (
              <option key={value} value={value}>
                {value}
              </option>
            ))}
          </select>
        </div>
      </div>
      <div className="field">
        <label htmlFor="tool-description">Description</label>
        <textarea
          id="tool-description"
          value={draft.description}
          maxLength={500}
          placeholder="What is included, and how should it be handled?"
          onChange={(event) =>
            setDraft({ ...draft, description: event.target.value })
          }
        />
      </div>
      {error && <p className="notice error">{error}</p>}
      <div className="inline">
        <button className="btn primary" disabled={busy}>
          {busy ? "Saving…" : submitLabel}
        </button>
        <button className="btn ghost" type="button" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  );
}

function ToolManager() {
  const tools = useQuery(api.tools.listMine, {});
  const create = useMutation(api.tools.create);
  const update = useMutation(api.tools.update);
  const remove = useMutation(api.tools.remove);
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);

  return (
    <div className="stack">
      <div className="panel">
        <div className="inline" style={{ justifyContent: "space-between" }}>
          <h2>Your listings</h2>
          {!creating && (
            <button
              className="btn primary sm"
              type="button"
              onClick={() => setCreating(true)}
            >
              List a tool
            </button>
          )}
        </div>
        {creating && (
          <div className="mt-1">
            <ToolForm
              initial={EMPTY_DRAFT}
              submitLabel="Publish listing"
              onCancel={() => setCreating(false)}
              onSubmit={async (draft) => {
                await create(draft);
                setCreating(false);
              }}
            />
          </div>
        )}
      </div>

      {tools === undefined ? (
        <div className="panel">
          <div className="skeleton" style={{ width: "50%" }} />
        </div>
      ) : tools.length === 0 ? (
        <div className="panel empty">
          <strong>You are not lending anything yet</strong>
          <p className="small">
            List a tool and neighbours can request it with dates.
          </p>
        </div>
      ) : (
        tools.map((tool) => (
          <div className="panel" key={tool.id}>
            <div className="inline" style={{ justifyContent: "space-between" }}>
              <div>
                <h3>{tool.name}</h3>
                <p className="small muted">
                  {categoryLabel(tool.category)} · {tool.condition} ·{" "}
                  {tool.status === "removed"
                    ? "Removed"
                    : tool.availableNow
                      ? "Available now"
                      : `On loan${tool.busyUntil ? ` until ${tool.busyUntil}` : ""}`}
                </p>
              </div>
              <div className="inline">
                <button
                  className="btn sm"
                  type="button"
                  onClick={() =>
                    setEditing(editing === tool.id ? null : tool.id)
                  }
                >
                  {editing === tool.id ? "Close" : "Edit"}
                </button>
                <button
                  className="btn danger sm"
                  type="button"
                  onClick={async () => {
                    if (!window.confirm(`Remove ${tool.name} from the board?`)) return;
                    await remove({ toolId: tool.id as never });
                  }}
                >
                  Remove
                </button>
              </div>
            </div>
            {editing === tool.id && (
              <div className="mt-1">
                <ToolForm
                  initial={{
                    name: tool.name,
                    category: tool.category,
                    condition: tool.condition,
                    description: tool.description,
                  }}
                  submitLabel="Save changes"
                  onCancel={() => setEditing(null)}
                  onSubmit={async (draft) => {
                    await update({ toolId: tool.id as never, ...draft });
                    setEditing(null);
                  }}
                />
              </div>
            )}
          </div>
        ))
      )}
    </div>
  );
}

type LoanRow = {
  loanId: string;
  toolName: string;
  otherPartyName: string;
  startDate: string;
  endDate: string;
  status: string;
  note: string | null;
  declineReason: string | null;
};

function LoanActions({
  loan,
  side,
}: {
  loan: LoanRow;
  side: "incoming" | "outgoing";
}) {
  const decide = useMutation(api.loans.decide);
  const cancel = useMutation(api.loans.cancel);
  const pickUp = useMutation(api.loans.markPickedUp);
  const markReturned = useMutation(api.loans.markReturned);
  const [error, setError] = useState<string | null>(null);

  const run = (action: () => Promise<unknown>) => async () => {
    setError(null);
    try {
      await action();
    } catch (caught) {
      setError(errorMessage(caught));
    }
  };

  return (
    <div className="inline" style={{ justifyContent: "flex-end" }}>
      {side === "incoming" && loan.status === "pending" && (
        <>
          <button
            className="btn primary sm"
            type="button"
            onClick={run(() =>
              decide({ loanId: loan.loanId as never, decision: "approve" }),
            )}
          >
            Approve
          </button>
          <button
            className="btn sm"
            type="button"
            onClick={run(() =>
              decide({
                loanId: loan.loanId as never,
                decision: "decline",
                reason: "Already booked for those dates",
              }),
            )}
          >
            Decline
          </button>
        </>
      )}
      {loan.status === "approved" && (
        <button
          className="btn sm"
          type="button"
          onClick={run(() => pickUp({ loanId: loan.loanId as never }))}
        >
          Mark picked up
        </button>
      )}
      {loan.status === "active" && (
        <button
          className="btn primary sm"
          type="button"
          onClick={run(() => markReturned({ loanId: loan.loanId as never }))}
        >
          Mark returned
        </button>
      )}
      {side === "outgoing" &&
        (loan.status === "pending" || loan.status === "approved") && (
          <button
            className="btn ghost sm"
            type="button"
            onClick={run(() => cancel({ loanId: loan.loanId as never }))}
          >
            Cancel
          </button>
        )}
      {error && <span className="small" style={{ color: "var(--danger)" }}>{error}</span>}
    </div>
  );
}

function RequestsPanel() {
  const incoming = useQuery(api.loans.listIncoming, {});
  const outgoing = useQuery(api.loans.listMine, {});

  const section = (
    title: string,
    rows: LoanRow[] | undefined,
    side: "incoming" | "outgoing",
    emptyText: string,
  ) => (
    <div className="panel">
      <h2>{title}</h2>
      {rows === undefined ? (
        <div className="skeleton" style={{ width: "60%" }} />
      ) : rows.length === 0 ? (
        <p className="small muted" style={{ marginBottom: 0 }}>
          {emptyText}
        </p>
      ) : (
        <table className="table">
          <tbody>
            {rows.map((loan) => (
              <tr key={loan.loanId}>
                <td>
                  <strong>{loan.toolName}</strong>
                  <div className="small muted">
                    {side === "incoming" ? "requested by" : "lent by"}{" "}
                    {loan.otherPartyName} · {range(loan.startDate, loan.endDate)}
                  </div>
                  {loan.note && <div className="small muted">“{loan.note}”</div>}
                  {loan.declineReason && (
                    <div className="small muted">Declined: {loan.declineReason}</div>
                  )}
                  {(loan.status === "active" || loan.status === "returned") && (
                    <LoanActivity loanId={loan.loanId} />
                  )}
                </td>
                <td style={{ width: 1 }}>
                  <span className={`badge status-${loan.status}`}>
                    {loan.status}
                  </span>
                </td>
                <td style={{ width: 1 }}>
                  <LoanActions loan={loan} side={side} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );

  return (
    <div className="stack">
      {section("Incoming requests", incoming, "incoming", "No one has asked for your tools yet.")}
      {section("Your requests", outgoing, "outgoing", "You have not borrowed anything yet.")}
    </div>
  );
}

export function Dashboard({ initialTab }: { initialTab: Tab }) {
  const ensure = useMutation(api.users.ensure);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>(initialTab);
  const me = useQuery(api.users.me, ready ? {} : "skip");

  useEffect(() => {
    let alive = true;
    ensure({})
      .then(() => alive && setReady(true))
      .catch((caught: unknown) => alive && setError(errorMessage(caught)));
    return () => {
      alive = false;
    };
  }, [ensure]);

  if (error) return <p className="notice error">{error}</p>;
  if (!ready || me === undefined) {
    return (
      <div className="panel">
        <div className="skeleton" style={{ width: "40%", marginBottom: 10 }} />
        <div className="skeleton" style={{ width: "70%" }} />
      </div>
    );
  }
  if (me === null) {
    return (
      <p className="notice">
        Signed in, but Convex has not seen your identity yet. Reload the page.
      </p>
    );
  }

  return (
    <>
      <p className="small muted" style={{ marginTop: "1rem" }}>
        Signed in as <strong>{me.displayName}</strong>
        {me.role === "admin" ? " (admin)" : ""}
        {me.trustedLender ? " · trusted lender" : ""}
      </p>

      <div className="tabs" role="tablist">
        <button
          className="tab"
          role="tab"
          aria-selected={tab === "listings"}
          onClick={() => setTab("listings")}
          type="button"
        >
          My listings
        </button>
        <button
          className="tab"
          role="tab"
          aria-selected={tab === "requests"}
          onClick={() => setTab("requests")}
          type="button"
        >
          Requests
        </button>
      </div>

      {tab === "listings" ? <ToolManager /> : <RequestsPanel />}
    </>
  );
}
