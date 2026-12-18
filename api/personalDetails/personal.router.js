const router = require("express").Router();
const {updatePersonalDetails,getPersonalDetails,editProfile,getUserProfileData,saveVibes } = require("./personal.controller");
const {  protectedRoute } = require('../../middlewares/auth');
const prompts = require("../../services/members/prompts");

router.patch("/", protectedRoute,updatePersonalDetails);
router.patch("/editProfile", protectedRoute,editProfile);
router.get("/", protectedRoute,getPersonalDetails);
router.get("/getUserProfileData", protectedRoute,getUserProfileData);
router.patch("/vibes", protectedRoute, saveVibes);

// Prompts: the question list and my answers; saving replaces all of them (up to 3).
const promptRoute = (work) => async (req, res) => {
  try {
    res.send({ code: "CH200", status: "success", ...(await work(req)) });
  } catch (error) {
    const status = error.status || 500;
    if (status >= 500) console.error(`${req.method} ${req.originalUrl}:`, error.message);
    res.status(status).send({ code: `CH${status}`, status: "failed", ...((m) => ({ message: m, err: m }))(status >= 500 ? "Could not save your prompts. Please try again." : error.message) });
  }
};
router.get("/prompts", protectedRoute, promptRoute((req) => prompts.getPrompts(req.userId)));
router.put("/prompts", protectedRoute, promptRoute(async (req) => ({ message: "Prompts saved.", ...(await prompts.savePrompts(req.userId, req.body)) })));

module.exports = router;