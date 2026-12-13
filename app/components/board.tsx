"use client";

import { useState } from "react";
import { usePaginatedQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import { categoryLabel, shortDate } from "../lib/format";
import { RequestControl } from "./request-control";

const PAGE_SIZE = 24;

const CATEGORIES = [
  "power_tools",
  "garden",
  "camping",
  "kitchen",
  "sports",
  "other",
] as const;

type Category = (typeof CATEGORIES)[number];

function Availability({
  availableNow,
  busyUntil,
}: {
  availableNow: boolean;
  busyUntil: string | null;
}) {
  if (availableNow) {
    return (
      <span className="badge">
        <span aria-hidden>●</span> Available now
      </span>
    );
  }
  return (
    <span className="badge busy">
      On loan{busyUntil ? ` until ${shortDate(busyUntil)}` : ""}
    </span>
  );
}

export function Board({ authMode }: { authMode: "clerk" | "none" }) {
  const [category, setCategory] = useState<Category | undefined>(undefined);
  const {
    results: tools,
    status,
    loadMore,
  } = usePaginatedQuery(
    api.tools.listPublic,
    category ? { category } : {},
    { initialNumItems: PAGE_SIZE },
  );

  return (
    <section aria-label="Public tool board">
      <div className="toolbar">
        <button
          className="chip"
          aria-pressed={category === undefined}
          onClick={() => setCategory(undefined)}
          type="button"
        >
          All tools
        </button>
        {CATEGORIES.map((value) => (
          <button
            key={value}
            className="chip"
            aria-pressed={category === value}
            onClick={() => setCategory(value)}
            type="button"
          >
            {categoryLabel(value)}
          </button>
        ))}
      </div>

      {status === "LoadingFirstPage" ? (
        <div className="grid" aria-busy="true">
          {[0, 1, 2].map((key) => (
            <div className="card" key={key}>
              <div className="skeleton" style={{ width: "60%" }} />
              <div className="skeleton" style={{ width: "90%" }} />
              <div className="skeleton" style={{ width: "40%" }} />
            </div>
          ))}
        </div>
      ) : tools.length === 0 ? (
        <div className="panel empty">
          <strong>No tools here yet</strong>
          <p className="small">
            Nothing in this category. Seed the demo data, or list the first tool
            from the dashboard.
          </p>
        </div>
      ) : (
        <div className="grid">
          {tools.map((tool) => (
            <article className="card" key={tool.id}>
              <header>
                <h3>{tool.name}</h3>
                <Availability
                  availableNow={tool.availableNow}
                  busyUntil={tool.busyUntil}
                />
              </header>
              <p className="meta">
                {categoryLabel(tool.category)} · Condition: {tool.condition}
              </p>
              {tool.description && <p className="desc">{tool.description}</p>}
              <footer>
                <span className="small muted">
                  {tool.availableNow
                    ? "Ready to borrow"
                    : "Ask for a date after the current loan"}
                </span>
                {authMode === "clerk" ? (
                  <RequestControl toolId={tool.id} toolName={tool.name} />
                ) : (
                  <span className="small muted">Sign-in not configured</span>
                )}
              </footer>
            </article>
          ))}
        </div>
      )}

      {status === "CanLoadMore" || status === "LoadingMore" ? (
        <div style={{ display: "flex", justifyContent: "center", marginTop: "1rem" }}>
          <button
            className="btn"
            type="button"
            disabled={status === "LoadingMore"}
            onClick={() => loadMore(PAGE_SIZE)}
          >
            {status === "LoadingMore" ? "Loading…" : "Load more listings"}
          </button>
        </div>
      ) : null}
    </section>
  );
}
