const mongoose = require("mongoose");

/**
 * The newest app version, set by admins (Admin → Settings → App version), one value for Android and iOS.
 * Apps older than this must update before they can be used. Store links are optional: the app has its own.
 */
const versionSchema = new mongoose.Schema({
  version_number: String,
  android_url: String,
  ios_url: String,
});

const Version = mongoose.model("Version", versionSchema);
module.exports = Version;
