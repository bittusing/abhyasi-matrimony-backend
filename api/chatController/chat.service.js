const mongoose = require("mongoose");
const chatSchema = require("../../schemas/chat.schema");
const chatInitiationSchema = require("../../schemas/chatInitiation.schema");
const userSchema = require("../../schemas/user.schema");
const membershipService = require("../../services/membership/membershipService");
const { getViewer } = require("../../helper_functions/getUsers");
const { photosFor, primaryPhotoId } = require("../../helper_functions/photoAccess");
const { displayName } = require("../../helper_functions/profileLabels");
const { isHidden, isInvisible } = require("../../helper_functions/privacyRules");

const MAX_LENGTH = 4000;
const idOf = (value) => new mongoose.Types.ObjectId(String(value));
const between = (a, b) => ({ $or: [{ sender_id: idOf(a), receiver_id: idOf(b) }, { sender_id: idOf(b), receiver_id: idOf(a) }] });

/**
 * Who may write to whom: starting a conversation needs a plan with chat, replying to someone
 * who wrote first is free. Nobody can write when either of the two has blocked the other.
 */
async function checkChatAccess(senderId, receiverId) {
  if (!mongoose.isValidObjectId(receiverId) || String(senderId) === String(receiverId)) throw new Error("This member was not found.");
  const [sender, receiver, started] = await Promise.all([
    userSchema.findById(senderId).select("memberShipExpiryDate planBenefits.flags blockList hiddenUntil").lean(),
    userSchema.findById(receiverId).select("isVerified blockList profileVisibility hiddenUntil memberShipExpiryDate planBenefits.flags").lean(),
    chatInitiationSchema.exists({ $or: [{ initiator_id: senderId, receiver_id: receiverId }, { initiator_id: receiverId, receiver_id: senderId }] }),
  ]);
  if (!sender) throw new Error("User not found");
  const blocks = (user, id) => (user.blockList || []).some((each) => String(each) === String(id));
  const no = (reason) => ({ canChat: false, alreadyInitiated: Boolean(started), reason, message: REASONS[reason] });

  if (!receiver || !receiver.isVerified || blocks(receiver, senderId)) return no("unavailable");
  if (blocks(sender, receiverId)) return no("blocked");
  if (isHidden(sender)) return no("hidden");
  if (started) return { canChat: true, alreadyInitiated: true };
  if (isInvisible(receiver)) return no("unavailable");
  if (!membershipService.isActive(sender)) return no("membership_expired");
  if (!membershipService.hasBenefit(sender, "chat")) return no("not_in_plan");
  return { canChat: true, alreadyInitiated: false };
}

const REASONS = {
  unavailable: "This member is not available for chat.",
  blocked: "You have blocked this member. Unblock them to chat.",
  hidden: "Your profile is hidden. Unhide it in Settings to send messages.",
  not_in_plan: "Chat is not included in your plan. Please upgrade to chat.",
  membership_expired: "You need a membership plan to start a chat.",
};

/** Checks access, starts the conversation when needed and saves the message. */
async function sendMessage(senderId, receiverId, message, messageType = "text") {
  const text = typeof message === "string" ? message.trim() : "";
  if (!text) throw new Error("Please write a message.");
  if (text.length > MAX_LENGTH) throw new Error(`A message can have up to ${MAX_LENGTH} characters.`);
  const access = await checkChatAccess(senderId, receiverId);
  if (!access.canChat) throw Object.assign(new Error(access.message), { type: "credit_error" });
  if (!access.alreadyInitiated) {
    const pair = { initiator_id: senderId, receiver_id: receiverId };
    await chatInitiationSchema.updateOne(pair, { $setOnInsert: { ...pair, creditDeducted: false } }, { upsert: true });
  }
  return chatSchema.create({ sender_id: senderId, receiver_id: receiverId, message: text, messageType });
}

/** What a chat shows about the other member */
function chatMember(user, viewer) {
  return { userName: displayName(user.name) || `ABH-${user.heartsId}`, photoId: primaryPhotoId(photosFor(user, viewer).profilePic) };
}

async function getChatHistory(userId, otherUserId, page = 1, limit = 50) {
  if (!mongoose.isValidObjectId(otherUserId)) throw new Error("This member was not found.");
  const size = Math.min(100, Math.max(1, limit || 50));
  const current = Math.max(1, page || 1);
  const skip = (current - 1) * size;
  const query = between(userId, otherUserId);
  const [messages, totalMessages, other, viewer] = await Promise.all([
    chatSchema.find(query).sort({ createdAt: -1 }).skip(skip).limit(size).lean(),
    chatSchema.countDocuments(query),
    userSchema.findById(otherUserId).select("name heartsId profilePic photoPrivacy isVerified").lean(),
    getViewer(userId),
  ]);
  return {
    member: other && (other.isVerified || totalMessages > 0) ? chatMember(other, viewer) : null,
    messages: messages.reverse(), // oldest first
    totalMessages,
    currentPage: current,
    totalPages: Math.ceil(totalMessages / size),
    hasMore: skip + messages.length < totalMessages,
  };
}

/** All conversations with their last message and unread count, newest first. */
async function getChatList(userId) {
  const me = idOf(userId);
  const conversations = await chatSchema.aggregate([
    { $match: { $or: [{ sender_id: me }, { receiver_id: me }] } },
    { $sort: { createdAt: -1 } },
    {
      $group: {
        _id: { $cond: [{ $eq: ["$sender_id", me] }, "$receiver_id", "$sender_id"] },
        lastMessage: { $first: "$message" },
        lastMessageTime: { $first: "$createdAt" },
        lastSender: { $first: "$sender_id" },
        unreadCount: { $sum: { $cond: [{ $and: [{ $eq: ["$receiver_id", me] }, { $eq: ["$isRead", false] }] }, 1, 0] } },
      },
    },
    { $sort: { lastMessageTime: -1 } },
  ]);
  const [users, viewer] = await Promise.all([
    userSchema.find({ _id: { $in: conversations.map(({ _id }) => _id) } }).select("name heartsId profilePic photoPrivacy").lean(),
    getViewer(userId),
  ]);
  const userOf = new Map(users.map((user) => [String(user._id), user]));

  return conversations.map(({ _id, lastMessage, lastMessageTime, lastSender, unreadCount }) => {
    const user = userOf.get(String(_id));
    const { userName, photoId } = user ? chatMember(user, viewer) : { userName: "Member no longer here", photoId: null };
    return {
      userId: _id,
      userName,
      heartsId: user?.heartsId,
      photoId,
      lastMessage,
      lastMessageTime,
      unreadCount,
      isLastMessageFromMe: String(lastSender) === String(userId),
    };
  });
}

module.exports = {
  checkChatAccess,
  sendMessage,
  getChatHistory,
  getChatList,
  markAsDelivered: (messageIds) => chatSchema.updateMany({ _id: { $in: messageIds } }, { $set: { isDelivered: true } }),
  markAsRead: (senderId, receiverId) => chatSchema.updateMany({ sender_id: senderId, receiver_id: receiverId, isRead: false }, { $set: { isRead: true } }),
  getUnreadCount: (userId) => chatSchema.countDocuments({ receiver_id: userId, isRead: false }),
  /** Everyone this member has a conversation with */
  getChatPartners: async (userId) => {
    const rows = await chatInitiationSchema.find({ $or: [{ initiator_id: userId }, { receiver_id: userId }] }).select("-_id initiator_id receiver_id").lean();
    return [...new Set(rows.map((row) => String(String(row.initiator_id) === String(userId) ? row.receiver_id : row.initiator_id)))];
  },
};
