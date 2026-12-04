/**
 * CLI: npm run seed            -> seeds MongoDB if it is empty
 *      npm run seed -- --reset -> wipes the e-store collections first
 */
const mongoose = require('mongoose');
const Database = require('../src/config/db');
const DAOFactory = require('../src/dao/DAOFactory');
const { seed } = require('./seedData');

(async () => {
  DAOFactory.use('mongo');
  await Database.getInstance().connect();
  if (process.argv.includes('--reset')) {
    for (const name of ['users', 'items', 'carts', 'orders', 'reviews', 'inventorylogs']) {
      await mongoose.connection.db.collection(name).deleteMany({}).catch(() => {});
    }
    console.log('[seed] cleared existing data');
  } else if (await DAOFactory.get('item').count() > 0) {
    console.log('[seed] database already has products - run with --reset to start over');
    await Database.getInstance().disconnect();
    return;
  }
  const summary = await seed();
  console.log(`[seed] done: ${summary.items} products, ${summary.users} users, ${summary.orders} orders, ${summary.reviews} reviews`);
  await Database.getInstance().disconnect();
})().catch(async (err) => {
  console.error('[seed] failed:', err.message);
  await Database.getInstance().disconnect();
  process.exit(1);
});
