/**
 * Reports and blocks (App Store guideline 1.2, user-generated content).
 *  - Members report a profile or a chat message (POST /api/report); a block is recorded as well.
 *  - Support gets an email for every new report and block; admins handle them within 24 hours in
 *    Admin → Reports: dismiss, remove the content, or suspend the member.
 */
const mongoose = require("mongoose");
const Report = require("../../schemas/report.schema");
const userSchema = require("../../schemas/user.schema");
const chatSchema = require("../../schemas/chat.schema");
const personalDetailsSchema = require("../../schemas/personalDetails.schema");
const familySchema = require("../../schemas/familyDetails.schema");
const lifestyleSchema = require("../../schemas/lifestyle.schema");
const mail = require("../mail/mailService");
const { getSettings, DEFAULTS } = require("../settings");
const { MEMBERS } = require("../members/adminMembers");
const { clearFacts } = require("../members/memberFacts");
const { removeMemberPhoto } = require("../members/memberFiles");

const MEMBER_REASONS = Report.REASONS.filter((reason) => reason !== "blocked");
const REASON_LABELS = {
  abusive: "Abusive or offensive",
  fake: "Fake profile",
  money: "Asking for money",
  inappropriate_photo: "Inappropriate photo",
  harassment: "Harassment",
  other: "Other",
  blocked: "Blocked",
};
const DAY = 24 * 60 * 60 * 1000;
const REPORTS_PER_DAY = 10;
const REMOVED_TEXT = "[removed by Abhyasi Matrimony]";
const CONTENT = ["photo", "about", "message", "prompts"];

const fail = (message, status = 400) => Object.assign(new Error(message), { status });
const idOf = (value) => new mongoose.Types.ObjectId(String(value));
const text = (value, max) => (typeof value === "string" ? value.trim().slice(0, max) : "");
const adminUrl = () => (process.env.ADMIN_URL || "https://admin.abhyasimatrimony.com").replace(/\/$/, "");

/** A member who can be reported: a real member (not an admin). */
async function memberOrFail(id) {
  if (typeof id !== "string" || !mongoose.isValidObjectId(id)) throw fail("This member was not found.");
  const member = await userSchema.findOne({ _id: id, ...MEMBERS }).select("_id").lean();
  if (!member) throw fail("This member was not found.");
  return member._id;
}

// ---- Support email ----

/** Tells support about a new report or block. Never throws: the member's request does not depend on it. */
async function notifySupport(report) {
  try {
    const [people, settings] = await Promise.all([
      userSchema.find({ _id: { $in: [report.reporterId, report.targetUserId] } }).select("name heartsId").lean(),
      getSettings().catch(() => ({})),
    ]);
    const of = (id) => people.find(({ _id }) => String(_id) === String(id)) || {};
    const label = (person) => `ABH-${person.heartsId ?? "?"} ${person.name || ""}`.trim();
    const reporter = of(report.reporterId);
    const target = of(report.targetUserId);
    const isBlock = report.context === "block";
    const subject = isBlock
      ? `Member blocked: ${label(target)} was blocked by ${label(reporter)}`
      : `New report: ${label(target)} reported for ${REASON_LABELS[report.reason] || report.reason}`;
    const rows = [
      ["Reported member", label(target)],
      ["Reported by", label(reporter)],
      ["Reason", REASON_LABELS[report.reason] || report.reason],
      ["Details", report.details || "-"],
      ["Where", { profile: "Profile", chat: "Chat message", block: "Block" }[report.context] || report.context],
      ["When", new Date(report.createdAt || Date.now()).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })],
    ];
    const { esc, FONT, BRAND } = mail;
    const table = `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#ffffff;border-radius:12px;">${rows
      .map(([name, value]) => `<tr><td style="padding:10px 14px;border-bottom:1px solid ${BRAND.line};font:600 14px ${FONT};color:${BRAND.muted};white-space:nowrap;vertical-align:top;">${esc(name)}</td><td style="padding:10px 14px;border-bottom:1px solid ${BRAND.line};font:14px/1.5 ${FONT};color:${BRAND.ink};">${esc(value)}</td></tr>`)
      .join("")}</table>`;
    const link = `${adminUrl()}/reports`;
    const html = mail.layout({
      title: subject,
      heading: isBlock ? "A member was blocked" : "New report to review",
      intro: "Please review this within 24 hours in the admin panel: Admin → Reports.",
      contentHtml: table,
      button: { href: link, label: "Open Admin → Reports" },
      footerNote: "Moderation alert for the Abhyasi Matrimony team.",
    });
    const plain = [subject, "", ...rows.map(([name, value]) => `${name}: ${value}`), "", `Open Admin → Reports: ${link}`, "Please review within 24 hours."].join("\n");
    return await mail.send({ to: settings?.supportEmail || DEFAULTS.supportEmail, subject, html, text: plain });
  } catch (error) {
    console.error("Report email:", error.message);
    return { sent: false };
  }
}

