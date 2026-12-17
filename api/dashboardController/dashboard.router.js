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
router.get("/getAcceptanceProfiles/:type", protectedRoute, getAcceptanceData);
router.get("/activityCounts", protectedRoute, getActivityCounts);
router.get("/getjustJoined", protectedRoute, getJustJoined);
router.get("/shortlist/:id", protectedRoute, shortListProfile);
router.get("/blockProfile/:id", protectedRoute, blockProfile);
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
