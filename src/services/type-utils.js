const TYPE_COLOR_RE = /^#[0-9a-f]{6}$/i;

export function isValidTypeColor(color) {
  return typeof color === 'string' && TYPE_COLOR_RE.test(color);
}

export function normalizeTypeCode(code) {
  return typeof code === 'string' && code.trim() ? code.trim().toLowerCase() : null;
}

export function isUsableTypeRecord(type) {
  return type !== null && typeof type === 'object' && !Array.isArray(type)
    && typeof type.id === 'string' && type.id.trim().length > 0
    && normalizeTypeCode(type.code) !== null
    && typeof type.description === 'string' && type.description.trim().length > 0
    && isValidTypeColor(type.color)
    && (!Object.prototype.hasOwnProperty.call(type, 'archived') || typeof type.archived === 'boolean');
}

export function getUsableActiveTypes(types) {
  if (!Array.isArray(types)) return [];
  const counts = new Map();
  types.forEach(type => {
    if (type !== null && typeof type === 'object' && !Array.isArray(type)
      && typeof type.id === 'string' && type.id.trim().length > 0) {
      counts.set(type.id, (counts.get(type.id) || 0) + 1);
    }
  });
  return types.filter(type => isUsableTypeRecord(type)
    && type.archived !== true
    && counts.get(type.id) === 1);
}

export function findActiveTypeCodeDuplicate(types, code, excludeId) {
  const normalizedCode = normalizeTypeCode(code);
  if (normalizedCode === null || !Array.isArray(types)) return null;
  return types.find(type => type !== null
    && typeof type === 'object' && !Array.isArray(type)
    && type.archived !== true
    && type.id !== excludeId
    && normalizeTypeCode(type.code) === normalizedCode) || null;
}

export function copyTypeRecords(records) {
  if (!Array.isArray(records)) return records;
  return records.map(record => {
    // Clone only records that pass the current type contract. Malformed values
    // are carried through untouched so an unrelated save cannot rewrite them.
    if (isUsableTypeRecord(record)) return { ...record };
    return record;
  });
}
