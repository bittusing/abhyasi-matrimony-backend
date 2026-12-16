const crypto = require("crypto");
const userSchema = require("../../schemas/user.schema");
const personalDetailsSchema = require("../../schemas/personalDetails.schema");
const membershipService = require("../membership/membershipService");
const { getViewer, getCards } = require("../../helper_functions/getUsers");
const { getLookupMaps, getStateMap, getCityMap } = require("../../helper_functions/lookups");
const { displayName } = require("../../helper_functions/profileLabels");
const { generateDOB } = require("../../helper_functions/dateHelper");

const DAY = 24 * 60 * 60 * 1000;
const MARRIED_BEFORE = ["ann", "sep", "wid", "div", "pend"];
const within = (date, days) => Boolean(date) && Date.now() - new Date(date).getTime() < days * DAY;

/** The quick filters above the list of matches */
const QUICK_FILTERS = {
  active: (c) => within(c.account.lastActiveAt, 1),
  verified: (c) => c.account.kycStatus === "verified",
  new: (c) => within(c.account.createdAt, 7),
  paid: (c) => membershipService.isActive(c.account),
  self: (c) => c.details.managedBy === "self" || c.managedBy?.toLowerCase() === "self",
  shortlisted: (c, viewer) => viewer.shortlisted.has(c.id),
};

// A list keeps its order while somebody scrolls through it: page 1 works it out, later pages read it from here.
const LIST_TTL = 10 * 60 * 1000;
const MAX_LISTS = 2000;
const lists = new Map();

const remember = (key, ids) => {
  lists.delete(key);
  lists.set(key, { ids, expires: Date.now() + LIST_TTL });
  if (lists.size > MAX_LISTS) lists.delete(lists.keys().next().value); // the oldest
};
const recall = (key) => {
  const hit = lists.get(key);
  return hit && hit.expires > Date.now() ? hit.ids : null;
};

/** A stable number per member, viewer and day: a fresh order every day, without jumping around while scrolling. */
const dailyRank = (viewerId, day) => {
  const seed = parseInt(crypto.createHash("md5").update(`${viewerId}${day}`).digest("hex").slice(0, 8), 16);
  return (id) => {
    let hash = seed;
    for (let i = 12; i < id.length; i++) hash = Math.imul(hash ^ id.charCodeAt(i), 16777619);
    return hash >>> 0;
  };
};

/** Opposite gender, and never-married members only see never-married members. */
async function baseQuery(userId) {
  const own = await personalDetailsSchema.findOne({ clientID: userId }).select("gender maritalStatus").lean();
  if (!own) throw new Error("Personal details not found. Please complete your profile first.");
  return {
    gender: own.gender === "M" ? "F" : "M",
    maritalStatus: own.maritalStatus === "nvm" ? "nvm" : { $in: MARRIED_BEFORE },
  };
}

const listOf = (value) => (Array.isArray(value) ? value : value === undefined || value === null || value === "" ? [] : [value]).filter((each) => ["string", "number"].includes(typeof each) && each !== "").map(String);
const numberOr = (value, fallback) => (Number.isFinite(Number(value)) && value !== "" && value !== null ? Number(value) : fallback);
const rangeOf = (range) => Boolean(range?.min || range?.max);

/** Turns search filters or a saved partner preference into conditions on personal details. */
function conditions(filters = {}) {
  const query = {};
  const anyOf = (field, value) => {
    const values = listOf(value);
    if (values.length) query[field] = { $in: values };
  };
  for (const field of ["religion", "country", "state", "city", "motherTongue", "maritalStatus", "cast", "horoscope", "occupation", "manglik", "residentialStatus", "employed_in"]) anyOf(field, filters[field]);
  anyOf("education.qualification", filters.education);
  if (rangeOf(filters.age)) query.dob = { $gt: generateDOB(numberOr(filters.age.max, 80) + 1), $lte: generateDOB(numberOr(filters.age.min, 18)) };
  if (rangeOf(filters.height)) query.height = { $lte: numberOr(filters.height.max, 84), $gte: numberOr(filters.height.min, 48) };
  if (rangeOf(filters.income)) query.income = { $lte: numberOr(filters.income.max, 14), $gte: numberOr(filters.income.min, 0) };
  return query;
}

