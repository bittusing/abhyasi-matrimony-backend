/** Match Alert mail: new recommended profiles that fit the partner preference. Texts: emailTemplates "matchAlert". */
const { compose } = require("../emailTemplates");
const { site } = require("../mailService");

/** Returns { subject, html, text }, or null when admins switched this mail off. */
function matchAlert({ recipient, cards, unsubscribeUrl }) {
  const count = cards.length;
  return compose("matchAlert", {
    recipient,
    cards,
    vars: { count, countText: count === 1 ? "1 new match" : `${count} new matches` },
    buttonHref: `${site()}/matches/daily`,
    unsubscribeUrl,
  });
}

module.exports = { matchAlert };
