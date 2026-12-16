const srcmDetailsSchema = require("../../schemas/srcmDetails.schema");
const { s3Upload, s3Download } = require("../../helper_functions/s3Helper");
const { signedSrcmPath, isSignedLink } = require("../../helper_functions/signedFile");

const FIELDS = ["srcmIdNumber", "satsangCentreName", "preceptorsName", "preceptorsContactNumber", "preceptorsEmail", "srcmIdFilename"];
const fail = (res, error, status = 400) => {
  console.error("SRCM details:", error.message);
  return res.status(status).send({ code: `CH${status}`, status: "failed", err: error.message });
};

module.exports = {
  uploadSrcmDetails: async (req, res) => {
    try {
      const fileName = await s3Upload(req.file, process.env.SRCM_BUCKET_NAME);
      return res.send({ code: "CH200", status: "success", fileName, fileUrl: signedSrcmPath(fileName) });
    } catch (error) {
      return fail(res, error);
    }
  },

  getSrcmDetails: async (req, res) => {
    try {
      const data = await srcmDetailsSchema.findOne({ clientID: req.userId }).select("-_id -clientID -__v").lean();
      return res.send({ code: "CH200", status: "success", data: data && { ...data, fileUrl: signedSrcmPath(data.srcmIdFilename) } });
    } catch (error) {
      return fail(res, error);
    }
  },

  postSrcmDetails: async (req, res) => {
    try {
      const details = Object.fromEntries(FIELDS.filter((field) => req.body[field] !== undefined).map((field) => [field, req.body[field]]));
      await srcmDetailsSchema.findOneAndUpdate({ clientID: req.userId }, { $set: details }, { upsert: true });
      return res.send({ code: "CH200", status: "success", message: "SRCM details updated successfully!" });
    } catch (error) {
      return fail(res, error.name === "CastError" ? new Error("Please check the preceptor's contact number.") : error);
    }
  },

  /** ID proofs open only through the signed links that the member and the admin panel receive. */
  downloadSrcmId: async (req, res) => {
    try {
      const { fileName } = req.params;
      if (!isSignedLink(fileName, req.query)) return fail(res, new Error("This link has expired. Please open the page again."), 403);
      const { Body, ContentType } = await s3Download(fileName, process.env.SRCM_BUCKET_NAME);
      res.set({ "Content-Type": ContentType, "Cache-Control": "private, max-age=3600", "Content-Disposition": "inline" });
      return res.send(Body);
    } catch (error) {
      return fail(res, error, 404);
    }
  },
};
