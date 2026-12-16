const router = require("express").Router();
const {getSrcmDetails,uploadSrcmDetails,downloadSrcmId,postSrcmDetails } = require("./srcm.controller");
const {  protectedRoute } = require('../../middlewares/auth');
const { uploadIdProof } = require("../../middlewares/upload");

router.post("/uploadSrcmId", protectedRoute,uploadIdProof ,uploadSrcmDetails);
router.get("/", protectedRoute,getSrcmDetails);
router.get("/file/:fileName" , downloadSrcmId);
router.patch("/updateSrcmDetails" ,protectedRoute, postSrcmDetails);


module.exports = router;