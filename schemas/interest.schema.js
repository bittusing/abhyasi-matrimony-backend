const mongoose = require("mongoose");

const interestSchema = new mongoose.Schema({
  timeStamp: {
    type: Date,
    default: Date.now,
  },
  respondedAt: Date, // when it was accepted or declined
  requester_id: {
    type: mongoose.Schema.ObjectId,
    required: true,
  },
  receiver_id: {
    type: mongoose.Schema.ObjectId,
    required: true,
    ref: 'User',
  },
  status: {
    type: String,
    required: true,
  },
  isSuper: Boolean, // a Super Interest is shown first to the member who gets it
});

interestSchema.index({ requester_id: 1, receiver_id: 1 });
interestSchema.index({ receiver_id: 1, status: 1 });

const Interest = mongoose.model("interests_summary", interestSchema);
module.exports = Interest;
