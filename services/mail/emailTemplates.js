/**
 * The kinds of email members get, and their texts. The professional way: the layout, the profile cards and the
 * links stay in code, so a mail can never break; admins change only the texts (subject, heading, line under it,
 * button, footer note) and can switch a kind of mail off. Defaults live here; an admin's change is stored in
 * the emailtemplates collection and "reset" deletes it.
 *
 * Texts may use {{variables}} (listed per kind in `variables`); unknown ones become empty.
 */
const EmailTemplate = require("../../schemas/emailTemplate.schema");
const mail = require("./mailService");
const { cardsHtml, cardText } = require("./templates/profileCards");

const FIELDS = ["subject", "heading", "intro", "buttonText", "footerNote"];
const LIMITS = { subject: 150, heading: 120, intro: 600, buttonText: 40, footerNote: 300 };
const REQUIRED = ["subject", "heading", "buttonText"];
const CACHE_MS = 60 * 1000;

const COMMON_VARS = { firstName: "First name of the member who gets the mail" };
const SENDER_VARS = { ...COMMON_VARS, senderName: "Name of the other member, as members see it (e.g. P Sharma)" };

const DEFAULTS = {
  visitorAlert: {
    name: "Profile visitors",
    description: "Daily (or on days the member did not log in): members who viewed their profile.",
    subject: "{{countText}} visited your profile",
    heading: "{{countText}} visited your profile",
    intro: "",
    buttonText: "View All Profile Visitors",
    footerNote: "You get Visitor Alert mails because they are on in your notification settings.",
    variables: { ...COMMON_VARS, count: "How many members visited (e.g. 3)", countText: '"1 member" or "3 members"' },
  },
  matchAlert: {
    name: "Match alert",
    description: "Daily or 3 times a week: new profiles that fit the member's partner preference.",
    subject: "{{countText}} for you, {{firstName}}",
    heading: "{{countText}} for you",
    intro: "These members fit the partner preference you set. Send an interest to the ones you like.",
    buttonText: "View All Matches",
    footerNote: "You get Match Alert mails because they are on in your notification settings.",
    variables: { ...COMMON_VARS, count: "How many profiles are in the mail (e.g. 6)", countText: '"1 new match" or "6 new matches"' },
  },
  interestReceived: {
    name: "Interest received",
    description: "When a member sends an interest (not for interests kept under Filtered).",
    subject: "{{senderName}} has sent you an interest",
    heading: "{{senderName}} has sent you an interest",
    intro: "Accept the interest to start a conversation.",
    buttonText: "Accept Interest",
    footerNote: "You get Contact Alert mails because they are on in your notification settings.",
    variables: SENDER_VARS,
  },
  interestAccepted: {
    name: "Interest accepted",
    description: "When the other member accepts the member's interest.",
    subject: "{{senderName}} accepted your interest",
    heading: "{{senderName}} accepted your interest",
    intro: "You can now chat with each other. Say hello!",
    buttonText: "Start Chatting",
    footerNote: "You get Contact Alert mails because they are on in your notification settings.",
    variables: SENDER_VARS,
  },
  interestReminder: {
    name: "Interest reminder",
    description: "When a member reminds the other member about an interest that is still waiting.",
    subject: "{{senderName}} is waiting for your response",
    heading: "{{senderName}} is waiting for your response",
    intro: "{{senderName}} sent you an interest and is hoping to hear from you.",
    buttonText: "Accept Interest",
    footerNote: "You get Contact Alert mails because they are on in your notification settings.",
    variables: SENDER_VARS,
  },
};
const KEYS = Object.keys(DEFAULTS);

const fail = (message, status = 400) => Object.assign(new Error(message), { status });
const pick = (doc) => Object.fromEntries(FIELDS.filter((f) => doc?.[f] !== undefined && doc?.[f] !== null).map((f) => [f, doc[f]]));

let cache = { at: 0, byKey: new Map() };
async function overrides() {
  if (Date.now() - cache.at < CACHE_MS) return cache.byKey;
  const docs = await EmailTemplate.find({ key: { $in: KEYS } }).lean();
  cache = { at: Date.now(), byKey: new Map(docs.map((d) => [d.key, d])) };
  return cache.byKey;
}
const clearCache = () => (cache = { at: 0, byKey: new Map() });

/** The texts in use for one kind of mail: the default, with the admin's changes on top. */
async function getTemplate(key) {
  if (!DEFAULTS[key]) throw fail("Unknown email type.", 404);
  const saved = (await overrides()).get(key);
  return { key, ...pickDefaults(key), ...pick(saved), enabled: saved?.enabled !== false };
}
const pickDefaults = (key) => Object.fromEntries(FIELDS.map((f) => [f, DEFAULTS[key][f]]));

const fill = (text, vars) => String(text || "").replace(/\{\{\s*(\w+)\s*\}\}/g, (_, name) => (vars[name] ?? "") + "");

/**
 * Builds one mail. `cards` are mail cards (templates/profileCards mailCard); `vars` fill the texts;
 * `buttonHref` is where the big button goes. `edits` (admin preview) replace texts before they are saved.
 * Returns null when this kind of mail is switched off.
 */
