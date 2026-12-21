const jwt = require("jsonwebtoken");
const chatService = require("../api/chatController/chat.service");
const userSchema = require("../schemas/user.schema");
const { PRIVACY_FIELDS, settingOf } = require("../helper_functions/privacyRules");
const { displayName } = require("../helper_functions/profileLabels");
const { sendNotificationToUser } = require("../helper_functions/notification");
const { languageOf, messageText } = require("../helper_functions/i18n");

/** A member who is not connected hears about a new message by push; tapping it opens the chat. */
async function pushChat(senderId, receiverId) {
  const sender = await userSchema.findById(senderId).select("name heartsId").lean();
  const name = (displayName(sender?.name) || `ABH-${sender?.heartsId ?? ""}`).split(" ")[0];
  return sendNotificationToUser(receiverId, `New message from ${name}`, "Tap to read and reply.", {
    type: "chat",
    route: `/messages/${senderId}`,
    tag: `chat-${senderId}`,
  });
}

/** Members among these who chose "Hide From All" for their last seen: their online status is not shared. */
async function hidingPresence(ids) {
  if (!ids.length) return new Set();
  const users = await userSchema.find({ _id: { $in: ids }, lastSeenPrivacy: "none" }).select(PRIVACY_FIELDS).lean();
  return new Set(users.filter((user) => settingOf(user, "lastSeenPrivacy") === "none").map(({ _id }) => String(_id)));
}

/**
 * Live chat. Every device of a member joins the room with the member's id, so all open tabs stay in step.
 * Members who talk to somebody also join "presence:<that id>" and hear when they come online or leave.
 */
const connections = new Map(); // member id -> number of open connections
const presenceRoom = (id) => `presence:${id}`;

module.exports = (io) => {
  io.use((socket, next) => {
    try {
      const token = (socket.handshake.auth.token || socket.handshake.headers.authorization || "").replace("Bearer ", "");
      const decoded = jwt.verify(token, process.env.SECRET_KEY);
      if (decoded.purpose) throw new Error("Not a login token");
      socket.userId = String(decoded.userId);
      next();
    } catch (error) {
      next(new Error("Authentication error: Invalid token"));
    }
  });

  io.on("connection", (socket) => {
    const { userId } = socket;
    socket.join(userId);
    connections.set(userId, (connections.get(userId) || 0) + 1);
    if (connections.get(userId) === 1) {
      hidingPresence([userId])
        .then((hiding) => hiding.size || io.to(presenceRoom(userId)).emit("user_online", { userId }))
        .catch((error) => console.error("Presence:", error.message));
    }

    const watch = (ids) => {
      ids.forEach((id) => socket.join(presenceRoom(id)));
      return ids.filter((id) => connections.has(id));
    };
    chatService
      .getChatPartners(userId)
      .then(async (ids) => {
        const online = watch(ids);
        const hiding = await hidingPresence(online);
        socket.emit("online_users", { userIds: online.filter((id) => !hiding.has(id)) });
      })
      .catch((error) => console.error("Chat partners:", error.message));

    /** Sent by a chat window that is opened for the first time with somebody. */
    socket.on("watch_user", (data) => {
      const id = typeof data?.userId === "string" ? data.userId.slice(0, 40) : "";
      if (id && watch([id]).length) {
        hidingPresence([id])
          .then((hiding) => hiding.size || socket.emit("user_online", { userId: id }))
          .catch(() => {});
      }
    });

    socket.on("send_message", async (data = {}) => {
      const { receiverId, message, messageType = "text", tempId } = data;
      try {
        const saved = await chatService.sendMessage(userId, receiverId, message, messageType);
        const receiver = String(receiverId);
        const isOnline = connections.has(receiver);
        const payload = {
          _id: saved._id,
          messageId: saved._id,
          senderId: userId,
          receiverId: receiver,
          sender_id: userId,
          receiver_id: receiver,
          message: saved.message,
          messageType: saved.messageType,
          isRead: false,
          isDelivered: isOnline,
          createdAt: saved.createdAt,
          creditDeducted: false,
          tempId, // lets the sender match it with the message already on screen
        };
        io.to(userId).emit("message_sent", payload);
        socket.join(presenceRoom(receiver));
        if (isOnline) {
          io.to(receiver).emit("receive_message", payload);
          io.to(userId).emit("message_delivered", { messageId: saved._id, receiverId: receiver, tempId });
          await chatService.markAsDelivered([saved._id]);
        } else {
          void pushChat(userId, receiver).catch((error) => console.error("Chat push:", error.message));
        }
      } catch (error) {
        console.error("Send message error:", error.message);
        // In the language of the member's app: the one it connected with, else the one saved on the account
        const lang =
          languageOf(socket.handshake.auth?.lang) ||
          languageOf(socket.handshake.headers["accept-language"]) ||
          (await userSchema.findById(userId).select("-_id language").lean().catch(() => null))?.language;
        socket.emit("error", { message: messageText(lang, error.message), type: error.type, tempId });
      }
    });

    socket.on("typing", ({ receiverId, isTyping } = {}) => {
      // Only within a conversation: both sides then watch each other.
      if (typeof receiverId === "string" && socket.rooms.has(presenceRoom(receiverId))) io.to(receiverId).emit("user_typing", { userId, isTyping: Boolean(isTyping) });
    });

    socket.on("mark_as_read", async ({ senderId } = {}) => {
      if (typeof senderId !== "string") return;
      try {
        await chatService.markAsRead(senderId, userId);
        io.to(senderId).emit("messages_read", { readBy: userId });
      } catch (error) {
        console.error("Mark as read error:", error.message);
      }
    });

    socket.on("disconnect", () => {
      const left = (connections.get(userId) || 1) - 1;
      if (left > 0) return connections.set(userId, left);
      connections.delete(userId);
      io.to(presenceRoom(userId)).emit("user_offline", { userId });
    });
  });
};
