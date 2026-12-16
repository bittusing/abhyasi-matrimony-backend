const mongoose = require("mongoose");

const reviewSchema = new mongoose.Schema({
    rating: Number,
    clientID: {
        type: mongoose.Schema.ObjectId,
        required: true,
    },
    comments: String,
    createdAt: { type: Date, default: Date.now }
});

// Fields that queries search by
reviewSchema.index({ clientID: 1 });
const Review = mongoose.model("Review", reviewSchema);
module.exports = Review;
