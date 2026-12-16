const router = require("express").Router();
const { sendInterest, getInterests, updateInterest, getDailyRecommendations, unsendInterest } = require("./logic.controller");
const { protectedRoute } = require("../../middlewares/auth");

router.post("/sendInterest", protectedRoute, sendInterest);
router.post("/unsendInterest", protectedRoute, unsendInterest);
router.get("/getInterests", protectedRoute, getInterests);
router.get("/getDailyRecommendations", protectedRoute, getDailyRecommendations);
router.post("/updateInterest", protectedRoute, updateInterest);

module.exports = router;
