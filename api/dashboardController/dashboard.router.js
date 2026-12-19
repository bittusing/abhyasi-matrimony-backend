const router = require("express").Router();
const {
  getAcceptanceData,
  getJustJoined,
  shortListProfile,
  getMyShortListedProfiles,
  ignoreProfile,
  getAllIgnoredProfiles,
  unShortListProfile,
  buyMembership,
  getMembershipList,
  verifyPayment,
  blockProfile,
  getProfileVisitors,
  searchProfile,
  getDetailView1,
  getMyBlockedProfiles,
  unblockProfile,
  getMyDeclinedProfiles,
  getUsersWhoHaveDeclinedMe,
  getAllProfiles,
  unlockProfile,
  getMyUnlockedProfiles,
  getMyProfileView,
  getSliderPics,
  unIgnoreProfile,
  submitReview,
  getMyMembershipDetails,
  getMyInterestedProfiles,
  updateNotificationCount,
  getActivityCounts,
  getMatches,
  getMatchFilters,
  getContactsSharedWithMe,
  getContactsSharedByMe,
  shareContact,
  startSpotlight,
  requestPhoto,
} = require("./dashboard.controller");
const { protectedRoute } = require("../../middlewares/auth");

router.post("/matches", protectedRoute, getMatches);
router.post("/matchFilters", protectedRoute, getMatchFilters);
router.get("/contactsSharedWithMe", protectedRoute, getContactsSharedWithMe);
router.get("/contactsSharedByMe", protectedRoute, getContactsSharedByMe);
router.post("/shareContact", protectedRoute, shareContact);
router.post("/requestPhoto", protectedRoute, requestPhoto);
router.post("/spotlight", protectedRoute, startSpotlight);

// Add-on packs (spotlights, Kundli matches, super interests), bought on their own with Razorpay; prices are set in the admin panel
const addons = require("../../services/addons/addonService");
const paymentService = require("../../services/payment/paymentService");
const addonRoute = (work) => async (req, res) => {
  try {
    res.send({ code: "CH200", status: "success", ...(await work(req)) });
  } catch (error) {
    const status = error.status || (error.statusCode === 401 ? 500 : 400);
    if (status >= 500) console.error(`${req.method} ${req.originalUrl}:`, error.message);
    res.status(status).send({ code: `CH${status}`, status: "failed", err: status === 500 ? "Payment gateway error. Please try again later." : error.message });
  }
};
router.get("/spotlight", protectedRoute, addonRoute((req) => addons.spotlightInfo(req.userId)));
router.get("/addonPacks", protectedRoute, addonRoute((req) => addons.packsInfo(req.userId)));
router.post("/addonPacks/verify", protectedRoute, addonRoute(async (req) => {
  const result = await addons.verify(req.userId, req.body || {});
  const { quantity, type } = result.purchase;
  return {
    message: result.already ? "This payment has already been added." : `${result.text} added.`,
    already: result.already,
    type,
    quantity,
    spotlightsLeft: result.spotlightsLeft,
    balances: result.balances,
  };
}));
router.post("/addonPacks/:id/order", protectedRoute, addonRoute((req) => addons.createOrder(req.userId, req.params.id, paymentService)));
router.get("/getAcceptanceProfiles/:type", protectedRoute, getAcceptanceData);
router.get("/activityCounts", protectedRoute, getActivityCounts);
router.get("/getjustJoined", protectedRoute, getJustJoined);
router.get("/shortlist/:id", protectedRoute, shortListProfile);
router.get("/blockProfile/:id", protectedRoute, blockProfile);
router.post("/blockProfile/:id", protectedRoute, blockProfile); // same, with an optional { reason, details } body
router.get("/unshortlist/:id", protectedRoute, unShortListProfile);
router.get("/getMyShortlistedProfiles",protectedRoute,getMyShortListedProfiles);
router.get("/ignoreProfile/:id", protectedRoute, ignoreProfile);
router.get("/unIgnoreProfile/:id", protectedRoute, unIgnoreProfile);
router.post("/searchProfile", protectedRoute, searchProfile);
router.get("/buyMembership/:id", protectedRoute, buyMembership);
router.get("/getAllIgnoredProfiles", protectedRoute, getAllIgnoredProfiles);
router.get("/getMembershipList", protectedRoute, getMembershipList);
router.get("/getProfileVisitors", protectedRoute, getProfileVisitors);
router.get("/getMyBlockedProfiles", protectedRoute, getMyBlockedProfiles);
router.get("/getMyUnlockedProfiles", protectedRoute, getMyUnlockedProfiles);
router.get("/verifyPayment/:orderID", protectedRoute, verifyPayment);
router.get("/getDetailView1/:target_id", protectedRoute, getDetailView1);
router.get("/unblockProfile/:id", protectedRoute, unblockProfile);
router.get("/unlockProfile/:target_id", protectedRoute, unlockProfile);
router.get("/getMyDeclinedProfiles", protectedRoute, getMyDeclinedProfiles);
router.get("/getUsersWhoHaveDeclinedMe", protectedRoute, getUsersWhoHaveDeclinedMe);
router.get("/getAllProfiles", protectedRoute, getAllProfiles);
router.get("/getMyProfileView", protectedRoute, getMyProfileView);
router.get("/getMyMembershipDetails", protectedRoute, getMyMembershipDetails);
router.post("/submitReview", protectedRoute, submitReview);
router.get("/getSliderPics/:name", getSliderPics);
router.get("/getMyInterestedProfiles",protectedRoute, getMyInterestedProfiles);
router.post("/updateNotificationCount",protectedRoute, updateNotificationCount);

module.exports = router;
