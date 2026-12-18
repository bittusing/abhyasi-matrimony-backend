const mongoose = require("mongoose");
const userSchema = require("../../schemas/user.schema");
const { s3Upload, s3Delete } = require("../../helper_functions/s3Helper");
const { preparePhoto, getPhoto, forgetPhoto } = require("../../helper_functions/photos");

const { PRIVACY, isPrivate, plainId, openPhotos, isOpenLink } = require("../../helper_functions/photoAccess");
const { clearFacts } = require("../../services/members/memberFacts");

const MAX_PHOTOS = 20;
const fail = (res, error, status = 400) => {
  console.error("Profile photos:", error.message);
  return res.status(status).send({ code: `CH${status}`, status: "failed", err: error.message });
};

module.exports = {
  /** "About you" during registration. Photos are added with uploadProfilePic. */
  updateProfileDetails: async (req, res) => {
    try {
      const description = typeof req.body.description === "string" ? req.body.description.slice(0, 4000) : undefined;
      if (description) {
        const { matchedCount } = await userSchema.updateOne({ _id: req.userId }, { description });
        if (!matchedCount) throw new Error("Profile not found for this ID");
      }
      return res.send({ code: "CH200", status: "success", message: "Profile details updated successfully!" });
    } catch (error) {
      return fail(res, error);
    }
  },

  uploadProfilePic: async (req, res) => {
    try {
      const user = await userSchema.findById(req.userId).select("profilePic photoPrivacy").lean();
      if (!user) throw new Error("Profile not found for this ID");
      const photos = user.profilePic || [];
      // The first photo is always the main one. A new main photo replaces the old one.
      const primary = String(req.body.primary) === "true" || !photos.some((photo) => photo.primary);
      const replaced = primary ? photos.filter((photo) => photo.primary) : [];
      if (photos.length - replaced.length >= MAX_PHOTOS) throw new Error(`You can add up to ${MAX_PHOTOS} photos. Delete one first.`);

      const fileName = await s3Upload(await preparePhoto(req.file), process.env.DP_BUCKET_NAME);
      const id = String(Date.now());
      if (replaced.length) await userSchema.updateOne({ _id: req.userId }, { $pull: { profilePic: { primary: true } } });
      await userSchema.updateOne({ _id: req.userId }, { $push: { profilePic: { s3Link: fileName, id, primary } }, $set: { photoRequests: [] } });
      for (const { s3Link } of replaced) s3Delete(s3Link, process.env.DP_BUCKET_NAME).catch((error) => console.error("Could not delete the old photo:", error.message));
      const [photo] = openPhotos({ ...user, profilePic: [{ id }] });
      return res.send({ code: "CH200", status: "success", fileName, id: photo.id });
    } catch (error) {
      return fail(res, error);
    }
  },

  /** `?w=480` gives a smaller, faster version. */
  downloadProfilePic: async (req, res) => {
    try {
      const { userId, fileId } = req.params;
      const user = mongoose.isValidObjectId(userId) && (await userSchema.findById(userId).select("profilePic photoPrivacy").lean());
      const photo = user && user.profilePic?.find(({ id }) => id === plainId(fileId));
      if (!photo) return fail(res, new Error("No photo found for this ID."), 404);
      if (!isOpenLink(user, fileId)) return fail(res, new Error("This photo is private."), 403);
      const { body, type } = await getPhoto(photo.s3Link, process.env.DP_BUCKET_NAME, req.query.w);
      // A new photo always gets a new address, so browsers may keep this one.
      res.set({ "Content-Type": type, "Cache-Control": isPrivate(user) ? "private, max-age=86400" : "private, max-age=2592000, immutable", "Content-Disposition": "inline" });
      return res.send(body);
    } catch (error) {
      return fail(res, error, 404);
    }
  },

  /** Who may see the member's photos */
  updatePhotoPrivacy: async (req, res) => {
    try {
      const { photoPrivacy } = req.body;
      if (typeof photoPrivacy !== "string" || !Object.hasOwn(PRIVACY, photoPrivacy)) throw new Error("Please choose who can see your photos.");
      await userSchema.updateOne({ _id: req.userId }, { photoPrivacy, ...(photoPrivacy === "all" ? { photoRequests: [] } : {}) });
      clearFacts();
      return res.send({ code: "CH200", status: "success", message: "Photo privacy saved.", photoPrivacy });
    } catch (error) {
      return fail(res, error);
    }
  },

  /** Makes one of the member's photos the profile photo. */
  setProfilePic: async (req, res) => {
    try {
      const photoId = plainId(req.params.id);
      const { matchedCount } = await userSchema.updateOne(
        { _id: req.userId, "profilePic.id": photoId },
        { $set: { "profilePic.$[other].primary": false, "profilePic.$[chosen].primary": true } },
        { arrayFilters: [{ "other.id": { $ne: photoId } }, { "chosen.id": photoId }] }
      );
      if (!matchedCount) throw new Error("This photo was not found. Please refresh and try again.");
      clearFacts();
      return res.send({ code: "CH200", status: "success", message: "Profile photo changed.", id: photoId });
    } catch (error) {
      return fail(res, error);
    }
  },

  deleteProfilePic: async (req, res) => {
    try {
      const photoId = plainId(req.params.id);
      const user = await userSchema.findOneAndUpdate({ _id: req.userId }, { $pull: { profilePic: { id: photoId } } }).select("profilePic").lean();
      const removed = user?.profilePic?.find(({ id }) => id === photoId);
      if (!removed) throw new Error("This photo was already deleted.");
      // Another photo takes over when the main one is deleted.
      if (removed.primary) await userSchema.updateOne({ _id: req.userId, "profilePic.0": { $exists: true } }, { $set: { "profilePic.0.primary": true } });
      s3Delete(removed.s3Link, process.env.DP_BUCKET_NAME)
        .then(() => forgetPhoto(removed.s3Link))
        .catch((error) => console.error("Could not delete the photo file:", error.message));
      return res.send({ code: "CH200", status: "success", message: "Profile pictures updated successfully!" });
    } catch (error) {
      return fail(res, error);
    }
  },
};
