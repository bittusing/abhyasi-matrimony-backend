const crypto = require("crypto");

/**
 * Links to ID proofs. <img> tags cannot send a login token, so the link itself carries a signature
 * that only this server can make, and stops working after a few hours.
 */
const VALID_FOR = 6 * 60 * 60 * 1000;
const signature = (fileName, expires) => crypto.createHmac("sha256", process.env.SECRET_KEY).update(`srcm:${fileName}:${expires}`).digest("hex").slice(0, 40);

const signedSrcmPath = (fileName) => {
  if (!fileName) return null;
  const expires = Date.now() + VALID_FOR;
  return `/api/srcmDetails/file/${encodeURIComponent(fileName)}?expires=${expires}&signature=${signature(fileName, expires)}`;
};

const isSignedLink = (fileName, { expires, signature: given } = {}) => {
  if (!(Number(expires) > Date.now()) || typeof given !== "string") return false;
  const expected = Buffer.from(signature(fileName, expires));
  const actual = Buffer.from(given);
  return expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
};

module.exports = { signedSrcmPath, isSignedLink };
