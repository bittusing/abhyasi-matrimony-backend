const otpSchema = require("../../schemas/otp.schema");
const { generateOtp } = require("../../helper_functions/otpGenerator");

const VALID_FOR = 10 * 60 * 1000;
const RESEND_AFTER = 30 * 1000;
const WINDOW = 60 * 60 * 1000;
const MAX_PER_WINDOW = 6;
const MAX_ATTEMPTS = 5;

/** Makes a new code for this number. `purpose` keeps a signup code from being used to reset a password. */
async function createOtp(phoneNumber, purpose, countryCode) {
  const now = new Date();
  const previous = await otpSchema.findOne({ phoneNumber }).select("lastSentAt windowStart sentInWindow").lean();
  if (previous?.lastSentAt && now - previous.lastSentAt < RESEND_AFTER) {
    const seconds = Math.ceil((RESEND_AFTER - (now - previous.lastSentAt)) / 1000);
    throw new Error(`Please wait ${seconds} seconds before asking for a new OTP.`);
  }
  const sameWindow = Boolean(previous?.windowStart) && now - previous.windowStart < WINDOW;
  if (sameWindow && previous.sentInWindow >= MAX_PER_WINDOW) {
    throw new Error("Too many OTP requests for this number. Please try again after an hour.");
  }

  const otp = generateOtp();
  await otpSchema.updateOne(
    { phoneNumber },
    {
      $set: {
        otp,
        purpose,
        expiresAt: new Date(now.getTime() + VALID_FOR),
        attempts: 0,
        lastSentAt: now,
        windowStart: sameWindow ? previous.windowStart : now,
        sentInWindow: sameWindow ? previous.sentInWindow + 1 : 1,
        ...(countryCode ? { countryCode } : {}),
      },
    },
    { upsert: true }
  );
  return otp;
}

/** Lets the member ask again at once when the message could not be sent. */
const forgetOtp = (phoneNumber) => otpSchema.updateOne({ phoneNumber }, { $unset: { otp: 1, expiresAt: 1, lastSentAt: 1 } });

/**
 * Checks a code. A correct one works only once; after five wrong guesses a new one is needed.
 * Every guess is counted before comparing, so parallel requests cannot get extra guesses.
 */
async function useOtp(phoneNumber, purpose, otp) {
  const row = await otpSchema.findOneAndUpdate(
    { phoneNumber, purpose, otp: { $ne: null }, expiresAt: { $gt: new Date() }, attempts: { $lt: MAX_ATTEMPTS } },
    { $inc: { attempts: 1 } },
    { new: true }
  );
  if (!row) throw new Error("This OTP has expired. Please ask for a new one.");
  if (String(row.otp) !== String(otp).trim()) {
    const left = MAX_ATTEMPTS - row.attempts;
    throw new Error(left > 0 ? "Incorrect OTP. Please try again." : "Too many wrong attempts. Please ask for a new OTP.");
  }
  const used = await otpSchema.findOneAndUpdate({ _id: row._id, otp: row.otp }, { $unset: { otp: 1, expiresAt: 1 }, $set: { isOTPVerified: true } }, { new: true });
  if (!used) throw new Error("This OTP has already been used. Please ask for a new one.");
  return used;
}

module.exports = { createOtp, forgetOtp, useOtp };
