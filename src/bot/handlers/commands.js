const Chat = require('../../models/Chat');
const Message = require('../../models/Message');
const Summary = require('../../models/Summary');
const config = require('../../config');
const { isResponsible } = require('../middleware/accessControl');
const { linkChannel, unlinkChannel } = require('../../services/channel');
const { createSummary } = require('../../services/summary');
const { formatDate, formatTime } = require('../../utils/formatters');
const logger = require('../../utils/logger');

function extractCommand(text, botUsername) {
  const mention = `@${botUsername}`;
  if (!text || !text.includes(mention)) return null;

  const after = text.split(mention)[1].trim();
  const parts = after.split(/\s+/);
  return { command: parts[0]?.toLowerCase() || '', args: parts.slice(1) };
}

function reply(ctx, text, opts = {}) {
  return ctx.reply(text, {
    reply_parameters: { message_id: ctx.message.message_id },
    ...opts,
  });
}

function setupCommandHandlers(bot) {
  bot.on('text', async (ctx, next) => {
    if (ctx.message.chat.type === 'private') return next();

    const parsed = extractCommand(ctx.message.text, ctx.botInfo.username);
    if (!parsed) return next();

    const { command, args } = parsed;
    const chatId = ctx.message.chat.id;
    const userId = ctx.message.from.id;

    try {
      switch (command) {
        case 'help':
          return await handleHelp(ctx);
        case 'summary':
          return await handleSummary(ctx, bot, chatId, userId, args);
        case 'stats':
          return await handleStats(ctx, chatId);
        case 'interval':
          return await handleInterval(ctx, chatId, userId, args);
        case 'setchannel':
          return await handleSetChannel(ctx, bot, chatId, userId, args);
        case 'removechannel':
          return await handleRemoveChannel(ctx, chatId, userId);
        case 'setadmin':
          return await handleSetAdmin(ctx, chatId, userId, args);
        default:
          return await reply(ctx, 'Неизвестная команда. Напишите @' + ctx.botInfo.username + ' help');
      }
    } catch (err) {
      logger.error({ err, chatId, command }, 'Command handler error');
      await reply(ctx, 'Произошла ошибка. Попробуйте позже.');
    }
  });
}

async function handleHelp(ctx) {
  const u = ctx.botInfo.username;
  const text =
    'Доступные команды:\n\n' +
    `• @${u} help — эта справка\n` +
    `• @${u} summary — последние итоги\n` +
    `• @${u} summary now — принудительно создать итоги\n` +
    `• @${u} summary YYYY-MM-DD — итоги за дату\n` +
    `• @${u} summary list — список итогов за 30 дней\n` +
    `• @${u} stats — статистика чата\n` +
    `• @${u} interval N — интервал авто-итогов в минутах (30–1440)\n` +
    `• @${u} setchannel ID — привязать канал-архив\n` +
    `• @${u} removechannel — отвязать канал\n` +
    `• @${u} setadmin — передать роль ответственного (ответ на сообщение)`;

  await reply(ctx, text);
}

// --- summary ---

async function handleSummary(ctx, bot, chatId, userId, args) {
  const subcommand = args[0]?.toLowerCase();

  if (subcommand === 'now') {
    return await handleSummaryNow(ctx, bot, chatId);
  }

  if (subcommand === 'list') {
    return await handleSummaryList(ctx, chatId);
  }

  if (subcommand && /^\d{4}-\d{2}-\d{2}$/.test(subcommand)) {
    return await handleSummaryByDate(ctx, chatId, subcommand);
  }

  return await handleSummaryLatest(ctx, chatId);
}

async function handleSummaryLatest(ctx, chatId) {
  const summary = await Summary.findOne({ chatId }).sort({ createdAt: -1 }).lean();
  if (!summary) {
    return await reply(ctx, 'Итогов пока нет. Они появятся автоматически через некоторое время.');
  }

  const header = `📋 *Итоги за ${formatDate(summary.periodStart)}, ${formatTime(summary.periodStart)}–${formatTime(summary.periodEnd)}*\n(${summary.messageCount} сообщений)\n\n`;
  await reply(ctx, header + summary.text, { parse_mode: 'Markdown' });
}

