const mongoose = require("mongoose");
const { retryOnDuplicate } = require("../../helper_functions/retryDuplicate");
const interestSchema = require("../../schemas/interest.schema");
const userSchema = require("../../schemas/user.schema");
const { sendNotificationToUser } = require("../../helper_functions/notification");
const { findMatches } = require("../../services/members/matchService");
const { makeSuper } = require("../../services/members/connectService");
const { getActivityList } = require("../../services/members/activityService");
const { checkInterest } = require("../../services/members/privacy");
const { remind } = require("../../services/members/reminderService");
const { sendOpening } = require("../../services/members/openingMessages");
const { sendContactAlert } = require("../../services/members/contactAlerts");

const ok = (res, message, data) => res.send({ code: "CH200", status: "success", message, ...data });
/** Runs a handler and answers with the error's message when it throws. */
const handle = (handler) => async (req, res) => {
  try {
    await handler(req, res);
  } catch (error) {
    if (error.upgradeRequired) return res.status(403).send({ code: "CH403", status: "failed", err: { msg: error.message, upgradeRequired: true } });
    console.error(`${req.method} ${req.baseUrl}${req.route?.path}:`, error.message);
    res.status(400).send({ code: "CH400", status: "failed", err: error.message || "Something went wrong. Please try again." });
  }
};
const idIn = (value) => {
  if (typeof value !== "string" || !mongoose.isValidObjectId(value)) throw new Error("This profile was not found.");
  return value;
};

module.exports = {
  sendInterest: handle(async (req, res) => {
    const targetId = idIn(req.body.targetId);
    const own = String(req.userId);
    if (targetId === own) throw new Error("This is your own profile.");
    const [target, me, received] = await Promise.all([
      userSchema.findOne({ _id: targetId, isVerified: true, blockList: { $ne: own } }).select("_id").lean(),
      userSchema.findById(own).select("blockList").lean(),
      interestSchema.findOne({ requester_id: targetId, receiver_id: own, status: "new" }).select("_id").lean(),
    ]);
    if (!target) throw new Error("This profile is not available.");
    if (me?.blockList?.includes(targetId)) throw new Error("You have blocked this member. Unblock them first.");
    // Privacy: a hidden sender, an incognito receiver, or one who only takes interests from members who fit.
    const { filtered } = await checkInterest(own, targetId);

    if (req.body.super === true) {
      const hadInterest = await interestSchema.exists({ requester_id: own, receiver_id: targetId });
      const { superInterestsLeft, already } = await makeSuper(own, targetId);
      if (already) return ok(res, "Super Interest already sent.", { isSuper: true });
      if (filtered) await interestSchema.updateOne({ requester_id: own, receiver_id: targetId, status: "new" }, { isFiltered: true });
      else void sendNotificationToUser(targetId, "You got a Super Interest!", "Someone likes your profile a lot. See who it is!", { type: "superInterest", route: "/activity/received" });
      if (!filtered && !hadInterest) void sendContactAlert("interestReceived", targetId, own);
      void sendOpening(own, targetId, "interest");
      return ok(res, "Super Interest sent.", { isSuper: true, superInterestsLeft });
    }

    // One interest per pair, also when the button is pressed twice quickly.
    const { upsertedCount } = await retryOnDuplicate(() =>
      interestSchema.updateOne(
        { requester_id: own, receiver_id: targetId },
        { $setOnInsert: { status: "new", timeStamp: new Date(), ...(filtered ? { isFiltered: true } : {}) } },
        { upsert: true }
      )
    );
    if (!upsertedCount) return ok(res, "Interest already sent.");
    // A filtered interest waits quietly under "Filtered interests".
    if (!filtered) void sendNotificationToUser(targetId, "Interest received!", "You've received a new interest on your profile. Check it out now!", { type: "interestReceived", route: "/activity/received" });
    if (!filtered) void sendContactAlert("interestReceived", targetId, own);
    void sendOpening(own, targetId, "interest");
    return ok(res, received ? "Interest sent. They are interested in you too: accept their interest to connect." : "Interest sent successfully.");
  }),

  /** Reminds the member about an interest that is still waiting for an answer. */
  remindInterest: handle(async (req, res) => {
    const targetId = idIn(req.body.targetId);
    return ok(res, "Reminder sent.", await remind(req.userId, targetId));
  }),

  unsendInterest: handle(async (req, res) => {
    await interestSchema.deleteOne({ requester_id: req.userId, receiver_id: idIn(req.body.receiver_id) });
    return ok(res, "Interest unsent successfully.");
  }),

  getInterests: handle(async (req, res) => {
    const { profiles, ...rest } = await getActivityList(req.userId, "interestReceived", req.query);
    return ok(res, "Interest fetched successfully.", { filteredProfiles: profiles, ...rest });
  }),

  /** Interests from members who do not fit the receiver's criteria ("Only to matches that fit My criteria"). */
  getFilteredInterests: handle(async (req, res) => {
    const { profiles, ...rest } = await getActivityList(req.userId, "filteredInterests", req.query);
    return ok(res, "Filtered interests fetched successfully.", { filteredProfiles: profiles, ...rest });
  }),

  updateInterest: handle(async (req, res) => {
    const requesterId = idIn(req.body._id);
    const { status } = req.body;
    if (status !== "accept" && status !== "reject") throw new Error("Invalid status. Please try again.");
    const { matchedCount } = await interestSchema.updateOne({ requester_id: requesterId, receiver_id: req.userId }, { status, respondedAt: new Date() });
    if (!matchedCount) throw new Error("This interest was cancelled by the member.");
    const accepted = status === "accept";
    if (accepted) void sendOpening(req.userId, requesterId, "acceptance");
    if (accepted) void sendContactAlert("interestAccepted", requesterId, req.userId);
    void sendNotificationToUser(
      requesterId,
      accepted ? "Interest accepted!" : "Interest declined!",
      accepted ? "An interest you sent has been accepted." : "An interest you sent has been declined. Keep searching for your match!",
      accepted ? { type: "interestAccepted", route: `/profile/${req.userId}` } : { type: "interestDeclined", route: "/activity/declined-me" }
    );
    return ok(res, accepted ? "Interest accepted successfully." : "Interest declined successfully.");
  }),

  /** Members who fit the saved partner preference */
  getDailyRecommendations: handle(async (req, res) => {
    const { page, limit, q, filter } = req.query;
    return ok(res, "DR fetched successfully.", await findMatches(req.userId, "daily", { page, limit, q, filters: typeof filter === "string" && filter ? { smart: filter.split(",") } : {} }));
  }),
};
