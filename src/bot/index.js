const { Telegraf } = require('telegraf');
const config = require('../config');
const logger = require('../utils/logger');
const ensureChat = require('./middleware/ensureChat');
const setupEventHandlers = require('./handlers/events');
const setupCommandHandlers = require('./handlers/commands');
const setupMessageHandler = require('./handlers/messages');

function createBot() {
  const bot = new Telegraf(config.botToken);

  bot.catch((err, ctx) => {
    logger.error({ err, updateType: ctx.updateType }, 'Unhandled bot error');
  });

  setupEventHandlers(bot);
  bot.use(ensureChat);
  setupCommandHandlers(bot);
  setupMessageHandler(bot);

  return bot;
}

module.exports = createBot;
