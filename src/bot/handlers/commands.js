const Chat = require('../../models/Chat');
const Message = require('../../models/Message');
const Summary = require('../../models/Summary');
const config = require('../../config');
const { isResponsible, isChatMember } = require('../middleware/accessControl');
const { linkChannel, unlinkChannel, sendParts } = require('../../services/channel');
const { createSummary } = require('../../services/summary');
const { formatDate, formatTime, dayBounds } = require('../../utils/formatters');
const { parseThreadArgs } = require('../../utils/threadArgs');
const threads = require('../../services/threads');
const logger = require('../../utils/logger');

// `args` are whitespace-separated words; `rest` is the raw text after the
// command word, for commands whose arguments may contain spaces.
function extractCommand(text, botUsername) {
  const mention = `@${botUsername}`;
  if (!text || !text.includes(mention)) return null;

  const after = text.split(mention)[1].trim();
  const parts = after.split(/\s+/);
  const word = parts[0] || '';
  return {
    command: word.toLowerCase(),
    args: parts.slice(1),
    rest: after.slice(word.length).trim(),
  };
}

function reply(ctx, text, opts = {}) {
  return sendParts(
    (part, o) =>
      ctx.reply(part, {
        reply_parameters: { message_id: ctx.message.message_id },
        ...o,
      }),
    text,
    opts,
  );
}

const NOT_RESPONSIBLE_TEXT = 'Эта команда доступна только ответственному пользователю.';

