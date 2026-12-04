/**
 * Database connection - Singleton pattern.
 * The first call to Database.getInstance() creates the one shared instance;
 * every later call returns that same instance, so the app never opens a
 * second connection pool by accident.
 */
const mongoose = require('mongoose');
const config = require('./index');

class Database {
  static #instance = null;

  static getInstance() {
    if (!Database.#instance) Database.#instance = new Database();
    return Database.#instance;
  }

  constructor() {
    if (Database.#instance) throw new Error('Use Database.getInstance()');
    this.connected = false;
  }

  async connect(uri = config.mongoUri) {
    if (this.connected) return mongoose.connection;
    mongoose.set('strictQuery', true);
    await mongoose.connect(uri, { serverSelectionTimeoutMS: 10000 });
    this.connected = true;
    console.log(`[db] connected to MongoDB (${mongoose.connection.name})`);
    return mongoose.connection;
  }

  async disconnect() {
    if (!this.connected) return;
    await mongoose.disconnect();
    this.connected = false;
  }
}

module.exports = Database;
