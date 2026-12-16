/**
 * Mongoose schemas - the shape of the data only, no business logic.
 * Ids are 24-character hex strings (same shape as ObjectIds) so the
 * Mongo and in-memory DAOs hand identical objects to the services.
 */
const mongoose = require('mongoose');
const { newId } = require('../utils/ids');

const { Schema } = mongoose;
const idField = { type: String, default: newId };
const opts = { timestamps: true, versionKey: false };

const AddressSchema = new Schema({
  fullName: String,
  street: String,
  unit: String,
  city: String,
  province: String,
  postalCode: String,
  phone: String,
  country: { type: String, default: 'Canada' },
}, { _id: false });

/** Only a masked card is ever stored: brand + last 4 digits + expiry. */
const SavedCardSchema = new Schema({
  cardholderName: String,
  brand: String,
  last4: String,
  expiryMonth: Number,
  expiryYear: Number,
}, { _id: false });

const UserSchema = new Schema({
  _id: idField,
  email: { type: String, required: true, unique: true, lowercase: true, trim: true },
  passwordHash: { type: String, required: true },
  firstName: { type: String, required: true },
  lastName: { type: String, required: true },
  role: { type: String, enum: ['customer', 'admin'], default: 'customer' },
  googleId: { type: String, index: true, sparse: true },
  phone: String,
  language: { type: String, enum: ['en', 'fr'], default: 'en' },
  emailVerified: { type: Boolean, default: false },
  wishlist: [String],
  // One-time codes (hashed) for email verification and password reset. Never returned by the API.
  codes: { type: Schema.Types.Mixed, default: {} },
  shippingAddress: AddressSchema,
  billingAddress: AddressSchema,
  card: SavedCardSchema,
}, opts);

const ItemSchema = new Schema({
  _id: idField,
  sku: { type: String, required: true, unique: true },
  name: { type: String, required: true },
  description: { type: String, required: true },
  descriptionFr: { type: String, default: '' },
  category: { type: String, required: true, index: true },
  brand: { type: String, required: true, index: true },
  model: String,
  price: { type: Number, required: true, min: 0 },
  quantity: { type: Number, required: true, min: 0 },
  imageUrl: String,
  // Extra photos for the product page gallery (imageUrl is the main one).
  images: [String],
  // Choices such as Colour / Storage / Size - see utils/options.js.
  options: [{
    _id: false,
    name: String,
    values: [{ _id: false, label: String, hex: String, priceDelta: Number, imageUrl: String }],
  }],
  specs: { type: Map, of: String },
  featured: { type: Boolean, default: false },
  salesCount: { type: Number, default: 0 },
  // When the product came out - used by the "Newest" sort.
  releaseDate: Date,
  baseSales: { type: Number, default: 0 },
}, opts);
ItemSchema.index({ name: 'text', description: 'text', brand: 'text', model: 'text', category: 'text' });

const CartSchema = new Schema({
  _id: idField,
  userId: { type: String, required: true, unique: true },
  items: [{ _id: false, itemId: String, quantity: Number, options: { type: Schema.Types.Mixed, default: {} } }],
}, opts);

const OrderLineSchema = new Schema({
  itemId: String,
  name: String,
  brand: String,
  category: String,
  imageUrl: String,
  price: Number,
  options: { type: Schema.Types.Mixed, default: {} },
  quantity: Number,
  lineTotal: Number,
}, { _id: false });

const OrderSchema = new Schema({
  _id: idField,
  orderNumber: { type: String, required: true, unique: true },
  userId: { type: String, required: true, index: true },
  customer: { name: String, email: String },
  items: [OrderLineSchema],
  subtotal: Number,
  taxRate: Number,
  tax: Number,
  shippingCost: Number,
  total: Number,
  shippingAddress: AddressSchema,
  billingAddress: AddressSchema,
  payment: { brand: String, last4: String, authorizationId: String, message: String },
  status: { type: String, enum: ['paid', 'payment_failed', 'cancelled', 'refunded'], default: 'paid', index: true },
  cancellation: { reason: String, note: String, at: Date, by: String, refund: Number },
  returnRequest: { rma: String, reason: String, note: String, status: { type: String, enum: ['requested', 'refunded'] }, requestedAt: Date, refundedAt: Date, approvedBy: String, refund: Number },
}, opts);

/** Uploaded photos and videos (review media, product images). Stored in the database, not on disk. */
const MediaSchema = new Schema({
  _id: idField,
  kind: { type: String, enum: ['image', 'video'], required: true },
  mime: { type: String, required: true },
  size: Number,
  data: { type: Buffer, required: true },
  ownerId: { type: String, index: true },
}, opts);

const ReviewSchema = new Schema({
  _id: idField,
  itemId: { type: String, required: true, index: true },
  userId: { type: String, required: true },
  userName: String,
  rating: { type: Number, min: 1, max: 5, required: true },
  comment: String,
  media: [{ _id: false, id: String, kind: String, url: String }],
}, opts);
ReviewSchema.index({ itemId: 1, userId: 1 }, { unique: true });

/** One row per stock change - this is the admin's "inventory history". */
const InventoryLogSchema = new Schema({
  _id: idField,
  itemId: { type: String, index: true },
  itemName: String,
  change: Number,
  quantityAfter: Number,
  reason: { type: String, enum: ['created', 'sale', 'restock', 'adjustment', 'cancellation', 'return'] },
  note: String,
  by: String,
}, opts);

module.exports = {
  User: mongoose.models.User || mongoose.model('User', UserSchema),
  Item: mongoose.models.Item || mongoose.model('Item', ItemSchema),
  Cart: mongoose.models.Cart || mongoose.model('Cart', CartSchema),
  Order: mongoose.models.Order || mongoose.model('Order', OrderSchema),
  Review: mongoose.models.Review || mongoose.model('Review', ReviewSchema),
  Media: mongoose.models.Media || mongoose.model('Media', MediaSchema),
  InventoryLog: mongoose.models.InventoryLog || mongoose.model('InventoryLog', InventoryLogSchema),
};
