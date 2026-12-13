// @vitest-environment edge-runtime
import { convexTest } from "convex-test";
import { beforeEach, describe, expect, test } from "vitest";
import schema from "./schema.js";
import { api, internal } from "./_generated/api.js";
import type { Id } from "./_generated/dataModel.js";

const modules = import.meta.glob([
  "./**/*.ts",
  "./**/*.js",
  "!./**/*.test.ts",
  "!./lib/**",
]);

const make = () => convexTest(schema, modules);
let t: ReturnType<typeof make>;

type Seeded = {
  andre: Id<"users">;
  maya: Id<"users">;
  jonas: Id<"users">;
  admin: Id<"users">;
};

const identity = (who: keyof Seeded, email: string, name: string) => ({
  tokenIdentifier: `seed|${who}`,
  subject: `seed_${who}`,
  email,
  name,
});

const andre = identity("andre", "andre@lendloop.dev", "Andre Meyer");
const maya = identity("maya", "maya@lendloop.dev", "Maya Naidoo");
const jonas = identity("jonas", "jonas@lendloop.dev", "Jonas Kruger");
const admin = identity("admin", "admin@lendloop.dev", "Ada Admin");

function utc(offsetDays: number): string {
  return new Date(Date.now() + offsetDays * 86_400_000).toISOString().slice(0, 10);
}

async function seedUsers(test: ReturnType<typeof make>): Promise<Seeded> {
  return test.run(async (ctx) => {
    const now = Date.now();
    const insert = (
      who: string,
      email: string,
      name: string,
      role: "user" | "admin",
      trustedLender = false,
    ) =>
      ctx.db.insert("users", {
        tokenIdentifier: `seed|${who}`,
        clerkUserId: `seed_${who}`,
        displayName: name,
        email,
        role,
        trustedLender,
        createdAt: now,
      });
    return {
      andre: await insert("andre", "andre@lendloop.dev", "Andre Meyer", "user", true),
      maya: await insert("maya", "maya@lendloop.dev", "Maya Naidoo", "user"),
      jonas: await insert("jonas", "jonas@lendloop.dev", "Jonas Kruger", "user"),
      admin: await insert("admin", "admin@lendloop.dev", "Ada Admin", "admin"),
    };
  });
}

async function createTool(
  who: typeof andre,
  name: string,
): Promise<Id<"tools">> {
  const { toolId } = await t
    .withIdentity(who)
    .mutation(api.tools.create, {
      name,
      category: "power_tools",
      condition: "good",
      description: "A dependable tool for tests.",
    });
  return toolId;
}

async function errorCode(promise: Promise<unknown>): Promise<string | undefined> {
  const error = await promise.catch((caught: unknown) => caught);
  return (error as { data?: { code?: string } })?.data?.code;
}

/** One board page, asked for the way the client hook asks. */
async function boardPage(
  test: ReturnType<typeof make>,
  extra: { category?: "power_tools" } = {},
) {
  const result = await test.query(api.tools.listPublic, {
    ...extra,
    paginationOpts: { numItems: 50, cursor: null },
  });
  return result.page;
}

beforeEach(async () => {
  process.env.LENDLOOP_INBOUND_SECRET ??= "inbound-test-secret";
  delete process.env.N8N_WEBHOOK_URL;
  delete process.env.LENDLOOP_OUTBOUND_SECRET;
  delete process.env.LENDLOOP_ADMIN_EMAILS;
  t = make();
});

describe("tools.create derives identity, never args", () => {
  test("a forged ownerId argument is rejected by the validator", async () => {
    const users = await seedUsers(t);
    await expect(
      t.withIdentity(andre).mutation(api.tools.create, {
        name: "Forged drill",
        category: "power_tools",
        condition: "good",
        description: "trying to set someone else as owner",
        ownerId: users.maya,
      } as never),
    ).rejects.toThrow();
  });

  test("the tool belongs to the caller", async () => {
    await seedUsers(t);
    const toolId = await createTool(andre, "Andre's drill");
    const mine = await t.withIdentity(andre).query(api.tools.listMine, {});
    expect(mine.map((tool) => tool.id)).toContain(toolId);
    const theirs = await t.withIdentity(maya).query(api.tools.listMine, {});
    expect(theirs).toHaveLength(0);
  });
});

