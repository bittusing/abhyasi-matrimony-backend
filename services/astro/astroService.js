/**
 * Kundli of members: own janampatri, Kundli Milan with another member, the guna score on match cards,
 * and "request horoscope". Birth details come from personal details (dob, timeOfBirth, place of birth);
 * without a time of birth the declared rashi and nakshatra are used for the milan.
 */
const mongoose = require("mongoose");
const personalDetailsSchema = require("../../schemas/personalDetails.schema");
const userSchema = require("../../schemas/user.schema");
const { placeLabels } = require("../../helper_functions/lookups");
const { sendNotificationToUser } = require("../../helper_functions/notification");
const { computeChart, NAKSHATRAS, RASHIS } = require("./chart");
const { matchKundli } = require("./milan");
const geo = require("./data/geo.json");

const FIELDS = "clientID gender dob timeOfBirth countryOfBirth stateOfBirth cityOfBirth rashi nakshatra manglik";
const code = (label) => label.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "");
const NAK_CODES = NAKSHATRAS.map(code);
const RASHI_CODES = RASHIS.map(code);
const idOf = (value) => {
  const m = /_(\d+)$/.exec(String(value || ""));
  return m ? m[1] : null;
};

/** "08:30", "8:30 PM", "20.30", "8 am" -> { hour, minute } */
function parseTime(text) {
  const m = /^\s*(\d{1,2})(?:[:.](\d{1,2}))?\s*(am|pm|a\.m\.|p\.m\.)?\s*$/i.exec(String(text || ""));
  if (!m) return null;
  let hour = Number(m[1]);
  const minute = Number(m[2] || 0);
  const half = (m[3] || "").toLowerCase().replace(/\./g, "");
  if (half === "pm" && hour < 12) hour += 12;
  if (half === "am" && hour === 12) hour = 0;
  if (hour > 23 || minute > 59) return null;
  return { hour, minute };
}

/** Coordinates and time zone of the place of birth (India when the country is not given). */
function whereBorn(details) {
  const city = geo.c[idOf(details.cityOfBirth)];
  const state = geo.s[idOf(details.stateOfBirth)];
  const country = geo.n[idOf(details.countryOfBirth)] || geo.n["101"];
  const [lat, lng] = city || state || [undefined, undefined];
  return { lat, lng, tz: country[2], exact: Boolean(city), known: Boolean(city || state) };
}

const charts = new Map();
const MAX_CHARTS = 5000;

/** What we know of one member's stars, or null when there is not enough. */
function astroOf(details) {
  if (!details) return null;
  const time = parseTime(details.timeOfBirth);
  const dob = details.dob ? new Date(details.dob) : null;
  const declared = details.manglik === "man" ? true : details.manglik === "non" ? false : details.manglik === "ang" ? true : null;

  if (dob && !Number.isNaN(dob.getTime()) && time) {
    const where = whereBorn(details);
    const key = [dob.toISOString().slice(0, 10), time.hour, time.minute, where.lat, where.lng, where.tz].join("|");
    let chart = charts.get(key);
    if (!chart) {
      chart = computeChart({ year: dob.getUTCFullYear(), month: dob.getUTCMonth() + 1, day: dob.getUTCDate(), ...time, tz: where.tz, lat: where.lat, lng: where.lng });
      if (charts.size >= MAX_CHARTS) charts.delete(charts.keys().next().value);
      charts.set(key, chart);
    }
    const mo = chart.planets.Mo;
    return {
      source: "birth",
      placeKnown: where.known,
      chart,
      moon: { sign: mo.sign, nak: mo.nak, degree: mo.degree, pada: mo.pada },
      manglik: declared !== null ? declared : chart.manglik.isManglik,
    };
  }

  const nak = NAK_CODES.indexOf(String(details.nakshatra || "").toLowerCase());
  let sign = RASHI_CODES.indexOf(String(details.rashi || "").toLowerCase());
  if (nak < 0) return null;
  if (sign < 0) sign = Math.floor((nak * 360) / 27 / 30); // the rashi where the nakshatra starts
  return { source: "declared", chart: null, moon: { sign, nak }, manglik: declared };
}

async function detailsOf(clientId) {
  return personalDetailsSchema.findOne({ clientID: String(clientId) }).select(FIELDS).lean();
}

const missingParts = (details) => {
  const parts = [];
  if (!details?.dob) parts.push("date of birth");
  if (!parseTime(details?.timeOfBirth)) parts.push("time of birth");
  if (!details?.cityOfBirth && !details?.stateOfBirth) parts.push("place of birth");
  return parts;
};

/** Own janampatri. */
async function myKundli(userId) {
  const details = await detailsOf(userId);
  const astro = astroOf(details);
  const place = details ? await placeLabels({ country: details.countryOfBirth, state: details.stateOfBirth, city: details.cityOfBirth }) : {};
  return {
    available: Boolean(astro?.chart),
    missing: missingParts(details),
    birth: {
      dob: details?.dob || null,
      time: details?.timeOfBirth || null,
      place: [place.city, place.state, place.country].filter(Boolean).join(", "),
      placeKnown: astro?.placeKnown ?? false,
    },
    chart: astro?.chart || null,
    declared: astro && astro.source === "declared" ? { rashi: RASHIS[astro.moon.sign], nakshatra: NAKSHATRAS[astro.moon.nak] } : null,
    manglik: astro ? astro.manglik : null,
  };
}

