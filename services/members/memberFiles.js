/**
 * Removes the stored files of a member whose profile is deleted for good: their photos (DP bucket, with the
 * resized copies in the photo cache), their SRCM ID proof and their Gold Badge ID proof and selfie (SRCM bucket). Hiding a profile never comes here,
 * so a hidden member keeps everything for when they come back.
 *
 * Best effort: called after the database delete has succeeded, never throws, logs what it could not remove.
 * A file that another member's record still points to is left alone.
 */
const { s3Delete } = require("../../helper_functions/s3Helper");
const { forgetPhoto } = require("../../helper_functions/photos");

const schema = (name) => require(`../../schemas/${name}.schema`);

async function removeMemberFiles({ photos = [], idProofs = [] }) {
  const result = { photos: 0, idProofs: 0, kept: 0, failed: 0 };
  const remove = async (key, bucket, stillUsed, kind) => {
    try {
      if (!key || !bucket) return;
      if (await stillUsed(key)) {
        result.kept += 1;
        return;
      }
      await s3Delete(key, bucket);
      if (kind === "photos") await forgetPhoto(key);
      result[kind] += 1;
    } catch (error) {
      result.failed += 1;
      console.error(`Could not delete the ${kind === "photos" ? "photo" : "ID proof"} file ${key}:`, error.message);
    }
  };
  await Promise.all([
    ...[...new Set(photos)].map((key) =>
      remove(key, process.env.DP_BUCKET_NAME, (k) => schema("user").exists({ "profilePic.s3Link": k }), "photos")
    ),
    ...[...new Set(idProofs)].map((key) =>
      remove(
        key,
        process.env.SRCM_BUCKET_NAME,
        async (k) =>
          (await schema("srcmDetails").exists({ srcmIdFilename: k })) ||
          schema("user").exists({ $or: [{ "badgeVerification.docFile": k }, { "badgeVerification.selfieFile": k }] }),
        "idProofs"
      )
    ),
  ]);
  return result;
}

module.exports = { removeMemberFiles };
