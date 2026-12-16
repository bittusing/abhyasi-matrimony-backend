const crypto = require("crypto");

/** A 6-digit code from the system's secure random source. */
const generateOtp = () => crypto.randomInt(100000, 1000000);

module.exports = { generateOtp };
