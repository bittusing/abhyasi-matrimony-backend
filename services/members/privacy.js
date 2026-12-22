const userSchema = require("../../schemas/user.schema");
const personalDetailsSchema = require("../../schemas/personalDetails.schema");
const lifestyleSchema = require("../../schemas/lifestyle.schema");
const partnerPreferenceSchema = require("../../schemas/partnerPreference.schema");
const interestSchema = require("../../schemas/interest.schema");
const { preferenceFilters, tester, castGroupsOf } = require("./matchFilters");
const { clearFacts } = require("./memberFacts");
const rules = require("../../helper_functions/privacyRules");

/**
 * Who may see and contact whom under the Privacy Settings and "Hide My Profile".
 *  - hidden / incognito: not shown to anybody without an interest between the two; nobody new can send an interest.
 *  - "Only to matches that fit My criteria": shown only to members who fit the partner preference;
 *    interests from others go to "Filtered interests".
 */
const fail = (message, extra = {}) => Object.assign(new Error(message), extra);

/** A member's details in the same shape as the match facts, to test them against somebody's partner preference. */
async function factsOf(userId) {
  const [details, lifestyle] = await Promise.all([
    personalDetailsSchema.findOne({ clientID: userId }).select("-_id dob height country state city income incomeCurrency employed_in residentialStatus maritalStatus occupation religion cast motherTongue education.qualification manglik horoscope haveChildren managedBy").lean(),
    lifestyleSchema.findOne({ clientID: userId }).select("-_id dietaryHabits").lean(),
  ]);
  if (!details) return null;
  return { ...details, id: String(userId), education: details.education?.qualification, diet: lifestyle?.dietaryHabits };
}

/** A test "does this member fit these wishes" that needs no other viewer data. */
const fitsWishes = (wishes, castGroups, ownerId) =>
  tester(wishes || {}, { id: String(ownerId), castGroups, photosFrom: new Set(), sentInterests: new Map(), receivedInterests: new Map(), shortlisted: new Set(), viewed: new Set(), details: {} });

/** Does `member` (facts) fit the owner's partner preference? */
async function fitsCriteriaOf(ownerId, member) {
  if (!member) return false;
  const [preference, castGroups] = await Promise.all([partnerPreferenceSchema.findOne({ clientID: ownerId }).lean(), castGroupsOf()]);
  return fitsWishes(await preferenceFilters(preference), castGroups, ownerId)(member);
}

/** An interest either way, or a shared contact either way. */
async function haveContact(a, b) {
  const [interest, shared] = await Promise.all([
    interestSchema.exists({ $or: [{ requester_id: a, receiver_id: b }, { requester_id: b, receiver_id: a }] }),
    userSchema.exists({ $or: [{ _id: a, contactSharedWith: String(b) }, { _id: b, contactSharedWith: String(a) }] }),
  ]);
  return Boolean(interest || shared);
}

/** May the viewer open this member's profile? `owner` must have PRIVACY_FIELDS. */
async function canSeeProfile(viewerId, owner) {
  if (!owner || String(viewerId) === String(owner._id)) return true;
  const visibility = rules.visibilityOf(owner);
  if (visibility === "all") return true;
  if (await haveContact(viewerId, owner._id)) return true;
  if (visibility === "criteria") return fitsCriteriaOf(owner._id, await factsOf(viewerId));
  return false;
}

/**
 * Checks an interest before it is sent. Throws when it may not be sent; returns { filtered } when it goes
 * to the receiver's "Filtered interests".
 */
