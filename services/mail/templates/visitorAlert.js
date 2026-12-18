/** Visitor Alert mail: members who viewed the profile since the last mail. Texts: emailTemplates "visitorAlert". */
const { compose } = require("../emailTemplates");
const { site } = require("../mailService");

/** Returns { subject, html, text }, or null when admins switched this mail off. */
function visitorAlert({ recipient, cards, total, unsubscribeUrl }) {
  const count = Math.max(total || 0, cards.length);
  return compose("visitorAlert", {
    recipient,
    cards,
    vars: { count, countText: count === 1 ? "1 member" : `${count} members` },
    buttonHref: `${site()}/activity/visitors`,
    unsubscribeUrl,
  });
}

module.exports = { visitorAlert };
