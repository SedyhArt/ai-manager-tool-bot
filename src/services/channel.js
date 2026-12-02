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

const MAX_MESSAGE_LENGTH = 4096;

function splitText(text, maxLen = MAX_MESSAGE_LENGTH) {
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
  return parts;
}

function isParseError(err) {
  return err?.response?.error_code === 400 && /can't parse entities/i.test(err.response.description || '');
}

// Sends text split into Telegram-sized parts. If Telegram rejects the markup
// (LLM output can contain unbalanced * or _), the part is re-sent as plain text.
// `send(text, opts)` performs a single send; returns the list of sent messages.
async function sendParts(send, text, opts = {}, retryOpts = null) {
  const sendOne = async (part) => {
    try {
      return await send(part, opts);
    } catch (err) {
      if (opts.parse_mode && isParseError(err)) {
        logger.warn({ err }, 'Markdown rejected by Telegram, resending as plain text');
        const { parse_mode, ...plain } = opts;
        return await send(part, plain);
      }
      throw err;
    }
  };

  const sent = [];
  for (const part of splitText(text)) {
    sent.push(retryOpts ? await retry(() => sendOne(part), retryOpts) : await sendOne(part));
  }
  return sent;
}

async function publishToChannel(bot, channelId, text) {
  const sent = await sendParts(
    (part, opts) => bot.telegram.sendMessage(channelId, part, opts),
    text,
    { parse_mode: 'Markdown' },
    { attempts: 3, delayMs: 1000, label: 'publishToChannel' },
  );
  return sent[0]?.message_id ?? null;
}

async function safeSendMessage(bot, chatId, text, opts = {}) {
  try {
    const sent = await sendParts(
      (part, o) => bot.telegram.sendMessage(chatId, part, o),
      text,
      opts,
      { attempts: 2, delayMs: 1000, label: `sendMessage(${chatId})` },
    );
    return sent[0] || null;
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

module.exports = { linkChannel, unlinkChannel, publishToChannel, safeSendMessage, sendParts };
