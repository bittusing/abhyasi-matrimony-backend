const fs = require("fs");
const os = require("os");
const path = require("path");
const sharp = require("sharp");
const { s3Download } = require("./s3Helper");

const CACHE_DIR = process.env.PHOTO_CACHE_DIR || path.join(os.tmpdir(), "abhyasi-photo-cache");
fs.mkdirSync(CACHE_DIR, { recursive: true });

const WIDTHS = [160, 480, 960];
const closestWidth = (value) => {
  const wanted = parseInt(value, 10);
  return wanted > 0 ? WIDTHS.find((width) => width >= wanted) || WIDTHS[WIDTHS.length - 1] : null;
};

/**
 * Prepares an uploaded photo: turned the right way up, at most 1600 px, as JPEG.
 * This also removes hidden data such as the place where it was taken.
 */
async function preparePhoto(file) {
  try {
    const buffer = await sharp(file.buffer, { limitInputPixels: 80e6 }).rotate().resize(1600, 1600, { fit: "inside", withoutEnlargement: true }).flatten({ background: "#ffffff" }).jpeg({ quality: 84, mozjpeg: true }).toBuffer();
    return { buffer, mimetype: "image/jpeg", originalname: "photo.jpg" };
  } catch (error) {
    throw new Error("This photo could not be read. Please choose a JPG or PNG photo.");
  }
}

const working = new Map();

/** A stored photo in the asked size. Small sizes are made once and then kept on disk. */
async function getPhoto(fileName, bucket, width) {
  const size = closestWidth(width);
  const original = async () => {
    const { Body, ContentType } = await s3Download(fileName, bucket);
    return { body: Body, type: ContentType };
  };
  if (!size) return original();

  const target = path.join(CACHE_DIR, `${size}-${path.basename(fileName)}.webp`);
  try {
    return { body: await fs.promises.readFile(target), type: "image/webp" };
  } catch {
    // Not made yet
  }
  if (!working.has(target)) {
    working.set(
      target,
      (async () => {
        const { body } = await original();
        const small = await sharp(body).rotate().resize(size, null, { withoutEnlargement: true }).webp({ quality: 78 }).toBuffer();
        const temporary = `${target}.${process.pid}.tmp`;
        await fs.promises.writeFile(temporary, small);
        await fs.promises.rename(temporary, target);
        return { body: small, type: "image/webp" };
      })().finally(() => working.delete(target))
    );
  }
  return working.get(target);
}

/** Removes the resized copies of a photo from the cache (after the photo itself is deleted). */
async function forgetPhoto(fileName) {
  await Promise.all(
    WIDTHS.map((size) => fs.promises.rm(path.join(CACHE_DIR, `${size}-${path.basename(fileName)}.webp`), { force: true }))
  );
}

module.exports = { preparePhoto, getPhoto, forgetPhoto };
