const mongoose = require("mongoose");

/** A couple's story, sent by a member and shown once an admin approves it. */
const successStorySchema = new mongoose.Schema({
  clientID: { type: mongoose.Schema.ObjectId, required: true },
  coupleNames: { type: String, required: true, trim: true, maxlength: 80 },
  partnerProfileId: { type: String, trim: true, maxlength: 20, default: "" },
  weddingDate: { type: Date, default: null },
  city: { type: String, trim: true, maxlength: 60, default: "" },
  story: { type: String, required: true, trim: true, maxlength: 1500 },
  status: { type: String, enum: ["pending", "approved", "rejected"], default: "pending" },
  createdAt: { type: Date, default: Date.now },
  reviewedAt: { type: Date, default: null },
});

successStorySchema.index({ status: 1, reviewedAt: -1 });
successStorySchema.index({ clientID: 1 });

module.exports = mongoose.model("SuccessStory", successStorySchema);
