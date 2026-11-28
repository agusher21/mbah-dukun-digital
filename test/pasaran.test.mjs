/**
 * Pasaran (Javanese 5-day week) tests for Mbah Dukun Digital.
 * The cycle is anchored to 1 January 2026 = Kamis Pon, verified against
 * live Javanese calendars:
 *   https://wetonin.com/kalender-jawa/2026
 *   https://jawakalender.com/?tahun=2026
 *   https://kalenderin.com/kalender-jawa/2026
 * Cross-checks from the same sources: 3 Jan 2026 = Sabtu Kliwon,
 * 23 Jan 2026 = Jumat Kliwon, 27 Feb 2026 = Jumat Kliwon,
 * 4 Dec 2026 = Jumat Kliwon, 29 Dec 2026 = Selasa Kliwon.
 * Run with: npm test
 */
import test from "node:test";
import assert from "node:assert/strict";
import { pasaranFor, pasaranInfo, PASARAN } from "../src/fortune.mjs";

const d = (iso) => new Date(`${iso}T12:00:00Z`);

test("anchor: 1 Jan 2026 is Pon", () => {
  assert.equal(pasaranFor(d("2026-01-01")), "Pon");
});

test("known Kliwon dates from live calendars", () => {
  assert.equal(pasaranFor(d("2026-01-03")), "Kliwon"); // Sabtu Kliwon
  assert.equal(pasaranFor(d("2026-01-23")), "Kliwon"); // Jumat Kliwon
  assert.equal(pasaranFor(d("2026-02-27")), "Kliwon"); // Jumat Kliwon
  assert.equal(pasaranFor(d("2026-12-04")), "Kliwon"); // Jumat Kliwon
  assert.equal(pasaranFor(d("2026-12-29")), "Kliwon"); // Selasa Kliwon
});

test("Jumat Kliwon is detected as the sacred Friday", () => {
  const info = pasaranInfo(d("2026-01-23"));
  assert.equal(info.pasaran, "Kliwon");
  assert.equal(info.sacred, true);
  assert.equal(info.fridayKliwon, true);
});

test("non-Friday Kliwon is sacred but not Jumat Kliwon", () => {
  const info = pasaranInfo(d("2026-01-03")); // Saturday Kliwon
  assert.equal(info.pasaran, "Kliwon");
  assert.equal(info.sacred, true);
  assert.equal(info.fridayKliwon, false);
});

test("ordinary days are not sacred", () => {
  const info = pasaranInfo(d("2026-11-28")); // Saturday Wage
  assert.equal(info.pasaran, "Wage");
  assert.equal(info.sacred, false);
  assert.equal(info.fridayKliwon, false);
});

test("the 5-day cycle walks in order", () => {
  const names = [];
  for (let day = 1; day <= 5; day++) {
    names.push(pasaranFor(d(`2026-01-0${day}`)));
  }
  assert.deepEqual(names, ["Pon", "Wage", "Kliwon", "Legi", "Pahing"]);
  assert.deepEqual([...PASARAN].sort(), ["Kliwon", "Legi", "Pahing", "Pon", "Wage"]);
});
