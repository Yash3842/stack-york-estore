/**
 * API routes - maps each URL + HTTP method to a controller.
 * Together with the controllers this is the API gateway between the
 * views (frontend) and the model (services + DAOs).
 */
const path = require('path');
const express = require('express');
const multer = require('multer');
const c = require('../controllers');
const { requireAuth, requireAdmin, optionalAuth } = require('../middleware/auth');

// Older uploads were written to disk; new ones go to the database (see services/mediaService.js).
const UPLOAD_DIR = path.join(__dirname, '..', '..', 'uploads');
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 12 * 1024 * 1024, files: 1 },
  fileFilter: (_req, file, cb) => {
    const okType = /^(image\/(png|jpe?g|webp|gif)|video\/(mp4|webm|quicktime))$/.test(file.mimetype);
    cb(okType ? null : Object.assign(new Error('Only photos (PNG, JPG, WebP, GIF) or videos (MP4, WebM, MOV) are allowed'), { statusCode: 400 }), okType);
  },
});

const router = express.Router();

router.get('/status', (_req, res) => res.json({ status: 'ok', service: 'stack-estore-api', time: new Date().toISOString() }));

// Identity
router.post('/auth/register', c.auth.register);
router.post('/auth/login', c.auth.login);
router.post('/auth/google', c.auth.google);
router.get('/config', c.auth.config);
router.post('/auth/verify-email/send', requireAuth, c.auth.sendVerification);
router.post('/auth/verify-email', requireAuth, c.auth.verifyEmail);
router.post('/auth/forgot-password', c.auth.forgotPassword);
router.post('/auth/reset-password', c.auth.resetPassword);
router.post('/auth/logout', requireAuth, c.auth.logout);

// Profile
router.get('/users/me', requireAuth, c.users.me);
router.put('/users/me', requireAuth, c.users.updateMe);
router.get('/users/me/orders', requireAuth, c.users.myOrders);

// Catalog
router.get('/items', c.catalog.list);
router.get('/items/categories', c.catalog.categories);
router.get('/items/brands', c.catalog.brands);
router.get('/items/models', c.catalog.models);
router.get('/items/:id', c.catalog.get);
router.get('/items/:id/reviews', c.catalog.reviews);
router.post('/items/:id/reviews', requireAuth, c.catalog.addReview);

// Wishlist (bonus)
router.get('/wishlist', requireAuth, c.wishlist.get);
router.post('/wishlist/:itemId', requireAuth, c.wishlist.add);
router.delete('/wishlist/:itemId', requireAuth, c.wishlist.remove);

// Shopping cart
router.get('/cart', requireAuth, c.cart.get);
router.post('/cart/items', requireAuth, c.cart.add);
router.post('/cart/merge', requireAuth, c.cart.merge);
router.put('/cart/items/:itemId', requireAuth, c.cart.setQuantity);
router.delete('/cart/items/:itemId', requireAuth, c.cart.remove);
router.delete('/cart', requireAuth, c.cart.clear);

// Ordering
router.post('/orders/checkout', requireAuth, c.orders.checkout);
router.get('/orders/reasons', c.orders.reasons);
router.get('/orders/:id', requireAuth, c.orders.get);
router.post('/orders/:id/cancel', requireAuth, c.orders.cancel);
router.post('/orders/:id/return', requireAuth, c.orders.requestReturn);

// Uploaded photos/videos (review media), served from the database
router.post('/media', requireAuth, upload.single('file'), c.media.upload);
router.get('/media/:id', c.media.get);

// Store helper chatbot (bonus)
router.post('/chat', optionalAuth, c.chat.reply);

// Payment (proxied to the payment gateway)
router.post('/payment/authorize', requireAuth, c.payment.authorize);

// Administration
const admin = express.Router();
admin.use(requireAuth, requireAdmin);
admin.get('/sales', c.admin.sales);
admin.get('/sales/summary', c.admin.summary);
admin.get('/sales/:orderId', c.admin.sale);
admin.post('/sales/:orderId/approve', c.admin.approvePayment);
admin.post('/sales/:orderId/return/approve', c.admin.approveReturn);
admin.get('/items', c.admin.items);
admin.post('/items', c.admin.createItem);
admin.put('/items/:id', c.admin.updateItem);
admin.patch('/items/:id/stock', c.admin.adjustStock);
admin.get('/inventory/history', c.admin.inventoryHistory);
admin.get('/users', c.admin.users);
admin.get('/users/:id', c.admin.user);
admin.put('/users/:id', c.admin.updateUser);
admin.get('/system', (_req, res) => res.json({ status: 'ok', catalogSync: require('../../scripts/seedData').syncReport }));
admin.post('/uploads', upload.single('image'), c.admin.upload);
router.use('/admin', admin);

module.exports = { router, UPLOAD_DIR };
