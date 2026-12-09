const mongoose = require('mongoose');

// Cache the Mongoose connection across serverless invocations
const cached = global.__mongooseCache || (global.__mongooseCache = { conn: null, promise: null, lastError: null });

const cleanEnvUri = (val) => (val ? String(val).trim().replace(/^['"]|['"]$/g, '') : '');

const getCandidateUris = () => {
  const candidates = [];
  const primary = cleanEnvUri(process.env.MONGO_URI);
  const secondary = cleanEnvUri(process.env.MONGODB_URI);
  if (primary) candidates.push(primary);
  if (secondary && secondary !== primary) candidates.push(secondary);
  return candidates;
};

const extractSafeError = (error) => ({
  name: error?.name || 'Error',
  code: error?.code ? String(error.code) : undefined,
  codeName: error?.codeName ? String(error.codeName) : undefined
});

const connectDB = async () => {
  const candidates = getCandidateUris();

  if (process.env.VERCEL && candidates.length === 0) {
    const err = new Error('Missing MONGO_URI or MONGODB_URI environment variable.');
    err.code = 'DB_NOT_CONFIGURED';
    cached.lastError = extractSafeError(err);
    console.error('[DB ERROR]', err.message);
    throw err;
  }

  const uris = candidates.length > 0 ? candidates : ['mongodb://127.0.0.1:27017/expense-tracker'];

  if (cached.conn && mongoose.connection.readyState === 1) {
    return cached.conn;
  }

  if (mongoose.connection.readyState === 0) {
    cached.conn = null;
  }

  if (!cached.promise) {
    cached.promise = (async () => {
      let lastErr;
      for (const mongoURI of uris) {
        try {
          const conn = await mongoose.connect(mongoURI, {
            serverSelectionTimeoutMS: 8000,
            socketTimeoutMS: 20000
          });
          console.log(`MongoDB Connected: ${conn.connection.host}`);
          cached.conn = conn;
          cached.lastError = null;
          return conn;
        } catch (error) {
          lastErr = error;
          cached.conn = null;
          cached.lastError = extractSafeError(error);
          console.error(`Error connecting to MongoDB (${error.name}): ${error.message}`);
        }
      }

      cached.promise = null;
      if (!process.env.VERCEL && process.env.NODE_ENV !== 'production') {
        process.exit(1);
      }
      throw lastErr;
    })();
  }

  return cached.promise;
};

const getLastDbError = () => cached.lastError;

module.exports = connectDB;
module.exports.getLastDbError = getLastDbError;
