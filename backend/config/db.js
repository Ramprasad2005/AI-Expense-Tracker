const mongoose = require('mongoose');

// Cache the Mongoose connection across serverless invocations
const cached = global.__mongooseCache || (global.__mongooseCache = { conn: null, promise: null });

const getMongoUri = () => {
  const raw = process.env.MONGO_URI || process.env.MONGODB_URI || '';
  return raw.trim().replace(/^['"]|['"]$/g, '');
};

const connectDB = async () => {
  const cleanURI = getMongoUri();

  if (process.env.VERCEL && !cleanURI) {
    const err = new Error('Missing MONGO_URI or MONGODB_URI environment variable.');
    err.code = 'DB_NOT_CONFIGURED';
    console.error('[DB ERROR]', err.message);
    throw err;
  }

  const mongoURI = cleanURI || 'mongodb://127.0.0.1:27017/expense-tracker';

  if (cached.conn && mongoose.connection.readyState === 1) {
    return cached.conn;
  }

  if (mongoose.connection.readyState === 0) {
    cached.conn = null;
  }

  if (!cached.promise) {
    cached.promise = mongoose
      .connect(mongoURI, {
        serverSelectionTimeoutMS: 8000,
        socketTimeoutMS: 20000
      })
      .then((conn) => {
        console.log(`MongoDB Connected: ${conn.connection.host}`);
        cached.conn = conn;
        return conn;
      })
      .catch((error) => {
        cached.promise = null;
        cached.conn = null;
        console.error(`Error connecting to MongoDB: ${error.message}`);
        if (!process.env.VERCEL && process.env.NODE_ENV !== 'production') {
          process.exit(1);
        }
        throw error;
      });
  }

  return cached.promise;
};

module.exports = connectDB;
