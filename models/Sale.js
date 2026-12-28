const mongoose = require('mongoose');

const saleItemSchema = new mongoose.Schema(
  {
    product: { type: mongoose.Schema.Types.ObjectId, ref: 'Product', required: true },
    name: { type: String, required: true },
    sku: { type: String, required: true },
    deviceModel: { type: String, trim: true, default: '' },
    imeiOrSerial: { type: String, trim: true, default: '' },
    warrantyMonths: { type: Number, default: 0, min: 0 },
    quantity: { type: Number, required: true, min: 1 },
    buyingPrice: { type: Number, required: true, min: 0 },
    defaultSellingPrice: { type: Number, default: 0, min: 0 },
    sellingPrice: { type: Number, required: true, min: 0 },
    total: { type: Number, required: true, min: 0 },
  },
  { _id: true }
);

const saleSchema = new mongoose.Schema(
  {
    invoiceNumber: { type: String, required: true, unique: true },
    customer: {
      name: { type: String, required: true, trim: true },
      phone: { type: String, required: true, trim: true },
      email: { type: String, trim: true, lowercase: true, default: '' },
      address: { type: String, trim: true, default: '' },
    },
    items: [saleItemSchema],
    subtotal: { type: Number, required: true, min: 0 },
    discountType: { type: String, enum: ['flat', 'percentage'], default: 'flat' },
    discountValue: { type: Number, default: 0, min: 0 },
    discountAmount: { type: Number, default: 0, min: 0 },
    grandTotal: { type: Number, required: true, min: 0 },
    preOrderId: { type: mongoose.Schema.Types.ObjectId, ref: 'PreOrderRequest', default: null },
    preOrderNumber: { type: String, default: '' },
    advancePaid: { type: Number, default: 0, min: 0 },
    netPayable: { type: Number, default: 0, min: 0 },
    totalCost: { type: Number, required: true, min: 0 },
    profit: { type: Number, required: true },
    paymentMethod: {
      type: String,
      enum: ['Cash', 'bKash', 'Nagad', 'Card', 'Bank', 'Mixed'],
      default: 'Cash',
    },
    notes: { type: String, trim: true, default: '' },
    seller: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    sellerName: { type: String, required: true },
    emailSent: { type: Boolean, default: false },
    emailSentAt: { type: Date },
    emailSentTo: { type: String, default: '' },
    physicalPrinted: { type: Boolean, default: false },
    physicalPrintedAt: { type: Date },
    status: { type: String, enum: ['completed', 'voided'], default: 'completed' },
    voidedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    voidedByName: { type: String, default: '' },
    voidedAt: { type: Date },
    voidReason: { type: String, default: '' },
  },
  { timestamps: true }
);

module.exports = mongoose.model('Sale', saleSchema);
