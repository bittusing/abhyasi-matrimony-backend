const mongoose = require("mongoose");
const userSchema = require("../../schemas/user.schema");
const familySchema = require("../../schemas/familyDetails.schema");
const lifestyleSchema = require("../../schemas/lifestyle.schema");
const interestSchema = require("../../schemas/interest.schema");
const partnerPreferenceSchema = require("../../schemas/partnerPreference.schema");
const personalDetailsSchema = require("../../schemas/personalDetails.schema");
const membershipService = require("../membership/membershipService");
const { getLookupMaps, placeLabels } = require("../../helper_functions/lookups");
const { describeWishes, commonGround } = require("./lookingFor");
const { photosFor } = require("../../helper_functions/photoAccess");
const { displayName } = require("../../helper_functions/profileLabels");
const { livesAbroad, incomeLabel, incomeInUsd } = require("../../helper_functions/money");
const { lastSeenFor, phoneOpen, isInvisible } = require("../../helper_functions/privacyRules");
const { canSeeProfile } = require("./privacy");
const { withText: promptsWithText } = require("./prompts");

const YES_NO = { Y: "Yes", N: "No" };
const NOT_FILLED = "Not filled";
const pad = (number) => String(number).padStart(2, "0");
const formatDate = (value) => {
  if (!value) return undefined;
  const date = new Date(value);
  return `${pad(date.getDate())}/${pad(date.getMonth() + 1)}/${date.getFullYear()}`;
};
const includes = (list, id) => (list || []).some((each) => String(each) === String(id));

/** "You and them": what both members have in common. */
function compare(me, them, myLifestyle, theirLifestyle, label) {
  const rows = [];
  const add = (name, isMatched, value) => rows.push({ label: name, isMatched: Boolean(isMatched), value: value || NOT_FILLED });
  const FIVE_YEARS = 5 * 365.25 * 24 * 60 * 60 * 1000;

  add("Age", me.dob && them.dob && Math.abs(new Date(me.dob) - new Date(them.dob)) <= FIVE_YEARS, formatDate(me.dob));
  add("Marital status", (me.maritalStatus === "nvm") === (them.maritalStatus === "nvm"), label("maritalStatus", me.maritalStatus));
  if (me.disability && them.disability) add("Disability", me.disability === them.disability, label("disability", me.disability));
  if (me.religion && them.religion) add("Religion", me.religion === them.religion, label("religion", me.religion));
  if (me.motherTongue && them.motherTongue) add("Mother tongue", me.motherTongue === them.motherTongue, label("motherTongue", me.motherTongue));
  for (const [name, field] of [["Smoking", "smokingHabits"], ["Drinking", "drinkingHabits"]]) {
    if (myLifestyle?.[field] && theirLifestyle?.[field]) add(name, myLifestyle[field] === theirLifestyle[field], label(field, myLifestyle[field]));
  }
  // Manglik members match manglik or partly manglik ones; the other two answers match themselves.
  const isManglik = (value) => value === "man" || value === "ang";
  add("Manglik", ["N/A", "non"].includes(me.manglik) ? me.manglik === them.manglik : isManglik(them.manglik), label("manglik", me.manglik));

  const isMan = me.gender === "M";
  const fits = (mine, theirs, lowest, highest) => (isMan ? theirs >= lowest && theirs <= mine + 2 : theirs >= mine - 2 && theirs <= highest);
  add("Height", fits(me.height, them.height, 48, 84), label("height", me.height));
  add("Income", fits(me.income, them.income, 0, 14), label("income", me.income));
  return rows;
}

/**
 * The full profile of one member as another member sees it, and a record of the visit.
 * Contact details are only included after the viewer has unlocked them or the member has shared them.
 */
