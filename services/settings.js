const settingSchema = require("../schemas/setting.schema");

const DEFAULTS = { supportEmail: "abhyasihelpdesk@gmail.com", supportPhone: "+91-7348447815" };
const TTL = 60 * 1000;
let cache = { data: null, expires: 0 };

const publicFields = (doc) => ({
  supportEmail: doc?.supportEmail || DEFAULTS.supportEmail,
  supportPhone: doc?.supportPhone || DEFAULTS.supportPhone,
  // Partner preference by caste. On unless an admin turned it off; the saved castes are kept either way.
  castePreference: doc?.castePreference !== false,
});

/** Contact details and switches read by the website and the app. */
async function getSettings() {
  if (!cache.data || cache.expires < Date.now()) {
    cache = { data: publicFields(await settingSchema.findOne({ key: "site" }).lean()), expires: Date.now() + TTL };
  }
  return cache.data;
}

/**
 * Saves what the admin sent. The contact details go together; `castePreference` (true or false) can also
 * be sent alone, to switch partner preference by caste on or off.
 */
async function updateSettings(body = {}) {
  const set = {};
  const has = (name) => body[name] !== undefined;
  if (has("castePreference")) {
    const value = { true: true, false: false }[String(body.castePreference)];
    if (value === undefined) throw new Error("castePreference must be true or false.");
    set.castePreference = value;
  }
  if (has("supportEmail") || has("supportPhone") || !has("castePreference")) {
    const supportEmail = String(body.supportEmail ?? "").trim();
    const supportPhone = String(body.supportPhone ?? "").trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(supportEmail)) throw new Error("Please enter a valid support email.");
    if (!/^\+?[\d\s-]{8,20}$/.test(supportPhone)) throw new Error("Please enter a valid support phone number, for example +91-9876543210.");
    Object.assign(set, { supportEmail, supportPhone });
  }
  const doc = await settingSchema.findOneAndUpdate({ key: "site" }, { $set: set }, { new: true, upsert: true }).lean();
  cache = { data: publicFields(doc), expires: Date.now() + TTL };
  return cache.data;
}

/** Whether members may ask for a caste in their partner preference. */
const castePreferenceOn = async () => (await getSettings()).castePreference;

module.exports = { getSettings, updateSettings, castePreferenceOn, DEFAULTS };
