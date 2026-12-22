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
const PORT = Number(process.env.TEST_API_PORT) || 3899;
const base = `http://127.0.0.1:${PORT}/api`;
const storage = fs.mkdtempSync(path.join(os.tmpdir(), "abhyasi-test-"));
const schema = (name) => require(`../schemas/${name}.schema`);
const User = schema("user");
const Personal = schema("personalDetails");
const Otp = schema("otp");
let server;
let output = "";

const api = async (method, url, { token, body, raw, headers } = {}) => {
  const response = await fetch(base + url, { method, headers: { ...(body ? { "Content-Type": "application/json" } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}), ...headers }, body: raw || (body && JSON.stringify(body)) });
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
    env: { ...process.env, MONGO_URI: uri, APP_PORT: String(PORT), SECRET_KEY: "test-secret", MATCH_CACHE_SECONDS: "0", MASTER_PASSWORD: "Master-For-Tests-1", IS_PROD: "FALSE", SMS_MODE: "console", API_REQUESTS_PER_MINUTE: "100000", LOCAL_STORAGE_DIR: storage, PHOTO_CACHE_DIR: path.join(storage, "cache"), DP_BUCKET_NAME: "dp", SRCM_BUCKET_NAME: "srcm", RAZORPAY_KEY_ID: "x", RAZORPAY_KEY_SECRET: "x", SEND_GRID_API_KEY: "", FIREBASE_SERVICE_ACCOUNT: "", SANDBOX_API_KEY: "", PASSWORD_REGEX: "^(?=.*[A-Za-z])(?=.*\\d).{8,}$", PHONE_NUMBER_REGEX: "^[0-9]+$" },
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

const withPlan = (counts = {}, flags = {}) => ({ memberShipExpiryDate: new Date(Date.now() + 1e9), balances: counts, planBenefits: { counts, flags } });
const photoOf = async (member) => {
  const form = new FormData();
  form.append("profilePhoto", new Blob([await sharp({ create: { width: 600, height: 600, channels: 3, background: "#a21a31" } }).jpeg().toBuffer()], { type: "image/jpeg" }), "p.jpg");
  form.append("primary", "true");
  return (await api("POST", "/profile/uploadProfilePic", { token: member.token, raw: form })).body.id;
};

test("refine matches: counts fit the results, for every option and list", async () => {
  // Everybody here lives in their own country code, so that other tests do not change the numbers.
  const here = { country: "Test_1" };
  const man = await makeMember({}, { gender: "M", cast: "brahmin_gaur" });
  const casts = require("../scripts/data/lookups").casts.filter(({ label }) => label.startsWith("Brahmin - ")).map(({ value }) => value);
  const women = [
    [{ kycStatus: "verified", lastActiveAt: new Date() }, { religion: "hin", cast: casts[0], height: 60, income: 5, managedBy: "self", dob: new Date(2000, 0, 1) }],
    [{}, { religion: "hin", cast: casts[1], height: 64, income: 11, managedBy: "parent", dob: new Date(1990, 0, 1) }],
    [{ lastActiveAt: new Date(Date.now() - 3 * 864e5) }, { religion: "sik", cast: "kayastha", height: 68, income: 1, managedBy: "self", horoscope: "mesh", dob: new Date(1985, 0, 1) }],
    [{}, { religion: "hin", maritalStatus: "div" }],
  ];
  for (const [account, details] of women) await makeMember(account, { ...here, ...details });
  const call = async (url, filters, more = {}) => {
    const { status, body } = await api("POST", `/dashboard/${url}`, { token: man.token, body: { page: 1, limit: 50, filters: { country: ["Test_1"], ...filters }, ...more } });
    assert.equal(status, 200, JSON.stringify(body));
    return body;
  };
  const total = async (filters) => (await call("matches", filters)).total;
  const options = (panel, key) => Object.fromEntries(panel.groups.find((group) => group.key === key).options.map(({ value, count }) => [value, count]));

  assert.equal(await total({}), 3, "never-married members only see never-married members");
  assert.equal(await total({ maritalStatus: ["nvm", "div"] }), 4, "unless they choose otherwise");
  assert.equal(await total({ religion: ["hin"] }), 2);
  assert.equal(await total({ religion: ["hin", "sik"], smart: ["self"] }), 2);
  assert.equal(await total({ smart: ["self", "verified"] }), 1, "smart filters must all fit");
  assert.equal(await total({ castGroup: ["Brahmin"] }), 2);
  assert.equal(await total({ height: { min: 62 } }), 2);
  assert.equal(await total({ height: { min: 62, max: 66 } }), 1);
  assert.equal(await total({ incomeUsd: { min: 2 } }), 2);
  assert.equal(await total({ income: { min: 11 } }), 2, "dollars are compared with rupees on one scale");
  assert.equal(await total({ age: { max: 30 } }), 1);
  assert.equal(await total({ horoscope: ["any"] }), 1);
  assert.equal(await total({ activity: ["week"] }), 2);
  assert.equal(await total({ religion: { $ne: "x" }, height: "abc", unknown: ["1"], smart: ["nope"].slice(1) }), 3, "unusable values are ignored");

  for (const chosen of [{}, { religion: ["hin"] }, { smart: ["self"], height: { max: 66 } }]) {
    const panel = await call("matchFilters", chosen);
    assert.equal(panel.total, await total(chosen));
    for (const group of panel.groups) {
      for (const { value, count, label } of group.options || []) {
        assert.ok(label, `${group.key} ${value}`);
        const wanted = group.key === "smart" ? [...new Set([...(chosen.smart || []), value])] : [value];
        assert.equal(count, await total({ ...chosen, [group.key]: wanted }), `${group.key}=${value} with ${JSON.stringify(chosen)}`);
      }
    }
  }
  const panel = await call("matchFilters", { religion: ["sik"] });
  assert.deepEqual(options(panel, "religion"), { hin: 2, sik: 1 }, "the other options of a chosen filter stay available");
  assert.deepEqual(options(panel, "maritalStatus"), { nvm: 1 });
  assert.deepEqual(options(await call("matchFilters", {}), "maritalStatus"), { nvm: 3, div: 1 });
  assert.equal((await api("GET", "/dashboard/getAllProfiles?page=1&filter=verified", { token: man.token })).status, 200, "older apps");
  assert.equal((await api("POST", "/dashboard/searchProfile", { token: man.token, body: { country: ["Test_1"], height: { min: 62, max: 84 }, page: 1 } })).body.total, 2, "older apps");
});

test("set as profile photo: one main photo, only the member's own photos", async () => {
  const member = await makeMember();
  const other = await makeMember();
  const add = async (primary) => {
    const form = new FormData();
    form.append("profilePhoto", new Blob([await sharp({ create: { width: 500, height: 500, channels: 3, background: "#225588" } }).jpeg().toBuffer()], { type: "image/jpeg" }), "p.jpg");
    form.append("primary", String(primary));
    return (await api("POST", "/profile/uploadProfilePic", { token: member.token, raw: form })).body.id;
  };
  const first = await add(true);
  await new Promise((resolve) => setTimeout(resolve, 5));
  const second = await add(false);
  const mainOf = async () => (await User.findById(member.id).lean()).profilePic.filter((photo) => photo.primary).map(({ id }) => id);
  assert.deepEqual(await mainOf(), [first]);
  assert.equal((await api("POST", `/profile/setProfilePic/${second}`, { token: member.token })).status, 200);
  assert.deepEqual(await mainOf(), [second]);
  assert.equal((await User.findById(member.id).lean()).profilePic.length, 2, "no photo is lost");
  assert.equal((await api("POST", `/profile/setProfilePic/${second}`, { token: other.token })).status, 400);
  assert.equal((await api("POST", "/profile/setProfilePic/123", { token: member.token })).status, 400);
  assert.equal((await api("POST", `/profile/setProfilePic/${first}`)).status, 401);
});

test("private photos are only open to members the owner is interested in", async () => {
  const man = await makeMember({}, { gender: "M" });
  const woman = await makeMember({}, { country: "Test_2" });
  const id = await photoOf(woman);
  const card = async () => (await api("POST", "/dashboard/matches", { token: man.token, body: { page: 1, filters: { country: ["Test_2"] } } })).body.filteredProfiles[0];
  const open = (photo) => api("GET", `/profile/file/${woman.id}/${photo}`).then(({ status }) => status);
  const privacy = (photoPrivacy) => api("POST", "/profile/photoPrivacy", { token: woman.token, body: { photoPrivacy } });

  assert.equal((await card()).profilePic[0].id, id);
  assert.equal((await privacy("nobody")).status, 400);
  assert.equal((await privacy("interest")).status, 200);
  assert.deepEqual([(await card()).profilePic, (await card()).photosHidden], [[], true]);
  assert.equal(await open(id), 403, "the old address stops working");
  assert.equal(await open(`${id}~99999~abcdefabcdefabcdefabcdef`), 403);
  const detail = async () => (await api("GET", `/dashboard/getDetailView1/${woman.id}`, { token: man.token })).body.data.miscellaneous;
  assert.deepEqual([(await detail()).profilePic, (await detail()).photosHidden], [[], true]);
  assert.equal((await api("POST", "/dashboard/matches", { token: man.token, body: { page: 1, filters: { country: ["Test_2"], photo: ["yes"] } } })).body.total, 0);

  const own = (await api("GET", "/auth/getUser", { token: woman.token })).body.data.profilePic[0].id;
  assert.equal(await open(own), 200, "the owner sees them");
  await api("POST", "/interest/sendInterest", { token: man.token, body: { targetId: woman.id } });
  assert.equal((await detail()).photosHidden, true, "sending an interest does not open them");
  await api("POST", "/interest/updateInterest", { token: woman.token, body: { _id: man.id, status: "accept" } });
  const seen = await detail();
  assert.equal(seen.photosHidden, false);
  assert.equal(await open(seen.profilePic[0].id), 200);
  const admin = await makeMember({ role: "admin" });
  const row = (await api("GET", `/chAdmin/members?q=${woman.phone}`, { token: admin.token })).body.members[0];
  assert.equal(await open(row.photoId), 200, "admins see them");
  assert.equal((await api("DELETE", `/profile/deleteProfilePic/${own}`, { token: woman.token })).status, 200);
});

test("Super Interest: spends one, comes first, and is never paid twice", async () => {
  const man = await makeMember(withPlan({ superInterests: 2 }), { gender: "M" });
  const other = await makeMember({}, { gender: "M" });
  const [a, b, c] = [await makeMember(), await makeMember(), await makeMember()];
  const send = (id, extra = { super: true }, from = man) => api("POST", "/interest/sendInterest", { token: from.token, body: { targetId: id, ...extra } });
  const left = async () => (await User.findById(man.id).lean()).balances.superInterests;

  await send(a.id, {});
  const results = await Promise.all([send(a.id), send(a.id), send(a.id)]);
  assert.ok(results.every(({ status }) => status === 200), JSON.stringify(results.map(({ body }) => body)));
  assert.equal(await left(), 1, "pressing quickly spends one");
  await send(a.id, {}, other);
  const received = (await api("GET", "/interest/getInterests", { token: a.token })).body.filteredProfiles;
  assert.deepEqual(received.map(({ clientID, isSuperReceived }) => [clientID, isSuperReceived]), [[man.id, true], [other.id, false]]);

  assert.equal((await send(b.id)).body.superInterestsLeft, 0);
  const none = await send(c.id);
  assert.deepEqual([none.status, none.body.err.upgradeRequired], [403, true]);
  assert.equal(await schema("interest").countDocuments({ requester_id: man.id }), 2, "nothing is sent without a Super Interest left");
  assert.equal((await send(c.id, { super: true }, other)).status, 403, "needs a plan");
});

test("Spotlight puts a member first for a day", async () => {
  const man = await makeMember({}, { gender: "M" });
  for (let i = 0; i < 5; i++) await makeMember({ lastActiveAt: new Date() }, { country: "Test_3" });
  const star = await makeMember(withPlan({ spotlights: 2 }), { country: "Test_3" });
  const start = () => api("POST", "/dashboard/spotlight", { token: star.token });
  const results = await Promise.all([start(), start()]);
  assert.deepEqual(results.map(({ status }) => status).sort(), [200, 400], "one at a time");
  assert.equal((await User.findById(star.id).lean()).balances.spotlights, 1);
  const list = (await api("POST", "/dashboard/matches", { token: man.token, body: { page: 1, filters: { country: ["Test_3"] } } })).body.filteredProfiles;
  assert.deepEqual([list[0].clientID, list[0].isSpotlight, list[1].isSpotlight], [star.id, true, false]);
  assert.equal((await api("POST", "/dashboard/spotlight", { token: man.token })).status, 403);
});

test("Top Profiles: part of a plan, verified members with a photo", async () => {
  const free = await makeMember({}, { gender: "M" });
  const man = await makeMember(withPlan({}, { topProfiles: true }), { gender: "M" });
  const [good, better, hidden] = [await makeMember({ kycStatus: "verified" }, { country: "Test_4" }), await makeMember({ kycStatus: "verified" }, { country: "Test_4", religion: "sik" }), await makeMember({ kycStatus: "verified", photoPrivacy: "interest" }, { country: "Test_4" })];
  await makeMember({ kycStatus: "verified" }, { country: "Test_4" });
  for (const member of [good, better, hidden]) await photoOf(member);
  await schema("partnerPreference").create({ clientID: man.id, religion: ["sik"] });
  const top = (member) => api("POST", "/dashboard/matches", { token: member.token, body: { list: "top", page: 1, filters: { country: ["Test_4"] } } });
  assert.equal((await top(free)).status, 403);
  assert.deepEqual((await top(man)).body.filteredProfiles.map(({ clientID }) => clientID), [better.id, good.id]);
});