describe("tools.update authorization", () => {
  test("a stranger is refused with FORBIDDEN", async () => {
    await seedUsers(t);
    const toolId = await createTool(andre, "Andre's ladder");
    expect(
      await errorCode(
        t.withIdentity(maya).mutation(api.tools.update, {
          toolId,
          name: "Hijacked",
        }),
      ),
    ).toBe("FORBIDDEN");
  });

  test("the owner may edit and a removed tool cannot be edited", async () => {
    await seedUsers(t);
    const toolId = await createTool(andre, "Andre's tent");
    await t.withIdentity(andre).mutation(api.tools.update, {
      toolId,
      name: "Andre's big tent",
    });
    await t.withIdentity(andre).mutation(api.tools.remove, { toolId });
    expect(
      await errorCode(
        t.withIdentity(andre).mutation(api.tools.update, { toolId, name: "Nope" }),
      ),
    ).toBe("FORBIDDEN");
  });
});

describe("tools.listPublic is a narrow projection", () => {
  test("it returns no owner, email or clerk fields", async () => {
    await seedUsers(t);
    await createTool(andre, "Andre's mixer");
    const rows = await boardPage(t);
    expect(rows).toHaveLength(1);
    expect(Object.keys(rows[0]).sort()).toEqual([
      "availableNow",
      "busyUntil",
      "category",
      "condition",
      "description",
      "id",
      "name",
    ]);
    expect(JSON.stringify(rows)).not.toContain("andre@lendloop.dev");
    expect(JSON.stringify(rows)).not.toContain("seed|andre");
  });

  test("removed tools disappear from the public board", async () => {
    await seedUsers(t);
    const toolId = await createTool(andre, "Andre's saw");
    await t.withIdentity(andre).mutation(api.tools.remove, { toolId });
    await expect(boardPage(t)).resolves.toHaveLength(0);
  });
});

describe("loans.request", () => {
  test("refuses the owner's own tool", async () => {
    await seedUsers(t);
    const toolId = await createTool(andre, "Andre's own drill");
    expect(
      await errorCode(
        t.withIdentity(andre).mutation(api.loans.request, {
          toolId,
          startDate: utc(1),
          endDate: utc(2),
        }),
      ),
    ).toBe("FORBIDDEN");
  });

  test("refuses an overlapping approved loan", async () => {
    await seedUsers(t);
    const toolId = await createTool(andre, "Andre's shared drill");
    const { loanId } = await t.withIdentity(maya).mutation(api.loans.request, {
      toolId,
      startDate: utc(3),
      endDate: utc(5),
    });
    await t.withIdentity(andre).mutation(api.loans.decide, {
      loanId,
      decision: "approve",
    });
    expect(
      await errorCode(
        t.withIdentity(jonas).mutation(api.loans.request, {
          toolId,
          startDate: utc(5),
          endDate: utc(7),
        }),
      ),
    ).toBe("CONFLICT");
  });

  test("refuses a start date in the past", async () => {
    await seedUsers(t);
    const toolId = await createTool(andre, "Andre's spare drill");
    expect(
      await errorCode(
        t.withIdentity(maya).mutation(api.loans.request, {
          toolId,
          startDate: utc(-1),
          endDate: utc(1),
        }),
      ),
    ).toBe("INVALID_ARGUMENT");
  });

  test("shows the request to the owner and the borrower only", async () => {
    await seedUsers(t);
    const toolId = await createTool(andre, "Andre's ladder");
    await t.withIdentity(maya).mutation(api.loans.request, {
      toolId,
      startDate: utc(1),
      endDate: utc(2),
    });
    expect(await t.withIdentity(andre).query(api.loans.listIncoming, {})).toHaveLength(1);
    expect(await t.withIdentity(maya).query(api.loans.listMine, {})).toHaveLength(1);
    expect(await t.withIdentity(jonas).query(api.loans.listMine, {})).toHaveLength(0);
  });
});

