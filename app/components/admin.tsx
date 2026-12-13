"use client";

import { useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import { errorMessage, range } from "../lib/format";

const STATUSES = [
  "pending",
  "approved",
  "active",
  "returned",
  "declined",
  "cancelled",
] as const;

export function AdminConsole() {
  const me = useQuery(api.users.me, {});
  const removeListing = useMutation(api.admin.removeListing);
  const setTrusted = useMutation(api.admin.setTrusted);
  const [status, setStatus] = useState<(typeof STATUSES)[number] | undefined>();
  const [error, setError] = useState<string | null>(null);

  const loans = useQuery(
    api.admin.listAllLoans,
    me?.role === "admin" ? (status ? { status } : {}) : "skip",
  );
  const users = useQuery(
    api.admin.listUsers,
    me?.role === "admin" ? {} : "skip",
  );

  if (me === undefined) {
    return (
      <div className="panel">
        <div className="skeleton" style={{ width: "40%" }} />
      </div>
    );
  }
  if (!me || me.role !== "admin") {
    return (
      <div className="panel empty">
        <strong>Admins only</strong>
        <p className="small">
          This page is visible to admins. The server refuses these mutations for
          everyone else even if the button is forced.
        </p>
      </div>
    );
  }

  return (
    <div className="stack">
      {error && <p className="notice error">{error}</p>}

      <div className="panel">
        <div className="inline" style={{ justifyContent: "space-between" }}>
          <h2>All loans</h2>
          <select
            aria-label="Filter by status"
            value={status ?? ""}
            onChange={(event) =>
              setStatus(
                (event.target.value || undefined) as
                  | (typeof STATUSES)[number]
                  | undefined,
              )
            }
            style={{ width: "auto" }}
          >
            <option value="">All statuses</option>
            {STATUSES.map((value) => (
              <option key={value} value={value}>
                {value}
              </option>
            ))}
          </select>
        </div>

        {loans === undefined ? (
          <div className="skeleton" style={{ width: "60%" }} />
        ) : loans.length === 0 ? (
          <p className="small muted">No loans match this filter.</p>
        ) : (
          <table className="table">
            <thead>
              <tr>
                <th>Tool</th>
                <th>Dates</th>
                <th>Parties</th>
                <th>Status</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {loans.map((loan) => (
                <tr key={loan.loanId}>
                  <td>{loan.toolName}</td>
                  <td>{range(loan.startDate, loan.endDate)}</td>
                  <td className="small muted">
                    {loan.ownerName} → {loan.borrowerName}
                  </td>
                  <td>
                    <span className={`badge status-${loan.status}`}>
                      {loan.status}
                    </span>
                  </td>
                  <td className="right">
                    <button
                      className="btn danger sm"
                      type="button"
                      onClick={async () => {
                        const reason = window.prompt(
                          "Reason for removing this listing (audited):",
                        );
                        if (!reason) return;
                        setError(null);
                        try {
                          await removeListing({
                            toolId: loan.toolId as never,
                            reason,
                          });
                        } catch (caught) {
                          setError(errorMessage(caught));
                        }
                      }}
                    >
                      Remove listing
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <div className="panel">
        <h2>Neighbours</h2>
        {users === undefined ? (
          <div className="skeleton" style={{ width: "50%" }} />
        ) : (
          <table className="table">
            <thead>
              <tr>
                <th>Name</th>
                <th>Email</th>
                <th>Role</th>
                <th>Trusted lender</th>
              </tr>
            </thead>
            <tbody>
              {users.map((user) => (
                <tr key={user.userId}>
                  <td>{user.displayName}</td>
                  <td className="small muted">{user.email}</td>
                  <td>{user.role}</td>
                  <td>
                    <button
                      className="btn sm"
                      type="button"
                      aria-pressed={user.trustedLender}
                      onClick={async () => {
                        setError(null);
                        try {
                          await setTrusted({
                            userId: user.userId as never,
                            trusted: !user.trustedLender,
                          });
                        } catch (caught) {
                          setError(errorMessage(caught));
                        }
                      }}
                    >
                      {user.trustedLender ? "Trusted ✓" : "Mark trusted"}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <p className="small muted" style={{ marginTop: "0.75rem" }}>
          “Trusted lender” is a display flag only. It grants no extra
          permissions.
        </p>
      </div>
    </div>
  );
}
