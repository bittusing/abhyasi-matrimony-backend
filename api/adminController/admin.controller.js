const argon = require("argon2");
const mongoose = require("mongoose");
const userSchema = require("../../schemas/user.schema");
const personalDetailsSchema = require("../../schemas/personalDetails.schema");
const srcmDetailsSchema = require("../../schemas/srcmDetails.schema");
const partnerPreferenceSchema = require("../../schemas/partnerPreference.schema");
const interestSchema = require("../../schemas/interest.schema");
const chatSchema = require("../../schemas/chat.schema");
const reviewSchema = require("../../schemas/review.schema");
const deletedUserSchema = require("../../schemas/deletedUser.schema");
const { latestVersion, saveVersion } = require("../../services/appVersion");
const paymentAuditSchema = require("../../schemas/payment.audit.schema");
const memberShipListSchema = require("../../schemas/membershipDetails.schema");
const membershipService = require("../../services/membership/membershipService");
const { FEATURES } = require("../../services/membership/planFeatures");
const { getSettings, updateSettings } = require("../../services/settings");
const { deleteMember } = require("../../services/members/deleteMember");
const { getProfileDetail } = require("../../services/members/profileDetailService");
const { clearFacts } = require("../../services/members/memberFacts");
const { MEMBERS, STATUSES, listMembers, exportMembers, memberId } = require("../../services/members/adminMembers");
const { sendEmail } = require("../../helper_functions/sendEmail");
const notification = require("../../helper_functions/notification");
const { signedSrcmPath } = require("../../helper_functions/signedFile");
const { openPhotos, primaryPhotoId, plainId } = require("../../helper_functions/photoAccess");
const AddonPurchase = require("../../schemas/addonPurchase.schema");
const { s3Delete } = require("../../helper_functions/s3Helper");
const { forgetPhoto } = require("../../helper_functions/photos");

const DAY = 24 * 60 * 60 * 1000;
// "new" is waiting for an answer; a cancelled interest is deleted.
const INTEREST_STATUSES = ["new", "accept", "reject"];
const ok = (res, data) => res.send({ code: "CH200", status: "success", ...data });
/** Runs a handler and answers with the error's message when it throws. */
const handle = (handler) => async (req, res) => {
  try {
    await handler(req, res);
  } catch (error) {
    console.error(`${req.method} ${req.baseUrl}${req.route?.path}:`, error.message);
    if (res.headersSent) return res.end();
    res.status(400).send({ code: "CH400", status: "failed", err: error.message || "Something went wrong. Please try again." });
  }
};
const text = (value, max = 200) => (typeof value === "string" || typeof value === "number" ? String(value).trim().slice(0, max) : "");
const paging = ({ page, limit }) => {
  const size = Math.min(100, Math.max(1, parseInt(limit, 10) || 20));
  const number = Math.max(1, parseInt(page, 10) || 1);
  return { page: number, limit: size, skip: (number - 1) * size };
};

/** Members for a list of ids, as short rows for tables */
const namesOf = async (ids) => {
  const users = await userSchema.find({ _id: { $in: ids.filter(Boolean) } }).select("name heartsId phoneNumber countryCode profilePic photoPrivacy").lean();
  return new Map(users.map(({ profilePic, photoPrivacy, ...user }) => [String(user._id), { ...user, photoId: primaryPhotoId(openPhotos({ _id: user._id, profilePic, photoPrivacy })) || null }]));
};

const findMember = async (id) => {
  const member = await userSchema.findOne({ _id: memberId(id), ...MEMBERS }).lean();
  if (!member) throw new Error("Member not found.");
  return member;
};

const WELCOME = (name) =>
  `Congratulations ${name}!\n\nYour profile on Abhyasi Matrimony has been verified. You can now log in, see your matches and send interests.\n\nWarm regards,\nTeam Abhyasi Matrimony`;

const verifyMember = async (id) => {
  const member = await userSchema.findOneAndUpdate({ _id: memberId(id), ...MEMBERS }, { isVerified: true, screenName: "dashboard" }, { new: true }).select("name email").lean();
  if (!member) throw new Error("Member not found.");
  // Verifying must also work when the mail service does not.
  void sendEmail(member.email, WELCOME(member.name), "Your profile is verified").catch(() => {});
  void notification.sendNotificationToUser(id, "Your profile is verified!", "Log in to see your matches.", { type: "profileVerified", route: "/matches" });
};

