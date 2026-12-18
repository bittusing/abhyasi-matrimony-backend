const fs = require("fs");
const path = require("path");
const LegalPage = require("../schemas/legalPage.schema");
const { getSettings } = require("./settings");

/** The pages, with the text they start with (the policies of the website before they could be edited). */
const PAGES = {
  privacy: { title: "Privacy Policy", file: "privacy.md" },
  terms: { title: "Terms & Conditions", file: "terms.md" },
};
const LIMITS = { title: 120, content: 100000 };
const VARIABLES = {
  supportEmail: "The support email from Settings",
  supportPhone: "The support phone from Settings",
};

const fail = (message, status = 400) => Object.assign(new Error(message), { status });
const defaults = Object.fromEntries(
  Object.entries(PAGES).map(([key, page]) => [key, { title: page.title, content: fs.readFileSync(path.join(__dirname, "legal", page.file), "utf8") }])
);
const pageOf = (key) => {
  if (!PAGES[key]) throw fail("Unknown page.", 404);
  return key;
};

/** Puts the current support contact where the text says {{supportEmail}} or {{supportPhone}}. */
const fill = (text, settings) => text.replace(/\{\{\s*(supportEmail|supportPhone)\s*\}\}/g, (_, name) => settings[name] || "");

const describe = (key, saved) => ({
  key,
  title: saved?.title || defaults[key].title,
  content: saved?.content ?? defaults[key].content,
  customized: Boolean(saved),
  updatedAt: saved?.updatedAt || null,
});

/** For the website and the app: the page with the support contact filled in. */
async function getPublic(key) {
  pageOf(key);
  const [saved, settings] = await Promise.all([LegalPage.findOne({ key }).lean(), getSettings()]);
  const page = describe(key, saved);
  return { key, title: page.title, content: fill(page.content, settings), updatedAt: page.updatedAt };
}

/** For the admin panel: the text as written, with {{…}} left in, and the default to go back to. */
async function adminList() {
  const saved = await LegalPage.find().lean();
  return {
    pages: Object.keys(PAGES).map((key) => ({ ...describe(key, saved.find((page) => page.key === key)), defaults: defaults[key] })),
    limits: LIMITS,
    variables: VARIABLES,
  };
}

async function adminSave(key, body = {}, adminId) {
  pageOf(key);
  const title = String(body.title ?? "").trim();
  const content = String(body.content ?? "").replace(/\r\n/g, "\n").trim();
  if (!title) throw fail("The title cannot be empty.");
  if (title.length > LIMITS.title) throw fail(`The title can have at most ${LIMITS.title} characters.`);
  if (content.length < 20) throw fail("The page needs some text.");
  if (content.length > LIMITS.content) throw fail(`The page can have at most ${LIMITS.content.toLocaleString("en-IN")} characters.`);
  const saved = await LegalPage.findOneAndUpdate({ key }, { $set: { title, content: `${content}\n`, updatedBy: adminId } }, { new: true, upsert: true }).lean();
  return describe(key, saved);
}

async function adminReset(key) {
  pageOf(key);
  await LegalPage.deleteOne({ key });
  return describe(key, null);
}

/** What the page will look like with the current support contact, before it is saved. */
async function adminPreview(body = {}) {
  return { content: fill(String(body.content ?? ""), await getSettings()) };
}

module.exports = { PAGES, getPublic, adminList, adminSave, adminReset, adminPreview };
