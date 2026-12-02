const mongoose = require('mongoose');

// A thread groups tasks of one project inside a chat ("Ремонт", "Отпуск").
// Threads are created only by users; the bot never creates them on its own,
// except the per-chat default thread that catches everything unassigned.
const threadSchema = new mongoose.Schema(
  {
    chatId: { type: Number, required: true, index: true },
    name: { type: String, required: true },
    // Normalized name used for lookups and uniqueness (see normalizeName).
    nameKey: { type: String, required: true },
    description: { type: String, default: '' },
    isDefault: { type: Boolean, default: false },
    archived: { type: Boolean, default: false },
    archivedAt: { type: Date, default: null },
    createdBy: { type: Number, default: null },
  },
  { timestamps: true },
);

threadSchema.index({ chatId: 1, nameKey: 1 }, { unique: true });
threadSchema.index(
  { chatId: 1, isDefault: 1 },
  { unique: true, partialFilterExpression: { isDefault: true } },
);

module.exports = mongoose.model('Thread', threadSchema);
