const router = require("express").Router();
const admin = require("./admin.controller");
const { adminProtectedRoute } = require("../../middlewares/auth");

router.use(adminProtectedRoute);

router.get("/overview", admin.getOverview);

router.get("/members", admin.getMembers);
router.get("/members/export", admin.exportMembers);
router.get("/members/:id", admin.getMember);
router.patch("/members/:id", admin.updateMember);
router.delete("/members/:id", admin.deleteMember);
router.post("/members/:id/verify", admin.verifyUser);
router.post("/members/:id/unverify", admin.unverifyMember);
router.post("/members/:id/password", admin.setMemberPassword);
router.post("/members/:id/endMembership", admin.endMembership);
router.delete("/members/:id/photos/:photoId", admin.deleteMemberPhoto);
router.get("/deletedMembers", admin.getDeletedMembers);
router.get("/photos", admin.getPhotos);
router.get("/interests", admin.getInterests);

router.get("/plans", admin.getPlans);
router.post("/plans", admin.createPlan);
router.post("/plans/:id", admin.updatePlan);
router.post("/grantMembership", admin.grantMembership);

router.get("/payments", admin.getPayments);
router.get("/reviews", admin.getReviews);

router.get("/settings", admin.getAdminSettings);
router.post("/settings", admin.updateAdminSettings);
router.post("/appVersion", admin.updateAppVersion);
router.post("/triggerNotifications", admin.sendBulkNotifications);
router.post("/testEmail", admin.testEmail);

// Success stories sent by members: shown in the app once approved here
const stories = require("../../services/stories/storyService");
router.get("/successStories", async (req, res) => {
  try {
    res.send({ code: "CH200", status: "success", ...(await stories.listForAdmin(req.query)) });
  } catch (error) {
    res.status(400).send({ code: "CH400", status: "failed", message: error.message, err: { msg: error.message } });
  }
});
router.patch("/successStories/:id", async (req, res) => {
  try {
    res.send({ code: "CH200", status: "success", message: "Story updated", story: await stories.review(req.params.id, req.body?.status) });
  } catch (error) {
    res.status(400).send({ code: "CH400", status: "failed", message: error.message, err: { msg: error.message } });
  }
});

module.exports = router;
