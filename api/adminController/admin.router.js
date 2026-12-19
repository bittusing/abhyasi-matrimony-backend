const router = require("express").Router();
const admin = require("./admin.controller");
const { adminProtectedRoute } = require("../../middlewares/auth");

router.use(adminProtectedRoute);

router.get("/overview", admin.getOverview);
router.get("/money", admin.getMoney);

router.get("/members", admin.getMembers);
router.get("/members/export", admin.exportMembers);
router.get("/members/:id", admin.getMember);
router.patch("/members/:id", admin.updateMember);
router.delete("/members/:id", admin.deleteMember);
router.post("/members/:id/verify", admin.verifyUser);
router.post("/members/:id/unverify", admin.unverifyMember);
router.post("/members/:id/password", admin.setMemberPassword);
router.post("/members/:id/critical", admin.updateMemberCritical);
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

// Add-on packs (spotlights) sold on their own, and who bought them
const addonPacks = require("../../services/addons/addonService");
const adminRoute = (work) => async (req, res) => {
  try {
    res.send({ code: "CH200", status: "success", ...(await work(req)) });
  } catch (error) {
    res.status(error.status || 400).send({ code: `CH${error.status || 400}`, status: "failed", message: error.message, err: { msg: error.message } });
  }
};
router.get("/addonPacks", adminRoute(async () => ({ packs: await addonPacks.adminList() })));
router.post("/addonPacks", adminRoute(async (req) => ({ message: "Pack added", pack: await addonPacks.adminCreate(req.body) })));
router.patch("/addonPacks/:id", adminRoute(async (req) => ({ message: "Pack updated", pack: await addonPacks.adminUpdate(req.params.id, req.body) })));
router.delete("/addonPacks/:id", adminRoute(async (req) => ({ message: "Pack switched off", pack: await addonPacks.adminDeactivate(req.params.id) })));
router.get("/addonPurchases", adminRoute(async (req) => addonPacks.adminPurchases(req.query)));

// Email templates: texts of the member emails (layout stays in code); reset = back to the default
const emailTemplates = require("../../services/mail/emailTemplates");
router.get("/emailTemplates", adminRoute(async () => emailTemplates.adminList()));
router.put("/emailTemplates/:key", adminRoute(async (req) => ({ message: "Template saved", template: await emailTemplates.adminUpdate(req.params.key, req.body, req.userId) })));
router.delete("/emailTemplates/:key", adminRoute(async (req) => ({ message: "Template reset to default", template: await emailTemplates.adminReset(req.params.key) })));
router.post("/emailTemplates/:key/preview", adminRoute(async (req) => emailTemplates.adminPreview(req.params.key, req.body)));
router.post("/emailTemplates/:key/test", adminRoute(async (req) => emailTemplates.adminTest(req.params.key, req.body, req.userId)));

// Verified Gold Badge requests: ID proofs sent by members (services/members/badgeVerification.js)
const badgeVerification = require("../../services/members/badgeVerification");
router.get("/badgeVerifications", adminRoute(async (req) => badgeVerification.adminList(req.query)));
router.post("/badgeVerifications/:id/approve", adminRoute(async (req) => ({ message: "Gold Badge given", verification: await badgeVerification.approve(req.params.id) })));
router.post("/badgeVerifications/:id/reject", adminRoute(async (req) => ({ message: "Request rejected", verification: await badgeVerification.reject(req.params.id, req.body?.reason) })));

// Every part of a member's profile, edited by an admin (services/admin/memberEdit.js)
const memberEdit = require("../../services/admin/memberEdit");
router.get("/places", adminRoute(async (req) => memberEdit.places(req.query)));
router.get("/members/:id/edit", adminRoute(async (req) => memberEdit.load(req.params.id)));
router.patch("/members/:id/edit/:section", adminRoute(async (req) => memberEdit.save(req.params.id, req.params.section, req.body)));

// Privacy Policy and Terms & Conditions (services/legalPages.js)
const legalPages = require("../../services/legalPages");
router.get("/legal", adminRoute(async () => legalPages.adminList()));
router.put("/legal/:key", adminRoute(async (req) => ({ message: "Page saved. The website and the app show it at once.", page: await legalPages.adminSave(req.params.key, req.body, req.userId) })));
router.delete("/legal/:key", adminRoute(async (req) => ({ message: "Page reset to the default text.", page: await legalPages.adminReset(req.params.key) })));
router.post("/legal/preview", adminRoute(async (req) => legalPages.adminPreview(req.body)));

// Reports and blocks by members (services/moderation/reportService.js): to be handled within 24 hours
const reports = require("../../services/moderation/reportService");
router.get("/reports", adminRoute(async (req) => reports.adminList(req.query)));
router.post("/reports/:id/dismiss", adminRoute(async (req) => reports.dismiss(req.params.id, req.userId, req.body || {})));
router.post("/reports/:id/remove-content", adminRoute(async (req) => reports.removeContent(req.params.id, req.userId, req.body || {})));
router.post("/reports/:id/suspend", adminRoute(async (req) => reports.suspend(req.params.id, req.userId, req.body || {})));

// Drop-down lists: options of every list, countries, states and cities (services/admin/dropdowns.js)
const dropdowns = require("../../services/admin/dropdowns");
router.get("/dropdowns", adminRoute(async () => dropdowns.adminLists()));
router.get("/dropdowns/:key", adminRoute(async (req) => dropdowns.adminList(req.params.key, req.query)));
router.post("/dropdowns/:key", adminRoute(async (req) => dropdowns.adminAdd(req.params.key, req.body, req.query)));
router.patch("/dropdowns/:key/:value", adminRoute(async (req) => dropdowns.adminRename(req.params.key, req.params.value, req.body, req.query)));
router.delete("/dropdowns/:key/:value", adminRoute(async (req) => dropdowns.adminDelete(req.params.key, req.params.value, req.query)));

module.exports = router;
