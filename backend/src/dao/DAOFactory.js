/**
 * DAOFactory - Factory + Singleton patterns.
 *
 * Services ask the factory for a DAO by name (e.g. DAOFactory.get('item')).
 * The factory decides which family to build from config.dataStore:
 *   "mongo"  -> MongoItemDAO, MongoUserDAO, ... (production, Docker, Atlas)
 *   "memory" -> MemoryItemDAO, ...                (tests, zero-setup demo)
 * Each DAO is created once and reused. Swapping the data store never touches
 * the services, controllers or views - that is the point of the DAO pattern.
 */
const config = require('../config');

const FAMILIES = {
  mongo: () => ({
    user: require('./mongo/MongoUserDAO'),
    item: require('./mongo/MongoItemDAO'),
    cart: require('./mongo/MongoCartDAO'),
    order: require('./mongo/MongoOrderDAO'),
    review: require('./mongo/MongoReviewDAO'),
    inventoryLog: require('./mongo/MongoInventoryLogDAO'),
    media: require('./mongo/MongoMediaDAO'),
  }),
  memory: () => {
    const m = require('./memory');
    return {
      user: m.MemoryUserDAO,
      item: m.MemoryItemDAO,
      cart: m.MemoryCartDAO,
      order: m.MemoryOrderDAO,
      review: m.MemoryReviewDAO,
      inventoryLog: m.MemoryInventoryLogDAO,
      media: m.MemoryMediaDAO,
    };
  },
};

class DAOFactory {
  static #instances = new Map();
  static #store = null;

  static get store() {
    return DAOFactory.#store || config.dataStore;
  }

  /** Lets tests (or a script) pick the store explicitly. Clears cached DAOs. */
  static use(store) {
    if (!FAMILIES[store]) throw new Error(`Unknown data store "${store}"`);
    DAOFactory.#store = store;
    DAOFactory.#instances.clear();
  }

  static get(name) {
    const store = DAOFactory.store;
    const key = `${store}:${name}`;
    if (!DAOFactory.#instances.has(key)) {
      const family = FAMILIES[store];
      if (!family) throw new Error(`Unknown data store "${store}"`);
      const DAOClass = family()[name];
      if (!DAOClass) throw new Error(`Unknown DAO "${name}"`);
      DAOFactory.#instances.set(key, new DAOClass());
    }
    return DAOFactory.#instances.get(key);
  }
}

module.exports = DAOFactory;
