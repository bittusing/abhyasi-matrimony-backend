/**
 * Every feature a membership plan can include.
 *
 * count: the plan gives a number of uses, stored in user.balances and spent one at a time.
 * flag:  the plan switches the feature on for as long as the membership runs.
 * ready: false hides the feature from members until it actually works. The admin
 *        panel still lists it, so plans can be prepared in advance.
 */
const FEATURES = [
  { key: "contactViews", type: "count", label: "Contact views", description: "See the phone number and email of profiles you like", ready: true },
  { key: "superInterests", type: "count", label: "Super Interests", description: "Your interest is shown first, with a special badge", ready: true },
  { key: "spotlights", type: "count", label: "Spotlights", description: "Be shown first to your matches for 24 hours", ready: true },
  { key: "kundliMatches", type: "count", label: "Kundli Milan", description: "Check kundli compatibility with a profile", ready: false },
  { key: "maskedCalls", type: "count", label: "Masked calls", description: "Call through a virtual number", ready: false },
  { key: "chat", type: "flag", label: "Unlimited chat", description: "Start a conversation with any member", ready: true },
  { key: "profileVisitors", type: "flag", label: "Profile visitors", description: "See who viewed your profile", ready: true },
  { key: "goldBadge", type: "flag", label: "Gold badge", description: "A gold badge on your profile", ready: true },
  { key: "reminders", type: "flag", label: "Unlimited reminders", description: "Remind members about your interest", ready: false },
  { key: "photoAlbum", type: "flag", label: "Photo album access", description: "View full photo albums", ready: false },
  { key: "privacyFilters", type: "flag", label: "Advanced privacy filters", description: "Choose who can see and contact you", ready: false },
  { key: "contactSharing", type: "flag", label: "Contact sharing", description: "Share your own phone number and email with a member", ready: true },
  { key: "topProfiles", type: "flag", label: "Top profiles", description: "The 50 best verified profiles for you", ready: true },
];

const COUNT_KEYS = FEATURES.filter((f) => f.type === "count").map((f) => f.key);
const FLAG_KEYS = FEATURES.filter((f) => f.type === "flag").map((f) => f.key);

const countFields = () => Object.fromEntries(COUNT_KEYS.map((k) => [k, { type: Number, default: 0, min: 0 }]));
const flagFields = () => Object.fromEntries(FLAG_KEYS.map((k) => [k, { type: Boolean, default: false }]));

module.exports = { FEATURES, COUNT_KEYS, FLAG_KEYS, countFields, flagFields };
