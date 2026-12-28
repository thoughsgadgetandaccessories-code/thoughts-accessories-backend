const mongoose = require('mongoose');
const dotenv = require('dotenv');
const User = require('./models/User');
const Category = require('./models/Category');
const Product = require('./models/Product');

dotenv.config();

async function ensureSeedData() {
  const userCount = await User.countDocuments();
  if (userCount > 0) return;

  console.log('Seeding initial Thoughts Accessories data...');

  const adminUser = await User.create({
    name: 'Thoughts Admin',
    email: 'admin@thoughts.com',
    password: 'admin123',
    phone: '01700000001',
    role: 'admin',
    isActive: true,
    discountLimitType: 'percentage',
    discountLimit: 100,
    permissions: User.getDefaultPermissions('admin'),
  });

  await User.create({
    name: 'Rahim Seller',
    email: 'seller@thoughts.com',
    password: 'seller123',
    phone: '01700000002',
    role: 'seller',
    isActive: true,
    discountLimitType: 'flat',
    discountLimit: 500,
    permissions: User.getDefaultPermissions('seller'),
  });

  const categories = await Category.insertMany([
    { name: 'Chargers & Cables', description: 'Fast chargers, GaN adapters, and braided USB-C/Lightning cables' },
    { name: 'Earbuds & Audio', description: 'TWS earbuds, neckbands, and wired earphones' },
    { name: 'Cases & Covers', description: 'Silicone, MagSafe, and rugged protective cases' },
    { name: 'Power Banks', description: '10000mAh and 20000mAh fast charging power banks' },
    { name: 'Screen Protectors', description: 'Tempered glass and matte privacy protectors' },
  ]);

  const catMap = Object.fromEntries(categories.map((c) => [c.name, c._id]));

  const sampleProducts = [
    {
      name: 'Anker 20W USB-C Fast Charger',
      sku: 'TA-CHG-001',
      category: catMap['Chargers & Cables'],
      brand: 'Anker',
      buyingPrice: 950,
      sellingPrice: 1350,
      stock: 18,
      lowStockThreshold: 5,
      defaultWarrantyMonths: 12,
    },
    {
      name: 'Baseus 100W Braided Type-C Cable (1.5m)',
      sku: 'TA-CBL-002',
      category: catMap['Chargers & Cables'],
      brand: 'Baseus',
      buyingPrice: 380,
      sellingPrice: 650,
      stock: 25,
      lowStockThreshold: 8,
      defaultWarrantyMonths: 6,
    },
    {
      name: 'Soundcore R50i TWS Earbuds',
      sku: 'TA-AUD-003',
      category: catMap['Earbuds & Audio'],
      brand: 'Soundcore',
      buyingPrice: 1450,
      sellingPrice: 2150,
      stock: 4,
      lowStockThreshold: 5,
      defaultWarrantyMonths: 12,
    },
    {
      name: 'Apple MagSafe Clear Case (iPhone 15 Pro)',
      sku: 'TA-CAS-004',
      category: catMap['Cases & Covers'],
      brand: 'Thoughts Select',
      buyingPrice: 420,
      sellingPrice: 850,
      stock: 14,
      lowStockThreshold: 4,
      defaultWarrantyMonths: 0,
    },
    {
      name: 'Xiaomi 20000mAh 18W Power Bank 3',
      sku: 'TA-PWB-005',
      category: catMap['Power Banks'],
      brand: 'Xiaomi',
      buyingPrice: 1650,
      sellingPrice: 2300,
      stock: 3,
      lowStockThreshold: 5,
      defaultWarrantyMonths: 6,
    },
    {
      name: 'Spigen EZ Fit Tempered Glass (2-Pack)',
      sku: 'TA-SCR-006',
      category: catMap['Screen Protectors'],
      brand: 'Spigen',
      buyingPrice: 550,
      sellingPrice: 950,
      stock: 20,
      lowStockThreshold: 6,
      defaultWarrantyMonths: 0,
    },
  ];

  for (const item of sampleProducts) {
    await Product.create({
      ...item,
      stockHistory: [
        {
          quantityAdded: item.stock,
          buyingPrice: item.buyingPrice,
          sellingPrice: item.sellingPrice,
          note: 'Initial store inventory',
          addedBy: adminUser._id,
          addedByName: adminUser.name,
        },
      ],
    });
  }

  console.log('Seed data created successfully.');
}

if (require.main === module) {
  (async () => {
    try {
      await mongoose.connect(process.env.MONGODB_URI);
      await ensureSeedData();
      process.exit(0);
    } catch (err) {
      console.error(err);
      process.exit(1);
    }
  })();
}

module.exports = { ensureSeedData };
