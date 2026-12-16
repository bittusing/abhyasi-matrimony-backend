const jwt = require("jsonwebtoken");
const chatService = require("../api/chatController/chat.service");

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
    if (connections.get(userId) === 1) io.to(presenceRoom(userId)).emit("user_online", { userId });

    const watch = (ids) => {
      ids.forEach((id) => socket.join(presenceRoom(id)));
      return ids.filter((id) => connections.has(id));
    };
    chatService
      .getChatPartners(userId)
      .then((ids) => socket.emit("online_users", { userIds: watch(ids) }))
      .catch((error) => console.error("Chat partners:", error.message));

    /** Sent by a chat window that is opened for the first time with somebody. */
    socket.on("watch_user", (data) => {
      const id = typeof data?.userId === "string" ? data.userId.slice(0, 40) : "";
      if (id && watch([id]).length) socket.emit("user_online", { userId: id });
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
        }
      } catch (error) {
        console.error("Send message error:", error.message);
        socket.emit("error", { message: error.message, type: error.type, tempId });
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
