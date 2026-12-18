/**
 * The profile card of the emails, like the reference app's: photo on the left (a grey silhouette when there is
 * none), and on the right "Name, Age", "5' 2" · City", caste, "Occupation · Income" and a "View Profile →" link.
 * Cards are stacked one under the other so they read well on phones.
 */
const { esc, BRAND, FONT, site, api, asset } = require("../mailService");
const { primaryPhotoId, emailPhotoId, openPhotos } = require("../../../helper_functions/photoAccess");

const YEAR = 365.25 * 24 * 60 * 60 * 1000;

/**
 * Turns a member card (helper_functions/getUsers getCards, already filtered for the receiver's eyes) into
 * what the mail shows. A photo the receiver may not see is simply not on the card, so no photo shows.
 */
function mailCard(card) {
  const id = String(card.clientID || card._id || "");
  const age = card.dob ? Math.floor((Date.now() - new Date(card.dob)) / YEAR) : null;
  const height = card.height ? `${Math.floor(card.height / 12)}' ${card.height % 12}"` : null;
  const photoId = primaryPhotoId(card.profilePic || []);
  const labels = card.labels || {};
  return {
    id,
    name: card.displayName || "Member",
    age,
    female: card.gender === "F",
    line1: [height, labels.city || labels.state].filter(Boolean).join(" · "),
    line2: labels.caste || "",
    line3: [labels.occupation, labels.income].filter(Boolean).join(" · "),
    photoUrl: photoId ? `${api()}/api/profile/file/${id}/${encodeURIComponent(emailPhotoId(id, photoId))}?w=400` : null,
    profileUrl: `${site()}/profile/${id}`,
  };
}

function cardHtml(c) {
  const photo = c.photoUrl || asset(c.female ? "silhouette-f.png" : "silhouette-m.png");
  // (cardsHtml decides `female` from the receiver: a man is shown women's outlines, a woman men's.)
  const lines = [c.line1, c.line2, c.line3]
    .filter(Boolean)
    .map((line) => `<p style="margin:0 0 5px;font:15px/1.4 ${FONT};color:${BRAND.text};">${esc(line)}</p>`)
    .join("");
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#ffffff;border-radius:14px;border-collapse:separate;">
  <tr>
    <td width="40%" valign="top" style="width:40%;background:${BRAND.photoBg};border-radius:14px 0 0 14px;line-height:0;font-size:0;">
      <a href="${esc(c.profileUrl)}"><img src="${esc(photo)}" width="216" height="210" alt="${esc(c.name)}" style="display:block;width:100%;max-width:216px;height:210px;object-fit:cover;border:0;border-radius:14px 0 0 14px;"></a>
    </td>
    <td width="60%" valign="middle" style="width:60%;padding:18px 18px 18px 22px;">
      <p style="margin:0 0 12px;font:700 19px/1.3 ${FONT};color:${BRAND.ink};">${esc(c.name)}${c.age ? `, ${c.age}` : ""}</p>
      ${lines}
      <a href="${esc(c.profileUrl)}" style="display:inline-block;margin-top:12px;font:700 15px ${FONT};color:${BRAND.red};text-decoration:none;">View Profile &rarr;</a>
    </td>
  </tr>
</table>`;
}

/** Cards one under the other, with space between them. */
const cardsHtml = (cards, recipient = {}) =>
  cards
    .map((c) => (recipient.gender === "M" || recipient.gender === "F" ? { ...c, female: recipient.gender === "M" } : c))
    .map((c, i) => `${i ? '<div style="height:16px;line-height:16px;">&nbsp;</div>' : ""}${cardHtml(c)}`).join("\n");

const cardText = (c) =>
  [`${c.name}${c.age ? `, ${c.age}` : ""}`, c.line1, c.line2, c.line3, `View profile: ${c.profileUrl}`].filter(Boolean).join("\n");

/**
 * The member who gets the mail, for the header: first name and their own main photo (a member always sees
 * their own photos). `user` needs _id, name, profilePic and photoPrivacy.
 */
function recipientOf(user) {
  const id = String(user?._id || "");
  const photoId = primaryPhotoId(openPhotos(user || {}));
  return {
    firstName: String(user?.name || "").trim().split(/\s+/)[0] || "",
    gender: user?.gender || "",
    avatarUrl: id && photoId ? `${api()}/api/profile/file/${id}/${encodeURIComponent(emailPhotoId(id, photoId))}?w=96` : null,
  };
}

module.exports = { mailCard, cardHtml, cardsHtml, cardText, recipientOf, site };
