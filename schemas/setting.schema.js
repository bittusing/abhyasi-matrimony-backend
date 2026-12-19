const mongoose = require("mongoose");

// A single document (key "site") that the admin panel edits and the website and app read.
const settingSchema = new mongoose.Schema(
  {
    key: { type: String, default: "site", unique: true },
    supportEmail: String,
    supportPhone: String,
    // Partner preference by caste; missing means on.
    castePreference: Boolean,
  },
  { timestamps: true }
);

module.exports = mongoose.model("setting", settingSchema);
