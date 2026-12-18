/**
 * The member's own verified Gold Badge request (services/members/badgeVerification.js):
 *   GET  /api/verification                     status, rejection reason, signed links to the sent files, ID types
 *   POST /api/verification/upload?kind=doc     multipart field "srcmPhoto": the ID proof (image or PDF)
 *   POST /api/verification/upload?kind=selfie  multipart field "srcmPhoto": an optional selfie
 *   POST /api/verification/submit              { docType }: sends it to the admins
 */
const router = require("express").Router();
const { protectedRoute } = require("../../middlewares/auth");
const { uploadIdProof } = require("../../middlewares/upload");
const badge = require("../../services/members/badgeVerification");

const route = (work) => async (req, res) => {
  try {
    res.send({ code: "CH200", status: "success", ...(await work(req)) });
  } catch (error) {
    const status = error.status || 400;
    res.status(status).send({ code: `CH${status}`, status: "failed", message: error.message, err: error.message });
  }
};

router.get("/", protectedRoute, route((req) => badge.getMine(req.userId)));
router.post("/upload", protectedRoute, uploadIdProof, route((req) => badge.saveFile(req.userId, req.query.kind || req.body?.kind, req.file)));
router.post("/submit", protectedRoute, route(async (req) => ({ message: "Sent for verification", ...(await badge.submit(req.userId, req.body)) })));

module.exports = router;
