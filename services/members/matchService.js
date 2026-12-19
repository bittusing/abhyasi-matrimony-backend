const crypto = require("crypto");
const userSchema = require("../../schemas/user.schema");
const personalDetailsSchema = require("../../schemas/personalDetails.schema");
const partnerPreferenceSchema = require("../../schemas/partnerPreference.schema");
const membershipService = require("../membership/membershipService");
const { getViewer, getCards } = require("../../helper_functions/getUsers");
const { getLookupMaps, getStateMap, getCityMap } = require("../../helper_functions/lookups");
const { addLabels, displayName } = require("../../helper_functions/profileLabels");
const { getFacts } = require("./memberFacts");
const { criteriaTest } = require("./privacy");
const { addGunas, rankByGunas } = require("../astro/astroService");
const { FILTERS, isChosen, passes, cleanFilters, preferenceFilters, tester, describeFilters, describeChips, castGroupsOf, hasPhoto, within } = require("./matchFilters");

const DAY = 24 * 60 * 60 * 1000;
const TOP_COUNT = 50;
const MARRIED_BEFORE = ["ann", "sep", "wid", "div", "pend"];

/** The lists on the Matches page. `search` is the search page of older apps: it also shows members who got an interest. */
const LISTS = { all: {}, daily: { wishes: true }, new: { joinedWithin: 30 }, top: { wishes: true, top: true }, search: { showSent: true }, kundli: {} };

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
const dailyRank = (viewerId) => {
  const day = Math.floor(Date.now() / DAY);
  const seed = parseInt(crypto.createHash("md5").update(`${viewerId}${day}`).digest("hex").slice(0, 8), 16);
  return (id) => {
    let hash = seed;
    for (let i = 12; i < id.length; i++) hash = Math.imul(hash ^ id.charCodeAt(i), 16777619);
    return hash >>> 0;
  };
};

/** The viewer with everything the filters compare members with. */
async function getSeeker(userId) {
  const [viewer, details, castGroups] = await Promise.all([
    getViewer(userId),
    personalDetailsSchema.findOne({ clientID: userId }).select("-_id gender maritalStatus country state city cast").lean(),
    castGroupsOf(),
  ]);
  if (!details) throw new Error("Personal details not found. Please complete your profile first.");
  await addLabels([details]);
  return { ...viewer, details, castGroups };
}

/** Keeps the members whose short name, ID or details contain every word. */
async function matchingWords(members, q) {
  const words = String(q || "").toLowerCase().split(/\s+/).filter(Boolean).slice(0, 6);
  if (!words.length) return members;
  const lookup = await getLookupMaps();
  const places = new Map();
  for (const { state, country } of members) {
    if (state && !places.has(state)) places.set(state, await getCityMap(state));
    if (country && !places.has(country)) places.set(country, await getStateMap(country));
  }
  return members.filter((member) => {
    const haystack = [
      displayName(member.name),
      `abh-${member.heartsId}`,
      places.get(member.state)?.get(String(member.city)),
      places.get(member.country)?.get(String(member.state)),
      lookup.casts?.get(String(member.cast)),
      lookup.occupation?.get(String(member.occupation)),
      lookup.qualification?.get(String(member.education)),
    ]
      .filter(Boolean)
      .join(" ")
      .toLowerCase();
    return words.every((word) => haystack.includes(word));
  });
}

/**
 * The best profiles for this member: checked identity and a photo they may see, then the closest to their
 * partner preference, the most complete, the most active and the most visited.
 */
function pickTop(members, wishes, viewer) {
  const active = FILTERS.filter((filter) => isChosen(filter, wishes));
  const score = (member) => {
    const fit = active.length ? active.filter((filter) => passes(filter, member, wishes, viewer)).length / active.length : 1;
    const recent = within(member.lastActiveAt, 3) ? 1 : within(member.lastActiveAt, 14) ? 0.6 : within(member.lastActiveAt, 45) ? 0.2 : 0;
    return 5 * fit + 2 * member.completeness + 2 * recent + Math.min(1, Math.log10(1 + member.visitors) / 3);
  };
  return members
    .filter((member) => member.kycStatus === "verified" && hasPhoto(member, viewer))
    .map((member) => ({ member, score: score(member) }))
    .sort((a, b) => b.score - a.score || (a.member.id < b.member.id ? -1 : 1))
    .slice(0, TOP_COUNT)
    .map(({ member }) => member);
}

