const express = require('express');
const Sale = require('../models/Sale');
const Product = require('../models/Product');
const PreOrderRequest = require('../models/PreOrderRequest');
const { protect, requirePermission } = require('../middleware/auth');
const { sendInvoiceEmail } = require('../utils/emailService');

const router = express.Router();

router.use(protect);

async function generateInvoiceNumber() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  const prefix = `INV-${y}${m}${d}-`;
  const countToday = await Sale.countDocuments({ invoiceNumber: { $regex: `^${prefix}` } });
  return `${prefix}${String(countToday + 1).padStart(4, '0')}`;
}

// GET /api/sales
router.get('/', requirePermission('invoices_view', 'pos_sell'), async (req, res) => {
  try {
    const { search, status, startDate, endDate } = req.query;
    const query = {};

    if (status && status !== 'all') {
      query.status = status;
    }

    if (startDate || endDate) {
      query.createdAt = {};
      if (startDate) query.createdAt.$gte = new Date(startDate);
      if (endDate) {
        const end = new Date(endDate);
        end.setHours(23, 59, 59, 999);
        query.createdAt.$lte = end;
      }
    }

    if (search) {
      query.$or = [
        { invoiceNumber: { $regex: search, $options: 'i' } },
        { 'customer.name': { $regex: search, $options: 'i' } },
        { 'customer.phone': { $regex: search, $options: 'i' } },
        { 'items.imeiOrSerial': { $regex: search, $options: 'i' } },
        { 'items.deviceModel': { $regex: search, $options: 'i' } },
      ];
    }

    const sales = await Sale.find(query).sort({ createdAt: -1 }).limit(300);
    res.json(sales);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

// GET /api/sales/:id
router.get('/:id', requirePermission('invoices_view', 'pos_sell'), async (req, res) => {
  try {
    const sale = await Sale.findById(req.params.id);
    if (!sale) return res.status(404).json({ message: 'Invoice not found' });
    res.json(sale);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

// POST /api/sales
router.post('/', requirePermission('pos_sell'), async (req, res) => {
  try {
    const {
      customer,
      items,
      discountType = 'flat',
      discountValue = 0,
      paymentMethod = 'Cash',
      notes = '',
      preOrderId = null,
    } = req.body;

    if (!customer || !customer.name || !customer.phone) {
      return res.status(400).json({ message: 'Customer name and phone are required' });
    }
    if (!Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ message: 'Cart cannot be empty' });
    }

    let linkedPreOrder = null;
    let advancePaid = 0;
    let preOrderNumber = '';

    if (preOrderId) {
      linkedPreOrder = await PreOrderRequest.findById(preOrderId);
      if (!linkedPreOrder) {
        return res.status(404).json({ message: 'Linked Pre-Order not found' });
      }
      if (linkedPreOrder.status === 'completed' || linkedPreOrder.status === 'cancelled') {
        return res.status(400).json({ message: `Pre-Order is already ${linkedPreOrder.status}` });
      }
      advancePaid = Number(linkedPreOrder.advanceAmount) || 0;
      preOrderNumber = linkedPreOrder.preOrderNumber;
    }

    let subtotal = 0;
    let totalCost = 0;
    const preparedItems = [];
    const productsToUpdate = [];

    for (const item of items) {
      const product = await Product.findById(item.productId);
      if (!product) {
        return res.status(404).json({ message: 'Product not found' });
      }
      const qty = Number(item.quantity);
      if (!qty || qty < 1) {
        return res.status(400).json({ message: `Invalid quantity for ${product.name}` });
      }
      if (product.stock < qty) {
        return res.status(400).json({
          message: `Insufficient stock for ${product.name} (Available: ${product.stock})`,
        });
      }

      // Strictly require typed selling price >= default sellingPrice.
      // Lowering price below default MUST go through the Discount field.
      if (item.sellingPrice === undefined || item.sellingPrice === null || item.sellingPrice === '') {
        return res.status(400).json({
          message: `Please enter selling price for ${product.name}`,
        });
      }
      const unitPrice = Number(item.sellingPrice);
      if (Number.isNaN(unitPrice) || unitPrice < product.sellingPrice) {
        return res.status(400).json({
          message: `Selling price for "${product.name}" cannot be lower than the default price. Use the Discount field to reduce the price.`,
        });
      }

      const lineTotal = unitPrice * qty;
      const lineCost = product.buyingPrice * qty;

      subtotal += lineTotal;
      totalCost += lineCost;

      preparedItems.push({
        product: product._id,
        name: product.name,
        sku: product.sku,
        deviceModel: String(item.deviceModel || '').trim(),
        imeiOrSerial: String(item.imeiOrSerial || '').trim(),
        warrantyMonths:
          item.warrantyMonths !== undefined ? Number(item.warrantyMonths) : product.defaultWarrantyMonths,
        quantity: qty,
        buyingPrice: product.buyingPrice,
        defaultSellingPrice: product.sellingPrice,
        sellingPrice: unitPrice,
        total: lineTotal,
      });

      productsToUpdate.push({ product, qty });
    }

    const rawDisc = Number(discountValue) || 0;
    let discountAmount = 0;
    if (discountType === 'percentage') {
      discountAmount = Math.round((subtotal * rawDisc) / 100);
    } else {
      discountAmount = rawDisc;
    }
    if (discountAmount < 0) discountAmount = 0;
    if (discountAmount > subtotal) discountAmount = subtotal;

    if (req.user.role !== 'admin') {
      const limit = Number(req.user.discountLimit) || 0;
      if (req.user.discountLimitType === 'percentage') {
        const appliedPct = subtotal > 0 ? (discountAmount / subtotal) * 100 : 0;
        if (appliedPct > limit + 0.01) {
          return res.status(403).json({
            message: `Discount exceeds your allowed limit of ${limit}%`,
          });
        }
      } else {
        if (discountAmount > limit) {
          return res.status(403).json({
            message: `Discount exceeds your allowed limit of ৳${limit}`,
          });
        }
      }
    }

    const grandTotal = Math.max(0, subtotal - discountAmount);
    const netPayable = Math.max(0, grandTotal - advancePaid);
    const profit = grandTotal - totalCost;
    const invoiceNumber = await generateInvoiceNumber();

    for (const { product, qty } of productsToUpdate) {
      product.stock -= qty;
      if (product.voidHistory && product.voidHistory.length > 0) {
        product.voidHistory = [];
      }
      await product.save();
    }

    const sale = await Sale.create({
      invoiceNumber,
      customer: {
        name: customer.name.trim(),
        phone: customer.phone.trim(),
        email: (customer.email || '').trim().toLowerCase(),
        address: (customer.address || '').trim(),
      },
      items: preparedItems,
      subtotal,
      discountType,
      discountValue: rawDisc,
      discountAmount,
      grandTotal,
      preOrderId: linkedPreOrder ? linkedPreOrder._id : null,
      preOrderNumber,
      advancePaid,
      netPayable,
      totalCost,
      profit,
      paymentMethod,
      notes,
      seller: req.user._id,
      sellerName: req.user.name,
    });

    if (linkedPreOrder) {
      linkedPreOrder.status = 'completed';
      linkedPreOrder.followUpNotified = false;
      linkedPreOrder.convertedSale = sale._id;
      linkedPreOrder.convertedInvoiceNumber = sale.invoiceNumber;
      linkedPreOrder.resolvedAt = new Date();
      await linkedPreOrder.save();
    }

    res.status(201).json(sale);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

// POST /api/sales/:id/send-email
router.post('/:id/send-email', requirePermission('pos_sell', 'invoices_view'), async (req, res) => {
  try {
    const sale = await Sale.findById(req.params.id);
    if (!sale) return res.status(404).json({ message: 'Invoice not found' });

    const targetEmail = req.body.email || sale.customer?.email;
    if (!targetEmail) {
      return res.status(400).json({ message: 'No customer email provided for this invoice' });
    }

    await sendInvoiceEmail(sale, targetEmail);

    sale.emailSent = true;
    sale.emailSentAt = new Date();
    sale.emailSentTo = targetEmail;
    if (!sale.customer.email) {
      sale.customer.email = targetEmail;
    }
    await sale.save();

    res.json({ message: `Invoice sent to ${targetEmail}`, sale });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

// PATCH /api/sales/:id/mark-printed
router.patch('/:id/mark-printed', requirePermission('pos_sell', 'invoices_view'), async (req, res) => {
  try {
    const sale = await Sale.findById(req.params.id);
    if (!sale) return res.status(404).json({ message: 'Invoice not found' });

    sale.physicalPrinted = true;
    sale.physicalPrintedAt = new Date();
    await sale.save();

    res.json(sale);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

// POST /api/sales/:id/void
router.post('/:id/void', requirePermission('invoices_void'), async (req, res) => {
  try {
    const sale = await Sale.findById(req.params.id);
    if (!sale) return res.status(404).json({ message: 'Invoice not found' });
    if (sale.status === 'voided') {
      return res.status(400).json({ message: 'Invoice is already voided' });
    }

    const reason = (req.body.reason || 'Customer returned / Invoice cancelled').trim();

    for (const item of sale.items) {
      const product = await Product.findById(item.product);
      if (product) {
        product.stock += item.quantity;
        product.voidHistory.push({
          invoiceId: sale._id,
          invoiceNumber: sale.invoiceNumber,
          quantityRestored: item.quantity,
          voidedBy: req.user._id,
          voidedByName: req.user.name,
          reason,
        });
        await product.save();
      }
    }

    sale.status = 'voided';
    sale.voidedBy = req.user._id;
    sale.voidedByName = req.user.name;
    sale.voidedAt = new Date();
    sale.voidReason = reason;
    await sale.save();

    res.json({ message: 'Invoice voided and stock restored', sale });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

module.exports = router;
