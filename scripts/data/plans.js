const { FLAG_KEYS } = require("../../services/membership/planFeatures");

// All plans are free for now. Prices, names and benefits can be changed in the admin panel.
const everything = Object.fromEntries(FLAG_KEYS.map((key) => [key, true]));
const plan = (months, contactViews, extra = {}) => ({
  planName: `${months} ${months === 1 ? "Month" : "Months"}`,
  duration: months,
  membershipAmount: 0,
  sortOrder: months,
  isActive: true,
  counts: { contactViews, superInterests: 10 * months, spotlights: months, kundliMatches: 10 * months, maskedCalls: 0 },
  flags: everything,
  ...extra,
});

// Members in India see the INR plans, everybody else the USD plans.
module.exports = ["INR", "USD"].flatMap((currency) => [plan(1, 25), plan(2, 50), plan(3, 75, { isPopular: true })].map((each) => ({ ...each, currency })));
