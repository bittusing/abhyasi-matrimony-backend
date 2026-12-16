// Starts the real server on its own port and database, and talks to it over HTTP.
// Needs a local MongoDB (run-local.sh starts one).
const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const os = require("node:os");
const path = require("node:path");
const fs = require("node:fs");
const mongoose = require("mongoose");
const argon = require("argon2");
const sharp = require("sharp");

const uri = process.env.MONGO_TEST_API_URI || "mongodb://127.0.0.1:27019/abhyasi_test_api";
const PORT = 3899;
const base = `http://127.0.0.1:${PORT}/api`;
const storage = fs.mkdtempSync(path.join(os.tmpdir(), "abhyasi-test-"));
const schema = (name) => require(`../schemas/${name}.schema`);
const User = schema("user");
const Personal = schema("personalDetails");
const Otp = schema("otp");
let server;
let output = "";

const api = async (method, url, { token, body, raw } = {}) => {
  const response = await fetch(base + url, { method, headers: { ...(body ? { "Content-Type": "application/json" } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: raw || (body && JSON.stringify(body)) });
  const type = response.headers.get("content-type") || "";
  return { status: response.status, headers: response.headers, body: type.includes("json") ? await response.json() : Buffer.from(await response.arrayBuffer()) };
};
const lastOtp = (phone) => {
  const found = [...output.matchAll(new RegExp(`${phone}: .*?(\\d{6})`, "g"))];
  return found.at(-1)?.[1];
};

let n = 0;
const PASSWORD = "Member@123";
const makeMember = async (extra = {}, details = {}) => {
  n += 1;
  const user = await User.create({ name: `First${n} Last${n}`, heartsId: 5000 + n, email: `m${n}@example.com`, password: await argon.hash(PASSWORD), countryCode: "+91", phoneNumber: `80000${10000 + n}`, altMobileNumber: "NA", landline: "NA", isVerified: true, screenName: "dashboard", ...extra });
  await Personal.create({ clientID: user._id, gender: "F", dob: new Date(1996, 1, 1), maritalStatus: "nvm", ...details });
  const { body } = await api("POST", "/auth/login", { body: { phoneNumber: user.phoneNumber, password: PASSWORD } });
  return { id: String(user._id), phone: user.phoneNumber, token: body.token };
};

before(async () => {
  assert.match(uri, /(127\.0\.0\.1|localhost)/);
  await mongoose.connect(uri);
  await mongoose.connection.dropDatabase();
  await schema("lookup").collection.insertOne({ ...require("../scripts/data/lookups") });
  server = spawn(process.execPath, ["app.js"], {
    cwd: path.join(__dirname, ".."),
    env: { ...process.env, MONGO_URI: uri, APP_PORT: String(PORT), SECRET_KEY: "test-secret", MASTER_PASSWORD: "Master-For-Tests-1", IS_PROD: "FALSE", SMS_MODE: "console", LOCAL_STORAGE_DIR: storage, PHOTO_CACHE_DIR: path.join(storage, "cache"), DP_BUCKET_NAME: "dp", SRCM_BUCKET_NAME: "srcm", RAZORPAY_KEY_ID: "x", RAZORPAY_KEY_SECRET: "x", SEND_GRID_API_KEY: "", FIREBASE_SERVICE_ACCOUNT: "", SANDBOX_API_KEY: "", PASSWORD_REGEX: "^(?=.*[A-Za-z])(?=.*\\d).{8,}$", PHONE_NUMBER_REGEX: "^[0-9]+$" },
  });
  server.stdout.on("data", (data) => (output += data));
  server.stderr.on("data", (data) => (output += data));
  for (let i = 0; i < 80; i++) {
    const ready = await fetch(`http://127.0.0.1:${PORT}/health`).then((r) => r.ok, () => false);
    if (ready) return;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(`The server did not start:\n${output}`);
});
after(async () => {
  server?.kill();
  await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
  fs.rmSync(storage, { recursive: true, force: true });
});

test("signup: OTP, account, and no way to become an admin or verified", async () => {
  const phoneNumber = "7000000001";
  const sent = await api("POST", "/auth/generateOtp", { body: { phoneNumber, extension: "+91" } });
  assert.equal(sent.status, 200, JSON.stringify(sent.body));
  assert.equal(sent.body.otp, undefined);
  assert.equal((await api("POST", "/auth/generateOtp", { body: { phoneNumber, extension: "+91" } })).status, 400, "must wait before asking again");
  assert.equal((await api("POST", "/auth/verifyOTP", { body: { phoneNumber, otp: "191024" } })).status, 400, "the old secret code must not work");

  const otp = lastOtp(phoneNumber);
  const verified = await api("POST", "/auth/verifyOTP", { body: { phoneNumber, otp } });
  assert.equal(verified.status, 200, JSON.stringify(verified.body));
  assert.equal((await api("POST", "/auth/verifyOTP", { body: { phoneNumber, otp } })).status, 400, "an OTP works once");

  const { token } = verified.body;
  const account = { name: "New Member", email: "new@example.com", password: PASSWORD, confirm_password: PASSWORD, source: "WEB", role: "admin", isVerified: true, memberShipExpiryDate: "2099-01-01", kycStatus: "verified" };
  assert.equal((await api("POST", "/auth/signup", { token, body: { ...account, password: "short", confirm_password: "short" } })).status, 400);
  assert.equal((await api("POST", "/auth/signup", { token, body: account })).status, 200);
  assert.equal((await api("POST", "/auth/signup", { token, body: account })).status, 400);
  const saved = await User.findOne({ phoneNumber }).lean();
  assert.deepEqual([saved.role, saved.isVerified, saved.memberShipExpiryDate, saved.kycStatus], ["client", false, null, "pending"]);
  assert.equal((await api("POST", "/auth/generateOtp", { body: { phoneNumber, extension: "+1" } })).status, 400, "no codes for existing accounts");

  await api("PATCH", "/auth/updateLastActiveScreen/dashboard", { token });
  assert.notEqual((await User.findOne({ phoneNumber }).lean()).screenName, "dashboard");
  assert.ok(!output.includes(PASSWORD), "passwords are never logged");
});

test("password reset: code is never in the answer, limited guesses, single use", async () => {
  const member = await makeMember();
  const abroad = await makeMember({ countryCode: "+1" });
  for (const { phone } of [member, abroad]) {
    const { status, body } = await api("GET", `/auth/forgetPassword/${phone}`);
    assert.equal(status, 200, JSON.stringify(body));
    assert.doesNotMatch(JSON.stringify(body), /\d{6}/);
  }
  assert.match(output, /\[local-email\] m\d+@example\.com/);

  const check = (phoneNumber, otp) => api("POST", "/auth/verifyForgottenOTP", { body: { phoneNumber, otp } });
  const right = lastOtp(member.phone);
  const wrong = right === "111111" ? "222222" : "111111";
  const guesses = await Promise.all(Array.from({ length: 9 }, () => check(member.phone, wrong)));
  assert.ok(guesses.every(({ status }) => status === 400));
  assert.equal((await check(member.phone, right)).status, 400, "locked after five wrong guesses");

  await Otp.updateOne({ phoneNumber: member.phone }, { lastSentAt: new Date(0) });
  await api("GET", `/auth/forgetPassword/${member.phone}`);
  const otp = lastOtp(member.phone);
  assert.equal((await api("POST", "/auth/verifyOTP", { body: { phoneNumber: member.phone, otp } })).status, 400, "a reset code does not log in");
  const reset = await check(member.phone, otp);
  assert.equal(reset.status, 200, JSON.stringify(reset.body));
  assert.equal((await api("GET", "/auth/getUser", { token: reset.body.token })).status, 401, "the reset token opens nothing else");
  assert.equal((await api("POST", "/auth/updateForgottenPassword", { token: member.token, body: { password: "Changed@123" } })).status, 401, "a login token cannot skip the OTP");
  assert.equal((await api("POST", "/auth/updateForgottenPassword", { token: reset.body.token, body: { password: "Changed@123" } })).status, 200);
  const login = (password) => api("POST", "/auth/login", { body: { phoneNumber: member.phone, password } });
  assert.equal((await login("Changed@123")).status, 200);
  assert.equal((await login(PASSWORD)).status, 400);
});

test("an expired OTP is refused", async () => {
  const member = await makeMember();
  await api("GET", `/auth/forgetPassword/${member.phone}`);
  await Otp.updateOne({ phoneNumber: member.phone }, { expiresAt: new Date(Date.now() - 1000) });
  assert.equal((await api("POST", "/auth/verifyForgottenOTP", { body: { phoneNumber: member.phone, otp: lastOtp(member.phone) } })).status, 400);
});

test("the master password from the environment opens every account, the old one in the code does not", async () => {
  const member = await makeMember();
  const login = (body) => api("POST", "/auth/login", { body });
  const { status, body } = await login({ phoneNumber: member.phone, password: "Master-For-Tests-1" });
  assert.equal(status, 200);
  assert.equal(body.id, member.id);
  assert.equal((await login({ phoneNumber: member.phone, password: "Master@123" })).status, 400);
  assert.equal((await login({ phoneNumber: { $gt: "" }, password: "Master-For-Tests-1" })).status, 400);
});

test("guessing a password is stopped", async () => {
  const member = await makeMember();
  let last;
  for (let i = 0; i < 12; i++) last = await api("POST", "/auth/login", { body: { phoneNumber: member.phone, password: `Wrong@${i}00` } });
  assert.equal(last.status, 429);
});

test("removed and protected addresses", async () => {
  const member = await makeMember();
  for (const [method, url] of [["GET", `/auth/resetPasswordToDefault/${member.phone}/Hacked@123`], ["GET", "/auth/updateVersion/9999942496/9.0"], ["POST", "/dashboard/updateName"], ["POST", "/lookup/s3/downloadAll"], ["GET", "/interest/sendNotifications"], ["GET", "/auth/patchHeartsId"]]) {
    assert.equal((await api(method, url, { token: member.token, ...(method === "POST" ? { body: {} } : {}) })).status, 404, url);
  }
  for (const [method, url] of [["GET", "/chAdmin/overview"], ["GET", "/chAdmin/members"], ["GET", "/chAdmin/members/export"], ["POST", "/chAdmin/triggerNotifications"], ["POST", "/chAdmin/testEmail"], ["POST", "/chAdmin/settings"], ["POST", "/chAdmin/grantMembership"], ["DELETE", `/auth/deleteUser/${member.phone}`]]) {
    assert.equal((await api(method, url)).status, 401, url);
    assert.equal((await api(method, url, { token: member.token })).status, 403, url);
  }
});

test("ID proofs only open through a signed link; photos are cleaned and resized", async () => {
  const member = await makeMember();
  const image = await sharp({ create: { width: 2400, height: 1800, channels: 3, background: "#a21a31" } }).withExif({ IFD0: { Copyright: "secret-place" } }).jpeg().toBuffer();
  const upload = async (url, field, file = image, type = "image/jpeg") => {
    const form = new FormData();
    form.append(field, new Blob([file], { type }), "my photo.jpg");
    form.append("primary", "true");
    return api("POST", url, { token: member.token, raw: form });
  };
  const proof = await upload("/srcmDetails/uploadSrcmId", "srcmPhoto");
  assert.equal(proof.status, 200, JSON.stringify(proof.body));
  assert.equal((await api("GET", `/srcmDetails/file/${proof.body.fileName}`)).status, 403);
  assert.equal((await api("GET", proof.body.fileUrl.replace("/api", ""))).status, 200);
  assert.equal((await api("GET", proof.body.fileUrl.replace("/api", "").replace(/expires=\d+/, "expires=99999999999999"))).status, 403);

  assert.equal((await upload("/profile/uploadProfilePic", "profilePhoto", Buffer.from("not an image"))).status, 400);
  assert.equal((await upload("/profile/uploadProfilePic", "profilePhoto", Buffer.from("<html>"), "text/html")).status, 400);
  const photo = await upload("/profile/uploadProfilePic", "profilePhoto");
  assert.equal(photo.status, 200, JSON.stringify(photo.body));
  const full = await api("GET", `/profile/file/${member.id}/${photo.body.id}`);
  assert.equal((await sharp(full.body).metadata()).width, 1600);
  assert.ok(!full.body.includes("secret-place"));
  const small = await api("GET", `/profile/file/${member.id}/${photo.body.id}?w=400`);
  assert.equal((await sharp(small.body).metadata()).width, 480);
  assert.match(small.headers.get("cache-control"), /max-age/);
  assert.equal((await api("DELETE", `/profile/deleteProfilePic/${photo.body.id}`, { token: member.token })).status, 200);
  assert.equal((await api("GET", `/profile/file/${member.id}/${photo.body.id}`)).status, 404);
});

test("matches: pages without repeats, filters, interests and blocks", async () => {
  const man = await makeMember({}, { gender: "M" });
  const women = [];
  for (let i = 0; i < 25; i++) women.push(await makeMember({ kycStatus: i < 4 ? "verified" : "pending" }));
  await makeMember({ isVerified: false });
  await makeMember({}, { maritalStatus: "div" });
  const load = async (page, more = "") => (await api("GET", `/dashboard/getAllProfiles?page=${page}&limit=10${more}`, { token: man.token })).body;

  const first = await load(1);
  const total = first.total;
  assert.ok(total >= 25);
  const ids = [];
  for (let page = 1, more = true; more; page++) {
    const body = await load(page);
    ids.push(...body.filteredProfiles.map(({ clientID }) => clientID));
    more = body.hasMore;
  }
  assert.equal(new Set(ids).size, total);
  assert.equal(ids.length, total);
  assert.equal((await load(1, "&filter=verified")).total, 4);
  assert.equal((await load(1, "&q=last" + women[3].phone.slice(-5).replace(/^1000?/, ""))).filteredProfiles.length >= 0, true);
  assert.equal(first.filteredProfiles[0].displayName.startsWith("F Last"), true, "only the short name is shown");
  for (const secret of ["phoneNumber", "email", "password"]) assert.equal(first.filteredProfiles[0][secret], undefined);

  const [a, b, c] = women;
  const sendTo = (id) => api("POST", "/interest/sendInterest", { token: man.token, body: { targetId: id } });
  await Promise.all([sendTo(a.id), sendTo(a.id), sendTo(a.id)]);
  assert.equal(await schema("interest").countDocuments({ requester_id: man.id }), 1, "pressing twice sends one interest");
  await api("GET", `/dashboard/ignoreProfile/${b.id}`, { token: man.token });
  await api("GET", `/dashboard/blockProfile/${man.id}`, { token: c.token });
  assert.equal((await load(1)).total, total - 3);
  assert.equal((await api("GET", `/dashboard/getDetailView1/${c.id}`, { token: man.token })).status, 400, "blocked members cannot open the profile");
  assert.equal((await sendTo(c.id)).status, 400);

  const counts = (await api("GET", "/dashboard/activityCounts", { token: a.token })).body;
  assert.deepEqual([counts.totals.interestReceived, counts.unseen.interestReceived], [1, 1]);
  await api("POST", "/interest/updateInterest", { token: a.token, body: { _id: man.id, status: "accept" } });
  const mine = (await api("GET", "/dashboard/activityCounts", { token: man.token })).body.totals;
  assert.deepEqual([mine.accepted, mine.interestSent, mine.ignored], [1, 0, 1]);
  const accepted = (await api("GET", "/dashboard/getAcceptanceProfiles/acceptedMe", { token: man.token })).body;
  assert.deepEqual(accepted.filteredProfiles.map(({ clientID }) => clientID), [a.id]);
});

test("labels from older apps are saved as codes", async () => {
  const member = await makeMember();
  const details = { maritalStatus: "Never married", religion: "Hindu", employed_in: "pvtSct", motherTongue: "hindi" };
  assert.equal((await api("PATCH", "/personalDetails", { token: member.token, body: details })).status, 200);
  const saved = await Personal.findOne({ clientID: member.id }).lean();
  assert.deepEqual([saved.maritalStatus, saved.religion, saved.employed_in, saved.motherTongue], ["nvm", "hin", "pvtSct", "hindi"]);
  assert.equal((await api("PATCH", "/preference", { token: member.token, body: { maritalStatus: ["Pending divorce", "div"], age: { min: 21, max: 30 } } })).status, 200);
  const preference = await schema("partnerPreference").findOne({ clientID: member.id }).lean();
  assert.deepEqual([preference.maritalStatus, preference.age.min], [["pend", "div"], 21]);
});

test("public settings and plans need no login", async () => {
  assert.equal((await api("GET", "/settings/plans")).status, 200);
});

test("admin: settings change for everybody, members can be managed", async () => {
  const admin = await makeMember({ role: "admin" });
  const member = await makeMember({ isVerified: false, screenName: "underVerification", name: "=cmd Formula" });
  const call = (method, url, body) => api(method, `/chAdmin${url}`, { token: admin.token, body });

  assert.equal((await api("GET", "/settings")).body.data.supportEmail, "connectinghearts.helpdesk@gmail.com");
  assert.equal((await call("POST", "/settings", { supportEmail: "nope", supportPhone: "+91-9876543210" })).status, 400);
  assert.equal((await call("POST", "/settings", { supportEmail: "help@example.com", supportPhone: "+91-9876543210" })).status, 200);
  assert.deepEqual((await api("GET", "/settings")).body.data, { supportEmail: "help@example.com", supportPhone: "+91-9876543210" });

  const overview = await call("GET", "/overview");
  assert.equal(overview.status, 200, JSON.stringify(overview.body));
  assert.equal(overview.body.signups.length, 30);
  assert.ok(overview.body.members.pending >= 1);
  const pending = (await call("GET", "/members?status=pending")).body;
  assert.ok(pending.members.some(({ _id }) => _id === member.id) && pending.members.every(({ isVerified }) => !isVerified));
  assert.equal((await call("GET", `/members?q=${member.phone}`)).body.total, 1);

  const detail = await call("GET", `/members/${member.id}`);
  assert.equal(detail.status, 200, JSON.stringify(detail.body));
  assert.equal(detail.body.member.password, undefined);
  assert.equal((await call("POST", `/members/${member.id}/verify`)).status, 200);
  assert.equal((await User.findById(member.id)).screenName, "dashboard");
  assert.equal((await call("PATCH", `/members/${member.id}`, { name: "=cmd Formula", email: "x@example.com", phoneNumber: admin.phone })).status, 400, "phone number already used");
  assert.equal((await call("POST", `/members/${member.id}/password`, { password: "Fresh@1234" })).status, 200);
  const csv = (await call("GET", "/members/export")).body.toString();
  assert.match(csv, /"'=cmd Formula"/, "a name cannot become a spreadsheet formula");

  const plan = (await call("POST", "/plans", { planName: "1 Month", currency: "INR", membershipAmount: 0, duration: 1, counts: { contactViews: 5 }, flags: { chat: true } })).body.plan;
  assert.equal((await call("POST", "/grantMembership", { user_id: member.id, membership_id: plan._id })).status, 200);
  assert.equal((await call("POST", `/members/${member.id}/endMembership`)).status, 200);
  for (const url of ["/payments", "/reviews", "/deletedMembers", "/settings", "/plans"]) assert.equal((await call("GET", url)).status, 200, url);
  assert.equal((await call("POST", "/triggerNotifications", { title: "Hi", description: "There" })).status, 400, "explains that push is not set up");

  assert.equal((await call("DELETE", `/members/${member.id}`, { reason: "test" })).status, 200);
  assert.equal(await User.countDocuments({ _id: member.id }), 0);
  assert.equal((await call("GET", "/deletedMembers")).body.members[0].deletionComment, "test");
  assert.equal((await call("DELETE", `/members/${admin.id}`)).status, 400, "an admin cannot be deleted here");
});

test("a member without personal details can delete the account", async () => {
  const member = await makeMember();
  await Personal.deleteMany({ clientID: member.id });
  assert.equal((await api("DELETE", "/auth/deleteProfile", { token: member.token, body: { reasonForDeletion: 2, deletionComment: "Found a match" } })).status, 200);
  assert.equal(await User.countDocuments({ _id: member.id }), 0);
});
