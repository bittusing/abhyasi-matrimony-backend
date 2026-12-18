/** Match Alert mail: new recommended profiles that fit the member's partner preference. */
const { layout, esc, BRAND } = require("../mailService");
const { cardGrid, cardText, site } = require("./profileCards");

function matchAlert({ name, cards, unsubscribeUrl }) {
  const first = String(name || "").split(" ")[0] || "there";
  const subject = cards.length === 1 ? `${cards[0].name} matches what you are looking for` : `${cards.length} new matches for you`;
  const bodyHtml = `<table role="presentation" width="100%" cellpadding="0" cellspacing="0">
  <tr><td style="background:${BRAND.cream};padding:26px 24px 20px;text-align:center;">
    <p style="margin:0 0 6px;font:15px Arial,sans-serif;color:${BRAND.muted};">Hi ${esc(first)},</p>
    <h1 style="margin:0 0 8px;font:700 23px Arial,sans-serif;color:${BRAND.ink};">Your matches for today</h1>
    <p style="margin:0;font:15px/1.5 Arial,sans-serif;color:${BRAND.text};">These members fit the partner preference you set. Send an interest to the ones you like.</p>
  </td></tr>
  <tr><td style="padding:14px 16px 6px;">${cardGrid(cards)}</td></tr>
  <tr><td align="center" style="padding:10px 24px 24px;">
    <a href="${esc(site())}/matches" style="display:inline-block;padding:13px 28px;border-radius:26px;border:2px solid ${BRAND.red};color:${BRAND.red};font:700 15px Arial,sans-serif;text-decoration:none;">See all matches</a>
  </td></tr>
</table>`;
  const html = layout({ title: subject, bodyHtml, unsubscribeUrl, reason: "You get Match Alert mails because they are on in your notification settings." });
  const text = [`Hi ${first},`, "", "Your matches for today:", "", ...cards.map(cardText).flatMap((t) => [t, ""]), `See all matches: ${site()}/matches`, "", `Unsubscribe: ${unsubscribeUrl}`, "Abhyasi Matrimony"].join("\n");
  return { subject, html, text };
}

module.exports = { matchAlert };
