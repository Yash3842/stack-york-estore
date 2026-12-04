/**
 * A tiny in-process collection used by the in-memory DAOs.
 * Every read and write is deep-copied, so callers can never mutate stored
 * data by accident - the same guarantee a real database gives.
 */
const { newId } = require('../../utils/ids');

class MemoryCollection {
  constructor() {
    this.rows = new Map();
  }

  insert(data) {
    const now = new Date();
    const row = { _id: newId(), ...structuredClone(data), createdAt: data.createdAt || now, updatedAt: now };
    this.rows.set(row._id, row);
    return structuredClone(row);
  }

  get(id) {
    const row = this.rows.get(id);
    return row ? structuredClone(row) : null;
  }

  /** Returns live rows - only for use inside a DAO, never handed out. */
  raw() {
    return [...this.rows.values()];
  }

  all(predicate = () => true) {
    return this.raw().filter(predicate).map((r) => structuredClone(r));
  }

  patch(id, patch) {
    const row = this.rows.get(id);
    if (!row) return null;
    Object.assign(row, structuredClone(patch), { updatedAt: new Date() });
    return structuredClone(row);
  }

  clear() {
    this.rows.clear();
  }
}

module.exports = { MemoryCollection };
