const userSchema = require("../schemas/user.schema");
const personalDetailsSchema = require("../schemas/personalDetails.schema");
const interestSchema = require("../schemas/interest.schema");
const notificationSchema = require("../schemas/notification.schema");
const membershipService = require("../services/membership/membershipService");
const { addLabels, displayName } = require("./profileLabels");
const { photosFor } = require("./photoAccess");
const { lastSeenFor } = require("./privacyRules");
const { livesAbroad } = require("./money");
const _ = require("lodash");

const CARD_DETAILS = "-_id clientID dob cast height city state country income incomeCurrency gender occupation education.qualification maritalStatus managedBy";
const CARD_ACCOUNT = "name heartsId planName profilePic.id profilePic.s3Link profilePic.primary isVerified kycStatus memberShipExpiryDate planBenefits.flags.goldBadge planBenefits.flags.privacyFilters badgeVerification.status lastActiveAt createdAt photoPrivacy spotlightUntil albumPrivacy lastSeenPrivacy";

const setOf = (ids) => new Set((ids || []).map(String));

/** What the signed-in member has done so far. Decides who they see and how each card looks. */
async function getViewer(userId) {
  const [user, sent, received, sharedBy, photoAsked, details] = await Promise.all([
    userSchema.findById(userId).select("blockList ignoreList shortlistedProfiles memberShipExpiryDate planBenefits.flags.photoAlbum countryCode").lean(),
    interestSchema.find({ requester_id: userId }).select("-_id receiver_id status isSuper").lean(),
    interestSchema.find({ receiver_id: userId }).select("-_id requester_id status isSuper").lean(),
    userSchema.distinct("_id", { contactSharedWith: String(userId) }),
    userSchema.distinct("_id", { photoRequests: String(userId) }),
    personalDetailsSchema.findOne({ clientID: userId }).select("-_id country").lean(),
  ]);
  const accepted = sent.filter(({ status }) => status === "accept").map(({ receiver_id }) => receiver_id);
  return {
    id: String(userId),
    blocked: setOf(user?.blockList),
    ignored: setOf(user?.ignoreList),
    shortlisted: setOf(user?.shortlistedProfiles),
    sentInterests: new Map(sent.map(({ receiver_id, status }) => [String(receiver_id), status])),
    receivedInterests: new Map(received.map(({ requester_id, status }) => [String(requester_id), status])),
    superSent: setOf(sent.filter(({ isSuper }) => isSuper).map(({ receiver_id }) => receiver_id)),
    superReceived: setOf(received.filter(({ isSuper, status }) => isSuper && status === "new").map(({ requester_id }) => requester_id)),
    declined: setOf(received.filter(({ status }) => status === "reject").map(({ requester_id }) => requester_id)),
    // Members whose photos the viewer may see even when they are private
    photosFrom: setOf([...received.map(({ requester_id }) => requester_id), ...accepted, ...sharedBy]),
    contactSharedBy: setOf(sharedBy),
    photoAsked: setOf(photoAsked),
    isMembershipActive: membershipService.isActive(user),
    // "Photo album access": sees all photos of members who show their album only to paid members
    photoAlbum: membershipService.hasBenefit(user, "photoAlbum"),
    // Incomes are shown in dollars to members abroad
    abroad: livesAbroad({ country: details?.country, countryCode: user?.countryCode }),
  };
}

/** Loads the cards for these ids, in the same order. Leaves out members who are not verified or who blocked the viewer. */
async function getCards(ids, viewer) {
  if (!ids.length) return [];
  const [details, accounts] = await Promise.all([
    personalDetailsSchema.find({ clientID: { $in: ids } }).select(CARD_DETAILS).lean(),
    userSchema.find({ _id: { $in: ids }, isVerified: true, blockList: { $ne: viewer.id } }).select(CARD_ACCOUNT).lean(),
  ]);
  const detailsOf = new Map(details.map((item) => [String(item.clientID), item]));
  const accountOf = new Map(accounts.map((item) => [String(item._id), item]));

  const cards = [];
  for (const id of new Set(ids.map(String))) {
    const item = detailsOf.get(id);
    const account = accountOf.get(id);
    if (!item || !account) continue;
    cards.push({
      ...item,
      heartsId: account.heartsId,
      displayName: displayName(account.name) || `ABH-${account.heartsId}`, // a one-word name stays private
      ...photosFor(account, viewer),
      lastActiveAt: lastSeenFor(account, { accepted: viewer.sentInterests.get(id) === "accept" || viewer.receivedInterests.get(id) === "accept" }),
      joinedAt: account.createdAt,
      isPaid: membershipService.isActive(account),
      planName: membershipService.isActive(account) ? account.planName || null : null,
      isVerified: account.kycStatus === "verified",
      goldBadge: membershipService.hasBenefit(account, "goldBadge") || account.badgeVerification?.status === "verified",
      idVerified: account.badgeVerification?.status === "verified",
      photoRequested: viewer.photoAsked.has(id),
      isSpotlight: new Date(account.spotlightUntil || 0) > new Date(),
      sentInterest: viewer.sentInterests.get(id) || null,
      receivedInterest: viewer.receivedInterests.get(id) || null,
      isSuperSent: viewer.superSent.has(id),
      isSuperReceived: viewer.superReceived.has(id),
      isIgnored: viewer.ignored.has(id),
      isShortlisted: viewer.shortlisted.has(id),
      isMembershipActive: viewer.isMembershipActive, // the viewer's plan
    });
  }
  return addLabels(cards, { viewerAbroad: viewer.abroad });
}

module.exports = {
  getViewer,
  getCards,

  /**
   * The cards for one list of ids.
   * @param flag "ignoreInterestData" also keeps members to whom an interest was sent
   * @param ignoreBlock keeps members the viewer has blocked
   * @param ignoreDeclinedProfiles keeps members whose interest the viewer declined
   * @param ignoreShuffling keeps the order of `ids`
   */
  getListView: async (ids, currentUserId, flag, ignoreBlock, ignoreDeclinedProfiles, ignoreShuffling) => {
    const viewer = await getViewer(currentUserId);
    const wanted = (ids || []).map(String).filter(
      (id) =>
        (flag === "ignoreInterestData" || !viewer.sentInterests.has(id)) &&
        (ignoreDeclinedProfiles || !viewer.declined.has(id)) &&
        (ignoreBlock || !viewer.blocked.has(id))
    );
    const cards = await getCards(wanted, viewer);
    const ordered = ignoreShuffling ? cards : _.shuffle(cards);
    const [ignored, others] = _.partition(ordered, "isIgnored");
    return others.concat(ignored);
  },

  /** How many of these profiles the member has not seen in this list yet */
  getNotificationCount: async (filteredProfiles, currId, type) => {
    const seen = setOf((await notificationSchema.findOne({ clientID: currId, type }).select("ids").lean())?.ids);
    return filteredProfiles.filter(({ clientID }) => !seen.has(String(clientID))).length;
  },
};
