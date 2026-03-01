const mongoose = require('mongoose');
const config = require('../config');

const chatSchema = new mongoose.Schema(
  {
    chatId: { type: Number, required: true, unique: true, index: true },
    chatTitle: { type: String, default: '' },
    isActive: { type: Boolean, default: true, index: true },
    channelId: { type: Number, default: null },
    inviteLink: { type: String, default: null },
    settings: {
      intervalMinutes: {
        type: Number,
        default: config.summary.defaultIntervalMinutes,
        min: config.summary.minIntervalMinutes,
        max: config.summary.maxIntervalMinutes,
      },
      responsibleUserId: { type: Number, default: null },
    },
    lastSummaryTime: { type: Date, default: null },
    summaryInProgress: { type: Boolean, default: false },
  },
  { timestamps: true },
);

module.exports = mongoose.model('Chat', chatSchema);
