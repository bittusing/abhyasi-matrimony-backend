const mongoose = require("mongoose");

const stateSchema = new mongoose.Schema({
    country_id: String,
    states: [{
        label: String,
        value: String
    }]
});

// Fields that queries search by
stateSchema.index({ country_id: 1 });
const Career = mongoose.model("State", stateSchema);
module.exports = Career;
