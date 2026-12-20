const express = require('express');
const Sale = require('../models/Sale');
const Product = require('../models/Product');
const PreOrderRequest = require('../models/PreOrderRequest');
const WarrantyClaim = require('../models/WarrantyClaim');
const { protect, requirePermission } = require('../middleware/auth');

const router = express.Router();

router.use(protect);

// GET /api/reports/dashboard
router.get('/dashboard', requirePermission('reports_profit'), async (req, res) => {
  try {
    const now = new Date();
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);
    const sixMonthsAgo = new Date(now.getFullYear(), now.getMonth() - 5, 1);

    const [completedSales, products, preorders, warrantyClaims] = await Promise.all([
      Sale.find({ status: 'completed' }).sort({ createdAt: -1 }),
      Product.find().populate('category', 'name'),
      PreOrderRequest.find({ status: { $in: ['pending', 'acknowledged'] } }).sort({ createdAt: -1 }),
      WarrantyClaim.find().sort({ createdAt: -1 }),
    ]);

    let todaySales = 0;
    let todayProfit = 0;
    let monthlySales = 0;
    let monthlyProfit = 0;
    let totalRevenue = 0;
    let totalGrossProfit = 0;

    const monthlyMap = new Map();
    for (let i = 5; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      const label = d.toLocaleString('en-US', { month: 'short', year: '2-digit' });
      monthlyMap.set(key, { month: label, revenue: 0, profit: 0, orders: 0 });
    }

    const categorySalesMap = new Map();
    const productCatMap = new Map(
      products.map((p) => [p._id.toString(), p.category?.name || 'Uncategorized'])
    );

    for (const sale of completedSales) {
      totalRevenue += sale.grandTotal;
      totalGrossProfit += sale.profit;

      const created = new Date(sale.createdAt);
      if (created >= startOfToday) {
        todaySales += sale.grandTotal;
        todayProfit += sale.profit;
      }
      if (created >= startOfMonth) {
        monthlySales += sale.grandTotal;
        monthlyProfit += sale.profit;
      }

      if (created >= sixMonthsAgo) {
        const key = `${created.getFullYear()}-${String(created.getMonth() + 1).padStart(2, '0')}`;
        if (monthlyMap.has(key)) {
          const entry = monthlyMap.get(key);
          entry.revenue += sale.grandTotal;
          entry.profit += sale.profit;
          entry.orders += 1;
        }
      }

      for (const item of sale.items) {
        const catName = productCatMap.get(item.product.toString()) || 'Accessories';
        categorySalesMap.set(catName, (categorySalesMap.get(catName) || 0) + item.total);
      }
    }

    const totalWarrantyLoss = warrantyClaims.reduce((sum, c) => sum + (c.replacementCost || 0), 0);
    const overallNetProfit = totalGrossProfit - totalWarrantyLoss;

    let totalStockBuyingValue = 0;
    let totalStockSellingValue = 0;
    let totalStockUnits = 0;
    const lowStockProducts = [];
    const recentStockIns = [];
    const activeVoidNotices = [];

    for (const p of products) {
      totalStockBuyingValue += p.stock * p.buyingPrice;
      totalStockSellingValue += p.stock * p.sellingPrice;
      totalStockUnits += p.stock;

      if (p.stock <= p.lowStockThreshold) {
        lowStockProducts.push({
          _id: p._id,
          name: p.name,
          sku: p.sku,
          stock: p.stock,
          lowStockThreshold: p.lowStockThreshold,
          category: p.category?.name || 'General',
        });
      }

      if (p.stockHistory && p.stockHistory.length > 0) {
        p.stockHistory.forEach((h) => {
          recentStockIns.push({
            productId: p._id,
            productName: p.name,
            sku: p.sku,
            quantityAdded: h.quantityAdded,
            buyingPrice: h.buyingPrice,
            addedByName: h.addedByName,
            addedAt: h.addedAt,
            note: h.note,
          });
        });
      }

      if (p.voidHistory && p.voidHistory.length > 0) {
        p.voidHistory.forEach((v) => {
          activeVoidNotices.push({
            productName: p.name,
            sku: p.sku,
            invoiceNumber: v.invoiceNumber,
            quantityRestored: v.quantityRestored,
            voidedByName: v.voidedByName,
            voidedAt: v.voidedAt,
            reason: v.reason,
          });
        });
      }
    }

    recentStockIns.sort((a, b) => new Date(b.addedAt) - new Date(a.addedAt));

    res.json({
      kpis: {
        todaySales,
        todayProfit,
        monthlySales,
        monthlyProfit,
        totalRevenue,
        overallNetProfit,
        totalWarrantyLoss,
        totalStockBuyingValue,
        totalStockSellingValue,
        totalStockUnits,
        totalProducts: products.length,
        lowStockCount: lowStockProducts.length,
        pendingPreOrdersCount: preorders.filter((p) => p.status === 'pending').length,
        followUpCount: preorders.filter((p) => p.status === 'acknowledged' && p.followUpNotified).length,
        openWarrantyClaims: warrantyClaims.filter((c) => c.status !== 'Closed').length,
      },
      monthlyChart: Array.from(monthlyMap.values()),
      categoryChart: Array.from(categorySalesMap.entries()).map(([name, value]) => ({ name, value })),
      notifications: {
        lowStockProducts,
        pendingRequests: preorders.filter((p) => p.status === 'pending'),
        followUpReminders: preorders.filter((p) => p.status === 'acknowledged' && p.followUpNotified),
      },
      recentStockIns: recentStockIns.slice(0, 15),
      activeVoidNotices,
    });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

// GET /api/reports/profit
router.get('/profit', requirePermission('reports_profit'), async (req, res) => {
  try {
    const { startDate, endDate, search } = req.query;
    const query = { status: 'completed' };

    if (startDate || endDate) {
      query.createdAt = {};
      if (startDate) query.createdAt.$gte = new Date(startDate);
      if (endDate) {
        const end = new Date(endDate);
        end.setHours(23, 59, 59, 999);
        query.createdAt.$lte = end;
      }
    }

    const sales = await Sale.find(query).sort({ createdAt: -1 });
    const warrantyQuery = {};
    if (query.createdAt) warrantyQuery.createdAt = query.createdAt;
    const claims = await WarrantyClaim.find(warrantyQuery)
      .populate('originalProduct', 'sku name')
      .sort({ createdAt: -1 });

    let grossRevenue = 0;
    let totalCost = 0;
    let totalDiscount = 0;
    let totalUnits = 0;
    const productBreakdownMap = new Map();

    for (const sale of sales) {
      let saleMatched = false;
      for (const item of sale.items) {
        if (
          search &&
          !item.name.toLowerCase().includes(search.toLowerCase()) &&
          !item.sku.toLowerCase().includes(search.toLowerCase())
        ) {
          continue;
        }
        saleMatched = true;
        const itemCost = item.buyingPrice * item.quantity;
        const itemRev = item.total;
        grossRevenue += itemRev;
        totalCost += itemCost;
        totalUnits += item.quantity;

        const key = item.sku;
        const existing = productBreakdownMap.get(key) || {
          name: item.name,
          sku: item.sku,
          unitsSold: 0,
          revenue: 0,
          cost: 0,
          grossProfit: 0,
          warrantyLoss: 0,
          netProfit: 0,
        };
        existing.unitsSold += item.quantity;
        existing.revenue += itemRev;
        existing.cost += itemCost;
        existing.grossProfit = existing.revenue - existing.cost;
        existing.netProfit = existing.grossProfit - existing.warrantyLoss;
        productBreakdownMap.set(key, existing);
      }
      if (saleMatched && !search) {
        totalDiscount += sale.discountAmount || 0;
      }
    }

    let totalWarrantyLoss = 0;
    const warrantyLossDetails = [];

    for (const c of claims) {
      const sku = c.originalProductSku || c.originalProduct?.sku || '';
      const name = c.originalProductName || c.originalProduct?.name || '';
      if (
        search &&
        !name.toLowerCase().includes(search.toLowerCase()) &&
        !sku.toLowerCase().includes(search.toLowerCase())
      ) {
        continue;
      }

      const netLoss = Number(c.replacementCost) || 0;
      totalWarrantyLoss += netLoss;

      if (netLoss > 0 || c.decision !== 'Pending') {
        warrantyLossDetails.push({
          _id: c._id,
          claimNumber: c.claimNumber,
          invoiceNumber: c.invoiceNumber,
          productName: name,
          sku,
          replacementProductName: c.replacementProductName || '',
          decision: c.decision,
          repairCost: c.repairCost || 0,
          customerPayable: c.customerPayable || 0,
          netLoss,
          createdAt: c.createdAt,
        });
      }

      if (sku && productBreakdownMap.has(sku)) {
        const entry = productBreakdownMap.get(sku);
        entry.warrantyLoss += netLoss;
        entry.netProfit = entry.grossProfit - entry.warrantyLoss;
      } else if (netLoss > 0) {
        const key = sku || `WAR-${c._id}`;
        const existing = productBreakdownMap.get(key) || {
          name,
          sku: sku || 'N/A',
          unitsSold: 0,
          revenue: 0,
          cost: 0,
          grossProfit: 0,
          warrantyLoss: 0,
          netProfit: 0,
        };
        existing.warrantyLoss += netLoss;
        existing.netProfit = existing.grossProfit - existing.warrantyLoss;
        productBreakdownMap.set(key, existing);
      }
    }

    const netRevenue = grossRevenue - totalDiscount;
    const grossProfit = netRevenue - totalCost;
    const netProfit = grossProfit - totalWarrantyLoss;
    const marginPercent = netRevenue > 0 ? ((netProfit / netRevenue) * 100).toFixed(1) : '0.0';

    res.json({
      summary: {
        totalRevenue: netRevenue,
        grossRevenue,
        totalCost,
        totalDiscount,
        grossProfit,
        warrantyLoss: totalWarrantyLoss,
        warrantyClaimCount: warrantyLossDetails.filter((w) => w.netLoss > 0).length,
        netProfit,
        marginPercent,
        totalUnits,
        invoiceCount: sales.length,
      },
      products: Array.from(productBreakdownMap.values()).sort((a, b) => b.netProfit - a.netProfit),
      warrantyClaims: warrantyLossDetails,
    });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

// GET /api/reports/sales
router.get('/sales', requirePermission('reports_profit', 'invoices_view'), async (req, res) => {
  try {
    const { startDate, endDate, search } = req.query;
    const query = { status: 'completed' };

    if (startDate || endDate) {
      query.createdAt = {};
      if (startDate) query.createdAt.$gte = new Date(startDate);
      if (endDate) {
        const end = new Date(endDate);
        end.setHours(23, 59, 59, 999);
        query.createdAt.$lte = end;
      }
    }

    const sales = await Sale.find(query).sort({ createdAt: -1 });
    const dailyMap = new Map();
    const itemsSoldMap = new Map();
    let totalSoldUnits = 0;
    let totalSoldAmount = 0;

    for (const sale of sales) {
      const dateStr = new Date(sale.createdAt).toISOString().split('T')[0];
      let saleAmountForFilter = 0;
      let saleUnitsForFilter = 0;

      for (const item of sale.items) {
        if (
          search &&
          !item.name.toLowerCase().includes(search.toLowerCase()) &&
          !item.sku.toLowerCase().includes(search.toLowerCase())
        ) {
          continue;
        }
        saleUnitsForFilter += item.quantity;
        saleAmountForFilter += item.total;

        const existing = itemsSoldMap.get(item.sku) || {
          name: item.name,
          sku: item.sku,
          quantity: 0,
          revenue: 0,
        };
        existing.quantity += item.quantity;
        existing.revenue += item.total;
        itemsSoldMap.set(item.sku, existing);
      }

      if (saleUnitsForFilter > 0) {
        totalSoldUnits += saleUnitsForFilter;
        const effectiveAmount = search ? saleAmountForFilter : sale.grandTotal;
        totalSoldAmount += effectiveAmount;

        const dayEntry = dailyMap.get(dateStr) || { date: dateStr, units: 0, revenue: 0, invoices: 0 };
        dayEntry.units += saleUnitsForFilter;
        dayEntry.revenue += effectiveAmount;
        dayEntry.invoices += 1;
        dailyMap.set(dateStr, dayEntry);
      }
    }

    res.json({
      totals: {
        totalSoldUnits,
        totalSoldAmount,
        invoiceCount: sales.length,
      },
      daily: Array.from(dailyMap.values()).sort((a, b) => b.date.localeCompare(a.date)),
      products: Array.from(itemsSoldMap.values()).sort((a, b) => b.quantity - a.quantity),
    });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

module.exports = router;
