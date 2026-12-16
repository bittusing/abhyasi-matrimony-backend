const sgMail = require("@sendgrid/mail");

/** Sends a plain text e-mail through SendGrid. Throws when it could not be sent. */
const sendEmail = async (to, text, subject = "Welcome to Abhyasi Matrimony!") => {
  // Local development: print the message instead of sending a real e-mail.
  if (process.env.SMS_MODE === "console") {
    process.stdout.write(`[local-email] ${to}: ${subject}: ${text}\n`);
    return { status: "success", data: "console" };
  }
  if (!process.env.SEND_GRID_API_KEY) throw new Error("E-mail is not set up on this server.");
  sgMail.setApiKey(process.env.SEND_GRID_API_KEY);
  try {
    const data = await sgMail.send({ to, from: process.env.SEND_GRID_VERIFIED_SENDER, subject, text });
    return { status: "success", data };
  } catch (err) {
    console.error("E-mail error:", err?.response?.body?.errors?.[0]?.message || err.message);
    throw new Error("The e-mail could not be sent.");
  }
};

module.exports = { sendEmail };
