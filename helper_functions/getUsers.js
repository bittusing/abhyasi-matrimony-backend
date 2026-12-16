const userSchema = require("../schemas/user.schema");
const personalDetailsSchema = require("../schemas/personalDetails.schema");
const interestSchema = require("../schemas/interest.schema");
const notificationSchema = require("../schemas/notification.schema");
const membershipService = require("../services/membership/membershipService");
const { addLabels, displayName } = require("./profileLabels");
const _ = require("lodash");

const CARD_DETAILS = "-_id clientID dob cast height city state country income gender occupation education.qualification maritalStatus managedBy";
const CARD_ACCOUNT = "name heartsId profilePic.id profilePic.s3Link profilePic.primary isVerified kycStatus memberShipExpiryDate planBenefits.flags.goldBadge lastActiveAt createdAt";

const setOf = (ids) => new Set((ids || []).map(String));

/** What the signed-in member has done so far. Decides who they see and how each card looks. */
async function getViewer(userId) {
  const [user, sent, declined] = await Promise.all([
    userSchema.findById(userId).select("blockList ignoreList shortlistedProfiles memberShipExpiryDate").lean(),
    interestSchema.find({ requester_id: userId }).select("-_id receiver_id status").lean(),
    interestSchema.find({ receiver_id: userId, status: "reject" }).select("-_id requester_id").lean(),
  ]);
  return {
    id: String(userId),
    blocked: setOf(user?.blockList),
    ignored: setOf(user?.ignoreList),
    shortlisted: setOf(user?.shortlistedProfiles),
    sentInterests: new Map(sent.map(({ receiver_id, status }) => [String(receiver_id), status])),
    declined: setOf(declined.map(({ requester_id }) => requester_id)),
    isMembershipActive: membershipService.isActive(user),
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
      displayName: displayName(account.name),
      profilePic: account.profilePic || [],
      lastActiveAt: account.lastActiveAt,
      joinedAt: account.createdAt,
      isPaid: membershipService.isActive(account),
      isVerified: account.kycStatus === "verified",
      goldBadge: membershipService.hasBenefit(account, "goldBadge"),
      sentInterest: viewer.sentInterests.get(id) || null,
      isIgnored: viewer.ignored.has(id),
      isShortlisted: viewer.shortlisted.has(id),
      isMembershipActive: viewer.isMembershipActive, // the viewer's plan
    });
  }
  return addLabels(cards);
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
