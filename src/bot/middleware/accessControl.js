const Chat = require('../../models/Chat');

async function isResponsible(chatId, userId) {
  const chat = await Chat.findOne({ chatId });
  if (!chat) return false;
  return chat.settings.responsibleUserId === userId;
}

module.exports = { isResponsible };
