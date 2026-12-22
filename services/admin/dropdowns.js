/**
 * Drop-down lists edited from the admin panel: every option list in the lookup document, and countries, states and cities.
 *
 * - The value (code) of an option never changes: members store codes, so a rename shows at once everywhere.
 * - An option still used by a member (details, family, lifestyle or partner preference) cannot be deleted.
 * - Scale lists (income, height, age) are numbers that ranges compare: their names can change, nothing else.
 * - Other lists found in the lookup document (calling codes and such) can get new options and new names; with no
 *   known member field to check, their options are never deleted.
 * - Every change clears the lookup cache, so the website and the app get the new list on their next request.
 */
const mongoose = require("mongoose");
const lookupSchema = require("../../schemas/lookup.schema");
const countrySchema = require("../../schemas/country.schema");
const stateSchema = require("../../schemas/state.schema");
const citySchema = require("../../schemas/city.schema");
const { clearLookups } = require("../../helper_functions/lookups");
const { defaultNameIn, translatable } = require("../../helper_functions/i18n");

// Languages an admin can name options in, besides English
const NAME_LANGUAGES = ["hi", "ta", "te", "kn", "ml"];

const fail = (message, status = 400) => Object.assign(new Error(message), { status });

// Member fields that store a code of each list: [collection, field]
const PERSONAL = "personaldetails";
const FAMILY = "familydetails";
const LIFESTYLE = "lifestyles";
const PREFERENCE = "partnerpreferences";

const GROUPS = ["Places", "Personal", "Education & career", "Family", "Horoscope", "Lifestyle", "Scales", "Other"];

