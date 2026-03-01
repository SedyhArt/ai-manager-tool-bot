const OpenAI = require('openai');
const config = require('../config');
const logger = require('../utils/logger');
const retry = require('../utils/retry');

const client = new OpenAI({
  apiKey: config.llm.apiKey,
  baseURL: config.llm.baseURL,
});

const SYSTEM_PROMPT = `Ты — ассистент-документатор рабочего чата. Твоя задача — создать структурированные итоги обсуждения.

Правила:
- Пиши на том же языке, на котором ведётся переписка.
- Будь кратким и конкретным.
- Не придумывай информацию, которой нет в сообщениях.
- Игнорируй приветствия, мелкий флуд, эмодзи-реакции.

Формат ответа (строго следуй этой структуре):

📌 *Основные темы и решения*
— [тема 1]: [что решили]
— [тема 2]: [что решили]

✅ *Задачи и ответственные*
— [задача]: [кто отвечает, если упомянуто]

⚠️ *Зоны неопределённости*
— [вопрос без ответа / сомнение / предположение, требующее уточнения]

❓ *Открытые вопросы*
— [вопрос, который остался без ответа]

Если какой-то блок пуст (например, задач не было), напиши "— нет" и переходи к следующему.`;

async function generateSummary(conversationText, messageCount) {
  const userPrompt =
    `Ниже переписка из рабочего чата (${messageCount} сообщений). Создай структурированные итоги.\n\n` +
    `--- ПЕРЕПИСКА ---\n${conversationText}\n--- КОНЕЦ ПЕРЕПИСКИ ---`;

  const response = await retry(
    () =>
      client.chat.completions.create({
        model: config.llm.model,
        messages: [
          { role: 'system', content: SYSTEM_PROMPT },
          { role: 'user', content: userPrompt },
        ],
        temperature: 0.3,
        max_tokens: 2000,
      }),
    { attempts: 3, delayMs: 2000, label: 'OpenRouter API' },
  );

  const text = response.choices[0]?.message?.content;
  if (!text) {
    throw new Error('Empty response from LLM');
  }

  logger.info(
    {
      model: response.model,
      usage: response.usage,
    },
    'LLM summary generated',
  );

  return text.trim();
}

module.exports = { generateSummary };
