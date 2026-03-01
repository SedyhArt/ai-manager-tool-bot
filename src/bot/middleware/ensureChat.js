const Chat = require('../../models/Chat');

async function ensureChat(ctx, next) {
  if (!ctx.message || ctx.message.chat.type === 'private') return next();

  const { chat } = ctx.message;

  await Chat.findOneAndUpdate(
    { chatId: chat.id },
    {
      $setOnInsert: {
        chatId: chat.id,
        lastSummaryTime: new Date(),
      },
      $set: { isActive: true, chatTitle: chat.title || '' },
    },
    { upsert: true },
  );

  return next();
}

module.exports = ensureChat;
