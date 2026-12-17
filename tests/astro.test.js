// Kundli engine: positions against almanac dates, and the guna milan tables.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { computeChart } = require("../services/astro/chart");
const { matchKundli } = require("../services/astro/milan");
const { parseTime } = require("../services/astro/astroService");

test("the Sun enters sidereal Makar at Makar Sankranti 2024 (15 Jan, 02:54 IST)", () => {
  const before = computeChart({ year: 2024, month: 1, day: 15, hour: 1, minute: 30, tz: 5.5 });
  const after = computeChart({ year: 2024, month: 1, day: 15, hour: 4, minute: 0, tz: 5.5 });
  assert.equal(before.planets.Su.rashi, "Dhanu");
  assert.equal(after.planets.Su.rashi, "Makar");
});

test("a chart for Lucknow has a lagna and houses from it", () => {
  const chart = computeChart({ year: 1992, month: 1, day: 1, hour: 8, minute: 30, tz: 5.5, lat: 26.84, lng: 80.92 });
  assert.equal(chart.lagna.rashi, "Makar");
  assert.equal(chart.planets.Sa.house, 1);
  assert.equal(chart.planets.Ju.retro, true);
  assert.equal(chart.planets.Ra.house, ((chart.planets.Ke.house + 5) % 12) + 1);
});

test("guna milan: same nakshatra scores 28 with nadi dosh", () => {
  const r = matchKundli({ sign: 0, nak: 0 }, { sign: 0, nak: 0 });
  assert.equal(r.score, 28);
  assert.equal(r.doshas.nadi.present, true);
  assert.equal(r.koota.length, 8);
  assert.equal(r.koota.reduce((s, k) => s + k.max, 0), 36);
});

test("guna milan: 6/8 rashis give bhakoot dosh", () => {
  const r = matchKundli({ sign: 0, nak: 1 }, { sign: 5, nak: 12 });
  assert.equal(r.koota.find((k) => k.key === "bhakoot").obtained, 0);
  assert.equal(r.doshas.bhakoot.present, true);
});

test("times of birth in the forms people type", () => {
  assert.deepEqual(parseTime("08:30"), { hour: 8, minute: 30 });
  assert.deepEqual(parseTime("8:30 PM"), { hour: 20, minute: 30 });
  assert.deepEqual(parseTime("12 am"), { hour: 0, minute: 0 });
  assert.equal(parseTime("morning"), null);
});
