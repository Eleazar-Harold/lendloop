#!/usr/bin/env node
// Static checks for the exported n8n workflows: structure, secret hygiene, HMAC shape.
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import assert from "node:assert/strict";

const dir = join(process.cwd(), "n8n");
const files = readdirSync(dir).filter((name) => name.endsWith(".json")).sort();
assert.ok(files.length >= 3, `expected 3 workflows, found ${files.length}`);

const ERROR_WORKFLOW_ID = "LendLoopError01";
const ALLOWED_ENV = new Set([
  "LENDLOOP_OUTBOUND_SECRET",
  "LENDLOOP_INBOUND_SECRET",
  "LENDLOOP_CONVEX_SITE_URL",
  "NOTIFY_CHANNEL",
  "NOTIFY_FROM",
]);
const SECRET_PATTERNS = [
  /\bsk_(test|live)_[A-Za-z0-9]/,
  /\bpk_(test|live)_[A-Za-z0-9]/,
  /\b[A-Fa-f0-9]{64}\b/,
  /change_me/,
  /password\s*[:=]\s*["'][^"']+/i,
];

let checkedNodes = 0;
let signingNodes = 0;
const workflows = [];

for (const file of files) {
  const raw = readFileSync(join(dir, file), "utf8");
  for (const pattern of SECRET_PATTERNS) {
    assert.ok(!pattern.test(raw), `${file}: possible secret material (${pattern})`);
  }

  const workflow = JSON.parse(raw);
  assert.ok(workflow.name, `${file}: missing name`);
  assert.ok(Array.isArray(workflow.nodes) && workflow.nodes.length > 0, `${file}: no nodes`);

  const names = workflow.nodes.map((node) => node.name);
  assert.equal(new Set(names).size, names.length, `${file}: duplicate node names`);

  const isErrorWorkflow = workflow.nodes.some((node) => node.type === "n8n-nodes-base.errorTrigger");
  if (!isErrorWorkflow) {
    assert.equal(
      workflow.settings?.errorWorkflow,
      ERROR_WORKFLOW_ID,
      `${file}: must point at the error workflow`,
    );
  }

  for (const [name, branches] of Object.entries(workflow.connections ?? {})) {
    assert.ok(names.includes(name), `${file}: connection from unknown node ${name}`);
    for (const branch of branches.main ?? []) {
      for (const link of branch ?? []) {
        assert.ok(names.includes(link.node), `${file}: ${name} links to unknown node ${link.node}`);
      }
    }
  }

  for (const node of workflow.nodes) {
    checkedNodes += 1;
    if (node.type === "n8n-nodes-base.webhook") {
      assert.ok(
        String(node.parameters?.path ?? "").startsWith("lendloop/"),
        `${file}: webhook path must be namespaced`,
      );
      assert.equal(node.parameters?.options?.rawBody, true, `${file}: webhook must keep the raw body`);
    }

    if (node.type === "n8n-nodes-base.httpRequest") {
      const url = String(node.parameters?.url ?? "");
      assert.ok(url.includes("$json.url") || url.includes("$env."), `${file}: ${node.name} has a literal URL`);
      assert.ok(!/^https?:\/\//.test(url), `${file}: ${node.name} hardcodes a URL`);
    }

    if (node.type === "n8n-nodes-base.code") {
      const code = String(node.parameters?.jsCode ?? "");
      const envRefs = [...code.matchAll(/\$env\.([A-Z0-9_]+)/g)].map((match) => match[1]);
      for (const name of envRefs) {
        assert.ok(ALLOWED_ENV.has(name), `${file}: ${node.name} reads unexpected env ${name}`);
      }
      const signs = code.includes("createHmac('sha256'");
      if (signs) {
        signingNodes += 1;
        assert.ok(
          /\.update\(timestamp \+ '\.' \+ (body|raw)\)/.test(code) ||
            code.includes(".update(timestamp + '.')"),
          `${file}: ${node.name} signs something other than timestamp + '.' + raw body`,
        );
        assert.ok(code.includes("digest('hex')"), `${file}: ${node.name} must emit hex`);
      }
      if (node.name === "Verify HMAC") {
        assert.ok(code.includes("timingSafeEqual"), `${file}: verifier must compare in constant time`);
        assert.ok(code.includes("> 300"), `${file}: verifier must enforce the freshness window`);
      }
    }
  }

  workflows.push(workflow);
}

assert.equal(signingNodes, 5, `expected 5 HMAC nodes, found ${signingNodes}`);
assert.equal(workflows.length, 3, "expected exactly three workflows");
assert.ok(
  workflows.some((workflow) => workflow.id === ERROR_WORKFLOW_ID),
  "error workflow id must match the references",
);

console.log(`ok — ${files.length} workflows, ${checkedNodes} nodes, ${signingNodes} signing nodes`);
