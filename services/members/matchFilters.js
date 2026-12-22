const { getLookup, getLookupMaps, getCountries, getStateMap, getCityMap } = require("../../helper_functions/lookups");
const { uiText } = require("../../helper_functions/i18n");
const { canSeePhotos } = require("../../helper_functions/photoAccess");
const { castePreferenceOn } = require("../settings");

/**
 * Every filter of "Refine Matches", in the order in which members see them.
 *
 * options: values(member, viewer) gives the options that fit a member. A member passes when one of the chosen
 *          options fits, or all of them when `every` is set.
 * range:   passes(member, chosen) compares a member with the chosen lowest and highest values.
 */
const DAY = 24 * 60 * 60 * 1000;
const { incomeInUsd } = require("../../helper_functions/money");
const within = (date, days) => Boolean(date) && Date.now() - new Date(date).getTime() < days * DAY;
const same = (a, b) => Boolean(a) && a === b;
// Last seen privacy: members who hide it are not found by "Active today", "Online now" or "Activity on site".
const accepted = (member, viewer) => viewer.sentInterests?.get(member.id) === "accept" || viewer.receivedInterests?.get(member.id) === "accept";
const seenBy = (member, viewer) => !member.lastSeen || member.lastSeen === "all" || (member.lastSeen === "accepted" && accepted(member, viewer));
const activeWithin = (member, viewer, days) => seenBy(member, viewer) && within(member.lastActiveAt, days);
const hasPhoto = (member, viewer) => member.photos > 0 && canSeePhotos({ _id: member.id, photoPrivacy: member.photoPrivacy }, viewer);

// `label` can be a text or a function of the viewer's own details. Without a label the option is left out.
const SMART = [
  { value: "state", chip: true, label: (me) => me.labels.state && `From ${me.labels.state}`, fits: (m, v) => same(m.state, v.details.state) },
  { value: "self", chip: true, label: "Self profiles", fits: (m) => m.managedBy === "self" },
  { value: "active", chip: true, label: "Active today", fits: (m, v) => activeWithin(m, v, 1) },
  { value: "paid", chip: true, label: "Paid profiles", fits: (m) => m.paid },
  { value: "verified", chip: true, label: "Verified", fits: (m) => m.kycStatus === "verified" },
  { value: "photo", chip: true, label: "With photos", fits: hasPhoto },
  { value: "new", chip: true, label: "Just joined", fits: (m) => within(m.createdAt, 7) },
  { value: "city", label: (me) => me.labels.city && `From ${me.labels.city}`, fits: (m, v) => same(m.city, v.details.city) },
  { value: "cast", label: (me) => me.labels.caste, fits: (m, v) => same(m.cast, v.details.cast) },
  { value: "online", label: "Online now", fits: (m, v) => activeWithin(m, v, 11 / 1440) },
  { value: "viewed", label: "Viewed by me", fits: (m, v) => v.viewed.has(m.id) },
  { value: "shortlisted", chip: true, label: "Shortlisted", fits: (m, v) => v.shortlisted.has(m.id) },
];

const ACTIVITY = [
  { value: "online", label: "Online now", days: 11 / 1440 },
  { value: "today", label: "Active today", days: 1 },
  { value: "week", label: "Active in last week", days: 7 },
  { value: "month", label: "Active in last month", days: 30 },
  { value: "months2", label: "Active in last 2 months", days: 60 },
];

const EDUCATION_GROUPS = {
  "Engineering & Design": "b_tech b_e m_tech m_e b_arch m_arch b_des m_des",
  Computers: "bca mca b_sc_it_computer_science m_sc_it_computer_science",
  "Finance & Commerce": "b_com m_com ca cs icwa_cma cfa",
  Management: "mba pgdm bba bbm bms bhm",
  "Arts, Science & Teaching": "b_sc m_sc b_a m_a b_ed m_ed d_el_ed bfa mfa msw b_lib journalism_mass_communication b_sc_agriculture m_sc_agriculture m_phil",
  Law: "llb llm",
  Medicine: "mbbs md ms_medical bds mds bams bhms bums b_pharma m_pharma pharm_d bpt mpt b_sc_nursing gnm_anm b_v_sc m_v_sc",
  Doctorate: "phd other_doctorate",
};
const educationGroup = new Map(Object.entries(EDUCATION_GROUPS).flatMap(([group, codes]) => codes.split(" ").map((code) => [code, group])));