async function handleSummaryByDate(ctx, chatId, dateStr) {
  const dayStart = new Date(dateStr + 'T00:00:00.000Z');
  const dayEnd = new Date(dateStr + 'T23:59:59.999Z');

  if (isNaN(dayStart.getTime())) {
    return await reply(ctx, 'Некорректная дата. Формат: YYYY-MM-DD');
  }

  const summaries = await Summary.find({
    chatId,
    createdAt: { $gte: dayStart, $lte: dayEnd },
  }).sort({ createdAt: 1 }).lean();

  if (summaries.length === 0) {
    return await reply(ctx, `Итогов за ${dateStr} не найдено.`);
  }

  for (const s of summaries) {
    const header = `📋 *${formatTime(s.periodStart)}–${formatTime(s.periodEnd)}* (${s.messageCount} сообщений)\n\n`;
    await reply(ctx, header + s.text, { parse_mode: 'Markdown' });
  }
}

async function handleSummaryList(ctx, chatId) {
  const since = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
  const summaries = await Summary.find({ chatId, createdAt: { $gte: since } })
    .sort({ createdAt: -1 })
    .select('createdAt periodStart periodEnd messageCount')
    .lean();

  if (summaries.length === 0) {
    return await reply(ctx, 'За последние 30 дней итогов нет.');
  }

  const lines = summaries.map((s) => {
    const date = formatDate(s.createdAt);
    const from = formatTime(s.periodStart);
    const to = formatTime(s.periodEnd);
    return `• ${date}, ${from}–${to} (${s.messageCount} сообщ.)`;
  });

  await reply(ctx, `📋 *Итоги за последние 30 дней:*\n\n${lines.join('\n')}`, { parse_mode: 'Markdown' });
}

async function handleSummaryNow(ctx, bot, chatId) {
  const chat = await Chat.findOne({ chatId });
  if (!chat) {
    return await reply(ctx, 'Чат не зарегистрирован.');
  }

  if (chat.summaryInProgress) {
    return await reply(ctx, 'Итоги уже формируются, подождите.');
  }

  const locked = await Chat.findOneAndUpdate(
    { chatId, summaryInProgress: false },
    { summaryInProgress: true },
    { returnDocument: 'after' },
  );
  if (!locked) {
    return await reply(ctx, 'Итоги уже формируются, подождите.');
  }

  await reply(ctx, 'Формирую итоги...');

  try {
    const result = await createSummary(bot, locked);
    if (!result) {
      await reply(ctx, 'Недостаточно сообщений для создания итогов.');
    }
  } catch (err) {
    logger.error({ err, chatId }, 'Manual summary failed');
    await Chat.findOneAndUpdate({ chatId }, { summaryInProgress: false });
    await reply(ctx, 'Не удалось создать итоги. Попробуйте позже.');
  }
}

// --- stats ---

async function handleStats(ctx, chatId) {
  const chat = await Chat.findOne({ chatId }).lean();
  if (!chat) {
    return await reply(ctx, 'Чат не зарегистрирован.');
  }

  const oneDayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000);

  const [messageCount, summaryCount] = await Promise.all([
    Message.countDocuments({ chatId, date: { $gte: oneDayAgo } }),
    Summary.countDocuments({ chatId }),
  ]);

  const lastSummary = chat.lastSummaryTime
    ? `${formatDate(chat.lastSummaryTime)}, ${formatTime(chat.lastSummaryTime)}`
    : 'нет';

  const channelStatus = chat.channelId ? 'привязан' : 'не привязан';

  const text =
    `📊 *Статистика чата*\n\n` +
    `💬 Сообщений за 24ч: ${messageCount}\n` +
    `📋 Всего итогов: ${summaryCount}\n` +
    `🕐 Последние итоги: ${lastSummary}\n` +
    `⏱ Интервал: ${chat.settings.intervalMinutes} мин\n` +
    `📢 Канал: ${channelStatus}`;

  await reply(ctx, text, { parse_mode: 'Markdown' });
}

// --- interval ---

