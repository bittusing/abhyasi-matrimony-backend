/**
 * The profile cards shown in Match Alert and Visitor Alert mails: photo, name, age, height, city, work,
 * and a "View Profile" button. Two cards per row on wide screens.
 */
const { esc, BRAND } = require("../mailService");

const site = () => (process.env.WEBSITE_URL || "https://abhyasimatrimony.com").replace(/\/$/, "");
const api = () => (process.env.PUBLIC_API_URL || "https://api.abhyasimatrimony.com").replace(/\/$/, "");

/** Turns a member card (helper_functions/getUsers getCards) into what the mail shows. */
function mailCard(card, photoId) {
  const id = String(card.clientID || card._id || "");
  const age = card.dob ? Math.floor((Date.now() - new Date(card.dob)) / (365.25 * 24 * 60 * 60 * 1000)) : null;
  const height = card.height ? `${Math.floor(card.height / 12)}' ${card.height % 12}"` : null;
  return {
    id,
    name: card.displayName || "Member",
    line1: [age ? `${age} yrs` : null, height].filter(Boolean).join(", "),
    line2: [card.labels?.city, card.labels?.state].filter(Boolean).join(", "),
    line3: card.labels?.occupation || card.labels?.qualification || "",
    photoUrl: photoId ? `${api()}/api/profile/file/${id}/${encodeURIComponent(photoId)}?w=300` : null,
    profileUrl: `${site()}/profile/${id}`,
  };
}

function cardHtml(c) {
  const initial = esc(String(c.name).charAt(0).toUpperCase() || "A");
  const photo = c.photoUrl
    ? `<img src="${esc(c.photoUrl)}" width="240" height="240" alt="${esc(c.name)}" style="display:block;width:100%;max-width:240px;height:240px;object-fit:cover;border-radius:12px 12px 0 0;">`
    : `<div style="width:100%;height:240px;border-radius:12px 12px 0 0;background:#F1C886;color:${BRAND.red};font:700 72px/240px Arial,sans-serif;text-align:center;">${initial}</div>`;
  const lines = [c.line1, c.line2, c.line3]
    .filter(Boolean)
    .map((line) => `<p style="margin:2px 0;font:13px/1.4 Arial,sans-serif;color:${BRAND.text};">${esc(line)}</p>`)
    .join("");
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border:1px solid ${BRAND.line};border-radius:12px;background:#ffffff;">
  <tr><td>${photo}</td></tr>
  <tr><td style="padding:12px 14px 14px;">
    <p style="margin:0 0 4px;font:700 16px Arial,sans-serif;color:${BRAND.ink};">${esc(c.name)}</p>
    ${lines}
    <a href="${esc(c.profileUrl)}" style="display:inline-block;margin-top:10px;padding:9px 18px;border-radius:20px;background:${BRAND.red};color:#ffffff;font:700 13px Arial,sans-serif;text-decoration:none;">View Profile</a>
  </td></tr>
</table>`;
}

/** Cards two by two. */
function cardGrid(cards) {
  const rows = [];
  for (let i = 0; i < cards.length; i += 2) {
    const pair = cards.slice(i, i + 2);
    rows.push(
      `<tr>${pair.map((c) => `<td width="50%" valign="top" style="padding:8px;">${cardHtml(c)}</td>`).join("")}${pair.length === 1 ? '<td width="50%" style="padding:8px;"></td>' : ""}</tr>`
    );
  }
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0">${rows.join("")}</table>`;
}

const cardText = (c) => [c.name, c.line1, c.line2, c.line3, `View profile: ${c.profileUrl}`].filter(Boolean).join("\n");

module.exports = { mailCard, cardGrid, cardText, site };
