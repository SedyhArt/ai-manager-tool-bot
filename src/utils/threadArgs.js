const RENAME_WORDS = ['rename', 'переименовать'];
const ARCHIVE_WORDS = ['archive', 'архив', 'архивировать'];

// "Старое -> Новое", also → and =>
const RENAME_SEPARATOR = /\s*(?:->|→|=>)\s*/;
// "Название — описание": em/en dash or a hyphen surrounded by spaces
const DESCRIPTION_SEPARATOR = /\s+(?:—|–|--?)\s+/;

// Parses the text after `@bot thread` into an action.
//   ""                          -> { action: 'usage' }
//   "rename Old -> New"         -> { action: 'rename', oldName, newName }
//   "archive Name"              -> { action: 'archive', name }
//   "Name — description"        -> { action: 'create', name, description }
// Malformed rename/archive returns { action, error: 'USAGE' }.
function parseThreadArgs(rest) {
  const text = (rest || '').trim();
  if (!text) return { action: 'usage' };

  const [first] = text.split(/\s+/);
  const keyword = first.toLowerCase();
  const tail = text.slice(first.length).trim();

  if (RENAME_WORDS.includes(keyword)) {
    const parts = tail.split(RENAME_SEPARATOR);
    if (parts.length !== 2 || !parts[0].trim() || !parts[1].trim()) {
      return { action: 'rename', error: 'USAGE' };
    }
    return { action: 'rename', oldName: parts[0].trim(), newName: parts[1].trim() };
  }

  if (ARCHIVE_WORDS.includes(keyword)) {
    if (!tail) return { action: 'archive', error: 'USAGE' };
    return { action: 'archive', name: tail };
  }

  const match = DESCRIPTION_SEPARATOR.exec(text);
  if (!match) return { action: 'create', name: text, description: '' };
  return {
    action: 'create',
    name: text.slice(0, match.index).trim(),
    description: text.slice(match.index + match[0].length).trim(),
  };
}

module.exports = { parseThreadArgs };
