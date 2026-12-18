const membershipService = require("../services/membership/membershipService");

/**
 * Privacy Settings, like Jeevansathi's. The mobile number setting is free; profile visibility, album privacy
 * and last seen are "Advanced Settings": they only count while the member's plan includes "privacyFilters",
 * so a member whose plan ends is simply visible to all again.
 */
const CHOICES = {
  contactPrivacy: ["all", "interest", "none"],
  profileVisibility: ["all", "incognito", "criteria"],
  albumPrivacy: ["all", "paid", "interest"],
  lastSeenPrivacy: ["all", "accepted", "none"],
};
const ADVANCED = ["profileVisibility", "albumPrivacy", "lastSeenPrivacy"];
/** What a query must select to use these rules on a member. */
const PRIVACY_FIELDS = "contactPrivacy profileVisibility albumPrivacy lastSeenPrivacy hiddenUntil memberShipExpiryDate planBenefits.flags";
const HIDE_DAYS = [7, 15, 30];

const hasAdvanced = (user) => membershipService.hasBenefit(user, "privacyFilters");

/** The setting that applies now: "all" when not chosen, or when an advanced one is not in the plan. */
function settingOf(user, key) {
  const value = user?.[key];
  if (!CHOICES[key].includes(value)) return "all";
  if (ADVANCED.includes(key) && !hasAdvanced(user)) return "all";
  return value;
}

const isHidden = (user) => Boolean(user?.hiddenUntil) && new Date(user.hiddenUntil) > new Date();

/** "hidden" (Hide My Profile), "incognito", "criteria" or "all". */
const visibilityOf = (user) => (isHidden(user) ? "hidden" : settingOf(user, "profileVisibility"));
/** Hidden and incognito members are not shown to anybody they have no interest with. */
const isInvisible = (user) => ["hidden", "incognito"].includes(visibilityOf(user));

/** The last time the owner was here, or null when the viewer may not know it. */
function lastSeenFor(owner, { own = false, accepted = false } = {}) {
  const setting = settingOf(owner, "lastSeenPrivacy");
  if (own || setting === "all" || (setting === "accepted" && accepted)) return owner?.lastActiveAt ?? null;
  return null;
}

/** May the viewer see the owner's phone numbers (once unlocked)? `theySent`: the owner sent an interest to the viewer. */
function phoneOpen(owner, { own = false, sharedWithMe = false, theySent = false, theyAccepted = false } = {}) {
  if (own || sharedWithMe) return true;
  const setting = settingOf(owner, "contactPrivacy");
  return setting === "all" || (setting === "interest" && (theySent || theyAccepted));
}

/**
 * May the viewer see all photos, or only the main one?
 * viewer.photosFrom: members who sent the viewer an interest, accepted theirs or shared their contact.
 */
function albumOpen(owner, viewer) {
  const setting = settingOf(owner, "albumPrivacy");
  if (setting === "all" || viewer?.id === String(owner._id)) return { open: true };
  if (setting === "paid") return viewer?.photoAlbum ? { open: true } : { open: false, reason: "All photos are visible to paid members" };
  return viewer?.photosFrom?.has(String(owner._id)) ? { open: true } : { open: false, reason: "All photos are visible once an interest is sent or accepted" };
}

module.exports = { CHOICES, ADVANCED, PRIVACY_FIELDS, HIDE_DAYS, hasAdvanced, settingOf, isHidden, visibilityOf, isInvisible, lastSeenFor, phoneOpen, albumOpen };