describe("loans.decide and the state machine", () => {
  test("a stranger cannot decide", async () => {
    await seedUsers(t);
    const toolId = await createTool(andre, "Andre's saw");
    const { loanId } = await t.withIdentity(maya).mutation(api.loans.request, {
      toolId,
      startDate: utc(1),
      endDate: utc(2),
    });
    expect(
      await errorCode(
        t.withIdentity(jonas).mutation(api.loans.decide, {
          loanId,
          decision: "approve",
        }),
      ),
    ).toBe("FORBIDDEN");
  });

  test("deciding twice is an INVALID_TRANSITION, not a permission error", async () => {
    await seedUsers(t);
    const toolId = await createTool(andre, "Andre's plane");
    const { loanId } = await t.withIdentity(maya).mutation(api.loans.request, {
      toolId,
      startDate: utc(1),
      endDate: utc(2),
    });
    await t.withIdentity(andre).mutation(api.loans.decide, {
      loanId,
      decision: "approve",
    });
    expect(
      await errorCode(
        t.withIdentity(andre).mutation(api.loans.decide, {
          loanId,
          decision: "decline",
        }),
      ),
    ).toBe("INVALID_TRANSITION");
  });

  test("the borrower may cancel but not mark an approved loan returned", async () => {
    await seedUsers(t);
    const toolId = await createTool(andre, "Andre's level");
    const { loanId } = await t.withIdentity(maya).mutation(api.loans.request, {
      toolId,
      startDate: utc(1),
      endDate: utc(2),
    });
    await t.withIdentity(andre).mutation(api.loans.decide, {
      loanId,
      decision: "approve",
    });
    expect(
      await errorCode(
        t.withIdentity(maya).mutation(api.loans.markReturned, { loanId }),
      ),
    ).toBe("INVALID_TRANSITION");
    await t.withIdentity(maya).mutation(api.loans.cancel, { loanId });
    const mine = await t.withIdentity(maya).query(api.loans.listMine, {});
    expect(mine[0].status).toBe("cancelled");
  });

  test("pick up then return closes the loop", async () => {
    await seedUsers(t);
    const toolId = await createTool(andre, "Andre's sander");
    const { loanId } = await t.withIdentity(maya).mutation(api.loans.request, {
      toolId,
      startDate: utc(1),
      endDate: utc(2),
    });
    await t.withIdentity(andre).mutation(api.loans.decide, {
      loanId,
      decision: "approve",
    });
    await t.withIdentity(maya).mutation(api.loans.markPickedUp, { loanId });
    await t.withIdentity(maya).mutation(api.loans.markReturned, { loanId });
    const mine = await t.withIdentity(maya).query(api.loans.listMine, {});
    expect(mine[0].status).toBe("returned");
  });
});

describe("admin actions are enforced server-side", () => {
  test("a regular user cannot remove a listing", async () => {
    await seedUsers(t);
    const toolId = await createTool(andre, "Andre's grinder");
    expect(
      await errorCode(
        t.withIdentity(maya).mutation(api.admin.removeListing, {
          toolId,
          reason: "not allowed",
        }),
      ),
    ).toBe("FORBIDDEN");
  });

  test("an admin removal writes an audit row", async () => {
    await seedUsers(t);
    const toolId = await createTool(andre, "Andre's grinder");
    await t.withIdentity(admin).mutation(api.admin.removeListing, {
      toolId,
      reason: "unsafe condition",
    });
    const audit = await t.run(async (ctx) => ctx.db.query("auditLog").collect());
    expect(audit).toHaveLength(1);
    expect(audit[0]).toMatchObject({
      action: "admin.removeListing",
      targetType: "tools",
      targetId: toolId,
      detail: "unsafe condition",
    });
  });

  test("stuck reminders stay visible behind newer delivered ones", async () => {
    const users = await seedUsers(t);
    const toolId = await createTool(andre, "Andre's forgotten ladder");
    const loanId = await t.run(async (ctx) =>
      ctx.db.insert("loans", {
        toolId,
        ownerId: users.andre,
        borrowerId: users.maya,
        startDate: utc(-9),
        endDate: utc(-8),
        status: "active",
        requestedAt: Date.now(),
        createdAt: Date.now(),
      }),
    );
    // One stuck row from long ago, sixty delivered rows after it.
    await t.run(async (ctx) => {
      await ctx.db.insert("reminders", {
        loanId,
        dayKey: "2020-01-01",
        status: "issued",
        channel: "log",
        idempotencyKey: `${loanId}:2020-01-01`,
        issuedAt: 1,
      });
      for (let day = 0; day < 60; day++) {
        await ctx.db.insert("reminders", {
          loanId,
          dayKey: `2024-01-${String((day % 28) + 1).padStart(2, "0")}-${day}`,
          status: "delivered",
          channel: "log",
          idempotencyKey: `${loanId}:delivered-${day}`,
          issuedAt: Date.now() + day,
          deliveredAt: Date.now() + day,
        });
      }
    });

    const feed = await t.withIdentity(admin).query(api.admin.listAutomation, {});
    expect(feed.stuckReminders.map((row) => row.dayKey)).toEqual(["2020-01-01"]);
    expect(feed.audit[0]?.detail ?? null).toBeNull();
  });

  test("a user cannot read the automation feed", async () => {
    await seedUsers(t);
    expect(
      await errorCode(t.withIdentity(maya).query(api.admin.listAutomation, {})),
    ).toBe("FORBIDDEN");
  });
});

