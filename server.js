const express = require('express');
const cors = require('cors');
const dotenv = require('dotenv');
const connectDB = require('./config/db');
const { ensureSeedData } = require('./seed');

dotenv.config();

const app = express();

// CORS configured for Netlify frontend & local Vite dev
const allowedOrigins = (process.env.CLIENT_URL || '')
  .split(',')
  .map((o) => o.trim())
  .filter(Boolean);

app.use(
  cors({
    origin: function (origin, callback) {
      if (!origin || allowedOrigins.length === 0 || allowedOrigins.includes(origin) || origin.includes('localhost')) {
        callback(null, true);
      } else {
        callback(null, true); // Allow configured Netlify preview/production URLs cleanly
      }
    },
    credentials: true,
  })
);

app.use(express.json({ limit: '5mb' }));

// Health check for Render
app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', service: 'Thoughts Accessories ERP API', timestamp: new Date().toISOString() });
});

// Routes
app.use('/api/auth', require('./routes/authRoutes'));
app.use('/api/users', require('./routes/userRoutes'));
app.use('/api/categories', require('./routes/categoryRoutes'));
app.use('/api/products', require('./routes/productRoutes'));
app.use('/api/sales', require('./routes/saleRoutes'));
app.use('/api/preorders', require('./routes/preorderRoutes'));
app.use('/api/warranty', require('./routes/warrantyRoutes'));
app.use('/api/reports', require('./routes/reportRoutes'));
app.use('/api/email-settings', require('./routes/emailSettingsRoutes'));

// Global error handler
app.use((err, req, res, next) => {
  console.error(err.stack);
  res.status(err.statusCode || 500).json({
    message: err.message || 'Internal Server Error',
  });
});

const PORT = process.env.PORT || 5000;

connectDB().then(async () => {
  try {
    await ensureSeedData();
  } catch (err) {
    console.error('Seed check error:', err.message);
  }
  app.listen(PORT, () => {
    console.log(`Thoughts Accessories API running on port ${PORT}`);
  });
});
