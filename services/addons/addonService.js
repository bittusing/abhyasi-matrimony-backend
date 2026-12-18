const crypto = require("crypto");
const mongoose = require("mongoose");
const AddonPack = require("../../schemas/addonPack.schema");
const AddonPurchase = require("../../schemas/addonPurchase.schema");
const userSchema = require("../../schemas/user.schema");
const paymentAuditSchema = require("../../schemas/payment.audit.schema");
const membershipService = require("../membership/membershipService");
const { currencyForMember } = require("../../helper_functions/money");

const TYPES = ["spotlight", "kundli", "superInterest"];
/** The balance each pack type adds to (plan balances and add-on balances use the same names). */
const KEY_OF = { spotlight: "spotlights", kundli: "kundliMatches", superInterest: "superInterests" };
const BALANCE_OF = Object.fromEntries(Object.entries(KEY_OF).map(([type, key]) => [type, `addonBalances.${key}`]));
/** "3 spotlights", "1 Kundli match", "20 super interests" */
const WORDS = { spotlight: ["spotlight", "spotlights"], kundli: ["Kundli match", "Kundli matches"], superInterest: ["super interest", "super interests"] };
const describe = (type, n) => `${n} ${(WORDS[type] || ["item", "items"])[n === 1 ? 0 : 1]}`;

/** What a member can still use of a counted feature: what is left in the plan plus what was bought. */
const left = (user, key) => membershipService.balance(user, key) + (user?.addonBalances?.[key] || 0);
const balancesOf = (user) => ({ spotlights: left(user, "spotlights"), kundliMatches: left(user, "kundliMatches"), superInterests: left(user, "superInterests") });
const BALANCE_FIELDS = "memberShipExpiryDate balances addonBalances";

/**
 * Uses one of a counted feature: from the plan first, otherwise from bought packs.
 * `match` and `update` are added to the same single database operation. Returns the updated user, or null.
 */
async function spendOne(userId, key, { match = {}, update = {} } = {}) {
  return (
    (await membershipService.spend(userId, key, { match, update })) ||
    (await userSchema.findOneAndUpdate(
      { _id: userId, [`addonBalances.${key}`]: { $gt: 0 }, ...match },
      { ...update, $inc: { [`addonBalances.${key}`]: -1 } },
      { new: true }
    ))
  );
}

const fail = (message, status = 400) => Object.assign(new Error(message), { status });
/** The price a member pays: rupees in India, dollars abroad. null when the pack has no price in that currency. */
const priceIn = (pack, currency) => (currency === "USD" ? (pack.priceUsd > 0 ? pack.priceUsd : null) : pack.price);
const toPublic = (p, currency = "INR") => ({ _id: p._id, type: p.type, title: p.title, quantity: p.quantity, price: priceIn(p, currency), currency, description: p.description });

/** Packs on sale, priced in `currency`. Packs without a dollar price are not shown to members abroad. */
function listActive(type, currency = "INR") {
  return AddonPack.find({ ...(type ? { type } : {}), active: true })
    .sort({ sortOrder: 1, price: 1 })
    .lean()
    .then((packs) => packs.filter((p) => priceIn(p, currency) !== null).map((p) => toPublic(p, currency)));
}

/** Spotlights a member can still start: what is left in the plan plus what was bought on its own. */
function spotlightsLeft(user) {
  return left(user, "spotlights");
}

/** Every pack on sale, and what the member has left of each feature. */
async function packsInfo(userId) {
  const currency = await currencyForMember(userId);
  const [user, packs] = await Promise.all([userSchema.findById(userId).select(BALANCE_FIELDS).lean(), listActive(undefined, currency)]);
  if (!user) throw fail("User not found.", 404);
  return { packs, balances: balancesOf(user) };
}

async function spotlightInfo(userId) {
  const currency = await currencyForMember(userId);
  const [user, packs] = await Promise.all([
    userSchema.findById(userId).select("isVerified spotlightUntil memberShipExpiryDate balances addonBalances").lean(),
    listActive("spotlight", currency),
  ]);
  if (!user) throw fail("User not found.", 404);
  const running = user.spotlightUntil && new Date(user.spotlightUntil) > new Date();
  return { packs, spotlightsLeft: spotlightsLeft(user), spotlightUntil: running ? user.spotlightUntil : null, isVerified: Boolean(user.isVerified) };
}

