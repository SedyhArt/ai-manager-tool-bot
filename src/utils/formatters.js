function formatTime(date) {
  return date.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Moscow' });
}

function formatDate(date) {
  return date.toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'Europe/Moscow' });
}

function formatMessagesForPrompt(messages) {
  const idToIndex = new Map();
  messages.forEach((m, i) => idToIndex.set(m.messageId, i + 1));

  return messages.map((m, i) => {
    const time = formatTime(m.date);
    const name = m.firstName || m.username || 'Unknown';
    const replyRef = m.replyToMessageId && idToIndex.has(m.replyToMessageId)
      ? ` (в ответ на #${idToIndex.get(m.replyToMessageId)})`
      : '';
    return `#${i + 1} [${time}] ${name}${replyRef}: ${m.text}`;
  }).join('\n');
}

function formatShortNotification(periodStart, periodEnd, channelMessageLink) {
  const from = formatTime(periodStart);
  const to = formatTime(periodEnd);
  const date = formatDate(periodEnd);
  let text = `📋 Итоги за ${date}, ${from}–${to}`;
  if (channelMessageLink) {
    text += `\n👉 ${channelMessageLink}`;
  }
  return text;
}

function formatCompactSummary(summaryText, periodStart, periodEnd) {
  const from = formatTime(periodStart);
  const to = formatTime(periodEnd);
  const date = formatDate(periodEnd);

  const lines = summaryText.split('\n').filter((l) => l.trim());
  const compact = lines.slice(0, 15).join('\n');

  let result = `📋 *Итоги за ${date}, ${from}–${to}*\n\n${compact}`;
  if (lines.length > 15) {
    result += '\n\n_(сокращено, полная версия по команде summary)_';
  }
  return result;
}

module.exports = { formatTime, formatDate, formatMessagesForPrompt, formatShortNotification, formatCompactSummary };
