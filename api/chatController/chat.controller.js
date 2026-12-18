const mongoose = require("mongoose");
const Interest = require("../../schemas/interest.schema");
const chatService = require("./chat.service");

module.exports = {
  sendMessage: async (req, res) => {
    const { receiverId, message, messageType = "text" } = req.body;
    try {
      const saved = await chatService.sendMessage(req.userId, receiverId, message, messageType);
      return res.send({ code: "CH200", status: "success", message: "Message sent successfully", data: { messageId: saved._id } });
    } catch (error) {
      return res.status(400).send({ code: "CH400", status: "failed", message: error.message, err: error.message });
    }
  },

  // Get chat history with a specific user
  getChatHistory: async (req, res) => {
    try {
      const { otherUserId } = req.params;
      const { page = 1, limit = 50 } = req.query;
      const userId = req.userId;

      if (!otherUserId) {
        return res.status(400).send({
          code: "CH400",
          status: "failed",
          message: "otherUserId is required"
        });
      }

      const chatHistory = await chatService.getChatHistory(
        userId,
        otherUserId,
        parseInt(page),
        parseInt(limit)
      );

      // Mark messages as read
      await chatService.markAsRead(otherUserId, userId);

      // The interest between the two, shown in the chat as small cards ("They sent interest", "You accepted…")
      if (Number(page) === 1 && mongoose.isValidObjectId(otherUserId)) {
        const interest = await Interest.findOne({
          $or: [
            { requester_id: userId, receiver_id: otherUserId },
            { requester_id: otherUserId, receiver_id: userId },
          ],
        }).select("requester_id status timeStamp respondedAt isSuper").lean();
        const events = [];
        if (interest) {
          const sentByMe = String(interest.requester_id) === String(userId);
          events.push({ type: interest.isSuper ? "superInterestSent" : "interestSent", mine: sentByMe, at: interest.timeStamp });
          if (interest.status === "accept") events.push({ type: "interestAccepted", mine: !sentByMe, at: interest.respondedAt || interest.timeStamp });
        }
        chatHistory.events = events;
      }

      return res.send({
        code: "CH200",
        status: "success",
        message: "Chat history fetched successfully",
        data: chatHistory
      });
    } catch (error) {
      console.error('Get chat history error:', error);
      return res.status(500).send({
        code: "CH500",
        status: "failed",
        message: error.message || "Failed to fetch chat history"
      });
    }
  },

  // Get all chat conversations
  getChatList: async (req, res) => {
    try {
      const userId = req.userId;
      const chatList = await chatService.getChatList(userId);

      return res.send({
        code: "CH200",
        status: "success",
        message: "Chat list fetched successfully",
        data: chatList
      });
    } catch (error) {
      console.error('Get chat list error:', error);
      return res.status(500).send({
        code: "CH500",
        status: "failed",
        message: error.message || "Failed to fetch chat list"
      });
    }
  },

  // Get unread message count
  getUnreadCount: async (req, res) => {
    try {
      const userId = req.userId;
      const count = await chatService.getUnreadCount(userId);

      return res.send({
        code: "CH200",
        status: "success",
        message: "Unread count fetched successfully",
        data: { unreadCount: count }
      });
    } catch (error) {
      console.error('Get unread count error:', error);
      return res.status(500).send({
        code: "CH500",
        status: "failed",
        message: error.message || "Failed to fetch unread count"
      });
    }
  },

  // Check if user can write to this member
  checkChatEligibility: async (req, res) => {
    try {
      const access = await chatService.checkChatAccess(req.userId, req.params.receiverId);
      return res.send({
        code: "CH200",
        status: "success",
        message: access.canChat ? "Can chat" : access.message,
        data: { ...access, creditRequired: false }
      });
    } catch (error) {
      console.error('Check chat eligibility error:', error);
      return res.status(500).send({
        code: "CH500",
        status: "failed",
        message: error.message || "Failed to check chat eligibility"
      });
    }
  }
};