// mirror: a second list in the lookup document with the same options, kept the same when it exists
const LISTS = [
  { key: "countries", title: "Country", group: "Places", place: true, usage: [[PERSONAL, "country"], [PERSONAL, "countryOfBirth"], [FAMILY, "familyBasedOutOf"], [PREFERENCE, "country"]] },
  { key: "states", title: "State", group: "Places", place: true, usage: [[PERSONAL, "state"], [PERSONAL, "stateOfBirth"]] },
  { key: "cities", title: "City", group: "Places", place: true, usage: [[PERSONAL, "city"], [PERSONAL, "cityOfBirth"]] },
  { key: "religion", title: "Religion", group: "Personal", usage: [[PERSONAL, "religion"], [PREFERENCE, "religion"]] },
  { key: "casts", title: "Caste", group: "Personal", usage: [[PERSONAL, "cast"], [PREFERENCE, "cast"]] },
  { key: "motherTongue", title: "Mother tongue", group: "Personal", usage: [[PERSONAL, "motherTongue"], [PREFERENCE, "motherTongue"], [LIFESTYLE, "languages"]] },
  { key: "languages", title: "Languages spoken", group: "Personal", usage: [[LIFESTYLE, "languages"]] },
  { key: "maritalStatus", title: "Marital status", group: "Personal", usage: [[PERSONAL, "maritalStatus"], [PREFERENCE, "maritalStatus"]] },
  { key: "managedBy", title: "Profile managed by", group: "Personal", usage: [[PERSONAL, "managedBy"]] },
  { key: "residentialStatus", title: "Residential status", group: "Personal", usage: [[PERSONAL, "residentialStatus"], [PREFERENCE, "residentialStatus"]] },
  { key: "bodyType", title: "Body type", group: "Personal", usage: [[PERSONAL, "bodyType"]] },
  { key: "disability", title: "Disability", group: "Personal", usage: [[PERSONAL, "disability"]] },
  { key: "thalassemia", title: "Thalassemia", group: "Personal", usage: [[PERSONAL, "thalassemia"]] },
  { key: "highestEducation", title: "Education", group: "Education & career", mirror: "qualification", usage: [[PERSONAL, "education.qualification"], [PERSONAL, "education.otherUGDegree"], [PERSONAL, "education"], [PREFERENCE, "education"]] },
  { key: "occupation", title: "Occupation", group: "Education & career", usage: [[PERSONAL, "occupation"], [PREFERENCE, "occupation"]] },
  { key: "employed_in", title: "Employed in", group: "Education & career", usage: [[PERSONAL, "employed_in"]] },
  { key: "familyStatus", title: "Family status", group: "Family", usage: [[FAMILY, "familyStatus"]] },
  { key: "familyType", title: "Family type", group: "Family", usage: [[FAMILY, "familyType"]] },
  { key: "familyValues", title: "Family values", group: "Family", usage: [[FAMILY, "familyValues"]] },
  { key: "fathersOccupation", title: "Father's occupation", group: "Family", usage: [[FAMILY, "fatherOccupation"]] },
  { key: "mothersOccupation", title: "Mother's occupation", group: "Family", usage: [[FAMILY, "motherOccupation"]] },
  { key: "livingWithParents", title: "Living with parents", group: "Family", usage: [[FAMILY, "livingWithParents"]] },
  { key: "rashi", title: "Rashi", group: "Horoscope", usage: [[PERSONAL, "rashi"]] },
  { key: "horoscopes", title: "Horoscope", group: "Horoscope", usage: [[PERSONAL, "horoscope"], [PREFERENCE, "horoscope"]] },
  { key: "nakshatra", title: "Nakshatra", group: "Horoscope", usage: [[PERSONAL, "nakshatra"]] },
  { key: "manglik", title: "Manglik", group: "Horoscope", usage: [[PERSONAL, "manglik"], [PREFERENCE, "manglik"]] },
  { key: "dietaryHabits", title: "Diet", group: "Lifestyle", usage: [[LIFESTYLE, "dietaryHabits"]] },
  { key: "drinkingHabits", title: "Drinking", group: "Lifestyle", usage: [[LIFESTYLE, "drinkingHabits"]] },
  { key: "smokingHabits", title: "Smoking", group: "Lifestyle", usage: [[LIFESTYLE, "smokingHabits"]] },
  { key: "hobbies", title: "Hobbies", group: "Lifestyle", usage: [[LIFESTYLE, "hobbies"]] },
  { key: "interests", title: "Interests", group: "Lifestyle", usage: [[LIFESTYLE, "interest"]] },
  { key: "music", title: "Music", group: "Lifestyle", usage: [[LIFESTYLE, "favMusic"]] },
  { key: "books", title: "Books", group: "Lifestyle", usage: [[LIFESTYLE, "books"]] },
  { key: "sports", title: "Sports", group: "Lifestyle", usage: [[LIFESTYLE, "sports"]] },
  { key: "cuisines", title: "Cuisines", group: "Lifestyle", usage: [[LIFESTYLE, "cuisine"]] },
  { key: "dressStyle", title: "Dress style", group: "Lifestyle", usage: [[LIFESTYLE, "dress"]] },
  { key: "income", title: "Income (India, ₹)", group: "Scales", scale: true },
  { key: "usdIncome", title: "Income (other countries, $)", group: "Scales", scale: true },
  { key: "height", title: "Height", group: "Scales", scale: true },
  { key: "age", title: "Age", group: "Scales", scale: true },
];
const LIST_OF = new Map(LISTS.map((list) => [list.key, list]));
const MIRRORS = new Set(LISTS.map((list) => list.mirror).filter(Boolean));

// The single lookup document, read and written through the driver: the mongoose schema names only some of its lists
const lookups = () => lookupSchema.collection;
const lookupDoc = async () => (await lookups().findOne({})) || {};

const titleOf = (key) => key.replace(/_/g, " ").replace(/([a-z])([A-Z])/g, "$1 $2").replace(/^./, (c) => c.toUpperCase());

/** Lists that exist: places, known lists in the lookup document, and any other list there (group "Other"). */
function listsIn(doc) {
  const has = (key) => Array.isArray(doc[key]);
  const known = LISTS.filter((list) => list.place || has(list.key));
  const other = Object.keys(doc)
    .filter((key) => has(key) && !LIST_OF.has(key) && !MIRRORS.has(key))
    // only lists of { label, value } options
    .filter((key) => doc[key].length && doc[key].every((option) => option && typeof option.label === "string" && option.value !== undefined))
    .map((key) => ({ key, title: titleOf(key), group: "Other", usage: [], keep: true }));
  return [...known, ...other];
}

async function listOf(key) {
  const list = listsIn(await lookupDoc()).find((each) => each.key === key);
  if (!list) throw fail("Unknown list.", 404);
  return list;
}

