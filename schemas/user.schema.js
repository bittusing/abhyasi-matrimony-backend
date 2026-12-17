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
const User = mongoose.model('User', userSchema);
module.exports = User;