const mongoose = require("mongoose");

/**
 * A member's report on another member (Report profile / Report message), or the record of a block.
 * Admins review open reports and blocks within 24 hours in Admin → Reports (services/moderation/reportService.js).
 *   status: open (report waiting), blocked (a block, waiting for a look), dismissed, actioned
 * A reason given with a block is kept at the start of `details` ("Reason given: Harassment.").
 */
const REASONS = ["abusive", "fake", "money", "inappropriate_photo", "harassment", "other", "blocked"];
const CONTEXTS = ["profile", "chat", "block"];
const STATUSES = ["open", "blocked", "dismissed", "actioned"];

const reportSchema = new mongoose.Schema(
  {
    reporterId: { type: mongoose.Schema.ObjectId, ref: "User", required: true },
    targetUserId: { type: mongoose.Schema.ObjectId, ref: "User", required: true },
    reason: { type: String, enum: REASONS, required: true },
    details: { type: String, trim: true, maxlength: 500, default: null },
    context: { type: String, enum: CONTEXTS, default: "profile" },
    messageId: { type: mongoose.Schema.ObjectId, default: null },
    status: { type: String, enum: STATUSES, default: "open" },
    action: { type: String, enum: ["contentRemoved", "suspended", null], default: null },
    actionNote: { type: String, trim: true, maxlength: 500, default: null },
    handledBy: { type: mongoose.Schema.ObjectId, ref: "User", default: null },
    handledAt: { type: Date, default: null },
  },
  { timestamps: true }
);

reportSchema.index({ status: 1, createdAt: -1 });
reportSchema.index({ reporterId: 1, targetUserId: 1 });
reportSchema.index({ targetUserId: 1, status: 1 });

const Report = mongoose.model("Report", reportSchema);
Report.REASONS = REASONS;
Report.CONTEXTS = CONTEXTS;
Report.STATUSES = STATUSES;
module.exports = Report;
