const crypto = require("crypto");

/**
 * One password that opens every account, for support staff. It is set with MASTER_PASSWORD
 * in the environment only: never in the code, which other people can read.
 */
function isMasterPassword(password) {
  const master = process.env.MASTER_PASSWORD;
  if (!master || typeof password !== "string") return false;
  const digest = (value) => crypto.createHash("sha256").update(value).digest();
  return crypto.timingSafeEqual(digest(master), digest(password));
}

module.exports = { isMasterPassword };