// ---- Members ----

/**
 * A member reports another member (profile or chat message).
 * The same reporter's open report on the same member is updated instead of adding another one.
 */
async function createReport(reporterId, body = {}) {
  const targetId = await memberOrFail(body.targetUserId);
  if (String(targetId) === String(reporterId)) throw fail("You cannot report your own profile.");
  if (!MEMBER_REASONS.includes(body.reason)) throw fail(`Please choose a reason: ${MEMBER_REASONS.join(", ")}.`);
  const details = text(body.details, 500) || null;
  let messageId = null;
  if (body.messageId !== undefined && body.messageId !== null && body.messageId !== "") {
    if (typeof body.messageId !== "string" || !mongoose.isValidObjectId(body.messageId)) throw fail("This message was not found.");
    const between = { $or: [{ sender_id: idOf(reporterId), receiver_id: targetId }, { sender_id: targetId, receiver_id: idOf(reporterId) }] };
    if (!(await chatSchema.exists({ _id: body.messageId, ...between }))) throw fail("This message was not found.");
    messageId = idOf(body.messageId);
  }
  if (body.context !== undefined && !["profile", "chat"].includes(body.context)) throw fail("context must be profile or chat.");
  const context = body.context || (messageId ? "chat" : "profile");

  const pair = { reporterId: idOf(reporterId), targetUserId: targetId, status: "open" };
  const existing = await Report.findOneAndUpdate(pair, { $set: { reason: body.reason, context, ...(details ? { details } : {}), ...(messageId ? { messageId } : {}) } }, { new: true }).lean();
  if (existing) return { report: existing, updated: true };

  const recent = await Report.countDocuments({ reporterId: idOf(reporterId), context: { $ne: "block" }, createdAt: { $gte: new Date(Date.now() - DAY) } });
  if (recent >= REPORTS_PER_DAY) throw fail(`You can send up to ${REPORTS_PER_DAY} reports a day. Please try again tomorrow, or write to our support team.`, 429);

  const report = (await Report.create({ ...pair, reason: body.reason, details, context, messageId })).toObject();
  void notifySupport(report);
  return { report, updated: false };
}

/** Called when a member blocks another: one "blocked" record per pair while it waits for a look; support is told. */
async function recordBlock(reporterId, targetId, { reason, details } = {}) {
  if (!mongoose.isValidObjectId(targetId) || String(targetId) === String(reporterId)) return null;
  if (!(await userSchema.exists({ _id: targetId, ...MEMBERS }))) return null;
  const given = MEMBER_REASONS.includes(reason) ? `Reason given: ${REASON_LABELS[reason]}.` : "";
  const note = [given, text(details, 400)].filter(Boolean).join(" ").slice(0, 500) || null;
  const pair = { reporterId: idOf(reporterId), targetUserId: idOf(targetId), status: "blocked" };
  const { upsertedCount } = await Report.updateOne(pair, { $setOnInsert: { ...pair, reason: "blocked", context: "block", details: note } }, { upsert: true });
  if (!upsertedCount) {
    if (note) await Report.updateOne(pair, { $set: { details: note } });
    return Report.findOne(pair).lean();
  }
  const report = await Report.findOne(pair).lean();
  void notifySupport(report);
  return report;
}

// ---- Admin panel ----

const iso = (date) => (date ? new Date(date).toISOString() : null);

/** The rows as the admin panel shows them. */
async function describe(rows) {
  const ids = [...new Set(rows.flatMap((row) => [String(row.reporterId), String(row.targetUserId)]))];
  const messageIds = rows.map((row) => row.messageId).filter(Boolean);
  const [people, messages] = await Promise.all([
    userSchema.find({ _id: { $in: ids } }).select("name heartsId isVerified").lean(),
    messageIds.length ? chatSchema.find({ _id: { $in: messageIds } }).select("message").lean() : [],
  ]);
  const personOf = new Map(people.map((p) => [String(p._id), { id: String(p._id), heartsId: p.heartsId ?? null, name: p.name || null, isVerified: Boolean(p.isVerified) }]));
  const messageOf = new Map(messages.map((m) => [String(m._id), m.message]));
  const person = (id) => personOf.get(String(id)) || { id: String(id), heartsId: null, name: null, isVerified: false };
  return rows.map((row) => ({
    id: String(row._id),
    status: row.status,
    reason: row.reason,
    details: row.details || null,
    context: row.context,
    messageId: row.messageId ? String(row.messageId) : null,
    messageText: row.messageId ? messageOf.get(String(row.messageId)) ?? null : null,
    reporter: person(row.reporterId),
    target: person(row.targetUserId),
    action: row.action || null,
    actionNote: row.actionNote || null,
    handledAt: iso(row.handledAt),
    createdAt: iso(row.createdAt),
  }));
}

