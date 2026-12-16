const axios = require("axios");

/** Sends a text message to an Indian number through DigiCoders. Throws when it could not be sent. */
const triggerSMS = async (phoneNumber, body) => {
  const digits = phoneNumber.replace(/\D/g, "");
  const mobile = digits.length > 10 && digits.startsWith("91") ? digits.slice(2) : digits;
  // Local development: print the message instead of sending a real SMS.
  if (process.env.SMS_MODE === "console" || (process.env.SMS_CONSOLE_NUMBERS && new RegExp(process.env.SMS_CONSOLE_NUMBERS).test(mobile))) {
    process.stdout.write(`[local-sms] ${phoneNumber}: ${body}\n`);
    return { status: "success" };
  }
  try {
    const { data } = await axios.get(process.env.SMS_API_URL, {
      timeout: 15000,
      params: {
        authkey: process.env.SMS_AUTH_KEY,
        mobiles: `91${mobile}`,
        message: body,
        sender: process.env.SMS_SENDER,
        route: process.env.SMS_ROUTE,
        country: "91",
        DLT_TE_ID: process.env.SMS_DLT_TEMPLATE_ID,
      },
    });
    if (!data) throw new Error("Empty answer from the SMS provider");
    // The provider also answers "200 OK" when it refuses a message (no balance, wrong key or template).
    const refused = typeof data === "object" ? /error|fail/i.test(String(data.type || data.status || "")) : /error|invalid|fail/i.test(String(data));
    if (refused) throw new Error(`Refused by the SMS provider: ${String(data.message || data).slice(0, 150)}`);
    return { status: "success" };
  } catch (error) {
    // Only the message: the full error contains the provider key and the OTP.
    console.error("SMS error:", error.message);
    throw new Error("The SMS could not be sent.");
  }
};

module.exports = { triggerSMS };