describe("overdue sweep and write-backs are idempotent", () => {
  async function overdueLoan() {
    const users = await seedUsers(t);
    const toolId = await createTool(andre, "Andre's overdue ladder");
    const loanId = await t.run(async (ctx) =>
      ctx.db.insert("loans", {
        toolId,
        ownerId: users.andre,
        borrowerId: users.maya,
        startDate: utc(-5),
        endDate: utc(-2),
        status: "active",
        requestedAt: Date.now(),
        createdAt: Date.now(),
      }),
    );
    return { loanId, users };
  }

  test("running the sweep twice in one day issues one reminder", async () => {
    await overdueLoan();
    const first = await t.mutation(internal.automation.issueOverdue, {});
    const second = await t.mutation(internal.automation.issueOverdue, {});
    expect(first).toHaveLength(1);
    expect(second).toHaveLength(1);
    const reminders = await t.run(async (ctx) => ctx.db.query("reminders").collect());
    expect(reminders).toHaveLength(1);
    expect(reminders[0].status).toBe("issued");
  });

  test("the same reminder write-back twice leaves one delivered row", async () => {
    const { loanId } = await overdueLoan();
    const [row] = await t.mutation(internal.automation.issueOverdue, {});
    const first = await t.mutation(internal.automation.markReminder, {
      loanId,
      dayKey: row.dayKey,
      status: "delivered",
    });
    const second = await t.mutation(internal.automation.markReminder, {
      loanId,
      dayKey: row.dayKey,
      status: "delivered",
    });
    expect(first).toEqual({ ok: true, duplicate: false });
    expect(second).toEqual({ ok: true, duplicate: true });
    const reminders = await t.run(async (ctx) => ctx.db.query("reminders").collect());
    expect(reminders).toHaveLength(1);
    expect(reminders[0].status).toBe("delivered");
  });

  test("a write-back for an unknown reminder is refused", async () => {
    const { loanId } = await overdueLoan();
    const result = await t.mutation(internal.automation.markReminder, {
      loanId,
      dayKey: "1999-01-01",
      status: "delivered",
    });
    expect(result.ok).toBe(false);
  });

  test("recording the same notification twice leaves one row", async () => {
    const { loanId } = await overdueLoan();
    const first = await t.mutation(internal.automation.recordNotification, {
      eventId: "evt_dup",
      loanId,
      channel: "log",
      summary: "Request sent to Andre",
    });
    const second = await t.mutation(internal.automation.recordNotification, {
      eventId: "evt_dup",
      loanId,
      channel: "log",
      summary: "Request sent to Andre",
    });
    expect(first.duplicate).toBe(false);
    expect(second.duplicate).toBe(true);
    const rows = await t.run(async (ctx) => ctx.db.query("notifications").collect());
    expect(rows).toHaveLength(1);
  });

  test("a replayed webhook event id is refused the second time", async () => {
    const first = await t.mutation(internal.automation.claimWebhookEvent, {
      eventId: "evt_replay",
      kind: "overdue-sweep",
    });
    const second = await t.mutation(internal.automation.claimWebhookEvent, {
      eventId: "evt_replay",
      kind: "overdue-sweep",
    });
    expect(first.claimed).toBe(true);
    expect(second.claimed).toBe(false);
  });

  test("the same incident is recorded once per event id", async () => {
    const first = await t.mutation(internal.automation.recordIncident, {
      workflow: "LendLoop — notify",
      eventId: "exec_42",
      message: "SMTP connection refused",
    });
    const second = await t.mutation(internal.automation.recordIncident, {
      workflow: "LendLoop — notify",
      eventId: "exec_42",
      message: "SMTP connection refused",
    });
    expect(first.duplicate).toBe(false);
    expect(second.duplicate).toBe(true);
    const rows = await t.run(async (ctx) => ctx.db.query("incidents").collect());
    expect(rows).toHaveLength(1);
  });
});

