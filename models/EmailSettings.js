const mongoose = require('mongoose');

const emailSettingsSchema = new mongoose.Schema(
  {
    senderName: { type: String, default: 'Thoughts Accessories', trim: true },
    senderEmail: { type: String, default: '', trim: true },
    smtpHost: { type: String, default: 'smtp.gmail.com', trim: true },
    smtpPort: { type: Number, default: 587 },
    smtpSecure: { type: Boolean, default: false },
    smtpUser: { type: String, default: '', trim: true },
    smtpPass: { type: String, default: '' },
    enabled: { type: Boolean, default: false },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: true }
);

module.exports = mongoose.model('EmailSettings', emailSettingsSchema);
