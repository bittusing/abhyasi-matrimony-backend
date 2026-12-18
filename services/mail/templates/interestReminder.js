/** "<Name> is waiting for your response": the email a member gets when someone reminds them about an interest. */
const { layout, esc, BRAND } = require("../mailService");

/**
 * @param receiverName first name of the member who gets the mail
 * @param sender { name, age, height, place, education, occupation, photoUrl }
 * @param links { accept, profile, settings }
 */
function interestReminder({ receiverName, sender, links }) {
  const first = String(sender.name || "A member").split(" ")[0];
  const subject = `${first} is waiting for your response`;
  const facts = [
    [sender.age ? `${sender.age} yrs` : null, sender.height].filter(Boolean).join(", "),
    sender.place,
    [sender.education, sender.occupation].filter(Boolean).join(", "),
  ].filter(Boolean);
  const photo = sender.photoUrl
    ? `<img src="${esc(sender.photoUrl)}" width="120" height="120" alt="${esc(sender.name)}" style="display:block;width:120px;height:120px;border-radius:60px;object-fit:cover;border:3px solid #ffffff;">`
    : `<div style="width:120px;height:120px;border-radius:60px;background:#F1C886;color:${BRAND.red};font:700 48px/120px Arial,sans-serif;text-align:center;">${esc(first.charAt(0).toUpperCase() || "A")}</div>`;
  const button = (href, label, filled) =>
    `<a href="${esc(href)}" style="display:inline-block;padding:13px 26px;border-radius:26px;font:700 15px Arial,sans-serif;text-decoration:none;border:2px solid ${BRAND.red};${
      filled ? `background:${BRAND.red};color:#ffffff;` : `background:#ffffff;color:${BRAND.red};`
    }">${label}</a>`;

  const bodyHtml = `<table role="presentation" width="100%" cellpadding="0" cellspacing="0">
    <tr><td align="center" style="background:${BRAND.cream};padding:30px 24px 26px;">
      <p style="margin:0 0 6px;font:15px Arial,sans-serif;color:${BRAND.muted};">Hi ${esc(receiverName || "there")},</p>
      <h1 style="margin:0 0 22px;font:700 24px Arial,sans-serif;color:${BRAND.ink};">${esc(first)} is waiting for your response</h1>
      ${photo}
      <p style="margin:14px 0 4px;font:700 20px Arial,sans-serif;color:${BRAND.ink};">${esc(sender.name)}</p>
      ${facts.map((line) => `<p style="margin:2px 0;font:15px Arial,sans-serif;color:${BRAND.text};">${esc(line)}</p>`).join("\n      ")}
    </td></tr>
    <tr><td align="center" style="padding:24px 24px 14px;">
      <p style="margin:0 0 20px;font:15px/1.5 Arial,sans-serif;color:${BRAND.text};">${esc(first)} sent you an interest and is hoping to hear from you.<br>Accept to start chatting, or have a look at the full profile first.</p>
      <table role="presentation" cellpadding="0" cellspacing="0"><tr>
        <td style="padding:0 6px 10px;">${button(links.accept, "Accept Interest", true)}</td>
        <td style="padding:0 6px 10px;">${button(links.profile, "View Profile", false)}</td>
      </tr></table>
    </td></tr>
  </table>`;

  const html = layout({
    title: subject,
    bodyHtml,
    unsubscribeUrl: links.settings,
    reason: "You get this email because a member reminded you about their interest on Abhyasi Matrimony.",
  });
  const text = [
    `Hi ${receiverName || "there"},`,
    "",
    `${first} is waiting for your response.`,
    "",
    sender.name,
    ...facts,
    "",
    `Accept interest: ${links.accept}`,
    `View profile: ${links.profile}`,
    "",
    `Don't want these emails? Change your email settings: ${links.settings}`,
    "Abhyasi Matrimony",
  ].join("\n");
  return { subject, html, text };
}

module.exports = { interestReminder };
