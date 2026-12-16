const mongoose = require("mongoose");
const { countFields, flagFields } = require("../services/membership/planFeatures");

const membershipSchema = new mongoose.Schema({
  planName: { type: String, required: true },
  duration: { type: Number, required: true }, // months
  membershipAmount: { type: Number, required: true },
  currency: { type: String, required: true },
  counts: countFields(),
  flags: flagFields(),
  isActive: { type: Boolean, default: true }, // inactive plans cannot be bought
  isPopular: { type: Boolean, default: false },
  sortOrder: { type: Number, default: 0 },
});

module.exports = mongoose.model("membership_Plan", membershipSchema);