describe("outbox failure handling", () => {
  test("a delivery failure retries with backoff and goes dead after three", async () => {
    const { loanId } = await (async () => {
      const users = await seedUsers(t);
      const toolId = await createTool(andre, "Andre's flaky drill");
      const loanId = await t.run(async (ctx) =>
        ctx.db.insert("loans", {
          toolId,
          ownerId: users.andre,
          borrowerId: users.maya,
          startDate: utc(1),
          endDate: utc(2),
          status: "pending",
          requestedAt: Date.now(),
          createdAt: Date.now(),
        }),
      );
      return { loanId };
    })();

    const eventId = await t.run(async (ctx) => {
      const id = await ctx.db.insert("automationEvents", {
        eventId: "evt_dead",
        type: "loan.requested",
        loanId,
        body: JSON.stringify({ eventId: "evt_dead", type: "loan.requested" }),
        status: "pending",
        attempts: 0,
        nextAttemptAt: Date.now(),
        createdAt: Date.now(),
      });
      return id;
    });
    expect(eventId).toBeTruthy();

    await t.action(internal.automation.deliver, { eventId: "evt_dead" });
    let event = await t.run(async (ctx) =>
      ctx.db
        .query("automationEvents")
        .withIndex("by_event", (q) => q.eq("eventId", "evt_dead"))
        .unique(),
    );
    expect(event?.status).toBe("failed");
    expect(event?.attempts).toBe(1);
    expect(event?.lastError).toContain("not configured");

    await t.action(internal.automation.deliver, { eventId: "evt_dead" });
    await t.action(internal.automation.deliver, { eventId: "evt_dead" });
    event = await t.run(async (ctx) =>
      ctx.db
        .query("automationEvents")
        .withIndex("by_event", (q) => q.eq("eventId", "evt_dead"))
        .unique(),
    );
    expect(event?.status).toBe("dead");
    expect(event?.attempts).toBe(3);

    await t.action(internal.automation.deliver, { eventId: "evt_dead" });
    event = await t.run(async (ctx) =>
      ctx.db
        .query("automationEvents")
        .withIndex("by_event", (q) => q.eq("eventId", "evt_dead"))
        .unique(),
    );
    expect(event?.attempts).toBe(3);
  });
});

describe("identity provisioning", () => {
  test("queries return null before a user row exists", async () => {
    expect(await t.query(api.users.me, {})).toBeNull();
    expect(await t.withIdentity(jonas).query(api.users.me, {})).toBeNull();
  });

  test("ensure refuses an anonymous call", async () => {
    expect(await errorCode(t.mutation(api.users.ensure, {}))).toBe("UNAUTHENTICATED");
  });

  test("a signed-in stranger querying before provisioning is told to sign in", async () => {
    expect(
      await errorCode(t.withIdentity(jonas).query(api.tools.listMine, {})),
    ).toBe("UNAUTHENTICATED");
  });

  test("the first ensure call provisions a plain user", async () => {
    const me = await t.withIdentity(maya).mutation(api.users.ensure, {});
    expect(me).toMatchObject({
      role: "user",
      trustedLender: false,
      displayName: "Maya Naidoo",
    });
    expect(
      await t.withIdentity(maya).query(api.users.me, {}),
    ).toMatchObject({ email: "maya@lendloop.dev" });
  });

  test("an email in LENDLOOP_ADMIN_EMAILS is promoted on first sign-in", async () => {
    process.env.LENDLOOP_ADMIN_EMAILS = "boss@lendloop.dev";
    const boss = {
      tokenIdentifier: "seed|boss",
      subject: "seed_boss",
      email: "Boss@lendloop.dev",
      name: "Boss",
    };
    const me = await t.withIdentity(boss).mutation(api.users.ensure, {});
    expect(me.role).toBe("admin");
  });

  test("an identity without a name or email still gets a display name", async () => {
    const anon = {
      tokenIdentifier: "seed|noemail",
      subject: "seed_noemail",
      name: "",
    };
    const me = await t.withIdentity(anon).mutation(api.users.ensure, {});
    expect(me.displayName).toBeTruthy();
  });
});

