import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import {
  DEFAULT_TOLERANCE_SEC,
  canonical,
  isFresh,
  sign,
  verifyRequest,
  verifySig,
} from "./hmac.js";

type Vector = {
  secret: string;
  timestamp: string;
  rawBody: string;
  signature: string;
};

const vector: Vector = JSON.parse(
  readFileSync(join(process.cwd(), "test-vectors/hmac.json"), "utf8"),
);

function signedRequest(
  rawBody: string,
  overrides: {
    secret?: string;
    timestamp?: string;
    eventId?: string;
    signature?: string;
    omit?: "signature" | "timestamp" | "eventId";
  } = {},
): Request {
  const timestamp =
    overrides.timestamp ?? Math.floor(Date.now() / 1000).toString();
  const headers = new Headers({
    "content-type": "application/json",
    "x-lendloop-timestamp": timestamp,
    "x-lendloop-event-id": overrides.eventId ?? "evt_live_001",
    "x-lendloop-signature":
      overrides.signature ?? `v1=${vector.signature}`,
  });
  if (overrides.omit) headers.delete(`x-lendloop-${overrides.omit}`);
  return new Request("https://example.test/automation/notifications", {
    method: "POST",
    headers,
    body: rawBody,
  });
}

describe("hmac.canonical string", () => {
  test("is timestamp, a dot, then the raw body", () => {
    expect(canonical("123", '{"a":1}')).toBe('123.{"a":1}');
  });
});

describe("hmac.matches the checked-in test vectors", () => {
  test("signing reproduces the committed signature", async () => {
    expect(await sign(vector.secret, vector.timestamp, vector.rawBody)).toBe(
      vector.signature,
    );
  });

  test("verification accepts the committed signature, with or without v1=", async () => {
    await expect(
      verifySig(vector.secret, vector.signature, vector.timestamp, vector.rawBody),
    ).resolves.toBe(true);
    await expect(
      verifySig(vector.secret, `v1=${vector.signature}`, vector.timestamp, vector.rawBody),
    ).resolves.toBe(true);
  });
});

describe("hmac.rejects tampering, staleness and wrong keys", () => {
  test("a one-byte body change fails verification", async () => {
    const tampered = vector.rawBody.replace("Bosch", "Bosch!");
    await expect(
      verifySig(vector.secret, vector.signature, vector.timestamp, tampered),
    ).resolves.toBe(false);
  });

  test("a different secret fails verification", async () => {
    await expect(
      verifySig("another-secret", vector.signature, vector.timestamp, vector.rawBody),
    ).resolves.toBe(false);
  });

  test("re-serialised JSON is not the same bytes, so it fails", async () => {
    const reserialised = JSON.stringify(JSON.parse(vector.rawBody), null, 2);
    await expect(
      verifySig(vector.secret, vector.signature, vector.timestamp, reserialised),
    ).resolves.toBe(false);
  });

  test("timestamps outside the window are stale", () => {
    const now = 1_733_904_000_000;
    expect(isFresh(1_733_904_000, now)).toBe(true);
    expect(isFresh(1_733_904_000 + DEFAULT_TOLERANCE_SEC, now)).toBe(true);
    expect(isFresh(1_733_904_000 + DEFAULT_TOLERANCE_SEC + 1, now)).toBe(false);
    expect(isFresh(1_733_904_000 - DEFAULT_TOLERANCE_SEC - 1, now)).toBe(false);
    expect(isFresh(Number.NaN, now)).toBe(false);
  });
});

describe("hmac.verifyRequest", () => {
  test("accepts a correctly signed request and returns the raw body", async () => {
    const timestamp = Math.floor(Date.now() / 1000).toString();
    const signature = await sign(vector.secret, timestamp, vector.rawBody);
    const result = await verifyRequest(
      signedRequest(vector.rawBody, { timestamp, signature: `v1=${signature}` }),
      [vector.secret],
    );
    expect(result).toMatchObject({ ok: true, rawBody: vector.rawBody });
  });

  test("rejects a missing header", async () => {
    const result = await verifyRequest(
      signedRequest(vector.rawBody, { omit: "signature" }),
      [vector.secret],
    );
    expect(result).toEqual({ ok: false, error: "missing_header" });
  });

  test("rejects a signature that is not hex of the right length", async () => {
    const result = await verifyRequest(
      signedRequest(vector.rawBody, { signature: "v1=not-hex" }),
      [vector.secret],
    );
    expect(result).toEqual({ ok: false, error: "malformed_signature" });
  });

  test("rejects a stale timestamp", async () => {
    const timestamp = "1700000000";
    const signature = await sign(vector.secret, timestamp, vector.rawBody);
    const result = await verifyRequest(
      signedRequest(vector.rawBody, { timestamp, signature: `v1=${signature}` }),
      [vector.secret],
    );
    expect(result).toEqual({ ok: false, error: "stale" });
  });

  test("rejects a timestamp that is not plain digits", async () => {
    const timestamp = "not-a-unix-time";
    const signature = await sign(vector.secret, timestamp, vector.rawBody);
    const result = await verifyRequest(
      signedRequest(vector.rawBody, { timestamp, signature: `v1=${signature}` }),
      [vector.secret],
    );
    expect(result).toEqual({ ok: false, error: "stale" });
  });

  test("rejects a body changed after signing", async () => {
    const timestamp = Math.floor(Date.now() / 1000).toString();
    const signature = await sign(vector.secret, timestamp, vector.rawBody);
    const result = await verifyRequest(
      signedRequest(`${vector.rawBody} `, { timestamp, signature: `v1=${signature}` }),
      [vector.secret],
    );
    expect(result).toEqual({ ok: false, error: "bad_sig" });
  });
});
