const lookupSchema = require("../schemas/lookup.schema");
const countrySchema = require("../schemas/country.schema");
const stateSchema = require("../schemas/state.schema");
const citySchema = require("../schemas/city.schema");

// Drop-down options and places hardly ever change, so they are kept in memory for a while.
const TTL = 10 * 60 * 1000;
const cache = new Map();

async function cached(key, load) {
  const hit = cache.get(key);
  if (hit && hit.expires > Date.now()) return hit.value;
  // Store the promise, so that many requests at once cause only one query.
  const value = Promise.resolve(load()); // a real promise: a database query object would run again for every reader
  const entry = { value, expires: Date.now() + TTL };
  if (hit?.ready) {
    // Answer with the old options while the new ones load: nobody waits for the reload.
    hit.expires = Date.now() + TTL;
    value.then(() => cache.get(key) === hit && cache.set(key, { ...entry, ready: true }), () => undefined);
    return hit.value;
  }
  cache.set(key, entry);
  value.then(() => (entry.ready = true), () => cache.get(key) === entry && cache.delete(key));
  return value;
}

/** label by value for one option list */
const toMap = (options) => new Map((options || []).map((option) => [String(option.value), option.label]));

const getLookup = () => cached("lookup", async () => (await lookupSchema.findOne().select("-_id").lean()) || {});
const getLookupMaps = () =>
  cached("lookupMaps", async () => {
    const lookup = await getLookup();
    return Object.fromEntries(Object.entries(lookup).filter(([, options]) => Array.isArray(options)).map(([name, options]) => [name, toMap(options)]));
  });

const getCountries = () => cached("countries", () => countrySchema.find().select("-_id label value").lean().exec());
const getStates = (countryId) => cached(`states:${countryId}`, async () => (await stateSchema.findOne({ country_id: countryId }).select("-_id").lean())?.states || []);
const getCities = (stateId) => cached(`cities:${stateId}`, async () => (await citySchema.findOne({ state_id: stateId }).select("-_id").lean())?.cities || []);

const getCountryMap = () => cached("countryMap", async () => toMap(await getCountries()));
const getStateMap = (countryId) => cached(`stateMap:${countryId}`, async () => toMap(await getStates(countryId)));
const getCityMap = (stateId) => cached(`cityMap:${stateId}`, async () => toMap(await getCities(stateId)));

/** Names of one place, given its codes. Falls back to the code itself when it is unknown. */
async function placeLabels({ country, state, city } = {}) {
  const [countries, states, cities] = await Promise.all([getCountryMap(), country ? getStateMap(country) : new Map(), state ? getCityMap(state) : new Map()]);
  return { country: countries.get(String(country)) || country, state: states.get(String(state)) || state, city: cities.get(String(city)) || city };
}

// Option list of each field in personal details and partner preferences
const OPTIONS_OF = {
  maritalStatus: "maritalStatus", religion: "religion", cast: "casts", motherTongue: "motherTongue", horoscope: "horoscopes", manglik: "manglik", occupation: "occupation",
  employed_in: "employed_in", residentialStatus: "residentialStatus", managedBy: "managedBy", education: "highestEducation", income: "income",
};
const ALIASES = { maritalStatus: { "pending divorce": "pend" } };

/**
 * Replaces labels by their codes ("Never married" -> "nvm"). Forms in older apps send some labels, and a member
 * saved with a label would be missing from searches. Values that are codes already, or unknown, stay as they are.
 */
async function toCodes(values) {
  const lookup = await getLookup();
  const codeOf = (field, value) => {
    if (typeof value !== "string") return value;
    const options = lookup[OPTIONS_OF[field]];
    if (!Array.isArray(options) || options.some((option) => String(option.value) === value)) return value;
    const label = value.trim().toLowerCase();
    return options.find((option) => option.label.toLowerCase() === label)?.value ?? ALIASES[field]?.[label] ?? value;
  };
  return Object.fromEntries(
    Object.entries(values).map(([field, value]) => [field, !OPTIONS_OF[field] ? value : Array.isArray(value) ? value.map((each) => codeOf(field, each)) : codeOf(field, value)])
  );
}

const clearLookups = () => cache.clear();

module.exports = { getLookup, getLookupMaps, getCountries, getStates, getCities, getStateMap, getCityMap, placeLabels, toCodes, clearLookups };
