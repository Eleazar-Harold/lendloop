#!/usr/bin/env node
// Proves the shipped n8n Code nodes and the checked-in vectors agree on the HMAC rule.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createHmac, timingSafeEqual } from "node:crypto";
import { createRequire } from "node:module";
import assert from "node:assert/strict";

const require = createRequire(import.meta.url);
const vector = JSON.parse(readFileSync(join(process.cwd(), "test-vectors/hmac.json"), "utf8"));
const workflow = JSON.parse(
  readFileSync(join(process.cwd(), "n8n/lendloop-notify.json"), "utf8"),
);
const codeOf = (name) => {
  const node = workflow.nodes.find((candidate) => candidate.name === name);
  assert.ok(node, `missing node ${name}`);
  return node.parameters.jsCode;
};

const canonical = (timestamp, body) => `${timestamp}.${body}`;

// 1. node:crypto reproduces the committed vector.
const expected = createHmac("sha256", vector.secret).update(canonical(vector.timestamp, vector.rawBody)).digest("hex");
assert.equal(expected, vector.signature, "node:crypto must reproduce the committed vector");

// 2. The workflow's own verifier accepts a correctly signed request.
const runCode = (code, input, env, nowMs) => {
  const fakeDate = { now: () => nowMs };
  const fn = new Function("$env", "$input", "require", "Date", code);
  return fn(env, { first: () => ({ json: input }) }, require, fakeDate);
};

const nowMs = Number(vector.timestamp) * 1000;
const signature = createHmac("sha256", vector.secret)
  .update(canonical(vector.timestamp, vector.rawBody))
  .digest("hex");
const headers = {
  "x-lendloop-signature": `v1=${signature}`,
  "x-lendloop-timestamp": vector.timestamp,
  "x-lendloop-event-id": "evt_parity_001",
};
const baseItem = { body: vector.rawBody, headers };
const env = { LENDLOOP_OUTBOUND_SECRET: vector.secret, NOTIFY_CHANNEL: "log" };

const accepted = runCode(codeOf("Verify HMAC"), baseItem, env, nowMs)[0].json;
assert.equal(accepted.valid, true, `shipped verifier rejected a valid signature: ${accepted.reason}`);
assert.equal(accepted.payload.type, "loan.requested");

const tampered = runCode(
  codeOf("Verify HMAC"),
  { ...baseItem, body: vector.rawBody.replace("Bosch", "Bosch!") },
  env,
  nowMs,
)[0].json;
assert.equal(tampered.valid, false, "shipped verifier accepted a tampered body");

const stale = runCode(codeOf("Verify HMAC"), baseItem, env, nowMs + 301_000)[0].json;
assert.equal(stale.valid, false, "shipped verifier accepted a stale timestamp");
assert.match(stale.reason, /stale/);

// 3. The workflow's own signer produces a signature the canonical rule verifies.
const signed = runCode(
  codeOf("Sign write-back"),
  {
    eventId: "evt_parity_002",
    loanId: "jd7abc123",
    channel: "log",
    summary: "Maya requested the Bosch hammer drill",
  },
  env,
  nowMs,
)[0].json;
const recomputed = createHmac("sha256", vector.secret)
  .update(canonical(signed.headers["x-lendloop-timestamp"], signed.body))
  .digest("hex");
assert.equal(
  signed.headers["x-lendloop-signature"],
  `v1=${recomputed}`,
  "workflow signer and node:crypto disagree",
);
assert.ok(
  timingSafeEqual(Buffer.from(recomputed, "hex"), Buffer.from(recomputed, "hex")),
  "sanity: buffers comparable",
);

// 4. The canonical rule is what the TypeScript module documents.
const hmacSource = readFileSync(join(process.cwd(), "convex/lib/hmac.ts"), "utf8");
assert.ok(
  hmacSource.includes("${timestamp}.${rawBody}"),
  "convex/lib/hmac.ts must use the same canonical string",
);

console.log("ok — HMAC parity across vector, n8n Code nodes and convex/lib/hmac.ts");
