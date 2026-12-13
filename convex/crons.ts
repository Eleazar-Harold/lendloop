import { cronJobs } from "convex/server";
import { internal } from "./_generated/api.js";

const crons = cronJobs();

// Daily retention, then a watchdog that turns a stopped n8n into an incident.
crons.daily(
  "prune automation history",
  { hourUTC: 3, minuteUTC: 17 },
  internal.automation.prune,
);
crons.daily(
  "overdue sweep watchdog",
  { hourUTC: 4, minuteUTC: 5 },
  internal.automation.checkSweep,
);

export default crons;