/** Creates the Razorpay order for a pack and remembers it, so it can be credited once paid. */
async function createOrder(userId, packId, paymentService) {
  const pack = mongoose.isValidObjectId(packId) ? await AddonPack.findById(packId).lean() : null;
  if (!pack || !pack.active) throw fail("This pack is not available any more.");
  const [user, currency] = await Promise.all([userSchema.findById(userId).select("name email phoneNumber countryCode").lean(), currencyForMember(userId)]);
  if (!user) throw fail("User session invalid. Please login again.", 401);
  const price = priceIn(pack, currency);
  if (price === null) throw fail("This pack is not available in your country yet.");

  const receipt = `addon_${Date.now()}`;
  const order = await paymentService.createOrder({
    amount: price,
    currency,
    orderId: receipt,
    customer: { customer_id: String(user._id), customer_name: user.name, customer_email: user.email, customer_phone: currency === "INR" ? user.phoneNumber : `${user.countryCode || ""}${user.phoneNumber}` },
    notes: { addon_pack_id: String(pack._id), type: pack.type, plan_name: pack.title, user_id: String(user._id), description: `Abhyasi Matrimony ${pack.title}` },
  });
  await AddonPurchase.create({ userId, packId: pack._id, type: pack.type, title: pack.title, quantity: pack.quantity, amount: price, currency, orderId: order.orderId });
  return { orderId: order.orderId, amount: order.amount, currency: order.currency || currency, keyId: order.keyId, receipt, pack: toPublic(pack, currency) };
}

function validSignature(orderId, paymentId, signature) {
  const secret = process.env.RAZORPAY_KEY_SECRET;
  if (!secret || typeof signature !== "string" || !/^[0-9a-f]{64}$/i.test(signature)) return false;
  const expected = crypto.createHmac("sha256", secret).update(`${orderId}|${paymentId}`).digest("hex");
  return crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(signature.toLowerCase()));
}

/**
 * Checks Razorpay's signature for a finished payment and credits the pack.
 * The order is claimed first (created -> paid), so the same payment is never credited twice.
 */
async function verify(userId, { orderId, paymentId, signature } = {}) {
  if (typeof orderId !== "string" || typeof paymentId !== "string" || !orderId || !paymentId) throw fail("Payment details are missing.");
  if (!validSignature(orderId, paymentId, signature)) throw fail("The payment could not be verified. If money was taken, please contact support.");

  const claimed = await AddonPurchase.findOneAndUpdate(
    { orderId, userId, status: "created" },
    { status: "paid", paymentId, paidAt: new Date() },
    { new: true }
  ).lean();
  if (!claimed) {
    const existing = await AddonPurchase.findOne({ orderId, userId }).lean();
    if (!existing) throw fail("This order was not found.", 404);
    const user = await userSchema.findById(userId).select("memberShipExpiryDate balances addonBalances").lean();
    return { already: true, purchase: existing, spotlightsLeft: spotlightsLeft(user), balances: balancesOf(user), text: describe(existing.type, existing.quantity) };
  }

  let user;
  try {
    user = await userSchema.findByIdAndUpdate(userId, { $inc: { [BALANCE_OF[claimed.type]]: claimed.quantity } }, { new: true })
      .select("memberShipExpiryDate balances addonBalances").lean();
    if (!user) throw fail("User not found.", 404);
  } catch (error) {
    await AddonPurchase.updateOne({ _id: claimed._id }, { status: "created", paymentId: null, paidAt: null });
    throw error;
  }

  await paymentAuditSchema.updateOne(
    { gateway_order_id: orderId },
    {
      $set: {
        gateway_type: "RAZORPAY",
        order_id: orderId,
        order_amount: claimed.amount,
        order_currency: claimed.currency,
        order_status: "PAID",
        user_id: userId,
        activatedAt: new Date(),
        payment_details: { paymentId },
        notes: { addon_pack_id: String(claimed.packId), type: claimed.type, plan_name: claimed.title, quantity: claimed.quantity, user_id: String(userId) },
        timeStamp: new Date(),
      },
    },
    { upsert: true }
  ).catch((error) => console.error("Could not save the add-on payment in the history:", error.message));

  return { already: false, purchase: claimed, spotlightsLeft: spotlightsLeft(user), balances: balancesOf(user), text: describe(claimed.type, claimed.quantity) };
}

