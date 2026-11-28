/**
 * Mbah Dukun Digital — HTTP server (pure node:http, zero runtime deps).
 * A Javanese dukun fortune-telling agent for Fly.io Hacksgiving 2026.
 * Designed for Fly.io Sprites sleep-to-zero / wake-on-HTTP on port 8080.
 */

import http from "node:http";
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  initDb,
  insertFortune,
  getFortune,
  listFortunes,
  recallFortune,
  voteFortune,
  getTally,
  publicFortune,
} from "./db.mjs";
import {
  templateFortune,
  spiritsConfidence,
  llmFortune,
  LLM_MODEL,
  jevConfidence,
  pineconeRecall,
  pineconeStore,
  connectorStatus,
  pasaranInfo,
} from "./fortune.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, "..");
const PUBLIC_DIR = path.join(ROOT_DIR, "public");

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
};

function sendJson(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(body),
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
  });
  res.end(body);
}

async function readBody(req, limit = 64 * 1024) {
  const chunks = [];
  let total = 0;
  for await (const chunk of req) {
    total += chunk.length;
    if (total > limit) {
      const err = new Error("Payload too large");
      err.statusCode = 413;
      throw err;
    }
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

function safeResolve(baseDir, relPath) {
  const cleaned = decodeURIComponent(relPath).replace(/^\/+/, "");
  const resolved = path.resolve(baseDir, cleaned);
  if (!resolved.startsWith(path.resolve(baseDir) + path.sep) && resolved !== path.resolve(baseDir)) {
    return null;
  }
  return resolved;
}

async function serveStatic(req, res, pathname) {
  const rel = pathname === "/" ? "index.html" : pathname;
  const filePath = safeResolve(PUBLIC_DIR, rel);
  if (!filePath || !fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
    return false;
  }
  const ext = path.extname(filePath).toLowerCase();
  const mime = MIME_TYPES[ext] || "application/octet-stream";
  const stream = fs.createReadStream(filePath);
  stream.on("error", () => {
    if (!res.headersSent) res.writeHead(500);
    res.destroy();
  });
  res.on("close", () => stream.destroy());
  res.writeHead(200, {
    "Content-Type": mime,
    "Cache-Control": "no-cache",
    "X-Content-Type-Options": "nosniff",
  });
  stream.pipe(res);
  return true;
}

export async function createAppServer(options = {}) {
  const dataDir =
    options.dataDir || process.env.MBAH_DATA_DIR || path.join(ROOT_DIR, "data");
  const dbPath =
    options.dbPath || process.env.MBAH_DB || path.join(dataDir, "mbah-dukun.sqlite");
  await fsp.mkdir(dataDir, { recursive: true });
  const db = initDb(dbPath);

  // In-memory rate limit: 30 POSTs / minute / IP on /api/ask, 60 on /api/vote.
  const buckets = new Map();
  const RATE_WINDOW_MS = 60_000;
  function checkRateLimit(req, max) {
    const ip = String(
      req.headers["fly-client-ip"] ||
        req.headers["x-forwarded-for"] ||
        req.socket.remoteAddress ||
        "unknown"
    )
      .split(",")[0]
      .trim();
    if (ip === "127.0.0.1" || ip === "::1" || ip === "::ffff:127.0.0.1") return true;
    const now = Date.now();
    if (buckets.size > 1000) {
      for (const [k, ts] of buckets) {
        if (now - ts[ts.length - 1] > RATE_WINDOW_MS) buckets.delete(k);
      }
    }
    const list = (buckets.get(ip) || []).filter((t) => now - t < RATE_WINDOW_MS);
    if (list.length >= max) {
      buckets.set(ip, list);
      return false;
    }
    list.push(now);
    buckets.set(ip, list);
    return true;
  }

  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`);
      const pathname = url.pathname;
      const method = req.method || "GET";

      // Health endpoint
      if (method === "GET" && pathname === "/healthz") {
        return sendJson(res, 200, {
          ok: true,
          service: "mbah-dukun-digital",
          uptimeSec: Math.round(process.uptime()),
          runtime: process.env.SPRITE_NAME ? "sprite" : "local",
        });
      }

      // Connector proof endpoint — booleans only, never keys or URLs.
      if (method === "GET" && pathname === "/connected") {
        const tally = getTally(db);
        return sendJson(res, 200, {
          ok: true,
          service: "mbah-dukun-digital",
          runtime: process.env.SPRITE_NAME ? "sprite" : "local",
          connectors: connectorStatus(),
          pasaran: pasaranInfo(new Date()),
          fortunes: tally,
        });
      }

      // Public board
      if (method === "GET" && pathname === "/api/board") {
        return sendJson(res, 200, {
          fortunes: listFortunes(db, 100).map(publicFortune),
          tally: getTally(db),
        });
      }

      // Ask Mbah for a fortune
      if (method === "POST" && pathname === "/api/ask") {
        if (!checkRateLimit(req, 30)) {
          return sendJson(res, 429, { error: "Too many questions. The spirits need a minute." });
        }
        const bodyBuf = await readBody(req);
        let body = {};
        try {
          body = JSON.parse(bodyBuf.toString("utf8") || "{}");
        } catch {
          return sendJson(res, 400, { error: "Invalid JSON" });
        }
        const question = String(body.question || "").trim().slice(0, 500);
        if (question.length < 3) {
          return sendJson(res, 400, { error: "Ask a real question — at least a few words." });
        }

        // Recall: local keyword memory first, Pinecone second (best-effort).
        const localRecall = recallFortune(db, question);
        let recalled = null;
        if (localRecall) {
          recalled = publicFortune(localRecall);
        } else {
          const pine = await pineconeRecall(question);
          if (pine.length > 0) recalled = { fortune: pine[0], source: "pinecone" };
        }

        // Fortune text: Groq-first LLM when it answers, template otherwise.
        // The target date is picked once and shared by both paths, so the
        // weekday named in the fortune always matches the stored date.
        // `now` is shared too, so both paths see the same sacred night.
        const now = new Date();
        const { fortune: templateText, target } = templateFortune(question, now);
        const targetDate = target.toISOString().slice(0, 10);
        let fortuneText = await llmFortune(question, target, now);
        let source = "llm";
        if (!fortuneText) {
          fortuneText = templateText;
          source = "template";
        }

        // Confidence: Jev when configured and answering, else the spirits.
        const jev = await jevConfidence(question, fortuneText);
        const confidence =
          jev ?? spiritsConfidence(`${question}|${fortuneText}`);
        const confidenceSource = jev !== null ? "jev" : "spirits";

        const row = insertFortune(db, {
          question,
          fortune: fortuneText,
          target_date: targetDate,
          confidence,
          confidence_source: confidenceSource,
          source,
        });
        pineconeStore(row.id, question, fortuneText, targetDate).catch(() => {});
        return sendJson(res, 201, {
          ...publicFortune(row),
          llm_model: source === "llm" ? LLM_MODEL : null,
          pasaran: pasaranInfo(now),
          recalled,
        });
      }

      // Vote on a past-due fortune: did it come true?
      if (method === "POST" && pathname === "/api/vote") {
        if (!checkRateLimit(req, 60)) {
          return sendJson(res, 429, { error: "Too many votes. The spirits need a minute." });
        }
        const bodyBuf = await readBody(req);
        let body = {};
        try {
          body = JSON.parse(bodyBuf.toString("utf8") || "{}");
        } catch {
          return sendJson(res, 400, { error: "Invalid JSON" });
        }
        const id = Number(body.id);
        const outcome = String(body.outcome || "").toLowerCase();
        if (!Number.isInteger(id) || id < 1) {
          return sendJson(res, 400, { error: "Invalid fortune id" });
        }
        if (outcome !== "yes" && outcome !== "no") {
          return sendJson(res, 400, { error: 'outcome must be "yes" or "no"' });
        }
        const row = getFortune(db, id);
        if (!row) return sendJson(res, 404, { error: "Fortune not found" });
        const today = new Date().toISOString().slice(0, 10);
        if (row.target_date > today) {
          return sendJson(res, 400, { error: "This fortune is not due yet — wait for its day." });
        }
        const updated = voteFortune(db, id, outcome);
        return sendJson(res, 200, {
          fortune: publicFortune(updated),
          tally: getTally(db),
        });
      }

      // Static frontend
      if (method === "GET") {
        if (await serveStatic(req, res, pathname)) return;
      }

      sendJson(res, 404, { error: "Not found" });
    } catch (err) {
      const status = err.statusCode || 500;
      sendJson(res, status, { error: err.message || "Internal server error" });
    }
  });

  return {
    server,
    db,
    close: () =>
      new Promise((resolve) => {
        server.close(() => {
          try {
            db.close();
          } catch {
            // ignore
          }
          resolve();
        });
      }),
  };
}

// Direct CLI start
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const host = process.env.HOST || "0.0.0.0";
  const port = Number(process.env.PORT || 8080);
  const { server } = await createAppServer();
  server.listen(port, host, () => {
    console.log(`Mbah Dukun Digital listening on http://${host}:${port}`);
  });
}