test("contact sharing opens the contact for one member, without using a contact view", async () => {
  const man = await makeMember(withPlan({}, { contactSharing: true }), { gender: "M" });
  const [a, b] = [await makeMember(withPlan({ contactViews: 1 })), await makeMember()];
  const share = (from, targetId, yes = true) => api("POST", "/dashboard/shareContact", { token: from.token, body: { targetId, share: yes } });
  const contact = async (viewer) => (await api("GET", `/dashboard/getDetailView1/${man.id}`, { token: viewer.token })).body.data.contact.phoneNumber;
  assert.equal((await share(b, man.id)).status, 403, "part of a plan");
  assert.equal((await share(man, a.id)).status, 200);
  assert.deepEqual([await contact(a), await contact(b)], [`+91${man.phone}`, ""]);
  const nameFor = async (viewer) => (await api("GET", `/dashboard/getDetailView1/${man.id}`, { token: viewer.token })).body.data.miscellaneous.displayName;
  const full = (await User.findById(man.id).lean()).name;
  assert.deepEqual([await nameFor(a), await nameFor(b)], [full, `${full[0]} ${full.split(" ").pop()}`], "full name once the contact is open, short name before");
  await api("GET", `/dashboard/unlockProfile/${man.id}`, { token: a.token });
  assert.equal((await User.findById(a.id).lean()).balances.contactViews, 1);
  const list = (url, member) => api("GET", `/dashboard/${url}?page=1`, { token: member.token }).then(({ body }) => body.filteredProfiles.map(({ clientID }) => clientID));
  assert.deepEqual([await list("contactsSharedWithMe", a), await list("contactsSharedByMe", man)], [[man.id], [a.id]]);
  assert.equal((await api("GET", "/dashboard/activityCounts", { token: a.token })).body.totals.contactSharedWithMe, 1);
  assert.equal((await share(man, a.id, false)).status, 200);
  assert.equal(await contact(a), "");
  await share(man, a.id);
  await api("GET", `/dashboard/blockProfile/${a.id}`, { token: man.token });
  assert.deepEqual((await User.findById(man.id).lean()).contactSharedWith, []);
});

