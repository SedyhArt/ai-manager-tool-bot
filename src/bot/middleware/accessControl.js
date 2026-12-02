const Chat = require('../../models/Chat');
const logger = require('../../utils/logger');

const ABSENT_STATUSES = ['left', 'kicked'];

async function getMemberStatus(telegram, chatId, userId) {
  try {
    const member = await telegram.getChatMember(chatId, userId);
    return member.status;
  } catch (err) {
    logger.warn({ err, chatId, userId }, 'getChatMember failed');
    return null;
  }
}

// The responsible user always has access. If that user has left the chat
// (or nobody was ever assigned), Telegram chat admins may take over.
async function isResponsible(telegram, chatId, userId) {
  const chat = await Chat.findOne({ chatId }).lean();
  if (!chat) return false;

  const responsibleId = chat.settings.responsibleUserId;
  if (responsibleId === userId) return true;

  let orphaned = responsibleId == null;
  if (!orphaned) {
    const status = await getMemberStatus(telegram, chatId, responsibleId);
    orphaned = ABSENT_STATUSES.includes(status);
  }
  if (!orphaned) return false;

  const status = await getMemberStatus(telegram, chatId, userId);
  return ['creator', 'administrator'].includes(status);
}

async function isChatMember(telegram, chatId, userId) {
  const status = await getMemberStatus(telegram, chatId, userId);
  return status !== null && !ABSENT_STATUSES.includes(status);
}

module.exports = { isResponsible, isChatMember };
