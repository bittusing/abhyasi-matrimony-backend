/**
 * Daily email alerts, like Jeevansathi's:
 *   Match Alert   up to 6 recommended profiles the member has not been mailed before.
 *                 "daily": every day; "thrice": Monday, Wednesday and Friday.
 *   Visitor Alert members who viewed the profile since the last Visitor Alert.
 *                 "daily": every day; "noLogin": only on days the member was not active in the last 24 hours.
 *
 * Runs inside the backend once a day from about 9:00 IST, only when ALERT_JOBS=on. A lock document per day
 * (collection job_locks) makes sure that one process sends it, also with several PM2 instances.
 * Members are read 200 at a time with a short pause, at most ALERT_MAX_PER_RUN (default 2000) per day,
 * so a small server is not overloaded. Skipped: unverified members, hidden profiles, addresses that do not
 * look like email, mail kinds admins switched off (emailTemplates). Mail goes through services/mail/mailService (only logged unless IS_PROD=TRUE).
 */
const mongoose = require("mongoose");
const userSchema = require("../../schemas/user.schema");
const mail = require("../mail/mailService");
const { findMatches } = require("../members/matchService");
const { getViewer, getCards } = require("../../helper_functions/getUsers");
const { prefsOf, unsubscribeUrl } = require("../members/notificationPrefs");
const { mailCard, recipientOf } = require("../mail/templates/profileCards");
const { matchAlert } = require("../mail/templates/matchAlert");
const { visitorAlert } = require("../mail/templates/visitorAlert");

const PER_MAIL = 6;
const BATCH = 200;
const KEEP_MAILED = 300; // match ids remembered so that the same profile is not mailed twice
const DAY = 24 * 60 * 60 * 1000;
const EMAIL = /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i;

/** Date (YYYY-MM-DD), weekday (0 = Sunday) and hour in India. */
function india(now) {
  const t = new Date(now.getTime() + 5.5 * 60 * 60 * 1000);
  return { date: t.toISOString().slice(0, 10), weekday: t.getUTCDay(), hour: t.getUTCHours() };
}
const sameIndianDay = (a, b) => Boolean(a) && india(new Date(a)).date === india(b).date;
const toMailCards = (cards) => cards.map(mailCard);

async function matchAlertFor(user, now) {
  const mode = prefsOf(user).email.matchAlert;
  if (mode === "off") return false;
  if (mode === "thrice" && ![1, 3, 5].includes(india(now).weekday)) return false;
  if (sameIndianDay(user.alertState?.matchAlertAt, now)) return false;
  const mailed = new Set(user.alertState?.matchMailed || []);
  const { filteredProfiles = [] } = await findMatches(user._id, "daily", { page: 1, limit: 30 });
  const fresh = filteredProfiles.filter((card) => !mailed.has(String(card.clientID))).slice(0, PER_MAIL);
  if (!fresh.length) return false;
  const made = await matchAlert({ recipient: recipientOf(user), cards: toMailCards(fresh), unsubscribeUrl: unsubscribeUrl(user._id, "matchAlert") });
  if (!made) return false; // switched off by admins: nothing is marked as mailed
  await mail.send({ to: user.email, ...made });
  const ids = [...fresh.map((card) => String(card.clientID)), ...mailed].slice(0, KEEP_MAILED);
  await userSchema.updateOne({ _id: user._id }, { $set: { "alertState.matchAlertAt": now, "alertState.matchMailed": ids } });
  return true;
}

async function visitorAlertFor(user, now) {
  const mode = prefsOf(user).email.visitorAlert;
  if (mode === "off") return false;
  if (mode === "noLogin" && user.lastActiveAt && now - new Date(user.lastActiveAt) < DAY) return false;
  if (sameIndianDay(user.alertState?.visitorAlertAt, now)) return false;
  const visitors = (user.visitors || []).map(String);
  const done = Math.min(user.alertState?.visitorsMailed || 0, visitors.length);
  const fresh = visitors.slice(done).reverse(); // newest first
  if (!fresh.length) return false;
  const cards = await getCards(fresh.slice(0, PER_MAIL), await getViewer(user._id));
  if (cards.length) {
    const made = await visitorAlert({ recipient: recipientOf(user), cards: toMailCards(cards), total: fresh.length, unsubscribeUrl: unsubscribeUrl(user._id, "visitorAlert") });
    if (!made) return false; // switched off by admins: these visitors stay for a later mail
    await mail.send({ to: user.email, ...made });
  }
  await userSchema.updateOne({ _id: user._id }, { $set: { "alertState.visitorAlertAt": now, "alertState.visitorsMailed": visitors.length } });
  return cards.length > 0;
}

/**
 * One day's run. Returns { skipped } when another process already ran (or is running) today,
 * else { members, matchMails, visitorMails }.
 */
async function runAlerts({ now = new Date(), max = Number(process.env.ALERT_MAX_PER_RUN) || 2000, pause = 300 } = {}) {
  try {
    await mongoose.connection.collection("job_locks").insertOne({ _id: `email-alerts-${india(now).date}`, startedAt: new Date() });
  } catch (error) {
    if (error.code === 11000) return { skipped: true };
    throw error;
  }
  const query = {
    isVerified: true,
    email: { $regex: "@" },
    $or: [{ hiddenUntil: null }, { hiddenUntil: { $lte: now } }],
  };
  const totals = { members: 0, matchMails: 0, visitorMails: 0 };
  let last = null;
  while (totals.members < max) {
    const users = await userSchema
      .find(last ? { ...query, _id: { $gt: last } } : query)
      .sort({ _id: 1 })
      .limit(Math.min(BATCH, max - totals.members))
      .select("name gender email notificationPrefs alertState visitors lastActiveAt profilePic photoPrivacy")
      .lean();
    if (!users.length) break;
    for (const user of users) {
      totals.members += 1;
      if (!EMAIL.test(String(user.email || "").trim())) continue;
      try {
        if (await matchAlertFor(user, now)) totals.matchMails += 1;
      } catch (error) {
        console.error(`Match alert for ${user._id} failed:`, error.message);
      }
      try {
        if (await visitorAlertFor(user, now)) totals.visitorMails += 1;
      } catch (error) {
        console.error(`Visitor alert for ${user._id} failed:`, error.message);
      }
    }
    last = users[users.length - 1]._id;
    if (pause) await new Promise((resolve) => setTimeout(resolve, pause));
  }
  await mongoose.connection.collection("job_locks").updateOne({ _id: `email-alerts-${india(now).date}` }, { $set: { finishedAt: new Date(), ...totals } });
  console.log(`[alerts] ${india(now).date}: ${totals.members} members, ${totals.matchMails} match mails, ${totals.visitorMails} visitor mails`);
  return totals;
}

let timer = null;
/** Starts the hourly check. Does nothing unless ALERT_JOBS=on. */
function start() {
  if (process.env.ALERT_JOBS !== "on" || timer) return;
  const hour = Number(process.env.ALERT_HOUR_IST) || 9;
  const tick = () => {
    if (mongoose.connection.readyState !== 1 || india(new Date()).hour < hour) return;
    runAlerts().catch((error) => console.error("[alerts] run failed:", error.message));
  };
  timer = setInterval(tick, 60 * 60 * 1000);
  timer.unref();
  setTimeout(tick, 60 * 1000).unref();
}

module.exports = { start, runAlerts, india };