module.exports = {
  // ---- Overview ----
  getOverview: handle(async (req, res) => {
    const now = new Date();
    const since = (days) => new Date(now.getTime() - days * DAY);
    const count = (query) => userSchema.countDocuments({ ...MEMBERS, ...query });
    const [total, verified, pending, incomplete, joinedWeek, activeToday, withPlan, kycVerified, genders, interests, accepted, messagesWeek, deleted, revenue, reviews, signups] = await Promise.all([
      count({}),
      count(STATUSES.verified),
      count(STATUSES.pending),
      count(STATUSES.incomplete),
      count({ createdAt: { $gte: since(7) } }),
      count({ lastActiveAt: { $gte: since(1) } }),
      count({ memberShipExpiryDate: { $gt: now } }),
      count({ kycStatus: "verified" }),
      personalDetailsSchema.aggregate([{ $group: { _id: "$gender", count: { $sum: 1 } } }]),
      interestSchema.estimatedDocumentCount(),
      interestSchema.countDocuments({ status: "accept" }),
      chatSchema.countDocuments({ createdAt: { $gte: since(7) } }),
      deletedUserSchema.estimatedDocumentCount(),
      paymentAuditSchema.aggregate([{ $match: { order_status: "PAID", order_amount: { $gt: 0 } } }, { $group: { _id: "$order_currency", amount: { $sum: "$order_amount" }, count: { $sum: 1 } } }]),
      reviewSchema.aggregate([{ $group: { _id: null, average: { $avg: "$rating" }, count: { $sum: 1 } } }]),
      userSchema.aggregate([
        { $match: { ...MEMBERS, createdAt: { $gte: since(29) } } },
        { $group: { _id: { $dateToString: { format: "%Y-%m-%d", date: "$createdAt", timezone: "Asia/Kolkata" } }, count: { $sum: 1 } } },
      ]),
    ]);
    const perDay = new Map(signups.map(({ _id, count: joined }) => [_id, joined]));
    const indianDay = (date) => new Date(date.getTime() + 5.5 * 60 * 60 * 1000).toISOString().slice(0, 10);
    const ofGender = (gender) => genders.find(({ _id }) => _id === gender)?.count || 0;
    return ok(res, {
      members: { total, verified, pending, incomplete, joinedWeek, activeToday, withPlan, kycVerified, men: ofGender("M"), women: ofGender("F"), deleted },
      activity: { interests, accepted, messagesWeek },
      revenue: revenue.map(({ _id, amount, count: payments }) => ({ currency: _id, amount, payments })),
      reviews: { average: reviews[0]?.average || 0, count: reviews[0]?.count || 0 },
      signups: Array.from({ length: 30 }, (_, i) => indianDay(since(29 - i))).map((date) => ({ date, count: perDay.get(date) || 0 })),
    });
  }),

  // ---- Members ----
  getMembers: handle(async (req, res) => ok(res, await listMembers(req.query))),
  exportMembers: handle(async (req, res) => exportMembers(req.query, res)),

  getMember: handle(async (req, res) => {
    const member = await findMember(req.params.id);
    const { _id } = member;
    const [profile, srcm, preference, sent, received, acceptedCount, payments] = await Promise.all([
      getProfileDetail(_id, _id),
      srcmDetailsSchema.findOne({ clientID: _id }).select("-_id -clientID -__v").lean(),
      partnerPreferenceSchema.findOne({ clientID: _id }).select("-_id -clientID -__v").lean(),
      interestSchema.countDocuments({ requester_id: _id }),
      interestSchema.countDocuments({ receiver_id: _id }),
      interestSchema.countDocuments({ $or: [{ requester_id: _id }, { receiver_id: _id }], status: "accept" }),
      paymentAuditSchema.find({ user_id: _id }).sort({ timeStamp: -1 }).limit(20).select("gateway_type order_id order_amount order_currency order_status timeStamp notes.plan_name").lean(),
    ]);
    const { miscellaneous, matchData, matchPercentage, contact, ...sections } = profile;
    const pick = ({ name, heartsId, email, alternateEmail, phoneNumber, countryCode, altMobileNumber, landline, isVerified, kycStatus, screenName, createdAt, lastActiveAt, source, description, photoPrivacy, spotlightUntil }) => ({ name, heartsId, email, alternateEmail, phoneNumber, countryCode, altMobileNumber, landline, isVerified, kycStatus, screenName, createdAt, lastActiveAt, source, description, photoPrivacy, spotlightUntil, profilePic: openPhotos(member) });
    return ok(res, {
      member: { _id, ...pick(member), gender: miscellaneous.gender, kyc: member.kycStatus === "verified" ? { name: member.kycData?.name, dateOfBirth: member.kycData?.dateOfBirth, gender: member.kycData?.gender, address: member.kycData?.address, verifiedAt: member.kycData?.verifiedAt } : null },
      sections,
      srcm: srcm && { ...srcm, fileUrl: signedSrcmPath(srcm.srcmIdFilename) },
      preference,
      membership: membershipService.describeMembership(member),
      activity: { sent, received, accepted: acceptedCount, visitors: member.visitors?.length || 0, unlocked: member.unlockedProfiles?.length || 0 },
      payments,
    });
  }),

  verifyUser: handle(async (req, res) => {
    await verifyMember(req.params.id);
    return ok(res, { message: "Member verified." });
  }),

  /** Hides a member from everybody and sends them back to the "under verification" page. */
  unverifyMember: handle(async (req, res) => {
    await findMember(req.params.id);
    await userSchema.updateOne({ _id: req.params.id }, { isVerified: false, screenName: "underVerification" });
    return ok(res, { message: "The profile is hidden until you verify it again." });
  }),

  updateMember: handle(async (req, res) => {
    const member = await findMember(req.params.id);
    const name = text(req.body.name, 80);
    const email = text(req.body.email, 120);
    const phoneNumber = text(req.body.phoneNumber, 20);
    if (!name) throw new Error("Name cannot be empty.");
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) throw new Error("Please enter a valid email address.");
    if (!/^\d{5,15}$/.test(phoneNumber)) throw new Error("The phone number must consist of digits only.");
    if (phoneNumber !== member.phoneNumber && (await userSchema.exists({ phoneNumber }))) throw new Error("Another account already uses this phone number.");
    await userSchema.updateOne({ _id: member._id }, { name, email, phoneNumber });
    return ok(res, { message: "Member saved." });
  }),

  /** Date of birth / marital status of a member: admins may change them any time (members only once). */
  updateMemberCritical: handle(async (req, res) => {
    const member = await findMember(req.params.id);
    const critical = require("../../services/members/criticalEdits");
    const plan = await critical.planCriticalEdit(member._id, { dob: req.body?.dob, maritalStatus: req.body?.maritalStatus }, { limited: false });
    await critical.applyCriticalEdit(member._id, plan);
    return ok(res, { message: "Saved." });
  }),

  setMemberPassword: handle(async (req, res) => {
    const member = await findMember(req.params.id);
    const password = typeof req.body.password === "string" ? req.body.password : "";
    if (!/^(?=.*[A-Za-z])(?=.*\d).{8,}$/.test(password)) throw new Error("The password needs at least 8 characters with a letter and a number.");
    await userSchema.updateOne({ _id: member._id }, { password: await argon.hash(password) });
    return ok(res, { message: "New password saved. Please tell it to the member." });
  }),

  deleteMember: handle(async (req, res) => {
    await deleteMember(memberId(req.params.id), { deletedBy: "admin", deletionComment: text(req.body?.reason, 500) });
    return ok(res, { message: "Member deleted." });
  }),

  deleteMemberPhoto: handle(async (req, res) => {
    const member = await findMember(req.params.id);
    const photo = member.profilePic?.find(({ id }) => id === plainId(req.params.photoId));
    if (!photo) throw new Error("This photo was already deleted.");
    await userSchema.updateOne({ _id: member._id }, { $pull: { profilePic: { id: photo.id } } });
    if (photo.primary) await userSchema.updateOne({ _id: member._id, "profilePic.0": { $exists: true } }, { $set: { "profilePic.0.primary": true } });
    s3Delete(photo.s3Link, process.env.DP_BUCKET_NAME)
      .then(() => forgetPhoto(photo.s3Link))
      .catch((error) => console.error("Could not delete the photo file:", error.message));
    return ok(res, { message: "Photo deleted." });
  }),

  getDeletedMembers: handle(async (req, res) => {
    const { page, limit, skip } = paging(req.query);
    const [members, total] = await Promise.all([
      deletedUserSchema.find().sort({ deletedAt: -1, _id: -1 }).skip(skip).limit(limit).select("name heartsId email phoneNumber countryCode createdAt deletedAt deletedBy reasonForDeletion deletionComment").lean(),
      deletedUserSchema.countDocuments(),
    ]);
    return ok(res, { members, total, page, limit });
  }),

  // ---- Checking what members do ----
  /** Every member photo, newest upload first, so that admins can check and remove them. */
  getPhotos: handle(async (req, res) => {
    const { page, limit, skip } = paging({ ...req.query, limit: req.query.limit || 24 });
    const status = text(req.query.status, 20);
    const match = { ...MEMBERS, ...(status === "verified" ? STATUSES.verified : status === "pending" ? STATUSES.pending : {}), "profilePic.0": { $exists: true } };
    // New file names and ids start with the upload time (Date.now()); older ones may not.
    const uploadTime = (field) => ({
      $let: {
        vars: { found: { $regexFind: { input: { $toString: { $ifNull: [field, ""] } }, regex: "^\\d{13}" } } },
        in: { $cond: [{ $eq: ["$$found", null] }, null, { $toLong: "$$found.match" }] },
      },
    });
    const [result] = await userSchema.aggregate([
      { $match: match },
      { $project: { name: 1, heartsId: 1, isVerified: 1, screenName: 1, photoPrivacy: 1, profilePic: 1 } },
      { $unwind: "$profilePic" },
      // A photo without an id cannot be opened or deleted anywhere
      { $match: { "profilePic.id": { $nin: [null, ""] } } },
      { $addFields: { uploadedMs: { $ifNull: [uploadTime("$profilePic.s3Link"), uploadTime("$profilePic.id")] } } },
      { $sort: { uploadedMs: -1, _id: -1, "profilePic.id": -1 } },
      { $facet: { items: [{ $skip: skip }, { $limit: limit }], total: [{ $count: "count" }] } },
    ]);
    const items = (result?.items || []).map(({ _id, name, heartsId, isVerified, screenName, photoPrivacy, profilePic, uploadedMs }) => {
      // Private photos need a signed id to open, like in the members list
      const [photo] = openPhotos({ _id, photoPrivacy, profilePic: [profilePic] });
      return { memberId: _id, name, heartsId, isVerified: Boolean(isVerified), screenName: screenName || null, photoId: photo.id, primary: Boolean(profilePic.primary), uploadedAt: uploadedMs ? new Date(Number(uploadedMs)).toISOString() : null };
    });
    return ok(res, { items, total: result?.total[0]?.count || 0, page, limit });
  }),

  /** Interests between members, newest first, of everybody or of one member. */
  getInterests: handle(async (req, res) => {
    const { page, limit, skip } = paging(req.query);
    const query = {};
    const status = text(req.query.status, 20);
    if (status && status !== "all") query.status = status;
    if (req.query.member) {
      const id = new mongoose.Types.ObjectId(memberId(text(req.query.member, 40)));
      query.$or = [{ requester_id: id }, { receiver_id: id }];
    }
    const [rows, total, found] = await Promise.all([
      interestSchema.find(query).sort({ timeStamp: -1, _id: -1 }).skip(skip).limit(limit).lean(),
      interestSchema.countDocuments(query),
      interestSchema.distinct("status"),
    ]);
    const people = await namesOf(rows.flatMap(({ requester_id, receiver_id }) => [requester_id, receiver_id]));
    const short = (id) => {
      const person = people.get(String(id));
      return person ? { _id: person._id, name: person.name, heartsId: person.heartsId } : null;
    };
    const items = rows.map((row) => {
      const createdAt = row.timeStamp || row._id.getTimestamp();
      return { _id: row._id, status: row.status, superInterest: Boolean(row.isSuper), createdAt, updatedAt: row.respondedAt || createdAt, from: short(row.requester_id), to: short(row.receiver_id) };
    });
    const statuses = [...new Set([...INTEREST_STATUSES, ...found.filter((value) => typeof value === "string" && value)])];
    return ok(res, { items, total, page, limit, statuses });
  }),

  // ---- Membership plans ----
  grantMembership: handle(async (req, res) => {
    const member = await findMember(req.body.user_id);
    const plan = mongoose.isValidObjectId(req.body.membership_id) && (await memberShipListSchema.findById(req.body.membership_id).lean());
    if (!plan) throw new Error("Please choose a plan.");
    const updated = await membershipService.activatePlan(member._id, plan);
    return ok(res, { message: `${plan.planName} added.`, membership: membershipService.describeMembership(updated) });
  }),
  endMembership: handle(async (req, res) => {
    const member = await findMember(req.params.id);
    if (!membershipService.isActive(member)) throw new Error("This member has no running plan.");
    await userSchema.updateOne({ _id: member._id }, { memberShipExpiryDate: new Date() });
    return ok(res, { message: "The plan has ended." });
  }),
  getPlans: handle(async (req, res) => ok(res, { plans: await memberShipListSchema.find().sort({ currency: 1, sortOrder: 1, membershipAmount: 1 }).lean(), features: FEATURES })),
  createPlan: handle(async (req, res) => ok(res, { message: "Plan created.", plan: await memberShipListSchema.create(membershipService.parsePlan(req.body)) })),
  updatePlan: handle(async (req, res) => {
    const plan = await memberShipListSchema.findByIdAndUpdate(memberId(req.params.id), membershipService.parsePlan(req.body), { new: true });
    if (!plan) throw new Error("Plan not found.");
    return ok(res, { message: "Plan saved. Existing members keep what they bought.", plan });
  }),

  // ---- Payments and feedback ----
  getPayments: handle(async (req, res) => {
    const { page, limit, skip } = paging(req.query);
    const PAID = { order_status: "PAID", order_amount: { $gt: 0 } };
    const query =
      {
        paid: PAID,
        plans: { ...PAID, "notes.addon_pack_id": { $exists: false } },
        packs: { ...PAID, "notes.addon_pack_id": { $exists: true } },
        free: { gateway_type: "FREE" },
      }[req.query.type] || {};
    const [rows, total] = await Promise.all([
      paymentAuditSchema.find(query).sort({ timeStamp: -1 }).skip(skip).limit(limit).select("gateway_type gateway_order_id order_id order_amount order_currency order_status user_id activatedAt timeStamp notes.plan_name notes.addon_pack_id payment_details.paymentMethod payment_details.paymentId").lean(),
      paymentAuditSchema.countDocuments(query),
    ]);
    const members = await namesOf(rows.map(({ user_id }) => user_id));
    return ok(res, { payments: rows.map((row) => ({ ...row, member: members.get(String(row.user_id)) || null })), total, page, limit });
  }),

  /**
   * Money at a glance, per currency: everything received, this month, today, and what Razorpay still has to pay out.
   * Razorpay pays into the bank about 2 working days after a payment, so the last 3 days are counted as "on the way".
   */
  getMoney: handle(async (req, res) => {
    const now = new Date();
    const IST = 5.5 * 60 * 60 * 1000;
    const istNow = new Date(now.getTime() + IST);
    const today = new Date(Date.UTC(istNow.getUTCFullYear(), istNow.getUTCMonth(), istNow.getUTCDate()) - IST);
    const month = new Date(Date.UTC(istNow.getUTCFullYear(), istNow.getUTCMonth(), 1) - IST);
    const onTheWay = new Date(now.getTime() - 3 * DAY);
    const sumSince = (from) => ({ $sum: { $cond: [{ $gte: ["$timeStamp", from] }, "$order_amount", 0] } });
    const [paid, waiting, recentRows] = await Promise.all([
      paymentAuditSchema.aggregate([
        { $match: { order_status: "PAID", order_amount: { $gt: 0 } } },
        {
          $group: {
            _id: "$order_currency",
            received: { $sum: "$order_amount" },
            payments: { $sum: 1 },
            month: sumSince(month),
            today: sumSince(today),
            onTheWay: sumSince(onTheWay),
            packs: { $sum: { $cond: [{ $ifNull: ["$notes.addon_pack_id", false] }, "$order_amount", 0] } },
          },
        },
      ]),
      // Members who opened the payment for a pack in the last 2 days but did not finish it
      AddonPurchase.aggregate([
        { $match: { status: "created", createdAt: { $gte: new Date(now.getTime() - 2 * DAY) } } },
        { $group: { _id: "$currency", amount: { $sum: "$amount" }, count: { $sum: 1 } } },
      ]),
      paymentAuditSchema.find({ order_status: "PAID", order_amount: { $gt: 0 } }).sort({ timeStamp: -1 }).limit(5)
        .select("order_amount order_currency timeStamp notes.plan_name notes.addon_pack_id user_id payment_details.paymentId").lean(),
    ]);
    const members = await namesOf(recentRows.map(({ user_id }) => user_id));
    const byCurrency = (list) => list.sort((a, b) => (a._id === "INR" ? -1 : b._id === "INR" ? 1 : 0));
    return ok(res, {
      currencies: byCurrency(paid).map(({ _id, ...rest }) => ({ currency: _id || "INR", ...rest, plans: rest.received - rest.packs })),
      waiting: byCurrency(waiting).map(({ _id, amount, count }) => ({ currency: _id || "INR", amount, count })),
      recent: recentRows.map((row) => ({ ...row, member: members.get(String(row.user_id)) || null })),
    });
  }),

  getReviews: handle(async (req, res) => {
    const { page, limit, skip } = paging(req.query);
    const [rows, total] = await Promise.all([reviewSchema.find().sort({ _id: -1 }).skip(skip).limit(limit).lean(), reviewSchema.countDocuments()]);
    const members = await namesOf(rows.map(({ clientID }) => clientID));
    return ok(res, { reviews: rows.map((row) => ({ ...row, createdAt: row.createdAt || row._id.getTimestamp(), member: members.get(String(row.clientID)) || null })), total, page, limit });
  }),

  // ---- Settings ----
  getAdminSettings: handle(async (req, res) => {
    const [settings, version] = await Promise.all([getSettings(), latestVersion()]);
    return ok(res, {
      settings,
      appVersion: version.version,
      appStore: { androidUrl: version.androidUrl, iosUrl: version.iosUrl },
      pushReady: notification.isPushReady(),
    });
  }),
  /** { supportEmail, supportPhone } together, and/or { castePreference: true | false } alone. */
  updateAdminSettings: handle(async (req, res) => {
    const settings = await updateSettings(req.body);
    if (req.body.castePreference !== undefined) clearFacts(); // matches use the switch at once
    return ok(res, { message: "Saved. The website and app show it within a minute.", settings });
  }),
  /** { version, androidUrl?, iosUrl? }: one version for Android and iOS; older apps must update. */
  updateAppVersion: handle(async (req, res) => {
    const saved = await saveVersion({ version: text(req.body.version, 20), androidUrl: req.body.androidUrl, iosUrl: req.body.iosUrl });
    return ok(res, { message: "App version saved. Older apps now ask members to update.", ...saved });
  }),

  // ---- Messages to members ----
  sendBulkNotifications: handle(async (req, res) => {
    const title = text(req.body.title, 80);
    const description = text(req.body.description, 300);
    if (!title || !description) throw new Error("Please write a title and a message.");
    const now = new Date();
    const audiences = {
      all: { isVerified: true },
      // As before: only members without a running plan
      "no-plan": { isVerified: true, memberShipExpiryDate: { $not: { $gt: now } } },
      "with-plan": { isVerified: true, memberShipExpiryDate: { $gt: now } },
      incomplete: STATUSES.incomplete,
    };
    const audience = Object.hasOwn(audiences, req.body.audience || "") ? req.body.audience : "no-plan";
    const { sent, phones } = await notification.sendNotificationToMany({ ...MEMBERS, ...audiences[audience] }, title, description);
    return ok(res, { message: phones ? `Sent to ${sent} of ${phones} phones.` : "No member in this group has the app with notifications switched on.", sent, phones });
  }),
  testEmail: handle(async (req, res) => {
    const email = text(req.body.email, 120);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) throw new Error("Please enter a valid email address.");
    await sendEmail(email, text(req.body.text, 2000) || "This is a test e-mail from the Abhyasi Matrimony admin panel.", "Abhyasi Matrimony test e-mail");
    return ok(res, { message: `Test e-mail sent to ${email}.` });
  }),
};
