const mongoose = require("mongoose");
const userSchema = require("../../schemas/user.schema");
const personal = require("../../api/personalDetails/personal.controller");
const preference = require("../../api/partnerPreference/preference.controller");
const srcm = require("../../api/srcmDetails/srcm.controller");
const common = require("../../api/commonApis/common.controller");
const lookups = require("../../helper_functions/lookups");
const critical = require("../members/criticalEdits");

/**
 * The admin panel edits a member's whole profile with the same code the member's own edit screens use,
 * so every rule (allowed values, codes, limits) stays in one place. Only date of birth and marital status
 * take the admin path, without the once-only limit members have.
 */

const fail = (message, status = 400) => Object.assign(new Error(message), { status });

/** Runs a member route handler as if the member had called it, and returns its answer. */
function asMember(handler, userId, { body = {}, params = {}, query = {} } = {}) {
  return new Promise((resolve, reject) => {
    let status = 200;
    const res = {
      status(code) {
        status = code;
        return res;
      },
      set() {
        return res;
      },
      send(data) {
        if (status >= 400) reject(fail((data && (data.err?.msg || data.err || data.message)) || "That did not work.", status));
        else resolve(data);
        return res;
      },
    };
    res.json = res.send;
    Promise.resolve(handler({ userId, body, params, query, method: "ADMIN", baseUrl: "/chAdmin", route: { path: "/members/edit" } }, res)).catch(reject);
  });
}

async function memberOf(id) {
  if (!mongoose.isValidObjectId(id)) throw fail("Member not found.", 404);
  const member = await userSchema.findById(id).select("_id role").lean();
  if (!member) throw fail("Member not found.", 404);
  if (member.role === "admin") throw fail("An admin account cannot be edited here.");
  return member._id;
}

/** Everything the edit screens need: the saved values (as codes), and the lists to choose from. */
async function load(id) {
  const userId = await memberOf(id);
  const [profile, prefs, srcmDetails, lookup, countries] = await Promise.all([
    asMember(personal.getUserProfileData, userId),
    asMember(preference.getPreferenceDetails, userId),
    asMember(srcm.getSrcmDetails, userId),
    asMember(common.getLookup, userId),
    lookups.getCountries(),
  ]);
  return {
    profile: profile.data,
    preference: prefs.data || {},
    srcm: srcmDetails.data || {},
    lookup: (lookup.lookupData || [])[0] || {},
    countries,
  };
}

/** States of a country, or cities of a state. */
async function places({ country, state } = {}) {
  if (state) return { cities: await lookups.getCities(String(state)) };
  if (country) return { states: await lookups.getStates(String(country)) };
  return { countries: await lookups.getCountries() };
}

const PROFILE_SECTIONS = ["basic", "about", "education", "career", "family", "contact", "horoscope", "lifestyle"];

async function save(id, section, body = {}) {
  const userId = await memberOf(id);
  if (PROFILE_SECTIONS.includes(section)) {
    await asMember(personal.editProfile, userId, { body: { ...body, section } });
  } else if (section === "critical") {
    const plan = await critical.planCriticalEdit(userId, { dob: body.dob, maritalStatus: body.maritalStatus, haveChildren: body.haveChildren }, { limited: false });
    await critical.applyCriticalEdit(userId, plan);
  } else if (section === "preference") {
    await asMember(preference.updatePreferenceDetails, userId, { body });
  } else if (section === "srcm") {
    // The ID card file is uploaded by the member; the admin edits only the details
    const { srcmIdFilename, ...details } = body;
    await asMember(srcm.postSrcmDetails, userId, { body: details });
  } else {
    throw fail("Unknown part of the profile.");
  }
  return { message: "Saved.", ...(await load(userId)) };
}

module.exports = { load, places, save, asMember, PROFILE_SECTIONS };
