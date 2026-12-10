import { isValidTypeColor, normalizeTypeCode } from './type-utils.js';

function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function add(anomalies, code, message, details = {}) {
  anomalies.push({ code, message, ...details });
}

/**
 * Inspects shift type records and canonical shift typeId references without
 * changing either input. Missing `archived` is treated as active.
 */
export function diagnoseTypeData(shiftTypes, shifts) {
  const anomalies = [];
  const types = Array.isArray(shiftTypes) ? shiftTypes : [];
  const typesById = new Map();
  const activeCodes = new Map();

  if (!Array.isArray(shiftTypes)) {
    add(anomalies, 'invalid-types-collection', 'L’elenco delle tipologie non è un array.', { path: 'shiftTypes' });
  }

  types.forEach((type, index) => {
    if (!isRecord(type)) {
      add(anomalies, 'invalid-type-record', 'Il record della tipologia non è un oggetto valido.', {
        path: `shiftTypes[${index}]`, index
      });
      return;
    }

    const validId = typeof type.id === 'string' && type.id.trim().length > 0;
    if (!validId) {
      add(anomalies, 'invalid-type-id', 'L’identificativo della tipologia deve essere una stringa non vuota.', {
        path: `shiftTypes[${index}].id`, index
      });
    } else {
      const positions = typesById.get(type.id) || [];
      positions.push(index);
      typesById.set(type.id, positions);
    }

    const validCode = typeof type.code === 'string' && type.code.trim().length > 0;
    if (!validCode) {
      add(anomalies, 'invalid-type-code', 'La sigla deve essere una stringa non vuota.', {
        path: `shiftTypes[${index}].code`, index, typeId: validId ? type.id : undefined
      });
    }

    if (typeof type.description !== 'string' || type.description.trim().length === 0) {
      add(anomalies, 'invalid-type-description', 'La descrizione deve essere una stringa non vuota.', {
        path: `shiftTypes[${index}].description`, index, typeId: validId ? type.id : undefined
      });
    }

    if (!isValidTypeColor(type.color)) {
      add(anomalies, 'invalid-type-color', 'Il colore deve essere un valore esadecimale #RRGGBB.', {
        path: `shiftTypes[${index}].color`, index, typeId: validId ? type.id : undefined
      });
    }

    if (Object.prototype.hasOwnProperty.call(type, 'archived') && typeof type.archived !== 'boolean') {
      add(anomalies, 'invalid-type-archived', 'Il campo archived deve essere booleano quando presente.', {
        path: `shiftTypes[${index}].archived`, index, typeId: validId ? type.id : undefined
      });
    }

    // Keep the legacy rule: only the literal `true` marks a type archived.
    if (validCode && type.archived !== true) {
      const normalizedCode = normalizeTypeCode(type.code);
      const positions = activeCodes.get(normalizedCode) || [];
      positions.push(index);
      activeCodes.set(normalizedCode, positions);
    }
  });

  for (const [id, positions] of typesById) {
    if (positions.length > 1) {
      add(anomalies, 'duplicate-type-id', `L’identificativo tipologia "${id}" è duplicato.`, {
        typeId: id, indexes: [...positions]
      });
    }
  }

  for (const [code, positions] of activeCodes) {
    if (positions.length > 1) {
      add(anomalies, 'duplicate-active-type-code', `La sigla attiva "${code}" è duplicata ignorando maiuscole e spazi esterni.`, {
        normalizedCode: code, indexes: [...positions]
      });
    }
  }

  if (!isRecord(shifts)) {
    add(anomalies, 'invalid-shifts-map', 'La mappa dei turni non è un oggetto valido.', { path: 'shifts' });
    return anomalies;
  }

  for (const [date, entries] of Object.entries(shifts)) {
    if (!Array.isArray(entries)) continue;
    entries.forEach((entry, index) => {
      if (!isRecord(entry)) return;
      const path = `shifts[${JSON.stringify(date)}][${index}].typeId`;
      if (typeof entry.typeId !== 'string' || entry.typeId.trim().length === 0) {
        add(anomalies, 'invalid-type-reference', 'Il riferimento typeId deve essere una stringa non vuota.', {
          path, date, index, typeId: entry.typeId
        });
        return;
      }

      const matches = typesById.get(entry.typeId) || [];
      if (matches.length === 0) {
        add(anomalies, 'orphan-type-reference', `Il typeId "${entry.typeId}" non corrisponde ad alcuna tipologia.`, {
          path, date, index, typeId: entry.typeId
        });
      } else if (matches.length > 1) {
        add(anomalies, 'ambiguous-type-reference', `Il typeId "${entry.typeId}" corrisponde a più tipologie.`, {
          path, date, index, typeId: entry.typeId, matches: [...matches]
        });
      }
    });
  }

  return anomalies;
}
