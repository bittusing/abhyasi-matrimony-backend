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
  otp: {
    type: Number,
  },
  otpVerified: {
    type: Boolean,
    default: false
  },
  isVerified: {
    type: Boolean,
    default: false
  },
  // isDeleted: Boolean,
  deletionComment: String,
  reasonForDeletion: Number,
  deletedAt: Date,
  deletedBy: String, // "member" or "admin"
  createdAt: {
    type: Date,
    default: Date.now,
  },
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

const deletedUser = mongoose.model('DeletedUser', userSchema);
module.exports = deletedUser;