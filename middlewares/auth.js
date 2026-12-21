const jwt = require("jsonwebtoken");
const userSchema = require("../schemas/user.schema");

const sign = (payload, expiresIn) => jwt.sign(payload, process.env.SECRET_KEY, { expiresIn });

/** The normal login token. */
const generateToken = (userId, role) => sign({ userId, role }, "1000h");

/** A short-lived token that can only be used to choose a new password. */
const generateResetToken = (userId) => sign({ userId, purpose: "reset" }, "15m");

const tokenFrom = (req) => (req.headers.authorization || "").replace(/^Bearer /, "");

const refuse = (res, status, err) => res.status(status).json({ code: status === 403 ? "CH404" : `CH${status}`, status: "Error", err });

const ACTIVITY_INTERVAL = 10 * 60 * 1000;
const lastRecorded = new Map();

/** Remembers when a member was last here ("Active today"), written at most once every ten minutes. */
const recordActivity = (userId) => {
  const now = Date.now();
  if (now - (lastRecorded.get(userId) || 0) < ACTIVITY_INTERVAL) return;
  if (lastRecorded.size > 50000) lastRecorded.clear();
  lastRecorded.set(userId, now);
  userSchema
    .updateOne({ _id: userId }, { $set: { lastActiveAt: new Date(now) } })
    .catch((error) => console.error("Could not record activity:", error.message));
};

const lastLanguage = new Map();

/** Remembers the language the member's app asks for, so that push and email use it. Written only when it changes. */
const recordLanguage = (userId, lang) => {
  if (!lang || lastLanguage.get(userId) === lang) return;
  if (lastLanguage.size > 50000) lastLanguage.clear();
  lastLanguage.set(userId, lang);
  userSchema
    .updateOne({ _id: userId, language: { $ne: lang } }, { $set: { language: lang } })
    .catch((error) => console.error("Could not record the language:", error.message));
};

/** Verifies the token and puts its content on the request. Sends the answer itself when it is not valid. */
const readToken = (req, res, purpose) => {
  const token = tokenFrom(req);
  if (!token) {
    refuse(res, 401, "Authentication token not found. Please login again.");
    return null;
  }
  try {
    const decoded = jwt.verify(token, process.env.SECRET_KEY);
    if (decoded.purpose !== purpose) throw new Error("This token is for something else");
    return decoded;
  } catch (error) {
    refuse(res, 401, error.name === "TokenExpiredError" ? "Session expired. Please login again." : "Invalid session token. Please login again.");
    return null;
  }
};

const protectedRoute = (req, res, next) => {
  const decoded = readToken(req, res, undefined);
  if (!decoded) return;
  req.userId = decoded.userId;
  recordActivity(decoded.userId);
  if (!req.langForOnce) recordLanguage(decoded.userId, req.lang);
  next();
};

const passwordResetRoute = (req, res, next) => {
  const decoded = readToken(req, res, "reset");
  if (!decoded) return;
  req.userId = decoded.userId;
  next();
};

const adminProtectedRoute = async (req, res, next) => {
  const decoded = readToken(req, res, undefined);
  if (!decoded) return;
  try {
    // Ask the database as well, so that removing an admin takes effect at once.
    const isAdmin = decoded.role === "admin" && (await userSchema.exists({ _id: decoded.userId, role: "admin" }));
    if (!isAdmin) return refuse(res, 403, "You are not allowed to perform this action. Please contact admin.");
    req.userId = decoded.userId;
    next();
  } catch (error) {
    next(error);
  }
};

module.exports = { generateToken, generateResetToken, protectedRoute, passwordResetRoute, adminProtectedRoute };
