const express = require('express');
const Sale = require('../models/Sale');
const Product = require('../models/Product');
const WarrantyClaim = require('../models/WarrantyClaim');
const { protect, requirePermission } = require('../middleware/auth');

const router = express.Router();

router.use(protect);
router.use(requirePermission('warranty_manage'));

async function generateClaimNumber() {
  const count = await WarrantyClaim.countDocuments();
  return `WAR-${String(count + 1).padStart(4, '0')}`;
}

function addMonths(date, months) {
  const d = new Date(date);
  d.setMonth(d.getMonth() + Number(months || 0));
  return d;
}

// GET /api/warranty/lookup?q=INV-... or IMEI
router.get('/lookup', async (req, res) => {
  try {
    const q = (req.query.q || '').trim();
    if (!q) {
      return res.status(400).json({ message: 'Please enter an Invoice Number or IMEI/Serial Number' });
    }

    const sales = await Sale.find({
      status: 'completed',
      $or: [
        { invoiceNumber: { $regex: new RegExp(`^${q}$`, 'i') } },
        { invoiceNumber: { $regex: q, $options: 'i' } },
        { 'items.imeiOrSerial': { $regex: q, $options: 'i' } },
      ],
    }).sort({ createdAt: -1 });

    if (!sales.length) {
      return res.json({ found: false, matches: [] });
    }

    const now = new Date();
    const matches = [];

    for (const sale of sales) {
      const existingClaims = await WarrantyClaim.find({ sale: sale._id }).sort({ createdAt: -1 });

      const enrichedItems = sale.items.map((item) => {
        const expiryDate = addMonths(sale.createdAt, item.warrantyMonths);
        const isExpired = item.warrantyMonths <= 0 || now > expiryDate;
        const itemClaims = existingClaims.filter(
          (c) =>
            c.originalProduct.toString() === item.product.toString() &&
            (!item.imeiOrSerial || c.originalImei === item.imeiOrSerial)
        );
        const alreadyClaimed = itemClaims.some(
          (c) => c.decision === 'Free Replacement' || c.status === 'Warranty Granted' || c.status === 'Closed'
        );

        return {
          ...item.toObject(),
          saleDate: sale.createdAt,
          warrantyExpiryDate: expiryDate,
          isValid: !isExpired && !alreadyClaimed,
          statusLabel:
            item.warrantyMonths <= 0
              ? 'No Warranty'
              : alreadyClaimed
              ? 'Already Claimed'
              : isExpired
              ? 'Warranty Expired'
              : 'Valid',
          claims: itemClaims,
        };
      });

      matches.push({
        saleId: sale._id,
        invoiceNumber: sale.invoiceNumber,
        saleDate: sale.createdAt,
        customer: sale.customer,
        items: enrichedItems,
      });
    }

    res.json({ found: true, matches });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

// GET /api/warranty/claims
router.get('/claims', async (req, res) => {
  try {
    const { status, search } = req.query;
    const query = {};
    if (status && status !== 'all') query.status = status;
    if (search) {
      query.$or = [
        { claimNumber: { $regex: search, $options: 'i' } },
        { invoiceNumber: { $regex: search, $options: 'i' } },
        { originalImei: { $regex: search, $options: 'i' } },
        { customerName: { $regex: search, $options: 'i' } },
        { customerPhone: { $regex: search, $options: 'i' } },
      ];
    }

    const claims = await WarrantyClaim.find(query).sort({ createdAt: -1 });
    res.json(claims);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

// POST /api/warranty/claims
router.post('/claims', async (req, res) => {
  try {
    const {
      saleId,
      productId,
      originalImei = '',
      issueDescription,
      conditionAssessment = '',
      decision = 'Pending',
      replacementProductId = null,
      newImei = '',
      repairCost = 0,
      customerPayable = 0,
      status,
    } = req.body;

    if (!saleId || !productId || !issueDescription) {
      return res.status(400).json({ message: 'Sale, product, and issue description are required' });
    }

    const sale = await Sale.findById(saleId);
    if (!sale || sale.status !== 'completed') {
      return res.status(404).json({ message: 'Valid completed invoice not found' });
    }

    const saleItem = sale.items.find((i) => i.product.toString() === productId.toString());
    if (!saleItem) {
      return res.status(404).json({ message: 'Product not found on this invoice' });
    }

    const warrantyExpiryDate = addMonths(sale.createdAt, saleItem.warrantyMonths);
    const claimNumber = await generateClaimNumber();

    let replacementProductName = '';
    let netWarrantyLoss = 0;
    let transactionType = 'Warranty Inspection';
    const cleanRepairCost = Number(repairCost) || 0;
    const cleanCustomerPayable = decision === 'Free Replacement' ? 0 : Number(customerPayable) || 0;

    if (decision === 'Free Replacement' || decision === 'Paid Replacement') {
      transactionType = decision === 'Free Replacement' ? 'Free Warranty Replacement' : 'Paid Warranty Replacement';
      if (replacementProductId) {
        const repProduct = await Product.findById(replacementProductId);
        if (!repProduct) {
          return res.status(404).json({ message: 'Replacement product not found' });
        }
        if (repProduct.stock < 1) {
          return res.status(400).json({ message: `Replacement product ${repProduct.name} is out of stock` });
        }
        repProduct.stock -= 1;
        await repProduct.save();

        replacementProductName = repProduct.name;
        if (decision === 'Free Replacement') {
          netWarrantyLoss = repProduct.buyingPrice;
        } else {
          netWarrantyLoss = Math.max(0, repProduct.buyingPrice - cleanCustomerPayable);
        }
      }
    } else if (decision === 'Repair') {
      transactionType = 'Warranty Repair';
      netWarrantyLoss = Math.max(0, cleanRepairCost - cleanCustomerPayable);
    } else if (decision === 'Warranty Rejected') {
      transactionType = 'Warranty Rejected';
      netWarrantyLoss = 0;
    }

    const initialStatus =
      status ||
      (decision === 'Pending'
        ? 'Pending Inspection'
        : decision === 'Warranty Rejected'
        ? 'Closed'
        : 'Warranty Granted');

    const claim = await WarrantyClaim.create({
      claimNumber,
      sale: sale._id,
      invoiceNumber: sale.invoiceNumber,
      originalProduct: saleItem.product,
      originalProductName: saleItem.name,
      originalProductSku: saleItem.sku,
      originalImei: originalImei || saleItem.imeiOrSerial || '',
      saleDate: sale.createdAt,
      warrantyMonths: saleItem.warrantyMonths,
      warrantyExpiryDate,
      customerName: sale.customer.name,
      customerPhone: sale.customer.phone,
      customerEmail: sale.customer.email || '',
      issueDescription,
      conditionAssessment,
      decision,
      replacementProduct: replacementProductId || null,
      replacementProductName,
      newImei,
      repairCost: decision === 'Repair' ? cleanRepairCost : 0,
      replacementCost: netWarrantyLoss,
      customerPayable: cleanCustomerPayable,
      transactionType,
      status: initialStatus,
      handledBy: req.user._id,
      handledByName: req.user.name,
      history: [
        {
          status: initialStatus,
          note: `Claim created (${decision}). Net Store Loss: ৳${netWarrantyLoss}`.trim(),
          updatedByName: req.user.name,
        },
      ],
    });

    res.status(201).json(claim);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

// PATCH /api/warranty/claims/:id
router.patch('/claims/:id', async (req, res) => {
  try {
    const claim = await WarrantyClaim.findById(req.params.id);
    if (!claim) return res.status(404).json({ message: 'Warranty claim not found' });

    const {
      conditionAssessment,
      decision,
      replacementProductId,
      newImei,
      repairCost,
      customerPayable,
      status,
      note,
    } = req.body;

    if (conditionAssessment !== undefined) claim.conditionAssessment = conditionAssessment;
    if (newImei !== undefined) claim.newImei = newImei;
    if (repairCost !== undefined) claim.repairCost = Number(repairCost) || 0;
    if (customerPayable !== undefined) claim.customerPayable = Number(customerPayable) || 0;

    if (decision && decision !== claim.decision) {
      claim.decision = decision;
      if (decision === 'Free Replacement') {
        claim.transactionType = 'Free Warranty Replacement';
        claim.customerPayable = 0;
      } else if (decision === 'Paid Replacement') {
        claim.transactionType = 'Paid Warranty Replacement';
      } else if (decision === 'Repair') {
        claim.transactionType = 'Warranty Repair';
        claim.replacementCost = Math.max(0, (claim.repairCost || 0) - (claim.customerPayable || 0));
      } else if (decision === 'Warranty Rejected') {
        claim.transactionType = 'Warranty Rejected';
        claim.replacementCost = 0;
      }

      if (
        (decision === 'Free Replacement' || decision === 'Paid Replacement') &&
        replacementProductId &&
        !claim.replacementProduct
      ) {
        const repProduct = await Product.findById(replacementProductId);
        if (!repProduct || repProduct.stock < 1) {
          return res.status(400).json({ message: 'Replacement product unavailable or out of stock' });
        }
        repProduct.stock -= 1;
        await repProduct.save();
        claim.replacementProduct = repProduct._id;
        claim.replacementProductName = repProduct.name;
        claim.replacementCost =
          decision === 'Free Replacement'
            ? repProduct.buyingPrice
            : Math.max(0, repProduct.buyingPrice - Number(claim.customerPayable || 0));
      }
    }

    if (status) {
      claim.status = status;
    }

    claim.history.push({
      status: claim.status,
      note: note || `Updated to ${claim.status} (${claim.decision})`,
      updatedByName: req.user.name,
    });

    await claim.save();
    res.json(claim);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

module.exports = router;
