// Youngest age a profile may have, by gender: the legal age of marriage in India.
const MIN_AGE = { M: 21, F: 18 };
const MAX_AGE = 100;

/** Age in full years today, counted on the Indian calendar date. */
const ageOn = (dob) => {
  const today = new Date(Date.now() + 5.5 * 60 * 60 * 1000);
  const birthdayPassed =
    today.getUTCMonth() > dob.getUTCMonth() ||
    (today.getUTCMonth() === dob.getUTCMonth() && today.getUTCDate() >= dob.getUTCDate());
  return today.getUTCFullYear() - dob.getUTCFullYear() - (birthdayPassed ? 0 : 1);
};

/** Throws when this date of birth is not allowed for this gender ("M", "F" or not yet chosen). */
const checkDob = (value, gender) => {
  const dob = new Date(value);
  if (value === null || value === "" || Number.isNaN(dob.getTime())) throw new Error("Please enter a valid date of birth.");
  const age = ageOn(dob);
  const min = MIN_AGE[gender] || MIN_AGE.F;
  if (age < min) throw new Error(`You must be at least ${min} years old to create a profile.`);
  if (age > MAX_AGE) throw new Error("Please enter a valid date of birth.");
};

module.exports = { checkDob };
