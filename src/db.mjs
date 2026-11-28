/**
 * Mbah Dukun Digital — SQLite ledger (node:sqlite, zero dependencies).
 * Every fortune is stored here; the ledger is the source of truth.
 * Optional Pinecone recall is a layer on top and never required.
 */

import { DatabaseSync } from "node:sqlite";
import fs from "node:fs";
import path from "node:path";

export function initDb(dbPath) {
  fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  const db = new DatabaseSync(dbPath);
  db.exec(`
    CREATE TABLE IF NOT EXISTS fortunes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      question TEXT NOT NULL,
      fortune TEXT NOT NULL,
      target_date TEXT NOT NULL,
      confidence INTEGER NOT NULL,
      confidence_source TEXT NOT NULL,
      source TEXT NOT NULL,
      created_at TEXT NOT NULL,
      outcome TEXT,
      votes_yes INTEGER NOT NULL DEFAULT 0,
      votes_no INTEGER NOT NULL DEFAULT 0
    );
    CREATE INDEX IF NOT EXISTS idx_fortunes_created ON fortunes (created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_fortunes_target ON fortunes (target_date);
  `);
  return db;
}

export function insertFortune(db, row) {
  const stmt = db.prepare(
    `INSERT INTO fortunes
       (question, fortune, target_date, confidence, confidence_source, source, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  );
  const info = stmt.run(
    row.question,
    row.fortune,
    row.target_date,
    row.confidence,
    row.confidence_source,
    row.source,
    new Date().toISOString()
  );
  return getFortune(db, Number(info.lastInsertRowid));
}

export function getFortune(db, id) {
  return db.prepare("SELECT * FROM fortunes WHERE id = ?").get(id) || null;
}

export function listFortunes(db, limit = 100) {
  return db
    .prepare("SELECT * FROM fortunes ORDER BY created_at DESC, id DESC LIMIT ?")
    .all(limit);
}

const STOPWORDS = new Set([
  "what", "when", "will", "shall", "should", "would", "could", "does", "does",
  "about", "there", "their", "these", "those", "which", "where", "whom",
  "have", "has", "been", "being", "with", "from", "into", "that", "this",
  "your", "yours", "mine", "ours", "theirs", "and", "but", "for", "are",
  "you", "your", "ask", "tell", "please", "mbah", "dukun",
]);

export function recallFortune(db, question) {
  const keywords = String(question || "")
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length >= 4 && !STOPWORDS.has(w));
  if (keywords.length === 0) return null;
  const like = (w) => `%${w}%`;
  const clauses = keywords.map(() => "(question LIKE ? OR fortune LIKE ?)").join(" OR ");
  const params = keywords.flatMap((w) => [like(w), like(w)]);
  const row = db
    .prepare(
      `SELECT * FROM fortunes WHERE ${clauses} ORDER BY created_at DESC, id DESC LIMIT 1`
    )
    .get(...params);
  return row || null;
}

export function voteFortune(db, id, outcome) {
  const row = getFortune(db, id);
  if (!row) return null;
  const field = outcome === "yes" ? "votes_yes" : "votes_no";
  db.prepare(`UPDATE fortunes SET ${field} = ${field} + 1 WHERE id = ?`).run(id);
  const updated = getFortune(db, id);
  let newOutcome = updated.outcome;
  if (updated.votes_yes > updated.votes_no) newOutcome = "terjadi";
  else if (updated.votes_no > updated.votes_yes) newOutcome = "meleset";
  else newOutcome = null;
  if (newOutcome !== updated.outcome) {
    db.prepare("UPDATE fortunes SET outcome = ? WHERE id = ?").run(newOutcome, id);
  }
  return getFortune(db, id);
}

export function getTally(db) {
  const row = db
    .prepare(
      `SELECT COUNT(*) AS total,
              COALESCE(SUM(CASE WHEN outcome = 'terjadi' THEN 1 ELSE 0 END), 0) AS terjadi,
              COALESCE(SUM(CASE WHEN outcome = 'meleset' THEN 1 ELSE 0 END), 0) AS meleset,
              COALESCE(SUM(votes_yes), 0) AS votes_yes,
              COALESCE(SUM(votes_no), 0) AS votes_no
       FROM fortunes`
    )
    .get();
  return {
    total: row.total,
    terjadi: row.terjadi,
    meleset: row.meleset,
    pending: row.total - row.terjadi - row.meleset,
    votes_yes: row.votes_yes,
    votes_no: row.votes_no,
  };
}

/** Public board shape: outcome shown as pending / terjadi / meleset. */
export function publicFortune(row) {
  const today = new Date().toISOString().slice(0, 10);
  return {
    id: row.id,
    question: row.question,
    fortune: row.fortune,
    target_date: row.target_date,
    confidence: row.confidence,
    confidence_source: row.confidence_source,
    source: row.source,
    created_at: row.created_at,
    status: row.outcome || "pending",
    due: row.target_date <= today,
    votes_yes: row.votes_yes,
    votes_no: row.votes_no,
  };
}
