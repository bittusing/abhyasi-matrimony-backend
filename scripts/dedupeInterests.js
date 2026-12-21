/**
 * Merges duplicate interests (the same sender → receiver more than once) and makes the pair index unique.
 *
 *   node scripts/dedupeInterests.js           shows what it would do, changes nothing
 *   node scripts/dedupeInterests.js --apply   merges, then replaces the pair index with a unique one
 *
 * Which record of a pair is kept: an accepted one, else a declined one (the receiver's answer wins),
 * else the oldest waiting one (its date is when the interest was really sent). The kept record also gets
 * Super Interest, filtered, the most reminders and the opening-message flags of the ones removed.
 */
require("dotenv").config();
const mongoose = require("mongoose");

const APPLY = process.argv.includes("--apply");
const RANK = { accept: 0, reject: 1, new: 2 };

function keeperOf(records) {
  return records.slice().sort((a, b) => (RANK[a.status] ?? 3) - (RANK[b.status] ?? 3) || new Date(a.timeStamp || 0) - new Date(b.timeStamp || 0))[0];
}

function mergedFields(keeper, records) {
  const set = {};
  if (records.some((r) => r.isSuper)) set.isSuper = true;
  if (records.some((r) => r.isFiltered) && keeper.status === "new") set.isFiltered = true;
  const reminders = Math.max(...records.map((r) => r.reminderCount || 0));
  if (reminders > (keeper.reminderCount || 0)) set.reminderCount = reminders;
  const reminded = records.map((r) => r.lastRemindedAt).filter(Boolean).sort((a, b) => new Date(b) - new Date(a))[0];
  if (reminded) set.lastRemindedAt = reminded;
  if (records.some((r) => r.openingSent?.interest)) set["openingSent.interest"] = true;
  if (records.some((r) => r.openingSent?.acceptance)) set["openingSent.acceptance"] = true;
  return set;
}

async function main() {
  await mongoose.connect(process.env.MONGO_URI);
  const interests = mongoose.connection.db.collection("interests_summaries");
  const users = mongoose.connection.db.collection("users");

  const groups = await interests
    .aggregate([{ $group: { _id: { r: "$requester_id", t: "$receiver_id" }, ids: { $push: "$_id" }, n: { $sum: 1 } } }, { $match: { n: { $gt: 1 } } }])
    .toArray();
  console.log(`${groups.length} duplicate pairs, ${groups.reduce((s, g) => s + g.n - 1, 0)} extra records${APPLY ? "" : " (dry run: nothing changes)"}`);

  for (const group of groups) {
    const records = await interests.find({ _id: { $in: group.ids } }).toArray();
    const keeper = keeperOf(records);
    const extra = records.filter((r) => String(r._id) !== String(keeper._id));
    const set = mergedFields(keeper, records);
    const [from, to] = await Promise.all([group._id.r, group._id.t].map((id) => users.findOne({ _id: id }, { projection: { heartsId: 1 } })));
    const day = (d) => (d ? new Date(d).toISOString().slice(0, 10) : "?");
    console.log(
      `ABH-${from?.heartsId ?? "?"} → ABH-${to?.heartsId ?? "?"}: keep ${keeper.status} of ${day(keeper.timeStamp)}; remove ${extra.map((r) => `${r.status} of ${day(r.timeStamp)}`).join(", ")}` +
        (Object.keys(set).length ? `; carry over ${Object.keys(set).join(", ")}` : "")
    );
    if (APPLY) {
      if (Object.keys(set).length) await interests.updateOne({ _id: keeper._id }, { $set: set });
      await interests.deleteMany({ _id: { $in: extra.map((r) => r._id) } });
    }
  }

  const indexes = await interests.indexes();
  const pairIndex = indexes.find((i) => i.key?.requester_id === 1 && i.key?.receiver_id === 1 && Object.keys(i.key).length === 2);
  if (pairIndex?.unique) console.log("The pair index is already unique.");
  else if (APPLY) {
    if (pairIndex) await interests.dropIndex(pairIndex.name);
    await interests.createIndex({ requester_id: 1, receiver_id: 1 }, { unique: true });
    console.log("The pair index is now unique.");
  } else console.log("With --apply the pair index becomes unique.");
  await mongoose.disconnect();
}

main().catch(async (error) => {
  console.error("Failed:", error.message);
  await mongoose.disconnect().catch(() => {});
  process.exit(1);
});
