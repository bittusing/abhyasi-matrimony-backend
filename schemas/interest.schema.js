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
  isFiltered: Boolean, // the sender does not fit the receiver's criteria: kept under "Filtered interests"
  reminderCount: { type: Number, default: 0 }, // reminders the sender sent while the interest was waiting
  lastRemindedAt: Date,
  // Opening messages already posted for this pair: the sender's with the interest, the receiver's with the acceptance
  openingSent: { interest: Boolean, acceptance: Boolean },
});

// One interest per pair: two quick presses must not make two. (On an existing database the old index is
// replaced by scripts/dedupeInterests.js, which first merges duplicate pairs.)
interestSchema.index({ requester_id: 1, receiver_id: 1 }, { unique: true });
interestSchema.index({ receiver_id: 1, status: 1 });

const Interest = mongoose.model("interests_summary", interestSchema);
module.exports = Interest;
