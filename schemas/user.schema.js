const mongoose = require('mongoose');
const { countFields, flagFields } = require('../services/membership/planFeatures');

const userSchema = new mongoose.Schema({
  name: {
    type: String,
    required: true,
  },
  fcmToken: String,
  heartsId: {
    type: Number,
    required: true
  },
  source:{
    type:String
  },
  email: {
    type: String,
    required: true
  },
  alternateEmail: {
    type: String
  },
  password: {
    type: String,
    required: true,
  },
  countryCode: {
    type: String,
    required: true,
  },
  phoneNumber: {
    type: String,
    required: true
  },
  altMobileNumber: {
    type: String,
    required: true
  },
  landline: {
    type: String,
    required: true
  },
  numberBelongsTo: { type: String, enum: ["self", "parent", "sibling", "relative", "other", null] }, // "Whose number is this"
  role: {
    type: String,
    default: 'client'
  },
  isVerified: {
    type: Boolean,
    default: false
  },
  kycStatus: {
    type: String,
    default: 'pending',
    enum: ['pending', 'verified', 'failed']
  },
  kycData: {
    type: Object,
    default: {}
  },
  // isDeleted: Boolean,
  deletionComment: String,
  reasonForDeletion: Number,
  createdAt: {
    type: Date,
    default: Date.now,
  },
  lastActiveAt: Date,
  language: { type: String, enum: ["en", "hi", "ta", "te", "kn", "ml"], default: "en" }, // the app's language: push and email follow it
  profilePic: [{
    s3Link: { type: String },
    id: { type: String },
    primary: Boolean
  }],
  description: {
    type: String
  },
  visitors: {
    type: Array
  },
  shortlistedProfiles: {
    type: Array
  },
  ignoreList: {
    type: Array
  },
  blockList: {
    type: Array
  },
  unlockedProfiles: {
    type: Array
  },
  // Members with whom this member shared the phone number and email
  contactSharedWith: {
    type: [String],
    default: []
  },
  // Who sees the photos: "all", or "interest" for members this member is interested in
  photoPrivacy: {
    type: String,
    enum: ['all', 'interest'],
    default: 'all'
  },
  spotlightUntil: Date,
  // Privacy Settings. The three advanced ones only count while the plan includes "privacyFilters".
  contactPrivacy: { type: String, enum: ["all", "interest", "none"], default: "all" }, // the phone numbers
  profileVisibility: { type: String, enum: ["all", "incognito", "criteria"], default: "all" },
  albumPrivacy: { type: String, enum: ["all", "paid", "interest"], default: "all" }, // photos after the main one
  lastSeenPrivacy: { type: String, enum: ["all", "accepted", "none"], default: "all" },
  // "Hide My Profile" for 7, 15 or 30 days: not shown to others, and cannot send interests or messages
  hiddenUntil: { type: Date, default: null },
  // Verified Gold Badge: an ID proof an admin checked (services/members/badgeVerification.js)
  badgeVerification: {
    status: { type: String, enum: ["pending", "verified", "rejected"] },
    docType: String,
    docFile: String,
    selfieFile: String,
    submittedAt: Date,
    reviewedAt: Date,
    reason: String,
  },
  // Members who asked to see a photo, until one is added or opened
  photoRequests: {
    type: [String],
    default: []
  },
  // Members who asked for the time and place of birth, to match kundlis
  horoscopeRequests: {
    type: [String],
    default: []
  },
  screenName: {
    type: String
  },
  memberShipExpiryDate: {
    type: Date,
    default:null
  },
  // Uses left of each counted feature, and a copy of what the bought plan included.
  balances: countFields(),
  // Bought on their own (add-on packs); unlike `balances` they do not end with the plan
  // Bought on their own (Razorpay add-on packs); unlike plan balances they do not expire.
  addonBalances: {
    spotlights: { type: Number, default: 0 },
    kundliMatches: { type: Number, default: 0 },
    superInterests: { type: Number, default: 0 },
  },
  // Members whose full Kundli Milan report this member has opened (each costs one Kundli match, once)
  kundliUnlocked: [String],
  // App / Email / SMS notification settings (services/members/notificationPrefs.js); missing values mean the defaults
  notificationPrefs: { type: mongoose.Schema.Types.Mixed },
  // Messages posted to chat with every interest sent and every interest accepted: { interest: {on, text}, acceptance: {on, text} }
  openingMessages: { type: mongoose.Schema.Types.Mixed },
  // Email alert bookkeeping: matchAlertAt, matchMailed (ids already mailed), visitorAlertAt, visitorsMailed (count)
  alertState: { type: mongoose.Schema.Types.Mixed },
  planBenefits: { counts: countFields(), flags: flagFields() },
  planName: {
    type: String,
    default:""
  },
  membershipStartDate: {type:Date,
    default:null},
  membership_id: {type:mongoose.Schema.ObjectId,
    default:null}
});
userSchema.path('profilePic').default([]);
userSchema.path('visitors').default([]);
userSchema.path('shortlistedProfiles').default([]);
userSchema.path('ignoreList').default([]);
userSchema.path('blockList').default([]);

// Fields that queries search by
userSchema.index({ phoneNumber: 1 });
userSchema.index({ heartsId: 1 });
userSchema.index({ createdAt: -1 });
userSchema.index({ isVerified: 1, createdAt: -1 });
userSchema.index({ blockList: 1 });
userSchema.index({ visitors: 1 });
userSchema.index({ contactSharedWith: 1 });
userSchema.index({ photoRequests: 1 });
userSchema.index({ fcmToken: 1 }, { sparse: true });
userSchema.index({ memberShipExpiryDate: 1 });
// Abusive words in what members write are masked when saved (helper_functions/contentFilter.js)
userSchema.plugin(require("../helper_functions/contentFilter").filterFields(["description"]));
const User = mongoose.model('User', userSchema);
module.exports = User;