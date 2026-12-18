/**
 * Contact Alert mails, like Jeevansathi's: "<Name> has sent you an interest" and "<Name> accepted your interest".
 * Called fire-and-forget from the interest handlers; never throws.
 *
 * Not sent when: the receiver has no email, turned "Contact alert" emails off (notificationPrefs.email.contactAlert),
 * hid their profile, is not a verified member any more, or cannot see the other member (blocked, hidden, deleted);
 * nor when admins switched the mail off (emailTemplates enabled=false). Filtered interests do not call it.
 */
const userSchema = require("../../schemas/user.schema");
const mail = require("../mail/mailService");
const { compose } = require("../mail/emailTemplates");
const { getViewer, getCards } = require("../../helper_functions/getUsers");
const { mailCard, recipientOf } = require("../mail/templates/profileCards");
const { prefsOf, unsubscribeUrl } = require("./notificationPrefs");

const EMAIL = /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i;
const BUTTON = {
  interestReceived: () => `${mail.site()}/activity/received`,
  interestAccepted: (otherId) => `${mail.site()}/messages/${otherId}`,
};

/** kind: "interestReceived" (to = receiver, from = sender) or "interestAccepted" (to = sender, from = the one who accepted). */
async function sendContactAlert(kind, toId, fromId) {
  try {
    if (!BUTTON[kind]) return false;
    const [to, from] = await Promise.all([
      userSchema.findOne({ _id: toId, isVerified: true }).select("name gender email notificationPrefs hiddenUntil profilePic photoPrivacy").lean(),
      userSchema.findOne({ _id: fromId, isVerified: true }).select("hiddenUntil").lean(),
    ]);
    const hidden = (user) => user.hiddenUntil && new Date(user.hiddenUntil) > new Date();
    if (!to || !from || hidden(to) || hidden(from)) return false;
    if (!EMAIL.test(String(to.email || "").trim())) return false;
    if (!prefsOf(to).email.contactAlert) return false;
    const [card] = await getCards([String(fromId)], await getViewer(to._id));
    if (!card) return false;
    const c = mailCard(card);
    const made = await compose(kind, {
      recipient: recipientOf(to),
      cards: [c],
      vars: { senderName: c.name },
      buttonHref: BUTTON[kind](String(fromId)),
      unsubscribeUrl: unsubscribeUrl(to._id, "contactAlert"),
    });
    if (!made) return false;
    await mail.send({ to: to.email.trim(), ...made });
    return true;
  } catch (error) {
    console.error(`Contact alert (${kind}) failed:`, error.message);
    return false;
  }
}

module.exports = { sendContactAlert };
