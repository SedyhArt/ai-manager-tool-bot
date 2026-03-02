const Message = require('../../models/Message');
const config = require('../../config');
const logger = require('../../utils/logger');

function extractText(message) {
  if (message.text) {
    return message.text;
  }

  const caption = message.caption || '';
  let prefix = '';

  if (message.photo) {
    prefix = '[фото]';
  } else if (message.video) {
    prefix = '[видео]';
  } else if (message.document) {
    const name = message.document.file_name || 'файл';
    prefix = `[документ: ${name}]`;
  } else if (message.voice) {
    prefix = '[голосовое сообщение]';
  } else if (message.video_note) {
    prefix = '[видеосообщение]';
  } else if (message.sticker) {
    return null;
  } else {
    return null;
  }

  return caption ? `${prefix} ${caption}` : prefix;
}

function getReplyToId(message) {
  return message.reply_to_message?.message_id || null;
}

function setupMessageHandler(bot) {
  bot.on('message', async (ctx) => {
    const { message } = ctx;

    if (message.chat.type === 'private') return;

    const text = extractText(message);
    if (!text) return;

    try {
      await Message.create({
        chatId: message.chat.id,
        messageId: message.message_id,
        userId: message.from.id,
        username: message.from.username || '',
        firstName: message.from.first_name || '',
        lastName: message.from.last_name || '',
        text: text.slice(0, config.message.maxTextLength),
        replyToMessageId: getReplyToId(message),
        date: new Date(message.date * 1000),
      });
    } catch (err) {
      logger.error({ err, chatId: message.chat.id, messageId: message.message_id }, 'Failed to save message');
    }
  });
}

module.exports = setupMessageHandler;
