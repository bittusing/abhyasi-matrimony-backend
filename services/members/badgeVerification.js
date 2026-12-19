/**
 * The verified Gold Badge, like the reference app's "Get a verified Gold Badge": a member sends a photo of an
 * ID proof (and, if they like, a selfie); an admin checks it and approves or rejects it with a reason.
 *   none -> (upload + submit) -> pending -> verified | rejected -> (upload again + submit) -> pending ...
 * Files go to the private ID-proof bucket (SRCM_BUCKET_NAME) and open only through signed links.
 * Approved members show a gold badge next to their name on cards and the profile (goldBadge: true).
 */
const userSchema = require("../../schemas/user.schema");
const { s3Upload, s3Delete } = require("../../helper_functions/s3Helper");
const { signedSrcmPath } = require("../../helper_functions/signedFile");
const { MEMBERS, memberId } = require("./adminMembers");
const notification = require("../../helper_functions/notification");
const mail = require("../mail/mailService");

const DOC_TYPES = {
  aadhaar: "Aadhaar card",
  pan: "PAN card",
  passport: "Passport",
  voter: "Voter ID",
  driving: "Driving licence",
  srcm: "Heartfulness / SRCM ID card",
};
const STATUSES = ["pending", "verified", "rejected"];

const fail = (message, status = 400) => Object.assign(new Error(message), { status });
const isBadgeVerified = (user) => user?.badgeVerification?.status === "verified";
const bucket = () => process.env.SRCM_BUCKET_NAME;

/** What the member (and the admin panel) see about one member's verification. */
function describe(user) {
  const bv = user?.badgeVerification || {};
  return {
    status: STATUSES.includes(bv.status) ? bv.status : "none",
    docType: bv.docType || null,
    docTypeLabel: DOC_TYPES[bv.docType] || null,
    reason: bv.status === "rejected" ? bv.reason || "" : null,
    submittedAt: bv.submittedAt || null,
    reviewedAt: bv.reviewedAt || null,
    docUrl: signedSrcmPath(bv.docFile),
    selfieUrl: signedSrcmPath(bv.selfieFile),
  };
}

const load = async (userId) => {
  const user = await userSchema.findById(userId).select("name email badgeVerification").lean();
  if (!user) throw fail("User not found.");
  return user;
};

async function getMine(userId) {
  return { ...describe(await load(userId)), docTypes: Object.entries(DOC_TYPES).map(([value, label]) => ({ value, label })) };
}

/** Stores the ID proof (kind "doc") or the selfie (kind "selfie"). Replaces the earlier file of that kind. */
async function saveFile(userId, kind, file) {
  if (!["doc", "selfie"].includes(kind)) throw fail("Please say whether this is the ID proof or the selfie.");
  const user = await load(userId);
  const status = user.badgeVerification?.status;
  if (status === "verified") throw fail("Your profile already has the verified badge.");
  if (status === "pending") throw fail("Your documents are being checked. You can send new ones if they are rejected.");
  const field = kind === "doc" ? "docFile" : "selfieFile";
  const fileName = await s3Upload(file, bucket());
  await userSchema.updateOne({ _id: userId }, { $set: { [`badgeVerification.${field}`]: fileName } });
  const old = user.badgeVerification?.[field];
  if (old && old !== fileName) void s3Delete(old, bucket()).catch(() => {});
  return { kind, fileUrl: signedSrcmPath(fileName) };
}

async function submit(userId, { docType } = {}) {
  if (!DOC_TYPES[docType]) throw fail("Please choose which ID proof you are sending.");
  const user = await load(userId);
  const bv = user.badgeVerification || {};
  if (bv.status === "verified") throw fail("Your profile already has the verified badge.");
  if (bv.status === "pending") throw fail("Your documents are already being checked.");
  if (!bv.docFile) throw fail("Please add a photo of your ID proof first.");
  await userSchema.updateOne(
    { _id: userId },
    { $set: { "badgeVerification.status": "pending", "badgeVerification.docType": docType, "badgeVerification.submittedAt": new Date() }, $unset: { "badgeVerification.reason": 1, "badgeVerification.reviewedAt": 1 } }
  );
  return getMine(userId);
}

