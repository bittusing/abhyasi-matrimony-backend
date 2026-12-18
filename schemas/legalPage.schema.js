const mongoose = require("mongoose");

/** Privacy Policy and Terms & Conditions as the admin wrote them. No document: the default text in services/legal is shown. */
const legalPageSchema = new mongoose.Schema(
  {
    key: { type: String, enum: ["privacy", "terms"], required: true, unique: true },
    title: { type: String, trim: true, maxlength: 120 },
    // Markdown: ## headings, ### sub-headings, - lists, **bold**, [links](https://…). {{supportEmail}} and {{supportPhone}} are filled in.
    content: { type: String, maxlength: 100000 },
    updatedBy: { type: mongoose.Schema.ObjectId, ref: "User" },
  },
  { timestamps: true }
);

module.exports = mongoose.model("LegalPage", legalPageSchema);
