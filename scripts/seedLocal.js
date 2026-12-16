/**
 * Fills a LOCAL MongoDB with lookups, plans and fictional demo members.
 * Refuses to run against anything that is not localhost. Re-running resets the demo database.
 *   MONGO_URI=mongodb://127.0.0.1:27019/abhyasi_local LOCAL_STORAGE_DIR=... node scripts/seedLocal.js
 */
const mongoose = require("mongoose");
const argon = require("argon2");
const fs = require("fs");
const path = require("path");
const { activatePlan } = require("../services/membership/membershipService");

const uri = process.env.MONGO_URI || "";
if (!/^mongodb:\/\/(127\.0\.0\.1|localhost)(:\d+)?\//.test(uri)) {
  console.error("seedLocal only runs against a localhost MONGO_URI.");
  process.exit(1);
}

const lookup = require("./data/lookups");
const { setupDatabase, createAdmin } = require("./setupDatabase");
const { rashi, qualification: degrees, fathersOccupation: parentJobs } = lookup;

const INDIA = "Ind_101";
const { states: allStates, cities: allCities } = require("./data/places")();
const indianStates = allStates.find(({ country_id }) => country_id === INDIA).states;
const place = (stateName, cityName) => {
  const state = indianStates.find(({ label }) => label === stateName).value;
  return { state, city: allCities.find(({ state_id }) => state_id === state).cities.find(({ label }) => label === cityName).value };
};
const homes = [["Uttar Pradesh", "Lucknow"], ["Maharashtra", "Pune"], ["Telangana", "Hyderabad"], ["Uttar Pradesh", "Shahjahanpur"], ["Karnataka", "Bengaluru"], ["Tamil Nadu", "Chennai"], ["Gujarat", "Ahmedabad"], ["Punjab", "Ludhiana"], ["Delhi", "New Delhi"], ["Rajasthan", "Jaipur"], ["Madhya Pradesh", "Bhopal"], ["West Bengal", "Kolkata"]].map(([state, city]) => place(state, city));
const jobs = ["software_professional", "doctor", "teacher", "professor", "chartered_accountant", "banking_professional", "civil_engineer", "business_owner", "government_officer", "lawyer", "designer", "marketing_professional"];
const castes = ["agarwal", "brahmin", "jat", "kayastha", "khatri", "kshatriya", "kurmi", "maratha", "patel", "rajput", "reddy", "yadav"];
const studies = ["b_tech", "m_tech", "b_com", "m_com", "b_sc", "m_sc", "b_a", "m_a", "mba", "mca", "llb", "mbbs"];
const exists = (list, values) => values.forEach((value) => { if (!list.some((option) => option.value === value)) throw new Error(`Unknown option ${value}`); });
exists(lookup.occupation, jobs); exists(lookup.casts, castes); exists(degrees, studies);

const men = ["Aarav Sharma", "Rohan Verma", "Kabir Mehta", "Vikram Yadav", "Aditya Nair", "Siddharth Rao", "Nikhil Patel", "Arjun Singh", "Manish Gupta", "Harsh Agarwal", "Dev Reddy", "Karan Malhotra"];
const women = ["Ananya Sharma", "Priya Verma", "Kavya Mehta", "Neha Yadav", "Meera Nair", "Ishita Rao", "Pooja Patel", "Simran Singh", "Riya Gupta", "Shreya Agarwal", "Divya Reddy", "Tanvi Malhotra"];
const pick = (arr, i) => arr[i % arr.length];
const palette = ["#a21a31", "#b27d12", "#4b6b57", "#51608a", "#7a4a6d", "#8d5f10"];
const avatar = (name, i) => `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="750" viewBox="0 0 600 750"><rect width="600" height="750" fill="${pick(palette, i)}"/><circle cx="300" cy="285" r="125" fill="#fff" fill-opacity=".2"/><path d="M60 750c0-160 107-270 240-270s240 110 240 270z" fill="#fff" fill-opacity=".2"/><text x="300" y="330" font-family="Georgia,serif" font-size="120" fill="#fff" text-anchor="middle">${name.split(" ").map((w) => w[0]).join("")}</text></svg>`;

