const personalDetailsSchema = require("../../schemas/personalDetails.schema");
const jsonConverter = require("../../helper_functions/jsonConverter.js");
const lookups = require("../../helper_functions/lookups");
const memberShipListSchema = require("../../schemas/membershipDetails.schema");
const { toPublicPlan } = require("../../services/membership/membershipService");
const { getSettings } = require("../../services/settings");
const { incomeInUsd } = require("../../helper_functions/money");

const handle = (handler) => async (req, res) => {
  try {
    await handler(req, res);
  } catch (error) {
    console.error(`${req.method} ${req.baseUrl}${req.route?.path}:`, error.message);
    res.status(400).send({ code: "CH400", status: "failed", err: "Unable to load this information. Please try again." });
  }
};
const asMap = (req) => req.query.type === "hashmap";
// The same for every member, so the browser may keep it for an hour.
const cacheable = (res) => res.set("Cache-Control", "private, max-age=300"); // admins can edit places: visitors see it within 5 minutes

/** The income list in the member's currency: the one they chose, else dollars abroad. */
async function incomeFor(userId, lookup) {
  const member = await personalDetailsSchema.findOne({ clientID: userId }).select("-_id country incomeCurrency").lean();
  return member && incomeInUsd(member) && lookup.usdIncome ? lookup.usdIncome : lookup.income;
}

module.exports = {
  getLookup: handle(async (req, res) => {
    const { usdIncome, ...lookup } = await lookups.getLookup();
    // `income` is in the member's currency; both lists also come by name, for forms that let the member choose
    const lookupData = [{ ...lookup, income: await incomeFor(req.userId, { ...lookup, usdIncome }), inrIncome: lookup.income || [], usdIncome: usdIncome || [] }];
    return res.send({ code: "CH200", status: "success", message: "Lookup fetched successfully!", lookupData: asMap(req) ? jsonConverter.convertJson(lookupData) : lookupData });
  }),

  getIncomeLookup: handle(async (req, res) => res.send({ code: "CH200", status: "success", income: (await incomeFor(req.userId, await lookups.getLookup())) || [] })),

  getCountryLookup: handle(async (req, res) => {
    const countries = await lookups.getCountries();
    return cacheable(res).send(asMap(req) ? jsonConverter.hashMapifyLabelValue(countries) : countries);
  }),

  getStateLookup: handle(async (req, res) => {
    const { countryId } = req.params;
    const states = await lookups.getStates(countryId);
    return cacheable(res).send([{ country_id: countryId, states: asMap(req) ? jsonConverter.hashMapifyLabelValue(states) : states }]);
  }),

  getCityLookup: handle(async (req, res) => {
    const { stateId } = req.params;
    const cities = await lookups.getCities(stateId);
    return cacheable(res).send([{ state_id: stateId, cities: asMap(req) ? jsonConverter.hashMapifyLabelValue(cities) : cities }]);
  }),

  /** Support contact for the website and the app */
  getSiteSettings: handle(async (req, res) => {
    res.set("Cache-Control", "public, max-age=60");
    return res.send({ code: "CH200", status: "success", data: await getSettings() });
  }),

  /** Plans on sale in India, for the public home page */
  getPublicPlans: handle(async (req, res) => {
    const plans = await memberShipListSchema.find({ currency: "INR", isActive: true }).sort({ sortOrder: 1, membershipAmount: 1 }).lean();
    res.set("Cache-Control", "public, max-age=60");
    return res.send({ code: "CH200", status: "success", data: plans.map(toPublicPlan) });
  }),
};