// Members outside India choose their income in dollars. These tables put both lists on one scale.
const USD_TO_INR = { 1: 10, 2: 11, 3: 12, 4: 13 };
const INR_TO_USD = { 11: 2, 12: 3, 13: 4, 14: 5 };
const inRange = (value, { min, max }) => (min === undefined || value >= min) && (max === undefined || value <= max);
const numberBetween = (range) => (member, key) => member[key] !== undefined && member[key] !== null && inRange(member[key], range);

const ageOf = (dob) => {
  if (!dob) return undefined;
  const [born, now] = [new Date(dob), new Date()];
  const hadBirthday = now.getMonth() > born.getMonth() || (now.getMonth() === born.getMonth() && now.getDate() >= born.getDate());
  return now.getFullYear() - born.getFullYear() - (hadBirthday ? 0 : 1);
};

function incomeFits(member, { income, incomeUsd }) {
  if (!member.income) return false;
  const inDollars = incomeInUsd(member);
  if (inDollars) return incomeUsd ? inRange(member.income, incomeUsd) : inRange(USD_TO_INR[member.income] || 14, income);
  return income ? inRange(member.income, income) : inRange(INR_TO_USD[member.income] || 1, incomeUsd);
}

const field = (key) => (member) => [member[key]];
const FILTERS = [
  { key: "smart", title: "Smart filters", every: true, fixed: true, values: (m, v) => SMART.filter(({ fits }) => fits(m, v)).map(({ value }) => value) },
  { key: "familyBasedOutOf", title: "Family based out of", values: field("familyBasedOutOf"), labels: "countries" },
  { key: "managedBy", title: "Profile posted by", values: field("managedBy"), labels: "managedBy" },
  { key: "activity", title: "Activity on site", fixed: true, values: (m, v) => ACTIVITY.filter(({ days }) => activeWithin(m, v, days)).map(({ value }) => value) },
  { key: "religion", title: "Religion", values: field("religion"), labels: "religion" },
  { key: "motherTongue", title: "Mother tongue", values: field("motherTongue"), labels: "motherTongue" },
  { key: "castGroup", title: "Caste group", values: (m, v) => [v.castGroups.get(m.cast)] },
  { key: "cast", title: "Caste", values: field("cast"), labels: "casts" },
  { key: "country", title: "Country", values: field("country"), labels: "countries" },
  { key: "state", title: "State", values: field("state") },
  { key: "city", title: "City", values: field("city") },
  { key: "income", title: "Income", type: "range", fields: ["income", "incomeUsd"], passes: incomeFits },
  { key: "employed_in", title: "Employed in", values: field("employed_in"), labels: "employed_in" },
  { key: "education", title: "Education", values: field("education"), labels: "qualification" },
  { key: "occupation", title: "Occupation", values: field("occupation"), labels: "occupation" },
  { key: "photo", title: "Photo", values: (m, v) => [hasPhoto(m, v) ? "yes" : undefined], names: { yes: "With photo" } },
  { key: "height", title: "Height", type: "range", fields: ["height"], passes: (m, { height }) => numberBetween(height)(m, "height") },
  { key: "age", title: "Age", type: "range", fields: ["age"], passes: (m, { age }) => inRange(ageOf(m.dob) ?? -1, { min: 0, ...age }) },
  { key: "diet", title: "Diet", values: field("diet"), labels: "dietaryHabits" },
  { key: "maritalStatus", title: "Marital status", any: "Doesn't matter", values: field("maritalStatus"), labels: "maritalStatus" },
  { key: "haveChildren", title: "Have children", any: "Doesn't matter", values: field("haveChildren"), names: { N: "No", Y: "Yes" } },
  { key: "horoscope", title: "Horoscope", any: "Doesn't matter", values: (m) => (m.horoscope ? ["any", m.horoscope] : []), labels: "horoscopes", names: { any: "With horoscope" } },
  { key: "manglik", title: "Manglik", values: field("manglik"), labels: "manglik" },
  { key: "residentialStatus", title: "Residential status", values: field("residentialStatus"), labels: "residentialStatus" },
];
const RANGES = {
  income: { title: "Income in rupees", lookup: "income" },
  incomeUsd: { title: "Income in dollars", lookup: "usdIncome" },
  height: { title: "Height", lookup: "height" },
  age: { title: "Age", lookup: "age", label: (value) => `${value} years` },
};