function setupCommandHandlers(bot) {
  bot.on('text', async (ctx, next) => {
    if (ctx.message.chat.type === 'private') return next();

    const parsed = extractCommand(ctx.message.text, ctx.botInfo.username);
    if (!parsed) return next();

    const { command, args, rest } = parsed;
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
          return await handleSetAdmin(ctx, chatId, userId);
        case 'thread':
        case 'тред':
          return await handleThread(ctx, chatId, userId, rest);
        case 'threads':
        case 'треды':
          return await handleThreadList(ctx, chatId);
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
    `• @${u} setadmin — передать роль ответственного (ответ на сообщение)\n\n` +
    'Треды (проекты):\n\n' +
    `• @${u} threads — список тредов\n` +
    `• @${u} thread Название — создать тред\n` +
    `• @${u} thread Название — описание — создать тред с описанием\n` +
    `• @${u} thread rename Старое -> Новое — переименовать\n` +
    `• @${u} thread archive Название — убрать в архив (только ответственный)\n\n` +
    'Можно писать и по-русски: тред, треды, переименовать, архив.';

  await reply(ctx, text);
}

// --- threads ---

const THREAD_ERROR_TEXT = {
  EMPTY_NAME: 'Название треда не может быть пустым.',
  NAME_TOO_LONG: `Название треда должно быть не длиннее ${threads.MAX_NAME_LENGTH} символов.`,
  NOT_FOUND: 'Тред с таким названием не найден. Список тредов: threads',
  DEFAULT_THREAD: `Тред «${threads.DEFAULT_THREAD_NAME}» системный, его нельзя переименовать или убрать в архив.`,
  NAME_TAKEN: 'Тред с таким названием уже есть.',
  NAME_TAKEN_ARCHIVED: 'Тред с таким названием есть в архиве. Создайте его заново командой thread, чтобы восстановить.',
};

function threadUsage(u) {
  return (
    'Как работать с тредами:\n\n' +
    `• @${u} thread Ремонт — создать тред\n` +
    `• @${u} thread Ремонт — ремонт квартиры — с описанием\n` +
    `• @${u} thread rename Ремонт -> Ремонт дачи — переименовать\n` +
    `• @${u} thread archive Ремонт — убрать в архив\n` +
    `• @${u} threads — список тредов`
  );
}

async function handleThread(ctx, chatId, userId, rest) {
  const u = ctx.botInfo.username;
  const parsed = parseThreadArgs(rest);

  if (parsed.action === 'usage' || parsed.error === 'USAGE') {
    return await reply(ctx, threadUsage(u));
  }

  if (parsed.action === 'create') {
    const result = await threads.createThread(chatId, parsed.name, parsed.description, userId);
    if (result.error) return await reply(ctx, THREAD_ERROR_TEXT[result.error]);

    const { name } = result.thread;
    if (result.status === 'exists') return await reply(ctx, `Тред «${name}» уже есть.`);
    if (result.status === 'restored') return await reply(ctx, `Тред «${name}» восстановлен из архива.`);
    return await reply(ctx, `🧵 Тред «${name}» создан.`);
  }

  if (parsed.action === 'rename') {
    const result = await threads.renameThread(chatId, parsed.oldName, parsed.newName, userId);
    if (result.error) return await reply(ctx, THREAD_ERROR_TEXT[result.error]);
    return await reply(ctx, `Тред «${result.oldName}» переименован в «${result.thread.name}».`);
  }

  if (parsed.action === 'archive') {
    if (!(await isResponsible(ctx.telegram, chatId, userId))) {
      return await reply(ctx, NOT_RESPONSIBLE_TEXT);
    }
    const result = await threads.archiveThread(chatId, parsed.name, userId);
    if (result.error) return await reply(ctx, THREAD_ERROR_TEXT[result.error]);
    return await reply(ctx, `Тред «${result.thread.name}» убран в архив.`);
  }

  return await reply(ctx, threadUsage(u));
}

async function handleThreadList(ctx, chatId) {
  const list = await threads.listThreads(chatId);

  const lines = list.map((t) => {
    let line = `• ${t.name}`;
    if (t.isDefault) line += ' (по умолчанию)';
    if (t.description) line += ` — ${t.description}`;
    return line;
  });

  let text = `🧵 Треды:\n\n${lines.join('\n')}`;
  if (list.length === 1) {
    text += `\n\nСоздайте тред под проект: @${ctx.botInfo.username} thread Название`;
  }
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
  const bounds = dayBounds(dateStr);
  if (!bounds) {
    return await reply(ctx, 'Некорректная дата. Формат: YYYY-MM-DD');
  }

  const summaries = await Summary.find({
    chatId,
    createdAt: { $gte: bounds.start, $lt: bounds.end },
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
  if (!(await isResponsible(ctx.telegram, chatId, userId))) {
    return await reply(ctx, NOT_RESPONSIBLE_TEXT);
  }

  const value = /^\d+$/.test(args[0] || '') ? Number(args[0]) : NaN;
  if (!Number.isInteger(value) || value < config.summary.minIntervalMinutes || value > config.summary.maxIntervalMinutes) {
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
  if (!(await isResponsible(ctx.telegram, chatId, userId))) {
    return await reply(ctx, NOT_RESPONSIBLE_TEXT);
  }

  const channelIdStr = args[0];
  if (!channelIdStr) {
    return await reply(
      ctx,
      'Укажите ID канала. Пример: @' + ctx.botInfo.username + ' setchannel -1001234567890\n\n' +
        'Чтобы узнать ID, добавьте бота в канал как администратора, затем перешлите любое сообщение из канала боту @userinfobot.',
    );
  }

  const channelId = /^-?\d+$/.test(channelIdStr) ? Number(channelIdStr) : NaN;
  if (!Number.isSafeInteger(channelId) || channelId === 0) {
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
  if (!(await isResponsible(ctx.telegram, chatId, userId))) {
    return await reply(ctx, NOT_RESPONSIBLE_TEXT);
  }

  const chat = await Chat.findOne({ chatId });
  if (!chat?.channelId) {
    return await reply(ctx, 'Канал не привязан.');
  }

  await unlinkChannel(chatId);
  await reply(ctx, 'Канал отвязан. Итоги будут публиковаться в этот чат.');
}

// --- setadmin ---

async function handleSetAdmin(ctx, chatId, userId) {
  if (!(await isResponsible(ctx.telegram, chatId, userId))) {
    return await reply(ctx, NOT_RESPONSIBLE_TEXT);
  }

  const target = await resolveNewAdmin(ctx, chatId);
  if (!target) {
    return await reply(
      ctx,
      'Укажите нового ответственного: ответьте на его сообщение или упомяните его через @username (он должен писать в этом чате).\n' +
        'Пример: @' + ctx.botInfo.username + ' setadmin @username',
    );
  }

  if (!(await isChatMember(ctx.telegram, chatId, target.id))) {
    return await reply(ctx, 'Этого пользователя нет в чате.');
  }

  await Chat.findOneAndUpdate({ chatId }, { 'settings.responsibleUserId': target.id });
  await reply(ctx, `${target.name} назначен ответственным.`);
  logger.info({ chatId, oldAdmin: userId, newAdmin: target.id }, 'Admin changed');
}

async function resolveNewAdmin(ctx, chatId) {
  const { reply_to_message: replyMsg, entities = [], text } = ctx.message;

  if (replyMsg?.from && !replyMsg.from.is_bot) {
    const { id, first_name, username } = replyMsg.from;
    return { id, name: first_name || username || String(id) };
  }

  const textMention = entities.find((e) => e.type === 'text_mention' && e.user && !e.user.is_bot);
  if (textMention) {
    const { id, first_name, username } = textMention.user;
    return { id, name: first_name || username || String(id) };
  }

  const botMention = `@${ctx.botInfo.username}`.toLowerCase();
  const mention = entities.find(
    (e) => e.type === 'mention' && text.substr(e.offset, e.length).toLowerCase() !== botMention,
  );
  if (mention) {
    const username = text.substr(mention.offset + 1, mention.length - 1);
    const known = await Message.findOne({
      chatId,
      username: new RegExp(`^${username.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i'),
    })
      .sort({ date: -1 })
      .lean();
    if (known) {
      return { id: known.userId, name: known.firstName || known.username };
    }
  }

  return null;
}

module.exports = setupCommandHandlers;
