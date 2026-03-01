const Message = require('../../models/Message');
const config = require('../../config');
const logger = require('../../utils/logger');

function setupMessageHandler(bot) {
  bot.on('text', async (ctx) => {
    const { message } = ctx;

    if (message.chat.type === 'private') return;

    const text = message.text.slice(0, config.message.maxTextLength);

    try {
      await Message.create({
        chatId: message.chat.id,
        messageId: message.message_id,
        userId: message.from.id,
        username: message.from.username || '',
        firstName: message.from.first_name || '',
        lastName: message.from.last_name || '',
        text,
        date: new Date(message.date * 1000),
      });
    } catch (err) {
      logger.error({ err, chatId: message.chat.id, messageId: message.message_id }, 'Failed to save message');
    }
  });
}

module.exports = setupMessageHandler;