const listOf = (value) => [...new Set((Array.isArray(value) ? value : [value]).filter((each) => (typeof each === "string" && each) || typeof each === "number").map(String))].slice(0, 300).sort();
const numberOf = (value) => (value === "" || value === null || !["string", "number"].includes(typeof value) || !Number.isFinite(Number(value)) ? undefined : Number(value));

/** Keeps only known filters with usable values, always in the same order. */
function cleanFilters(input) {
  const given = input && typeof input === "object" ? input : {};
  const clean = {};
  for (const { key, type, fields } of FILTERS) {
    if (type !== "range") {
      const values = listOf(given[key]);
      if (values.length) clean[key] = values;
      continue;
    }
    for (const name of fields) {
      const [min, max] = [numberOf(given[name]?.min), numberOf(given[name]?.max)];
      // 0 was used for "not chosen" by older apps
      if (min || max) clean[name] = { ...(min ? { min } : {}), ...(max ? { max } : {}) };
    }
  }
  return clean;
}

/** The filters of a saved partner preference. Its caste counts only while caste preference is switched on. */
async function preferenceFilters(preference) {
  const wishes = cleanFilters(preference);
  if (wishes.cast && !(await castePreferenceOn())) delete wishes.cast;
  return wishes;
}

const isChosen = (filter, chosen) => (filter.type === "range" ? filter.fields.some((name) => chosen[name]) : Boolean(chosen[filter.key]));

function passes(filter, member, chosen, viewer) {
  if (!isChosen(filter, chosen)) return true;
  if (filter.type === "range") return filter.passes(member, chosen);
  const values = filter.values(member, viewer);
  return filter.every ? chosen[filter.key].every((each) => values.includes(each)) : values.some((each) => chosen[filter.key].includes(each));
}

/** A test for all chosen filters at once. */
function tester(chosen, viewer) {
  const active = FILTERS.filter((filter) => isChosen(filter, chosen));
  return (member) => active.every((filter) => passes(filter, member, chosen, viewer));
}

/** "Brahmin - Gaur" belongs to the group "Brahmin". Castes without such parts have no group. */
async function castGroupsOf() {
  const { casts = [] } = await getLookup();
  const groupOf = ({ label }) => label.split(" - ")[0];
  const sizes = new Map();
  for (const cast of casts) sizes.set(groupOf(cast), (sizes.get(groupOf(cast)) || 0) + 1);
  return new Map(casts.filter((cast) => sizes.get(groupOf(cast)) > 1).map((cast) => [String(cast.value), groupOf(cast)]));
}

const smartOptions = (viewer, only = () => true) =>
  SMART.filter(only)
    .map(({ value, label }) => ({ value, label: typeof label === "function" ? label(viewer.details) : label }))
    .filter(({ label }) => label)
    .map((option) => ({ ...option, label: uiText(option.label) })); // in the app's language

/**
 * All filters with their options and how many members each option would show together with the other chosen filters.
 * `members` are everybody the list could show. Options nobody has are left out, unless they are chosen.
 * `everybody` also has the members hidden by the usual rule about marital status, so that this filter can offer them.
 */