describe("availability is derived from open loans", () => {
  test("a loan covering today marks the tool busy until it ends", async () => {
    await seedUsers(t);
    const toolId = await createTool(andre, "Andre's busy drill");
    const { loanId } = await t.withIdentity(maya).mutation(api.loans.request, {
      toolId,
      startDate: utc(0),
      endDate: utc(2),
    });
    await t.withIdentity(andre).mutation(api.loans.decide, {
      loanId,
      decision: "approve",
    });

    const [row] = await boardPage(t);
    expect(row.availableNow).toBe(false);
    expect(row.busyUntil).toBe(utc(2));

    const mine = await t.withIdentity(andre).query(api.tools.listMine, {});
    expect(mine[0].availableNow).toBe(false);
  });

  test("one busy listing does not mark its neighbours busy", async () => {
    await seedUsers(t);
    const busy = await createTool(andre, "Busy ladder");
    await createTool(andre, "Free ladder");
    const { loanId } = await t.withIdentity(maya).mutation(api.loans.request, {
      toolId: busy,
      startDate: utc(0),
      endDate: utc(1),
    });
    await t.withIdentity(andre).mutation(api.loans.decide, {
      loanId,
      decision: "approve",
    });

    const board = await boardPage(t);
    const busyRow = board.find((row) => row.name === "Busy ladder");
    const freeRow = board.find((row) => row.name === "Free ladder");
    expect(busyRow?.availableNow).toBe(false);
    expect(freeRow?.availableNow).toBe(true);
    expect(freeRow?.busyUntil).toBeNull();
  });

  test("a loan that already ended does not keep a tool busy", async () => {
    const users = await seedUsers(t);
    const toolId = await createTool(andre, "Overdue tent");
    await t.run(async (ctx) =>
      ctx.db.insert("loans", {
        toolId,
        ownerId: users.andre,
        borrowerId: users.maya,
        startDate: utc(-4),
        endDate: utc(-1),
        status: "active",
        requestedAt: Date.now(),
        createdAt: Date.now(),
      }),
    );

    const [row] = await boardPage(t);
    expect(row.availableNow).toBe(true);
    expect(row.busyUntil).toBeNull();
  });

  test("a truncated scan still reports a busy listing as busy", async () => {
    const users = await seedUsers(t);
    const target = await createTool(andre, "Target shelter");
    const filler = await createTool(andre, "Filler rack");
    await t.run(async (ctx) => {
      const now = Date.now();
      const loan = (toolId: Id<"tools">, start: string, end: string) =>
        ctx.db.insert("loans", {
          toolId,
          ownerId: users.andre,
          borrowerId: users.maya,
          startDate: start,
          endDate: end,
          status: "approved",
          requestedAt: now,
          createdAt: now,
        });
      // A removed listing's booking fills the scan and must be ignored, not counted.
      const retired = await ctx.db.insert("tools", {
        ownerId: users.andre,
        name: "Retired ladder",
        category: "other",
        condition: "good",
        description: "No longer listed.",
        status: "removed",
        createdAt: now,
      });
      await loan(retired, utc(0), utc(0));
      for (let i = 0; i < 999; i++) await loan(filler, utc(0), utc(0));
      // Sorted last, so the 1000-row window closes before this booking appears.
      await loan(target, utc(-1), utc(2));
    });

    const board = await boardPage(t);
    const row = board.find((entry) => entry.name === "Target shelter");
    expect(row?.availableNow).toBe(false);
    expect(row?.busyUntil).toBe(utc(2));
  });
});