async function checkInterest(senderId, receiverId) {
  const [sender, receiver] = await Promise.all([
    userSchema.findById(senderId).select("hiddenUntil").lean(),
    userSchema.findById(receiverId).select(rules.PRIVACY_FIELDS).lean(),
  ]);
  if (rules.isHidden(sender)) throw fail("Your profile is hidden. Unhide it in Settings to send interests.");
  if (!receiver) return { filtered: false };
  const visibility = rules.visibilityOf(receiver);
  if (visibility === "all") return { filtered: false };
  // They wrote first or shared their contact: answering is always possible.
  const theyReached = await Promise.all([
    interestSchema.exists({ requester_id: receiverId, receiver_id: senderId }),
    userSchema.exists({ _id: receiverId, contactSharedWith: String(senderId) }),
  ]);
  if (theyReached.some(Boolean)) return { filtered: false };
  if (visibility !== "criteria") throw fail("This member is not taking new interests right now.");
  return { filtered: !(await fitsCriteriaOf(receiverId, await factsOf(senderId))) };
}

/** Members who fit the partner preference of every "criteria" member in these facts: a test per member. */
async function criteriaTest(viewerId) {
  let facts;
  let castGroups;
  return async (members) => {
    const strict = members.filter((member) => member.visibility === "criteria");
    if (!strict.length) return () => true;
    facts = facts === undefined ? await factsOf(viewerId) : facts;
    castGroups = castGroups || (await castGroupsOf());
    const allowed = new Set(strict.filter((member) => facts && fitsWishes(member.wishes, castGroups, member.id)(facts)).map(({ id }) => id));
    return (member) => member.visibility !== "criteria" || allowed.has(member.id);
  };
}

// ---- Settings ----

const masked = (user) => {
  const phone = String(user?.phoneNumber || "");
  return phone ? `${user.countryCode || ""} ${phone}`.trim() : "";
};

async function getPrivacy(userId) {
  const user = await userSchema.findById(userId).select(`${rules.PRIVACY_FIELDS} photoPrivacy phoneNumber countryCode`).lean();
  if (!user) throw fail("User not found.");
  const settings = Object.fromEntries(Object.keys(rules.CHOICES).map((key) => [key, rules.settingOf(user, key)]));
  return {
    settings: { ...settings, photoPrivacy: user.photoPrivacy || "all" },
    advancedUnlocked: rules.hasAdvanced(user),
    phone: masked(user),
    hiddenUntil: rules.isHidden(user) ? user.hiddenUntil : null,
  };
}

/** Saves one or more settings. Advanced ones other than "all" need "privacyFilters" in the plan. */
async function savePrivacy(userId, body = {}) {
  const user = await userSchema.findById(userId).select(rules.PRIVACY_FIELDS).lean();
  if (!user) throw fail("User not found.");
  const update = {};
  for (const [key, choices] of Object.entries(rules.CHOICES)) {
    if (body[key] === undefined) continue;
    if (!choices.includes(body[key])) throw fail("Please choose one of the options.");
    if (rules.ADVANCED.includes(key) && body[key] !== "all" && !rules.hasAdvanced(user)) {
      throw fail("Advanced privacy settings come with a paid membership.", { upgradeRequired: true });
    }
    update[key] = body[key];
  }
  if (!Object.keys(update).length) throw fail("Nothing to save.");
  await userSchema.updateOne({ _id: userId }, { $set: update });
  clearFacts(); // lists show the change at once
  return getPrivacy(userId);
}

async function hideProfile(userId, days) {
  const n = Number(days);
  if (!rules.HIDE_DAYS.includes(n)) throw fail("Please choose 7, 15 or 30 days.");
  const hiddenUntil = new Date(Date.now() + n * 24 * 60 * 60 * 1000);
  await userSchema.updateOne({ _id: userId }, { $set: { hiddenUntil } });
  clearFacts();
  return { hiddenUntil };
}

async function unhideProfile(userId) {
  await userSchema.updateOne({ _id: userId }, { $set: { hiddenUntil: null } });
  clearFacts();
  return { hiddenUntil: null };
}

module.exports = { factsOf, fitsCriteriaOf, canSeeProfile, checkInterest, criteriaTest, getPrivacy, savePrivacy, hideProfile, unhideProfile };
