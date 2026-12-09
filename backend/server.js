require('dotenv').config();
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const morgan = require('morgan');
const mongoose = require('mongoose');
const connectDB = require('./config/db');
const { getLastDbError } = require('./config/db');
const { validateEnv } = require('./config/envCheck');

const app = express();

// Trust Vercel / reverse-proxy headers for accurate client IPs
app.set('trust proxy', 1);

// Validate Environment Variables on Startup
validateEnv();

// Initiate Database Connection (errors handled per-request via ensureDB middleware)
connectDB().catch((err) => {
  console.error('[DB INIT WARN] Initial MongoDB connection deferred:', err.message);
});

// Build allowed CORS origins list
const envOrigins = (process.env.FRONTEND_URL || '')
  .split(',')
  .map((url) => url.trim().replace(/\/$/, ''))
  .filter(Boolean);

const staticAllowedOrigins = new Set([
  ...envOrigins,
  'https://aiexpensetrackerbeta.vercel.app',
  'http://localhost:4200',
  'http://localhost:8080'
]);

const isOriginAllowed = (origin) => {
  if (!origin) return true;
  const cleanOrigin = origin.trim().replace(/\/$/, '');
  if (staticAllowedOrigins.has(cleanOrigin)) return true;
  if (/^https:\/\/aiexpensetrackerbeta(-[a-z0-9-]+)?\.vercel\.app$/i.test(cleanOrigin)) return true;
  if (/^https:\/\/ai-expense-tracker(-[a-z0-9-]+)?\.vercel\.app$/i.test(cleanOrigin)) return true;
  if (/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(cleanOrigin)) return true;
  return false;
};

const corsOptions = {
  origin: (origin, callback) => {
    if (isOriginAllowed(origin)) {
      return callback(null, true);
    }
    console.warn(`[CORS BLOCKED] Origin rejected: ${origin}`);
    return callback(null, false);
  },
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization', 'X-Requested-With'],
  optionsSuccessStatus: 204
};

// Apply CORS and explicit preflight handling BEFORE security/DB/route middleware
app.use(cors(corsOptions));
app.options('*', cors(corsOptions));

// Security Middleware
app.use(helmet({
  crossOriginResourcePolicy: { policy: 'cross-origin' }
}));
app.use(express.json());

// NoSQL Injection Sanitization Middleware
app.use((req, res, next) => {
  const sanitize = (obj) => {
    if (!obj || typeof obj !== 'object') return;
    for (const key of Object.keys(obj)) {
      if (key.startsWith('$') || key.includes('.')) {
        delete obj[key];
      } else if (typeof obj[key] === 'object' && obj[key] !== null) {
        sanitize(obj[key]);
      }
    }
  };
  if (req.body) sanitize(req.body);
  if (req.query) sanitize(req.query);
  if (req.params) sanitize(req.params);
  next();
});

if (process.env.NODE_ENV === 'development') {
  app.use(morgan('dev'));
}

// Basic Routes (no DB dependency required)
app.get('/', (req, res) => {
  res.status(200).json({ status: 'ok', message: 'AI Expense Tracker API is active' });
});

app.get('/api/health', (req, res) => {
  const dbConfigured = !!(process.env.MONGO_URI || process.env.MONGODB_URI);
  const emailConfigured = !!(
    process.env.EMAIL_USER &&
    (process.env.EMAIL_PASS || process.env.EMAIL_PASSWORD)
  );
  const lastDbError = mongoose.connection.readyState === 1 ? null : getLastDbError();
  res.status(200).json({
    status: 'ok',
    message: 'AI Expense Tracker API is running',
    checks: {
      databaseConfigured: dbConfigured,
      databaseConnected: mongoose.connection.readyState === 1,
      databaseError: lastDbError,
      emailConfigured
    }
  });
});

// Ensure MongoDB is connected before handling API routes (serverless cold-start safe)
app.use('/api', async (req, res, next) => {
  if (req.method === 'OPTIONS' || req.path === '/health') {
    return next();
  }
  try {
    await connectDB();
    next();
  } catch (error) {
    console.error('[DB MIDDLEWARE ERROR]', error.message);
    res.status(503).json({
      success: false,
      message: 'Database connection temporarily unavailable. Please try again.'
    });
  }
});

// Routes
const authRoutes = require('./routes/authRoutes');
const incomeRoutes = require('./routes/incomeRoutes');
const expenseRoutes = require('./routes/expenseRoutes');
const budgetRoutes = require('./routes/budgetRoutes');
const notificationRoutes = require('./routes/notificationRoutes');
const reportRoutes = require('./routes/reportRoutes');
const adminRoutes = require('./routes/adminRoutes');
const aiRoutes = require('./routes/aiRoutes');
const searchRoutes = require('./routes/searchRoutes');

app.use('/api/auth', authRoutes);
app.use('/api/income', incomeRoutes);
app.use('/api/expenses', expenseRoutes);
app.use('/api/budgets', budgetRoutes);
app.use('/api/notifications', notificationRoutes);
app.use('/api/reports', reportRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/ai', aiRoutes);
app.use('/api/search', searchRoutes);

// Error handling middleware
app.use((err, req, res, next) => {
  if (process.env.NODE_ENV !== 'production') {
    console.error(err.stack);
  } else {
    console.error(`${err.name}: ${err.message}`);
  }

  const statusCode = err.status || 500;
  const message = (process.env.NODE_ENV === 'production' && statusCode === 500)
    ? 'Internal Server Error'
    : (err.message || 'Internal Server Error');

  res.status(statusCode).json({
    success: false,
    message
  });
});

// Only bind a listening port when executed directly outside Vercel serverless
if (!process.env.VERCEL && require.main === module) {
  const PORT = process.env.PORT || 5000;
  app.listen(PORT, () => {
    console.log(`Server running in ${process.env.NODE_ENV || 'development'} mode on port ${PORT}`);
  });
}

module.exports = app;
