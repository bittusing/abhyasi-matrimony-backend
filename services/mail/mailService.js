/**
 * Email through Amazon SES (v2). The server's IAM role gives the credentials; no keys in .env.
 *   MAIL_FROM      sender, default "Abhyasi Matrimony <info@abhyasimatrimony.com>" (the domain must be verified in SES)
 *   MAIL_REPLY_TO  where replies go, default support@abhyasimatrimony.com
 *   AWS_REGION     SES region, default ap-south-1
 *   MAIL_MODE      "console" only logs the mail (also when IS_PROD is not TRUE, and in tests)
 * send() never throws: a mail that cannot go out is logged and reported as { sent: false }.
 */
const { SESv2Client, SendEmailCommand } = require("@aws-sdk/client-sesv2");

const DEFAULT_FROM = "Abhyasi Matrimony <info@abhyasimatrimony.com>";
const DEFAULT_REPLY_TO = "support@abhyasimatrimony.com";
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

const BRAND = { red: "#C4223C", cream: "#FFF7E0", ink: "#1E2533", muted: "#6B7280", text: "#344054", line: "#E6E8EC" };
const esc = (value) =>
  String(value ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

/**
 * The shared frame of every email: red "Abhyasi Matrimony" header, the body, and a footer with the unsubscribe link.
 * Table layout and inline styles, 600px wide, so it looks the same in Gmail, Outlook and phone mail apps.
 * `bodyHtml` is placed as it is (escape member data with esc()); `title` is escaped.
 */
function layout({ title, bodyHtml, unsubscribeUrl, reason }) {
  const site = (process.env.WEBSITE_URL || "https://abhyasimatrimony.com").replace(/\/$/, "");
  const settings = unsubscribeUrl || `${site}/settings`;
  return `<!DOCTYPE html>
<html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title></head>
<body style="margin:0;padding:0;background:#F4F5F7;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#F4F5F7;"><tr><td align="center" style="padding:24px 12px;">
  <table role="presentation" width="600" cellpadding="0" cellspacing="0" style="width:100%;max-width:600px;background:#ffffff;border-radius:16px;overflow:hidden;">
    <tr><td align="center" style="background:${BRAND.red};padding:18px 24px;">
      <a href="${esc(site)}" style="font:700 22px Georgia,'Times New Roman',serif;color:#ffffff;letter-spacing:0.5px;text-decoration:none;">Abhyasi Matrimony</a>
    </td></tr>
    <tr><td>${bodyHtml}</td></tr>
    <tr><td style="padding:18px 24px 24px;border-top:1px solid ${BRAND.line};">
      <p style="margin:0;font:12px/1.5 Arial,sans-serif;color:${BRAND.muted};text-align:center;">
        ${reason ? `${esc(reason)}<br>` : ""}Don't want these emails? Change your email settings <a href="${esc(settings)}" style="color:${BRAND.red};">here</a>.<br>
        Abhyasi Matrimony &middot; <a href="${esc(site)}" style="color:${BRAND.muted};">abhyasimatrimony.com</a>
      </p>
    </td></tr>
  </table>
</td></tr></table>
</body></html>`;
}

module.exports = { send, layout, esc, BRAND };
