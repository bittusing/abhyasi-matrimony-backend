const crypto = require("crypto");
const { albumOpen } = require("./privacyRules");

/**
 * Photo privacy. A member can show photos to everybody ("all") or only to members they showed interest in,
 * accepted or shared their contact with ("interest").
 *
 * <img> tags cannot send a login token. For a private member the photo id therefore carries a key that only
 * this server can make: "<id>~<day>~<signature>". Every app uses the id as it is, and it stops working after a day or two.
 */
const DAY = 24 * 60 * 60 * 1000;
const PRIVACY = { all: "Visible to all", interest: "Only members I am interested in" };

const isPrivate = (owner) => owner?.photoPrivacy === "interest";
const signature = (ownerId, photoId, day) => crypto.createHmac("sha256", process.env.SECRET_KEY).update(`photo:${ownerId}:${photoId}:${day}`).digest("base64url").slice(0, 24);
const plainId = (id) => String(id ?? "").split("~")[0];

/** Photos for somebody who may see them: the owner, an admin, or a member the owner allows. */
function openPhotos(owner) {
  const photos = owner?.profilePic || [];
  if (!isPrivate(owner)) return photos;
  const day = Math.floor(Date.now() / DAY) + 1; // the same address all day, so that browsers can keep the photo
  return photos.map((photo) => ({ ...photo, id: `${photo.id}~${day}~${signature(owner._id, photo.id, day)}` }));
}

const canSeePhotos = (owner, viewer) => !isPrivate(owner) || viewer.id === String(owner._id) || viewer.photosFrom.has(String(owner._id));

/**
 * What one member sees of another member's photos. With album privacy (an advanced privacy setting) a viewer
 * who may not see the album gets only the main photo: `albumLocked`, with `albumReason` and `photoCount`.
 */
function photosFor(owner, viewer) {
  if (!canSeePhotos(owner, viewer)) return { profilePic: [], photosHidden: Boolean(owner.profilePic?.length) };
  const photos = openPhotos(owner);
  const album = albumOpen(owner, viewer);
  if (album.open || photos.length < 2) return { profilePic: photos, photosHidden: false };
  const main = photos.find((photo) => photo.primary) || photos[0];
  return { profilePic: [main], photosHidden: false, albumLocked: true, albumReason: album.reason, photoCount: photos.length };
}

const primaryPhotoId = (photos) => (photos.find((photo) => photo.primary) || photos[0])?.id || null;

/** May this address show the photo? */
function isOpenLink(owner, requestedId) {
  if (!isPrivate(owner)) return true;
  const [id, day, given] = String(requestedId).split("~");
  if (!(Number(day) >= Math.floor(Date.now() / DAY)) || !given) return false;
  const expected = Buffer.from(signature(owner._id, id, day));
  const actual = Buffer.from(given);
  return expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
}

/**
 * A photo address for an email: mail is read days later, so a private photo's key lasts 30 days.
 * Only call it with a photo the receiver may see (a card already filtered by photosFor).
 */
function emailPhotoId(ownerId, photoId) {
  const id = plainId(photoId);
  if (!String(photoId).includes("~")) return id;
  const day = Math.floor(Date.now() / DAY) + 30;
  return `${id}~${day}~${signature(ownerId, id, day)}`;
}

module.exports = { PRIVACY, isPrivate, plainId, openPhotos, canSeePhotos, photosFor, primaryPhotoId, isOpenLink, emailPhotoId };
