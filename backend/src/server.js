/** Entry point: connect the data store, optionally seed it, then start listening. */
const config = require('./config');
const Database = require('./config/db');
const DAOFactory = require('./dao/DAOFactory');
const { createApp } = require('./app');
const { seed } = require('../scripts/seedData');

async function start() {
  if (DAOFactory.store === 'mongo') {
    await Database.getInstance().connect();
  } else {
    console.log('[db] using the in-memory data store (data resets on restart)');
  }

  if (config.seedOnStart || DAOFactory.store === 'memory') {
    const count = await DAOFactory.get('item').count();
    if (count === 0) {
      const summary = await seed();
      console.log(`[seed] loaded ${summary.items} products, ${summary.users} users, ${summary.orders} orders`);
    }
  }

  const app = createApp();
  app.listen(config.port, () => {
    console.log(`[api] Stack@York e-store running on http://localhost:${config.port}`);
    console.log(`[api] payment mode: ${config.paymentMode}${config.paymentMode === 'http' ? ` (${config.paymentServiceUrl})` : ''}`);
  });
}

start().catch((err) => {
  console.error('[api] failed to start:', err.message);
  process.exit(1);
});