async function describeFilters(members, chosen, viewer, everybody) {
  const active = FILTERS.filter((filter) => isChosen(filter, chosen));
  const counts = Object.fromEntries(FILTERS.filter(({ type }) => type !== "range").map(({ key }) => [key, new Map()]));
  const add = (filter, member) => {
    if (filter.type === "range") return;
    const count = counts[filter.key];
    for (const value of filter.values(member, viewer)) if (value) count.set(value, (count.get(value) || 0) + 1);
  };
  let total = 0;
  for (const member of members) {
    const failed = [];
    for (const filter of active) {
      if (!passes(filter, member, chosen, viewer)) failed.push(filter);
      if (failed.length > 1) break;
    }
    if (!failed.length) {
      total++;
      for (const filter of FILTERS) add(filter, member);
    } else if (failed.length === 1 && !failed[0].every) add(failed[0], member);
  }

  if (everybody) {
    counts.maritalStatus.clear();
    const filter = FILTERS.find(({ key }) => key === "maritalStatus");
    for (const member of everybody.filter(tester(chosen, viewer))) add(filter, member);
  }

  const [lookup, maps, countries] = await Promise.all([getLookup(), getLookupMaps(), getCountries()]);
  const countryNames = new Map(countries.map(({ value, label }) => [String(value), label]));
  const places = { state: new Map(), city: new Map() };
  for (const member of members) {
    for (const [key, parent, load] of [["state", member.country, getStateMap], ["city", member.state, getCityMap]]) {
      const value = member[key];
      if (value && parent && !places[key].has(value)) places[key].set(value, (await load(parent)).get(String(value)) || value);
    }
  }
  const namesOf = ({ key, labels }) => places[key] || (labels === "countries" ? countryNames : maps[labels]);

  const groups = FILTERS.map((filter) => {
    const { key, title, type, any = "All", fixed, names = {} } = filter;
    if (type === "range") {
      const fields = filter.fields.map((name) => {
        const { title: name_, lookup: list, label } = RANGES[name];
        return { key: name, title: name_, options: (lookup[list] || []).map((option) => ({ value: option.value, label: label ? label(option.value) : option.label })) };
      });
      return { key, title, type, fields: fields.filter(({ options }) => options.length) };
    }
    const count = counts[key];
    const picked = chosen[key] || [];
    if (fixed) {
      const all = key === "smart" ? smartOptions(viewer) : ACTIVITY.map(({ value, label }) => ({ value, label }));
      return { key, title, type: "options", any, options: all.map((option) => ({ ...option, count: count.get(option.value) || 0 })).filter((option) => option.count || picked.includes(option.value)) };
    }
    const map = namesOf(filter);
    const options = [...new Set([...count.keys(), ...picked])].map((value) => ({
      value,
      label: names[value] || map?.get(String(value)) || value,
      count: count.get(value) || 0,
      ...(key === "education" ? { group: educationGroup.get(value) || "Others" } : {}),
    }));
    options.sort((a, b) => b.count - a.count || String(a.label).localeCompare(String(b.label)));
    return { key, title, type: "options", any, options };
  });
  return { total, groups: groups.map(inLanguage) };
}

/** A filter group with its fixed texts in the app's language (option names from lists are named already). */
function inLanguage(group) {
  const named = (option) => ({ ...option, label: uiText(String(option.label)), ...(option.group ? { group: uiText(option.group) } : {}) });
  return {
    ...group,
    title: uiText(group.title),
    ...(group.any ? { any: uiText(group.any) } : {}),
    ...(group.options ? { options: group.options.map(named) } : {}),
    ...(group.fields ? { fields: group.fields.map((field) => ({ ...field, title: uiText(field.title), options: field.options.map(named) })) } : {}),
  };
}

const describeChips = (viewer) => smartOptions(viewer, ({ chip }) => chip);

module.exports = { cleanFilters, preferenceFilters, tester, describeFilters, describeChips, castGroupsOf, hasPhoto, within, FILTERS, RANGES, isChosen, passes };
