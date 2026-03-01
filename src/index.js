const config = require('./config');
const logger = require('./utils/logger');
const mongoose = require('mongoose');
const createBot = require('./bot');
const { startScheduler } = require('./services/scheduler');
const Chat = require('./models/Chat');

async function connectDatabase() {
  logger.info('Connecting to MongoDB...');
  await mongoose.connect(config.mongodbUri);
  logger.info('MongoDB connected');
}

async function resetStaleLocks() {
  const result = await Chat.updateMany(
    { summaryInProgress: true },
    { summaryInProgress: false },
  );
  if (result.modifiedCount > 0) {
    logger.info({ count: result.modifiedCount }, 'Reset stale summaryInProgress locks');
  }
}

async function ensureIndexes() {
  const Message = require('./models/Message');
  try {
    await Message.collection.createIndex({ expireAt: 1 }, { expireAfterSeconds: 0 });
  } catch (err) {
    if (err.code === 85) {
      logger.info('Dropping conflicting expireAt index and recreating as TTL');
      await Message.collection.dropIndex('expireAt_1');
      await Message.collection.createIndex({ expireAt: 1 }, { expireAfterSeconds: 0 });
    } else {
      throw err;
    }
  }
  logger.debug('TTL index ensured on Message.expireAt');
}

async function main() {
  try {
    await connectDatabase();
    await resetStaleLocks();
    await ensureIndexes();
    const bot = createBot();

    const shutdown = async (signal) => {
      logger.info({ signal }, 'Shutting down...');
      bot.stop(signal);
      await mongoose.disconnect();
      logger.info('Shutdown complete');
      process.exit(0);
    };

    process.once('SIGINT', () => shutdown('SIGINT'));
    process.once('SIGTERM', () => shutdown('SIGTERM'));

    bot.launch()
      .then(() => logger.info('Bot polling stopped'))
      .catch((err) => logger.error({ err }, 'Bot polling error'));

    logger.info('Bot started (polling mode)');
    startScheduler(bot);
  } catch (err) {
    logger.fatal({ err }, 'Failed to start application');
    process.exit(1);
  }
}

main();