// ---- admin ----

function parsePack(body = {}, { partial = false } = {}) {
  const out = {};
  const has = (k) => body[k] !== undefined;
  const number = (value, label, min, max) => {
    const n = Number(value);
    if (value === "" || value === null || !Number.isInteger(n) || n < min || n > max) throw fail(`${label} must be a whole number between ${min} and ${max}.`);
    return n;
  };
  if (!partial || has("type")) {
    const type = body.type ?? "spotlight";
    if (!TYPES.includes(type)) throw fail(`Type must be one of: ${TYPES.join(", ")}.`);
    out.type = type;
  }
  if (!partial || has("title")) {
    const title = String(body.title ?? "").trim();
    if (!title || title.length > 60) throw fail("Title is required (up to 60 characters).");
    out.title = title;
  }
  if (!partial || has("quantity")) out.quantity = number(body.quantity, "Quantity", 1, 100);
  if (!partial || has("price")) out.price = number(body.price, "Price (₹)", 1, 100000);
  if (!partial || has("priceUsd")) {
    // Dollars may have cents (9.99). Empty or 0 means members abroad cannot buy the pack.
    const raw = body.priceUsd;
    const n = raw === "" || raw === null || raw === undefined ? 0 : Number(raw);
    if (!Number.isFinite(n) || n < 0 || n > 10000 || Math.round(n * 100) !== n * 100) throw fail("Price ($) must be between 0 and 10000, with at most 2 decimals.");
    out.priceUsd = n > 0 ? n : null;
  }
  if (!partial || has("description")) {
    const description = String(body.description ?? "").trim();
    if (description.length > 200) throw fail("Description can be up to 200 characters.");
    out.description = description;
  }
  if (!partial || has("active")) out.active = body.active === undefined ? true : Boolean(body.active);
  if (!partial || has("sortOrder")) out.sortOrder = number(body.sortOrder ?? 0, "Order", 0, 1000);
  return out;
}

const adminList = () => AddonPack.find({}).sort({ type: 1, sortOrder: 1, price: 1 }).lean();
const adminCreate = (body) => AddonPack.create(parsePack(body)).then((p) => p.toObject());

async function adminUpdate(id, body) {
  if (!mongoose.isValidObjectId(id)) throw fail("Pack not found.", 404);
  const pack = await AddonPack.findByIdAndUpdate(id, { $set: parsePack(body, { partial: true }) }, { new: true }).lean();
  if (!pack) throw fail("Pack not found.", 404);
  return pack;
}

/** Packs are switched off, not removed: past purchases still point at them. */
async function adminDeactivate(id) {
  return adminUpdate(id, { active: false });
}

/**
 * Purchases for the admin, newest first. `status`: paid, created (not completed) or failed; anything else means all.
 * Returns { purchases, total, page, limit }.
 */
async function adminPurchases({ page, limit, status } = {}) {
  const size = Math.min(100, Math.max(1, parseInt(limit, 10) || 20));
  const number = Math.max(1, parseInt(page, 10) || 1);
  const filter = ["paid", "created", "failed"].includes(status) ? { status } : {};
  const [rows, total] = await Promise.all([
    AddonPurchase.find(filter).sort({ createdAt: -1 }).skip((number - 1) * size).limit(size).lean(),
    AddonPurchase.countDocuments(filter),
  ]);
  const users = await userSchema.find({ _id: { $in: [...new Set(rows.map((r) => String(r.userId)))] } }).select("name heartsId").lean();
  const byId = new Map(users.map((u) => [String(u._id), u]));
  const purchases = rows.map((r) => ({ ...r, member: byId.has(String(r.userId)) ? { name: byId.get(String(r.userId)).name, heartsId: byId.get(String(r.userId)).heartsId } : null }));
  return { purchases, total, page: number, limit: size };
}

module.exports = { TYPES, KEY_OF, left, balancesOf, spendOne, packsInfo, listActive, spotlightInfo, spotlightsLeft, createOrder, verify, validSignature, parsePack, adminList, adminCreate, adminUpdate, adminDeactivate, adminPurchases };
