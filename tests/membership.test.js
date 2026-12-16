// Needs a local MongoDB (run-local.sh starts one). Uses its own throw-away database.
const uri = process.env.MONGO_TEST_URI || "mongodb://127.0.0.1:27019/abhyasi_test";
Object.assign(process.env, { MONGO_URI: uri, RAZORPAY_KEY_ID: "test", RAZORPAY_KEY_SECRET: "test", IS_PROD: "TRUE" });
const { test, before, after, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");
const User = require("../schemas/user.schema");
const Plan = require("../schemas/membershipDetails.schema");
const Audit = require("../schemas/payment.audit.schema");
const ChatInitiation = require("../schemas/chatInitiation.schema");
const membership = require("../services/membership/membershipService");
const paymentService = require("../services/payment/paymentService");
const dashboard = require("../api/dashboardController/dashboard.controller");
const chat = require("../api/chatController/chat.service");
const getUsers = require("../helper_functions/getUsers");
const PersonalDetails = require("../schemas/personalDetails.schema");

let n = 0;
const makeUser = (extra = {}) => User.create({ name: `U${++n}`, heartsId: n, email: `u${n}@example.com`, password: "x", countryCode: "+91", phoneNumber: `90000${10000 + n}`, altMobileNumber: "NA", landline: "NA", isVerified: true, ...extra });
const call = async (handler, req) => {
  const out = { status: 200 };
  const res = { status(c) { out.status = c; return this; }, send(b) { out.body = b; return this; } };
  await handler(req, res);
  return out;
};
const expire = (id) => User.updateOne({ _id: id }, { memberShipExpiryDate: new Date(Date.now() - 1000) });

before(async () => {
  assert.match(uri, /(127\.0\.0\.1|localhost)/);
  await mongoose.connect(uri);
  await mongoose.connection.dropDatabase();
  await Promise.all([Audit.init(), ChatInitiation.init()]);
});
after(async () => { await mongoose.connection.dropDatabase(); await mongoose.disconnect(); });

let plan, basic;
beforeEach(async () => {
  await Plan.deleteMany({});
  plan = (await Plan.create({ planName: "Gold", duration: 1, membershipAmount: 999, currency: "INR", counts: { contactViews: 3 }, flags: { chat: true, profileVisitors: true, goldBadge: true } })).toObject();
  basic = (await Plan.create({ planName: "Basic", duration: 1, membershipAmount: 99, currency: "INR", counts: { contactViews: 1 } })).toObject();
});

test("months are clamped to the end of shorter months", () => {
  assert.equal(membership.addMonths(new Date(2027, 0, 31), 1).getDate(), 28);
  assert.equal(membership.addMonths(new Date(2026, 11, 15), 3).getMonth(), 2);
});

test("renewing adds to what is left; an expired plan's leftovers are dropped", async () => {
  const u = await makeUser();
  const first = await membership.activatePlan(u._id, plan);
  const second = await membership.activatePlan(u._id, basic);
  assert.equal(second.balances.contactViews, 4);
  assert.ok(second.memberShipExpiryDate > first.memberShipExpiryDate);
  assert.equal(second.planBenefits.flags.chat, true, "features already paid for stay on");
  await expire(u._id);
  const third = await membership.activatePlan(u._id, basic);
  assert.equal(third.balances.contactViews, 1);
  assert.equal(third.planBenefits.flags.chat, false);
});

test("parallel unlocks never exceed the plan's contact views", async () => {
  const u = await makeUser();
  await membership.activatePlan(u._id, plan);
  const targets = await Promise.all(Array.from({ length: 8 }, () => makeUser()));
  const results = await Promise.all(targets.map((t) => call(dashboard.unlockProfile, { userId: String(u._id), params: { target_id: String(t._id) } })));
  assert.equal(results.filter((r) => r.status === 200).length, 3);
  const after = await User.findById(u._id).lean();
  assert.equal(after.balances.contactViews, 0);
  assert.equal(after.unlockedProfiles.length, 3);
});

test("unlocking the same profile twice costs one view; no plan means no unlock", async () => {
  const u = await makeUser(), t = await makeUser();
  const req = { userId: String(u._id), params: { target_id: String(t._id) } };
  assert.equal((await call(dashboard.unlockProfile, req)).body.err.redirectToMembership, true);
  await membership.activatePlan(u._id, plan);
  const both = await Promise.all([call(dashboard.unlockProfile, req), call(dashboard.unlockProfile, req)]);
  assert.deepEqual(both.map((r) => r.status).sort(), [200, 400]);
  assert.equal((await User.findById(u._id)).balances.contactViews, 2);
  await expire(u._id);
  const other = await makeUser();
  assert.equal((await call(dashboard.unlockProfile, { ...req, params: { target_id: String(other._id) } })).status, 400);
});

test("a paid order activates exactly one membership, only for its owner", async () => {
  const u = await makeUser(), thief = await makeUser();
  paymentService.verifyPayment = async (id) => ({ orderId: id, orderStatus: "PAID", orderAmount: 999, orderCurrency: "INR", receipt: "r1", notes: { membership_id: String(plan._id), user_id: String(u._id) } });
  const req = { userId: String(u._id), params: { orderID: "order_1" } };
  assert.equal((await call(dashboard.verifyPayment, { ...req, userId: String(thief._id) })).status, 400);
  const results = await Promise.all([1, 2, 3].map(() => call(dashboard.verifyPayment, req)));
  assert.ok(results.some((r) => r.status === 200));
  await call(dashboard.verifyPayment, req);
  const after = await User.findById(u._id);
  assert.equal(after.balances.contactViews, 3);
  assert.ok(after.memberShipExpiryDate < Date.now() + 32 * 864e5);
  assert.equal((await User.findById(thief._id)).memberShipExpiryDate, null);
  assert.equal(await Audit.countDocuments({ gateway_order_id: "order_1" }), 1);
});

test("an unpaid order activates nothing, and gateway errors are reported, not thrown", async () => {
  const u = await makeUser();
  paymentService.verifyPayment = async (id) => ({ orderId: id, orderStatus: "CREATED", notes: { membership_id: String(plan._id), user_id: String(u._id) } });
  assert.equal((await call(dashboard.verifyPayment, { userId: String(u._id), params: { orderID: "order_2" } })).status, 400);
  assert.equal((await User.findById(u._id)).memberShipExpiryDate, null);
  paymentService.createOrder = async () => { throw Object.assign(new Error("bad key"), { statusCode: 401 }); };
  assert.equal((await call(dashboard.buyMembership, { userId: String(u._id), params: { id: String(plan._id) } })).status, 500);
});

test("chat needs a plan to start, replying is free", async () => {
  const paid = await makeUser(), free = await makeUser();
  await membership.activatePlan(paid._id, plan);
  await assert.rejects(chat.sendMessage(String(free._id), String(paid._id), "Hi"), /membership plan/);
  await chat.sendMessage(String(paid._id), String(free._id), "Hello");
  assert.equal((await chat.checkChatAccess(String(free._id), String(paid._id))).canChat, true);
  const noChat = await makeUser();
  await membership.activatePlan(noChat._id, basic);
  assert.equal((await chat.checkChatAccess(String(noChat._id), String(free._id))).reason, "not_in_plan");

  // A block ends the conversation for both sides.
  await User.updateOne({ _id: free._id }, { blockList: [String(paid._id)] });
  assert.equal((await chat.checkChatAccess(String(paid._id), String(free._id))).reason, "unavailable");
  assert.equal((await chat.checkChatAccess(String(free._id), String(paid._id))).reason, "blocked");
});

test("a free plan starts at once, and cannot be taken again while one is running", async () => {
  const free = await Plan.create({ planName: "1 Month", duration: 1, membershipAmount: 0, currency: "INR", counts: { contactViews: 5 }, flags: { chat: true } });
  const u = await makeUser();
  const buy = () => call(dashboard.buyMembership, { userId: String(u._id), params: { id: String(free._id) } });
  const results = await Promise.all([buy(), buy(), buy()]);
  assert.deepEqual(results.map((r) => r.status).sort(), [200, 400, 400]);
  assert.equal(results.find((r) => r.status === 200).body.activated, true);
  assert.equal((await User.findById(u._id)).balances.contactViews, 5);
  assert.equal(await Audit.countDocuments({ user_id: u._id, gateway_type: "FREE" }), 1);
  await expire(u._id);
  assert.equal((await buy()).status, 200);
});

test("visitors list is part of the plan", async () => {
  const u = await makeUser({ visitors: ["a", "b"] });
  const locked = await call(dashboard.getProfileVisitors, { userId: String(u._id) });
  assert.equal(locked.status, 403);
  assert.equal(locked.body.err.count, 2);
});

test("badges describe the listed member, not the viewer", async () => {
  const viewer = await makeUser(), gold = await makeUser({ kycStatus: "verified" }), plain = await makeUser();
  await membership.activatePlan(gold._id, plan);
  for (const u of [gold, plain]) await PersonalDetails.create({ clientID: u._id, gender: "F", dob: new Date(1995, 1, 1) });
  const list = await getUsers.getListView([String(gold._id), String(plain._id)], String(viewer._id), "ignoreInterestData");
  const by = (u) => list.find((p) => String(p.clientID) === String(u._id));
  assert.deepEqual([by(gold).goldBadge, by(gold).isVerified], [true, true]);
  assert.deepEqual([by(plain).goldBadge, by(plain).isVerified], [false, false]);
});

test("contact details stay hidden until unlocked", async () => {
  const u = await makeUser(), t = await makeUser({ alternateEmail: "alt@example.com", altMobileNumber: "9111111111", landline: "0522" });
  for (const x of [u, t]) await PersonalDetails.create({ clientID: x._id, gender: "F", dob: new Date(1995, 1, 1) });
  const req = { userId: String(u._id), params: { target_id: String(t._id) } };
  const r = await call(dashboard.getDetailView1, req);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(Object.values(r.body.data.contact).filter(Boolean), []);
  await membership.activatePlan(u._id, plan);
  await call(dashboard.unlockProfile, req);
  assert.equal((await call(dashboard.getDetailView1, req)).body.data.contact.altMobileNumber, "9111111111");
});

test("features that are not built yet are hidden from members", () => {
  const shown = membership.toPublicPlan({ ...plan, counts: { contactViews: 3, kundliMatches: 5 } });
  assert.deepEqual(shown.features, ["3 Contact views", "Unlimited chat", "Profile visitors", "Gold badge"]);
});

test("plan input is validated", () => {
  const ok = { planName: "A", currency: "INR", membershipAmount: 10, duration: 1 };
  assert.equal(membership.parsePlan(ok).counts.contactViews, 0);
  assert.equal(membership.parsePlan({ ...ok, membershipAmount: 0 }).membershipAmount, 0, "plans can be free");
  for (const bad of [{ planName: "" }, { duration: 0 }, { duration: 1.5 }, { membershipAmount: "" }, { membershipAmount: -1 }, { currency: "EUR" }, { counts: { contactViews: -1 } }]) {
    assert.throws(() => membership.parsePlan({ ...ok, ...bad }));
  }
});
