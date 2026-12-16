const settingSchema = require("../schemas/setting.schema");

const DEFAULTS = { supportEmail: "connectinghearts.helpdesk@gmail.com", supportPhone: "+91-9450312512" };
const TTL = 60 * 1000;
let cache = { data: null, expires: 0 };

const publicFields = (doc) => ({
  supportEmail: doc?.supportEmail || DEFAULTS.supportEmail,
  supportPhone: doc?.supportPhone || DEFAULTS.supportPhone,
});

/** Contact details shown on the website and in the app. */
async function getSettings() {
  if (!cache.data || cache.expires < Date.now()) {
    cache = { data: publicFields(await settingSchema.findOne({ key: "site" }).lean()), expires: Date.now() + TTL };
  }
  return cache.data;
}

async function updateSettings(body = {}) {
  const supportEmail = String(body.supportEmail ?? "").trim();
  const supportPhone = String(body.supportPhone ?? "").trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(supportEmail)) throw new Error("Please enter a valid support email.");
  if (!/^\+?[\d\s-]{8,20}$/.test(supportPhone)) throw new Error("Please enter a valid support phone number, for example +91-9876543210.");
  const doc = await settingSchema.findOneAndUpdate({ key: "site" }, { $set: { supportEmail, supportPhone } }, { new: true, upsert: true }).lean();
  cache = { data: publicFields(doc), expires: Date.now() + TTL };
  return cache.data;
}

module.exports = { getSettings, updateSettings, DEFAULTS };