test("profile page: what the member looks for, what both share, previews and photo requests", async () => {
  const man = await makeMember({}, { gender: "M", dob: new Date(1995, 0, 1), height: 70, religion: "hin", motherTongue: "hindi", income: 3 });
  const woman = await makeMember({}, { religion: "hin", motherTongue: "hindi" });
  await schema("partnerPreference").create({ clientID: woman.id, religion: ["hin", "jai"], height: { min: 66, max: 72 }, age: { min: 18, max: 70 }, income: { min: 8 } });
  const open = (more = "") => api("GET", `/dashboard/getDetailView1/${woman.id}${more}`, { token: man.token }).then(({ body }) => body.data);
  const visitors = async () => { await new Promise((resolve) => setTimeout(resolve, 80)); return (await User.findById(woman.id).lean()).visitors.length; };

  const preview = await open("?preview=1");
  assert.equal(await visitors(), 0, "a preview is not a visit");
  assert.deepEqual(preview.lookingFor.map(({ label, value, isMatched }) => [label, value, isMatched]), [["Height", `5'6" to 6'0"`, true], ["Religion", "Hindu, Jain", true], ["Income", "Rs. 10 - 15 Lakh or more", false]], "an age of 18 to 70 asks for nothing");
  assert.ok(preview.inCommon.includes("Hindi"), JSON.stringify(preview.inCommon));
  await open();
  assert.equal(await visitors(), 1);

  const ask = () => api("POST", "/dashboard/requestPhoto", { token: man.token, body: { targetId: woman.id } });
  assert.equal((await ask()).status, 200);
  await ask();
  assert.equal((await open()).miscellaneous.photoRequested, true);
  const mine = async () => (await api("GET", "/personalDetails/getUserProfileData", { token: woman.token })).body.data.miscellaneous.photoRequests;
  assert.equal(await mine(), 1);
  await photoOf(woman);
  assert.equal(await mine(), 0, "answered by adding a photo");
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

test("income currency: a member chooses rupees or dollars; without a choice the country decides", async () => {
  const member = await makeMember();
  const lookupOf = async () => (await api("GET", "/lookup", { token: member.token })).body.lookupData[0];
  const usdFirst = require("../scripts/data/lookups").usdIncome[0].label;
  const inrFirst = require("../scripts/data/lookups").income[0].label;
  // Both lists come by name for the registration form
  const both = await lookupOf();
  assert.deepEqual([both.inrIncome[0].label, both.usdIncome[0].label], [inrFirst, usdFirst]);
  // In India, choosing dollars
  assert.equal((await api("PATCH", "/personalDetails", { token: member.token, body: { country: "Ind_101", income: 1, incomeCurrency: "USD" } })).status, 200);
  assert.equal((await Personal.findOne({ clientID: member.id }).lean()).incomeCurrency, "USD");
  assert.equal((await lookupOf()).income[0].label, usdFirst);
  assert.equal((await api("GET", "/personalDetails", { token: member.token })).body.data.incomeCurrency, "USD");
  // Anything else is not saved; rupees can be chosen back
  await api("PATCH", "/personalDetails", { token: member.token, body: { incomeCurrency: "EUR" } });
  assert.equal((await Personal.findOne({ clientID: member.id }).lean()).incomeCurrency, "USD");
  await api("PATCH", "/personalDetails", { token: member.token, body: { incomeCurrency: "INR" } });
  assert.equal((await lookupOf()).income[0].label, inrFirst);
  // A member abroad who never chose: dollars, as before
  const abroad = await makeMember();
  await api("PATCH", "/personalDetails", { token: abroad.token, body: { country: "Uni_231", income: 2 } });
  assert.equal((await api("GET", "/lookup", { token: abroad.token })).body.lookupData[0].income[0].label, usdFirst);
});

test("family income currency: dollars when chosen, rupees otherwise", async () => {
  const member = await makeMember();
  assert.equal((await api("PATCH", "/family", { token: member.token, body: { familyIncome: 2, familyIncomeCurrency: "USD", livingWithParents: "Y" } })).status, 200);
  assert.equal((await schema("familyDetails").findOne({ clientID: member.id }).lean()).familyIncomeCurrency, "USD");
  assert.equal((await api("GET", "/family", { token: member.token })).body.data.familyIncomeCurrency, "USD");
  await api("PATCH", "/family", { token: member.token, body: { familyIncome: 2, familyIncomeCurrency: "XYZ", livingWithParents: "Y" } });
  assert.equal((await schema("familyDetails").findOne({ clientID: member.id }).lean()).familyIncomeCurrency, "USD");
});

test("partner caste saves and reads under the name the website and app use", async () => {
  const member = await makeMember();
  assert.equal((await api("PATCH", "/preference", { token: member.token, body: { caste: ["c1", "c2"] } })).status, 200);
  assert.deepEqual((await schema("partnerPreference").findOne({ clientID: member.id }).lean()).cast, ["c1", "c2"]);
  const read = await api("GET", "/preference", { token: member.token });
  assert.deepEqual([read.body.data.cast, read.body.data.caste], [["c1", "c2"], ["c1", "c2"]]);
  assert.equal((await api("PATCH", "/preference", { token: member.token, body: { caste: [] } })).status, 200);
  assert.deepEqual((await schema("partnerPreference").findOne({ clientID: member.id }).lean()).cast, []);
});

test("public settings and plans need no login", async () => {
  assert.equal((await api("GET", "/settings/plans")).status, 200);
});

test("admin: settings change for everybody, members can be managed", async () => {
  const admin = await makeMember({ role: "admin" });
  const member = await makeMember({ isVerified: false, screenName: "underVerification", name: "=cmd Formula" });
  const call = (method, url, body) => api(method, `/chAdmin${url}`, { token: admin.token, body });

  assert.equal((await api("GET", "/settings")).body.data.supportEmail, "abhyasihelpdesk@gmail.com");
  assert.equal((await call("POST", "/settings", { supportEmail: "nope", supportPhone: "+91-9876543210" })).status, 400);
  assert.equal((await call("POST", "/settings", { supportEmail: "help@example.com", supportPhone: "+91-9876543210" })).status, 200);
  assert.deepEqual((await api("GET", "/settings")).body.data, { supportEmail: "help@example.com", supportPhone: "+91-9876543210", castePreference: true });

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

const yearsAgo = (years, days = 0) => {
  const date = new Date();
  date.setUTCFullYear(date.getUTCFullYear() - years);
  date.setUTCDate(date.getUTCDate() + days);
  return date.getTime();
};

test("age limits: a man must be 21 and a woman 18, and gender is fixed after verification", async () => {
  const fresh = await makeMember({ isVerified: false, screenName: "personaldetails" });
  await Personal.deleteMany({ clientID: fresh.id }); // a member who has just signed up (still registering)
  const save = async (body, member = fresh) => (await api("PATCH", "/personalDetails", { token: member.token, body })).status;
  assert.equal(await save({ gender: "M", dob: yearsAgo(21, 2) }), 400, "a man of 20");
  assert.equal(await save({ gender: "M", dob: yearsAgo(21) }), 200, "a man who turns 21 today");
  assert.equal(await save({ dob: yearsAgo(19) }), 400, "the saved gender still counts");
  assert.equal(await save({ gender: "F", dob: yearsAgo(18, 2) }), 400, "a woman of 17");
  assert.equal(await save({ gender: "F", dob: yearsAgo(18) }), 200, "a woman of 18");
  assert.equal(await save({ gender: "M" }), 400, "switching to male with an age of 18");
  assert.equal(await save({ gender: "X" }), 400);
  assert.equal(await save({ dob: "not a date" }), 400);
  assert.equal(await save({ dob: yearsAgo(130) }), 400);

  const verified = await makeMember();
  assert.equal(await save({ gender: "M" }, verified), 400, "a verified member cannot change gender");
  assert.equal(await save({ gender: "F" }, verified), 200);
  assert.equal((await api("PATCH", "/personalDetails/editProfile", { token: verified.token, body: { section: "critical", dob: yearsAgo(10) } })).status, 400);
});

test("the intro written during registration is saved", async () => {
  const member = await makeMember();
  assert.equal((await api("PATCH", "/personalDetails", { token: member.token, body: { description: "  I like to meditate.  " } })).status, 200);
  assert.equal((await User.findById(member.id).lean()).description, "I like to meditate.");
});

test("a member you declined can still be opened by profile ID", async () => {
  const man = await makeMember({}, { gender: "M", dob: new Date(1994, 1, 1) });
  const woman = await makeMember();
  assert.equal((await api("POST", "/interest/sendInterest", { token: man.token, body: { targetId: woman.id } })).status, 200);
  assert.equal((await api("POST", "/interest/updateInterest", { token: woman.token, body: { _id: man.id, status: "reject" } })).status, 200);
  const { heartsId } = await User.findById(man.id).lean();
  assert.equal((await api("GET", `/auth/searchByProfileID/${heartsId}`, { token: woman.token })).status, 200);
});

test("success stories: members send, only approved ones are shown, only admins approve", async () => {
  const member = await makeMember();
  const admin = await makeMember({ role: "admin" });

  let r = await api("POST", "/stories", { body: { coupleNames: "A & B", story: "x".repeat(40) } });
  assert.equal(r.status, 401);
  r = await api("POST", "/stories", { token: member.token, body: { coupleNames: "A & B", story: "too short" } });
  assert.equal(r.status, 400);
  r = await api("POST", "/stories", { token: member.token, body: { coupleNames: "Asha & Ravi", story: "We met here and found we share the same path. ".repeat(2), city: "Pune", weddingDate: "2025-02-14" } });
  assert.equal(r.status, 200);
  // Sending again while waiting replaces the story instead of adding another
  r = await api("POST", "/stories", { token: member.token, body: { coupleNames: "Asha & Ravi", story: "Second version of our story, written a little better this time." } });
  assert.equal(r.status, 200);

  r = await api("GET", "/stories");
  assert.equal(r.body.data.total, 0);

  r = await api("GET", "/chAdmin/successStories?status=pending", { token: member.token });
  assert.notEqual(r.status, 200);
  r = await api("GET", "/chAdmin/successStories?status=pending", { token: admin.token });
  assert.equal(r.body.total, 1);
  const story = r.body.items[0];
  assert.match(story.story, /Second version/);
  assert.equal(story.member.heartsId > 0, true);

  r = await api("PATCH", `/chAdmin/successStories/${story._id}`, { token: member.token, body: { status: "approved" } });
  assert.notEqual(r.status, 200);
  r = await api("PATCH", `/chAdmin/successStories/${story._id}`, { token: admin.token, body: { status: "approved" } });
  assert.equal(r.status, 200);

  r = await api("GET", "/stories");
  assert.equal(r.body.data.total, 1);
  const shown = r.body.data.items[0];
  assert.equal(shown.coupleNames, "Asha & Ravi");
  assert.equal(shown.clientID, undefined, "who sent it stays private");
});

test("admin: newest photos to check, interests between members, photo and spotlight filters", async () => {
  const admin = await makeMember({ role: "admin" });
  const call = (url) => api("GET", `/chAdmin${url}`, { token: admin.token });
  const waiting = await makeMember({ isVerified: false, screenName: "underVerification" }, { gender: "M", dob: new Date(1994, 1, 1) });
  const shown = await makeMember();
  const without = await makeMember();
  const waitingPhoto = await photoOf(waiting);
  const shownPhoto = await photoOf(shown);
  assert.equal((await api("POST", "/profile/photoPrivacy", { token: shown.token, body: { photoPrivacy: "interest" } })).status, 200);

  for (const url of ["/photos", "/interests"]) {
    assert.equal((await api("GET", `/chAdmin${url}`)).status, 401, url);
    assert.equal((await api("GET", `/chAdmin${url}`, { token: shown.token })).status, 403, url);
  }

  // Photos: newest upload first, private ones with an id that opens
  let r = await call("/photos?limit=2");
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(r.body.items.map(({ memberId }) => memberId), [shown.id, waiting.id], "newest upload first");
  assert.ok(r.body.total >= 2 && r.body.limit === 2 && r.body.page === 1);
  const [newest] = r.body.items;
  assert.equal(newest.primary, true);
  assert.equal(newest.isVerified, true);
  assert.ok(Math.abs(Date.parse(newest.uploadedAt) - Date.now()) < 60000, newest.uploadedAt);
  assert.equal(newest.photoId.split("~")[0], shownPhoto, "the private photo comes with a signed id");
  assert.equal((await api("GET", `/profile/file/${shown.id}/${newest.photoId}`)).status, 200);
  assert.equal((await api("GET", `/profile/file/${shown.id}/${shownPhoto}`)).status, 403);
  assert.equal((await call("/photos?page=2&limit=1")).body.items[0].memberId, waiting.id);

  const pending = (await call("/photos?status=pending")).body.items;
  assert.ok(pending.some(({ memberId }) => memberId === waiting.id) && pending.every(({ isVerified, screenName }) => !isVerified && /^underverification$/i.test(screenName)));
  const verified = (await call("/photos?status=verified")).body.items;
  assert.ok(verified.some(({ memberId }) => memberId === shown.id) && verified.every(({ isVerified }) => isVerified));
  assert.equal((await api("DELETE", `/chAdmin/members/${waiting.id}/photos/${waitingPhoto}`, { token: admin.token })).status, 200);
  assert.ok((await call("/photos?status=pending")).body.items.every(({ memberId }) => memberId !== waiting.id), "a deleted photo is gone");

  // Members: with or without photo, in Spotlight
  const count = async (query) => (await call(`/members?${query}`)).body.total;
  assert.equal(await count(`photo=yes&q=${shown.phone}`), 1);
  assert.equal(await count(`photo=no&q=${shown.phone}`), 0);
  assert.equal(await count(`photo=no&q=${without.phone}`), 1);
  await User.updateOne({ _id: without.id }, { spotlightUntil: new Date(Date.now() + 24 * 60 * 60 * 1000) });
  assert.equal(await count(`spotlight=active&q=${without.phone}`), 1);
  assert.equal(await count(`spotlight=active&q=${shown.phone}`), 0);
  assert.match((await call(`/members/export?photo=no&q=${without.phone}`)).body.toString(), new RegExp(`ABH-${(await User.findById(without.id).lean()).heartsId}`));

  // Interests: newest first, both sides named, by status and by member
  const man = await makeMember({}, { gender: "M", dob: new Date(1994, 1, 1) });
  for (const target of [shown, without]) assert.equal((await api("POST", "/interest/sendInterest", { token: man.token, body: { targetId: target.id } })).status, 200);
  assert.equal((await api("POST", "/interest/updateInterest", { token: shown.token, body: { _id: man.id, status: "accept" } })).status, 200);
  r = await call(`/interests?member=${man.id}`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.total, 2);
  assert.deepEqual(r.body.statuses.slice(0, 3), ["new", "accept", "reject"]);
  assert.deepEqual(r.body.items.map(({ to }) => to._id), [without.id, shown.id], "newest first");
  const accepted = r.body.items[1];
  assert.equal(accepted.status, "accept");
  assert.equal(accepted.superInterest, false);
  assert.equal(accepted.from._id, man.id);
  assert.ok(accepted.from.name && accepted.from.heartsId > 0 && accepted.to.name);
  assert.ok(Date.parse(accepted.updatedAt) >= Date.parse(accepted.createdAt));
  assert.deepEqual((await call(`/interests?member=${man.id}&status=new`)).body.items.map(({ to }) => to._id), [without.id]);
  r = await call(`/interests?member=${shown.id}&limit=1&page=1`);
  assert.deepEqual([r.body.items.length, r.body.total, r.body.items[0].from._id], [1, 1, man.id], "either side counts");
  assert.ok((await call("/interests?status=accept")).body.items.every(({ status }) => status === "accept"));
  assert.equal((await call("/interests?member=nope")).status, 400);
});

test("spotlight packs: priced in the admin panel, a paid order is credited once, and its spotlights can be used", async () => {
  const crypto = require("node:crypto");
  const admin = await makeMember({ role: "admin" });
  const member = await makeMember({}, { gender: "M" });
  const other = await makeMember({}, { gender: "M" });
  const call = (method, url, body, token = admin.token) => api(method, `/chAdmin${url}`, { token, body });

  assert.notEqual((await call("GET", "/addonPacks", undefined, member.token)).status, 200, "only admins");
  assert.equal((await call("POST", "/addonPacks", { title: "3 Spotlights", quantity: 3, price: 0 })).status, 400);
  assert.equal((await call("POST", "/addonPacks", { title: "", quantity: 3, price: 422 })).status, 400);
  const pack = (await call("POST", "/addonPacks", { title: "3 Spotlights", quantity: 3, price: 422, description: "Be shown to 5x more matches for 24 hrs" })).body.pack;
  await call("POST", "/addonPacks", { title: "Hidden", quantity: 1, price: 99, active: false });
  assert.equal((await call("GET", "/addonPacks")).body.packs.length, 2);

  let info = (await api("GET", "/dashboard/spotlight", { token: member.token })).body;
  assert.deepEqual([info.packs.map((p) => [p.title, p.quantity, p.price]), info.spotlightsLeft, info.spotlightUntil], [[["3 Spotlights", 3, 422]], 0, null]);
  assert.equal((await api("POST", "/dashboard/addonPacks/nope/order", { token: member.token })).status, 400);
  assert.equal((await api("POST", "/dashboard/spotlight", { token: member.token })).status, 403, "nothing to spend yet");

  const orderId = "order_TEST123";
  await schema("addonPurchase").create({ userId: member.id, packId: pack._id, type: "spotlight", title: pack.title, quantity: 3, amount: 422, orderId });
  const sign = (o, p) => crypto.createHmac("sha256", "x").update(`${o}|${p}`).digest("hex");
  const verify = (body, token = member.token) => api("POST", "/dashboard/addonPacks/verify", { token, body });
  assert.equal((await verify({ orderId, paymentId: "pay_1", signature: "0".repeat(64) })).status, 400, "a wrong signature is refused");
  assert.equal((await verify({ orderId, paymentId: "pay_1", signature: sign(orderId, "pay_1") }, other.token)).status, 404, "not someone else's order");
  const results = await Promise.all([1, 2, 3].map(() => verify({ orderId, paymentId: "pay_1", signature: sign(orderId, "pay_1") })));
  assert.ok(results.every(({ status }) => status === 200), JSON.stringify(results.map(({ body }) => body)));
  assert.equal(results.filter(({ body }) => !body.already).length, 1, "credited once");
  assert.equal((await User.findById(member.id).lean()).addonBalances.spotlights, 3);
  assert.equal(await schema("payment.audit").countDocuments({ gateway_order_id: orderId, order_status: "PAID" }), 1);

  const started = await api("POST", "/dashboard/spotlight", { token: member.token });
  assert.equal(started.status, 200, JSON.stringify(started.body));
  assert.equal(started.body.spotlightsLeft, 2);
  assert.equal((await api("POST", "/dashboard/spotlight", { token: member.token })).status, 400, "already running");
  info = (await api("GET", "/dashboard/spotlight", { token: member.token })).body;
  assert.ok(info.spotlightUntil && info.spotlightsLeft === 2);

  const list = (await call("GET", "/addonPurchases?status=paid&page=1&limit=10")).body;
  const bought = list.purchases;
  assert.deepEqual([bought[0].orderId, bought[0].status, bought[0].member.heartsId > 0, list.total >= 1, list.page, list.limit], [orderId, "paid", true, true, 1, 10]);
  assert.equal((await call("GET", "/addonPurchases?status=failed")).body.purchases.some((p) => p.orderId === orderId), false);
  assert.equal((await call("DELETE", `/addonPacks/${pack._id}`)).status, 200);
  assert.equal((await api("GET", "/dashboard/spotlight", { token: member.token })).body.packs.length, 0, "switched off packs are not sold");
});

test("interests picked in the app: up to five, saved and shown on the profile", async () => {
  const member = await makeMember();
  const save = (vibes) => api("PATCH", "/personalDetails/vibes", { token: member.token, body: { vibes } });
  assert.equal((await save(["gym", "meditation", "gym"])).status, 200);
  assert.equal((await save(["a1", "b"])).status, 400, "only short lowercase keys");
  assert.equal((await save(["aa", "bb", "cc", "dd", "ee", "ff"])).status, 400, "no more than five");
  const mine = (await api("GET", "/personalDetails/getUserProfileData", { token: member.token })).body.data.lifeStyleData;
  assert.deepEqual(mine.vibes, ["gym", "meditation"]);
});

test("mini packs: Kundli Milan and Super Interest packs are credited and spent after the plan", async () => {
  const { NAKSHATRAS } = require("../services/astro/chart");
  const nak = (i) => NAKSHATRAS[i].toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "");
  const admin = await makeMember({ role: "admin" });
  const man = await makeMember(withPlan({ kundliMatches: 1 }), { gender: "M", nakshatra: nak(3) });
  const [a, b] = [await makeMember({}, { nakshatra: nak(8) }), await makeMember({}, { nakshatra: nak(12) })];
  const target = await makeMember();
  const add = (body) => api("POST", "/chAdmin/addonPacks", { token: admin.token, body });
  assert.equal((await add({ type: "horoscope", title: "x", quantity: 1, price: 9 })).status, 400, "only known pack types");
  const kundli = (await add({ type: "kundli", title: "40 Kundli Milan", quantity: 40, price: 338 })).body.pack;
  const supers = (await add({ type: "superInterest", title: "20 Super Interests", quantity: 20, price: 507 })).body.pack;

  const packs = (await api("GET", "/dashboard/addonPacks", { token: man.token })).body;
  assert.ok(packs.packs.some((p) => p.type === "kundli") && packs.packs.some((p) => p.type === "superInterest"));
  assert.deepEqual(packs.balances, { spotlights: 0, kundliMatches: 1, superInterests: 0 });

  const match = (id, full) => api("GET", `/astro/match/${id}${full ? "?full=1" : ""}`, { token: man.token });
  const free = (await match(a.id)).body.data;
  assert.deepEqual([free.locked, free.koota, typeof free.score, free.kundliLeft], [true, undefined, "number", 1]);
  const opened = (await match(a.id, true)).body.data;
  assert.deepEqual([opened.locked, Array.isArray(opened.koota) || typeof opened.koota === "object", opened.kundliLeft], [false, true, 0]);
  assert.equal((await match(a.id, true)).body.data.locked, false, "opened once, free after that");
  const none = await match(b.id, true);
  assert.deepEqual([none.status, none.body.err.upgradeRequired], [403, true]);

  const crypto = require("node:crypto");
  const sign = (o, p) => crypto.createHmac("sha256", "x").update(`${o}|${p}`).digest("hex");
  for (const [pack, orderId] of [[kundli, "order_K1"], [supers, "order_S1"]]) {
    await schema("addonPurchase").create({ userId: man.id, packId: pack._id, type: pack.type, title: pack.title, quantity: pack.quantity, amount: pack.price, orderId });
    const done = await api("POST", "/dashboard/addonPacks/verify", { token: man.token, body: { orderId, paymentId: `pay_${orderId}`, signature: sign(orderId, `pay_${orderId}`) } });
    assert.equal(done.status, 200, JSON.stringify(done.body));
  }
  const after = (await api("GET", "/dashboard/addonPacks", { token: man.token })).body.balances;
  assert.deepEqual(after, { spotlights: 0, kundliMatches: 40, superInterests: 20 });
  assert.equal((await match(b.id, true)).body.data.kundliLeft, 39);

  const sent = await api("POST", "/interest/sendInterest", { token: man.token, body: { targetId: target.id, super: true } });
  assert.deepEqual([sent.status, sent.body.superInterestsLeft], [200, 19]);
});

test("Remind: the sender of a waiting interest can remind once a day, free members once, plan members up to 3 times", async () => {
  const free = await makeMember({}, { gender: "M" });
  const paid = await makeMember(withPlan({}, { reminders: true }), { gender: "M" });
  const [a, b, c] = [await makeMember(), await makeMember(), await makeMember()];
  const send = (from, to) => api("POST", "/interest/sendInterest", { token: from.token, body: { targetId: to.id } });
  const remind = (from, to) => api("POST", "/interest/remind", { token: from.token, body: { targetId: to.id } });
  const age = (from, to, ms) =>
    schema("interest").updateOne({ requester_id: from.id, receiver_id: to.id }, [
      { $set: { timeStamp: { $subtract: ["$timeStamp", ms] }, lastRemindedAt: { $cond: [{ $ifNull: ["$lastRemindedAt", false] }, { $subtract: ["$lastRemindedAt", ms] }, null] } } },
    ]);
  const DAY = 24 * 60 * 60 * 1000;

  assert.equal((await remind(free, a)).status, 400, "no interest yet");
  await send(free, a);
  const early = await remind(free, a);
  assert.equal(early.status, 400, "not within a day of the interest");
  assert.match(early.body.err, /next reminder after/);

  let sent = (await api("GET", "/dashboard/getMyInterestedProfiles?page=1", { token: free.token })).body.filteredProfiles;
  assert.equal(sent[0].remindersLeft, 1);
  assert.ok(new Date(sent[0].nextReminderAt) > new Date());

  await age(free, a, DAY + 1000);
  const results = await Promise.all([1, 2, 3].map(() => remind(free, a)));
  assert.equal(results.filter(({ status }) => status === 200).length, 1, "quick presses send one reminder");
  const okOne = results.find(({ status }) => status === 200).body;
  assert.deepEqual([okOne.message, okOne.remindersLeft], ["Reminder sent.", 0]);
  await age(free, a, DAY + 1000);
  const used = await remind(free, a);
  assert.deepEqual([used.status, used.body.err.upgradeRequired], [403, true]);

  const received = (await api("GET", "/interest/getInterests?page=1", { token: a.token })).body.filteredProfiles;
  const card = received.find((p) => p.clientID === free.id);
  assert.ok(card.remindedAt && card.reminderCount === 1);

  await send(paid, b);
  for (let i = 0; i < 3; i++) {
    await age(paid, b, DAY + 1000);
    assert.equal((await remind(paid, b)).status, 200, `plan reminder ${i + 1}`);
  }
  await age(paid, b, DAY + 1000);
  const all = await remind(paid, b);
  assert.equal(all.status, 400, "plan members stop at 3");

  await send(free, c);
  await age(free, c, DAY + 1000);
  await api("POST", "/interest/updateInterest", { token: c.token, body: { _id: free.id, status: "accept" } });
  assert.equal((await remind(free, c)).status, 400, "not after it was accepted");
});

test("notification settings: defaults, partial saves, checks, push kinds and the unsubscribe link", async () => {
  process.env.SECRET_KEY = "test-secret"; // same as the server, for the unsubscribe token
  const prefs = require("../services/members/notificationPrefs");
  const member = await makeMember();
  const get = async () => (await api("GET", "/account/notifications", { token: member.token })).body.data;
  const patch = (body) => api("PATCH", "/account/notifications", { token: member.token, body });

  const first = await get();
  assert.deepEqual([first.app.justJoined, first.email.matchAlert, first.email.visitorAlert, first.email.promotional, first.sms.transactional], [true, "daily", "daily", false, true]);
  assert.equal((await patch({ app: { justJoined: false }, email: { matchAlert: "thrice" } })).status, 200);
  assert.equal((await patch({ email: { visitorAlert: "noLogin" } })).status, 200);
  const saved = await get();
  assert.deepEqual([saved.app.justJoined, saved.app.profileVisitors, saved.email.matchAlert, saved.email.visitorAlert], [false, true, "thrice", "noLogin"]);
  for (const bad of [{ app: { nope: true } }, { app: { justJoined: "no" } }, { email: { matchAlert: "weekly" } }, { push: {} }, {}]) {
    assert.equal((await patch(bad)).status, 400, JSON.stringify(bad));
  }

  assert.equal(prefs.appKindOf("Profile viewed!"), "profileVisitors");
  assert.equal(prefs.appKindOf("Interest received!"), "otherUpdates");
  assert.equal(prefs.appAllows({ notificationPrefs: { app: { profileVisitors: false } } }, "profileVisitors"), false);
  assert.equal(prefs.appAllows({ notificationPrefs: { app: { profileVisitors: false } } }, null), true, "always sent");

  const link = (t) => api("GET", `/account/unsubscribe?t=${encodeURIComponent(t)}`);
  assert.equal((await link(`${member.id}.matchAlert.wrongsignature`)).status, 400);
  const good = await link(prefs.unsubscribeToken(member.id, "matchAlert"));
  assert.equal(good.status, 200);
  assert.match(String(good.body), /unsubscribed/);
  assert.equal((await link(prefs.unsubscribeToken(member.id, "promotional"))).status, 200);
  const after = await get();
  assert.deepEqual([after.email.matchAlert, after.email.promotional, after.email.visitorAlert], ["off", false, "noLogin"]);
});

test("opening messages: saved with checks, posted once with an interest and once with an acceptance", async () => {
  const [man, woman] = [await makeMember({}, { gender: "M" }), await makeMember()];
  const save = (who, body) => api("PATCH", "/account/openingMessages", { token: who.token, body });
  assert.equal((await save(man, { interest: { on: true, text: "  " } })).status, 400, "nothing to send");
  assert.equal((await save(man, { interest: { on: true, text: "x".repeat(501) } })).status, 400, "too long");
  assert.equal((await save(man, { hello: { on: true, text: "hi" } })).status, 400);
  const saved = (await save(man, { interest: { on: true, text: " Namaste! I liked your profile. " } })).body.data;
  assert.deepEqual(saved, { interest: { on: true, text: "Namaste! I liked your profile." }, acceptance: { on: false, text: "" } });
  await save(woman, { acceptance: { on: true, text: "Thank you, happy to talk." } });

  const Chat = schema("chat");
  const send = () => api("POST", "/interest/sendInterest", { token: man.token, body: { targetId: woman.id } });
  await Promise.all([send(), send()]);
  const wait = () => new Promise((resolve) => setTimeout(resolve, 300));
  await wait();
  const fromMan = await Chat.find({ sender_id: man.id, receiver_id: woman.id }).lean();
  assert.deepEqual(fromMan.map((m) => m.message), ["Namaste! I liked your profile."]);

  assert.equal((await api("POST", "/interest/updateInterest", { token: woman.token, body: { _id: man.id, status: "accept" } })).status, 200);
  await wait();
  const fromWoman = await Chat.find({ sender_id: woman.id, receiver_id: man.id }).lean();
  assert.deepEqual(fromWoman.map((m) => m.message), ["Thank you, happy to talk."]);
  assert.ok(await schema("chatInitiation").exists({ initiator_id: woman.id, receiver_id: man.id }), "the acceptance message opens the chat");
  assert.deepEqual((await api("GET", "/account/openingMessages", { token: woman.token })).body.data.acceptance, { on: true, text: "Thank you, happy to talk." });
});

test("email alerts: visitor mails once a day, only new visitors, and not for members who switched them off", async () => {
  const mail = require("../services/mail/mailService");
  const { runAlerts } = require("../services/alerts/emailAlerts");
  const [me, quiet, v1, v2, v3] = [await makeMember(), await makeMember(), await makeMember({}, { gender: "M" }), await makeMember({}, { gender: "M" }), await makeMember({}, { gender: "M" })];
  await User.updateOne({ _id: me.id }, { visitors: [v1.id, v2.id] });
  await User.updateOne({ _id: quiet.id }, { visitors: [v1.id], "notificationPrefs.email.visitorAlert": "off", "notificationPrefs.email.matchAlert": "off" });
  const emailOf = async (member) => (await User.findById(member.id).lean()).email;
  const sent = [];
  const original = mail.send;
  mail.send = async (message) => {
    sent.push(message);
    return { sent: true };
  };
  try {
    const monday = new Date("2030-01-07T05:00:00Z");
    const totals = await runAlerts({ now: monday, pause: 0 });
    assert.ok(totals.members >= 5 && totals.visitorMails >= 1, JSON.stringify(totals));
    const visits = (to) => sent.filter((m) => m.to === to && /visited your profile/.test(m.subject));
    const mine = visits(await emailOf(me));
    assert.equal(mine.length, 1);
    assert.equal(mine[0].subject, "2 members visited your profile");
    assert.match(mine[0].html, /View Profile/);
    assert.match(mine[0].html, /api\/account\/unsubscribe\?t=/);
    assert.equal(visits(await emailOf(quiet)).length, 0, "switched off");

    assert.deepEqual(await runAlerts({ now: monday, pause: 0 }), { skipped: true }, "once a day");

    sent.length = 0;
    await User.updateOne({ _id: me.id }, { $push: { visitors: v3.id } });
    await runAlerts({ now: new Date("2030-01-08T05:00:00Z"), pause: 0 });
    const next = visits(await emailOf(me));
    assert.equal(next.length, 1);
    assert.match(next[0].subject, /visited your profile/);
    assert.equal(next[0].subject.startsWith("2 "), false, "only the new visitor");
  } finally {
    mail.send = original;
  }
});

test("privacy settings: incognito, my criteria with filtered interests, album, last seen, mobile number and hide profile", async () => {
  const here = { country: "Test_9" };
  const advanced = (flags = {}) => withPlan({ contactViews: 5 }, { privacyFilters: true, ...flags });
  const man = await makeMember(advanced(), { ...here, gender: "M" });
  const other = await makeMember({}, { ...here, gender: "M", maritalStatus: "div" });
  const free = await makeMember({}, { ...here });
  const shy = await makeMember(advanced(), { ...here });
  const strict = await makeMember(advanced(), { ...here });
  const listed = async (viewer) => {
    const { status, body } = await api("POST", "/dashboard/matches", { token: viewer.token, body: { list: "all", page: 1, limit: 50, filters: { country: ["Test_9"] } } });
    assert.equal(status, 200, JSON.stringify(body));
    return body.filteredProfiles.map(({ clientID }) => String(clientID));
  };
  const save = (member, body) => api("PATCH", "/profile/privacy", { token: member.token, body });
  const send = (from, to) => api("POST", "/interest/sendInterest", { token: from.token, body: { targetId: to.id } });

  // Settings: defaults, the free mobile setting, advanced ones only with the plan.
  const mine = (await api("GET", "/profile/privacy", { token: free.token })).body;
  assert.deepEqual([mine.settings.profileVisibility, mine.settings.contactPrivacy, mine.advancedUnlocked], ["all", "all", false]);
  assert.equal((await save(free, { profileVisibility: "incognito" })).status, 403);
  assert.equal((await save(free, { contactPrivacy: "maybe" })).status, 400);
  assert.equal((await save(free, { contactPrivacy: "none" })).status, 200);

  // Incognito: not listed, no new interests, not found by ID; can still send interests, and they can answer.
  assert.ok((await listed(man)).includes(shy.id));
  assert.equal((await save(shy, { profileVisibility: "incognito" })).status, 200);
  assert.ok(!(await listed(man)).includes(shy.id));
  assert.equal((await send(man, shy)).status, 400);
  const { heartsId } = await User.findById(shy.id).lean();
  assert.equal((await api("GET", `/auth/searchByProfileID/${heartsId}`, { token: man.token })).status, 400);
  assert.equal((await api("GET", `/dashboard/getDetailView1/${shy.id}`, { token: man.token })).status, 400);
  assert.equal((await send(shy, other)).status, 200);
  assert.equal((await api("GET", `/dashboard/getDetailView1/${shy.id}`, { token: other.token })).status, 200, "they can open who wrote to them");
  assert.equal((await User.findById(other.id).lean()).visitors?.includes(shy.id) ?? false, false, "incognito leaves no visit");

  // Only to matches that fit my criteria: the divorced member does not fit, so his interest is filtered.
  await api("PATCH", "/preference", { token: strict.token, body: { maritalStatus: ["nvm"] } });
  assert.equal((await save(strict, { profileVisibility: "criteria" })).status, 200);
  assert.ok((await listed(man)).includes(strict.id));
  assert.ok(!(await listed(other)).includes(strict.id));
  assert.equal((await send(other, strict)).status, 200);
  assert.equal((await send(man, strict)).status, 200);
  const received = (await api("GET", "/interest/getInterests", { token: strict.token })).body.filteredProfiles.map(({ clientID }) => String(clientID));
  const filtered = (await api("GET", "/interest/getFilteredInterests", { token: strict.token })).body.filteredProfiles.map(({ clientID }) => String(clientID));
  assert.deepEqual([received, filtered], [[man.id], [other.id]]);
  assert.equal((await api("GET", "/dashboard/activityCounts", { token: strict.token })).body.totals.filteredInterests, 1);
  assert.equal((await api("POST", "/interest/updateInterest", { token: strict.token, body: { _id: other.id, status: "accept" } })).status, 200, "a filtered interest can be accepted");

  // Album privacy: only the main photo for members without "Photo album access".
  await photoOf(strict);
  await User.updateOne({ _id: strict.id }, { $push: { profilePic: { s3Link: "extra.jpg", id: "extra", primary: false } } });
  await save(strict, { albumPrivacy: "paid", lastSeenPrivacy: "none" });
  await User.updateOne({ _id: strict.id }, { lastActiveAt: new Date() });
  const look = async (viewer) => (await api("GET", `/dashboard/getDetailView1/${strict.id}?preview=1`, { token: viewer.token })).body.data.miscellaneous;
  const locked = await look(man);
  assert.deepEqual([locked.profilePic.length, locked.albumLocked, locked.photoCount, locked.lastActiveAt], [1, true, 2, null]);
  const albumMan = await makeMember(advanced({ photoAlbum: true }), { ...here, gender: "M" });
  assert.equal((await look(albumMan)).profilePic.length, 2);

  // Mobile number: unlocked, yet hidden by "Don't show to anyone".
  await api("GET", `/dashboard/unlockProfile/${free.id}`, { token: man.token });
  const contact = (await api("GET", `/dashboard/getDetailView1/${free.id}?preview=1`, { token: man.token })).body.data;
  assert.deepEqual([contact.contact.phoneNumber, Boolean(contact.contact.email), contact.miscellaneous.phoneHidden], ["", true, true]);

  // Hide My Profile: not shown, cannot send; visible again after unhide.
  assert.equal((await api("POST", "/profile/hide", { token: free.token, body: { days: 9 } })).status, 400);
  assert.equal((await api("POST", "/profile/hide", { token: free.token, body: { days: 7 } })).status, 200);
  assert.ok(!(await listed(man)).includes(free.id));
  assert.equal((await send(free, man)).status, 400);
  assert.ok((await api("GET", "/profile/privacy", { token: free.token })).body.hiddenUntil);
  assert.equal((await api("POST", "/profile/unhide", { token: free.token })).status, 200);
  assert.ok((await listed(man)).includes(free.id));
});

test("prompts: up to three fixed questions, short answers, no contact details", async () => {
  const woman = await makeMember();
  const man = await makeMember({}, { gender: "M" });
  const get = async () => (await api("GET", "/personalDetails/prompts", { token: woman.token })).body;
  const put = (prompts) => api("PUT", "/personalDetails/prompts", { token: woman.token, body: { prompts } });

  const empty = await get();
  assert.equal(empty.questions.length, 15);
  assert.deepEqual([empty.max, empty.prompts], [3, []]);

  const saved = await put([{ q: "perfect_weekend", a: "  A long  walk and chai " }, { q: "comfort_food", a: "Rajma chawal" }]);
  assert.equal(saved.status, 200);
  const mine = (await get()).prompts;
  assert.deepEqual(mine.map(({ q, a }) => [q, a]), [["perfect_weekend", "A long walk and chai"], ["comfort_food", "Rajma chawal"]]);
  assert.ok(mine[0].question.length > 5, "the question text comes back");

  const four = ["perfect_weekend", "comfort_food", "best_trip", "learning"].map((q) => ({ q, a: "Some answer" }));
  for (const body of [four, [{ q: "nope", a: "Some answer" }], [{ q: "best_trip", a: "Goa" }, { q: "best_trip", a: "Ooty" }], [{ q: "best_trip", a: "x" }], [{ q: "best_trip", a: "x".repeat(201) }], "best_trip"]) {
    assert.equal((await put(body)).status, 400, JSON.stringify(body).slice(0, 60));
  }
  for (const a of ["Call me on 98765 43210", "write to me at me@example.com", "see www.mysite.com", "find me on mysite.in"]) {
    const { status, body } = await put([{ q: "best_trip", a }]);
    assert.deepEqual([status, body.message], [400, "Please don't share contact details in prompts"], a);
  }
  assert.equal((await get()).prompts.length, 2, "a refused save changes nothing");

  const detail = (await api("GET", `/dashboard/getDetailView1/${woman.id}`, { token: man.token })).body.data;
  assert.deepEqual(detail.lifeStyleData.prompts.map((p) => p.q), ["perfect_weekend", "comfort_food"]);
  assert.equal((await put([])).status, 200);
  assert.deepEqual((await get()).prompts, []);
});

test("email templates: admins list, edit, preview, reset and switch off member emails", async () => {
  const admin = await makeMember({ role: "admin" });
  const member = await makeMember();
  const call = (method, url, body, token = admin.token) => api(method, `/chAdmin/emailTemplates${url}`, { token, body });

  assert.equal((await call("GET", "")).status, 200);
  assert.notEqual((await call("GET", "", undefined, member.token)).status, 200, "only admins");
  const list = (await call("GET", "")).body.templates;
  assert.deepEqual(list.map((t) => t.key), ["visitorAlert", "matchAlert", "interestReceived", "interestAccepted", "interestReminder"]);
  const visitor = list[0];
  assert.equal(visitor.current.subject, "{{countText}} visited your profile");
  assert.ok(visitor.variables.firstName && visitor.variables.count);
  assert.deepEqual([visitor.customized, visitor.enabled], [false, true]);

  for (const bad of [{ subject: "x".repeat(151) }, { heading: "x".repeat(121) }, { intro: "x".repeat(601) }, { buttonText: "x".repeat(41) }, { subject: "" }, { enabled: "no" }, { subject: 5 }, {}]) {
    assert.equal((await call("PUT", "/matchAlert", bad)).status, 400, JSON.stringify(bad).slice(0, 40));
  }
  assert.equal((await call("PUT", "/nope", { subject: "Hi" })).status, 404);

  const saved = await call("PUT", "/matchAlert", { subject: "{{firstName}}, {{count}} matches today", buttonText: "See them" });
  assert.equal(saved.status, 200, JSON.stringify(saved.body));
  assert.deepEqual([saved.body.template.customized, saved.body.template.current.subject, saved.body.template.current.heading], [true, "{{firstName}}, {{count}} matches today", "{{countText}} for you"]);

  const preview = await call("POST", "/visitorAlert/preview", { heading: "<b>{{count}} people</b> looked" });
  assert.equal(preview.status, 200);
  assert.equal(preview.body.subject, "2 members visited your profile");
  assert.match(preview.body.html, /&lt;b&gt;2 people&lt;\/b&gt; looked/, "texts are escaped");
  assert.match(preview.body.html, /Abhyasi Matrimony/);
  assert.match(preview.body.html, /static\/email\/logo@2x\.png/);
  assert.match(preview.body.html, /Download the mobile app/);
  assert.equal((await call("POST", "/visitorAlert/preview", { intro: "x".repeat(601) })).status, 400);

  const tests = [];
  for (let i = 0; i < 6; i++) tests.push((await call("POST", "/interestReceived/test", { email: "admin-test@example.com" })).status);
  assert.deepEqual(tests, [200, 200, 200, 200, 200, 429]);
  assert.equal((await call("POST", "/interestAccepted/test", { email: "not-an-email" })).status, 400);

  const reset = await call("DELETE", "/matchAlert");
  assert.equal(reset.status, 200);
  assert.deepEqual([reset.body.template.customized, reset.body.template.current.subject], [false, "{{countText}} for you, {{firstName}}"]);

  // The pictures of the emails are public.
  const logo = await fetch(`http://127.0.0.1:${PORT}/static/email/logo@2x.png`);
  assert.deepEqual([logo.status, logo.headers.get("content-type")], [200, "image/png"]);
});

test("contact alert emails: interest received and accepted, not when switched off by the member or by admins", async () => {
  const admin = await makeMember({ role: "admin" });
  const [woman, man, off, other] = [await makeMember(), await makeMember({}, { gender: "M" }), await makeMember(), await makeMember()];
  await User.updateOne({ _id: off.id }, { "notificationPrefs.email.contactAlert": false });
  const emailOf = async (member) => (await User.findById(member.id).lean()).email;
  const mailed = async (to, pattern, wait = 3000) => {
    const line = new RegExp(`\\[mail\\] ${(await emailOf(to)).replace(/[.]/g, "\\.")} ${pattern}`);
    for (let t = 0; t < wait; t += 100) {
      if (line.test(output)) return true;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    return false;
  };
  const send = (from, to) => api("POST", "/interest/sendInterest", { token: from.token, body: { targetId: to.id } });

  assert.equal((await send(man, woman)).status, 200);
  assert.ok(await mailed(woman, ".+ has sent you an interest"), "interest received mail");
  assert.equal((await api("POST", "/interest/updateInterest", { token: woman.token, body: { _id: man.id, status: "accept" } })).status, 200);
  assert.ok(await mailed(man, ".+ accepted your interest"), "interest accepted mail");

  assert.equal((await send(man, off)).status, 200);
  assert.equal(await mailed(off, ".+ has sent you an interest", 800), false, "the member switched contact alerts off");

  const put = (body) => api("PUT", "/chAdmin/emailTemplates/interestReceived", { token: admin.token, body });
  assert.equal((await put({ enabled: false })).status, 200);
  const second = await makeMember({}, { gender: "M" }); // a new sender: interests per sender are rate limited
  assert.equal((await send(second, other)).status, 200);
  assert.equal(await mailed(other, ".+ has sent you an interest", 800), false, "switched off by admins");
  assert.equal((await api("DELETE", "/chAdmin/emailTemplates/interestReceived", { token: admin.token })).status, 200);
});

test("hard delete removes the member's photos and ID proof; hiding the profile keeps them", async () => {
  const image = await sharp({ create: { width: 700, height: 700, channels: 3, background: "#6e0a2c" } }).jpeg().toBuffer();
  const upload = async (member, url, field) => {
    const form = new FormData();
    form.append(field, new Blob([image], { type: "image/jpeg" }), "p.jpg");
    form.append("primary", "true");
    return api("POST", url, { token: member.token, raw: form });
  };
  const there = (...parts) => fs.existsSync(path.join(storage, ...parts));
  const gone = async (...parts) => {
    for (let i = 0; i < 40 && there(...parts); i++) await new Promise((resolve) => setTimeout(resolve, 50));
    return !there(...parts);
  };

  const member = await makeMember();
  const photo = await upload(member, "/profile/uploadProfilePic", "profilePhoto");
  assert.equal(photo.status, 200, JSON.stringify(photo.body));
  const key = (await User.findById(member.id).lean()).profilePic[0].s3Link;
  assert.equal((await api("GET", `/profile/file/${member.id}/${photo.body.id}?w=400`)).status, 200); // makes a cached copy
  const proof = await upload(member, "/srcmDetails/uploadSrcmId", "srcmPhoto");
  assert.equal(proof.status, 200, JSON.stringify(proof.body));
  const saved = await api("PATCH", "/srcmDetails/updateSrcmDetails", { token: member.token, body: { srcmIdNumber: "ABC1234", srcmIdFilename: proof.body.fileName } });
  assert.equal(saved.status, 200, JSON.stringify(saved.body));
  assert.ok(there("dp", key) && there("cache", `480-${key}.webp`) && there("srcm", proof.body.fileName));

  // Hidden for a while: everything stays, ready for when the member comes back.
  assert.equal((await api("POST", "/profile/hide", { token: member.token, body: { days: 7 } })).status, 200);
  await new Promise((resolve) => setTimeout(resolve, 300));
  assert.ok(there("dp", key) && there("srcm", proof.body.fileName), "hiding must keep the files");
  assert.equal((await api("POST", "/profile/unhide", { token: member.token })).status, 200);
  assert.equal((await api("GET", `/profile/file/${member.id}/${photo.body.id}`)).status, 200);

  // A file another member's record still points to is never removed.
  const other = await makeMember();
  await User.updateOne({ _id: other.id }, { $push: { profilePic: { s3Link: key, id: "shared-1", primary: true } } });

  // Conversations of the member, kept while hidden.
  const friend = await makeMember({}, { gender: "M" });
  const Chat = schema("chat");
  const Started = schema("chatInitiation");
  await Chat.create([{ sender_id: member.id, receiver_id: friend.id, message: "hello" }, { sender_id: friend.id, receiver_id: member.id, message: "hi" }]);
  await Started.create({ initiator_id: friend.id, receiver_id: member.id });
  await Chat.create({ sender_id: friend.id, receiver_id: other.id, message: "not about the member" });

  // Gold Badge proof and selfie, stored next to the SRCM ID proofs.
  const badge = { docFile: `badge-doc-${member.id}.jpg`, selfieFile: `badge-selfie-${member.id}.jpg` };
  for (const name of Object.values(badge)) fs.writeFileSync(path.join(storage, "srcm", name), image);
  await User.updateOne({ _id: member.id }, { $set: { badgeVerification: { status: "pending", docType: "aadhaar", ...badge } } });

  // Deleted for good: records go, then the files (in the background).
  assert.equal((await api("DELETE", "/auth/deleteProfile", { token: member.token, body: { reasonForDeletion: 1 } })).status, 200);
  assert.equal(await Chat.countDocuments({ $or: [{ sender_id: member.id }, { receiver_id: member.id }] }), 0, "their messages are removed");
  assert.equal(await Started.countDocuments({ $or: [{ initiator_id: member.id }, { receiver_id: member.id }] }), 0, "chat starts are removed");
  assert.equal(await Chat.countDocuments({ receiver_id: other.id }), 1, "other members' chats stay");
  assert.ok(await gone("srcm", proof.body.fileName), "the ID proof must be removed");
  assert.ok(await gone("srcm", badge.docFile), "the Gold Badge ID proof must be removed");
  assert.ok(await gone("srcm", badge.selfieFile), "the Gold Badge selfie must be removed");
  assert.ok(there("dp", key), "a photo still used by another member stays");
  const archived = await schema("deletedUser").findById(member.id).lean();
  assert.ok(archived, "the account is archived");
  assert.equal(archived.profilePic?.length || 0, 0, "the archive keeps no file names of removed files");

  // Once nobody uses it any more, deleting the last member removes it with its cached copies.
  assert.equal((await api("DELETE", "/auth/deleteProfile", { token: other.token, body: { reasonForDeletion: 1 } })).status, 200);
  assert.ok(await gone("dp", key), "the photo must be removed");
  assert.ok(await gone("cache", `480-${key}.webp`), "its cached copies must be removed");
});

test("app version: admins set one version; older apps must update, newer and equal ones not", async () => {
  const none = await api("GET", "/auth/appVersion");
  assert.equal(none.status, 200, JSON.stringify(none.body));
  assert.equal(none.body.version, "");
  assert.equal(none.body.forceUpdate, false);

  const admin = await makeMember({ role: "admin" });
  const member = await makeMember();
  const set = (body, token = admin.token) => api("POST", "/chAdmin/appVersion", { token, body });
  assert.notEqual((await set({ version: "1.0.10" }, member.token)).status, 200, "members cannot set it");
  assert.equal((await set({ version: "one" })).status, 400);
  assert.equal((await set({ version: "1.0.10", androidUrl: "http://not-https" })).status, 400);
  const saved = await set({ version: "1.0.10", androidUrl: "https://play.google.com/store/apps/details?id=x.y" });
  assert.equal(saved.status, 200, JSON.stringify(saved.body));

  const latest = (await api("GET", "/auth/appVersion")).body;
  assert.equal(latest.version, "1.0.10");
  assert.equal(latest.forceUpdate, true);
  assert.equal(latest.androidUrl, "https://play.google.com/store/apps/details?id=x.y");
  assert.equal(latest.iosUrl, "");
  assert.equal((await set({ version: "1.0.11" })).status, 200);
  assert.equal((await api("GET", "/auth/appVersion")).body.androidUrl, "https://play.google.com/store/apps/details?id=x.y", "a link left out is kept");

  // Older apps that ask the old way get the same answer, compared part by part.
  const check = async (v) => (await api("GET", `/auth/checkUpdate/${v}`)).body.message.forceUpgrade;
  assert.equal(await check("1.0.9"), true);
  assert.equal(await check("1.0.10"), true);
  assert.equal(await check("1.0.11"), false);
  assert.equal(await check("1.1.0"), false);
  const settings = (await api("GET", "/chAdmin/settings", { token: admin.token })).body;
  assert.equal(settings.appVersion, "1.0.11");
  assert.equal(settings.appStore.androidUrl, "https://play.google.com/store/apps/details?id=x.y");
});

test("Gold Badge: a member sends an ID proof, admins approve or reject it, approved members show the badge", async () => {
  const admin = await makeMember({ role: "admin" });
  const man = await makeMember({}, { gender: "M" });
  const woman = await makeMember({}, { country: "Test_Badge" });
  const mine = async () => (await api("GET", "/verification", { token: woman.token })).body;
  const send = async (kind, file, type = "image/jpeg") => {
    const form = new FormData();
    form.append("srcmPhoto", new Blob([file], { type }), "id.jpg");
    return api("POST", `/verification/upload?kind=${kind}`, { token: woman.token, raw: form });
  };
  const submit = (docType) => api("POST", "/verification/submit", { token: woman.token, body: { docType } });
  const badgeOnCard = async () => (await api("POST", "/dashboard/matches", { token: man.token, body: { page: 1, filters: { country: ["Test_Badge"] } } })).body.filteredProfiles[0].goldBadge;
  const badgeOnProfile = async () => (await api("GET", `/dashboard/getDetailView1/${woman.id}`, { token: man.token })).body.data.miscellaneous.goldBadge;
  const call = (method, url, body, token = admin.token) => api(method, `/chAdmin${url}`, { token, body });
  const image = await sharp({ create: { width: 300, height: 200, channels: 3, background: "#777777" } }).jpeg().toBuffer();

  assert.equal((await api("GET", "/verification")).status, 401);
  assert.equal((await mine()).status, "none");
  assert.ok((await mine()).docTypes.some((d) => d.value === "aadhaar"));
  assert.equal((await submit("aadhaar")).status, 400, "no ID proof yet");
  assert.equal((await send("passport-photo", image)).status, 400, "unknown kind");
  assert.equal((await send("doc", Buffer.from("<html>"), "text/html")).status, 400, "only images and PDFs");
  const doc = await send("doc", image);
  assert.equal(doc.status, 200, JSON.stringify(doc.body));
  assert.equal((await api("GET", doc.body.fileUrl.replace("/api", ""))).status, 200, "the member's own signed link opens");
  assert.equal((await send("selfie", image)).status, 200);
  assert.equal((await submit("bank-card")).status, 400, "unknown ID type");
  const sent = await submit("aadhaar");
  assert.equal(sent.status, 200, JSON.stringify(sent.body));
  assert.equal(sent.body.status, "pending");
  assert.equal((await submit("aadhaar")).status, 400, "already waiting");
  assert.equal((await send("doc", image)).status, 400, "no changes while it is checked");
  assert.equal(await badgeOnCard(), false);

  assert.equal((await call("GET", "/badgeVerifications", undefined, woman.token)).status, 403, "members cannot see the list");
  let list = (await call("GET", "/badgeVerifications?status=pending")).body;
  assert.equal(list.counts.pending, 1);
  const row = list.items.find((item) => String(item._id) === woman.id);
  assert.ok(row && row.docUrl && row.selfieUrl && row.docTypeLabel === "Aadhaar card");
  assert.equal((await api("GET", row.docUrl.replace("/api", ""))).status, 200, "admins open the ID proof");
  assert.equal((await call("GET", "/badgeVerifications?status=everything")).status, 400);
  assert.equal((await call("POST", `/badgeVerifications/${woman.id}/reject`, { reason: "" })).status, 400, "a reason is needed");
  assert.equal((await call("POST", `/badgeVerifications/${woman.id}/reject`, { reason: "The photo is blurred" })).status, 200);
  assert.deepEqual([(await mine()).status, (await mine()).reason], ["rejected", "The photo is blurred"]);
  assert.equal((await call("POST", `/badgeVerifications/${woman.id}/approve`)).status, 400, "only waiting requests are approved");

  assert.equal((await send("doc", image)).status, 200, "after a rejection the member sends again");
  assert.equal((await submit("srcm")).status, 200);
  assert.equal((await mine()).reason, null);
  const approved = await call("POST", `/badgeVerifications/${woman.id}/approve`);
  assert.equal(approved.status, 200, JSON.stringify(approved.body));
  assert.equal((await mine()).status, "verified");
  assert.equal(await badgeOnCard(), true);
  assert.equal(await badgeOnProfile(), true);
  assert.equal((await send("doc", image)).status, 400, "verified members keep their proof");
  list = (await call("GET", "/badgeVerifications?status=verified")).body;
  assert.ok(list.items.some((item) => String(item._id) === woman.id));

  assert.equal((await call("POST", `/badgeVerifications/${woman.id}/reject`, { reason: "Proof belongs to someone else" })).status, 200, "admins can take the badge back");
  assert.equal(await badgeOnCard(), false);
  assert.equal((await call("POST", `/badgeVerifications/000000000000000000000000/approve`)).status, 404);
});

test("profile fields: LinkedIn, whose number, parents' names, native place, horoscope must; DOB and marital status change once", async () => {
  const member = await makeMember({}, { gender: "M", dob: new Date(1992, 7, 18) });
  const other = await makeMember();
  const edit = (body, token = member.token) => api("PATCH", "/personalDetails/editProfile", { token, body });
  const mine = async () => (await api("GET", "/personalDetails/getUserProfileData", { token: member.token })).body.data;

  // LinkedIn: only a linkedin.com profile link, saved in one clean form; empty clears it.
  assert.equal((await edit({ section: "career", linkedInUrl: "https://evil.example.com/in/x" })).status, 400);
  assert.equal((await edit({ section: "career", linkedInUrl: "javascript:alert(1)" })).status, 400);
  assert.equal((await edit({ section: "career", linkedInUrl: "www.LinkedIn.com/in/abhilekh-singh/" })).status, 200);
  assert.equal((await mine()).career.linkedInUrl, "https://www.linkedin.com/in/abhilekh-singh");

  // Whose number is this.
  assert.equal((await edit({ section: "contact", numberBelongsTo: "neighbour" })).status, 400);
  assert.equal((await edit({ section: "contact", numberBelongsTo: "parent" })).status, 200);
  assert.equal((await mine()).contact.numberBelongsTo, "parent");

  // Family: parents' names (letters only), native place.
  assert.equal((await edit({ section: "family", fatherName: "R<script>" })).status, 400);
  const family = await edit({ section: "family", fatherName: "  Ramesh Singh ", motherName: "Sunita Devi", familyOriginallyFrom: "Ghazipur, Uttar Pradesh" });
  assert.equal(family.status, 200, JSON.stringify(family.body));
  const saved = (await mine()).family;
  assert.deepEqual([saved.fatherName, saved.motherName, saved.familyOriginallyFrom], ["Ramesh Singh", "Sunita Devi", "Ghazipur, Uttar Pradesh"]);

  // Horoscope match is must.
  assert.equal((await edit({ section: "horoscope", horoscopeMatch: "maybe" })).status, 400);
  assert.equal((await edit({ section: "horoscope", horoscopeMatch: "must" })).status, 200);
  assert.equal((await mine()).horoscope.horoscopeMatch, "must");

  // Others see the native place and "horoscope match is must", never the parents' names; LinkedIn and
  // whose number only with the contact details.
  const seen = (await api("GET", `/dashboard/getDetailView1/${member.id}`, { token: other.token })).body;
  const data = seen.data || seen;
  assert.equal(data.family?.familyOriginallyFrom, "Ghazipur, Uttar Pradesh", JSON.stringify(seen).slice(0, 300));
  assert.equal(data.kundali?.horoscopeMatch, "must");
  assert.equal(data.family?.fatherName, undefined);
  assert.equal(data.family?.motherName, undefined);
  assert.equal(data.career?.linkedInUrl || "", "");

  // Date of birth and marital status: one change each; the same value again is no change.
  assert.deepEqual((await mine()).critical.editsLeft, { dob: 1, maritalStatus: 1 });
  assert.equal((await edit({ section: "critical", dob: "1992-08-18" })).status, 200, "same day is no change");
  assert.deepEqual((await mine()).critical.editsLeft, { dob: 1, maritalStatus: 1 });
  assert.equal((await edit({ section: "critical", maritalStatus: "Separated?" })).status, 400, "unknown status");
  assert.equal((await edit({ section: "critical", dob: "1992-08-19", maritalStatus: "div" })).status, 200);
  assert.deepEqual((await mine()).critical.editsLeft, { dob: 0, maritalStatus: 0 });
  const second = await edit({ section: "critical", dob: "1992-08-20" });
  assert.equal(second.status, 400);
  assert.equal(second.body.locked, true);
  assert.match(second.body.err, /only once/);
  assert.equal((await edit({ section: "critical", maritalStatus: "nvm" })).status, 400);
  assert.equal((await api("PATCH", "/personalDetails", { token: member.token, body: { maritalStatus: "wid" } })).status, 400, "not around the rule either");
  let personal = await Personal.findOne({ clientID: member.id }).lean();
  assert.deepEqual([personal.dob.toISOString().slice(0, 10), personal.maritalStatus], ["1992-08-19", "div"]);

  // Admins may still change them, and that does not use up anything.
  const admin = await makeMember({ role: "admin" });
  assert.notEqual((await api("POST", `/chAdmin/members/${member.id}/critical`, { token: member.token, body: { maritalStatus: "nvm" } })).status, 200);
  const byAdmin = await api("POST", `/chAdmin/members/${member.id}/critical`, { token: admin.token, body: { dob: "1992-08-18", maritalStatus: "nvm" } });
  assert.equal(byAdmin.status, 200, JSON.stringify(byAdmin.body));
  personal = await Personal.findOne({ clientID: member.id }).lean();
  assert.deepEqual([personal.dob.toISOString().slice(0, 10), personal.maritalStatus, personal.criticalEdits.dob], ["1992-08-18", "nvm", 1]);
});

test("caste preference: admins switch it off and on; saved castes are kept", async () => {
  const admin = await makeMember({ role: "admin" });
  const man = await makeMember({}, { gender: "M", country: "Test_Caste" });
  const woman = await makeMember({}, { country: "Test_Caste", cast: "cY" });
  const preference = () => api("GET", "/preference", { token: man.token });
  const stored = async () => (await schema("partnerPreference").findOne({ clientID: man.id }).lean()).cast;
  const daily = async () => (await api("POST", "/dashboard/matches", { token: man.token, body: { list: "daily", page: 1, filters: { country: ["Test_Caste"] } } })).body.filteredProfiles.map(({ clientID }) => String(clientID));
  const toggle = (castePreference, token = admin.token) => api("POST", "/chAdmin/settings", { token, body: { castePreference } });

  assert.equal((await api("GET", "/settings")).body.data.castePreference, true, "on by default");
  assert.equal((await api("PATCH", "/preference", { token: man.token, body: { caste: ["cX"] } })).status, 200);
  assert.ok(!(await daily()).includes(woman.id), "her caste is not the one he asked for");

  // Only admins; only true or false; the contact details need not be sent again.
  assert.notEqual((await toggle(false, man.token)).status, 200);
  assert.equal((await toggle("maybe")).status, 400);
  const before = (await api("GET", "/settings")).body.data;
  const off = await toggle(false);
  assert.equal(off.status, 200, JSON.stringify(off.body));
  assert.deepEqual(off.body.settings, { ...before, castePreference: false });
  assert.equal((await api("GET", "/settings")).body.data.castePreference, false);

  // Off: a caste sent is ignored, none is read back, and matches leave the saved one out.
  assert.equal((await api("PATCH", "/preference", { token: man.token, body: { caste: ["cZ"], maritalStatus: ["nvm"] } })).status, 200);
  assert.deepEqual(await stored(), ["cX"]);
  const read = (await preference()).body.data;
  assert.deepEqual([read.cast, read.caste, read.maritalStatus], [undefined, undefined, ["nvm"]]);
  assert.ok((await daily()).includes(woman.id));

  // On again: the saved caste is back.
  assert.equal((await toggle(true)).status, 200);
  assert.deepEqual((await preference()).body.data.caste, ["cX"]);
  assert.ok(!(await daily()).includes(woman.id));
  assert.equal((await api("POST", "/chAdmin/settings", { token: admin.token, body: { supportEmail: "help@example.com", supportPhone: "+91-9876543210" } })).status, 200);
  assert.equal((await api("GET", "/settings")).body.data.castePreference, true, "saving the contact details leaves the switch alone");
});

test("push token: saved after login, one phone belongs to one member; every push says which page to open", async () => {
  const first = await makeMember();
  const second = await makeMember();
  const save = (token, fcmToken) => api("PUT", "/account/fcmToken", { token, body: { fcmToken } });
  const tokenOf = async (member) => (await User.findById(member.id).select("fcmToken").lean()).fcmToken;

  assert.equal((await api("PUT", "/account/fcmToken", { body: { fcmToken: "phone-A" } })).status, 401, "login needed");
  assert.equal((await save(first.token, "")).status, 400);
  assert.equal((await save(first.token, "phone-A")).status, 200);
  assert.equal(await tokenOf(first), "phone-A");
  // The second member logs in on the same phone: the first one no longer gets its pushes.
  assert.equal((await save(second.token, "phone-A")).status, 200);
  assert.deepEqual([await tokenOf(first), await tokenOf(second)], [null, "phone-A"]);

  const { messageFor } = require("../helper_functions/notification");
  const chat = messageFor("New message from Asha", "Tap to read and reply.", { type: "chat", route: "/messages/abc", tag: "chat-abc" });
  assert.deepEqual(chat.data, { type: "chat", route: "/messages/abc", tag: "chat-abc" });
  assert.equal(chat.android.notification.tag, "chat-abc");
  assert.equal(chat.android.notification.channelId, "abhyasi_updates");
  assert.deepEqual(messageFor("Hi", "there").data, { type: "general", route: "/" });
});

test("admin edits drop-down lists; options in use cannot be deleted", async () => {
  const admin = await makeMember({ role: "admin" });
  const member = await makeMember();
  const call = (method, url, body) => api(method, `/chAdmin/dropdowns${url}`, { token: admin.token, body });
  const lookupOf = async () => (await api("GET", "/lookup", { token: member.token })).body.lookupData[0];

  const lists = (await call("GET", "")).body.lists;
  assert.ok(lists.some((list) => list.key === "cities") && lists.some((list) => list.key === "casts"));

  // Add, rename, refuse a duplicate; the public list changes at once
  const added = (await call("POST", "/religion", { label: " Test  Faith " })).body.item;
  assert.deepEqual([added.label, added.value], ["Test Faith", "test_faith"]);
  assert.equal((await call("POST", "/religion", { label: "test faith" })).status, 400);
  assert.ok((await lookupOf()).religion.some((option) => option.value === "test_faith"));
  assert.equal((await call("PATCH", "/religion/test_faith", { label: "Test Belief" })).status, 200);
  assert.equal((await lookupOf()).religion.find((option) => option.value === "test_faith").label, "Test Belief");

  // In use: no delete; unused: deleted
  await Personal.updateOne({ clientID: member.id }, { $set: { religion: "test_faith" } }, { upsert: true });
  const page = (await call("GET", "/religion?q=belief")).body;
  assert.deepEqual([page.total, page.items[0].used], [1, 1]);
  assert.equal((await call("DELETE", "/religion/test_faith")).status, 409);
  await Personal.updateOne({ clientID: member.id }, { $unset: { religion: 1 } });
  assert.equal((await call("DELETE", "/religion/test_faith")).status, 200);
  assert.ok(!(await lookupOf()).religion.some((option) => option.value === "test_faith"));

  // Mirrored list and scale list
  await call("POST", "/highestEducation", { label: "Test Degree" });
  const both = await lookupOf();
  assert.ok(both.highestEducation.some((o) => o.value === "test_degree") && both.qualification.some((o) => o.value === "test_degree"));
  assert.equal((await call("POST", "/income", { label: "Rs. 1 Crore+" })).status, 400);

  // Places: country, state, city; deleting the country removes its states and cities
  const country = (await call("POST", "/countries", { label: "Testland" })).body.item;
  const state = (await api("POST", `/chAdmin/dropdowns/states?country=${country.value}`, { token: admin.token, body: { label: "North" } })).body.item;
  const city = (await api("POST", `/chAdmin/dropdowns/cities?state=${state.value}`, { token: admin.token, body: { label: "Capital" } })).body.item;
  assert.equal((await call("GET", `/cities?state=${state.value}`)).body.items[0].label, "Capital");
  await Personal.updateOne({ clientID: member.id }, { $set: { city: city.value } });
  assert.equal((await call("DELETE", `/states/${state.value}?country=${country.value}`)).status, 409);
  await Personal.updateOne({ clientID: member.id }, { $unset: { city: 1 } });
  assert.equal((await call("DELETE", `/countries/${country.value}`)).status, 200);
  assert.equal((await schema("state").countDocuments({ country_id: country.value })) + (await schema("city").countDocuments({ state_id: state.value })), 0);
  assert.equal((await api("GET", "/chAdmin/dropdowns/religion", { token: member.token })).status >= 400, true);
});

test("languages: the app's language names drop-down options; codes, heights and castes stay; admins name options in each language", async () => {
  const admin = await makeMember({ role: "admin" });
  const member = await makeMember();
  const lookupIn = async (headers, query = "") => (await api("GET", `/lookup${query}`, { token: member.token, headers })).body.lookupData[0];
  const name = (lookup, list, value) => lookup[list].find((option) => String(option.value) === String(value))?.label;

  const english = await lookupIn({});
  const hindi = await lookupIn({ "Accept-Language": "hi" });
  assert.deepEqual([name(english, "religion", "hin"), name(hindi, "religion", "hin")], ["Hindu", "हिंदू"]);
  assert.equal(name(hindi, "maritalStatus", "nvm"), "अविवाहित");
  assert.deepEqual(hindi.religion.map((o) => o.value), english.religion.map((o) => o.value), "codes never change");
  assert.deepEqual(hindi.height, english.height, "heights are the same in every language");
  assert.deepEqual(hindi.casts.slice(0, 5), english.casts.slice(0, 5), "castes keep their names");
  assert.ok(hindi.religion.every((o) => !("labels" in o)));
  assert.equal(name(await lookupIn({}, "?lang=hi"), "religion", "hin"), "हिंदू");
  assert.equal(name(await lookupIn({ "Accept-Language": "hi-IN,hi;q=0.9,en;q=0.8" }), "religion", "hin"), "Hindu", "a browser's own list does not count");
  // Every app language has its own names: Tamil, Telugu, Kannada, Malayalam
  const south = { ta: "இந்து", te: "హిందూ", kn: "ಹಿಂದೂ", ml: "ഹിന്ദു" };
  for (const [lang, hindu] of Object.entries(south)) {
    const lookup = await lookupIn({ "Accept-Language": lang });
    assert.equal(name(lookup, "religion", "hin"), hindu, lang);
    assert.deepEqual(lookup.height, english.height, `${lang}: heights stay`);
  }

  // The member's language is remembered, for push and email
  assert.ok(await waitFor(async () => (await User.findById(member.id).lean()).language === "ml"));
  await lookupIn({ "Accept-Language": "hi" });
  assert.ok(await waitFor(async () => (await User.findById(member.id).lean()).language === "hi"));
  // A one-off ?lang=en answer (the English biodata) does not change it
  await api("GET", "/lookup?lang=en", { token: member.token, headers: { "Accept-Language": "hi" } });
  await new Promise((resolve) => setTimeout(resolve, 150));
  assert.equal((await User.findById(member.id).lean()).language, "hi");

  // Admin: the built-in Hindi draft, an own Hindi name, and back to the draft
  const call = (method, url, body) => api(method, `/chAdmin/dropdowns${url}`, { token: admin.token, body });
  const row = (await call("GET", "/religion?q=hindu")).body.items[0];
  assert.deepEqual([row.names.hi, row.defaults.hi], ["", "हिंदू"]);
  assert.deepEqual((await call("GET", "/casts")).body.list.languages, []);
  const renamed = (await call("PATCH", "/religion/hin", { names: { hi: "हिन्दू धर्म" } })).body.item;
  assert.deepEqual([renamed.label, renamed.names.hi], ["Hindu", "हिन्दू धर्म"]);
  assert.equal(name(await lookupIn({ "Accept-Language": "hi" }), "religion", "hin"), "हिन्दू धर्म");
  assert.equal(name(await lookupIn({}), "religion", "hin"), "Hindu");
  await call("PATCH", "/religion/hin", { names: { hi: "" } });
  assert.equal(name(await lookupIn({ "Accept-Language": "hi" }), "religion", "hin"), "हिंदू");
  assert.equal((await call("PATCH", "/height/60", { names: { hi: "पाँच फ़ुट" } })).status, 400, "scales have only English names");
  const added = (await call("POST", "/hobbies", { label: "Kite flying", names: { hi: "पतंगबाज़ी" } })).body.item;
  assert.equal(name(await lookupIn({ "Accept-Language": "hi" }), "hobbies", added.value), "पतंगबाज़ी");
  await call("DELETE", `/hobbies/${added.value}`);

  // Push notifications follow the member's language; unknown texts and English members get English
  const { pushText } = require("../helper_functions/i18n");
  assert.equal(pushText("hi", "Interest received!"), "नई रुचि मिली!");
  assert.equal(pushText("hi", "New message from Riya"), "Riya का नया संदेश");
  assert.equal(pushText("en", "Interest received!"), "Interest received!");
  assert.equal(pushText("hi", "Diwali offer: 20% off"), "Diwali offer: 20% off");
  assert.equal(pushText("ta", "New message from Riya"), "Riya இடமிருந்து புதிய மெசேஜ்");
  assert.equal(pushText("ml", "Interest received!"), "പുതിയ താൽപ്പര്യം ലഭിച്ചു!");

  // Messages of answers: in the app's language, also for errors; English without one
  const wrong = (headers) => api("POST", "/auth/login", { body: { phoneNumber: "9999999999", password: "Nope@1234" }, headers });
  const [en, hi] = [await wrong({}), await wrong({ "Accept-Language": "hi" })];
  assert.equal(hi.status, en.status);
  for (const key of ["message", "err"]) if (typeof en.body[key] === "string") assert.notEqual(hi.body[key], en.body[key], `${key} in Hindi`);
  assert.equal((await api("GET", "/dashboard/nope", { token: member.token, headers: { "Accept-Language": "hi" } })).body.message, "नहीं मिला।");
  const { messageText, uiText } = require("../helper_functions/i18n");
  assert.deepEqual([uiText("From Uttar Pradesh", "hi"), uiText("Active today", "hi"), uiText("Active today", "en")], ["Uttar Pradesh से", "आज एक्टिव", "Active today"]);
  const panel = (await api("POST", "/dashboard/matchFilters", { token: member.token, body: {}, headers: { "Accept-Language": "hi" } })).body;
  if (panel.groups) assert.ok(panel.groups.some((group) => group.title === "धर्म" || group.title === "स्मार्ट फ़िल्टर"), "filter titles in Hindi");
  assert.equal(messageText("hi", "Please wait 30 seconds before asking for a new OTP."), "नया OTP माँगने से पहले कृपया 30 सेकंड रुकें।");
  for (const lang of ["ta", "te", "kn", "ml"]) {
    assert.notEqual(messageText(lang, "Please wait 30 seconds before asking for a new OTP."), "Please wait 30 seconds before asking for a new OTP.", lang);
    assert.ok(messageText(lang, "Please wait 30 seconds before asking for a new OTP.").includes("30"), `${lang} keeps the number`);
    assert.notEqual(uiText("Active today", lang), "Active today", lang);
  }
  const wrongTa = await wrong({ "Accept-Language": "te" });
  for (const key of ["message", "err"]) if (typeof en.body[key] === "string") assert.notEqual(wrongTa.body[key], en.body[key], `${key} in Telugu`);
});

// ---- Reports, blocks, content filter and moderation (App Store guideline 1.2) ----
const Report = schema("report");
const supportEmail = async () => (await api("GET", "/settings")).body.data.supportEmail;
const mailCount = (to, subject) => output.split("\n").filter((line) => line.startsWith(`[mail] ${to} ${subject}`)).length;
const waitFor = async (check, ms = 3000) => {
  for (let waited = 0; waited < ms; waited += 50) {
    if (await check()) return true;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  return false;
};
const heartsIdOf = async (member) => (await User.findById(member.id).lean()).heartsId;

test("report: checks, one open report per pair, at most 10 a day, support is emailed", async () => {
  const [reporter, target] = [await makeMember({}, { gender: "M" }), await makeMember()];
  const admin = await makeMember({ role: "admin" });
  const report = (body, token = reporter.token) => api("POST", "/report", { token, body });

  assert.equal((await api("POST", "/report", { body: { targetUserId: target.id, reason: "fake" } })).status, 401);
  for (const [body, why] of [
    [{ targetUserId: reporter.id, reason: "fake" }, "own profile"],
    [{ targetUserId: target.id, reason: "blocked" }, "blocked is not a member reason"],
    [{ targetUserId: target.id, reason: "rude" }, "unknown reason"],
    [{ targetUserId: target.id }, "no reason"],
    [{ targetUserId: "not-an-id", reason: "fake" }, "bad id"],
    [{ targetUserId: "64b000000000000000000000", reason: "fake" }, "no such member"],
    [{ targetUserId: admin.id, reason: "fake" }, "admins are not members"],
    [{ targetUserId: target.id, reason: "fake", messageId: "64b000000000000000000000" }, "message not between the two"],
    [{ targetUserId: target.id, reason: "fake", context: "block" }, "members cannot send block context"],
  ]) {
    const { status, body: answer } = await report(body);
    assert.equal(status, 400, why);
    assert.equal(answer.status, "failed");
  }

  const support = await supportEmail();
  const subject = "New report:";
  const before = mailCount(support, subject);
  const first = await report({ targetUserId: target.id, reason: "fake", details: "  Photos are of a film star  " });
  assert.equal(first.status, 200, JSON.stringify(first.body));
  assert.deepEqual([first.body.code, first.body.status, first.body.success, first.body.message], ["CH200", "success", true, "Thank you. Our team will review this within 24 hours."]);
  const second = await report({ targetUserId: target.id, reason: "money", details: "Asked me for money too" });
  assert.equal(second.status, 200);
  const saved = await Report.find({ reporterId: reporter.id, targetUserId: target.id }).lean();
  assert.equal(saved.length, 1, "the open report is updated, not repeated");
  assert.deepEqual([saved[0].reason, saved[0].details, saved[0].context, saved[0].status], ["money", "Asked me for money too", "profile", "open"]);
  assert.ok(await waitFor(() => mailCount(support, subject) === before + 1), "support gets one email for the new report");

  // 10 reports a day at most (reports already handled count too)
  const fresh = await makeMember({}, { gender: "M" });
  await Report.insertMany(Array.from({ length: 10 }, () => ({ reporterId: fresh.id, targetUserId: new mongoose.Types.ObjectId(), reason: "other", context: "profile", status: "dismissed" })));
  const limited = await report({ targetUserId: target.id, reason: "abusive" }, fresh.token);
  assert.equal(limited.status, 429);
  assert.match(limited.body.message, /up to 10 reports a day/);
  await Report.collection.updateMany({ reporterId: new mongoose.Types.ObjectId(fresh.id) }, { $set: { createdAt: new Date(Date.now() - 25 * 60 * 60 * 1000) } });
  assert.equal((await report({ targetUserId: target.id, reason: "abusive" }, fresh.token)).status, 200, "older reports do not count");
});

test("block: recorded for the team, support emailed, and both members disappear for each other everywhere at once", async () => {
  const flags = { chat: true, topProfiles: true, profileVisitors: true };
  const a = await makeMember({ ...withPlan({}, flags), kycStatus: "verified" }, { gender: "M", country: "Test_Block" });
  const b = await makeMember({ ...withPlan({}, flags), kycStatus: "verified" }, { country: "Test_Block" });
  await photoOf(a);
  await photoOf(b);
  const lists = ["all", "daily", "new", "top"];
  const matchIds = async (who, list) => {
    const { status, body } = await api("POST", "/dashboard/matches", { token: who.token, body: { list, page: 1, limit: 50, filters: { country: ["Test_Block"] } } });
    assert.equal(status, 200, `${list}: ${JSON.stringify(body)}`);
    return body.filteredProfiles.map(({ clientID }) => String(clientID));
  };
  const idsOf = async (who, url, key = "filteredProfiles") => ((await api("GET", url, { token: who.token })).body[key] || []).map(({ clientID }) => String(clientID));
  const chatIds = async (who) => (await api("GET", "/chat/list", { token: who.token })).body.data.map(({ userId }) => String(userId));
  const say = (from, to, message) => api("POST", "/chat/sendMessage", { token: from.token, body: { receiverId: to.id, message } });

  const seeEachOther = async (expected) => {
    for (const list of lists) {
      assert.equal((await matchIds(a, list)).includes(b.id), expected, `A sees B in ${list}: ${expected}`);
      assert.equal((await matchIds(b, list)).includes(a.id), expected, `B sees A in ${list}: ${expected}`);
    }
  };
  await seeEachOther(true);

  // First block: gone from every match list and search, both ways; recorded for the team; support told
  const support = await supportEmail();
  const mailsBefore = mailCount(support, "Member blocked:");
  const blocked = await api("POST", `/dashboard/blockProfile/${b.id}`, { token: a.token, body: { reason: "harassment", details: "Keeps messaging" } });
  assert.equal(blocked.status, 200, JSON.stringify(blocked.body));
  await seeEachOther(false);
  assert.equal((await api("GET", `/auth/searchByProfileID/${await heartsIdOf(b)}`, { token: a.token })).status, 400, "search by ID: B for A");
  assert.equal((await api("GET", `/auth/searchByProfileID/${await heartsIdOf(a)}`, { token: b.token })).status, 400, "search by ID: A for B");
  assert.equal((await api("GET", `/dashboard/getDetailView1/${a.id}`, { token: b.token })).status, 400, "B cannot open A's profile");
  const own = await api("GET", `/dashboard/getDetailView1/${b.id}?preview=1`, { token: a.token });
  assert.equal(own.body.data.miscellaneous.isBlocked, true, "A sees B as blocked (to unblock)");
  const record = await Report.find({ reporterId: a.id, targetUserId: b.id }).lean();
  assert.equal(record.length, 1);
  assert.deepEqual([record[0].reason, record[0].context, record[0].status], ["blocked", "block", "blocked"]);
  assert.match(record[0].details, /Harassment.*Keeps messaging/);
  assert.ok(await waitFor(() => mailCount(support, "Member blocked:") === mailsBefore + 1), "support gets a 'Member blocked' email");

  // Unblock: back again, the record stays
  assert.equal((await api("GET", `/dashboard/unblockProfile/${b.id}`, { token: a.token })).status, 200);
  await seeEachOther(true);
  assert.equal(await Report.countDocuments({ reporterId: a.id, targetUserId: b.id }), 1);

  // Activity and chat between the two
  await api("GET", `/dashboard/shortlist/${b.id}`, { token: a.token });
  await api("GET", `/dashboard/shortlist/${a.id}`, { token: b.token });
  await api("GET", `/dashboard/getDetailView1/${b.id}`, { token: a.token });
  await api("GET", `/dashboard/getDetailView1/${a.id}`, { token: b.token });
  assert.equal((await api("POST", "/interest/sendInterest", { token: b.token, body: { targetId: a.id } })).status, 200);
  assert.equal((await say(a, b, "Namaste")).status, 200);
  assert.ok(await waitFor(async () => (await User.findById(a.id).lean()).visitors?.includes(b.id) && (await User.findById(b.id).lean()).visitors?.includes(a.id)));
  const visitors = (who) => idsOf(who, "/dashboard/getProfileVisitors?page=1");
  const before = {
    received: await idsOf(a, "/interest/getInterests"),
    sent: await idsOf(b, "/dashboard/getMyInterestedProfiles"),
    shortA: await idsOf(a, "/dashboard/getMyShortlistedProfiles", "shortlistedProfilesData"),
    shortB: await idsOf(b, "/dashboard/getMyShortlistedProfiles", "shortlistedProfilesData"),
    visitorsA: await visitors(a),
    visitorsB: await visitors(b),
    chatA: await chatIds(a),
    chatB: await chatIds(b),
  };
  for (const [name, ids] of Object.entries(before)) assert.equal(ids.length, 1, `${name} before the block`);
  assert.equal((await api("GET", "/chat/unreadCount", { token: b.token })).body.data.unreadCount, 1);

  // Second block (the old GET address): gone from activity and chat, both ways
  assert.equal((await api("GET", `/dashboard/blockProfile/${b.id}`, { token: a.token })).status, 200);
  assert.deepEqual(await idsOf(a, "/interest/getInterests"), [], "interest received");
  assert.deepEqual(await idsOf(b, "/dashboard/getMyInterestedProfiles"), [], "interest sent");
  assert.deepEqual(await idsOf(a, "/dashboard/getMyShortlistedProfiles", "shortlistedProfilesData"), [], "A's shortlist");
  assert.deepEqual(await idsOf(b, "/dashboard/getMyShortlistedProfiles", "shortlistedProfilesData"), [], "B's shortlist");
  assert.deepEqual(await visitors(a), [], "A's visitors");
  assert.deepEqual(await visitors(b), [], "B's visitors");
  const countsA = (await api("GET", "/dashboard/activityCounts", { token: a.token })).body.totals;
  assert.deepEqual([countsA.interestReceived, countsA.shortlisted, countsA.blocked], [0, 0, 1]);
  assert.deepEqual(await chatIds(a), [], "chat list of A");
  assert.deepEqual(await chatIds(b), [], "chat list of B");
  assert.equal((await api("GET", "/chat/unreadCount", { token: b.token })).body.data.unreadCount, 0);
  assert.equal((await say(a, b, "Hello again")).status, 400, "the blocker cannot write");
  assert.equal((await say(b, a, "Why?")).status, 400, "the blocked member cannot write");
  assert.equal((await api("POST", "/interest/sendInterest", { token: b.token, body: { targetId: a.id } })).status, 400);
  assert.equal(await Report.countDocuments({ reporterId: a.id, targetUserId: b.id }), 1, "still one block record");

  // Accepted lists
  assert.equal((await api("GET", `/dashboard/unblockProfile/${b.id}`, { token: a.token })).status, 200);
  assert.ok((await chatIds(a)).includes(b.id), "back after the unblock");
  assert.equal((await api("POST", "/interest/updateInterest", { token: a.token, body: { _id: b.id, status: "accept" } })).status, 200);
  assert.deepEqual(await idsOf(b, "/dashboard/getAcceptanceProfiles/acceptedMe"), [a.id]);
  assert.deepEqual(await idsOf(a, "/dashboard/getAcceptanceProfiles/acceptedByMe"), [b.id]);
  assert.equal((await api("GET", `/dashboard/blockProfile/${b.id}`, { token: a.token })).status, 200);
  assert.deepEqual(await idsOf(b, "/dashboard/getAcceptanceProfiles/acceptedMe"), [], "accepted: A gone for B");
  assert.deepEqual(await idsOf(a, "/dashboard/getAcceptanceProfiles/acceptedByMe"), [], "accepted: B gone for A");
  assert.equal(await Report.countDocuments({ reporterId: a.id, targetUserId: b.id }), 1);
  await new Promise((resolve) => setTimeout(resolve, 300));
  assert.equal(mailCount(support, "Member blocked:"), mailsBefore + 1);
});

test("content filter: abusive words are masked in chat and profile texts; ordinary words stay", async () => {
  const { maskText, hasBlocked } = require("../helper_functions/contentFilter");
  assert.equal(maskText("You are a CHUTIYA and a b!tch"), "You are a ******* and a *****");
  assert.equal(maskText("Tu madarchod hai, sh1t"), "Tu ********* hai, ****");
  assert.equal(maskText("तू चूतिया है"), "तू ****** है");
  const ordinary = "Main Gandhinagar se hoon, mujhe chutney, Scunthorpe aur Dickens pasand hain. Shital, Sushant, Lundin, class, passion, assistant, kutta, saala, kamina, haram.";
  assert.equal(maskText(ordinary), ordinary);
  assert.equal(hasBlocked(ordinary), false);
  assert.equal(hasBlocked("bhosdike!"), true);

  const man = await makeMember(withPlan({}, { chat: true }), { gender: "M" });
  const woman = await makeMember();
  const sent = await api("POST", "/chat/sendMessage", { token: man.token, body: { receiverId: woman.id, message: "Namaste ji, you chutiya" } });
  assert.equal(sent.status, 200, JSON.stringify(sent.body));
  assert.equal((await schema("chat").findById(sent.body.data.messageId).lean()).message, "Namaste ji, you *******");
  const clean = await api("POST", "/chat/sendMessage", { token: man.token, body: { receiverId: woman.id, message: "Aap kaise hain? Gandhinagar mein chutney achhi milti hai." } });
  assert.equal((await schema("chat").findById(clean.body.data.messageId).lean()).message, "Aap kaise hain? Gandhinagar mein chutney achhi milti hai.");

  const edit = (body) => api("PATCH", "/personalDetails/editProfile", { token: woman.token, body });
  assert.equal((await edit({ section: "about", description: "Mujhe Gandhinagar pasand hai. Fuck off" })).status, 200);
  assert.equal((await User.findById(woman.id).lean()).description, "Mujhe Gandhinagar pasand hai. **** off");
  assert.equal((await api("PATCH", "/profile", { token: woman.token, body: { description: "Simple girl, bhenchod" } })).status, 200);
  assert.equal((await User.findById(woman.id).lean()).description, "Simple girl, ********");
  assert.equal((await edit({ section: "family", aboutMyFamily: "Hum log harami nahi" })).status, 200);
  assert.equal((await schema("familyDetails").findOne({ clientID: woman.id }).lean()).aboutMyFamily, "Hum log ****** nahi");
  assert.equal((await api("PUT", "/personalDetails/prompts", { token: woman.token, body: { prompts: [{ q: "comfort_food", a: "Rajma, you bastard" }, { q: "best_trip", a: "Gandhinagar" }] } })).status, 200);
  assert.deepEqual((await schema("lifestyle").findOne({ clientID: woman.id }).lean()).prompts.map(({ a }) => a), ["Rajma, you *******", "Gandhinagar"]);
});

test("admin reports: list, dismiss, remove content, suspend, overview counts; members cannot reach them", async () => {
  const admin = await makeMember({ role: "admin" });
  const call = (method, url, body, token = admin.token) => api(method, `/chAdmin${url}`, { token, body });
  const reporter = await makeMember(withPlan({}, { chat: true }), { gender: "M", country: "Test_Mod" });
  const viewer = await makeMember({}, { gender: "M", country: "Test_Mod" });
  const target = await makeMember(withPlan({}, { chat: true }), { country: "Test_Mod" });
  const other = await makeMember({}, { country: "Test_Mod" });

  for (const [method, url] of [["GET", "/reports"], ["POST", "/reports/64b000000000000000000000/dismiss"], ["POST", "/reports/64b000000000000000000000/remove-content"], ["POST", "/reports/64b000000000000000000000/suspend"]]) {
    assert.equal((await api(method, `/chAdmin${url}`, method === "POST" ? { body: {} } : {})).status, 401, url);
    assert.equal((await call(method, url, method === "POST" ? {} : undefined, reporter.token)).status, 403, url);
  }

  const message = await api("POST", "/chat/sendMessage", { token: target.token, body: { receiverId: reporter.id, message: "Send me 5000 rupees now" } });
  const messageId = message.body.data.messageId;
  const photoId = await photoOf(target);
  await api("PATCH", "/personalDetails/editProfile", { token: target.token, body: { section: "about", description: "Rude words here" } });
  await api("PUT", "/personalDetails/prompts", { token: target.token, body: { prompts: [{ q: "best_trip", a: "Somewhere rude" }] } });
  const report = async (who, body) => (await api("POST", "/report", { token: who.token, body: { targetUserId: target.id, ...body } })).body.reportId;
  const chatReport = await report(reporter, { reason: "money", details: "Asked for money", context: "chat", messageId });
  const profileReport = await report(viewer, { reason: "inappropriate_photo" });
  const otherReport = (await api("POST", "/report", { token: viewer.token, body: { targetUserId: other.id, reason: "fake" } })).body.reportId;
  await api("GET", `/dashboard/blockProfile/${target.id}`, { token: other.token });

  const overview = (await call("GET", "/overview")).body;
  const listed = await call("GET", "/reports?status=open&limit=50");
  assert.equal(listed.status, 200, JSON.stringify(listed.body));
  assert.deepEqual([overview.openReports, overview.blockReports], [listed.body.counts.open, listed.body.counts.blocked]);
  assert.ok(overview.openReports >= 3 && overview.blockReports >= 1);
  const { counts } = listed.body;
  assert.equal(counts.all, counts.open + counts.blocked + counts.dismissed + counts.actioned);
  assert.ok(listed.body.items.every(({ status }) => status === "open"));
  assert.deepEqual([listed.body.page, listed.body.limit, listed.body.total], [1, 50, counts.open]);
  const item = listed.body.items.find(({ id }) => id === chatReport);
  assert.deepEqual(Object.keys(item).sort(), ["action", "actionNote", "context", "createdAt", "details", "handledAt", "id", "messageId", "messageText", "reason", "reporter", "status", "target"]);
  assert.deepEqual([item.reason, item.details, item.context, item.messageId, item.messageText, item.action, item.handledAt], ["money", "Asked for money", "chat", messageId, "Send me 5000 rupees now", null, null]);
  assert.deepEqual(item.reporter, { id: reporter.id, heartsId: await heartsIdOf(reporter), name: (await User.findById(reporter.id).lean()).name, isVerified: true });
  assert.equal(item.target.id, target.id);
  assert.equal(listed.body.items[0].createdAt >= listed.body.items.at(-1).createdAt, true, "newest first");
  const blocks = (await call("GET", "/reports?status=blocked")).body.items;
  assert.ok(blocks.some(({ reporter: r, target: t, context }) => r.id === other.id && t.id === target.id && context === "block"));
  assert.ok((await call("GET", "/reports?status=all&limit=100")).body.items.length >= 4);

  // Dismiss
  const dismissed = await call("POST", `/reports/${otherReport}/dismiss`, { note: "Looks real" });
  assert.equal(dismissed.status, 200, JSON.stringify(dismissed.body));
  assert.deepEqual([dismissed.body.item.status, dismissed.body.item.actionNote, Boolean(dismissed.body.item.handledAt)], ["dismissed", "Looks real", true]);
  assert.equal(String((await Report.findById(otherReport).lean()).handledBy), admin.id);
  assert.equal((await call("POST", "/reports/64b000000000000000000000/dismiss", {})).status, 404);

  // Remove content
  assert.equal((await call("POST", `/reports/${chatReport}/remove-content`, { what: "everything" })).status, 400);
  assert.equal((await call("POST", `/reports/${profileReport}/remove-content`, { what: "photo" })).status, 400, "which photo");
  const removedMessage = await call("POST", `/reports/${chatReport}/remove-content`, { what: "message" });
  assert.equal(removedMessage.status, 200, JSON.stringify(removedMessage.body));
  assert.deepEqual([removedMessage.body.item.status, removedMessage.body.item.action, removedMessage.body.item.messageText], ["actioned", "contentRemoved", "[removed by Abhyasi Matrimony]"]);
  assert.equal((await schema("chat").findById(messageId).lean()).message, "[removed by Abhyasi Matrimony]");
  assert.equal((await call("POST", `/reports/${profileReport}/remove-content`, { what: "photo", photoId })).status, 200);
  assert.equal((await User.findById(target.id).lean()).profilePic.length, 0);
  assert.equal((await api("GET", `/profile/file/${target.id}/${photoId}`)).status, 404, "the photo file is gone");
  assert.equal((await call("POST", `/reports/${profileReport}/remove-content`, { what: "about" })).status, 200);
  assert.equal((await User.findById(target.id).lean()).description, "");
  assert.equal((await call("POST", `/reports/${profileReport}/remove-content`, { what: "prompts", note: "Prompts too" })).status, 200);
  assert.deepEqual((await schema("lifestyle").findOne({ clientID: target.id }).lean()).prompts, []);

  // Suspend: hidden from everybody at once, no chat, other waiting reports on the member closed
  const another = await report(viewer, { reason: "abusive" });
  assert.ok((await api("POST", "/dashboard/matches", { token: viewer.token, body: { page: 1, filters: { country: ["Test_Mod"] } } })).body.filteredProfiles.some(({ clientID }) => String(clientID) === target.id));
  const suspended = await call("POST", `/reports/${another}/suspend`, { note: "Abusive" });
  assert.equal(suspended.status, 200, JSON.stringify(suspended.body));
  assert.deepEqual([suspended.body.item.status, suspended.body.item.action, suspended.body.item.target.isVerified], ["actioned", "suspended", false]);
  const member = await User.findById(target.id).lean();
  assert.deepEqual([member.isVerified, member.screenName], [false, "underVerification"]);
  assert.equal(await Report.countDocuments({ targetUserId: target.id, status: { $in: ["open", "blocked"] } }), 0, "every waiting report on the member is closed");
  assert.equal((await Report.findOne({ reporterId: other.id, targetUserId: target.id }).lean()).action, "suspended");
  assert.ok(!(await api("POST", "/dashboard/matches", { token: viewer.token, body: { page: 1, filters: { country: ["Test_Mod"] } } })).body.filteredProfiles.some(({ clientID }) => String(clientID) === target.id));
  assert.equal((await api("GET", `/dashboard/getDetailView1/${target.id}`, { token: viewer.token })).status, 400);
  assert.equal((await api("POST", "/chat/sendMessage", { token: target.token, body: { receiverId: reporter.id, message: "Hello" } })).status, 400, "a suspended member cannot chat");
  assert.equal((await api("POST", "/chat/sendMessage", { token: reporter.token, body: { receiverId: target.id, message: "Hello" } })).status, 400);
  assert.equal((await api("GET", "/auth/validateToken", { token: target.token })).body.screenName, "underVerification");
});

test("interests: many quick presses, plain or Super, still make one interest per pair", async () => {
  const man = await makeMember(withPlan({ superInterests: 5 }), { gender: "M" });
  const [a, b] = [await makeMember(), await makeMember()];
  const press = (id, extra = {}) => api("POST", "/interest/sendInterest", { token: man.token, body: { targetId: id, ...extra } });
  await Promise.all(Array.from({ length: 6 }, () => press(a.id)));
  await Promise.all(Array.from({ length: 4 }, () => press(b.id, { super: true })));
  const count = (id) => schema("interest").countDocuments({ requester_id: man.id, receiver_id: id });
  assert.deepEqual([await count(a.id), await count(b.id)], [1, 1]);
});
