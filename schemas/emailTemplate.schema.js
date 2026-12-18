const mongoose = require("mongoose");

/**
 * What an admin changed in one kind of email (texts only; the layout and the cards stay in code).
 * A field left out uses the default from services/mail/emailTemplates.js; deleting the document resets the email.
 */
const emailTemplateSchema = new mongoose.Schema(
  {
    key: { type: String, required: true, unique: true },
    subject: { type: String, trim: true, maxlength: 150 },
    heading: { type: String, trim: true, maxlength: 120 },
    intro: { type: String, trim: true, maxlength: 600 },
    buttonText: { type: String, trim: true, maxlength: 40 },
    footerNote: { type: String, trim: true, maxlength: 300 },
    enabled: { type: Boolean, default: true },
    updatedBy: { type: mongoose.Schema.ObjectId, default: null },
  },
  { timestamps: true }
);

module.exports = mongoose.model("EmailTemplate", emailTemplateSchema);
