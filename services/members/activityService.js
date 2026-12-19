const userSchema = require("../../schemas/user.schema");
const personalDetailsSchema = require("../../schemas/personalDetails.schema");
const interestSchema = require("../../schemas/interest.schema");
const notificationSchema = require("../../schemas/notification.schema");
const { getViewer, getCards } = require("../../helper_functions/getUsers");
const { addReminderInfo } = require("./reminderService");

const newestFirst = (list) => [...(list || [])].reverse().map(String);

/**
 * Every list on the Activity page. `type` is the name under which the member's "seen" profiles are stored.
 * Blocked members and members whose interest was declined are left out unless a list says otherwise.
 */
const LISTS = {
  interestReceived: { type: "interestReceived", from: "received", status: "new" },
  // Waiting interests from members who do not fit the receiver's criteria (privacy setting)
  filteredInterests: { type: "filteredInterests", from: "received", status: "new", filtered: true },
  accepted: { type: "acceptedMe", from: "sent", status: "accept" },
  acceptedByMe: { type: "acceptedByMe", from: "received", status: "accept" },
  interestSent: { type: "interestSent", from: "sent", status: "new" },
  iDeclined: { type: "iDeclined", from: "received", status: "reject", keepDeclined: true },
  theyDeclined: { type: "theyDeclined", from: "sent", status: "reject" },
  // A blocked member leaves this list too (and comes back after an unblock: the unlock is kept).
  unlockedProfiles: { type: "unlockedProfiles", field: "unlockedProfiles", keepDeclined: true },
  contactSharedWithMe: { type: "contactSharedWithMe", from: "shared" },
  contactSharedByMe: { type: "contactSharedByMe", field: "contactSharedWith", keepBlocked: true, keepDeclined: true },
  shortlisted: { type: "shortlistedProfile", field: "shortlistedProfiles", keepDeclined: true },
  ignored: { type: "ignoredProfile", field: "ignoreList", keepDeclined: true },
  blocked: { type: "blockedProfile", field: "blockList", keepBlocked: true, keepDeclined: true },
  visitors: { type: "visitors", field: "visitors", keepDeclined: true },
};

/** The ids in each requested list, newest first, without members who cannot be shown. */
async function loadLists(userId, names) {
  const lists = names.map((name) => ({ name, ...LISTS[name] }));
  const fields = lists.map(({ field }) => field).filter(Boolean);
  const needsInterests = (side) => lists.some(({ from }) => from === side);
  const [viewer, user, sent, received] = await Promise.all([
    getViewer(userId),
    fields.length ? userSchema.findById(userId).select(fields.join(" ")).lean() : null,
    needsInterests("sent") ? interestSchema.find({ requester_id: userId }).select("receiver_id status timeStamp respondedAt").lean() : [],
    needsInterests("received") ? interestSchema.find({ receiver_id: userId }).select("requester_id status isSuper isFiltered timeStamp respondedAt").lean() : [],
  ]);
  const isWaitingSuper = ({ isSuper, status }) => Number(Boolean(isSuper) && status === "new");
  const latest = (a, b) => new Date(b.respondedAt || b.timeStamp) - new Date(a.respondedAt || a.timeStamp);
  // When the interest was sent, or answered: the app shows it on the card ("Interest Received on 16 Dec").
  const at = ({ status, timeStamp, respondedAt }) => (status === "new" ? timeStamp : respondedAt || timeStamp);
  const interests = {
    sent: sent.sort(latest).map((each) => ({ id: String(each.receiver_id), status: each.status, at: at(each) })),
    // Super Interests stay on top until they are answered.
    received: received.sort((a, b) => isWaitingSuper(b) - isWaitingSuper(a) || latest(a, b)).map((each) => ({ id: String(each.requester_id), status: each.status, at: at(each), filtered: Boolean(each.isFiltered) })),
  };
  const dates = {};

  const result = {};
  for (const { name, field, from, status, filtered, keepBlocked, keepDeclined } of lists) {
    // Waiting received interests are either in "Received" or, when filtered by privacy, in "Filtered interests".
    const inList = (each) => each.status === status && (from !== "received" || status !== "new" || Boolean(each.filtered) === Boolean(filtered));
    const matching = from && from !== "shared" ? interests[from].filter(inList) : [];
    if (matching.length) dates[name] = new Map(matching.map(({ id, at: when }) => [id, when]));
    const ids = field ? newestFirst(user?.[field]) : from === "shared" ? [...viewer.contactSharedBy] : matching.map(({ id }) => id);
    result[name] = [...new Set(ids)].filter((id) => (keepBlocked || !viewer.blocked.has(id)) && (keepDeclined || !viewer.declined.has(id)));
  }

  const all = [...new Set(Object.values(result).flat())];
  if (all.length) {
    const [accounts, details] = await Promise.all([
      userSchema.find({ _id: { $in: all }, isVerified: true, blockList: { $ne: viewer.id } }).select("_id").lean(),
      personalDetailsSchema.find({ clientID: { $in: all } }).select("-_id clientID").lean(),
    ]);
    const withDetails = new Set(details.map(({ clientID }) => String(clientID)));
    const visible = new Set(accounts.map(({ _id }) => String(_id)).filter((id) => withDetails.has(id)));
    for (const name of names) result[name] = result[name].filter((id) => visible.has(id));
  }
  return { viewer, ids: result, dates };
}

/** One list with its cards. With `page` only that page is loaded; `total` always counts the whole list. */
async function getActivityList(userId, name, { page, limit } = {}) {
  const [{ viewer, ids, dates }, seen] = await Promise.all([
    loadLists(userId, [name]),
    notificationSchema.findOne({ clientID: userId, type: LISTS[name].type }).select("ids").lean(),
  ]);
  const all = ids[name];
  const seenIds = new Set((seen?.ids || []).map(String));
  const size = Math.min(100, Math.max(1, parseInt(limit, 10) || 20));
  const start = page === undefined ? 0 : (Math.max(1, parseInt(page, 10) || 1) - 1) * size;
  const shown = page === undefined ? all : all.slice(start, start + size);
  const profiles = await getCards(shown, viewer);
  const when = dates[name];
  if (when) for (const card of profiles) if (when.get(String(card.clientID))) card.actionAt = when.get(String(card.clientID));
  if (name === "interestSent") await addReminderInfo(userId, profiles, "sent");
  if (name === "interestReceived") await addReminderInfo(userId, profiles, "received");
  return {
    profiles,
    total: all.length,
    hasMore: start + shown.length < all.length,
    notificationCount: all.filter((id) => !seenIds.has(id)).length,
  };
}

/** How many profiles are in every list, and how many of them the member has not seen yet. */
async function getActivityCounts(userId) {
  const names = Object.keys(LISTS).filter((name) => name !== "visitors");
  const [{ ids }, rows] = await Promise.all([loadLists(userId, names), notificationSchema.find({ clientID: userId }).select("type ids").lean()]);
  const seenOf = new Map(rows.map(({ type, ids: seen }) => [type, new Set((seen || []).map(String))]));
  const totals = {};
  const unseen = {};
  for (const name of names) {
    totals[name] = ids[name].length;
    unseen[name] = ids[name].filter((id) => !seenOf.get(LISTS[name].type)?.has(id)).length;
  }
  return { totals, unseen };
}

module.exports = { getActivityList, getActivityCounts };