/** How many reports have each status. */
async function statusCounts() {
  const rows = await Report.aggregate([{ $group: { _id: "$status", count: { $sum: 1 } } }]);
  const counts = Object.fromEntries(Report.STATUSES.map((status) => [status, rows.find(({ _id }) => _id === status)?.count || 0]));
  return { ...counts, all: Object.values(counts).reduce((a, b) => a + b, 0) };
}

async function adminList(query = {}) {
  const status = Report.STATUSES.includes(query.status) ? query.status : query.status === "all" ? "all" : "open";
  const limit = Math.min(100, Math.max(1, parseInt(query.limit, 10) || 20));
  const page = Math.max(1, parseInt(query.page, 10) || 1);
  const filter = status === "all" ? {} : { status };
  const [rows, total, counts] = await Promise.all([
    Report.find(filter).sort({ createdAt: -1, _id: -1 }).skip((page - 1) * limit).limit(limit).lean(),
    Report.countDocuments(filter),
    statusCounts(),
  ]);
  return { items: await describe(rows), counts, page, limit, total };
}

async function findReport(id) {
  const report = mongoose.isValidObjectId(id) ? await Report.findById(id).lean() : null;
  if (!report) throw fail("This report was not found.", 404);
  return report;
}

/** Marks the report handled and returns it in the admin shape. */
async function close(report, adminId, update, note) {
  const saved = await Report.findByIdAndUpdate(
    report._id,
    { $set: { ...update, actionNote: text(note, 500) || null, handledBy: mongoose.isValidObjectId(adminId) ? idOf(adminId) : null, handledAt: new Date() } },
    { new: true }
  ).lean();
  return (await describe([saved]))[0];
}

async function dismiss(id, adminId, body = {}) {
  const report = await findReport(id);
  return { message: "Report dismissed.", item: await close(report, adminId, { status: "dismissed", action: null }, body.note) };
}

/** Removes one kind of content of the reported member. */
async function removeContent(id, adminId, body = {}) {
  const report = await findReport(id);
  const target = report.targetUserId;
  const what = body.what;
  if (!CONTENT.includes(what)) throw fail(`Please choose what to remove: ${CONTENT.join(", ")}.`);
  if (what === "photo") {
    if (typeof body.photoId !== "string" || !body.photoId) throw fail("Please choose the photo to remove.");
    await removeMemberPhoto(target, body.photoId);
  } else if (what === "about") {
    // Every "about" text the member wrote: About me, career, education and family.
    await Promise.all([
      userSchema.updateOne({ _id: target }, { $set: { description: "" } }),
      personalDetailsSchema.updateOne({ clientID: target }, { $set: { aboutMe: "", aboutMyCareer: "", "education.aboutEducation": "" } }),
      familySchema.updateOne({ clientID: target }, { $set: { aboutMyFamily: "" } }),
    ]);
  } else if (what === "prompts") {
    await lifestyleSchema.updateOne({ clientID: target }, { $set: { prompts: [] } });
  } else {
    const messageId = body.messageId || (report.messageId && String(report.messageId));
    if (typeof messageId !== "string" || !mongoose.isValidObjectId(messageId)) throw fail("Please choose the message to remove.");
    const { matchedCount } = await chatSchema.updateOne({ _id: messageId, sender_id: target }, { $set: { message: REMOVED_TEXT } });
    if (!matchedCount) throw fail("This message of the reported member was not found.");
  }
  clearFacts();
  return { message: "Content removed.", item: await close(report, adminId, { status: "actioned", action: "contentRemoved" }, body.note) };
}

/**
 * Suspends the reported member like "unverify": hidden from everybody at once, back on the "under verification"
 * page, no chat. Their other waiting reports and blocks are closed with this one.
 */
async function suspend(id, adminId, body = {}) {
  const report = await findReport(id);
  const target = report.targetUserId;
  const { matchedCount } = await userSchema.updateOne({ _id: target, ...MEMBERS }, { $set: { isVerified: false, screenName: "underVerification" } });
  if (!matchedCount) throw fail("This member was not found.");
  clearFacts();
  const handled = { handledBy: mongoose.isValidObjectId(adminId) ? idOf(adminId) : null, handledAt: new Date() };
  await Report.updateMany({ targetUserId: target, status: { $in: ["open", "blocked"] }, _id: { $ne: report._id } }, { $set: { status: "actioned", action: "suspended", ...handled } });
  return { message: "Member suspended. Verify the member again to bring the profile back.", item: await close(report, adminId, { status: "actioned", action: "suspended" }, body.note) };
}

module.exports = { MEMBER_REASONS, REMOVED_TEXT, createReport, recordBlock, notifySupport, statusCounts, adminList, dismiss, removeContent, suspend };
