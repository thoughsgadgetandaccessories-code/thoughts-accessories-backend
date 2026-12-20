const mongoose = require('mongoose');

const preOrderRequestSchema = new mongoose.Schema(
  {
    preOrderNumber: { type: String, required: true, unique: true },
    type: { type: String, enum: ['preorder', 'demand'], required: true },
    customerName: { type: String, required: true, trim: true },
    customerPhone: { type: String, required: true, trim: true },
    customerEmail: { type: String, trim: true, lowercase: true, default: '' },
    productName: { type: String, required: true, trim: true },
    product: { type: mongoose.Schema.Types.ObjectId, ref: 'Product', default: null },
    quantity: { type: Number, default: 1, min: 1 },
    advanceAmount: { type: Number, default: 0, min: 0 },
    paymentMethod: {
      type: String,
      enum: ['Cash', 'bKash', 'Nagad', 'Card', 'Bank', 'None'],
      default: 'Cash',
    },
    estimatedPrice: { type: Number, default: 0, min: 0 },
    notes: { type: String, trim: true, default: '' },
    status: {
      type: String,
      enum: ['pending', 'acknowledged', 'completed', 'cancelled', 'removed'],
      default: 'pending',
    },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    createdByName: { type: String, default: '' },
    acknowledgedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    acknowledgedByName: { type: String, default: '' },
    acknowledgedAt: { type: Date },
    followUpNotified: { type: Boolean, default: false },
    followUpNote: { type: String, default: '' },
    convertedSale: { type: mongoose.Schema.Types.ObjectId, ref: 'Sale', default: null },
    convertedInvoiceNumber: { type: String, default: '' },
    cancelledBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    cancelledByName: { type: String, default: '' },
    cancelledAt: { type: Date },
    cancelReason: { type: String, default: '' },
    resolvedAt: { type: Date },
  },
  { timestamps: true }
);

module.exports = mongoose.model('PreOrderRequest', preOrderRequestSchema);