async function handleInterval(ctx, chatId, userId, args) {
  if (!(await isResponsible(chatId, userId))) {
    return await reply(ctx, 'Эта команда доступна только ответственному пользователю.');
  }

  const value = parseInt(args[0], 10);
  if (!value || value < config.summary.minIntervalMinutes || value > config.summary.maxIntervalMinutes) {
    return await reply(
      ctx,
      `Укажите значение от ${config.summary.minIntervalMinutes} до ${config.summary.maxIntervalMinutes} минут.\n` +
        `Пример: @${ctx.botInfo.username} interval 60`,
    );
  }

  await Chat.findOneAndUpdate({ chatId }, { 'settings.intervalMinutes': value });
  await reply(ctx, `Интервал авто-итогов изменён на ${value} мин.`);
  logger.info({ chatId, interval: value, changedBy: userId }, 'Interval updated');
}

// --- setchannel / removechannel ---

async function handleSetChannel(ctx, bot, chatId, userId, args) {
  if (!(await isResponsible(chatId, userId))) {
    return await reply(ctx, 'Эта команда доступна только ответственному пользователю.');
  }

  const channelIdStr = args[0];
  if (!channelIdStr) {
    return await reply(
      ctx,
      'Укажите ID канала. Пример: @' + ctx.botInfo.username + ' setchannel -1001234567890\n\n' +
        'Чтобы узнать ID, добавьте бота в канал как администратора, затем перешлите любое сообщение из канала боту @userinfobot.',
    );
  }

  const channelId = Number(channelIdStr);
  if (!channelId || !Number.isInteger(channelId)) {
    return await reply(ctx, 'Некорректный ID канала. ID должен быть числом (например, -1001234567890).');
  }

  try {
    const channel = await linkChannel(bot, chatId, channelId);
    let text = `Канал "${channel.title}" успешно привязан. Полные итоги будут публиковаться туда.`;
    if (channel.invite_link) {
      text += `\n\nСсылка для участников: ${channel.invite_link}`;
    }
    await reply(ctx, text);
  } catch (err) {
    if (err.message === 'NOT_ADMIN') {
      return await reply(ctx, 'Бот не является администратором этого канала. Добавьте бота как администратора и попробуйте снова.');
    }
    throw err;
  }
}

async function handleRemoveChannel(ctx, chatId, userId) {
  if (!(await isResponsible(chatId, userId))) {
    return await reply(ctx, 'Эта команда доступна только ответственному пользователю.');
  }

  const chat = await Chat.findOne({ chatId });
  if (!chat?.channelId) {
    return await reply(ctx, 'Канал не привязан.');
  }

  await unlinkChannel(chatId);
  await reply(ctx, 'Канал отвязан. Итоги будут публиковаться в этот чат.');
}

// --- setadmin ---

async function handleSetAdmin(ctx, chatId, userId, args) {
  if (!(await isResponsible(chatId, userId))) {
    return await reply(ctx, 'Эта команда доступна только текущему ответственному.');
  }

  const replyMsg = ctx.message.reply_to_message;
  if (replyMsg && replyMsg.from && !replyMsg.from.is_bot) {
    const newAdminId = replyMsg.from.id;
    const newAdminName = replyMsg.from.first_name || replyMsg.from.username || newAdminId;
    await Chat.findOneAndUpdate({ chatId }, { 'settings.responsibleUserId': newAdminId });
    await reply(ctx, `${newAdminName} назначен ответственным.`);
    logger.info({ chatId, oldAdmin: userId, newAdmin: newAdminId }, 'Admin changed');
    return;
  }

  const mentionEntity = ctx.message.entities?.find((e) => e.type === 'text_mention');
  if (mentionEntity) {
    const newAdminId = mentionEntity.user.id;
    const newAdminName = mentionEntity.user.first_name || newAdminId;
    await Chat.findOneAndUpdate({ chatId }, { 'settings.responsibleUserId': newAdminId });
    await reply(ctx, `${newAdminName} назначен ответственным.`);
    logger.info({ chatId, oldAdmin: userId, newAdmin: newAdminId }, 'Admin changed');
    return;
  }

  await reply(ctx, 'Ответьте на сообщение пользователя, которого хотите назначить ответственным.\nПример: ответьте на его сообщение с текстом @' + ctx.botInfo.username + ' setadmin');
}

module.exports = setupCommandHandlers;