async function compose(key, { recipient = {}, cards = [], vars = {}, buttonHref, unsubscribeUrl, edits } = {}) {
  const t = { ...(await getTemplate(key)), ...(edits ? pick(edits) : {}) };
  if (!edits && !t.enabled) return null;
  const all = { firstName: recipient.firstName || "there", ...vars };
  const [subject, heading, intro, buttonText, footerNote] = FIELDS.map((f) => fill(t[f], all).trim());
  const html = mail.layout({
    title: subject,
    preheader: intro || heading,
    recipient,
    heading,
    intro,
    contentHtml: cardsHtml(cards, recipient),
    button: { href: buttonHref, label: buttonText },
    footerNote,
    unsubscribeUrl,
  });
  const text = [
    `Hi ${all.firstName},`,
    "",
    heading,
    intro,
    "",
    ...cards.map(cardText).flatMap((c) => [c, ""]),
    `${buttonText}: ${buttonHref}`,
    "",
    footerNote,
    "You have received this mail because your e-mail ID is registered with abhyasimatrimony.com.",
    `Unsubscribe: ${unsubscribeUrl || `${mail.site()}/settings`}`,
    "Abhyasi Matrimony",
  ]
    .filter((line, i, lines) => line !== "" || lines[i - 1] !== "")
    .join("\n");
  return { subject, html, text };
}

/* ---------- Admin panel ---------- */

/** Sample data for previews and test mails (no real member). */
function sample(key) {
  const s = mail.site();
  const card = (name, age, female, line1, line2, line3) => ({ id: "sample", name, age, female, line1, line2, line3, photoUrl: null, profileUrl: `${s}/matches` });
  const cards = [
    card("P Sharma", 27, true, "5' 4\" · Lucknow", "Brahmin", "Software Professional · Rs. 10 - 15 Lakh"),
    card("A Verma", 29, false, "5' 10\" · Pune", "Kayastha", "Doctor · Rs. 15 - 20 Lakh"),
  ];
  const vars = {
    visitorAlert: { count: 2, countText: "2 members" },
    matchAlert: { count: 2, countText: "2 new matches" },
  }[key] || { senderName: "P Sharma" };
  const one = ["interestReceived", "interestAccepted", "interestReminder"].includes(key);
  return { recipient: { firstName: "Abhilekh", gender: "M" }, cards: one ? cards.slice(0, 1) : cards, vars, buttonHref: `${s}/activity` };
}

function parseEdits(body = {}, { partial = true } = {}) {
  const out = {};
  for (const f of FIELDS) {
    if (body[f] === undefined) continue;
    if (typeof body[f] !== "string") throw fail(`${f} must be text.`);
    const value = body[f].trim();
    if (value.length > LIMITS[f]) throw fail(`${f} can be at most ${LIMITS[f]} characters.`);
    if (!value && REQUIRED.includes(f)) throw fail(`${f} cannot be empty.`);
    out[f] = value;
  }
  if (body.enabled !== undefined) {
    if (typeof body.enabled !== "boolean") throw fail("enabled must be true or false.");
    out.enabled = body.enabled;
  }
  if (!partial && !Object.keys(out).length) throw fail("Nothing to save.");
  return out;
}

const describe = async (key) => {
  const saved = (await overrides()).get(key);
  return {
    key,
    name: DEFAULTS[key].name,
    description: DEFAULTS[key].description,
    variables: DEFAULTS[key].variables,
    defaults: pickDefaults(key),
    current: await getTemplate(key),
    customized: Boolean(saved && Object.keys(pick(saved)).length),
    enabled: saved?.enabled !== false,
    updatedAt: saved?.updatedAt || null,
  };
};

async function adminList() {
  return { templates: await Promise.all(KEYS.map(describe)), limits: LIMITS };
}

async function adminUpdate(key, body, adminId) {
  if (!DEFAULTS[key]) throw fail("Unknown email type.", 404);
  const edits = parseEdits(body, { partial: false });
  await EmailTemplate.updateOne({ key }, { $set: { ...edits, updatedBy: adminId || null } }, { upsert: true });
  clearCache();
  return describe(key);
}

async function adminReset(key) {
  if (!DEFAULTS[key]) throw fail("Unknown email type.", 404);
  await EmailTemplate.deleteOne({ key });
  clearCache();
  return describe(key);
}

/** The mail as it would look with these (unsaved) edits, filled with sample data. */
async function adminPreview(key, body) {
  if (!DEFAULTS[key]) throw fail("Unknown email type.", 404);
  const { subject, html } = await compose(key, { ...sample(key), edits: parseEdits(body) });
  return { subject, html };
}

const tests = new Map(); // admin id -> times of recent test mails
async function adminTest(key, body = {}, adminId) {
  if (!DEFAULTS[key]) throw fail("Unknown email type.", 404);
  const email = String(body.email || "").trim();
  if (!/^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(email) || email.length > 120) throw fail("Please enter a valid email address.");
  const now = Date.now();
  const recent = (tests.get(String(adminId)) || []).filter((t) => now - t < 60 * 1000);
  if (recent.length >= 5) throw fail("Please wait a minute before sending more test mails.", 429);
  tests.set(String(adminId), [...recent, now]);
  const { subject, html, text } = await compose(key, { ...sample(key), edits: parseEdits(body) });
  const result = await mail.send({ to: email, subject: `[Test] ${subject}`, html, text });
  return { message: result.sent ? `Test mail sent to ${email}.` : `Test mail made (not sent here: ${result.reason}).`, sent: result.sent };
}

module.exports = { KEYS, DEFAULTS, getTemplate, compose, adminList, adminUpdate, adminReset, adminPreview, adminTest, clearCache };