const cleanLabel = (value) => {
  const label = typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "";
  if (!label) throw fail("Name is required.");
  if (label.length > 80) throw fail("Name can be at most 80 characters.");
  return label;
};

const escape = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const sameText = (a, b) => String(a).trim().toLowerCase() === String(b).trim().toLowerCase();

/** States of a country, or cities of a state: the document that holds them, made when missing. */
const placeHolder = (key) => (key === "states" ? { model: stateSchema, parent: "country_id", array: "states" } : { model: citySchema, parent: "state_id", array: "cities" });

async function placeItems(key, { country, state }) {
  if (key === "countries") return countrySchema.find().select("-_id label value").lean();
  const parentId = key === "states" ? country : state;
  if (!parentId) throw fail(key === "states" ? "Choose a country first." : "Choose a state first.");
  const { model, parent, array } = placeHolder(key);
  return (await model.findOne({ [parent]: String(parentId) }).select(`-_id ${array}`).lean())?.[array] || [];
}

async function itemsOf(list, query = {}) {
  if (list.place) return placeItems(list.key, query);
  const options = (await lookupDoc())[list.key];
  return Array.isArray(options) ? options : [];
}

/** How many members use each of these codes, across every field of the list. */
async function usageOf(list, values) {
  const counts = new Map(values.map((value) => [String(value), 0]));
  if (list.scale || list.keep || !values.length) return counts;
  const db = mongoose.connection.db;
  const asked = values.map(String);
  await Promise.all(
    list.usage.map(async ([collection, field]) => {
      const rows = await db
        .collection(collection)
        .aggregate([{ $match: { [field]: { $in: asked } } }, { $project: { v: `$${field}` } }, { $unwind: "$v" }, { $match: { v: { $in: asked } } }, { $group: { _id: "$v", n: { $sum: 1 } } }])
        .toArray();
      for (const { _id, n } of rows) counts.set(String(_id), (counts.get(String(_id)) || 0) + n);
    })
  );
  return counts;
}

/** What the admin can do with a list. */
const rulesOf = ({ key, title, group, place, scale, keep }) => ({
  key, title, group, place: !!place, scale: !!scale, canAdd: !scale, canDelete: !scale && !keep,
  // Names in other languages: not for places, scales, castes or calling codes
  languages: place || scale || !translatable(key) ? [] : NAME_LANGUAGES,
});

/** An option's names in other languages: the admin's own (names) and the built-in draft (defaults). */
function namesOf(list, item) {
  const languages = rulesOf(list).languages;
  if (!languages.length) return {};
  return {
    names: Object.fromEntries(languages.map((lang) => [lang, item.labels?.[lang] || ""])),
    defaults: Object.fromEntries(languages.map((lang) => [lang, defaultNameIn(lang, list.key, item.label) || ""])),
  };
}

/** The lists, by group, with their sizes. Places give only the number of countries: states and cities depend on the choice. */
async function adminLists() {
  const doc = await lookupDoc();
  const countries = await countrySchema.estimatedDocumentCount();
  const lists = listsIn(doc);
  return {
    groups: GROUPS.filter((group) => lists.some((list) => list.group === group)),
    lists: lists.map((list) => ({ ...rulesOf(list), count: list.key === "countries" ? countries : list.place ? null : doc[list.key].length })),
  };
}

/** One page of a list, searched by name, with how many members use each option. */
async function adminList(key, query = {}) {
  const list = await listOf(key);
  const size = Math.min(Math.max(Number(query.size) || 25, 5), 100);
  const page = Math.max(Number(query.page) || 1, 1);
  const q = String(query.q || "").trim();
  let items = await itemsOf(list, query);
  if (q) {
    const pattern = new RegExp(escape(q), "i");
    items = items.filter((item) => pattern.test(item.label) || pattern.test(String(item.value)));
  }
  if (query.sort === "name") items = [...items].sort((a, b) => String(a.label).localeCompare(String(b.label)));
  const slice = items.slice((page - 1) * size, page * size);
  const used = await usageOf(list, slice.map((item) => item.value));
  return {
    list: rulesOf(list),
    items: slice.map((item) => ({ label: item.label, value: item.value, ...namesOf(list, item), used: list.scale || list.keep ? null : used.get(String(item.value)) || 0 })),
    total: items.length,
    page,
    size,
  };
}

