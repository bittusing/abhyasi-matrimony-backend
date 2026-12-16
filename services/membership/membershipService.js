const userSchema = require("../../schemas/user.schema");
const paymentAuditSchema = require("../../schemas/payment.audit.schema");
const { FEATURES, COUNT_KEYS, FLAG_KEYS } = require("./planFeatures");

const DAY = 24 * 60 * 60 * 1000;

/** Adds calendar months, keeping to the last day when the target month is shorter (31 Jan + 1 = 28/29 Feb). */
function addMonths(date, months) {
  const result = new Date(date);
  const day = result.getDate();
  result.setDate(1);
  result.setMonth(result.getMonth() + months);
  const lastDay = new Date(result.getFullYear(), result.getMonth() + 1, 0).getDate();
  result.setDate(Math.min(day, lastDay));
  return result;
}

const isActive = (user) => Boolean(user?.memberShipExpiryDate) && new Date(user.memberShipExpiryDate) > new Date();
const hasBenefit = (user, key) => isActive(user) && Boolean(user?.planBenefits?.flags?.[key]);
const balance = (user, key) => (isActive(user) ? user?.balances?.[key] || 0 : 0);

/** Benefits of a plan as members see them. `includeUpcoming` adds features that are not built yet. */
function describeBenefits({ counts, flags } = {}, { includeUpcoming = false } = {}) {
  return FEATURES.filter((f) => includeUpcoming || f.ready)
    .filter((f) => (f.type === "count" ? counts?.[f.key] > 0 : flags?.[f.key]))
    .map((f) => ({ key: f.key, type: f.type, label: f.label, description: f.description, ...(f.type === "count" ? { total: counts[f.key] } : {}) }));
}

function toPublicPlan(plan) {
  const benefits = describeBenefits(plan);
  return {
    _id: plan._id,
    planName: plan.planName,
    duration: plan.duration,
    membershipAmount: plan.membershipAmount,
    currency: plan.currency,
    isPopular: Boolean(plan.isPopular),
    benefits,
    features: benefits.map((b) => (b.type === "count" ? `${b.total} ${b.label}` : b.label)),
  };
}

/** The member's current plan, or null when there is none or it has expired. */
function describeMembership(user) {
  if (!isActive(user)) return null;
  return {
    membership_id: user.membership_id,
    planName: user.planName,
    membershipStartDate: user.membershipStartDate,
    memberShipExpiryDate: user.memberShipExpiryDate,
    daysLeft: Math.ceil((new Date(user.memberShipExpiryDate) - Date.now()) / DAY),
    benefits: describeBenefits(user.planBenefits).map((b) => (b.type === "count" ? { ...b, remaining: balance(user, b.key) } : b)),
  };
}

/**
 * Starts or extends a membership. The plan is copied onto the user, so editing a plan later
 * does not change what existing members paid for.
 * - Active member: time, counts and switched-on features are added to what is left.
 * - Everyone else: starts fresh, leftovers of an expired plan are dropped.
 */
async function activatePlan(userId, plan, { onlyWhenNoneIsRunning = false } = {}) {
  for (let attempt = 0; attempt < 5; attempt++) {
    const user = await userSchema.findById(userId).select("planName memberShipExpiryDate balances planBenefits").lean();
    if (!user) throw new Error("User not found.");
    const active = isActive(user);
    if (active && onlyWhenNoneIsRunning) {
      const until = new Date(user.memberShipExpiryDate).toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Kolkata" });
      throw new Error(`Your ${user.planName || "current"} plan is active until ${until}. You can choose a free plan again after that.`);
    }
    const now = new Date();

    const set = {
      planName: plan.planName,
      membership_id: plan._id,
      membershipStartDate: now,
      memberShipExpiryDate: addMonths(active ? user.memberShipExpiryDate : now, plan.duration),
    };
    const inc = {};
    for (const key of COUNT_KEYS) {
      const granted = plan.counts?.[key] || 0;
      if (active) inc[`balances.${key}`] = granted;
      else set[`balances.${key}`] = granted;
      // "Total" shown next to the remaining count: what was left plus what was just added.
      set[`planBenefits.counts.${key}`] = granted + (active ? user.balances?.[key] || 0 : 0);
    }
    for (const key of FLAG_KEYS) {
      set[`planBenefits.flags.${key}`] = Boolean(plan.flags?.[key] || (active && user.planBenefits?.flags?.[key]));
    }

    // Only write if nobody else changed the membership in between, otherwise read again.
    const updated = await userSchema.findOneAndUpdate(
      { _id: userId, memberShipExpiryDate: user.memberShipExpiryDate ?? null },
      active ? { $set: set, $inc: inc } : { $set: set },
      { new: true }
    );
    if (updated) return updated;
  }
  throw new Error("Could not activate the membership. Please try again.");
}

/** Free plans cannot be stacked: one can be started only when no plan is running. Kept in the payment history as 0. */
async function activateFreePlan(userId, plan) {
  const member = await activatePlan(userId, plan, { onlyWhenNoneIsRunning: true });
  const id = `free_${userId}_${Date.now()}`;
  await paymentAuditSchema.create({
    gateway_type: "FREE",
    gateway_order_id: id,
    order_id: id,
    order_amount: 0,
    order_currency: plan.currency,
    order_status: "PAID",
    user_id: userId,
    activatedAt: new Date(),
    notes: { membership_id: String(plan._id), plan_name: plan.planName, user_id: String(userId) },
  }).catch((error) => console.error("Could not save the free plan in the history:", error.message));
  return member;
}

/**
 * Spends one use of a counted feature. Check and decrement are a single database operation,
 * so two quick taps cannot spend more than the member has.
 * Returns the updated user, or null when nothing was spent.
 */
function spend(userId, key, { match = {}, update = {} } = {}) {
  return userSchema.findOneAndUpdate(
    { _id: userId, memberShipExpiryDate: { $gt: new Date() }, [`balances.${key}`]: { $gt: 0 }, ...match },
    { ...update, $inc: { [`balances.${key}`]: -1 } },
    { new: true }
  );
}

/** Validates plan input from the admin panel. Throws an Error with a readable message. */
function parsePlan(body = {}) {
  const planName = String(body.planName ?? "").trim();
  if (!planName || planName.length > 40) throw new Error("Plan name is required (up to 40 characters).");
  const number = (value, label, min, max, integer = true) => {
    const n = Number(value);
    if (value === "" || value === null || !Number.isFinite(n) || n < min || n > max || (integer && !Number.isInteger(n))) {
      throw new Error(`${label} must be a ${integer ? "whole " : ""}number between ${min} and ${max}.`);
    }
    return n;
  };
  if (!["INR", "USD"].includes(body.currency)) throw new Error("Currency must be INR or USD.");
  const labelOf = (key) => FEATURES.find((f) => f.key === key).label;
  return {
    planName,
    currency: body.currency,
    membershipAmount: number(body.membershipAmount, "Price", 0, 1000000, false),
    duration: number(body.duration, "Duration (months)", 1, 60),
    sortOrder: number(body.sortOrder ?? 0, "Order", 0, 1000),
    isActive: body.isActive !== false,
    isPopular: Boolean(body.isPopular),
    counts: Object.fromEntries(COUNT_KEYS.map((k) => [k, number(body.counts?.[k] ?? 0, labelOf(k), 0, 100000)])),
    flags: Object.fromEntries(FLAG_KEYS.map((k) => [k, Boolean(body.flags?.[k])])),
  };
}

module.exports = { addMonths, isActive, hasBenefit, balance, toPublicPlan, describeMembership, activatePlan, activateFreePlan, spend, parsePlan };
