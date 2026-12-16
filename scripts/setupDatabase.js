/**
 * Prepares a new database: drop-down options, countries, states, cities, plans, app version and the first admin.
 * Safe to run again. Members are never touched, and plans that already exist are left as they are.
 *
 *   node scripts/setupDatabase.js                     fills what is missing
 *   node scripts/setupDatabase.js --refresh-lookups   also replaces drop-down options and places
 *
 * The first admin is made from ADMIN_PHONE, ADMIN_PASSWORD and ADMIN_EMAIL.
 */
require("dotenv").config();
const mongoose = require("mongoose");
const argon = require("argon2");
const schema = (name) => require(`../schemas/${name}.schema`);

async function fill(model, rows, refresh) {
  if (refresh) await model.deleteMany({});
  if (!refresh && (await model.estimatedDocumentCount())) return console.info(`${model.collection.name}: already filled`);
  // Native insert: the lookup collection holds more keys than its mongoose schema lists.
  await model.collection.insertMany(rows);
  console.info(`${model.collection.name}: ${rows.length} rows added`);
}

async function setupDatabase({ refresh = false } = {}) {
  const { countries, states, cities } = require("./data/places")();
  await fill(schema("lookup"), [{ ...require("./data/lookups") }], refresh);
  await fill(schema("country"), countries, refresh);
  await fill(schema("state"), states, refresh);
  await fill(schema("city"), cities, refresh);

  const plans = schema("membershipDetails");
  if (!(await plans.estimatedDocumentCount())) console.info(`plans: ${(await plans.create(require("./data/plans"))).length} free plans added`);
  if (!(await schema("app.version").estimatedDocumentCount())) await schema("app.version").create({ version_number: "1.0.0" });

  await Promise.all(Object.values(mongoose.models).map((model) => model.init())); // indexes
}

async function createAdmin({ phoneNumber, password, email, name = "Admin" }) {
  const users = schema("user");
  if (await users.exists({ phoneNumber })) return console.info("admin: an account with this phone number already exists, nothing changed");
  const admin = await users.create({ name, email, phoneNumber, countryCode: "+91", heartsId: 1, password: await argon.hash(password), altMobileNumber: "NA", landline: "NA", role: "admin", isVerified: true, screenName: "dashboard" });
  console.info(`admin: created ${admin.phoneNumber}`);
}

module.exports = { setupDatabase, createAdmin };

if (require.main === module) {
  (async () => {
    if (!process.env.MONGO_URI) throw new Error("MONGO_URI is not set.");
    await mongoose.connect(process.env.MONGO_URI);
    await setupDatabase({ refresh: process.argv.includes("--refresh-lookups") });
    const { ADMIN_PHONE, ADMIN_PASSWORD, ADMIN_EMAIL } = process.env;
    if (ADMIN_PHONE && ADMIN_PASSWORD) await createAdmin({ phoneNumber: ADMIN_PHONE, password: ADMIN_PASSWORD, email: ADMIN_EMAIL || "admin@abhyasimatrimony.in" });
    await mongoose.disconnect();
  })().catch((error) => {
    console.error(error.message);
    process.exit(1);
  });
}
