/**
 * Local tests for Mbah Dukun Digital.
 * Spawns the real server on a random port with a temp data dir and
 * exercises the public endpoints. Run with: npm test
 */
import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

async function startServer(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mbah-test-"));
  const port = 18000 + Math.floor(Math.random() * 1000);
  const child = spawn(process.execPath, ["src/server.mjs"], {
    cwd: ROOT,
    env: { ...process.env, PORT: String(port), MBAH_DATA_DIR: dir },
    stdio: ["ignore", "pipe", "pipe"],
  });
  t.after(() => {
    child.kill();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  const base = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 50; i++) {
    try {
      const res = await fetch(`${base}/healthz`);
      if (res.ok) return base;
    } catch {
      // not up yet
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error("server did not start");
}

test("healthz and connected", async (t) => {
  const base = await startServer(t);
  const h = await (await fetch(`${base}/healthz`)).json();
  assert.equal(h.ok, true);
  assert.equal(h.service, "mbah-dukun-digital");
  const c = await (await fetch(`${base}/connected`)).json();
  assert.equal(c.ok, true);
  assert.equal(c.connectors.llm.configured, true); // Groq default base URL
  assert.equal(c.connectors.pinecone.configured, false);
  assert.equal(c.connectors.jev.configured, false);
  assert.ok(["Legi", "Pahing", "Pon", "Wage", "Kliwon"].includes(c.pasaran.pasaran));
  assert.equal(typeof c.pasaran.sacred, "boolean");
  assert.equal(typeof c.pasaran.fridayKliwon, "boolean");
  assert.equal(c.fortunes.total, 0);
});

test("ask returns a template fortune with no env set", async (t) => {
  const base = await startServer(t);
  const res = await fetch(`${base}/api/ask`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ question: "Will I find my lost socks?" }),
  });
  assert.equal(res.status, 201);
  const f = await res.json();
  assert.equal(f.source, "template");
  assert.equal(f.confidence_source, "spirits");
  assert.ok(f.confidence >= 41 && f.confidence <= 97);
  assert.ok(f.fortune.length > 40);
  assert.match(f.target_date, /^\d{4}-\d{2}-\d{2}$/);
  assert.ok(["Legi", "Pahing", "Pon", "Wage", "Kliwon"].includes(f.pasaran.pasaran));
  assert.equal(typeof f.pasaran.sacred, "boolean");
  const board = await (await fetch(`${base}/api/board`)).json();
  assert.equal(board.tally.total, 1);
  assert.equal(board.tally.pending, 1);
});

test("bogus LLM base URL falls back to templates, no crash", async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mbah-test-"));
  const port = 19000 + Math.floor(Math.random() * 900);
  const child = spawn(process.execPath, ["src/server.mjs"], {
    cwd: ROOT,
    env: {
      ...process.env,
      PORT: String(port),
      MBAH_DATA_DIR: dir,
      LLM_BASE_URL: "http://127.0.0.1:9/does-not-exist",
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  t.after(() => {
    child.kill();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  const base = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 50; i++) {
    try {
      const res = await fetch(`${base}/healthz`);
      if (res.ok) break;
    } catch {
      // not up yet
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  const res = await fetch(`${base}/api/ask`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ question: "Will it rain tomorrow?" }),
  });
  assert.equal(res.status, 201);
  const f = await res.json();
  assert.equal(f.source, "template");
});

test("recall shows a previous fortune on a similar question", async (t) => {
  const base = await startServer(t);
  await fetch(`${base}/api/ask`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ question: "Will my bicycle ever get fixed?" }),
  });
  const res = await fetch(`${base}/api/ask`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ question: "When will my bicycle be fixed?" }),
  });
  const f = await res.json();
  assert.ok(f.recalled, "expected a recalled fortune");
  // The match is on the earlier question ("bicycle"), not the fortune text.
  assert.match(f.recalled.question, /bicycle/i);
  assert.ok(f.recalled.fortune.length > 40);
});

test("ask validation rejects empty questions", async (t) => {
  const base = await startServer(t);
  const res = await fetch(`${base}/api/ask`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ question: "hi" }),
  });
  assert.equal(res.status, 400);
});
