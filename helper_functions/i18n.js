/**
 * The language of a request, and drop-down names in that language.
 *
 * - The app sends `Accept-Language: hi` (one bare code) on every request; `?lang=hi` works too. Browsers send lists
 *   such as "hi-IN,hi;q=0.9,en" on their own, so only a bare supported code counts: a Hindi browser on the English
 *   website keeps getting English names.
 * - Codes (values) never change with the language; only names (labels) do. Members always save codes.
 * - Scale lists (income, height, age), castes, places and calling codes keep their names in every language.
 */
const { AsyncLocalStorage } = require("async_hooks");

const LANGUAGES = ["en", "hi", "ta", "te", "kn", "ml"];
const DEFAULT = "en";

// One table of each kind per language (services/i18n/<kind>.<lang>.js); a text missing from a table stays English
const TRANSLATED = LANGUAGES.filter((lang) => lang !== DEFAULT);
const tables = (kind) => Object.fromEntries(TRANSLATED.map((lang) => [lang, require(`../services/i18n/${kind}.${lang}`)]));

// Names by English name, per language
const DICTIONARIES = tables("lookups");
const UNTRANSLATED = new Set(["income", "usdIncome", "height", "age", "casts", "callingCodes", "siblings", "haveChildren"]);

const norm = (text) => String(text ?? "").replace(/[’`]/g, "'").replace(/\s*\/\s*/g, "/").replace(/\s+/g, " ").trim().toLowerCase();
const normalized = Object.fromEntries(
  Object.entries(DICTIONARIES).map(([lang, dict]) => [lang, new Map(Object.entries(dict).map(([english, name]) => [norm(english), name]))])
);

const store = new AsyncLocalStorage();

/** "hi" from "hi", "HI" or "hi-IN"; nothing from a browser's list or an unknown code. */
function languageOf(value) {
  const code = String(value || "").trim().toLowerCase();
  if (!code || code.includes(",") || code.includes(";")) return undefined;
  const base = code.split("-")[0];
  return LANGUAGES.includes(base) ? base : undefined;
}

// API messages members see (`message`, `err`, `error` of an answer), per language
const MESSAGES = tables("messages");

/** A text in one language from a { texts, patterns } table; the English text when there is none. */
function fromTable(table, text) {
  if (!table || typeof text !== "string") return text;
  if (table.texts[text]) return table.texts[text];
  for (const [pattern, replacement] of table.patterns) if (pattern.test(text)) return text.replace(pattern, replacement);
  return text;
}

const messageText = (lang, text) => fromTable(MESSAGES[lang], text);

/**
 * Express middleware: puts the asked language on req.lang (or undefined when none was asked) for this request,
 * and answers with its messages in that language.
 */
function languageMiddleware(req, res, next) {
  const once = languageOf(req.query?.lang);
  const asked = once || languageOf(req.get("Accept-Language"));
  req.lang = asked;
  // ?lang= asks for one answer in another language (e.g. an English biodata): it is not the member's language.
  req.langForOnce = Boolean(once);
  res.vary("Accept-Language"); // a cache must not give one language's answer to another
  if (MESSAGES[asked]) {
    const json = res.json.bind(res);
    res.json = (body) => {
      if (body && typeof body === "object" && !Array.isArray(body)) {
        const named = ["message", "err", "error"].filter((key) => typeof body[key] === "string");
        if (named.length) body = { ...body, ...Object.fromEntries(named.map((key) => [key, messageText(asked, body[key])])) };
      }
      return json(body);
    };
  }
  store.run({ lang: asked || DEFAULT }, next);
}

/** The language of the request being answered; English outside a request. */
const currentLanguage = () => store.getStore()?.lang || DEFAULT;

/** An option's name in one language: the admin's own name, else the dictionary's, else English. */
function nameIn(lang, listKey, option) {
  if (!option || lang === DEFAULT || UNTRANSLATED.has(listKey)) return option?.label;
  return option.labels?.[lang] || normalized[lang]?.get(norm(option.label)) || option.label;
}

/** The dictionary's name only (not the admin's), for showing what the default would be. */
const defaultNameIn = (lang, listKey, label) => (lang === DEFAULT || UNTRANSLATED.has(listKey) ? undefined : normalized[lang]?.get(norm(label)));

/** A copy of a lookup document with every option named in one language; `labels` are left out. */
function localizeLookup(lookup, lang) {
  return Object.fromEntries(
    Object.entries(lookup).map(([key, options]) => [
      key,
      Array.isArray(options) ? options.map((option) => (option && typeof option === "object" && "label" in option ? withoutLabels({ ...option, label: nameIn(lang, key, option) }) : option)) : options,
    ])
  );
}

function withoutLabels(option) {
  delete option.labels;
  return option;
}

// Push notification texts, per language
const PUSH = tables("push");

/** A push notification text in one language; English when there is no such text. */
const pushText = (lang, text) => fromTable(PUSH[lang], text);

// Texts the server builds for the app's screens (filter chips and panel), per language
const UI = tables("ui");

/** A screen text in the language of the request being answered; English when there is none. */
const uiText = (text, lang = currentLanguage()) => fromTable(UI[lang], text);

module.exports = { uiText, pushText, messageText, LANGUAGES, DEFAULT, UNTRANSLATED, languageOf, languageMiddleware, currentLanguage, nameIn, defaultNameIn, localizeLookup, translatable: (key) => !UNTRANSLATED.has(key) };
