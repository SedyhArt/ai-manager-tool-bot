const mongoose = require('mongoose');
const config = require('../config');

const messageSchema = new mongoose.Schema({
  chatId: { type: Number, required: true, index: true },
  messageId: { type: Number, required: true },
  userId: { type: Number, required: true },
  username: { type: String, default: '' },
  firstName: { type: String, default: '' },
  lastName: { type: String, default: '' },
  text: { type: String, required: true, maxlength: config.message.maxTextLength },
  replyToMessageId: { type: Number, default: null },
  date: { type: Date, required: true, index: true },
  expireAt: { type: Date, required: true },
});

messageSchema.index({ chatId: 1, date: 1 });
messageSchema.index({ expireAt: 1 }, { expireAfterSeconds: 0 });

messageSchema.pre('validate', function () {
  if (!this.expireAt) {
    this.expireAt = new Date(this.date.getTime() + config.message.ttlDays * 24 * 60 * 60 * 1000);
  }
});

module.exports = mongoose.model('Message', messageSchema);