/** A code for a new option: words of the name for lists ("north_indian"), a short prefix and number for places ("Pun_m3k9a"). */
function newCode(list, label, taken) {
  const has = (code) => taken.some((item) => String(item.value).toLowerCase() === code.toLowerCase());
  if (list.place) {
    const prefix = (label.replace(/[^A-Za-z]/g, "").slice(0, 3) || "Plc").replace(/^./, (c) => c.toUpperCase());
    let code;
    do code = `${prefix}_n${Date.now().toString(36)}${Math.floor(Math.random() * 1296).toString(36)}`;
    while (has(code));
    return code;
  }
  const base = label.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 40) || "option";
  let code = base;
  for (let n = 2; has(code); n++) code = `${base}_${n}`;
  return code;
}

async function adminAdd(key, body = {}, query = {}) {
  const list = await listOf(key);
  if (list.scale) throw fail("New steps cannot be added to this list: its numbers are compared in ranges. You can rename the steps.");
  const label = cleanLabel(body.label);
  const where = { country: body.country ?? query.country, state: body.state ?? query.state };
  const items = await itemsOf(list, where);
  if (items.some((item) => sameText(item.label, label))) throw fail(`"${label}" is already in the list.`);
  const value = newCode(list, label, items);
  const item = { label, value };
  const names = list.place ? undefined : cleanNames(list, body.names);
  const given = Object.fromEntries(Object.entries(names || {}).filter(([, name]) => name));
  if (Object.keys(given).length) item.labels = given;

  if (key === "countries") {
    await countrySchema.collection.insertOne({ ...item });
    await stateSchema.collection.updateOne({ country_id: value }, { $setOnInsert: { country_id: value, states: [] } }, { upsert: true });
  } else if (list.place) {
    const { model, parent, array } = placeHolder(key);
    const parentId = String(key === "states" ? where.country : where.state);
    if (key === "states" && !(await countrySchema.exists({ value: parentId }))) throw fail("Country not found.", 404);
    if (key === "cities" && !(await stateSchema.exists({ "states.value": parentId }))) throw fail("State not found.", 404);
    await model.collection.updateOne({ [parent]: parentId }, { $push: { [array]: { _id: new mongoose.Types.ObjectId(), ...item } }, $setOnInsert: { [parent]: parentId } }, { upsert: true });
    if (key === "states") await citySchema.collection.updateOne({ state_id: value }, { $setOnInsert: { state_id: value, cities: [] } }, { upsert: true });
  } else {
    const update = { $push: { [key]: item } };
    if (list.mirror && Array.isArray((await lookupDoc())[list.mirror])) update.$push[list.mirror] = { ...item };
    await lookups().updateOne({}, update, { upsert: true });
  }
  clearLookups();
  return { message: `"${label}" added.`, item: { label, value, ...namesOf(list, item), used: 0 } };
}

/** The option with this code, as stored (a number in scale lists). */
async function findItem(list, value, where) {
  const item = (await itemsOf(list, where)).find((each) => String(each.value) === String(value));
  if (!item) throw fail("Option not found.", 404);
  return item;
}

/** The names in other languages sent for an option: only allowed languages, trimmed; "" removes one. */
function cleanNames(list, names) {
  if (names === undefined) return undefined;
  const allowed = rulesOf(list).languages;
  if (!allowed.length) throw fail("This list has only English names.");
  return Object.fromEntries(
    Object.entries(names || {}).filter(([lang]) => allowed.includes(lang)).map(([lang, name]) => {
      const text = typeof name === "string" ? name.replace(/\s+/g, " ").trim() : "";
      if (text.length > 80) throw fail("Name can be at most 80 characters.");
      return [lang, text];
    })
  );
}

/** Saves names in other languages on an option of the lookup document (and its mirror). */
async function saveNames(list, value, names) {
  const set = {};
  const unset = {};
  for (const [lang, name] of Object.entries(names)) (name ? set : unset)[lang] = name;
  for (const key of [list.key, list.mirror].filter(Boolean)) {
    const update = {};
    if (Object.keys(set).length) update.$set = Object.fromEntries(Object.entries(set).map(([lang, name]) => [`${key}.$.labels.${lang}`, name]));
    if (Object.keys(unset).length) update.$unset = Object.fromEntries(Object.keys(unset).map((lang) => [`${key}.$.labels.${lang}`, ""]));
    if (Object.keys(update).length) await lookups().updateOne({ [`${key}.value`]: value }, update);
  }
}

