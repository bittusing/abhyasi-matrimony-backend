const multer = require("multer");

/** Reads one uploaded file into memory. Refuses other kinds of files and anything above the size limit. */
const uploadOne = (field, { types, megabytes = 10, kind }) => {
  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: megabytes * 1024 * 1024, files: 1 },
    // Some phones send "application/octet-stream", so the name is checked as well. The photo code looks at the content itself.
    fileFilter: (req, file, done) => done(null, types.test(file.mimetype) || (file.mimetype === "application/octet-stream" && /\.(jpe?g|png|webp|heic|heif|pdf)$/i.test(file.originalname))),
  }).single(field);
  return (req, res, next) =>
    upload(req, res, (error) => {
      const refuse = (err) => res.status(400).send({ code: "CH400", status: "failed", err });
      if (error) return refuse(error.code === "LIMIT_FILE_SIZE" ? `The file is larger than ${megabytes} MB. Please choose a smaller one.` : "The file could not be uploaded. Please try again.");
      if (!req.file) return refuse(`Please choose ${kind}.`);
      next();
    });
};

module.exports = {
  uploadPhoto: uploadOne("profilePhoto", { types: /^image\//, kind: "a photo" }),
  uploadIdProof: uploadOne("srcmPhoto", { types: /^(image\/(jpe?g|png|webp|heic|heif)|application\/pdf)$/, kind: "a photo or PDF of your ID card" }),
};
