const mongoose = require("mongoose");

/** Something a member can buy on its own, without a membership plan: Kundli matches, spotlights, super interests. Set in the admin panel. */
const addonPackSchema = new mongoose.Schema(
  {
    type: { type: String, enum: ["spotlight", "kundli", "superInterest"], default: "spotlight" },
    title: { type: String, required: true, trim: true, maxlength: 60 },
    quantity: { type: Number, required: true, min: 1, max: 100 },
    price: { type: Number, required: true, min: 1, max: 100000 }, // rupees, for members in India
    priceUsd: { type: Number, min: 0, max: 10000, default: null }, // dollars, for members abroad; empty = not sold abroad
    description: { type: String, trim: true, maxlength: 200, default: "" },
    active: { type: Boolean, default: true },
    sortOrder: { type: Number, default: 0 },
  },
  { timestamps: true }
);

addonPackSchema.index({ type: 1, active: 1, sortOrder: 1 });

module.exports = mongoose.model("AddonPack", addonPackSchema);
