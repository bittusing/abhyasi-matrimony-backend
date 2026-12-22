const userSchema = require("../../schemas/user.schema");
const personalDetailsSchema = require("../../schemas/personalDetails.schema");
const familySchema = require("../../schemas/familyDetails.schema");
const lifestyleSchema = require("../../schemas/lifestyle.schema");
const membershipService = require("../membership/membershipService");
const partnerPreferenceSchema = require("../../schemas/partnerPreference.schema");
const { visibilityOf, settingOf } = require("../../helper_functions/privacyRules");
const { preferenceFilters } = require("./matchFilters");

/**
 * What lists and filters need to know about every verified member, one set per gender.
 * It is shared by everybody who looks at matches and loaded again after a minute. Cards are always read fresh.
 */
const TTL = Number(process.env.MATCH_CACHE_SECONDS ?? 60) * 1000;
const DETAILS = "-_id clientID managedBy dob height country state city income incomeCurrency employed_in residentialStatus maritalStatus occupation religion cast motherTongue education.qualification manglik horoscope haveChildren aboutMyCareer";
const countOf = (field) => ({ $size: { $ifNull: [`$${field}`, []] } });
const ACCOUNT = { name: 1, heartsId: 1, createdAt: 1, lastActiveAt: 1, kycStatus: 1, memberShipExpiryDate: 1, photoPrivacy: 1, spotlightUntil: 1, description: 1, profileVisibility: 1, hiddenUntil: 1, lastSeenPrivacy: 1, "planBenefits.flags.privacyFilters": 1, photos: countOf("profilePic"), visitors: countOf("visitors") };

const sets = new Map();

async function load(gender) {
  const details = await personalDetailsSchema.find({ gender }).select(DETAILS).lean();
  const ids = details.map(({ clientID }) => clientID);
  const [accounts, families, lifestyles] = await Promise.all([
    userSchema.find({ _id: { $in: ids }, isVerified: true }, ACCOUNT).lean(),
    familySchema.find({ clientID: { $in: ids } }).select("-_id clientID familyBasedOutOf aboutMyFamily").lean(),
    lifestyleSchema.find({ clientID: { $in: ids } }).select("-_id clientID dietaryHabits").lean(),
  ]);
  const byMember = (rows) => new Map(rows.map((row) => [String(row.clientID), row]));
  const [detailsOf, familyOf, lifestyleOf] = [details, families, lifestyles].map(byMember);
  // Members shown only to those who fit their partner preference keep it here, to test viewers against it.
  const strict = accounts.filter((account) => visibilityOf(account) === "criteria").map(({ _id }) => _id);
  const wishesOf = byMember(strict.length ? await partnerPreferenceSchema.find({ clientID: { $in: strict } }).lean() : []);
  const wishes = new Map(await Promise.all(strict.map(async (id) => [String(id), await preferenceFilters(wishesOf.get(String(id)))])));

  return accounts.map(({ _id, description, planBenefits, profileVisibility, hiddenUntil, lastSeenPrivacy, ...account }) => {
    const privacy = { _id, memberShipExpiryDate: account.memberShipExpiryDate, planBenefits, profileVisibility, hiddenUntil, lastSeenPrivacy };
    const id = String(_id);
    const { clientID, education, aboutMyCareer, ...own } = detailsOf.get(id);
    const family = familyOf.get(id);
    const facts = {
      ...account,
      ...own,
      id,
      education: education?.qualification,
      familyBasedOutOf: family?.familyBasedOutOf,
      diet: lifestyleOf.get(id)?.dietaryHabits,
      paid: membershipService.isActive(account),
      visibility: visibilityOf(privacy), // "all", "criteria", "incognito" or "hidden"
      lastSeen: settingOf(privacy, "lastSeenPrivacy"), // "all", "accepted" or "none"
      ...(visibilityOf(privacy) === "criteria" ? { wishes: wishes.get(id) } : {}),
    };
    const filled = [description, aboutMyCareer, family?.aboutMyFamily, facts.education, facts.occupation, facts.income, facts.height, facts.city, facts.religion, facts.motherTongue, facts.diet, facts.familyBasedOutOf].filter(Boolean);
    return { ...facts, completeness: filled.length / 12 };
  });
}

// After its minute a set is still answered with for up to this long while the new one loads in the background,
// so nobody waits for the reload. Changes that must show at once call clearFacts().
const STALE_FOR = 10 * 60 * 1000;

function fetchSet(gender) {
  const value = load(gender); // the promise is kept, so that many requests at once load it only once
  const entry = { value, expires: Date.now() + TTL, ready: false };
  sets.set(gender, entry);
  value.then(
    () => {
      entry.ready = true;
    },
    () => sets.get(gender) === entry && sets.delete(gender),
  );
  return entry;
}

function getFacts(gender) {
  const hit = sets.get(gender);
  const now = Date.now();
  if (hit && hit.expires > now) return hit.value;
  if (TTL > 0 && hit?.ready && hit.expires + STALE_FOR > now) {
    if (!hit.refreshing) {
      hit.refreshing = true;
      const next = load(gender);
      next.then(
        () => sets.get(gender) === hit && sets.set(gender, { value: next, expires: Date.now() + TTL, ready: true }),
        () => {
          hit.refreshing = false; // the next request tries again
        },
      );
    }
    return hit.value;
  }
  return fetchSet(gender).value;
}

/** Loads both sets, so that the first member after a restart does not wait for them. */
const warmFacts = () => Promise.all(["M", "F"].map(getFacts));

module.exports = { getFacts, warmFacts, clearFacts: () => sets.clear() };
