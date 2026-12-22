const mongoose = require("mongoose");

const familySchema = new mongoose.Schema({
  familyStatus:{type:String},
  familyValues:{type:String},
  familyType:{type:String},
  familyIncome:{type:Number},
  // The list `familyIncome` is from: "INR" or "USD". Unset: rupees, as before the member could choose.
  familyIncomeCurrency:{type:String, enum:["INR","USD"]},
  fatherOccupation:{type:String},
  motherOccupation:{type:String},
  brothers:{type:String},
  marriedBrothers:{type:String},
  sisters:{type:String},
  marriedSisters:{type:String},
  gothra:{type:String},
  livingWithParents:{type:String},
  familyBasedOutOf:{type:String},
  aboutMyFamily:{type:String},
  fatherName:{type:String},
  motherName:{type:String},
  familyOriginallyFrom:{type:String}, // native place, free text such as "Ghazipur, Uttar Pradesh"
  favMusic:{type:String},
  clientID: {
    type: mongoose.Schema.ObjectId,
    required: true,
  },
  createdAt: {
    type: Date,
    default: Date.now,
  },
});

// Fields that queries search by
familySchema.index({ clientID: 1 });
// Abusive words in what members write are masked when saved (helper_functions/contentFilter.js)
familySchema.plugin(require("../helper_functions/contentFilter").filterFields(["aboutMyFamily"]));
const Career = mongoose.model("FamilyDetails", familySchema);
module.exports = Career;
