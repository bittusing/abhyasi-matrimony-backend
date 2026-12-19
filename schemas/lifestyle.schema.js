const mongoose = require('mongoose');

const lifestyleSchema = new mongoose.Schema({
  clientID: {
    type: mongoose.Schema.ObjectId,
    required: true,
  },
  habits: String,
  assets: String,
  movies: String,
  languages: Array,
  foodICook: String,
  hobbies: Array,
  interest: Array,
  books: Array,
  dress: Array,
  sports: Array,
  cuisine: Array,
  favMusic: Array,
  favRead: String,
  favTVShow: String,
  vacayDestination: String,
  dietaryHabits:String,
  drinkingHabits:String,
  smokingHabits:String,
  openToPets:String,
  ownAHouse:String,
  ownACar:String,
  foodICook:String,
  // up to 5 picks from the app's "Add interests" list, e.g. ["gym", "meditation"]
  vibes: [String],
  // up to 3 answered prompts, e.g. [{ q: "perfect_weekend", a: "Long walks and a satsang" }]
  prompts: [{ _id: false, q: String, a: String }],
});

// Fields that queries search by
lifestyleSchema.index({ clientID: 1 });
// Abusive words in what members write are masked when saved (helper_functions/contentFilter.js)
lifestyleSchema.plugin(require("../helper_functions/contentFilter").filterFields(["prompts"]));
const User = mongoose.model('LifeStyle', lifestyleSchema);
module.exports = User;