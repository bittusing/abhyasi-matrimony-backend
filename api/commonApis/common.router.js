const router = require("express").Router();
const { getLookup, getCountryLookup, getStateLookup, getCityLookup, getIncomeLookup } = require("./common.controller");
const { protectedRoute } = require("../../middlewares/auth");

router.get("/", protectedRoute, getLookup);
router.get("/getCountryLookup", protectedRoute, getCountryLookup);
router.get("/getStateLookup/:countryId", protectedRoute, getStateLookup);
router.get("/getCityLookup/:stateId", protectedRoute, getCityLookup);
router.get("/getIncomeLookup", protectedRoute, getIncomeLookup);

module.exports = router;
