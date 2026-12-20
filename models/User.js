const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');

const DEFAULT_PERMISSIONS = {
  admin: {
    pos_sell: true,
    preorders_requests: true,
    warranty_manage: true,
    invoices_view: true,
    invoices_void: true,
    inventory_manage: true,
    inventory_delete: true,
    reports_profit: true,
    users_manage: true,
    email_settings: true,
  },
  seller: {
    pos_sell: true,
    preorders_requests: true,
    warranty_manage: true,
    invoices_view: true,
    invoices_void: false,
    inventory_manage: false,
    inventory_delete: false,
    reports_profit: false,
    users_manage: false,
    email_settings: false,
  },
};

const userSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    password: { type: String, required: true, minlength: 6 },
    phone: { type: String, trim: true, default: '' },
    role: { type: String, enum: ['admin', 'seller'], default: 'seller' },
    isActive: { type: Boolean, default: true },
    discountLimitType: { type: String, enum: ['flat', 'percentage'], default: 'flat' },
    discountLimit: { type: Number, default: 500, min: 0 },
    permissions: {
      pos_sell: { type: Boolean, default: true },
      preorders_requests: { type: Boolean, default: true },
      warranty_manage: { type: Boolean, default: true },
      invoices_view: { type: Boolean, default: true },
      invoices_void: { type: Boolean, default: false },
      inventory_manage: { type: Boolean, default: false },
      inventory_delete: { type: Boolean, default: false },
      reports_profit: { type: Boolean, default: false },
      users_manage: { type: Boolean, default: false },
      email_settings: { type: Boolean, default: false },
    },
  },
  { timestamps: true }
);

userSchema.pre('save', async function (next) {
  if (!this.isModified('password')) return next();
  const salt = await bcrypt.genSalt(10);
  this.password = await bcrypt.hash(this.password, salt);
  next();
});

userSchema.methods.matchPassword = async function (enteredPassword) {
  return bcrypt.compare(enteredPassword, this.password);
};

userSchema.statics.getDefaultPermissions = function (role) {
  return { ...(DEFAULT_PERMISSIONS[role] || DEFAULT_PERMISSIONS.seller) };
};

module.exports = mongoose.model('User', userSchema);
