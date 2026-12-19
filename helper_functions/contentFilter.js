/**
 * Content filter for what members write (chat messages, About me, About family, prompt answers, ...).
 * Conservative on purpose: only clearly abusive words, matched as whole words, case-insensitive, also
 * with simple look-alike characters (@ or 4 for a, 3 for e, 1 or ! for i, 0 for o, $ or 5 for s, 7 for t)
 * and stretched letters ("fuuuck"). Ordinary words that merely contain one of them (Scunthorpe, Shital,
 * Dickens, Gandhinagar, chutney) are left alone.
 *
 * To add or remove a word, edit BANNED_WORDS below: one entry per spelling, lower case.
 * Latin-letter entries may also take a common English ending (s, es, ed, er, ers, ing).
 */

const BANNED_WORDS = [
  // English
  "fuck", "fck", "motherfucker", "fucker", "fucking", "fuckin", "bitch", "bastard", "cunt", "whore", "slut", "asshole", "arsehole",
  "dickhead", "pussy", "cocksucker", "nigger", "nigga", "faggot", "retard", "shit", "bullshit",
  // Hindi / Hinglish in Latin letters
  "madarchod", "maderchod", "madarchot", "behenchod", "bhenchod", "bahenchod", "benchod", "bhencho", "behnchod",
  "bhosdike", "bhosdiwala", "bhosdiwale", "bhosda", "bhosdi", "bhosadike", "bsdk", "mkc",
  "chutiya", "chutiye", "chutia", "chootiya", "chootiye", "chutiyapa",
  "gandu", "gaandu", "gaand", "lund", "lauda", "laude", "lavda", "lavde", "lawda", "lawde", "lodu",
  "randi", "raand", "randibaaz", "chinal", "chhinal", "harami", "haramkhor", "haramzada", "haramzade", "haramzadi",
  "bhadwa", "bhadwe", "bhadva", "bhadve", "jhaant", "jhant", "jhaatu", "jhatu", "chodu",
  // Hindi in Devanagari
  "मादरचोद", "बहनचोद", "बहनचोद", "भेनचोद", "भोसड़ीके", "भोसडीके", "भोसड़ी", "चूतिया", "चुतिया", "गांडू", "गाँडू", "गांड",
  "लौड़ा", "लौडा", "लंड", "रंडी", "हरामी", "हरामखोर", "हरामज़ादा", "हरामजादा", "भड़वा", "भडवा", "छिनाल",
];

const LOOK_ALIKES = { a: "a@4", e: "e3", i: "i1!", o: "o0", s: "s$5", t: "t7", l: "l1" };
const ENDINGS = "(?:e?s|e?d|ers?|ing)?";
const escapeClass = (chars) => chars.replace(/[\]\\^-]/g, "\\$&");
const escapeText = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const patternOf = (word) => {
  if (!/^[a-z]+$/.test(word)) return escapeText(word);
  return [...word].map((c) => `[${escapeClass(LOOK_ALIKES[c] || c)}]+`).join("") + ENDINGS;
};

// Longest first, so that "motherfucker" wins over "fucker".
const ALTERNATIVES = [...new Set(BANNED_WORDS.map((w) => w.toLowerCase().trim()).filter(Boolean))]
  .sort((a, b) => b.length - a.length)
  .map(patternOf)
  .join("|");
// Not inside a word: no letter, accent mark or digit right before or after.
const SOURCE = `(?<![\\p{L}\\p{M}\\p{N}])(?:${ALTERNATIVES})(?![\\p{L}\\p{M}\\p{N}])`;
const FIND_ALL = new RegExp(SOURCE, "giu");
const FIND_ONE = new RegExp(SOURCE, "iu");

/** The text with every banned word replaced by asterisks of the same length. Other values come back as they are. */
function maskText(text) {
  if (typeof text !== "string" || !text) return text;
  return text.replace(FIND_ALL, (match) => "*".repeat([...match].length));
}

/** Does the text contain a banned word? */
const hasBlocked = (text) => typeof text === "string" && FIND_ONE.test(text);

/** Masks a stored value: a string, a list of strings, or a list of prompts ({ q, a }). */
function cleanValue(value) {
  if (typeof value === "string") return maskText(value);
  if (Array.isArray(value)) {
    return value.map((item) => {
      if (typeof item === "string") return maskText(item);
      if (item && typeof item === "object" && typeof item.a === "string") {
        const plain = typeof item.toObject === "function" ? item.toObject() : item;
        return { ...plain, a: maskText(item.a) };
      }
      return item;
    });
  }
  return value;
}

/**
 * A mongoose plugin: masks these fields whenever they are saved, through save() and through
 * updateOne / updateMany / findOneAndUpdate (plain fields, $set, $setOnInsert, dotted or nested paths).
 * Used by the schemas of the member-written texts, so every place that saves them is covered.
 */
const filterFields = (paths) => (schema) => {
  const cleanUpdate = (update) => {
    if (!update || typeof update !== "object" || Array.isArray(update)) return;
    for (const container of [update, update.$set, update.$setOnInsert]) {
      if (!container || typeof container !== "object") continue;
      for (const path of paths) {
        if (container[path] !== undefined) container[path] = cleanValue(container[path]);
        const [head, ...rest] = path.split(".");
        if (rest.length && container[head] && typeof container[head] === "object") {
          let parent = container[head];
          for (const key of rest.slice(0, -1)) parent = parent?.[key];
          const last = rest[rest.length - 1];
          if (parent && typeof parent === "object" && parent[last] !== undefined) parent[last] = cleanValue(parent[last]);
        }
      }
    }
  };
  schema.pre(["updateOne", "updateMany", "findOneAndUpdate"], function () {
    cleanUpdate(this.getUpdate());
  });
  schema.pre("save", function () {
    for (const path of paths) {
      if (!this.isModified(path)) continue;
      const value = this.get(path);
      const cleaned = cleanValue(value && typeof value.toObject === "function" ? value.toObject() : value);
      if (JSON.stringify(cleaned) !== JSON.stringify(value)) this.set(path, cleaned);
    }
  });
};

module.exports = { BANNED_WORDS, maskText, hasBlocked, filterFields };
