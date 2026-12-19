const router = require("express").Router(); 
const userRouter = require("./api/users/user.router");
const personalRouter = require("./api/personalDetails/personal.router");
const srcmRouter = require("./api/srcmDetails/srcm.router");
const profileRouter = require("./api/profileDetails/profile.router");
const familyRouter = require("./api/familyDetails/family.router");
const preferenceRouter = require("./api/partnerPreference/preference.router");
const commonRouter = require("./api/commonApis/common.router");
const logicalRouter = require("./api/logicController/logic.router");
const dashboardRouter = require("./api/dashboardController/dashboard.router");
const adminChRouter = require("./api/adminController/admin.router");
const chatRouter = require("./api/chatController/chat.router");
const astroRouter = require("./api/astro/astro.router");
const storiesRouter = require("./api/stories/stories.router");
const accountRouter = require("./api/account/account.router");
const verificationRouter = require("./api/verification/verification.router");
const reportRouter = require("./api/report/report.router");
// Aadhaar/PAN verification is switched off for now. To bring it back, undo these two lines.
// const kycRouter = require("./api/kycController/kyc.router");
const { getSiteSettings, getPublicPlans } = require("./api/commonApis/common.controller");

router.use("/api/auth", userRouter);
router.use("/api/personalDetails", personalRouter);
router.use("/api/srcmDetails", srcmRouter);
router.use("/api/profile", profileRouter);
router.use("/api/family", familyRouter);
router.use("/api/preference", preferenceRouter);
router.use("/api/lookup", commonRouter);
router.use("/api/interest", logicalRouter);
router.use("/api/dashboard", dashboardRouter);
router.use("/api/chAdmin", adminChRouter);
router.use("/api/chat", chatRouter);
router.use("/api/astro", astroRouter);
router.use("/api/stories", storiesRouter);
router.use("/api/account", accountRouter);
router.use("/api/verification", verificationRouter);
router.use("/api/report", reportRouter);
// router.use("/api/kyc", kycRouter);
router.get("/api/settings", getSiteSettings);
router.get("/api/settings/plans", getPublicPlans);
// Privacy Policy and Terms & Conditions for the website and the app: { key, title, content (Markdown), updatedAt }
router.get("/api/settings/legal/:key", async (req, res) => {
  try {
    res.set("Cache-Control", "public, max-age=60").send({ code: "CH200", status: "success", data: await require("./services/legalPages").getPublic(req.params.key) });
  } catch (error) {
    res.status(error.status || 400).send({ code: `CH${error.status || 400}`, status: "failed", message: error.message, err: error.message });
  }
});
module.exports=router;
