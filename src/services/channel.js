const Chat = require('../models/Chat');
const logger = require('../utils/logger');
const retry = require('../utils/retry');

async function linkChannel(bot, chatId, channelId) {
  const botMember = await bot.telegram.getChatMember(channelId, bot.botInfo.id);

  if (!['administrator', 'creator'].includes(botMember.status)) {
    throw new Error('NOT_ADMIN');
  }

  const channel = await bot.telegram.getChat(channelId);

  await Chat.findOneAndUpdate(
    { chatId },
    { channelId, inviteLink: channel.invite_link || null },
  );

  logger.info({ chatId, channelId }, 'Channel linked');
  return channel;
}

async function unlinkChannel(chatId) {
  await Chat.findOneAndUpdate(
    { chatId },
    { channelId: null, inviteLink: null },
  );

  logger.info({ chatId }, 'Channel unlinked');
}

async function publishToChannel(bot, channelId, text) {
  const maxLen = 4096;
  const parts = [];

  let remaining = text;
  while (remaining.length > 0) {
    if (remaining.length <= maxLen) {
      parts.push(remaining);
      break;
    }
    let cutAt = remaining.lastIndexOf('\n', maxLen);
    if (cutAt <= 0) cutAt = maxLen;
    parts.push(remaining.slice(0, cutAt));
    remaining = remaining.slice(cutAt).trimStart();
  }

  let firstMessageId = null;
  for (const part of parts) {
    const sent = await retry(
      () => bot.telegram.sendMessage(channelId, part, { parse_mode: 'Markdown' }),
      { attempts: 3, delayMs: 1000, label: 'publishToChannel' },
    );
    if (!firstMessageId) firstMessageId = sent.message_id;
  }

  return firstMessageId;
}

async function safeSendMessage(bot, chatId, text, opts = {}) {
  try {
    return await retry(
      () => bot.telegram.sendMessage(chatId, text, opts),
      { attempts: 2, delayMs: 1000, label: `sendMessage(${chatId})` },
    );
  } catch (err) {
    const code = err?.response?.error_code;
    if (code === 403) {
      logger.warn({ chatId, code }, 'Bot blocked or kicked, deactivating chat');
      await Chat.findOneAndUpdate({ chatId }, { isActive: false });
      return null;
    }
    throw err;
  }
}

module.exports = { linkChannel, unlinkChannel, publishToChannel, safeSendMessage };
