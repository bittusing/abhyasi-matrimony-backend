const router = require("express").Router();
const {updateProfileDetails,uploadProfilePic,downloadProfilePic, deleteProfilePic, updatePhotoPrivacy } = require("./profile.controller");
const {  protectedRoute } = require('../../middlewares/auth');
const { uploadPhoto } = require("../../middlewares/upload");

router.patch("/", protectedRoute,updateProfileDetails);
router.post("/photoPrivacy", protectedRoute, updatePhotoPrivacy);
router.post("/uploadProfilePic", protectedRoute,uploadPhoto ,uploadProfilePic);
router.get("/file/:userId/:fileId" , downloadProfilePic);
router.delete("/deleteProfilePic/:id" ,protectedRoute, deleteProfilePic);

module.exports = router;