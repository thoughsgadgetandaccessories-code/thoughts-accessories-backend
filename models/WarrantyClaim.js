const mongoose = require('mongoose');

const claimHistorySchema = new mongoose.Schema(
  {
    status: { type: String, required: true },
    note: { type: String, default: '' },
    updatedByName: { type: String, default: 'System' },
    updatedAt: { type: Date, default: Date.now },
  },
  { _id: true }
);

const warrantyClaimSchema = new mongoose.Schema(
  {
    claimNumber: { type: String, required: true, unique: true },
    sale: { type: mongoose.Schema.Types.ObjectId, ref: 'Sale', required: true },
    invoiceNumber: { type: String, required: true },
    originalProduct: { type: mongoose.Schema.Types.ObjectId, ref: 'Product', required: true },
    originalProductName: { type: String, required: true },
    originalProductSku: { type: String, default: '' },
    originalImei: { type: String, trim: true, default: '' },
    saleDate: { type: Date, required: true },
    warrantyMonths: { type: Number, required: true },
    warrantyExpiryDate: { type: Date, required: true },
    customerName: { type: String, required: true },
    customerPhone: { type: String, required: true },
    customerEmail: { type: String, default: '' },
    issueDescription: { type: String, required: true, trim: true },
    conditionAssessment: { type: String, trim: true, default: '' },
    decision: {
      type: String,
      enum: ['Pending', 'Repair', 'Free Replacement', 'Paid Replacement', 'Warranty Rejected'],
      default: 'Pending',
    },
    replacementProduct: { type: mongoose.Schema.Types.ObjectId, ref: 'Product', default: null },
    replacementProductName: { type: String, default: '' },
    newImei: { type: String, trim: true, default: '' },
    repairCost: { type: Number, default: 0, min: 0 },
    replacementCost: { type: Number, default: 0, min: 0 },
    customerPayable: { type: Number, default: 0, min: 0 },
    transactionType: { type: String, default: 'Warranty Inspection' },
    status: {
      type: String,
      enum: ['Pending Inspection', 'Warranty Granted', 'Closed'],
      default: 'Pending Inspection',
    },
    handledBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    handledByName: { type: String, default: '' },
    history: [claimHistorySchema],
  },
  { timestamps: true }
);

module.exports = mongoose.model('WarrantyClaim', warrantyClaimSchema);
