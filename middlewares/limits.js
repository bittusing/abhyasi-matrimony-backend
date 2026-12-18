const rateLimit = require("express-rate-limit");

const limiter = (minutes, max, message, options = {}) =>
  rateLimit({
    windowMs: minutes * 60 * 1000,
    max,
    standardHeaders: true,
    legacyHeaders: false,
    handler: (req, res) => res.status(429).send({ code: "CH429", status: "failed", err: message, message }),
    ...options,
  });

const tooMany = "Too many attempts. Please try again after a few minutes.";

module.exports = {
  // Members behind one office or mobile network share an address, so these are generous.
  // (API_REQUESTS_PER_MINUTE only raises it for the test suite, which sends everything from one address.)
  everything: limiter(1, Number(process.env.API_REQUESTS_PER_MINUTE) || 600, "Too many requests. Please slow down."),
  otpSend: limiter(60, 30, tooMany),
  otpCheck: limiter(15, 40, tooMany),
  loginByAddress: limiter(15, 100, tooMany, { skipSuccessfulRequests: true }),
  // Guessing one member's password
  loginByPhone: limiter(15, 10, tooMany, { skipSuccessfulRequests: true, keyGenerator: (req) => `phone:${String(req.body?.phoneNumber ?? "").slice(0, 20)}` }),
  // Every Aadhaar OTP costs money
  kyc: limiter(60, 12, tooMany, { keyGenerator: (req) => `kyc:${req.userId}` }),
};