describe("HTTP automation routes", () => {
  test("health is public and data-free", async () => {
    const response = await t.fetch("/health");
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ ok: true, service: "lendloop" });
  });

  test("an unsigned automation call is rejected", async () => {
    const response = await t.fetch("/automation/overdue");
    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({ error: "missing_header" });
  });

  test("a signed sweep issues a reminder and a replay is refused", async () => {
    const users = await seedUsers(t);
    const toolId = await createTool(andre, "Andre's overdue tent");
    await t.run(async (ctx) =>
      ctx.db.insert("loans", {
        toolId,
        ownerId: users.andre,
        borrowerId: users.maya,
        startDate: utc(-4),
        endDate: utc(-1),
        status: "active",
        requestedAt: Date.now(),
        createdAt: Date.now(),
      }),
    );

    const { sign } = await import("./lib/hmac.js");
    const secret = process.env.LENDLOOP_INBOUND_SECRET as string;
    const timestamp = Math.floor(Date.now() / 1000).toString();
    const request = async (eventId: string) => {
      const signature = await sign(secret, timestamp, "");
      return t.fetch("/automation/overdue", {
        method: "GET",
        headers: {
          "x-lendloop-timestamp": timestamp,
          "x-lendloop-event-id": eventId,
          "x-lendloop-signature": `v1=${signature}`,
        },
      });
    };

    const ok = await request("evt_sweep_1");
    expect(ok.status).toBe(200);
    const body = (await ok.json()) as { rows: unknown[] };
    expect(body.rows).toHaveLength(1);

    const replay = await request("evt_sweep_1");
    expect(replay.status).toBe(409);
    expect(await replay.json()).toEqual({ error: "replayed" });
  });

  async function post(
    path: string,
    body: string,
    opts: {
      signedBody?: string;
      eventId?: string;
      timestamp?: string;
      secret?: string;
    } = {},
  ) {
    const { sign } = await import("./lib/hmac.js");
    const secret = opts.secret ?? (process.env.LENDLOOP_INBOUND_SECRET as string);
    const timestamp =
      opts.timestamp ?? Math.floor(Date.now() / 1000).toString();
    const signature = await sign(secret, timestamp, opts.signedBody ?? body);
    return t.fetch(path, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-lendloop-timestamp": timestamp,
        "x-lendloop-event-id": opts.eventId ?? "evt_post",
        "x-lendloop-signature": `v1=${signature}`,
      },
      body,
    });
  }

  test("a body changed after signing is refused", async () => {
    const response = await post(
      "/automation/incidents",
      JSON.stringify({ workflow: "w", message: "tampered" }),
      { signedBody: JSON.stringify({ workflow: "w", message: "original" }) },
    );
    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({ error: "bad_sig" });
  });

  test("a timestamp outside the freshness window is refused", async () => {
    const stale = (Math.floor(Date.now() / 1000) - 400).toString();
    const response = await post(
      "/automation/incidents",
      JSON.stringify({ workflow: "w", message: "old" }),
      { timestamp: stale },
    );
    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({ error: "stale" });
  });

  test("a signature from the wrong secret is refused", async () => {
    const response = await post(
      "/automation/incidents",
      JSON.stringify({ workflow: "w", message: "forged" }),
      { secret: "not-the-inbound-secret" },
    );
    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({ error: "bad_sig" });
  });

  test("a malformed incident does not burn its event id", async () => {
    const invalid = await post("/automation/incidents", "{}", {
      eventId: "evt_incident_retry",
    });
    expect(invalid.status).toBe(422);

    const valid = await post(
      "/automation/incidents",
      JSON.stringify({ workflow: "LendLoop — notify", message: "SMTP down" }),
      { eventId: "evt_incident_retry" },
    );
    expect(valid.status).toBe(200);
    expect(await valid.json()).toEqual({ ok: true, duplicate: false });

    const rows = await t.run(async (ctx) => ctx.db.query("incidents").collect());
    expect(rows).toHaveLength(1);
  });
});

