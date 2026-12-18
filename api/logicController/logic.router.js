const router = require("express").Router();
const { sendInterest, getInterests, updateInterest, getDailyRecommendations, unsendInterest, remindInterest, getFilteredInterests } = require("./logic.controller");
const { protectedRoute } = require("../../middlewares/auth");

router.post("/sendInterest", protectedRoute, sendInterest);
router.post("/unsendInterest", protectedRoute, unsendInterest);
router.post("/remind", protectedRoute, remindInterest);
router.get("/getInterests", protectedRoute, getInterests);
router.get("/getFilteredInterests", protectedRoute, getFilteredInterests);
router.get("/getDailyRecommendations", protectedRoute, getDailyRecommendations);
router.post("/updateInterest", protectedRoute, updateInterest);

module.exports = router;
