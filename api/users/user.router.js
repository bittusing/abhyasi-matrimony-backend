const router = require("express").Router();
const user = require("./user.controller");
const { protectedRoute, passwordResetRoute, adminProtectedRoute } = require("../../middlewares/auth");
const limits = require("../../middlewares/limits");

router.post("/generateOtp", limits.otpSend, user.generateOtp);
router.post("/verifyOTP", limits.otpCheck, user.verifyOTP);
router.post("/signup", protectedRoute, user.signup);
router.post("/login", limits.loginByAddress, limits.loginByPhone, user.login);
router.patch("/changePassword", limits.otpCheck, protectedRoute, user.changePassword);
router.get("/forgetPassword/:phoneNumber", limits.otpSend, user.forgetPassword);
router.post("/verifyForgottenOTP", limits.otpCheck, user.verifyForgottenOTP);
router.post("/updateForgottenPassword", passwordResetRoute, user.updateForgottenPassword);
router.get("/getUser", protectedRoute, user.getUser);
router.get("/validateToken", protectedRoute, user.validateToken);
router.get("/searchByProfileID/:heartsId", protectedRoute, user.searchByProfileID);
router.patch("/updateLastActiveScreen/:screen", protectedRoute, user.updateLastActiveScreen);
router.delete("/deleteProfile", protectedRoute, user.deleteProfile);
router.delete("/deleteUser/:phone", adminProtectedRoute, user.deleteUser);
router.get("/checkUpdate/:received_id", user.checkUpdate);
router.get("/appVersion", user.appVersion);

module.exports = router;
