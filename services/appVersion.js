/** The newest app version (admin-set) and how app versions compare. */
const versionSchema = require("../schemas/app.version.schema");

const VERSION = /^\d+(\.\d+){1,2}$/;

/** -1, 0 or 1, comparing numbers part by part: 1.0.10 is newer than 1.0.9; 1.2 equals 1.2.0. Build suffixes (+6, -beta) are ignored. */
function compareVersions(a, b) {
  const parts = (v) => String(v || "").split(/[+-]/)[0].split(".").map((n) => parseInt(n, 10) || 0);
  const [x, y] = [parts(a), parts(b)];
  for (let i = 0; i < Math.max(x.length, y.length, 3); i++) {
    if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0) ? 1 : -1;
  }
  return 0;
}

const isUrl = (value) => /^https:\/\/[^\s]+$/.test(value);

/** What the app needs: the newest version and the store links (empty when not set; the app then uses its own). */
async function latestVersion() {
  const saved = await versionSchema.findOne().lean();
  return {
    version: saved?.version_number || "",
    forceUpdate: Boolean(saved?.version_number),
    androidUrl: saved?.android_url || "",
    iosUrl: saved?.ios_url || "",
  };
}

/** Admin save: { version, androidUrl?, iosUrl? }. A store link sent as "" is cleared; one left out is kept. */
async function saveVersion({ version, androidUrl, iosUrl } = {}) {
  const v = String(version ?? "").trim();
  if (!VERSION.test(v)) throw new Error("Please enter a version like 1.2.0.");
  const set = { version_number: v };
  for (const [field, value] of [["android_url", androidUrl], ["ios_url", iosUrl]]) {
    if (value === undefined || value === null) continue;
    const url = String(value).trim();
    if (url && !isUrl(url)) throw new Error("Store links must start with https://");
    set[field] = url;
  }
  await versionSchema.findOneAndUpdate({}, { $set: set }, { upsert: true });
  return latestVersion();
}

module.exports = { compareVersions, latestVersion, saveVersion };
