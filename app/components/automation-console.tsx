"use client";

import { useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import { errorMessage, relativeTime, shortDate } from "../lib/format";

type Filter = "all" | "pending" | "failed" | "dead" | "delivered";

function StatusBadge({ status }: { status: string }) {
  return <span className={`badge status-${status}`}>{status}</span>;
}

export function AutomationConsole() {
  const me = useQuery(api.users.me, {});
  const feed = useQuery(
    api.admin.listAutomation,
    me?.role === "admin" ? {} : "skip",
  );
  const [filter, setFilter] = useState<Filter>("all");
  const requeue = useMutation(api.admin.requeueEvent);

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
          The automation feed is served by an authorized Convex query; a normal
          account is refused even with the URL.
        </p>
      </div>
    );
  }

  if (feed === undefined) {
    return (
      <div className="panel">
        <div className="skeleton" style={{ width: "55%", marginBottom: 10 }} />
        <div className="skeleton" style={{ width: "75%" }} />
      </div>
    );
  }

  const events =
    filter === "all"
      ? feed.events
      : feed.events.filter((event) => event.status === filter);
  const dead = feed.events.filter((event) => event.status === "dead").length;

  return (
    <div className="stack">
      <div className="grid">
        <div className="panel">
          <p className="small muted" style={{ margin: 0 }}>
            Outbox events
          </p>
          <h2 style={{ margin: 0 }}>{feed.events.length}</h2>
          <p className="small muted" style={{ margin: 0 }}>
            {dead === 0 ? "No dead letters" : `${dead} dead — needs a human`}
          </p>
        </div>
        <div className="panel">
          <p className="small muted" style={{ margin: 0 }}>
            Stuck reminders
          </p>
          <h2 style={{ margin: 0 }}>{feed.stuckReminders.length}</h2>
          <p className="small muted" style={{ margin: 0 }}>
            Issued but never written back
          </p>
        </div>
        <div className="panel">
          <p className="small muted" style={{ margin: 0 }}>
            Incidents
          </p>
          <h2 style={{ margin: 0 }}>{feed.incidents.length}</h2>
          <p className="small muted" style={{ margin: 0 }}>
            Reported by the n8n error workflow
          </p>
        </div>
      </div>

      <div className="panel">
        <div className="inline" style={{ justifyContent: "space-between" }}>
          <h2>Outbox</h2>
          <select
            aria-label="Filter outbox events"
            value={filter}
            onChange={(event) => setFilter(event.target.value as Filter)}
            style={{ width: "auto" }}
          >
            <option value="all">All statuses</option>
            <option value="delivered">Delivered</option>
            <option value="pending">Pending</option>
            <option value="failed">Failed</option>
            <option value="dead">Dead</option>
          </select>
        </div>
        {events.length === 0 ? (
          <p className="small muted">
            No events yet. Request a tool in another window and it appears here.
          </p>
        ) : (
          <table className="table">
            <thead>
              <tr>
                <th>Event</th>
                <th>Type</th>
                <th>Status</th>
                <th>Attempts</th>
                <th>When</th>
                <th>Last error</th>
                <th>
                  <span className="small muted">Recover</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {events.map((event) => (
                <tr key={event.eventId}>
                  <td className="small muted">
                    <code>{event.eventId.slice(0, 10)}…</code>
                  </td>
                  <td>{event.type}</td>
                  <td>
                    <StatusBadge status={event.status} />
                  </td>
                  <td>{event.attempts}</td>
                  <td className="small muted">
                    <div>{relativeTime(event.deliveredAt ?? event.createdAt)}</div>
                    <div className="small">
                      {shortDate(
                        new Date(event.deliveredAt ?? event.createdAt)
                          .toISOString()
                          .slice(0, 10),
                      )}
                    </div>
                  </td>
                  <td className="small muted">{event.lastError ?? "—"}</td>
                  <td>
                    {event.status === "dead" ? (
                      <button
                        className="btn sm"
                        type="button"
                        onClick={() => {
                          requeue({ eventId: event.eventId }).catch((caught) =>
                            window.alert(errorMessage(caught)),
                          );
                        }}
                      >
                        Requeue
                      </button>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <div className="panel">
        <h2>Stuck reminders</h2>
        {feed.stuckReminders.length === 0 ? (
          <p className="small muted">
            Every issued reminder has been written back. This is the happy path.
          </p>
        ) : (
          <table className="table">
            <thead>
              <tr>
                <th>Tool</th>
                <th>Day</th>
                <th>Issued</th>
              </tr>
            </thead>
            <tbody>
              {feed.stuckReminders.map((reminder) => (
                <tr key={`${reminder.loanId}:${reminder.dayKey}`}>
                  <td>{reminder.toolName}</td>
                  <td>{reminder.dayKey}</td>
                  <td className="small muted">{relativeTime(reminder.issuedAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <div className="panel">
        <h2>Incidents</h2>
        {feed.incidents.length === 0 ? (
          <p className="small muted">
            None reported. The n8n error workflow POSTs here when a run fails.
          </p>
        ) : (
          <table className="table">
            <thead>
              <tr>
                <th>Workflow</th>
                <th>Event</th>
                <th>Message</th>
                <th>When</th>
              </tr>
            </thead>
            <tbody>
              {feed.incidents.map((incident, index) => (
                <tr key={`${incident.workflow}:${incident.eventId ?? index}`}>
                  <td>{incident.workflow}</td>
                  <td className="small muted">
                    <code>{incident.eventId?.slice(0, 10) ?? "—"}…</code>
                  </td>
                  <td className="small">{incident.message}</td>
                  <td className="small muted">{relativeTime(incident.createdAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <div className="panel">
        <h2>Audit log</h2>
        {feed.audit.length === 0 ? (
          <p className="small muted">
            No admin actions yet. Removing a listing or trusting a neighbour
            lands here.
          </p>
        ) : (
          <table className="table">
            <thead>
              <tr>
                <th>Action</th>
                <th>Target</th>
                <th>When</th>
              </tr>
            </thead>
            <tbody>
              {feed.audit.map((row, index) => (
                <tr key={`${row.action}:${row.targetId}:${index}`}>
                  <td>{row.action}</td>
                  <td className="small muted">
                    {row.targetType} · <code>{row.targetId.slice(0, 10)}…</code>
                    {row.detail && <div className="small">{row.detail}</div>}
                  </td>
                  <td className="small muted">{relativeTime(row.at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
