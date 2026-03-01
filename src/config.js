require('dotenv').config();

const requiredVars = ['BOT_TOKEN', 'OPEN_ROUTER_KEY', 'MONGODB_URI'];

for (const varName of requiredVars) {
  if (!process.env[varName]) {
    throw new Error(`Missing required environment variable: ${varName}`);
  }
}

module.exports = {
  botToken: process.env.BOT_TOKEN,
  mongodbUri: process.env.MONGODB_URI,
  logLevel: process.env.LOG_LEVEL || 'info',

  llm: {
    apiKey: process.env.OPEN_ROUTER_KEY,
    baseURL: process.env.LLM_BASE_URL || 'https://openrouter.ai/api/v1',
    model: process.env.LLM_MODEL || 'openai/gpt-4o-mini',
  },

  summary: {
    defaultIntervalMinutes: 120,
    minIntervalMinutes: 30,
    maxIntervalMinutes: 1440,
    maxMessagesPerPrompt: 200,
    minMessageLength: 10,
    minMessagesForSummary: 5,
  },

  message: {
    maxTextLength: 2000,
    ttlDays: 60,
  },
};
