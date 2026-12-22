const mongoose = require("mongoose");

const userSchema = new mongoose.Schema({
  gender: {
    type: String,
    required: true,
  },
  aboutMe: {
    type: String,
  },
  managedBy: {
    type: String,
  },
  dob: {
    type: Date,
    required: true,
  },
  height: {
    type: Number,
  },
  country: {
    type: String,
  },
  state: {
    type: String,
  },
  city: {
    type: String,
  },
  income: {
    type: Number,
  },
  // The list `income` is from: "INR" (rupees) or "USD" (dollars). Unset: dollars when the member lives abroad.
  incomeCurrency: {
    type: String,
    enum: ["INR", "USD"],
  },
  organisationName:String,
  employed_in:{
    type:String
  },
  residentialStatus: {
    type: String,
  },
  maritalStatus: {
    type: String,
  },
  occupation: {
    type: String,
  },
  religion: {
    type: String,
  },
  cast: {
    type: String,
  },
  disability: {
    type: String,
  },
  bodyType: {
    type: String,
  },
  thalassemia: {
    type: String,
  },
  hivPositive: {
    type: String,
  },
  interestedInSettlingAbroad: {
    type: String,
  },
  motherTongue: {
    type: String,
  },
  education: {
    qualification: { type: String },
    otherUGDegree: { type: String },
    aboutEducation: { type: String },
    school: { type: String },
  },
  castNoBar: {
    type: String,
  },
  aboutMyCareer: {
    type: String,
  },
  rashi: {
    type: String,
  },
  // isDeleted: {
  //   type: Boolean,
  //   default: false
  // },
  nakshatra: {
    type: String,
  },
  manglik: {
    type: String,
  },
  horoscope: {
    type: String,
  },
  countryOfBirth: {
    type: String,
  },
  stateOfBirth: {
    type: String,
  },
  cityOfBirth: {
    type: String,
  },
  timeOfBirth: {
    type: String,
  },
  haveChildren: { type: String },
  linkedInUrl: { type: String }, // https://www.linkedin.com/in/...
  horoscopeMatch: { type: String, enum: ["must", "not_necessary", null] }, // "Horoscope match is must"
  // How often the member changed these after registration: each may be changed once (admins are not limited).
  criticalEdits: {
    dob: { type: Number, default: 0 },
    maritalStatus: { type: Number, default: 0 },
  },
  clientID: {
    type: mongoose.Schema.ObjectId,
    required: true,
  },
  createdAt: {
    type: Date,
    default: Date.now,
  }
});

// Fields that queries search by
userSchema.index({ clientID: 1 });
userSchema.index({ gender: 1, maritalStatus: 1, clientID: 1 });
// Abusive words in what members write are masked when saved (helper_functions/contentFilter.js)
userSchema.plugin(require("../helper_functions/contentFilter").filterFields(["aboutMe", "aboutMyCareer", "education.aboutEducation"]));
const User = mongoose.model("PersonalDetails", userSchema);
module.exports = User;