const summary = (astro, details) => ({
  rashi: RASHIS[astro.moon.sign],
  nakshatra: NAKSHATRAS[astro.moon.nak],
  pada: astro.moon.pada || null,
  manglik: astro.manglik,
  source: astro.source,
  gender: details.gender,
});

/**
 * Kundli Milan between the viewer and another member. The score and verdict are free; the full report
 * (koota by koota, doshas) costs one Kundli Milan from the plan or a pack, once per member: `full`.
 */
async function matchWith(userId, targetId, { full = false } = {}) {
  if (!mongoose.isValidObjectId(String(targetId || ""))) throw new Error("This profile was not found.");
  const [mine, theirs] = await Promise.all([detailsOf(userId), detailsOf(targetId)]);
  if (!theirs) throw new Error("This profile was not found.");
  const a = astroOf(mine), b = astroOf(theirs);
  if (!a || !b) {
    return { available: false, missing: !a ? "you" : "them", youMissing: missingParts(mine), themMissing: missingParts(theirs) };
  }
  const boyIsMe = mine.gender === "M" || (mine.gender !== "F" && theirs.gender === "F");
  const [boy, girl] = boyIsMe ? [a, b] : [b, a];
  const result = matchKundli({ ...boy.moon, manglik: boy.manglik }, { ...girl.moon, manglik: girl.manglik });
  const people = {
    you: { ...summary(a, mine), role: boyIsMe ? "boy" : "girl" },
    them: { ...summary(b, theirs), role: boyIsMe ? "girl" : "boy" },
  };
  const tid = String(targetId);
  let me = await userSchema.findById(userId).select("kundliUnlocked memberShipExpiryDate balances addonBalances").lean();
  let unlocked = (me?.kundliUnlocked || []).includes(tid);
  if (full && !unlocked) {
    const spent = await addons().spendOne(userId, "kundliMatches", { match: { kundliUnlocked: { $ne: tid } }, update: { $addToSet: { kundliUnlocked: tid } } });
    if (spent) me = spent;
    else if (!(await userSchema.exists({ _id: userId, kundliUnlocked: tid }))) {
      throw Object.assign(new Error("You have no Kundli Milan left. Buy a Kundli Milan pack."), { upgradeRequired: true });
    }
    unlocked = true;
  }
  const kundliLeft = me ? addons().left(me, "kundliMatches") : 0;
  if (!unlocked) return { available: true, locked: true, kundliLeft, score: result.score, max: result.max, verdict: result.verdict, ...people };
  return { available: true, locked: false, kundliLeft, ...result, ...people };
}
// Loaded late: the add-on service pulls in membership, which must not load the astro service back.
const addons = () => require("../addons/addonService");

/** Adds `gunas` (score out of 36) to cards when both sides have enough birth details. */
async function addGunas(userId, cards) {
  if (!cards?.length) return;
  const meDetails = await detailsOf(userId);
  const mine = astroOf(meDetails);
  if (!mine) return;
  const ids = cards.map((c) => String(c.clientID));
  const list = await personalDetailsSchema.find({ clientID: { $in: ids } }).select(FIELDS).lean();
  const byId = new Map(list.map((d) => [String(d.clientID), d]));
  const boyIsMe = meDetails.gender === "M";
  for (const card of cards) {
    const other = astroOf(byId.get(String(card.clientID)));
    if (!other) continue;
    const [boy, girl] = boyIsMe ? [mine, other] : [other, mine];
    card.gunas = matchKundli(boy.moon, girl.moon).score;
  }
}

/** Members ordered by guna score, best first, keeping those with at least `min` points. */
async function rankByGunas(userId, ids, min = 18) {
  const meDetails = await detailsOf(userId);
  const mine = astroOf(meDetails);
  if (!mine || !ids.length) return [];
  const list = await personalDetailsSchema.find({ clientID: { $in: ids.map(String) } }).select(FIELDS).lean();
  const boyIsMe = meDetails.gender === "M";
  const scored = [];
  for (const d of list) {
    const other = astroOf(d);
    if (!other) continue;
    const [boy, girl] = boyIsMe ? [mine, other] : [other, mine];
    const score = matchKundli(boy.moon, girl.moon).score;
    if (score >= min) scored.push([String(d.clientID), score]);
  }
  return scored.sort((a, b) => b[1] - a[1]).map(([id]) => id);
}

/** Asks another member to add their birth details. */
async function requestHoroscope(userId, targetId) {
  if (typeof targetId !== "string" || !mongoose.isValidObjectId(targetId) || targetId === String(userId)) throw new Error("This profile was not found.");
  const own = String(userId);
  const { matchedCount, modifiedCount } = await userSchema.updateOne(
    { _id: targetId, isVerified: true, blockList: { $ne: own } },
    { $addToSet: { horoscopeRequests: own } }
  );
  if (!matchedCount) throw new Error("This profile is not available.");
  if (modifiedCount) void sendNotificationToUser(targetId, "Horoscope request", "A member would like to match kundlis with you. Add your time and place of birth.", { type: "horoscopeRequest", route: "/my-profile" });
}

module.exports = { myKundli, matchWith, addGunas, rankByGunas, requestHoroscope, astroOf, parseTime };
