/**
 * Prompts: short answers to fixed questions ("A perfect weekend for me is…") shown on the profile.
 * Up to 3 per member, stored on the lifestyle document as [{ q, a }].
 * Answers may not carry contact details: members exchange those through the app's contact rules.
 */
const lifestyleSchema = require("../../schemas/lifestyle.schema");

const QUESTIONS = [
  { key: "perfect_weekend", text: "A perfect weekend for me is…" },
  { key: "perfect_partner", text: "My idea of a perfect partner…" },
  { key: "people_get_wrong", text: "Something people get wrong about me…" },
  { key: "spiritual_practice", text: "My favourite spiritual practice…" },
  { key: "way_to_heart", text: "The way to my heart is…" },
  { key: "known_for", text: "I'm known among friends for…" },
  { key: "cause_i_care", text: "A cause I care about…" },
  { key: "treasured_memory", text: "My most treasured memory…" },
  { key: "two_truths", text: "Two truths and a lie…" },
  { key: "know_its_right", text: "I'll know it's right when…" },
  { key: "comfort_food", text: "My go-to comfort food…" },
  { key: "best_trip", text: "Best trip I've taken…" },
  { key: "learning", text: "Something I'm learning…" },
  { key: "family_describes", text: "My family would describe me as…" },
  { key: "green_flag", text: "A green flag I look for…" },
];
const TEXT_OF = Object.fromEntries(QUESTIONS.map((q) => [q.key, q.text]));
const MAX_PROMPTS = 3;

const fail = (message) => Object.assign(new Error(message), { status: 400 });

// Phone numbers (10+ digits, single spaces/dashes allowed), e-mail addresses and links.
const CONTACT = [
  /(?:\d[\s\-().]?){10,}/,
  /[^\s@]+@[^\s@]+\.[a-z]{2,}/i,
  /(?:https?:\/\/|www\.)\S+/i,
  /\b[a-z0-9-]+\.(?:com|in|net|org|me|io|co)\b/i,
];

/** Checks the answers sent by the app and returns them cleaned: [{ q, a }]. */
function parsePrompts(body) {
  const list = body?.prompts;
  if (!Array.isArray(list)) throw fail("Send the prompts as a list.");
  if (list.length > MAX_PROMPTS) throw fail(`You can add up to ${MAX_PROMPTS} prompts.`);
  const seen = new Set();
  return list.map((item) => {
    const q = String(item?.q ?? "");
    if (!TEXT_OF[q]) throw fail("Please pick a question from the list.");
    if (seen.has(q)) throw fail("Each question can be used once.");
    seen.add(q);
    const a = String(item?.a ?? "").replace(/\s+/g, " ").trim();
    if (a.length < 2 || a.length > 200) throw fail("Each answer must be 2 to 200 characters.");
    if (CONTACT.some((re) => re.test(a))) throw fail("Please don't share contact details in prompts");
    return { q, a };
  });
}

/** Saved prompts with their question text, for the app and other members. */
const withText = (prompts) =>
  (prompts || []).filter((p) => TEXT_OF[p?.q] && p?.a).map((p) => ({ q: p.q, question: TEXT_OF[p.q], a: p.a }));

async function getPrompts(userId) {
  const doc = await lifestyleSchema.findOne({ clientID: userId }).select("prompts").lean();
  return { questions: QUESTIONS, max: MAX_PROMPTS, prompts: withText(doc?.prompts) };
}

async function savePrompts(userId, body) {
  const prompts = parsePrompts(body);
  await lifestyleSchema.updateOne({ clientID: userId }, { $set: { prompts } }, { upsert: true });
  return { prompts: withText(prompts) };
}

module.exports = { QUESTIONS, MAX_PROMPTS, parsePrompts, withText, getPrompts, savePrompts };
