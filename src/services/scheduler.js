const cron = require('node-cron');
const Chat = require('../models/Chat');
const { createSummary } = require('./summary');
const logger = require('../utils/logger');

function startScheduler(bot) {
  logger.info('Starting summary scheduler (every 10 minutes)');

  cron.schedule('*/10 * * * *', async () => {
    logger.debug('Scheduler tick: checking chats for pending summaries');

    try {
      const chats = await Chat.find({ isActive: true, summaryInProgress: false });

      for (const chat of chats) {
        const intervalMs = chat.settings.intervalMinutes * 60 * 1000;
        const lastTime = chat.lastSummaryTime || chat.createdAt;
        const elapsed = Date.now() - lastTime.getTime();

        if (elapsed < intervalMs) continue;

        const locked = await Chat.findOneAndUpdate(
          { chatId: chat.chatId, summaryInProgress: false },
          { summaryInProgress: true },
          { returnDocument: 'after' },
        );
        if (!locked) continue;

        try {
          await createSummary(bot, locked);
        } catch (err) {
          logger.error({ err, chatId: chat.chatId }, 'Failed to create summary');
          await Chat.findOneAndUpdate(
            { chatId: chat.chatId },
            { summaryInProgress: false },
          );
        }
      }
    } catch (err) {
      logger.error({ err }, 'Scheduler tick failed');
    }
  });
}

module.exports = { startScheduler };
