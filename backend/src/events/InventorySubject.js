/**
 * Observer pattern for stock changes.
 *
 * Whenever stock changes (sale, restock, admin adjustment, new product) the
 * service calls InventorySubject.notify(event). Every subscribed observer is
 * told about it without the service knowing who is listening:
 *   - InventoryLogObserver  writes the change to the inventory history
 *   - LowStockObserver      flags items that drop to the low-stock threshold
 * New reactions (e.g. emailing a supplier) can be added by subscribing a new
 * observer, with no change to the checkout or admin code.
 */
const config = require('../config');
const DAOFactory = require('../dao/DAOFactory');

class InventorySubject {
  static #observers = [];

  static subscribe(observer) {
    if (typeof observer.update !== 'function') throw new Error('Observer needs an update(event) method');
    InventorySubject.#observers.push(observer);
    return () => { InventorySubject.#observers = InventorySubject.#observers.filter((o) => o !== observer); };
  }

  /** event = { item, change, reason, by?, note? } - item is the item AFTER the change. */
  static async notify(event) {
    const results = await Promise.allSettled(InventorySubject.#observers.map((o) => o.update(event)));
    for (const r of results) if (r.status === 'rejected') console.error('[inventory] observer failed:', r.reason);
  }
}

const InventoryLogObserver = {
  name: 'InventoryLogObserver',
  async update({ item, change, reason, by, note }) {
    await DAOFactory.get('inventoryLog').create({
      itemId: item._id,
      itemName: item.name,
      change,
      quantityAfter: item.quantity,
      reason,
      by: by || 'system',
      note,
    });
  },
};

const LowStockObserver = {
  name: 'LowStockObserver',
  alerts: [],
  async update({ item }) {
    if (item.quantity <= config.lowStockThreshold) {
      const alert = { itemId: item._id, name: item.name, quantity: item.quantity, at: new Date() };
      this.alerts = [alert, ...this.alerts.filter((a) => a.itemId !== item._id)].slice(0, 50);
      if (config.env !== 'test') console.warn(`[inventory] low stock: ${item.name} has ${item.quantity} left`);
    } else {
      this.alerts = this.alerts.filter((a) => a.itemId !== item._id);
    }
  },
};

InventorySubject.subscribe(InventoryLogObserver);
InventorySubject.subscribe(LowStockObserver);

module.exports = { InventorySubject, InventoryLogObserver, LowStockObserver };
