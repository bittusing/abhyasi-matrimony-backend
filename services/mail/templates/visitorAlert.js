/** Visitor Alert mail: members who viewed your profile since the last mail. */
const { layout, esc, BRAND } = require("../mailService");
const { cardGrid, cardText, site } = require("./profileCards");

function visitorAlert({ name, cards, total, unsubscribeUrl }) {
  const first = String(name || "").split(" ")[0] || "there";
  const count = Math.max(total || 0, cards.length);
  const subject = count === 1 ? `${cards[0].name} viewed your profile` : `${count} members viewed your profile`;
  const more = count > cards.length ? `<p style="margin:0 0 6px;font:14px Arial,sans-serif;color:${BRAND.muted};">and ${count - cards.length} more</p>` : "";
  const bodyHtml = `<table role="presentation" width="100%" cellpadding="0" cellspacing="0">
  <tr><td style="background:${BRAND.cream};padding:26px 24px 20px;text-align:center;">
    <p style="margin:0 0 6px;font:15px Arial,sans-serif;color:${BRAND.muted};">Hi ${esc(first)},</p>
    <h1 style="margin:0 0 8px;font:700 23px Arial,sans-serif;color:${BRAND.ink};">${esc(subject)}</h1>
    <p style="margin:0;font:15px/1.5 Arial,sans-serif;color:${BRAND.text};">They may be interested in you. Have a look and send an interest if you like them too.</p>
  </td></tr>
  <tr><td style="padding:14px 16px 6px;">${cardGrid(cards)}</td></tr>
  <tr><td align="center" style="padding:10px 24px 24px;">
    ${more}
    <a href="${esc(site())}/activity" style="display:inline-block;padding:13px 28px;border-radius:26px;border:2px solid ${BRAND.red};color:${BRAND.red};font:700 15px Arial,sans-serif;text-decoration:none;">See all visitors</a>
  </td></tr>
</table>`;
  const html = layout({ title: subject, bodyHtml, unsubscribeUrl, reason: "You get Visitor Alert mails because they are on in your notification settings." });
  const text = [`Hi ${first},`, "", subject, "", ...cards.map(cardText).flatMap((t) => [t, ""]), `See all visitors: ${site()}/activity`, "", `Unsubscribe: ${unsubscribeUrl}`, "Abhyasi Matrimony"].join("\n");
  return { subject, html, text };
}

module.exports = { visitorAlert };
