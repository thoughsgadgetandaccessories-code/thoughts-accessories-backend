const express = require('express');
const PreOrderRequest = require('../models/PreOrderRequest');
const Product = require('../models/Product');
const { protect, requirePermission } = require('../middleware/auth');

const router = express.Router();

router.use(protect);
router.use(requirePermission('preorders_requests'));

async function generatePreOrderNumber() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  const prefix = `PRE-${y}${m}${d}`;
  const countToday = await PreOrderRequest.countDocuments({ preOrderNumber: { $regex: `^${prefix}` } });
  return `${prefix}-${String(countToday + 1).padStart(4, '0')}`;
}

// GET /api/preorders
router.get('/', async (req, res) => {
  try {
    const { type, status } = req.query;
    const query = {};
    if (type && type !== 'all') query.type = type;
    if (status && status !== 'all') {
      query.status = status;
    } else {
      query.status = { $ne: 'removed' };
    }

    const items = await PreOrderRequest.find(query)
      .populate('product', 'name sku stock buyingPrice sellingPrice defaultWarrantyMonths')
      .sort({ createdAt: -1 });

    res.json(items);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

// POST /api/preorders
router.post('/', async (req, res) => {
  try {
    const {
      type = 'preorder',
      customerName,
      customerPhone,
      customerEmail = '',
      productName,
      product = null,
      quantity = 1,
      advanceAmount = 0,
      paymentMethod = 'Cash',
      estimatedPrice = 0,
      notes = '',
    } = req.body;

    if (!customerName || !customerPhone || !productName) {
      return res.status(400).json({
        message: 'Customer name, phone, and requested product name are required',
      });
    }

    const preOrderNumber = await generatePreOrderNumber();

    const record = await PreOrderRequest.create({
      preOrderNumber,
      type,
      customerName: customerName.trim(),
      customerPhone: customerPhone.trim(),
      customerEmail: customerEmail.trim().toLowerCase(),
      productName: productName.trim(),
      product: product || null,
      quantity: Number(quantity) || 1,
      advanceAmount: type === 'demand' ? 0 : Number(advanceAmount) || 0,
      paymentMethod: type === 'demand' ? 'None' : paymentMethod,
      estimatedPrice: Number(estimatedPrice) || 0,
      notes,
      createdBy: req.user._id,
      createdByName: req.user.name,
    });

    const populated = await record.populate('product', 'name sku stock buyingPrice sellingPrice defaultWarrantyMonths');
    res.status(201).json(populated);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

// PATCH /api/preorders/:id/acknowledge
// For Pre-Orders: Admin MUST either link an existing product (optionally adding stock) OR quick-create a new catalog product.
router.patch('/:id/acknowledge', requirePermission('inventory_manage', 'reports_profit'), async (req, res) => {
  try {
    const record = await PreOrderRequest.findById(req.params.id);
    if (!record) return res.status(404).json({ message: 'Record not found' });

    const { mode, productId, addStockQty, buyingPrice, sellingPrice, newProduct, followUpNote } = req.body;

    if (record.type === 'preorder') {
      if (mode === 'new') {
        if (
          !newProduct ||
          !newProduct.name ||
          !newProduct.sku ||
          !newProduct.category ||
          newProduct.buyingPrice === undefined ||
          newProduct.sellingPrice === undefined
        ) {
          return res.status(400).json({
            message: 'Product name, SKU, category, buying price, and selling price are required to create a product',
          });
        }

        const skuUpper = String(newProduct.sku).toUpperCase().trim();
        const existingSku = await Product.findOne({ sku: skuUpper });
        if (existingSku) {
          return res.status(400).json({ message: `SKU ${skuUpper} already exists. Use "Link Existing Product" instead.` });
        }

        const initialQty = Math.max(Number(newProduct.stock) || 0, record.quantity || 1);
        const createdProd = await Product.create({
          name: newProduct.name.trim(),
          sku: skuUpper,
          category: newProduct.category,
          brand: newProduct.brand || 'Generic',
          buyingPrice: Number(newProduct.buyingPrice),
          sellingPrice: Number(newProduct.sellingPrice),
          stock: initialQty,
          lowStockThreshold: Number(newProduct.lowStockThreshold) || 5,
          defaultWarrantyMonths:
            newProduct.defaultWarrantyMonths !== undefined ? Number(newProduct.defaultWarrantyMonths) : 6,
          stockHistory: [
            {
              quantityAdded: initialQty,
              buyingPrice: Number(newProduct.buyingPrice),
              sellingPrice: Number(newProduct.sellingPrice),
              note: `Added for Pre-Order ${record.preOrderNumber}`,
              addedBy: req.user._id,
              addedByName: req.user.name,
            },
          ],
        });

        record.product = createdProd._id;
        record.productName = createdProd.name;
      } else {
        const targetProdId = productId || record.product;
        if (!targetProdId) {
          return res.status(400).json({
            message: 'Pre-Order requires linking an existing product or creating a new catalog product.',
          });
        }

        const prod = await Product.findById(targetProdId);
        if (!prod) {
          return res.status(404).json({ message: 'Selected product not found in inventory' });
        }

        const qtyToAdd = Number(addStockQty) || 0;
        if (qtyToAdd > 0) {
          const newBuy = buyingPrice !== undefined && buyingPrice !== '' ? Number(buyingPrice) : prod.buyingPrice;
          const newSell = sellingPrice !== undefined && sellingPrice !== '' ? Number(sellingPrice) : prod.sellingPrice;
          prod.stock += qtyToAdd;
          prod.buyingPrice = newBuy;
          prod.sellingPrice = newSell;
          prod.stockHistory.push({
            quantityAdded: qtyToAdd,
            buyingPrice: newBuy,
            sellingPrice: newSell,
            note: `Restocked for Pre-Order ${record.preOrderNumber}`,
            addedBy: req.user._id,
            addedByName: req.user.name,
          });
          await prod.save();
        }

        if (prod.stock < record.quantity) {
          return res.status(400).json({
            message: `Insufficient stock for ${prod.name} (Available: ${prod.stock}, Needed: ${record.quantity}). Add stock quantity before acknowledging.`,
          });
        }

        record.product = prod._id;
        record.productName = prod.name;
      }
    } else if (productId) {
      record.product = productId;
    }

    record.status = 'acknowledged';
    record.acknowledgedBy = req.user._id;
    record.acknowledgedByName = req.user.name;
    record.acknowledgedAt = new Date();
    record.followUpNotified = true;
    if (followUpNote) record.followUpNote = followUpNote;

    await record.save();
    const populated = await record.populate('product', 'name sku stock buyingPrice sellingPrice defaultWarrantyMonths');
    res.json(populated);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

// PATCH /api/preorders/:id/resolve-demand (Customer Demand only - close after follow-up without forced POS sale)
router.patch('/:id/resolve-demand', async (req, res) => {
  try {
    const record = await PreOrderRequest.findById(req.params.id);
    if (!record) return res.status(404).json({ message: 'Record not found' });
    if (record.type !== 'demand') {
      return res.status(400).json({ message: 'Pre-Orders must be converted to a Sale in POS or cancelled by Admin.' });
    }

    record.status = 'completed';
    record.followUpNotified = false;
    record.followUpNote = req.body.followUpNote || 'Customer contacted';
    record.resolvedAt = new Date();
    await record.save();
    res.json(record);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

// PATCH /api/preorders/:id/cancel (Admin / inventory_manage ONLY - Sellers cannot cancel/remove)
router.patch('/:id/cancel', requirePermission('inventory_manage', 'reports_profit'), async (req, res) => {
  try {
    const record = await PreOrderRequest.findById(req.params.id);
    if (!record) return res.status(404).json({ message: 'Record not found' });
    if (record.status === 'completed') {
      return res.status(400).json({ message: 'Completed pre-order cannot be cancelled' });
    }

    record.status = 'cancelled';
    record.followUpNotified = false;
    record.cancelledBy = req.user._id;
    record.cancelledByName = req.user.name;
    record.cancelledAt = new Date();
    record.cancelReason = req.body.reason || 'Cancelled by Admin';
    record.resolvedAt = new Date();

    await record.save();
    res.json(record);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

// DELETE /api/preorders/:id (Admin / inventory_manage ONLY)
router.delete('/:id', requirePermission('inventory_manage'), async (req, res) => {
  try {
    const record = await PreOrderRequest.findByIdAndDelete(req.params.id);
    if (!record) return res.status(404).json({ message: 'Record not found' });
    res.json({ message: 'Request deleted' });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

module.exports = router;
