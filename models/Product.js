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
    // Protector Box System fields (single source of truth with inventory/sales/reports)
    isProtector: { type: Boolean, default: false },
    boxNumber: { type: String, trim: true, uppercase: true, default: '' },
    compatibleModels: [{ type: String, trim: true }],
    stockHistory: [stockHistorySchema],
    voidHistory: [voidHistorySchema],
  },
  { timestamps: true }
);

// Unique boxNumber only when non-empty string
productSchema.index(
  { boxNumber: 1 },
  { unique: true, partialFilterExpression: { boxNumber: { $type: 'string', $gt: '' } } }
);

module.exports = mongoose.model('Product', productSchema);
