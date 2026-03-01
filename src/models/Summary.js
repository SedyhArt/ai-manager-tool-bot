const mongoose = require('mongoose');

const summarySchema = new mongoose.Schema({
  chatId: { type: Number, required: true, index: true },
  channelId: { type: Number, default: null },
  channelMessageId: { type: Number, default: null },
  text: { type: String, required: true },
  periodStart: { type: Date, required: true },
  periodEnd: { type: Date, required: true },
  messageCount: { type: Number, required: true },
  createdAt: { type: Date, default: Date.now, index: true },
});

summarySchema.index({ chatId: 1, createdAt: -1 });

module.exports = mongoose.model('Summary', summarySchema);
