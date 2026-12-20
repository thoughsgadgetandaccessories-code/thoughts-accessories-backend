const mongoose = require('mongoose');

const stockHistorySchema = new mongoose.Schema(
  {
    quantityAdded: { type: Number, required: true },
    buyingPrice: { type: Number, required: true },
    sellingPrice: { type: Number, required: true },
    note: { type: String, default: '' },
    addedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    addedByName: { type: String, default: 'System' },
    addedAt: { type: Date, default: Date.now },
  },
  { _id: true }
);

const voidHistorySchema = new mongoose.Schema(
  {
    invoiceId: { type: mongoose.Schema.Types.ObjectId, ref: 'Sale' },
    invoiceNumber: { type: String, required: true },
    quantityRestored: { type: Number, required: true },
    voidedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    voidedByName: { type: String, required: true },
    voidedAt: { type: Date, default: Date.now },
    reason: { type: String, default: '' },
  },
  { _id: true }
);

const productSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    sku: { type: String, required: true, unique: true, uppercase: true, trim: true },
    category: { type: mongoose.Schema.Types.ObjectId, ref: 'Category', required: true },
    brand: { type: String, trim: true, default: 'Generic' },
    buyingPrice: { type: Number, required: true, min: 0 },
    sellingPrice: { type: Number, required: true, min: 0 },
    stock: { type: Number, required: true, default: 0, min: 0 },
    lowStockThreshold: { type: Number, default: 5, min: 0 },
    defaultWarrantyMonths: { type: Number, default: 6, min: 0 },
    description: { type: String, trim: true, default: '' },
    stockHistory: [stockHistorySchema],
    voidHistory: [voidHistorySchema],
  },
  { timestamps: true }
);

module.exports = mongoose.model('Product', productSchema);
