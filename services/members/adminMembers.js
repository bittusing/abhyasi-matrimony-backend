const mongoose = require("mongoose");
const userSchema = require("../../schemas/user.schema");
const personalDetailsSchema = require("../../schemas/personalDetails.schema");
const membershipService = require("../membership/membershipService");
const { openPhotos, primaryPhotoId } = require("../../helper_functions/photoAccess");
const { addLabels } = require("../../helper_functions/profileLabels");

const MEMBERS = { role: { $ne: "admin" } };
const escape = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const WAITING = { $regex: /^underverification$/i };

const STATUSES = {
  // Everything filled in, waiting for the admin
  pending: { isVerified: { $ne: true }, screenName: WAITING },
  // Stopped somewhere in the registration forms
  incomplete: { isVerified: { $ne: true }, screenName: { $not: WAITING.$regex } },
  verified: { isVerified: true },
  // Kept for the old address /getAllUsers/unverified
  unverified: { isVerified: { $ne: true } },
};
const SORTS = { newest: { createdAt: -1 }, oldest: { createdAt: 1 }, active: { lastActiveAt: -1 }, name: { name: 1 } };
const ROW = "name heartsId email phoneNumber countryCode isVerified kycStatus screenName createdAt lastActiveAt planName memberShipExpiryDate source profilePic.id profilePic.primary photoPrivacy";

async function memberQuery({ status, q, gender, plan, kyc, photo, spotlight } = {}) {
  const query = { ...MEMBERS, ...(Object.hasOwn(STATUSES, status || "") ? STATUSES[status] : {}) };
  const and = [];
  const text = String(q || "").trim().slice(0, 60);
  if (text) {
    const pattern = { $regex: escape(text), $options: "i" };
    const id = text.replace(/^abh-?/i, "");
    const digits = text.replace(/\D/g, "");
    and.push({ $or: [{ name: pattern }, { email: pattern }, ...(digits.length >= 3 ? [{ phoneNumber: { $regex: digits } }] : []), ...(/^\d{1,9}$/.test(id) ? [{ heartsId: Number(id) }] : [])] });
  }
  if (plan === "active") and.push({ memberShipExpiryDate: { $gt: new Date() } });
  if (plan === "none") and.push({ memberShipExpiryDate: { $not: { $gt: new Date() } } });
  if (kyc === "verified") and.push({ kycStatus: "verified" });
  if (kyc === "pending") and.push({ kycStatus: { $ne: "verified" } });
  if (photo === "yes") and.push({ "profilePic.0": { $exists: true } });
  if (photo === "no") and.push({ "profilePic.0": { $exists: false } });
  if (spotlight === "active") and.push({ spotlightUntil: { $gt: new Date() } });
  if (gender === "M" || gender === "F") and.push({ _id: { $in: await personalDetailsSchema.distinct("clientID", { gender }) } });
  return and.length ? { ...query, $and: and } : query;
}

/** Adds gender, age, place and plan status to account rows. */
async function withDetails(users) {
  const details = await personalDetailsSchema.find({ clientID: { $in: users.map(({ _id }) => _id) } }).select("-_id clientID gender dob city state country maritalStatus occupation cast education.qualification income").lean();
  await addLabels(details);
  const detailsOf = new Map(details.map((item) => [String(item.clientID), item]));
  return users.map(({ profilePic, ...user }) => {
    const { gender, dob, labels = {} } = detailsOf.get(String(user._id)) || {};
    return { ...user, gender, dob, labels, photoId: primaryPhotoId(openPhotos({ ...user, profilePic })), photoCount: profilePic?.length || 0, hasPlan: membershipService.isActive(user) };
  });
}

async function listMembers(filters = {}) {
  const page = Math.max(1, parseInt(filters.page, 10) || 1);
  const limit = Math.min(100, Math.max(1, parseInt(filters.limit, 10) || 20));
  const query = await memberQuery(filters);
  const [users, total] = await Promise.all([
    userSchema.find(query).select(ROW).sort(SORTS[filters.sort] || SORTS.newest).skip((page - 1) * limit).limit(limit).lean(),
    userSchema.countDocuments(query),
  ]);
  return { members: await withDetails(users), total, page, limit };
}

// A value that starts like a formula would run when the file is opened in Excel.
const cell = (value) => {
  let text = value === undefined || value === null ? "" : String(value);
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return `"${text.replace(/"/g, '""')}"`;
};
const day = (date) => (date ? new Date(date).toISOString().slice(0, 10) : "");

/** Writes all matching members to the response as a CSV file, a few hundred at a time. */
async function exportMembers(filters, res) {
  const query = await memberQuery(filters);
  res.set({ "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="abhyasi-members-${day(new Date())}.csv"` });
  const columns = ["Profile ID", "Name", "Phone", "Email", "Gender", "Date of birth", "City", "State", "Marital status", "Occupation", "Verified", "Aadhaar", "Plan", "Plan ends", "Joined", "Last active"];
  res.write(`﻿${columns.map(cell).join(",")}\r\n`);
  const write = async (users) => {
    const rows = await withDetails(users);
    res.write(
      rows
        .map((m) =>
          [`ABH-${m.heartsId}`, m.name, `${m.countryCode || ""} ${m.phoneNumber || ""}`.trim().replace(/^\+/, ""), m.email, m.gender === "M" ? "Male" : m.gender === "F" ? "Female" : "", day(m.dob), m.labels.city, m.labels.state, m.labels.maritalStatus, m.labels.occupation, m.isVerified ? "Yes" : "No", m.kycStatus, m.hasPlan ? m.planName : "", m.hasPlan ? day(m.memberShipExpiryDate) : "", day(m.createdAt), day(m.lastActiveAt)]
            .map(cell)
            .join(",")
        )
        .join("\r\n") + "\r\n"
    );
  };
  let batch = [];
  for await (const user of userSchema.find(query).select(ROW).sort({ createdAt: -1 }).lean().cursor({ batchSize: 500 })) {
    batch.push(user);
    if (batch.length === 500) {
      await write(batch);
      batch = [];
    }
  }
  if (batch.length) await write(batch);
  res.end();
}

const memberId = (id) => {
  if (!mongoose.isValidObjectId(id)) throw new Error("Member not found.");
  return id;
};

module.exports = { MEMBERS, STATUSES, listMembers, exportMembers, withDetails, memberId };