// ---------- Admin ----------

async function adminList({ status = "pending", page, limit } = {}) {
  if (!STATUSES.includes(status)) throw fail("Status must be pending, verified or rejected.");
  const size = Math.min(100, Math.max(1, parseInt(limit, 10) || 20));
  const number = Math.max(1, parseInt(page, 10) || 1);
  const query = { ...MEMBERS, "badgeVerification.status": status };
  const [rows, total, counts] = await Promise.all([
    userSchema
      .find(query)
      .sort(status === "pending" ? { "badgeVerification.submittedAt": 1 } : { "badgeVerification.reviewedAt": -1 })
      .skip((number - 1) * size)
      .limit(size)
      .select("name heartsId email phoneNumber countryCode badgeVerification")
      .lean(),
    userSchema.countDocuments(query),
    Promise.all(STATUSES.map((s) => userSchema.countDocuments({ ...MEMBERS, "badgeVerification.status": s }))),
  ]);
  return {
    items: rows.map((u) => ({ _id: u._id, name: u.name, heartsId: u.heartsId, email: u.email, phone: `${u.countryCode || ""}${u.phoneNumber || ""}`, ...describe(u) })),
    total,
    page: number,
    limit: size,
    counts: Object.fromEntries(STATUSES.map((s, i) => [s, counts[i]])),
  };
}

const MAIL = {
  verified: {
    subject: "Your profile now has the verified Gold Badge",
    heading: "You are verified!",
    intro: "We checked your ID proof. Your profile now shows the verified Gold Badge, so members know you are genuine.",
    push: ["You got the verified Gold Badge!", "Your ID proof is approved. Members now see the badge on your profile."],
  },
  rejected: {
    subject: "We could not verify your ID proof",
    heading: "Your ID proof was not approved",
    push: ["Your ID proof was not approved", "Open Edit Profile to see why and send it again."],
  },
};

function notify(user, outcome, reason) {
  const m = MAIL[outcome];
  void notification.sendNotificationToUser(String(user._id), m.push[0], m.push[1], { type: outcome === "verified" ? "badgeVerified" : "badgeRejected", route: "/my-profile" });
  if (!user.email) return;
  const intro = outcome === "rejected" ? `Reason: ${reason}. Please open Edit Profile in the app and send a clear photo of your ID proof again.` : m.intro;
  const html = mail.layout({ title: m.subject, heading: m.heading, intro, button: { href: `${mail.site()}/settings`, label: "Open Abhyasi Matrimony" } });
  void mail.send({ to: user.email, subject: m.subject, html, text: `${m.heading}\n\n${intro}` });
}

async function review(id, outcome, reason) {
  const user = await userSchema.findOne({ _id: memberId(id), ...MEMBERS }).select("name email badgeVerification").lean();
  if (!user) throw fail("Member not found.", 404);
  const status = user.badgeVerification?.status;
  if (outcome === "verified" && status !== "pending") throw fail("Only a request that is waiting can be approved.");
  if (outcome === "rejected" && !["pending", "verified"].includes(status)) throw fail("There is nothing to reject for this member.");
  const why = typeof reason === "string" ? reason.trim().slice(0, 300) : "";
  if (outcome === "rejected" && why.length < 3) throw fail("Please write why it is rejected; the member sees it.");
  await userSchema.updateOne(
    { _id: user._id },
    { $set: { "badgeVerification.status": outcome, "badgeVerification.reviewedAt": new Date(), ...(outcome === "rejected" ? { "badgeVerification.reason": why } : {}) }, ...(outcome === "verified" ? { $unset: { "badgeVerification.reason": 1 } } : {}) }
  );
  notify(user, outcome, why);
  return describe(await load(user._id));
}

const approve = (id) => review(id, "verified");
const reject = (id, reason) => review(id, "rejected", reason);

module.exports = { DOC_TYPES, isBadgeVerified, describe, getMine, saveFile, submit, adminList, approve, reject };
