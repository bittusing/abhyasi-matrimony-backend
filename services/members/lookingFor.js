const { FILTERS, RANGES, isChosen, passes, preferenceFilters } = require("./matchFilters");
const { getLookup, getLookupMaps, getCountries } = require("../../helper_functions/lookups");

/** What a partner preference asks for, in the order of the profile page. `section` groups the rows. */
const ROWS = [
  ["basic", "height"], ["basic", "age"], ["basic", "maritalStatus"], ["basic", "religion"], ["basic", "motherTongue"], ["basic", "cast"], ["basic", "manglik"], ["basic", "country"], ["basic", "residentialStatus"],
  ["career", "education"], ["career", "occupation"], ["career", "income"], ["horoscope", "horoscope"],
];

const asFacts = (details, lifestyle) => ({ ...details, education: details?.education?.qualification, diet: lifestyle?.dietaryHabits });

/** Every wish in somebody's partner preference, and whether the viewer fits it. */
async function describeWishes(preference, viewerDetails, viewerLifestyle) {
  const wishes = await preferenceFilters(preference);
  const me = asFacts(viewerDetails, viewerLifestyle);
  const [lookup, maps, countries] = await Promise.all([getLookup(), getLookupMaps(), getCountries()]);
  const countryNames = new Map(countries.map(({ value, label }) => [String(value), label]));

  const rows = [];
  for (const [section, key] of ROWS) {
    const filter = FILTERS.find((each) => each.key === key);
    if (!isChosen(filter, wishes)) continue;
    let value;
    if (filter.type === "range") {
      const { min, max } = wishes[key];
      const options = lookup[RANGES[key].lookup] || [];
      const name = (code) => (key === "age" ? code : String(options.find((option) => Number(option.value) === code)?.label ?? code).replace(/\s*\(.*\)$/, ""));
      // The whole range of the form means that anything is fine.
      if ((!min || min <= Number(options[0]?.value)) && (!max || max >= Number(options.at(-1)?.value))) continue;
      value = min && max ? (min === max ? `${name(min)}` : `${name(min)} to ${name(max)}`) : min ? `${name(min)} or more` : `Up to ${name(max)}`;
      if (key === "age") value += " years";
    } else {
      const map = filter.labels === "countries" ? countryNames : maps[filter.labels];
      value = wishes[key].map((each) => map?.get(each) || each).join(", ");
    }
    rows.push({ section, label: filter.title, value, isMatched: passes(filter, me, wishes, {}) });
  }
  return rows;
}

/** What two members have in common, as short labels: "Lucknow", "Vegetarian", "Reading". */
function commonGround(mine, theirs, myLifestyle, theirLifestyle, label, city) {
  const common = [];
  const same = (a, b) => Boolean(a) && a === b;
  if (same(mine?.city, theirs?.city) && same(mine?.state, theirs?.state)) common.push(city);
  for (const [field, list] of [["motherTongue", "motherTongue"], ["cast", "casts"], ["occupation", "occupation"]]) {
    if (same(mine?.[field], theirs?.[field])) common.push(label(list, mine[field]));
  }
  if (same(mine?.education?.qualification, theirs?.education?.qualification)) common.push(label("qualification", mine.education.qualification));
  if (same(myLifestyle?.dietaryHabits, theirLifestyle?.dietaryHabits)) common.push(label("dietaryHabits", myLifestyle.dietaryHabits));
  for (const [field, list] of [["hobbies", "hobbies"], ["interest", "interests"], ["favMusic", "music"], ["sports", "sports"], ["books", "books"], ["cuisine", "cuisines"]]) {
    const own = new Set((myLifestyle?.[field] || []).map(String));
    common.push(...(theirLifestyle?.[field] || []).filter((each) => own.has(String(each))).map((each) => label(list, each)));
  }
  const unusable = new Set(["Other", "Not Working", "Prefer not to say"]);
  return [...new Set(common.filter((each) => each && !unusable.has(each)))].slice(0, 12);
}

module.exports = { describeWishes, commonGround };
