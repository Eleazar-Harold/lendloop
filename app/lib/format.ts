export function relativeTime(from: number, now: number = Date.now()): string {
  const diff = now - from;
  const future = diff < 0;
  const abs = Math.abs(diff);
  const minutes = Math.round(abs / 60_000);
  const hours = Math.round(abs / 3_600_000);
  const days = Math.round(abs / 86_400_000);

  const phrase =
    minutes < 1
      ? "just now"
      : minutes < 60
        ? `${minutes} min`
        : hours < 24
          ? `${hours} h`
          : days === 1
            ? "1 day"
            : `${days} days`;

  if (phrase === "just now") return phrase;
  return future ? `in ${phrase}` : `${phrase} ago`;
}

export function shortDate(iso: string): string {
  const date = new Date(`${iso}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: date.getUTCFullYear() === new Date().getUTCFullYear() ? undefined : "numeric",
    timeZone: "UTC",
  });
}

export function range(start: string, end: string): string {
  return start === end ? shortDate(start) : `${shortDate(start)} → ${shortDate(end)}`;
}

const LABELS: Record<string, string> = {
  power_tools: "Power tools",
  garden: "Garden",
  camping: "Camping",
  kitchen: "Kitchen",
  sports: "Sports",
  other: "Other",
};

export function categoryLabel(category: string): string {
  return LABELS[category] ?? category;
}

const MESSAGES: Record<string, string> = {
  UNAUTHENTICATED: "Please sign in to continue.",
  FORBIDDEN: "You do not have permission to do that.",
  NOT_FOUND: "That item no longer exists.",
  CONFLICT: "Those dates overlap an existing booking.",
  LIMIT_REACHED: "You have too many open requests. Cancel one or wait for a decision.",
  INVALID_TRANSITION: "That loan is not in a state where this is possible.",
  INVALID_ARGUMENT: "Please check the values you entered.",
  INTERNAL: "Something went wrong. Please try again.",
};

export function errorMessage(error: unknown): string {
  const code = (error as { data?: { code?: string } })?.data?.code;
  return (code && MESSAGES[code]) ?? "Something went wrong. Please try again.";
}