describe("abuse and recovery guards", () => {
  test("a borrower cannot stack more than five open requests", async () => {
    await seedUsers(t);
    const toolId = await createTool(andre, "Stacking drill");
    for (let day = 1; day <= 5; day++) {
      await t.withIdentity(maya).mutation(api.loans.request, {
        toolId,
        startDate: utc(day),
        endDate: utc(day),
      });
    }
    const sixth = await errorCode(
      t.withIdentity(maya).mutation(api.loans.request, {
        toolId,
        startDate: utc(30),
        endDate: utc(31),
      }),
    );
    expect(sixth).toBe("LIMIT_REACHED");
  });

  test("the public board pages instead of returning everything", async () => {
    const users = await seedUsers(t);
    await t.run(async (ctx) => {
      const now = Date.now();
      for (let i = 0; i < 51; i++) {
        await ctx.db.insert("tools", {
          ownerId: users.andre,
          name: `Bulk tool ${i}`,
          category: "other",
          condition: "good",
          description: "Seeded to prove the board pages.",
          status: "active",
          createdAt: now,
        });
      }
    });

    const first = await t.query(api.tools.listPublic, {
      paginationOpts: { numItems: 50, cursor: null },
    });
    expect(first.page).toHaveLength(50);
    expect(first.isDone).toBe(false);

    const second = await t.query(api.tools.listPublic, {
      paginationOpts: { numItems: 50, cursor: first.continueCursor },
    });
    expect(second.page).toHaveLength(1);
    expect(second.isDone).toBe(true);
  });

  test("admin lists page too", async () => {
    await seedUsers(t);
    const toolId = await createTool(andre, "Paged drill");
    for (let day = 1; day <= 3; day++) {
      await t.withIdentity(maya).mutation(api.loans.request, {
        toolId,
        startDate: utc(day),
        endDate: utc(day),
      });
    }

    const firstLoans = await t
      .withIdentity(admin)
      .query(api.admin.listAllLoans, {
        paginationOpts: { numItems: 2, cursor: null },
      });
    expect(firstLoans.page).toHaveLength(2);
    expect(firstLoans.isDone).toBe(false);

    const firstUsers = await t
      .withIdentity(admin)
      .query(api.admin.listUsers, {
        paginationOpts: { numItems: 3, cursor: null },
      });
    expect(firstUsers.page).toHaveLength(3);
    expect(firstUsers.isDone).toBe(false);
  });

  test("an admin can requeue a dead letter once", async () => {
    await seedUsers(t);
    await t.run(async (ctx) => {
      const now = Date.now();
      await ctx.db.insert("automationEvents", {
        eventId: "evt_dead",
        type: "loan.requested",
        body: "{}",
        status: "dead",
        attempts: 3,
        nextAttemptAt: now,
        lastError: "n8n responded 500",
        createdAt: now,
      });
    });

    expect(
      await errorCode(
        t.withIdentity(maya).mutation(api.admin.requeueEvent, {
          eventId: "evt_dead",
        }),
      ),
    ).toBe("FORBIDDEN");

    await t
      .withIdentity(admin)
      .mutation(api.admin.requeueEvent, { eventId: "evt_dead" });
    const requeued = await t.run(async (ctx) =>
      ctx.db
        .query("automationEvents")
        .withIndex("by_event", (q) => q.eq("eventId", "evt_dead"))
        .unique(),
    );
    expect(requeued?.status).toBe("pending");
    expect(requeued?.attempts).toBe(0);
    expect(requeued?.lastError).toBeUndefined();

    expect(
      await errorCode(
        t.withIdentity(admin).mutation(api.admin.requeueEvent, {
          eventId: "evt_dead",
        }),
      ),
    ).toBe("CONFLICT");
  });

  test("retention prunes only rows past their window", async () => {
    const now = Date.now();
    await t.run(async (ctx) => {
      await ctx.db.insert("webhookEvents", {
        eventId: "old",
        kind: "overdue-sweep",
        receivedAt: now - 40 * 86_400_000,
      });
      await ctx.db.insert("webhookEvents", {
        eventId: "fresh",
        kind: "overdue-sweep",
        receivedAt: now,
      });
      await ctx.db.insert("notifications", {
        eventId: "old",
        channel: "log",
        summary: "old",
        deliveredAt: now - 100 * 86_400_000,
      });
      await ctx.db.insert("notifications", {
        eventId: "fresh",
        channel: "log",
        summary: "fresh",
        deliveredAt: now,
      });
      await ctx.db.insert("incidents", {
        workflow: "w",
        message: "old",
        createdAt: now - 100 * 86_400_000,
      });
      await ctx.db.insert("incidents", {
        workflow: "w",
        message: "fresh",
        createdAt: now,
      });
    });

    const removed = await t.mutation(internal.automation.prune, {});
    expect(removed).toEqual({
      webhookEvents: 1,
      notifications: 1,
      incidents: 1,
    });

    const left = await t.run(async (ctx) => ({
      replay: await ctx.db.query("webhookEvents").collect(),
      receipts: await ctx.db.query("notifications").collect(),
      incidents: await ctx.db.query("incidents").collect(),
    }));
    expect(left.replay.map((row) => row.eventId)).toEqual(["fresh"]);
    expect(left.receipts.map((row) => row.eventId)).toEqual(["fresh"]);
    expect(left.incidents.map((row) => row.message)).toEqual(["fresh"]);
  });

  test("the watchdog reports a missing sweep once per day", async () => {
    await t.mutation(internal.automation.checkSweep, {});
    const first = await t.run(async (ctx) =>
      ctx.db.query("incidents").collect(),
    );
    expect(first).toHaveLength(1);
    expect(first[0].message).toBe("overdue sweep has never run");

    await t.mutation(internal.automation.checkSweep, {});
    const second = await t.run(async (ctx) =>
      ctx.db.query("incidents").collect(),
    );
    expect(second).toHaveLength(1);
  });

  test("the watchdog stays quiet while sweeps are landing", async () => {
    await t.run(async (ctx) =>
      ctx.db.insert("webhookEvents", {
        eventId: "evt_sweep",
        kind: "overdue-sweep",
        receivedAt: Date.now(),
      }),
    );
    await t.mutation(internal.automation.checkSweep, {});
    const incidents = await t.run(async (ctx) =>
      ctx.db.query("incidents").collect(),
    );
    expect(incidents).toHaveLength(0);
  });

  test("the watchdog reports a sweep that stopped landing", async () => {
    await t.run(async (ctx) =>
      ctx.db.insert("webhookEvents", {
        eventId: "evt_stale_sweep",
        kind: "overdue-sweep",
        receivedAt: Date.now() - 30 * 3_600_000,
      }),
    );
    await t.mutation(internal.automation.checkSweep, {});
    const incidents = await t.run(async (ctx) =>
      ctx.db.query("incidents").collect(),
    );
    expect(incidents).toHaveLength(1);
    expect(incidents[0].message).toContain("has not run since");
  });
});
