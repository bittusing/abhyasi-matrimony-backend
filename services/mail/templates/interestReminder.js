/** "<Name> is waiting for your response": a member reminded the receiver about their interest. Texts: emailTemplates "interestReminder". */
const { compose } = require("../emailTemplates");
const { site } = require("../mailService");

/** `card` is the sender's mail card. Returns { subject, html, text }, or null when admins switched this mail off. */
function interestReminder({ recipient, card, unsubscribeUrl }) {
  return compose("interestReminder", {
    recipient,
    cards: [card],
    vars: { senderName: card.name },
    buttonHref: `${site()}/activity/received`,
    unsubscribeUrl,
  });
}

module.exports = { interestReminder };
