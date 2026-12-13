/**
 * One log line shape for every path so `eventId` can join app, n8n and Convex.
 * Convex captures console output; this stays greppable in `convex logs`.
 */
export type LogFields = {
  level?: "info" | "warn" | "error";
  event: string;
  eventId?: string;
  loanId?: string;
  detail?: string;
};

export function log(fields: LogFields): void {
  const line = JSON.stringify({ ts: new Date().toISOString(), ...fields });
  if (fields.level === "error") console.error(line);
  else if (fields.level === "warn") console.warn(line);
  else console.log(line);
}

/** Error messages are persisted and shown in the UI: keep them short and PII-free. */
export function truncate(message: string, max = 200): string {
  return message.length > max ? `${message.slice(0, max)}…` : message;
}
