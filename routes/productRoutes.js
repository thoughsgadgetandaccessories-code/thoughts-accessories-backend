const express = require('express');
const Product = require('../models/Product');
const Category = require('../models/Category');
const PreOrderRequest = require('../models/PreOrderRequest');
const { protect, requirePermission } = require('../middleware/auth');

const router = express.Router();

router.use(protect);

function normalizeModels(input) {
  if (!input) return [];
  const raw = Array.isArray(input) ? input : String(input).split(',');
  const seen = new Set();
  const clean = [];
  for (const m of raw) {
    const trimmed = String(m || '').trim();
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      clean.push(trimmed);
    }
  }
  return clean;
}

// GET /api/products
router.get('/', async (req, res) => {
  try {
    const { search, category, lowStock, isProtector } = req.query;
    const query = {};

    if (isProtector === 'true') {
      query.isProtector = true;
    }

    if (search) {
      query.$or = [
        { name: { $regex: search, $options: 'i' } },
        { sku: { $regex: search, $options: 'i' } },
        { brand: { $regex: search, $options: 'i' } },
        { boxNumber: { $regex: search, $options: 'i' } },
        { compatibleModels: { $regex: search, $options: 'i' } },
      ];
    }
    if (category) {
      query.category = category;
    }

    let products = await Product.find(query)
      .populate('category', 'name')
      .sort({ createdAt: -1 });

    if (lowStock === 'true') {
      products = products.filter((p) => p.stock <= p.lowStockThreshold);
    }

    res.json(products);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

// POST /api/products
router.post('/', requirePermission('inventory_manage'), async (req, res) => {
  try {
    const {
      name,
      sku,
      category,
      brand,
      buyingPrice,
      sellingPrice,
      stock = 0,
      lowStockThreshold = 5,
      defaultWarrantyMonths = 6,
      description = '',
      isProtector = false,
      boxNumber = '',
      compatibleModels = [],
    } = req.body;

    if (!name || !sku || !category || buyingPrice === undefined || sellingPrice === undefined) {
      return res.status(400).json({ message: 'Name, SKU, category, buyingPrice, and sellingPrice are required' });
    }

    const exists = await Product.findOne({ sku: sku.toUpperCase().trim() });
    if (exists) {
      return res.status(400).json({ message: `SKU ${sku.toUpperCase()} already exists` });
    }

    const cleanBox = String(boxNumber || '').trim().toUpperCase();
    if (cleanBox) {
      const boxExists = await Product.findOne({ boxNumber: cleanBox });
      if (boxExists) {
        return res.status(400).json({ message: `Box number "${cleanBox}" is already assigned to ${boxExists.name}` });
      }
    }

    const initialStock = Number(stock) || 0;
    const stockHistory =
      initialStock > 0
        ? [
            {
              quantityAdded: initialStock,
              buyingPrice: Number(buyingPrice),
              sellingPrice: Number(sellingPrice),
              note: 'Initial stock entry',
              addedBy: req.user._id,
              addedByName: req.user.name,
            },
          ]
        : [];

    const product = await Product.create({
      name: name.trim(),
      sku: sku.toUpperCase().trim(),
      category,
      brand: brand || 'Generic',
      buyingPrice: Number(buyingPrice),
      sellingPrice: Number(sellingPrice),
      stock: initialStock,
      lowStockThreshold: Number(lowStockThreshold),
      defaultWarrantyMonths: Number(defaultWarrantyMonths),
      description,
      isProtector: Boolean(isProtector) || Boolean(cleanBox),
      boxNumber: cleanBox,
      compatibleModels: normalizeModels(compatibleModels),
      stockHistory,
    });

    const populated = await product.populate('category', 'name');
    res.status(201).json(populated);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

// POST /api/products/bulk
router.post('/bulk', requirePermission('inventory_manage'), async (req, res) => {
  try {
    const { items } = req.body;
    if (!Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ message: 'Provide a non-empty array of products' });
    }

    const categories = await Category.find();
    const categoryMap = new Map(categories.map((c) => [c.name.toLowerCase(), c._id]));

    const results = { created: 0, updated: 0, errors: [] };

    for (let i = 0; i < items.length; i++) {
      const row = items[i];
      try {
        if (!row.name || !row.sku) {
          results.errors.push(`Row ${i + 1}: Missing name or SKU`);
          continue;
        }

        let categoryId = row.categoryId;
        if (!categoryId && row.categoryName) {
          const key = row.categoryName.trim().toLowerCase();
          if (categoryMap.has(key)) {
            categoryId = categoryMap.get(key);
          } else {
            const newCat = await Category.create({ name: row.categoryName.trim() });
            categoryMap.set(key, newCat._id);
            categoryId = newCat._id;
          }
        }

        if (!categoryId) {
          results.errors.push(`Row ${i + 1} (${row.sku}): Category is required`);
          continue;
        }

        const skuUpper = row.sku.toUpperCase().trim();
        const qty = Number(row.stock) || 0;
        const buy = Number(row.buyingPrice) || 0;
        const sell = Number(row.sellingPrice) || 0;

        const existing = await Product.findOne({ sku: skuUpper });
        if (existing) {
          existing.name = row.name.trim();
          existing.category = categoryId;
          existing.brand = row.brand || existing.brand;
          existing.buyingPrice = buy;
          existing.sellingPrice = sell;
          if (row.lowStockThreshold !== undefined) existing.lowStockThreshold = Number(row.lowStockThreshold);
          if (row.defaultWarrantyMonths !== undefined) existing.defaultWarrantyMonths = Number(row.defaultWarrantyMonths);
          if (qty > 0) {
            existing.stock += qty;
            existing.stockHistory.push({
              quantityAdded: qty,
              buyingPrice: buy,
              sellingPrice: sell,
              note: 'Bulk stock import',
              addedBy: req.user._id,
              addedByName: req.user.name,
            });
          }
          await existing.save();
          results.updated += 1;
        } else {
          await Product.create({
            name: row.name.trim(),
            sku: skuUpper,
            category: categoryId,
            brand: row.brand || 'Generic',
            buyingPrice: buy,
            sellingPrice: sell,
            stock: qty,
            lowStockThreshold: row.lowStockThreshold !== undefined ? Number(row.lowStockThreshold) : 5,
            defaultWarrantyMonths: row.defaultWarrantyMonths !== undefined ? Number(row.defaultWarrantyMonths) : 6,
            stockHistory:
              qty > 0
                ? [
                    {
                      quantityAdded: qty,
                      buyingPrice: buy,
                      sellingPrice: sell,
                      note: 'Bulk import initial stock',
                      addedBy: req.user._id,
                      addedByName: req.user.name,
                    },
                  ]
                : [],
          });
          results.created += 1;
        }
      } catch (err) {
        results.errors.push(`Row ${i + 1}: ${err.message}`);
      }
    }

    res.status(201).json(results);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

// POST /api/products/:id/protector/models — Add compatible mobile model (Seller & Admin allowed; cannot remove/edit box)
router.post('/:id/protector/models', requirePermission('pos_sell', 'inventory_manage'), async (req, res) => {
  try {
    const product = await Product.findById(req.params.id);
    if (!product) return res.status(404).json({ message: 'Product not found' });

    const clean = String(req.body.model || '').trim();
    if (!clean) {
      return res.status(400).json({ message: 'Mobile model name is required' });
    }

    const exists = (product.compatibleModels || []).some(
      (m) => m.toLowerCase() === clean.toLowerCase()
    );
    if (exists) {
      return res.status(400).json({ message: `"${clean}" is already listed in this box` });
    }

    product.isProtector = true;
    product.compatibleModels.push(clean);
    await product.save();
    const populated = await product.populate('category', 'name');
    res.json(populated);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

// PATCH /api/products/:id/protector — Quick update Box # and compatible mobile models
router.patch('/:id/protector', requirePermission('inventory_manage'), async (req, res) => {
  try {
    const product = await Product.findById(req.params.id);
    if (!product) return res.status(404).json({ message: 'Product not found' });

    const { isProtector, boxNumber, compatibleModels, addModel, removeModel } = req.body;

    if (isProtector !== undefined) {
      product.isProtector = Boolean(isProtector);
    }

    if (boxNumber !== undefined) {
      const cleanBox = String(boxNumber || '').trim().toUpperCase();
      if (cleanBox && cleanBox !== product.boxNumber) {
        const dup = await Product.findOne({ boxNumber: cleanBox, _id: { $ne: product._id } });
        if (dup) {
          return res.status(400).json({ message: `Box number "${cleanBox}" is already assigned to ${dup.name}` });
        }
      }
      product.boxNumber = cleanBox;
      if (cleanBox) product.isProtector = true;
    }

    if (compatibleModels !== undefined) {
      product.compatibleModels = normalizeModels(compatibleModels);
    }

    if (addModel) {
      const clean = String(addModel).trim();
      if (clean) {
        const exists = (product.compatibleModels || []).some(
          (m) => m.toLowerCase() === clean.toLowerCase()
        );
        if (!exists) {
          product.compatibleModels.push(clean);
        }
      }
      product.isProtector = true;
    }

    if (removeModel) {
      const target = String(removeModel).trim().toLowerCase();
      product.compatibleModels = (product.compatibleModels || []).filter(
        (m) => m.toLowerCase() !== target
      );
    }

    await product.save();
    const populated = await product.populate('category', 'name');
    res.json(populated);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

// PUT /api/products/:id
router.put('/:id', requirePermission('inventory_manage'), async (req, res) => {
  try {
    const product = await Product.findById(req.params.id);
    if (!product) return res.status(404).json({ message: 'Product not found' });

    const fields = [
      'name',
      'sku',
      'category',
      'brand',
      'buyingPrice',
      'sellingPrice',
      'lowStockThreshold',
      'defaultWarrantyMonths',
      'description',
    ];
    fields.forEach((f) => {
      if (req.body[f] !== undefined) {
        product[f] = f === 'sku' ? String(req.body[f]).toUpperCase().trim() : req.body[f];
      }
    });

    if (req.body.isProtector !== undefined) {
      product.isProtector = Boolean(req.body.isProtector);
    }

    if (req.body.boxNumber !== undefined) {
      const cleanBox = String(req.body.boxNumber || '').trim().toUpperCase();
      if (cleanBox && cleanBox !== product.boxNumber) {
        const dup = await Product.findOne({ boxNumber: cleanBox, _id: { $ne: product._id } });
        if (dup) {
          return res.status(400).json({ message: `Box number "${cleanBox}" is already assigned to ${dup.name}` });
        }
      }
      product.boxNumber = cleanBox;
      if (cleanBox) product.isProtector = true;
    }

    if (req.body.compatibleModels !== undefined) {
      product.compatibleModels = normalizeModels(req.body.compatibleModels);
    }

    // Allow manual stock adjustment (including setting stock to 0 before deleting entity)
    if (req.body.stock !== undefined && req.body.stock !== '') {
      const nextStock = Number(req.body.stock);
      if (Number.isNaN(nextStock) || nextStock < 0) {
        return res.status(400).json({ message: 'Stock cannot be negative' });
      }
      const diff = nextStock - product.stock;
      if (diff !== 0) {
        product.stock = nextStock;
        product.stockHistory.push({
          quantityAdded: diff,
          buyingPrice: Number(product.buyingPrice),
          sellingPrice: Number(product.sellingPrice),
          note: req.body.stockAdjustNote || (nextStock === 0 ? 'Stock adjusted to 0' : `Stock adjusted (${diff > 0 ? '+' : ''}${diff})`),
          addedBy: req.user._id,
          addedByName: req.user.name,
        });
      }
    }

    await product.save();
    const populated = await product.populate('category', 'name');
    res.json(populated);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

// POST /api/products/:id/restock
router.post('/:id/restock', requirePermission('inventory_manage'), async (req, res) => {
  try {
    const { quantityAdded, buyingPrice, sellingPrice, note } = req.body;
    const qty = Number(quantityAdded);
    if (!qty || qty <= 0) {
      return res.status(400).json({ message: 'Quantity added must be greater than 0' });
    }

    const product = await Product.findById(req.params.id);
    if (!product) return res.status(404).json({ message: 'Product not found' });

    const newBuy = buyingPrice !== undefined ? Number(buyingPrice) : product.buyingPrice;
    const newSell = sellingPrice !== undefined ? Number(sellingPrice) : product.sellingPrice;

    product.stock += qty;
    product.buyingPrice = newBuy;
    product.sellingPrice = newSell;
    product.stockHistory.push({
      quantityAdded: qty,
      buyingPrice: newBuy,
      sellingPrice: newSell,
      note: note || 'Manual restock',
      addedBy: req.user._id,
      addedByName: req.user.name,
    });

    await product.save();
    const populated = await product.populate('category', 'name');
    res.json(populated);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

// DELETE /api/products/:id
router.delete('/:id', requirePermission('inventory_delete'), async (req, res) => {
  try {
    const product = await Product.findById(req.params.id);
    if (!product) return res.status(404).json({ message: 'Product not found' });

    if (product.stock > 0) {
      return res.status(400).json({
        message: `Cannot delete "${product.name}" while ${product.stock} unit(s) remain in stock. Update stock to 0 first.`,
      });
    }

    const activePreOrder = await PreOrderRequest.findOne({
      product: product._id,
      status: { $in: ['pending', 'acknowledged'] },
    });
    if (activePreOrder) {
      return res.status(400).json({
        message: `Cannot delete "${product.name}" because active Pre-Order/Demand (${activePreOrder.preOrderNumber}) is linked to it.`,
      });
    }

    await Product.findByIdAndDelete(req.params.id);
    res.json({ message: `Product "${product.name}" deleted successfully` });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

module.exports = router;
