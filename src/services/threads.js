const Thread = require('../models/Thread');
const logger = require('../utils/logger');

const DEFAULT_THREAD_NAME = 'Общее';
const MAX_NAME_LENGTH = 50;
const MAX_DESCRIPTION_LENGTH = 200;

function cleanName(name) {
  return (name || '').replace(/\s+/g, ' ').trim();
}

// Case-insensitive, whitespace-insensitive, treats ё as е.
function normalizeName(name) {
  return cleanName(name).toLowerCase().replace(/ё/g, 'е');
}

function validateName(name) {
  if (!name) return 'EMPTY_NAME';
  if (name.length > MAX_NAME_LENGTH) return 'NAME_TOO_LONG';
  return null;
}

function isDuplicateKeyError(err) {
  return err?.code === 11000;
}

// Returns the chat's default thread, creating it on first use.
async function ensureDefaultThread(chatId) {
  const existing = await Thread.findOne({ chatId, isDefault: true });
  if (existing) return existing;

  try {
    return await Thread.create({
      chatId,
      name: DEFAULT_THREAD_NAME,
      nameKey: normalizeName(DEFAULT_THREAD_NAME),
      isDefault: true,
    });
  } catch (err) {
    // Another request created it concurrently.
    if (isDuplicateKeyError(err)) {
      const created = await Thread.findOne({ chatId, isDefault: true });
      if (created) return created;
    }
    throw err;
  }
}

async function findThread(chatId, name, { includeArchived = false } = {}) {
  const filter = { chatId, nameKey: normalizeName(name) };
  if (!includeArchived) filter.archived = false;
  return Thread.findOne(filter);
}

async function listThreads(chatId) {
  await ensureDefaultThread(chatId);
  return Thread.find({ chatId, archived: false }).sort({ isDefault: -1, createdAt: 1 }).lean();
}

// Result: { status: 'created' | 'restored' | 'exists', thread } or { error }.
async function createThread(chatId, rawName, rawDescription, userId) {
  const name = cleanName(rawName);
  const description = cleanName(rawDescription).slice(0, MAX_DESCRIPTION_LENGTH);
  const error = validateName(name);
  if (error) return { error };

  await ensureDefaultThread(chatId);

  const existing = await findThread(chatId, name, { includeArchived: true });
  if (existing) {
    if (!existing.archived) return { status: 'exists', thread: existing };

    existing.archived = false;
    existing.archivedAt = null;
    if (description) existing.description = description;
    await existing.save();
    logger.info({ chatId, threadId: existing._id, userId }, 'Thread restored from archive');
    return { status: 'restored', thread: existing };
  }

  try {
    const thread = await Thread.create({
      chatId,
      name,
      nameKey: normalizeName(name),
      description,
      createdBy: userId,
    });
    logger.info({ chatId, threadId: thread._id, userId }, 'Thread created');
    return { status: 'created', thread };
  } catch (err) {
    if (isDuplicateKeyError(err)) {
      const thread = await findThread(chatId, name, { includeArchived: true });
      return { status: 'exists', thread };
    }
    throw err;
  }
}

// Result: { thread, oldName } or { error }.
async function renameThread(chatId, rawOldName, rawNewName, userId) {
  const newName = cleanName(rawNewName);
  const error = validateName(newName);
  if (error) return { error };

  const thread = await findThread(chatId, rawOldName);
  if (!thread) return { error: 'NOT_FOUND' };
  if (thread.isDefault) return { error: 'DEFAULT_THREAD' };

  const newKey = normalizeName(newName);
  if (newKey !== thread.nameKey) {
    const clash = await Thread.findOne({ chatId, nameKey: newKey });
    if (clash) return { error: clash.archived ? 'NAME_TAKEN_ARCHIVED' : 'NAME_TAKEN' };
  }

  const oldName = thread.name;
  thread.name = newName;
  thread.nameKey = newKey;
  try {
    await thread.save();
  } catch (err) {
    if (isDuplicateKeyError(err)) return { error: 'NAME_TAKEN' };
    throw err;
  }

  logger.info({ chatId, threadId: thread._id, userId }, 'Thread renamed');
  return { thread, oldName };
}

// Result: { thread } or { error }.
// When tasks exist, their move to the default thread will happen here.
async function archiveThread(chatId, rawName, userId) {
  const thread = await findThread(chatId, rawName);
  if (!thread) return { error: 'NOT_FOUND' };
  if (thread.isDefault) return { error: 'DEFAULT_THREAD' };

  thread.archived = true;
  thread.archivedAt = new Date();
  await thread.save();

  logger.info({ chatId, threadId: thread._id, userId }, 'Thread archived');
  return { thread };
}

module.exports = {
  DEFAULT_THREAD_NAME,
  MAX_NAME_LENGTH,
  normalizeName,
  ensureDefaultThread,
  findThread,
  listThreads,
  createThread,
  renameThread,
  archiveThread,
};
