const mongoose = require("mongoose");
const SuccessStory = require("../../schemas/successStory.schema");
const userSchema = require("../../schemas/user.schema");

const text = (v, max) => (typeof v === "string" ? v.trim().slice(0, max) : "");

const publicView = (s) => ({
  _id: s._id,
  coupleNames: s.coupleNames,
  weddingDate: s.weddingDate,
  city: s.city,
  story: s.story,
  createdAt: s.createdAt,
});

/** Approved stories, newest first. */
async function listApproved({ page = 1, limit = 10 } = {}) {
  const p = Math.max(1, Number(page) || 1);
  const l = Math.min(30, Math.max(1, Number(limit) || 10));
  const [items, total] = await Promise.all([
    SuccessStory.find({ status: "approved" }).sort({ reviewedAt: -1, createdAt: -1 }).skip((p - 1) * l).limit(l).lean(),
    SuccessStory.countDocuments({ status: "approved" }),
  ]);
  return { items: items.map(publicView), total, hasMore: p * l < total };
}

/** A member sends their story; a story still waiting for review is replaced rather than duplicated. */
async function submit(userId, body = {}) {
  const coupleNames = text(body.coupleNames, 80);
  const story = text(body.story, 1500);
  if (coupleNames.length < 3) throw new Error("Please enter both your names.");
  if (story.length < 30) throw new Error("Please tell us a little more about your story (at least 30 characters).");
  let weddingDate = null;
  if (body.weddingDate) {
    weddingDate = new Date(body.weddingDate);
    if (Number.isNaN(weddingDate.getTime()) || weddingDate > new Date(Date.now() + 366 * 864e5)) throw new Error("Please choose a valid wedding date.");
  }
  const fields = {
    coupleNames,
    story,
    weddingDate,
    city: text(body.city, 60),
    partnerProfileId: text(body.partnerProfileId, 20),
    status: "pending",
    createdAt: new Date(),
  };
  const own = new mongoose.Types.ObjectId(String(userId));
  const pending = await SuccessStory.findOneAndUpdate({ clientID: own, status: "pending" }, fields, { new: true });
  if (pending) return pending;
  const sent = await SuccessStory.countDocuments({ clientID: own });
  if (sent >= 5) throw new Error("You have already sent us your story. Thank you!");
  return SuccessStory.create({ clientID: own, ...fields });
}

/** For the admin panel: stories in one status, newest first. */
async function listForAdmin({ status = "pending", page = 1, limit = 20 } = {}) {
  const where = ["pending", "approved", "rejected"].includes(status) ? { status } : {};
  const p = Math.max(1, Number(page) || 1);
  const l = Math.min(100, Math.max(1, Number(limit) || 20));
  const [items, total] = await Promise.all([
    SuccessStory.find(where).sort({ createdAt: -1 }).skip((p - 1) * l).limit(l).lean(),
    SuccessStory.countDocuments(where),
  ]);
  const users = await userSchema.find({ _id: { $in: items.map((s) => s.clientID) } }).select("name heartsId phoneNumber countryCode").lean();
  const byId = new Map(users.map((u) => [String(u._id), u]));
  return { items: items.map((s) => ({ ...s, member: byId.get(String(s.clientID)) || null })), total };
}

async function review(id, status) {
  if (!mongoose.isValidObjectId(String(id))) throw new Error("Story not found.");
  if (!["approved", "rejected", "pending"].includes(status)) throw new Error("Unknown status.");
  const story = await SuccessStory.findByIdAndUpdate(id, { status, reviewedAt: new Date() }, { new: true }).lean();
  if (!story) throw new Error("Story not found.");
  return story;
}

module.exports = { listApproved, submit, listForAdmin, review };
