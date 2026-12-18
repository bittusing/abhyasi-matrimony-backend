/**
 * Notification settings of a member, like Jeevansathi's App / Email / SMS notification pages.
 * Stored in user.notificationPrefs; a missing value means the default below.
 *
 *   app.*    push notifications on the phone
 *   email.*  mails; matchAlert is "daily" | "thrice" (Mon, Wed, Fri) | "off",
 *            visitorAlert is "daily" | "noLogin" (only on days the member did not log in) | "off"
 *   sms.*    text messages (membership offers, transactional)
 */
const crypto = require("node:crypto");
const userSchema = require("../../schemas/user.schema");

const DEFAULTS = {
  app: {
    dailyRecommendations: true,
    justJoined: true,
    pendingInterests: true,
    expiringInterests: true,
    profileVisitors: true,
    similarProfiles: true,
    filteredInterests: true,
    otherUpdates: true,
  },
  email: {
    matchAlert: "daily",
    visitorAlert: "daily",
    membership: true,
    newMatches: true,
    contactAlert: true,
    photoRequest: true,
    kundliAlert: true,
    service: true,
    promotional: false,
  },
  sms: { membership: true, transactional: true },
};
const CHOICES = { "email.matchAlert": ["daily", "thrice", "off"], "email.visitorAlert": ["daily", "noLogin", "off"] };

const fail = (message) => Object.assign(new Error(message), { status: 400 });

/** The member's settings with defaults filled in. */
function prefsOf(user) {
  const saved = user?.notificationPrefs || {};
  const out = {};
  for (const [group, values] of Object.entries(DEFAULTS)) {
    out[group] = {};
    for (const [key, value] of Object.entries(values)) {
      const mine = saved[group]?.[key];
      const allowed = CHOICES[`${group}.${key}`];
      out[group][key] = allowed ? (allowed.includes(mine) ? mine : value) : typeof mine === "boolean" ? mine : value;
    }
  }
  return out;
}

/** Checks a partial update like { app: { justJoined: false }, email: { matchAlert: "thrice" } } and returns $set paths. */
function parsePatch(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) throw fail("Nothing to save.");
  const set = {};
  for (const [group, values] of Object.entries(body)) {
    if (!DEFAULTS[group]) throw fail(`Unknown setting group: ${group}.`);
    if (!values || typeof values !== "object" || Array.isArray(values)) throw fail(`Settings for ${group} must be an object.`);
    for (const [key, value] of Object.entries(values)) {
      if (!(key in DEFAULTS[group])) throw fail(`Unknown setting: ${group}.${key}.`);
      const allowed = CHOICES[`${group}.${key}`];
      if (allowed ? !allowed.includes(value) : typeof value !== "boolean") {
        throw fail(allowed ? `${group}.${key} must be one of: ${allowed.join(", ")}.` : `${group}.${key} must be true or false.`);
      }
      set[`notificationPrefs.${group}.${key}`] = value;
    }
  }
  if (!Object.keys(set).length) throw fail("Nothing to save.");
  return set;
}

async function getPrefs(userId) {
  const user = await userSchema.findById(userId).select("notificationPrefs").lean();
  if (!user) throw fail("User not found.");
  return prefsOf(user);
}

async function savePrefs(userId, body) {
  const user = await userSchema.findByIdAndUpdate(userId, { $set: parsePatch(body) }, { new: true }).select("notificationPrefs").lean();
  if (!user) throw fail("User not found.");
  return prefsOf(user);
}

/**
 * Which app setting a push notification falls under, by its title. Titles not listed are
 * "otherUpdates" (interest received / accepted, messages, …); null means it is always sent.
 */
const APP_KIND_BY_TITLE = {
  "Profile viewed!": "profileVisitors",
  "Your profile is verified!": null,
  "You got the verified Gold Badge!": null,
  "Your ID proof was not approved": null,
};
const appKindOf = (title) => (title in APP_KIND_BY_TITLE ? APP_KIND_BY_TITLE[title] : "otherUpdates");
const appAllows = (user, kind) => !kind || prefsOf(user).app[kind] !== false;

// ---------- Unsubscribe links in emails ----------

const EMAIL_KINDS = Object.keys(DEFAULTS.email);
const sign = (userId, kind) =>
  crypto.createHmac("sha256", process.env.SECRET_KEY || "").update(`unsubscribe:${userId}:${kind}`).digest("base64url").slice(0, 32);

/** A token for the "unsubscribe" link of one kind of email. */
function unsubscribeToken(userId, kind) {
  if (!EMAIL_KINDS.includes(kind)) throw new Error(`Unknown email kind: ${kind}`);
  return `${userId}.${kind}.${sign(userId, kind)}`;
}

function unsubscribeUrl(userId, kind) {
  const api = (process.env.PUBLIC_API_URL || "https://api.abhyasimatrimony.com").replace(/\/$/, "");
  return `${api}/api/account/unsubscribe?t=${encodeURIComponent(unsubscribeToken(userId, kind))}`;
}

/** Turns that email off. Returns the kind, or null when the token is not valid. */
async function unsubscribe(token) {
  const [userId, kind, signature] = String(token || "").split(".");
  if (!userId || !EMAIL_KINDS.includes(kind) || !signature) return null;
  const expected = Buffer.from(sign(userId, kind));
  const given = Buffer.from(signature);
  if (expected.length !== given.length || !crypto.timingSafeEqual(expected, given)) return null;
  const value = CHOICES[`email.${kind}`] ? "off" : false;
  const { matchedCount } = await userSchema.updateOne({ _id: userId }, { $set: { [`notificationPrefs.email.${kind}`]: value } });
  return matchedCount ? kind : null;
}

const EMAIL_NAMES = {
  matchAlert: "Match Alert mails",
  visitorAlert: "Visitor Alert mails",
  membership: "Membership mails",
  newMatches: "New Matches mails",
  contactAlert: "Contact Alert mails",
  photoRequest: "Photo Request mails",
  kundliAlert: "Kundli Alert mails",
  service: "Service mails",
  promotional: "Promotional mails",
};

module.exports = { DEFAULTS, prefsOf, parsePatch, getPrefs, savePrefs, appKindOf, appAllows, unsubscribeToken, unsubscribeUrl, unsubscribe, EMAIL_NAMES };
