const mongoose = require("mongoose");
const { retryOnDuplicate } = require("../../helper_functions/retryDuplicate");
const userSchema = require("../../schemas/user.schema");
const interestSchema = require("../../schemas/interest.schema");
const membershipService = require("../membership/membershipService");
const { spendOne, left } = require("../addons/addonService");
const { clearFacts } = require("./memberFacts");
const { sendNotificationToUser } = require("../../helper_functions/notification");

const SPOTLIGHT_TIME = 24 * 60 * 60 * 1000;

/** Explains why nothing could be spent, in a way that makes the website and app offer the plans. */
async function notAllowed(userId, { withoutPlan, used }) {
  const user = await userSchema.findById(userId).select("memberShipExpiryDate").lean();
  return Object.assign(new Error(membershipService.isActive(user) ? used : withoutPlan), { upgradeRequired: true });
}

/** Sends a Super Interest, or turns an interest that is still waiting into one. Uses one from the plan. */
async function makeSuper(userId, targetId) {
  const pair = { requester_id: userId, receiver_id: targetId };
  const current = await interestSchema.findOne(pair).select("status isSuper").lean();
  if (current?.isSuper) return { already: true };
  if (current && current.status !== "new") throw new Error("This member has already answered your interest.");

  // Claim the interest first: of several quick presses only one goes on to spend from the plan.
  const before = await retryOnDuplicate(() =>
    interestSchema.findOneAndUpdate(pair, { $setOnInsert: { status: "new", isSuper: true, timeStamp: new Date() } }, { upsert: true, new: false }).lean()
  );
  if (before) {
    const { modifiedCount } = await interestSchema.updateOne({ ...pair, status: "new", isSuper: { $ne: true } }, { isSuper: true, timeStamp: new Date() });
    if (!modifiedCount) return { already: true };
  }

  const spent = await spendOne(userId, "superInterests");
  if (!spent) {
    // Nothing left in the plan: undo the claim, and send nothing that was not there before.
    if (before) await interestSchema.updateOne(pair, { isSuper: false });
    else await interestSchema.deleteOne({ ...pair, status: "new", isSuper: true });
    throw Object.assign(new Error("You have no Super Interests left. Buy a Super Interest pack."), { upgradeRequired: true });
  }
  return { superInterestsLeft: left(spent, "superInterests") };
}

/**
 * Puts a member at the top of other members' matches for 24 hours.
 * Uses one spotlight from the plan when there is one left, otherwise one bought as a pack.
 */
async function startSpotlight(userId) {
  const now = new Date();
  const spotlightUntil = new Date(now.getTime() + SPOTLIGHT_TIME);
  const free = { isVerified: true, $or: [{ spotlightUntil: null }, { spotlightUntil: { $lte: now } }] };
  const updated = await spendOne(userId, "spotlights", { match: free, update: { $set: { spotlightUntil } } });
  if (!updated) {
    const user = await userSchema.findById(userId).select("isVerified spotlightUntil memberShipExpiryDate").lean();
    if (!user?.isVerified) throw new Error("Your profile is not verified yet.");
    if (user.spotlightUntil > now) throw new Error("Your spotlight is already running.");
    if (!membershipService.isActive(user)) throw Object.assign(new Error("You have no spotlights left. Buy a spotlight pack."), { upgradeRequired: true });
    throw await notAllowed(userId, { withoutPlan: "You need a membership plan to use the spotlight.", used: "You have used all the spotlights in your plan. Buy a spotlight pack." });
  }
  clearFacts(); // visible at once
  return { spotlightUntil, left: left(updated, "spotlights") };
}

/** Shares the member's phone number and email with one other member, or takes that back. */
async function shareContact(userId, targetId, share) {
  if (typeof targetId !== "string" || !mongoose.isValidObjectId(targetId) || targetId === String(userId)) throw new Error("This profile was not found.");
  if (!share) {
    await userSchema.updateOne({ _id: userId }, { $pull: { contactSharedWith: targetId } });
    return;
  }
  const [user, target] = await Promise.all([
    userSchema.findById(userId).select("blockList isVerified memberShipExpiryDate planBenefits.flags").lean(),
    userSchema.exists({ _id: targetId, isVerified: true, blockList: { $ne: String(userId) } }),
  ]);
  if (!target || !user?.isVerified) throw new Error("This profile is not available.");
  if (user.blockList?.includes(targetId)) throw new Error("You have blocked this member. Unblock them first.");
  if (!membershipService.hasBenefit(user, "contactSharing")) throw Object.assign(new Error("Choose a plan to share your contact details."), { upgradeRequired: true });
  const { modifiedCount } = await userSchema.updateOne({ _id: userId, contactSharedWith: { $ne: targetId } }, { $push: { contactSharedWith: targetId } });
  if (modifiedCount) void sendNotificationToUser(targetId, "Contact shared with you!", "A member has shared their phone number with you. Open the app to see it.", { type: "contactShared", route: `/profile/${userId}` });
}

/** Asks a member without a visible photo to show one. Asking again changes nothing. */
async function requestPhoto(userId, targetId) {
  if (typeof targetId !== "string" || !mongoose.isValidObjectId(targetId) || targetId === String(userId)) throw new Error("This profile was not found.");
  const own = String(userId);
  const { matchedCount, modifiedCount } = await userSchema.updateOne({ _id: targetId, isVerified: true, blockList: { $ne: own } }, { $addToSet: { photoRequests: own } });
  if (!matchedCount) throw new Error("This profile is not available.");
  if (modifiedCount) void sendNotificationToUser(targetId, "Photo request", "A member would like to see your photo. Add one to get more replies.", { type: "photoRequest", route: "/my-profile" });
}

module.exports = { requestPhoto, makeSuper, startSpotlight, shareContact };
