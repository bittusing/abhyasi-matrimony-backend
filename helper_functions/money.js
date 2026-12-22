const INDIA = "Ind_101";

/** Rupees for one dollar, used only to show incomes in the viewer's currency. Set INR_PER_USD to change it. */
const INR_PER_USD = Number(process.env.INR_PER_USD) > 0 ? Number(process.env.INR_PER_USD) : 88;

/**
 * Whether a member lives outside India: by the country in their profile,
 * or by their phone's country code while the profile has no country yet.
 */
function livesAbroad({ country, countryCode } = {}) {
  if (country) return country !== INDIA;
  return Boolean(countryCode) && countryCode !== "+91";
}

/**
 * Whether a member's income code is from the dollar list: the currency they chose with it,
 * else dollars when they live abroad (members who registered before they could choose).
 */
function incomeInUsd({ incomeCurrency, country } = {}) {
  if (incomeCurrency === "USD" || incomeCurrency === "INR") return incomeCurrency === "USD";
  return Boolean(country) && country !== INDIA;
}

/** "INR" or "USD" from what a form sent; anything else is not saved. */
const incomeCurrencyOf = (value) => (value === "INR" || value === "USD" ? value : undefined);

/** INR for members in India, USD for everyone else. Plans, packs and payments use this. */
const currencyOf = (member) => (livesAbroad(member) ? "USD" : "INR");

// The income lists (codes start at 1), as [lowest, highest] in rupees or dollars. null = no upper end.
const LAKH = 100000;
const INR_BANDS = [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [5, 7.5], [7.5, 10], [10, 15], [15, 20], [20, 25], [25, 35], [35, 50], [50, 70], [70, null]]
  .map(([low, high]) => [low * LAKH, high === null ? null : high * LAKH]);
const USD_BANDS = [[0, 25000], [25001, 40000], [40001, 60000], [60001, 80000], [80001, 100000], [100001, 150000], [150001, 200000], [200001, null]];

const dollars = (n) => `$${(Math.round(n / 1000) * 1000).toLocaleString("en-US")}`;
const dollarNumber = (n) => (Math.round(n / 1000) * 1000).toLocaleString("en-US");
function rupees(n) {
  const lakh = n / LAKH;
  if (lakh >= 100) return `${Number((lakh / 100).toFixed(1))} Crore`;
  return `${lakh >= 10 ? Math.round(lakh) : Number(lakh.toFixed(1))} Lakh`;
}

/** "$11,000 - 17,000" for a rupee band. */
function inDollars([low, high]) {
  const [a, b] = [low / INR_PER_USD, high === null ? null : high / INR_PER_USD];
  if (b === null) return `${dollars(a)} and above`;
  if (Math.round(a / 1000) === 0) return `Under ${dollars(Math.max(b, 1000))}`;
  return `${dollars(a)} - ${dollarNumber(b)}`;
}

/** "Rs. 22 - 35 Lakh" for a dollar band. */
function inRupees([low, high]) {
  const [a, b] = [low * INR_PER_USD, high === null ? null : high * INR_PER_USD];
  if (b === null) return `Rs. ${rupees(a)} and above`;
  if (a === 0) return `Under Rs. ${rupees(b)}`;
  const [from, to] = [rupees(a), rupees(b)];
  // "Rs. 22 - 35 Lakh", but "Rs. 88 Lakh - 1.3 Crore" when the unit changes
  return from.split(" ")[1] === to.split(" ")[1] ? `Rs. ${from.split(" ")[0]} - ${to}` : `Rs. ${from} - ${to}`;
}

/**
 * An income label in the viewer's currency.
 * `inUsdList`: the code is from the dollar list (the member lives abroad); `viewerAbroad`: show it in dollars.
 * `lookup` gives the labels of both lists. When both use the same currency the member's own label is kept.
 */
function incomeLabel(code, { inUsdList, viewerAbroad, lookup }) {
  if (code === undefined || code === null || code === "") return undefined;
  const own = lookup[inUsdList ? "usdIncome" : "income"]?.get(String(code));
  if (viewerAbroad === undefined || Boolean(viewerAbroad) === Boolean(inUsdList)) return own;
  const band = (inUsdList ? USD_BANDS : INR_BANDS)[Number(code) - 1];
  if (!band) return own;
  return inUsdList ? inRupees(band) : inDollars(band);
}

module.exports = { INDIA, INR_PER_USD, livesAbroad, currencyOf, incomeLabel, incomeInUsd, incomeCurrencyOf };

/** The currency of a signed-in member, from their profile country and phone code. */
async function currencyForMember(userId) {
  const userSchema = require("../schemas/user.schema");
  const personalDetailsSchema = require("../schemas/personalDetails.schema");
  const [user, details] = await Promise.all([
    userSchema.findById(userId).select("countryCode").lean(),
    personalDetailsSchema.findOne({ clientID: userId }).select("-_id country").lean(),
  ]);
  return currencyOf({ country: details?.country, countryCode: user?.countryCode });
}

module.exports.currencyForMember = currencyForMember;
