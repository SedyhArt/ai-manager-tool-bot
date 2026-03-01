const logger = require('./logger');

async function retry(fn, { attempts = 3, delayMs = 1000, label = 'operation' } = {}) {
  for (let i = 1; i <= attempts; i++) {
    try {
      return await fn();
    } catch (err) {
      if (i === attempts) {
        logger.error({ err, label, attempt: i }, `${label} failed after ${attempts} attempts`);
        throw err;
      }
      const delay = delayMs * Math.pow(2, i - 1);
      logger.warn({ err, label, attempt: i, nextRetryMs: delay }, `${label} failed, retrying...`);
      await new Promise((r) => setTimeout(r, delay));
    }
  }
}

module.exports = retry;
