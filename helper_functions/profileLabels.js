const { getLookupMaps, getStateMap, getCityMap } = require("./lookups");
const { INDIA, incomeLabel } = require("./money");

/** The short name, "R Sharma". The profile page shows the full name once the contact is open. Single names stay private (null). */
function displayName(name) {
  const words = String(name || "").trim().split(/\s+/);
  if (words.length < 2) return null;
  return `${words[0][0].toUpperCase()} ${words[words.length - 1]}`;
}

/**
 * Adds readable labels for the codes stored in personal details. Changes the given objects.
 * `viewerAbroad`: the income is shown in dollars to members abroad and in rupees to members in India.
 */
async function addLabels(items, { viewerAbroad } = {}) {
  if (!items.length) return items;
  const unique = (key) => [...new Set(items.map((item) => item[key]).filter(Boolean))];
  const mapsOf = async (keys, load) => new Map(await Promise.all(keys.map(async (key) => [key, await load(key)])));
  const [lookup, states, cities] = await Promise.all([getLookupMaps(), mapsOf(unique("country"), getStateMap), mapsOf(unique("state"), getCityMap)]);
  const label = (name, value) => lookup[name]?.get(String(value));

  for (const item of items) {
    item.labels = {
      caste: label("casts", item.cast),
      city: cities.get(item.state)?.get(String(item.city)),
      state: states.get(item.country)?.get(String(item.state)),
      // Members outside India choose their income in dollars; each viewer sees it in their own currency
      income: incomeLabel(item.income, { inUsdList: Boolean(item.country && item.country !== INDIA && lookup.usdIncome), viewerAbroad, lookup }),
      occupation: label("occupation", item.occupation),
      qualification: label("qualification", item.education?.qualification),
      maritalStatus: label("maritalStatus", item.maritalStatus),
      managedBy: label("managedBy", item.managedBy),
    };
    delete item.education;
  }
  return items;
}

module.exports = { addLabels, displayName };