async function getProfileDetail(viewerId, targetId) {
  if (!mongoose.isValidObjectId(targetId)) throw new Error("This profile was not found.");
  const own = String(viewerId) === String(targetId);
  const [target, viewer, family, lifestyle, them, me, myLifestyle, sentInterest, receivedInterest, preference, lookup] = await Promise.all([
    userSchema.findById(targetId).select("-password -visitors -shortlistedProfiles -ignoreList -unlockedProfiles -kycData").lean(),
    userSchema.findById(viewerId).select("shortlistedProfiles ignoreList blockList unlockedProfiles contactSharedWith memberShipExpiryDate planBenefits.flags countryCode").lean(),
    familySchema.findOne({ clientID: targetId }).lean(),
    lifestyleSchema.findOne({ clientID: targetId }).lean(),
    personalDetailsSchema.findOne({ clientID: targetId }).lean(),
    personalDetailsSchema.findOne({ clientID: viewerId }).lean(),
    lifestyleSchema.findOne({ clientID: viewerId }).lean(),
    interestSchema.findOne({ requester_id: viewerId, receiver_id: targetId }).select("status isSuper").lean(),
    interestSchema.findOne({ requester_id: targetId, receiver_id: viewerId }).select("status isSuper").lean(),
    partnerPreferenceSchema.findOne({ clientID: targetId }).lean(),
    getLookupMaps(),
  ]);
  if (!target) throw new Error("This profile is no longer available.");
  // Members who are not verified (or were suspended by an admin) and members who blocked the viewer are not shown.
  if (!own && (!target.isVerified || includes(target.blockList, viewerId))) throw new Error("This profile is not available.");
  if (!own && !(await canSeeProfile(viewerId, target))) throw new Error("This profile is not available.");

  const place = them || {};
  const [home, birth, familyPlace] = await Promise.all([
    placeLabels(place),
    placeLabels({ country: place.countryOfBirth, state: place.stateOfBirth, city: place.cityOfBirth }),
    placeLabels({ country: family?.familyBasedOutOf }),
  ]);

  const label = (name, value) => lookup[name]?.get(String(value));
  const show = (name, value) => label(name, value) || value;
  const all = (name, values) => (values || []).map((value) => show(name, value)).join(", ");
  const yesNo = (value) => YES_NO[value] || NOT_FILLED;
  // Each member sees incomes in their own currency (dollars abroad, rupees in India); members see their own as they chose it.
  const viewerAbroad = own ? undefined : livesAbroad({ country: me?.country, countryCode: viewer?.countryCode });
  const inUsdList = Boolean(incomeInUsd(place) && lookup.usdIncome);
  const income = (code, usdList) => incomeLabel(code, { inUsdList: usdList, viewerAbroad, lookup }) || code;
  const contactSharedWithMe = !own && includes(target.contactSharedWith, viewerId);
  const isUnlocked = own || contactSharedWithMe || includes(viewer?.unlockedProfiles, targetId);
  const seesPhotos = receivedInterest || sentInterest?.status === "accept" || contactSharedWithMe;
  const contact = (value) => (isUnlocked ? value : "");
  // Mobile number privacy: unlocked numbers still need the member's setting to allow them.
  const phoneShown = phoneOpen(target, { own, sharedWithMe: contactSharedWithMe, theySent: Boolean(receivedInterest), theyAccepted: sentInterest?.status === "accept" });
  const phone = (value) => (phoneShown ? contact(value) : "");

  const basic = {
    cast: show("casts", place.cast),
    height: show("height", place.height),
    state: home.state,
    city: home.city,
    country: home.country,
    religion: show("religion", place.religion),
    residentialStatus: show("residentialStatus", place.residentialStatus),
    motherTongue: show("motherTongue", place.motherTongue),
  };

  const data = {
    miscellaneous: {
      residentialStatus: basic.residentialStatus,
      motherTongue: basic.motherTongue,
      religion: basic.religion,
      country: home.country,
      state: home.state,
      city: home.city,
      gender: place.gender === "M" ? "Male" : "Female",
      heartsId: target.heartsId,
      // The full name once the contact is open (own profile, shared or unlocked); "R Sharma" before that.
      displayName: (isUnlocked && String(target.name || "").trim()) || displayName(target.name) || `ABH-${target.heartsId}`,
      lastActiveAt: lastSeenFor(target, { own, accepted: sentInterest?.status === "accept" || receivedInterest?.status === "accept" }),
      phoneHidden: isUnlocked && !phoneShown, // the member shows the number to nobody, or only to interests
      // "new", "accept" or "reject"; null when no interest was sent in that direction
      sentInterest: sentInterest?.status || null,
      receivedInterest: receivedInterest?.status || null,
      isIgnored: includes(viewer?.ignoreList, targetId),
      isBlocked: includes(viewer?.blockList, targetId),
      isSuperSent: Boolean(sentInterest?.isSuper),
      isSuperReceived: Boolean(receivedInterest?.isSuper),
      ...photosFor(target, { id: String(viewerId), photosFrom: new Set(seesPhotos ? [String(targetId)] : []), photoAlbum: membershipService.hasBenefit(viewer, "photoAlbum") }),
      clientID: target._id,
      isUnlocked,
      photoRequested: includes(target.photoRequests, viewerId),
      contactSharedWithMe,
      contactSharedByMe: includes(viewer?.contactSharedWith, targetId),
      canShareContact: membershipService.hasBenefit(viewer, "contactSharing"),
      isSpotlight: new Date(target.spotlightUntil || 0) > new Date(),
      isMembershipActive: membershipService.isActive(viewer),
      isVerified: target.kycStatus === "verified",
      goldBadge: membershipService.hasBenefit(target, "goldBadge") || target.badgeVerification?.status === "verified",
      idVerified: target.badgeVerification?.status === "verified",
      isPaid: membershipService.isActive(target),
      planName: membershipService.isActive(target) ? target.planName || null : null,
      isShortlisted: includes(viewer?.shortlistedProfiles, targetId),
    },
    basic,
    critical: { dob: formatDate(place.dob), maritalStatus: show("maritalStatus", place.maritalStatus) },
    about: {
      managedBy: show("managedBy", place.managedBy),
      description: target.description,
      bodyType: show("bodyType", place.bodyType),
      thalassemia: show("thalassemia", place.thalassemia),
      hivPositive: yesNo(place.hivPositive),
      disability: show("disability", place.disability),
    },
    education: {
      qualification: show("qualification", place.education?.qualification),
      otherUGDegree: show("qualification", place.education?.otherUGDegree),
      aboutEducation: place.education?.aboutEducation,
      school: place.education?.school,
    },
    career: {
      aboutMyCareer: place.aboutMyCareer,
      employed_in: show("employed_in", place.employed_in),
      occupation: show("occupation", place.occupation),
      organisationName: place.organisationName,
      linkedInUrl: own ? place.linkedInUrl : contact(place.linkedInUrl || ""), // like contact details: once unlocked
      interestedInSettlingAbroad: YES_NO[place.interestedInSettlingAbroad] || place.interestedInSettlingAbroad,
      income: income(place.income, inUsdList),
    },
    family: {
      familyStatus: show("familyStatus", family?.familyStatus),
      familyValues: show("familyValues", family?.familyValues),
      familyType: show("familyType", family?.familyType),
      familyIncome: income(family?.familyIncome, family?.familyIncomeCurrency === "USD" && Boolean(lookup.usdIncome)),
      fatherOccupation: show("fathersOccupation", family?.fatherOccupation),
      motherOccupation: show("mothersOccupation", family?.motherOccupation),
      brothers: family?.brothers,
      marriedBrothers: family?.marriedBrothers,
      sisters: family?.sisters,
      marriedSisters: family?.marriedSisters,
      gothra: family?.gothra,
      livingWithParents: show("livingWithParents", family?.livingWithParents),
      familyBasedOutOf: familyPlace.country,
      aboutMyFamily: family?.aboutMyFamily,
      familyOriginallyFrom: family?.familyOriginallyFrom,
      // Parents' names are private (the reference app shows only their occupations); the member sees their own.
      ...(own ? { fatherName: family?.fatherName, motherName: family?.motherName } : {}),
    },
    contact: {
      alternateEmail: contact(target.alternateEmail),
      altMobileNumber: phone(target.altMobileNumber),
      landline: phone(target.landline),
      numberBelongsTo: phone(target.numberBelongsTo || ""),
      phoneNumber: phone(`${target.countryCode || ""}${target.phoneNumber || ""}`),
      email: contact(target.email),
      name: contact(target.name),
    },
    kundali: {
      city: birth.city,
      country: birth.country,
      state: birth.state,
      tob: place.timeOfBirth,
      manglik: show("manglik", place.manglik),
      horoscope: show("horoscopes", place.horoscope),
      rashi: show("rashi", place.rashi),
      nakshatra: show("nakshatra", place.nakshatra),
      horoscopeMatch: place.horoscopeMatch,
    },
    lifeStyleData: {
      habits: show("habits", lifestyle?.habits),
      assets: show("assets", lifestyle?.assets),
      movies: show("movies", lifestyle?.movies),
      languages: all("motherTongue", lifestyle?.languages),
      foodICook: show("foodICook", lifestyle?.foodICook),
      hobbies: all("hobbies", lifestyle?.hobbies),
      vibes: lifestyle?.vibes || [],
      prompts: promptsWithText(lifestyle?.prompts),
      interest: all("interests", lifestyle?.interest),
      books: all("books", lifestyle?.books),
      dress: all("dressStyle", lifestyle?.dress),
      sports: all("sports", lifestyle?.sports),
      cuisine: all("cuisines", lifestyle?.cuisine),
      favRead: show("favRead", lifestyle?.favRead),
      favTVShow: show("favTVShow", lifestyle?.favTVShow),
      vacayDestination: show("vacayDestination", lifestyle?.vacayDestination),
      dietaryHabits: show("dietaryHabits", lifestyle?.dietaryHabits),
      drinkingHabits: show("drinkingHabits", lifestyle?.drinkingHabits),
      smokingHabits: show("smokingHabits", lifestyle?.smokingHabits),
      openToPets: yesNo(lifestyle?.openToPets),
      ownAHouse: yesNo(lifestyle?.ownAHouse),
      ownACar: yesNo(lifestyle?.ownACar),
      favMusic: all("music", lifestyle?.favMusic),
    },
  };

  const matchData = compare(me || {}, place, myLifestyle, lifestyle, label);
  return {
    ...data,
    inCommon: own ? [] : commonGround(me, place, myLifestyle, lifestyle, label, home.city),
    lookingFor: await describeWishes(preference, me, myLifestyle),
    matchData,
    matchPercentage: ((matchData.filter(({ isMatched }) => isMatched).length / matchData.length) * 100).toFixed(0),
  };
}

/** Adds the viewer to the member's visitors. True when this is their first visit. */
async function recordVisit(viewerId, targetId) {
  if (String(viewerId) === String(targetId)) return false;
  // Incognito and hidden members browse without leaving a visit.
  if (isInvisible(await userSchema.findById(viewerId).select("profileVisibility hiddenUntil memberShipExpiryDate planBenefits.flags").lean())) return false;
  const { modifiedCount } = await userSchema.updateOne({ _id: targetId, visitors: { $ne: String(viewerId) } }, { $push: { visitors: String(viewerId) } });
  return modifiedCount > 0;
}

module.exports = { getProfileDetail, recordVisit };