/** Everybody a list could show to this member before the filters are applied. */
async function getCandidates(viewer, name, q, filters) {
  const { wishes: usesWishes, joinedWithin, top, showSent } = LISTS[name];
  const [facts, blockedBy, viewed, preference] = await Promise.all([
    getFacts(viewer.details.gender === "M" ? "F" : "M"),
    userSchema.distinct("_id", { blockList: viewer.id }),
    userSchema.distinct("_id", { visitors: viewer.id }),
    usesWishes ? partnerPreferenceSchema.findOne({ clientID: viewer.id }).lean() : null,
  ]);
  viewer.viewed = new Set(viewed.map(String));

  const wishes = await preferenceFilters(preference);
  // Daily recommendations leave the age out: many members never changed the age they started with.
  if (!top) delete wishes.age;

  const hidden = new Set([viewer.id, ...viewer.blocked, ...viewer.ignored, ...viewer.declined, ...blockedBy.map(String), ...(showSent ? [] : viewer.sentInterests.keys())]);
  // Members who were never married only see the same, the others see each other, unless somebody chooses otherwise.
  const usual = viewer.details.maritalStatus === "nvm" ? ["nvm"] : MARRIED_BEFORE;
  const usualOnly = !filters.maritalStatus && !wishes.maritalStatus;
  const fitsWishes = top ? (member) => !wishes.maritalStatus || wishes.maritalStatus.includes(member.maritalStatus) : tester(wishes, viewer);

  // Privacy: hidden and incognito members are never listed; "criteria" members only for those who fit them.
  const listed = facts.filter((member) => member.visibility !== "hidden" && member.visibility !== "incognito");
  const fitsThem = await (await criteriaTest(viewer.id))(listed);
  let members = listed.filter((member) => !hidden.has(member.id) && (!joinedWithin || within(member.createdAt, joinedWithin)) && fitsWishes(member) && fitsThem(member));
  const isUsual = (member) => usual.includes(member.maritalStatus);
  if (top) members = pickTop(members.filter((member) => wishes.maritalStatus || isUsual(member)), wishes, viewer);
  members = await matchingWords(members, q);
  return { members, shown: usualOnly && !top ? members.filter(isUsual) : members };
}

function sortMembers(members, name, viewer) {
  if (name === "top") return members; // already the best first
  if (name === "new") return [...members].sort((a, b) => b.createdAt - a.createdAt);
  // Spotlight first, then members with a photo, then those who were here recently, then a daily mix.
  const rank = dailyRank(viewer.id);
  const now = new Date();
  const score = (member) => (new Date(member.spotlightUntil || 0) > now ? 8 : 0) + (hasPhoto(member, viewer) ? 4 : 0) + (within(member.lastActiveAt, 3) ? 2 : within(member.lastActiveAt, 14) ? 1 : 0);
  return members
    .map((member) => ({ member, score: score(member), rank: rank(member.id) }))
    .sort((a, b) => b.score - a.score || a.rank - b.rank)
    .map(({ member }) => member);
}

/** Marks members who fit everything in the viewer's partner preference, when it asks for enough to mean something. */
async function markCompatible(cards, viewer) {
  if (!cards.length) return;
  const wishes = await preferenceFilters(await partnerPreferenceSchema.findOne({ clientID: viewer.id }).lean());
  if (Object.keys(wishes).length < 4) return;
  const fits = tester(wishes, viewer);
  const ids = new Set(cards.map(({ clientID }) => String(clientID)));
  const facts = await getFacts(viewer.details.gender === "M" ? "F" : "M");
  const compatible = new Set(facts.filter((member) => ids.has(member.id) && fits(member)).map(({ id }) => id));
  for (const card of cards) card.isCompatible = compatible.has(String(card.clientID));
}

const listName = (name) => (Object.hasOwn(LISTS, name || "") ? name : "all");

/** Top profiles are part of a plan. */
async function checkAccess(userId, name) {
  if (name !== "top") return;
  const user = await userSchema.findById(userId).select("memberShipExpiryDate planBenefits.flags").lean();
  if (!membershipService.hasBenefit(user, "topProfiles")) throw Object.assign(new Error("Choose a plan to see the top profiles picked for you."), { upgradeRequired: true });
}

/**
 * One page of matches.
 * Without a `page` (older app versions) the first 200 are returned at once.
 */
async function findMatches(userId, list, { page, limit, q, filters: given } = {}) {
  const name = listName(list);
  await checkAccess(userId, name);
  const paged = page !== undefined;
  const number = Math.max(1, parseInt(page, 10) || 1);
  const size = paged ? Math.min(50, Math.max(1, parseInt(limit, 10) || 20)) : 200;
  const filters = cleanFilters(given);

  const viewer = await getSeeker(userId);
  const key = JSON.stringify([viewer.id, name, filters, String(q || "").toLowerCase()]);
  let ids = number > 1 ? recall(key) : null;
  if (!ids) {
    const { shown } = await getCandidates(viewer, name, q, filters);
    ids = sortMembers(shown.filter(tester(filters, viewer)), name, viewer).map(({ id }) => id);
    if (name === "kundli") ids = await rankByGunas(userId, ids); // best guna score first
    remember(key, ids);
  }
  const start = (number - 1) * size;
  // Whoever was ignored or blocked since page 1 is left out here, so that nobody is skipped or shown twice.
  const shown = ids.slice(start, start + size).filter((id) => !viewer.ignored.has(id) && !viewer.blocked.has(id) && !viewer.declined.has(id));
  const cards = await getCards(shown, viewer);
  if (name !== "daily") await markCompatible(cards, viewer); // daily picks all fit
  await addGunas(userId, cards);
  return { filteredProfiles: cards, total: ids.length, page: number, hasMore: start + size < ids.length, ...(number === 1 && paged ? { chips: describeChips(viewer) } : {}) };
}

/** The options of "Refine Matches" for one list, with the number of members behind each. */
async function getMatchFilters(userId, list, { q, filters: given } = {}) {
  const name = listName(list);
  await checkAccess(userId, name);
  const filters = cleanFilters(given);
  const viewer = await getSeeker(userId);
  const { members, shown } = await getCandidates(viewer, name, q, filters);
  const result = await describeFilters(shown, filters, viewer, shown === members ? undefined : members);
  return { ...result, filters };
}

module.exports = { findMatches, getMatchFilters };
