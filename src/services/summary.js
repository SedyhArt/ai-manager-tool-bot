const Chat = require('../models/Chat');
const Message = require('../models/Message');
const Summary = require('../models/Summary');
const config = require('../config');
const logger = require('../utils/logger');
const { publishToChannel, safeSendMessage } = require('./channel');
const { generateSummary } = require('./openai');
const { formatMessagesForPrompt, formatShortNotification, formatCompactSummary } = require('../utils/formatters');

async function createSummary(bot, chat) {
  const { chatId } = chat;
  const now = new Date();
  const since = chat.lastSummaryTime || new Date(now.getTime() - chat.settings.intervalMinutes * 60 * 1000);

  const messages = await Message.find({
    chatId,
    date: { $gt: since, $lte: now },
    $expr: { $gte: [{ $strLenCP: '$text' }, config.summary.minMessageLength] },
  })
    .sort({ date: -1 })
    .limit(config.summary.maxMessagesPerPrompt)
    .lean();

  if (messages.length < config.summary.minMessagesForSummary) {
    logger.debug({ chatId, messageCount: messages.length }, 'Not enough messages for summary, skipping');
    await Chat.findOneAndUpdate({ chatId }, { lastSummaryTime: now, summaryInProgress: false });
    return null;
  }

  messages.reverse();

  const conversationText = formatMessagesForPrompt(messages);
  const summaryText = await generateSummary(conversationText, messages.length);

  let channelMessageId = null;
  let publishedToChannel = false;

  if (chat.channelId) {
    try {
      channelMessageId = await publishToChannel(bot, chat.channelId, summaryText);
      publishedToChannel = true;
    } catch (err) {
      logger.error({ err, chatId, channelId: chat.channelId }, 'Failed to publish to channel, falling back to chat');
      if (err?.response?.error_code === 403) {
        await Chat.findOneAndUpdate({ chatId }, { channelId: null, inviteLink: null });
        logger.warn({ chatId }, 'Channel access lost, channel unlinked');
      }
    }
  }

  const summary = await Summary.create({
    chatId,
    channelId: publishedToChannel ? chat.channelId : null,
    channelMessageId,
    text: summaryText,
    periodStart: since,
    periodEnd: now,
    messageCount: messages.length,
  });

  if (publishedToChannel) {
    const notification = formatShortNotification(since, now, null);
    await safeSendMessage(bot, chatId, notification);
  } else {
    const compact = formatCompactSummary(summaryText, since, now);
    await safeSendMessage(bot, chatId, compact, { parse_mode: 'Markdown' });
  }

  await Chat.findOneAndUpdate(
    { chatId },
    { lastSummaryTime: now, summaryInProgress: false },
  );

  logger.info({ chatId, summaryId: summary._id, messageCount: messages.length }, 'Summary created');
  return summary;
}

module.exports = { createSummary };
