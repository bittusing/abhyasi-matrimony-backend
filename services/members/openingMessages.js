/**
 * Opening messages, like Jeevansathi's: a member writes one message that goes with every interest
 * they send, and one that goes when they accept an interest. It is posted in chat to the other member.
 *
 * Rules
 * - Each message has an on/off switch and up to 500 characters; it is sent only when on and not empty.
 * - At most once per pair and kind (marked on the interest: openingSent.interest / openingSent.acceptance),
 *   also when the button is pressed twice.
 * - Not sent when either member blocked the other.
 * - The interest message does not open the chat: the other member still needs a plan to write back, or can
 *   accept the interest. The acceptance message opens the chat between the two, like a reply would.
 */
const mongoose = require("mongoose");
const userSchema = require("../../schemas/user.schema");
const interestSchema = require("../../schemas/interest.schema");
const chatSchema = require("../../schemas/chat.schema");
const chatInitiationSchema = require("../../schemas/chatInitiation.schema");
const { emitToUser } = require("../../helper_functions/realtime");
const { maskText } = require("../../helper_functions/contentFilter");

const MAX = 500;
const KINDS = ["interest", "acceptance"];
const fail = (message) => Object.assign(new Error(message), { status: 400 });

function shape(user) {
  const saved = user?.openingMessages || {};
  const out = {};
  for (const kind of KINDS) {
    const text = typeof saved[kind]?.text === "string" ? saved[kind].text : "";
    out[kind] = { on: Boolean(saved[kind]?.on && text.trim()), text };
  }
  return out;
}

async function getOpening(userId) {
  const user = await userSchema.findById(userId).select("openingMessages").lean();
  if (!user) throw fail("User not found.");
  return shape(user);
}

/** Partial update: { interest: { on, text }, acceptance: { on } } */
async function saveOpening(userId, body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) throw fail("Nothing to save.");
  const user = await userSchema.findById(userId).select("openingMessages").lean();
  if (!user) throw fail("User not found.");
  const now = shape(user);
  const set = {};
  for (const [kind, value] of Object.entries(body)) {
    if (!KINDS.includes(kind)) throw fail(`Unknown opening message: ${kind}.`);
    if (!value || typeof value !== "object") throw fail(`${kind} must be an object.`);
    const text = value.text === undefined ? now[kind].text : value.text;
    if (typeof text !== "string") throw fail("The message must be text.");
    const clean = text.trim();
    if (clean.length > MAX) throw fail(`A message can have up to ${MAX} characters.`);
    const on = value.on === undefined ? now[kind].on : value.on;
    if (typeof on !== "boolean") throw fail("on must be true or false.");
    if (on && !clean) throw fail("Write your message first.");
    set[`openingMessages.${kind}`] = { on, text: clean };
  }
  if (!Object.keys(set).length) throw fail("Nothing to save.");
  const saved = await userSchema.findByIdAndUpdate(userId, { $set: set }, { new: true }).select("openingMessages").lean();
  return shape(saved);
}

/**
 * Posts `fromId`'s opening message of `kind` to `toId`, if it is on. `kind` "interest": fromId sent the
 * interest; "acceptance": fromId accepted toId's interest. Never throws; returns the message or null.
 */
async function sendOpening(fromId, toId, kind) {
  try {
    if (!KINDS.includes(kind) || !mongoose.isValidObjectId(String(toId))) return null;
    const [from, to] = await Promise.all([
      userSchema.findById(fromId).select("openingMessages blockList").lean(),
      userSchema.findById(toId).select("blockList").lean(),
    ]);
    const message = shape(from)[kind];
    if (!from || !to || !message.on) return null;
    const blocked = (user, id) => (user.blockList || []).some((each) => String(each) === String(id));
    if (blocked(from, toId) || blocked(to, fromId)) return null;

    const pair = kind === "interest" ? { requester_id: fromId, receiver_id: toId } : { requester_id: toId, receiver_id: fromId };
    const { modifiedCount } = await interestSchema.updateOne(
      { ...pair, [`openingSent.${kind}`]: { $ne: true } },
      { $set: { [`openingSent.${kind}`]: true } }
    );
    if (!modifiedCount) return null; // no such interest, or already sent

    if (kind === "acceptance") {
      const started = { initiator_id: fromId, receiver_id: toId };
      const exists = await chatInitiationSchema.exists({ $or: [started, { initiator_id: toId, receiver_id: fromId }] });
      if (!exists) await chatInitiationSchema.updateOne(started, { $setOnInsert: { ...started, creditDeducted: false } }, { upsert: true });
    }
    const saved = await chatSchema.create({ sender_id: fromId, receiver_id: toId, message: maskText(message.text), messageType: "text" });
    const payload = {
      _id: saved._id,
      messageId: saved._id,
      senderId: String(fromId),
      receiverId: String(toId),
      sender_id: String(fromId),
      receiver_id: String(toId),
      message: saved.message,
      messageType: saved.messageType,
      isRead: false,
      isDelivered: false,
      createdAt: saved.createdAt,
      creditDeducted: false,
      isOpening: true,
    };
    emitToUser(toId, "receive_message", payload);
    emitToUser(fromId, "message_sent", payload);
    return saved;
  } catch (error) {
    console.error("Opening message failed:", error.message);
    return null;
  }
}

module.exports = { getOpening, saveOpening, sendOpening, MAX };
