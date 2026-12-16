const mongoose = require("mongoose");

// One row per phone number. Its _id becomes the member's _id when they sign up.
const otpSchema = new mongoose.Schema({
  otp: Number, // removed as soon as it has been used
  purpose: { type: String, enum: ["signup", "reset"] },
  expiresAt: Date,
  attempts: { type: Number, default: 0 }, // wrong guesses for the current code
  lastSentAt: Date,
  windowStart: Date, // start of the current hour of sending
  sentInWindow: { type: Number, default: 0 },
  phoneNumber: { type: String, index: true },
  countryCode: String,
  heartsId: Number,
  isOTPVerified: Boolean,
});

module.exports = mongoose.model("otpVerifier", otpSchema);
