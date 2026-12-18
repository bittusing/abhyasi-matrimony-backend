/**
 * Date of birth and marital status, "the fields you can edit only once" (as in the reference app):
 * after registration a member may change each of them one time. Saving the same value again is not a change.
 * Admins are not limited: they use planCriticalEdit with { limited: false }, which neither checks nor counts. During registration (before the profile is
 * submitted) the onboarding form may set them freely.
 */
const userSchema = require("../../schemas/user.schema");
const personalDetailsSchema = require("../../schemas/personalDetails.schema");
const { getLookup, toCodes } = require("../../helper_functions/lookups");
const { checkDob } = require("../../helper_functions/ageLimits");

const LIMIT = 1;
const REGISTERED = new Set(["dashboard", "underverification"]);
const MESSAGES = {
  dob: "You can change your date of birth only once. Please contact support to change it again.",
  maritalStatus: "You can change your marital status only once. Please contact support to change it again.",
};

// The same calendar day, whatever time zone it was saved in (a date saved at local midnight is a few hours off UTC).
const sameDay = (a, b) => Boolean(a && b) && Math.abs(new Date(a) - new Date(b)) < 15 * 60 * 60 * 1000;

class EditLimitError extends Error {}

/** True once the member has finished registration; before that the onboarding form may change these freely. */
async function isRegistered(userId) {
  const user = await userSchema.findById(userId).select("screenName").lean();
  return REGISTERED.has(String(user?.screenName || "").toLowerCase());
}

/** How many changes are left: { dob: 0|1, maritalStatus: 0|1 }. */
const editsLeft = (personal) => ({
  dob: Math.max(0, LIMIT - (personal?.criticalEdits?.dob || 0)),
  maritalStatus: Math.max(0, LIMIT - (personal?.criticalEdits?.maritalStatus || 0)),
});

/**
 * Works out the update for a date of birth and/or marital status change and checks the one-change rule.
 * `input` may hold dob, maritalStatus (code or label) and haveChildren. Returns { set, inc } for updateOne,
 * or throws (EditLimitError when the change was used up, Error for a wrong value).
 */
async function planCriticalEdit(userId, input, { limited = true, count = limited } = {}) {
  const current = await personalDetailsSchema.findOne({ clientID: userId }).select("gender dob maritalStatus criticalEdits").lean();
  const left = editsLeft(current);
  const set = {};
  const inc = {};

  if (input.dob !== undefined) {
    checkDob(input.dob, input.gender || current?.gender);
    const dob = new Date(input.dob);
    if (!sameDay(dob, current?.dob)) {
      if (limited && current?.dob && left.dob < 1) throw new EditLimitError(MESSAGES.dob);
      set.dob = dob;
      if (count && current?.dob) inc["criticalEdits.dob"] = 1;
    }
  }

  if (input.maritalStatus !== undefined) {
    const { maritalStatus } = await toCodes({ maritalStatus: String(input.maritalStatus || "") });
    const options = (await getLookup()).maritalStatus || [];
    if (!options.some((option) => String(option.value) === maritalStatus)) throw new Error("Please select your marital status.");
    if (maritalStatus !== current?.maritalStatus) {
      if (limited && current?.maritalStatus && left.maritalStatus < 1) throw new EditLimitError(MESSAGES.maritalStatus);
      set.maritalStatus = maritalStatus;
      if (count && current?.maritalStatus) inc["criticalEdits.maritalStatus"] = 1;
    }
  }

  if (input.haveChildren) set.haveChildren = String(input.haveChildren).slice(0, 40);
  return { set, inc };
}

/** Applies a change worked out by planCriticalEdit. */
async function applyCriticalEdit(userId, { set, inc }) {
  const update = {};
  if (Object.keys(set).length) update.$set = set;
  if (Object.keys(inc).length) update.$inc = inc;
  if (Object.keys(update).length) await personalDetailsSchema.updateOne({ clientID: userId }, update);
}

module.exports = { planCriticalEdit, applyCriticalEdit, isRegistered, editsLeft, EditLimitError, LIMIT };
