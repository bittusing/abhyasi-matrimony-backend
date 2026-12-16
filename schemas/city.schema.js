const mongoose = require("mongoose");

const citySchema = new mongoose.Schema({
    state_id: String,
    cities: [{
        label: String,
        value: String
    }]
});

// Fields that queries search by
citySchema.index({ state_id: 1 });
const Career = mongoose.model("City", citySchema);
module.exports = Career;
