/**
 * Member settings that are not part of the profile:
 *   GET/PATCH /api/account/notifications     App / Email / SMS notification settings
 *   GET/PATCH /api/account/openingMessages   messages sent with every interest and acceptance
 *   GET       /api/account/unsubscribe?t=…   the link at the bottom of alert emails (no login)
 *   PUT       /api/account/fcmToken          the phone's push token, sent after login and whenever Firebase renews it
 */
const router = require("express").Router();
const { protectedRoute } = require("../../middlewares/auth");
const prefs = require("../../services/members/notificationPrefs");
const opening = require("../../services/members/openingMessages");
const userSchema = require("../../schemas/user.schema");

const handle = (work) => async (req, res) => {
  try {
    res.send({ code: "CH200", status: "success", ...(await work(req)) });
  } catch (error) {
    const status = error.status || 400;
    res.status(status).send({ code: `CH${status}`, status: "failed", message: error.message, err: error.message });
  }
};

router.get("/notifications", protectedRoute, handle(async (req) => ({ data: await prefs.getPrefs(req.userId) })));
router.patch("/notifications", protectedRoute, handle(async (req) => ({ message: "Saved.", data: await prefs.savePrefs(req.userId, req.body) })));
// One phone gets the pushes of one member: whoever signed in on it last.
router.put(
  "/fcmToken",
  protectedRoute,
  handle(async (req) => {
    const token = typeof req.body?.fcmToken === "string" ? req.body.fcmToken.trim() : "";
    if (!token || token.length > 4096) throw Object.assign(new Error("Push token is missing."), { status: 400 });
    await userSchema.updateMany({ fcmToken: token, _id: { $ne: req.userId } }, { fcmToken: null });
    await userSchema.updateOne({ _id: req.userId }, { fcmToken: token });
    return { message: "Saved." };
  })
);
router.get("/openingMessages", protectedRoute, handle(async (req) => ({ data: await opening.getOpening(req.userId) })));
router.patch("/openingMessages", protectedRoute, handle(async (req) => ({ message: "Saved.", data: await opening.saveOpening(req.userId, req.body) })));

const page = (title, text) => `<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title></head>
<body style="margin:0;background:#FFF7E0;font-family:Arial,sans-serif;color:#1E2533;">
<div style="max-width:480px;margin:60px auto;background:#fff;border-radius:16px;padding:32px 24px;text-align:center;box-shadow:0 2px 10px rgba(0,0,0,.06);">
<div style="font:700 22px Georgia,serif;color:#C4223C;margin-bottom:18px;">Abhyasi Matrimony</div>
<h1 style="font-size:22px;margin:0 0 10px;">${title}</h1><p style="font-size:15px;line-height:1.5;color:#344054;margin:0;">${text}</p>
</div></body></html>`;

router.get("/unsubscribe", async (req, res) => {
  try {
    const kind = await prefs.unsubscribe(req.query.t);
    if (!kind) return res.status(400).type("html").send(page("This link is not valid", "Open the app and change your email settings in Account &amp; Settings &gt; Notification Settings."));
    return res.type("html").send(page("You are unsubscribed", `You will not get ${prefs.EMAIL_NAMES[kind]} any more. You can turn them on again in the app: Account &amp; Settings &gt; Notification Settings &gt; Email Notifications.`));
  } catch (error) {
    console.error("Unsubscribe failed:", error.message);
    return res.status(500).type("html").send(page("Something went wrong", "Please try again later."));
  }
});

module.exports = router;