async function adminRename(key, value, body = {}, query = {}) {
  const list = await listOf(key);
  const names = cleanNames(list, body.names);
  const where = { country: body.country ?? query.country, state: body.state ?? query.state };
  const items = await itemsOf(list, where);
  const item = await findItem(list, value, where);
  const label = body.label === undefined && names ? item.label : cleanLabel(body.label);
  if (items.some((each) => String(each.value) !== String(item.value) && sameText(each.label, label))) throw fail(`"${label}" is already in the list.`);

  if (key === "countries") await countrySchema.collection.updateOne({ value: item.value }, { $set: { label } });
  else if (list.place) {
    const { model, parent, array } = placeHolder(key);
    const parentId = String(key === "states" ? where.country : where.state);
    await model.collection.updateOne({ [parent]: parentId, [`${array}.value`]: item.value }, { $set: { [`${array}.$.label`]: label } });
  } else {
    await lookups().updateOne({ [`${key}.value`]: item.value }, { $set: { [`${key}.$.label`]: label } });
    if (list.mirror) await lookups().updateOne({ [`${list.mirror}.value`]: item.value }, { $set: { [`${list.mirror}.$.label`]: label } });
    if (names) await saveNames(list, item.value, names);
  }
  clearLookups();
  const used = (await usageOf(list, [item.value])).get(String(item.value));
  const saved = { ...item, label, labels: { ...item.labels, ...names } };
  for (const [lang, name] of Object.entries(names || {})) if (!name) delete saved.labels[lang];
  return { message: "Name changed. Members who chose it see the new name.", item: { label, value: item.value, ...namesOf(list, saved), used: list.scale || list.keep ? null : used } };
}

async function adminDelete(key, value, query = {}) {
  const list = await listOf(key);
  if (list.scale) throw fail("Steps of this list cannot be deleted: its numbers are compared in ranges. You can rename them.");
  if (list.keep) throw fail("Options of this list cannot be deleted: other parts of the system may use them. You can rename them.");
  const where = { country: query.country, state: query.state };
  const item = await findItem(list, value, where);
  const used = (await usageOf(list, [item.value])).get(String(item.value));
  if (used) throw fail(`"${item.label}" is used by ${used} member ${used === 1 ? "profile" : "profiles"}, so it cannot be deleted. You can rename it instead.`, 409);

  if (key === "countries") {
    // States and cities of the country go too: no member uses the country, so none uses them
    const states = (await stateSchema.findOne({ country_id: item.value }).lean())?.states || [];
    await citySchema.collection.deleteMany({ state_id: { $in: states.map((state) => state.value) } });
    await stateSchema.collection.deleteMany({ country_id: item.value });
    await countrySchema.collection.deleteOne({ value: item.value });
  } else if (list.place) {
    const { model, parent, array } = placeHolder(key);
    const parentId = String(key === "states" ? where.country : where.state);
    if (key === "states") {
      const cities = (await citySchema.findOne({ state_id: item.value }).lean())?.cities || [];
      const cityUse = await usageOf(LIST_OF.get("cities"), cities.map((city) => city.value));
      if ([...cityUse.values()].some(Boolean)) throw fail(`Some cities of "${item.label}" are used by members, so it cannot be deleted.`, 409);
      await citySchema.collection.deleteMany({ state_id: item.value });
    }
    await model.collection.updateOne({ [parent]: parentId }, { $pull: { [array]: { value: item.value } } });
  } else {
    const update = { $pull: { [key]: { value: item.value } } };
    if (list.mirror && Array.isArray((await lookupDoc())[list.mirror])) update.$pull[list.mirror] = { value: item.value };
    await lookups().updateOne({}, update);
  }
  clearLookups();
  return { message: `"${item.label}" deleted.` };
}

module.exports = { LISTS, adminLists, adminList, adminAdd, adminRename, adminDelete };
