const rateLimitData = {};

/**
 * A lightweight in-memory rate limiting middleware
 * @param {number} limit - Maximum number of requests allowed in the time window
 * @param {number} windowMs - Time window in milliseconds
 */
const rateLimiter = (limit, windowMs) => {
  return (req, res, next) => {
    // Never rate-limit CORS preflight requests
    if (req.method === 'OPTIONS') {
      return next();
    }

    const forwardedFor = req.headers['x-forwarded-for'];
    const clientIp = typeof forwardedFor === 'string' && forwardedFor.trim()
      ? forwardedFor.split(',')[0].trim()
      : (req.ip || req.socket?.remoteAddress || 'unknown');
    const now = Date.now();

    if (!rateLimitData[clientIp]) {
      rateLimitData[clientIp] = [];
    }

    // Keep only requests made within the current time window
    rateLimitData[clientIp] = rateLimitData[clientIp].filter(timestamp => now - timestamp < windowMs);

    if (rateLimitData[clientIp].length >= limit) {
      return res.status(429).json({
        success: false,
        message: 'Too many requests from this IP. Please try again later.'
      });
    }

    rateLimitData[clientIp].push(now);
    next();
  };
};

module.exports = { rateLimiter };
