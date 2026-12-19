/**
 * Email through Amazon SES (v2). The server's IAM role gives the credentials; no keys in .env.
 *   MAIL_FROM      sender, default "Abhyasi Matrimony Info <info@abhyasimatrimony.com>" (the domain must be verified in SES)
 *   MAIL_REPLY_TO  where replies go, default abhyasihelpdesk@gmail.com (the support inbox)
 *   AWS_REGION     SES region, default ap-south-1
 *   MAIL_MODE      "console" only logs the mail (also when IS_PROD is not TRUE, and in tests)
 * send() never throws: a mail that cannot go out is logged and reported as { sent: false }.
 */
const { SESv2Client, SendEmailCommand } = require("@aws-sdk/client-sesv2");

const DEFAULT_FROM = "Abhyasi Matrimony Info <info@abhyasimatrimony.com>";
const DEFAULT_REPLY_TO = "abhyasihelpdesk@gmail.com";
let client;

const onlyLog = () => process.env.MAIL_MODE === "console" || process.env.NODE_ENV === "test" || process.env.IS_PROD !== "TRUE";

async function send({ to, subject, html, text }) {
  if (!to || !subject) return { sent: false, reason: "no address" };
  if (onlyLog()) {
    console.log(`[mail] ${to} ${subject}`);
    return { sent: false, reason: "console" };
  }
  try {
    client ||= new SESv2Client({ region: process.env.AWS_REGION || "ap-south-1" });
    const result = await client.send(
      new SendEmailCommand({
        FromEmailAddress: process.env.MAIL_FROM || DEFAULT_FROM,
        ReplyToAddresses: [process.env.MAIL_REPLY_TO || DEFAULT_REPLY_TO],
        Destination: { ToAddresses: [to] },
        Content: {
          Simple: {
            Subject: { Data: subject, Charset: "UTF-8" },
            Body: { ...(html ? { Html: { Data: html, Charset: "UTF-8" } } : {}), ...(text ? { Text: { Data: text, Charset: "UTF-8" } } : {}) },
          },
        },
      })
    );
    return { sent: true, id: result.MessageId };
  } catch (error) {
    console.error(`Mail to ${to} failed:`, error.name, error.message);
    return { sent: false, reason: error.message };
  }
}

/** Colours of the emails, taken from the AM app icon (crimson to pink) and the reference mails. */
const BRAND = {
  red: "#A3124A", // buttons, links, the wordmark (app primary)
  deep: "#5C0112", // dark crimson of the icon
  panel: "#FBE7F0", // light pink panel behind the heading and the cards
  footer: "#F6F7FB",
  ink: "#1A1D2C",
  text: "#3B4252",
  muted: "#6B7280",
  line: "#ECEEF2",
  photoBg: "#909090",
};
const FONT = "Roboto,'Helvetica Neue',Arial,sans-serif";
const esc = (value) =>
  String(value ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const site = () => (process.env.WEBSITE_URL || "https://www.abhyasimatrimony.com").replace(/\/$/, "");
const api = () => (process.env.PUBLIC_API_URL || "https://api.abhyasimatrimony.com").replace(/\/$/, "");
const asset = (name) => `${api()}/static/email/${name}`;
const PLAY_STORE = "https://play.google.com/store/apps/details?id=com.heartfulness.matrimony";

/** The big pill button under the cards. */
const buttonHtml = (href, label) =>
  `<table role="presentation" cellpadding="0" cellspacing="0" align="center"><tr><td align="center" bgcolor="${BRAND.red}" style="border-radius:28px;">
    <a href="${esc(href)}" style="display:inline-block;padding:15px 38px;border-radius:28px;background:${BRAND.red};color:#ffffff;font:700 17px ${FONT};text-decoration:none;">${esc(label)}</a>
  </td></tr></table>`;

/**
 * The frame of every email, laid out like the reference app's mails:
 *   white header: the AM logo and "Abhyasi Matrimony", centred (no name or picture of the receiver);
 *   light pink panel: bold heading, an optional line of text, the profile cards, a big button;
 *   grey footer: app download badge, why this mail came, and the unsubscribe link.
 * Tables and inline styles, 600px, so it looks the same in Gmail, Outlook and phone mail apps.
 * Texts are escaped here; `contentHtml` (the cards) is placed as it is.
 */
function layout({ title, preheader, recipient = {}, heading, intro, contentHtml, bodyHtml, button, footerNote, unsubscribeUrl }) {
  const settings = unsubscribeUrl || `${site()}/settings`;
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="x-apple-disable-message-reformatting"><title>${esc(title)}</title></head>
<body style="margin:0;padding:0;background:#ffffff;">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;">${esc(preheader || heading || title)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#ffffff;"><tr><td align="center" style="padding:8px 0 24px;">
  <table role="presentation" width="600" cellpadding="0" cellspacing="0" style="width:100%;max-width:600px;">
    <tr><td style="padding:22px 24px 22px;">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
        <td align="center" valign="middle">
          <a href="${esc(site())}" style="text-decoration:none;">
            <table role="presentation" cellpadding="0" cellspacing="0" align="center"><tr>
              <td valign="middle"><img src="${asset("logo@2x.png")}" width="34" height="34" alt="AM" style="display:block;width:34px;height:34px;border:0;"></td>
              <td valign="middle" style="padding-left:9px;font:700 19px Georgia,'Times New Roman',serif;color:${BRAND.red};white-space:nowrap;">Abhyasi Matrimony</td>
            </tr></table>
          </a>
        </td>

      </tr></table>
    </td></tr>
    <tr><td style="background:${BRAND.panel};padding:38px 24px 40px;">
      ${heading ? `<h1 style="margin:0 0 ${intro ? 10 : 26}px;font:700 25px/1.3 ${FONT};color:${BRAND.ink};text-align:center;">${esc(heading)}</h1>` : ""}
      ${intro ? `<p style="margin:0 0 24px;font:15px/1.55 ${FONT};color:${BRAND.text};text-align:center;">${esc(intro)}</p>` : ""}
      ${contentHtml || bodyHtml || ""}
      ${button?.href && button?.label ? `<div style="height:30px;line-height:30px;">&nbsp;</div>${buttonHtml(button.href, button.label)}` : ""}
    </td></tr>
    <tr><td style="background:${BRAND.footer};padding:26px 24px 28px;">
      <table role="presentation" cellpadding="0" cellspacing="0" align="center"><tr>
        <td valign="middle" style="padding-right:10px;font:13px ${FONT};color:${BRAND.muted};">Download the mobile app:</td>
        <td valign="middle"><a href="${PLAY_STORE}"><img src="${asset("google-play.png")}" width="100" height="30" alt="Get it on Google Play" style="display:block;width:100px;height:30px;border:0;"></a></td>
      </tr></table>
      <p style="margin:18px 0 0;font:12px/1.6 ${FONT};color:${BRAND.muted};text-align:center;">
        ${footerNote ? `${esc(footerNote)}<br>` : ""}You have received this mail because your e-mail ID is registered with abhyasimatrimony.com.
        This is a system generated e-mail, please don't reply to this message.<br>
        <a href="${esc(settings)}" style="color:${BRAND.muted};text-decoration:underline;">Unsubscribe</a> &nbsp;&middot;&nbsp;
        <a href="${esc(site())}/settings" style="color:${BRAND.muted};text-decoration:underline;">Notification settings</a>
      </p>
    </td></tr>
  </table>
</td></tr></table>
</body></html>`;
}

module.exports = { send, layout, esc, BRAND, FONT, site, api, asset, PLAY_STORE };