(async () => {
  await mongoose.connect(uri);
  await mongoose.connection.dropDatabase();
  const M = (f) => require(`../schemas/${f}.schema`);
  await setupDatabase();
  const plans = await M("membershipDetails").find({ currency: "INR" }).sort({ sortOrder: 1 });

  const password = await argon.hash("Demo@1234");
  const picDir = path.join(process.env.LOCAL_STORAGE_DIR, path.basename(process.env.DP_BUCKET_NAME || "default"));
  fs.mkdirSync(picDir, { recursive: true });
  const people = [...men.map((name) => ({ name, gender: "M" })), ...women.map((name) => ({ name, gender: "F" }))];
  const ids = [];
  for (let i = 0; i < people.length; i++) {
    const { name, gender } = people[i];
    const k = i % 12, pic = `demo-${i + 1}.svg`, home = pick(homes, k);
    fs.writeFileSync(path.join(picDir, pic), avatar(name, i));
    const user = await M("user").create({
      name, heartsId: 100001 + i, email: `demo${i + 1}@example.com`, password, countryCode: "+91",
      phoneNumber: String(9000000001 + i), altMobileNumber: "NA", landline: "NA", kycStatus: i < 22 ? "verified" : "pending", isVerified: i < 22, screenName: i < 22 ? "dashboard" : "underverification",
      profilePic: [{ s3Link: pic, id: String(1000 + i), primary: true }], description: "Demo profile for local development.",
    });
    ids.push(user._id);
    // One man and two women have a running plan.
    if ([0, 13, 16].includes(i)) await activatePlan(user._id, plans[2].toObject());
    const job = pick(jobs, k);
    await M("personalDetails").create({
      clientID: user._id, gender, dob: new Date(Date.UTC((gender === "M" ? 1992 : 1994) + (k % 7), (k * 5) % 12, 1 + k * 2)), height: (gender === "M" ? 67 : 61) + (k % 6),
      country: INDIA, state: home.state, city: home.city, income: 5 + (k % 9), employed_in: pick(lookup.employed_in, k % 5).value, occupation: job,
      residentialStatus: "citizen", maritalStatus: "nvm", religion: "hin", cast: pick(castes, k), motherTongue: pick(lookup.motherTongue, k).value,
      managedBy: pick(lookup.managedBy, k % 3).value, disability: "none", bodyType: pick(lookup.bodyType, k % 3).value, thalassemia: "no", hivPositive: "N", interestedInSettlingAbroad: "N", castNoBar: "yes", haveChildren: "N",
      manglik: pick(lookup.manglik, 1 + (k % 3)).value, rashi: pick(rashi, k).value, horoscope: pick(rashi, k).value, nakshatra: pick(lookup.nakshatra, k * 2).value,
      countryOfBirth: INDIA, stateOfBirth: home.state, cityOfBirth: home.city, timeOfBirth: "08:30", organisationName: "Demo Company",
      education: { qualification: pick(studies, k), school: "Demo Public School", aboutEducation: "Demo education details." },
      aboutMe: `${name.split(" ")[0]} is a fictional demo member who enjoys meditation, reading and time with family.`, aboutMyCareer: "Demo career details.",
    });
    await M("familyDetails").create({ clientID: user._id, familyStatus: pick(lookup.familyStatus, k).value, familyValues: pick(lookup.familyValues, k).value, familyType: pick(lookup.familyType, k % 2).value, familyIncome: 8, fatherOccupation: pick(parentJobs, k % 5).value, motherOccupation: "homemaker", brothers: "1", marriedBrothers: "0", sisters: "1", marriedSisters: "0", gothra: "Demo", livingWithParents: "Y", familyBasedOutOf: INDIA, aboutMyFamily: "Demo family details." });
    await M("lifestyle").create({ clientID: user._id, languages: ["hindi", "english"], hobbies: ["meditation", "reading"], interest: ["spirituality"], books: ["spiritual"], dress: ["indian_casual"], sports: ["yoga"], cuisine: ["north_indian"], favMusic: ["bhajans"], dietaryHabits: "vegetarian", drinkingHabits: "never", smokingHabits: "never", openToPets: "Y", ownAHouse: "Y", ownACar: "N" });
    await M("partnerPreference").create({ clientID: user._id, age: { min: 21, max: 40 }, height: { min: 54, max: 78 }, income: { min: 1, max: 14 }, maritalStatus: ["nvm"], religion: ["hin"], motherTongue: [], manglik: [], country: [INDIA], residentialStatus: [], occupation: [], cast: [], education: [], horoscope: [] });
  }
  const link = (from, to, status) => M("interest").create({ requester_id: ids[from], receiver_id: ids[to], status });
  await link(13, 0, "new"); await link(14, 0, "new"); await link(15, 0, "accept"); await link(0, 16, "new"); await link(0, 17, "accept");

  await createAdmin({ name: "Local Admin", email: "admin@example.com", phoneNumber: "9000009999", password: "Admin@1234" });
  // So that the visitors page has something to show.
  await M("user").updateMany({ _id: { $in: [ids[0], ids[1]] } }, { visitors: [13, 15, 18].map((n) => String(ids[n])) });
  console.log(`Seeded ${people.length} demo members. Member login 9000000001 / Demo@1234, admin login 9000009999 / Admin@1234`);
  await mongoose.disconnect();
})().catch((e) => { console.error(e); process.exit(1); });
