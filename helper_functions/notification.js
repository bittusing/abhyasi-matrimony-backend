const admin = require("firebase-admin");
const userSchema = require("../schemas/user.schema");
const { appKindOf, appAllows } = require("../services/members/notificationPrefs");
const { pushText } = require("./i18n");

/**
 * Push notifications need a Firebase service account. Put its JSON (or the JSON encoded as base64)
 * in FIREBASE_SERVICE_ACCOUNT. Without it everything else works and no push is sent.
 */
let ready = false;
if (process.env.FIREBASE_SERVICE_ACCOUNT) {
  try {
    const raw = process.env.FIREBASE_SERVICE_ACCOUNT.trim();
    const account = JSON.parse(raw.startsWith("{") ? raw : Buffer.from(raw, "base64").toString("utf8"));
    admin.initializeApp({ credential: admin.credential.cert(account) });
    ready = true;
  } catch (error) {
    console.error("FIREBASE_SERVICE_ACCOUNT is not valid, push notifications are off:", error.message);
  }
}

// The phone no longer has the app, or the token belongs to another app.
const GONE = ["messaging/registration-token-not-registered", "messaging/invalid-registration-token"];

/**
 * What the phone does with a push. `route` is a website path (like the links in our emails); the app opens
 * the matching page when the member taps it, the website would open the same page. `tag` replaces an
 * earlier push with the same tag (several chat messages from one member show as one).
 */
function messageFor(title, body, { type = "general", route = "/", tag } = {}) {
  return {
    notification: { title, body },
    data: { type: String(type), route: String(route), ...(tag ? { tag: String(tag) } : {}) },
    android: {
      priority: "high",
      notification: { channelId: "abhyasi_updates", color: "#A3124A", icon: "ic_stat_notify", ...(tag ? { tag: String(tag) } : {}) },
    },
  };
}

/**
 * Push to one member. `link` is { type, route, tag } (see messageFor). `kind` is the app notification
 * setting it falls under (see notificationPrefs); by default it is worked out from the title. Members who
 * switched that kind off get no push.
 */
async function sendNotificationToUser(userId, title, body, link = {}, kind = appKindOf(title)) {
  if (!ready) return "Push notifications are not set up.";
  try {
    const user = await userSchema.findById(userId).select("-_id fcmToken notificationPrefs language").lean();
    if (!user?.fcmToken) return "FCM token not found.";
    if (!appAllows(user, kind)) return "Turned off by the member.";
    // In the language of the member's app
    return await admin.messaging().send({ ...messageFor(pushText(user.language, title), pushText(user.language, body), link), token: user.fcmToken });
  } catch (error) {
    if (GONE.includes(error.code)) await userSchema.updateOne({ _id: userId }, { fcmToken: null }).catch(() => {});
    else console.error("Push notification error:", error.message);
    return "failed";
  }
}

/** Sends one message to many members, 500 at a time. Returns how many phones got it. */
async function sendNotificationToMany(query, title, body, link = { type: "announcement", route: "/matches" }) {
  if (!ready) throw new Error("Push notifications are not set up on this server yet. Add the Firebase key first.");
  const users = await userSchema.find({ ...query, fcmToken: { $nin: [null, ""] } }).select("fcmToken").lean();
  let sent = 0;
  for (let i = 0; i < users.length; i += 500) {
    const batch = users.slice(i, i + 500);
    const { responses, successCount } = await admin.messaging().sendEachForMulticast({ ...messageFor(title, body, link), tokens: batch.map(({ fcmToken }) => fcmToken) });
    sent += successCount;
    const gone = batch.filter((user, index) => GONE.includes(responses[index].error?.code)).map(({ _id }) => _id);
    if (gone.length) await userSchema.updateMany({ _id: { $in: gone } }, { fcmToken: null });
  }
  return { sent, phones: users.length };
}

module.exports = { messageFor, sendNotificationToUser, sendNotificationToMany, isPushReady: () => ready };
