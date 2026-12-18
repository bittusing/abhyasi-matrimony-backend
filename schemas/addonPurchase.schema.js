const mongoose = require("mongoose");

/** One payment for an add-on pack. An order is credited once: status moves created -> paid only once. */
const addonPurchaseSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.ObjectId, required: true },
    packId: { type: mongoose.Schema.ObjectId, required: true },
    type: { type: String, required: true },
    title: { type: String, default: "" },
    quantity: { type: Number, required: true },
    amount: { type: Number, required: true }, // in `currency`
    currency: { type: String, default: "INR" },
    orderId: { type: String, required: true, unique: true },
    paymentId: { type: String, default: null },
    status: { type: String, enum: ["created", "paid", "failed"], default: "created" },
    paidAt: { type: Date, default: null },
  },
  { timestamps: true }
);

addonPurchaseSchema.index({ userId: 1, createdAt: -1 });
addonPurchaseSchema.index({ createdAt: -1 });

module.exports = mongoose.model("AddonPurchase", addonPurchaseSchema);
