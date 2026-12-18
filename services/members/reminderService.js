/**
 * "Remind": the sender of an interest that is still waiting nudges the other member.
 *
 * Rules
 * - Only the sender of a pending ("new") interest can remind; not after it was accepted or declined,
 *   and not when either member blocked or ignored the other.
 * - One reminder per 24 hours per interest, counted from the interest or from the last reminder.
 * - Free members: 1 reminder per interest. An active plan with the "reminders" flag: up to 3.
 * - The other member gets a push notification and an email, unless they turned off "Contact alert" emails
 *   (notificationPrefs.email.contactAlert).
 */
const interestSchema = require("../../schemas/interest.schema");
const userSchema = require("../../schemas/user.schema");
const membershipService = require("../membership/membershipService");
const { sendNotificationToUser } = require("../../helper_functions/notification");
const { getViewer, getCards } = require("../../helper_functions/getUsers");
const { primaryPhotoId } = require("../../helper_functions/photoAccess");
const mail = require("../mail/mailService");
const { interestReminder } = require("../mail/templates/interestReminder");

const GAP = 24 * 60 * 60 * 1000;
const FREE_MAX = 1;
const PLAN_MAX = 3;

const fail = (message, extra = {}) => Object.assign(new Error(message), extra);
const maxFor = (user) => (membershipService.hasBenefit(user, "reminders") ? PLAN_MAX : FREE_MAX);

/** What the sender's card shows: how many reminders are left and when the next one is allowed. */
function stateOf(interest, max) {
  const count = interest?.reminderCount || 0;
  const remindersLeft = Math.max(0, max - count);
  const base = interest?.lastRemindedAt || interest?.timeStamp;
  const next = base ? new Date(new Date(base).getTime() + GAP) : null;
  return { reminderCount: count, remindersLeft, nextReminderAt: remindersLeft && next && next > new Date() ? next : null };
}

const whenText = (date) =>
  new Date(date).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });

async function remind(userId, targetId) {
  const own = String(userId);
  const [me, target, interest] = await Promise.all([
    userSchema.findById(own).select("name blockList ignoreList memberShipExpiryDate planBenefits").lean(),
    userSchema.findOne({ _id: targetId, isVerified: true }).select("name email blockList ignoreList notificationPrefs").lean(),
    interestSchema.findOne({ requester_id: own, receiver_id: targetId }).lean(),
  ]);
  if (!target) throw fail("This profile is not available.");
  if (!interest) throw fail("Send an interest first.");
  if (interest.status === "accept") throw fail("This member has already accepted your interest.");
  if (interest.status !== "new") throw fail("This member has already answered your interest.");
  const has = (list, id) => (list || []).map(String).includes(String(id));
  if (has(me?.blockList, targetId) || has(me?.ignoreList, targetId) || has(target.blockList, own) || has(target.ignoreList, own)) {
    throw fail("You cannot send a reminder to this member.");
  }

  const max = maxFor(me);
  const state = stateOf(interest, max);
  if (!state.remindersLeft) {
    if (max === FREE_MAX) throw fail("You have used your reminder for this interest. Upgrade to send more reminders.", { upgradeRequired: true });
    throw fail("You have sent all the reminders for this interest.");
  }
  if (state.nextReminderAt) throw fail(`You can send the next reminder after ${whenText(state.nextReminderAt)}.`, { nextReminderAt: state.nextReminderAt });

  // One write that checks everything again, so that two quick presses send one reminder.
  const cutoff = new Date(Date.now() - GAP);
  const now = new Date();
  const updated = await interestSchema.findOneAndUpdate(
    {
      _id: interest._id,
      status: "new",
      $and: [
        { $or: [{ reminderCount: { $exists: false } }, { reminderCount: { $lt: max } }] },
        { $or: [{ lastRemindedAt: { $lte: cutoff } }, { lastRemindedAt: null, timeStamp: { $lte: cutoff } }] },
      ],
    },
    { $inc: { reminderCount: 1 }, $set: { lastRemindedAt: now } },
    { new: true }
  ).lean();
  if (!updated) throw fail("A reminder was just sent. Please try again later.");

  const first = String(me?.name || "A member").split(" ")[0];
  void sendNotificationToUser(targetId, "Reminder received", `${first} sent you a reminder about their interest. Respond now!`);
  void emailReminder(own, target).catch((error) => console.error("Reminder email:", error.message));

  return { ...stateOf(updated, max), remindedAt: now };
}

/** The email to the member who was reminded, with the sender's card as they would see it. */
async function emailReminder(senderId, target) {
  if (!target.email || target.notificationPrefs?.email?.contactAlert === false) return;
  const viewer = await getViewer(target._id);
  const [card] = await getCards([senderId], viewer);
  if (!card) return;
  const site = (process.env.WEBSITE_URL || "https://abhyasimatrimony.com").replace(/\/$/, "");
  const api = (process.env.PUBLIC_API_URL || "https://api.abhyasimatrimony.com").replace(/\/$/, "");
  const photoId = primaryPhotoId(card.profilePic || []);
  const age = card.dob ? Math.floor((Date.now() - new Date(card.dob)) / (365.25 * 24 * 60 * 60 * 1000)) : null;
  const height = card.height ? `${Math.floor(card.height / 12)}' ${card.height % 12}"` : null;
  const { subject, html, text } = interestReminder({
    receiverName: String(target.name || "").split(" ")[0],
    sender: {
      name: card.displayName,
      age,
      height,
      place: [card.labels?.city, card.labels?.state].filter(Boolean).join(", "),
      education: card.labels?.qualification,
      occupation: card.labels?.occupation,
      photoUrl: photoId ? `${api}/api/profile/file/${senderId}/${encodeURIComponent(photoId)}?w=300` : null,
    },
    links: { accept: `${site}/activity`, profile: `${site}/profile/${senderId}`, settings: `${site}/settings` },
  });
  await mail.send({ to: target.email, subject, html, text });
}

/**
 * Adds reminder details to activity cards. Sent list: remindersLeft and nextReminderAt.
 * Received list: remindedAt and reminderCount, so the card can say "Reminder Received".
 */
async function addReminderInfo(userId, cards, side) {
  if (!cards?.length) return cards;
  const ids = cards.map((card) => card.clientID);
  if (side === "sent") {
    const [me, rows] = await Promise.all([
      userSchema.findById(userId).select("memberShipExpiryDate planBenefits").lean(),
      interestSchema.find({ requester_id: userId, receiver_id: { $in: ids } }).select("receiver_id status timeStamp reminderCount lastRemindedAt").lean(),
    ]);
    const max = maxFor(me);
    const byId = new Map(rows.map((row) => [String(row.receiver_id), row]));
    for (const card of cards) {
      const row = byId.get(String(card.clientID));
      if (row?.status === "new") Object.assign(card, stateOf(row, max));
    }
  } else {
    const rows = await interestSchema
      .find({ receiver_id: userId, requester_id: { $in: ids }, reminderCount: { $gt: 0 } })
      .select("requester_id reminderCount lastRemindedAt")
      .lean();
    const byId = new Map(rows.map((row) => [String(row.requester_id), row]));
    for (const card of cards) {
      const row = byId.get(String(card.clientID));
      if (row) Object.assign(card, { reminderCount: row.reminderCount, remindedAt: row.lastRemindedAt });
    }
  }
  return cards;
}

module.exports = { remind, addReminderInfo, stateOf, GAP, FREE_MAX, PLAN_MAX };
