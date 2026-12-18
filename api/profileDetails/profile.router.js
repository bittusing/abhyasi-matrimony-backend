const router = require("express").Router();
const {updateProfileDetails,uploadProfilePic,downloadProfilePic, deleteProfilePic, updatePhotoPrivacy } = require("./profile.controller");
const {  protectedRoute } = require('../../middlewares/auth');
const { uploadPhoto } = require("../../middlewares/upload");

router.patch("/", protectedRoute,updateProfileDetails);
router.post("/photoPrivacy", protectedRoute, updatePhotoPrivacy);
const privacy = require("./privacy.controller");
router.get("/privacy", protectedRoute, privacy.getPrivacy);
router.patch("/privacy", protectedRoute, privacy.savePrivacy);
router.post("/hide", protectedRoute, privacy.hideProfile);
router.post("/unhide", protectedRoute, privacy.unhideProfile);
router.post("/uploadProfilePic", protectedRoute,uploadPhoto ,uploadProfilePic);
router.get("/file/:userId/:fileId" , downloadProfilePic);
router.delete("/deleteProfilePic/:id" ,protectedRoute, deleteProfilePic);

module.exports = router;