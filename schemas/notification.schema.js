const mongoose = require("mongoose");

const notificationSchema = new mongoose.Schema({
    "clientID": mongoose.Schema.ObjectId,
    "ids":Array,
    "type":String
});

// Fields that queries search by
notificationSchema.index({ clientID: 1, type: 1 });
const notification = mongoose.model("notification", notificationSchema);
module.exports = notification;