/** Keeps the members whose short name, ID or details contain every word. */
async function matchingWords(candidates, words) {
  const lookup = await getLookupMaps();
  const places = new Map();
  for (const { details } of candidates) {
    if (details.state && !places.has(details.state)) places.set(details.state, await getCityMap(details.state));
    if (details.country && !places.has(details.country)) places.set(details.country, await getStateMap(details.country));
  }
  return candidates.filter(({ account, details }) => {
    const haystack = [
      displayName(account.name),
      `abh-${account.heartsId}`,
      places.get(details.state)?.get(String(details.city)),
      places.get(details.country)?.get(String(details.state)),
      lookup.casts?.get(String(details.cast)),
      lookup.occupation?.get(String(details.occupation)),
      lookup.qualification?.get(String(details.education?.qualification)),
    ]
      .filter(Boolean)
      .join(" ")
      .toLowerCase();
    return words.every((word) => haystack.includes(word));
  });
}

async function buildList(query, viewer, { q, quick, hideSent, joinedWithin, newestFirst }) {
  const hidden = [...viewer.blocked, ...viewer.ignored, ...viewer.declined, ...(hideSent ? viewer.sentInterests.keys() : []), viewer.id];
  const words = String(q || "").toLowerCase().split(/\s+/).filter(Boolean).slice(0, 6);
  const fields = `-_id clientID managedBy${words.length ? " city state country cast occupation education.qualification" : ""}`;
  const details = await personalDetailsSchema.find(query).select(fields).lean();
  const skip = new Set(hidden);
  const detailsOf = new Map();
  for (const item of details) if (!skip.has(String(item.clientID))) detailsOf.set(String(item.clientID), item);
  if (!detailsOf.size) return [];

  const accounts = await userSchema
    .find({
      _id: { $in: [...detailsOf.values()].map(({ clientID }) => clientID) },
      isVerified: true,
      blockList: { $ne: viewer.id },
      ...(joinedWithin ? { createdAt: { $gte: new Date(Date.now() - joinedWithin * DAY) } } : {}),
    })
    .select(`createdAt lastActiveAt kycStatus memberShipExpiryDate profilePic.id${words.length ? " name heartsId" : ""}`)
    .lean();

  const { managedBy } = await getLookupMaps();
  let candidates = accounts.map((account) => {
    const id = String(account._id);
    const own = detailsOf.get(id);
    return { id, account, details: own, managedBy: managedBy?.get(String(own.managedBy)) };
  });
  for (const name of quick) candidates = candidates.filter((candidate) => QUICK_FILTERS[name](candidate, viewer));
  if (words.length) candidates = await matchingWords(candidates, words);

  if (newestFirst) return candidates.sort((a, b) => b.account.createdAt - a.account.createdAt).map(({ id }) => id);

  // Members with a photo first, then those who were here recently, then a daily mix.
  const rank = dailyRank(viewer.id, Math.floor(Date.now() / DAY));
  const score = ({ account }) => (account.profilePic?.length ? 4 : 0) + (within(account.lastActiveAt, 3) ? 2 : within(account.lastActiveAt, 14) ? 1 : 0);
  return candidates
    .map((candidate) => ({ id: candidate.id, score: score(candidate), rank: rank(candidate.id) }))
    .sort((a, b) => b.score - a.score || a.rank - b.rank)
    .map(({ id }) => id);
}

/**
 * One page of matches.
 * Without a `page` (older app versions) the first 200 are returned at once.
 */
async function findMatches(userId, name, query, { page, limit, q, filter, ...options } = {}) {
  const paged = page !== undefined;
  const number = Math.max(1, parseInt(page, 10) || 1);
  const size = paged ? Math.min(50, Math.max(1, parseInt(limit, 10) || 20)) : 200;
  const quick = [...new Set(listOf(typeof filter === "string" ? filter.split(",") : filter))].filter((each) => Object.hasOwn(QUICK_FILTERS, each)).sort();

  const viewer = await getViewer(userId);
  const key = JSON.stringify([viewer.id, name, query, String(q || "").toLowerCase(), quick]);
  let ids = number > 1 ? recall(key) : null;
  if (!ids) {
    ids = await buildList(query, viewer, { q, quick, hideSent: true, ...options });
    remember(key, ids);
  }
  const start = (number - 1) * size;
  // Whoever was ignored or blocked since page 1 is left out here, so that nobody is skipped or shown twice.
  const shown = ids.slice(start, start + size).filter((id) => !viewer.ignored.has(id) && !viewer.blocked.has(id) && !viewer.declined.has(id));
  return { filteredProfiles: await getCards(shown, viewer), total: ids.length, page: number, hasMore: start + size < ids.length };
}

module.exports = { findMatches, baseQuery, conditions };
