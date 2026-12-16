/** Entry point: connect the data store, optionally seed it, then start listening. */
const config = require('./config');
const Database = require('./config/db');
const DAOFactory = require('./dao/DAOFactory');
const { createApp } = require('./app');
const { seed, syncCatalogExtras, enforceAccounts } = require('../scripts/seedData');

async function start() {
  if (DAOFactory.store === 'mongo') {
    await Database.getInstance().connect();
    // One-time upgrade: accounts created before email verification existed count as verified.
    const { User } = require('./models');
    const { modifiedCount } = await User.updateMany({ emailVerified: { $exists: false } }, { $set: { emailVerified: true } });
    if (modifiedCount) console.log(`[db] marked ${modifiedCount} existing account(s) as verified`);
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
  let synced = 0;
  try { synced = await syncCatalogExtras(); } catch (err) { console.error('[seed] catalog update failed:', err.message); }
  if (synced) console.log(`[seed] updated options/photos on ${synced} product(s)`);
  try {
    const acc = await enforceAccounts();
    if (acc.removed) console.log(`[accounts] removed ${acc.removed} demo/test account(s)`);
    console.log(config.adminEmail ? `[accounts] admin: ${acc.admins ? 'set' : 'will be set when that email registers'}` : '[accounts] ADMIN_EMAIL is not set - there is no admin account');
  } catch (err) { console.error('[accounts] update failed:', err.message); }

  const app = createApp();
  // Express 5 passes listen errors to this callback (e.g. the port is taken -
  // on macOS, AirPlay Receiver uses port 5000).
  app.listen(config.port, (err) => {
    if (err) {
      console.error(`[api] cannot listen on port ${config.port}: ${err.code || err.message}. Set PORT to a free port.`);
      process.exit(1);
    }
    console.log(`[api] Stack@York e-store running on http://localhost:${config.port}`);
    console.log(`[api] payment mode: ${config.paymentMode}${config.paymentMode === 'http' ? ` (${config.paymentServiceUrl})` : ''}`);
  });
}

start().catch((err) => {
  console.error('[api] failed to start:', err.message);
  process.exit(1);
});
