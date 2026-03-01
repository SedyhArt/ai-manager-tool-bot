const Chat = require('../../models/Chat');
const logger = require('../../utils/logger');

const WELCOME_TEXT =
  'Привет! Я бот-документатор. Буду автоматически подводить итоги обсуждений в этом чате.\n\n' +
  'Доступные команды (через упоминание @):\n' +
  '• help — список команд\n' +
  '• summary — последние итоги\n' +
  '• stats — статистика чата\n\n' +
  'Первые итоги появятся через 2 часа, если будут сообщения.';

function setupEventHandlers(bot) {
  bot.on('new_chat_members', async (ctx) => {
    const botId = ctx.botInfo.id;
    const addedBot = ctx.message.new_chat_members.some((m) => m.id === botId);
    if (!addedBot) return;

    const { chat, from } = ctx.message;

    try {
      await Chat.findOneAndUpdate(
        { chatId: chat.id },
        {
          $setOnInsert: {
            chatId: chat.id,
            chatTitle: chat.title || '',
            'settings.responsibleUserId': from.id,
            lastSummaryTime: new Date(),
          },
          $set: { isActive: true },
        },
        { upsert: true, returnDocument: 'after' },
      );

      await ctx.reply(WELCOME_TEXT);
      logger.info({ chatId: chat.id, chatTitle: chat.title, addedBy: from.id }, 'Bot added to chat');
    } catch (err) {
      logger.error({ err, chatId: chat.id }, 'Failed to handle bot addition');
    }
  });

  bot.on('left_chat_member', async (ctx) => {
    const botId = ctx.botInfo.id;
    if (ctx.message.left_chat_member.id !== botId) return;

    try {
      await Chat.findOneAndUpdate({ chatId: ctx.message.chat.id }, { isActive: false });
      logger.info({ chatId: ctx.message.chat.id }, 'Bot removed from chat');
    } catch (err) {
      logger.error({ err, chatId: ctx.message.chat.id }, 'Failed to handle bot removal');
    }
  });

  bot.on('message', async (ctx, next) => {
    if (ctx.message.chat.type === 'private') {
      await ctx.reply('Я работаю только в групповых чатах. Добавьте меня в группу!');
      return;
    }
    return next();
  });
}

module.exports = setupEventHandlers;
