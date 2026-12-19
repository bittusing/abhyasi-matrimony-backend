const router = require("express").Router();
const { protectedRoute } = require("../../middlewares/auth");
const reports = require("../../services/moderation/reportService");

/**
 * POST /api/report — a member reports another member's profile or chat message.
 * Body: { targetUserId, reason: abusive|fake|money|inappropriate_photo|harassment|other, details?, context?: profile|chat, messageId? }
 * Support is emailed; admins review it within 24 hours (Admin → Reports).
 */
router.post("/", protectedRoute, async (req, res) => {
  try {
    const { report } = await reports.createReport(req.userId, req.body || {});
    res.send({ code: "CH200", status: "success", success: true, message: "Thank you. Our team will review this within 24 hours.", reportId: String(report._id) });
  } catch (error) {
    const status = error.status || 400;
    if (status >= 500) console.error("POST /api/report:", error.message);
    res.status(status).send({ code: `CH${status}`, status: "failed", success: false, message: error.message, err: error.message });
  }
});

module.exports = router;
