/**
 * Writes docs/postman_collection.json - every endpoint with a good and a bad-input request.
 *   node scripts/buildPostman.js
 * Set the adminEmail / adminPassword collection variables to the store's admin account (ADMIN_EMAIL),
 * then run "0. Setup" first: it signs the admin in and registers a fresh customer, storing their tokens.
 */
const fs = require('fs');
const path = require('path');

const json = (o) => JSON.stringify(o, null, 2);
const ADDRESS = { fullName: 'Test User', street: '4700 Keele St', city: 'Toronto', province: 'ON', postalCode: 'M3J 1P3', phone: '416-736-2100' };
const CARD = { cardholderName: 'Test User', number: '4242424242424242', expiryMonth: 12, expiryYear: 2029, cvv: '123' };

function req(name, method, url, { body, token, test, save } = {}) {
  const header = [{ key: 'Content-Type', value: 'application/json' }];
  if (token) header.push({ key: 'Authorization', value: `Bearer {{${token}}}` });
  const exec = [];
  if (test) exec.push(`pm.test("${test.name}", () => pm.expect(pm.response.code).to.eql(${test.status}));`);
  if (save) exec.push(...save);
  return {
    name,
    event: exec.length ? [{ listen: 'test', script: { type: 'text/javascript', exec } }] : undefined,
    request: {
      method,
      header,
      url: { raw: `{{baseUrl}}${url}`, host: ['{{baseUrl}}'], path: url.split('?')[0].split('/').filter(Boolean), query: url.includes('?') ? url.split('?')[1].split('&').map((kv) => { const [key, value] = kv.split('='); return { key, value }; }) : undefined },
      body: body ? { mode: 'raw', raw: json(body), options: { raw: { language: 'json' } } } : undefined,
    },
  };
}

const ok = (status = 200) => ({ name: `status ${status}`, status });
const folder = (name, item) => ({ name, item });

const collection = {
  info: { name: 'Stack@York E-Store API', schema: 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json', description: 'Fill in adminEmail and adminPassword (the store admin), then run 0. Setup first. Good and bad-input cases for every endpoint.' },
  variable: [
    { key: 'baseUrl', value: 'http://localhost:5050/api' },
    { key: 'adminEmail', value: '' },
    { key: 'adminPassword', value: '' },
    { key: 'customerEmail', value: '' },
    { key: 'adminToken', value: '' },
    { key: 'customerToken', value: '' },
    { key: 'itemId', value: '' },
    { key: 'orderId', value: '' },
    { key: 'userId', value: '' },
  ],
  item: [
    folder('0. Setup', [
      req('Status', 'GET', '/status', { test: ok() }),
      req('Login (admin)', 'POST', '/auth/login', { body: { email: '{{adminEmail}}', password: '{{adminPassword}}' }, test: ok(), save: ['pm.collectionVariables.set("adminToken", pm.response.json().token);'] }),
      req('Register customer', 'POST', '/auth/register', { body: { email: 'postman{{$timestamp}}@test.ca', password: 'Passw0rd!', firstName: 'Postman', lastName: 'Customer', phone: '416-736-2100', shippingAddress: ADDRESS, card: CARD }, test: ok(201), save: ['pm.collectionVariables.set("customerToken", pm.response.json().token);', 'pm.collectionVariables.set("customerEmail", pm.response.json().user.email);', 'pm.collectionVariables.set("userId", pm.response.json().user._id);'] }),
    ]),
    folder('1. Identity', [
      req('Register - ok', 'POST', '/auth/register', { body: { email: 'new{{$timestamp}}@test.ca', password: 'Passw0rd!', firstName: 'New', lastName: 'Customer', phone: '416-736-2100', shippingAddress: ADDRESS, card: CARD }, test: ok(201) }),
      req('Register - 7-digit phone (400)', 'POST', '/auth/register', { body: { email: 'p@test.ca', password: 'Passw0rd!', firstName: 'A', lastName: 'B', phone: '555-0100' }, test: ok(400) }),
      req('Forgot password (same reply for any email)', 'POST', '/auth/forgot-password', { body: { email: '{{customerEmail}}' }, test: ok() }),
      req('Reset password - wrong code (400)', 'POST', '/auth/reset-password', { body: { email: '{{customerEmail}}', code: '000000', password: 'Passw0rd!' }, test: ok(400) }),
      req('Register - bad email (400)', 'POST', '/auth/register', { body: { email: 'not-an-email', password: 'Passw0rd!', firstName: 'A', lastName: 'B' }, test: ok(400) }),
      req('Register - weak password (400)', 'POST', '/auth/register', { body: { email: 'x@test.ca', password: '123', firstName: 'A', lastName: 'B' }, test: ok(400) }),
      req('Register - bad card number (400)', 'POST', '/auth/register', { body: { email: 'x@test.ca', password: 'Passw0rd!', firstName: 'A', lastName: 'B', card: { ...CARD, number: '1234567812345678' } }, test: ok(400) }),
      req('Register - duplicate email (409)', 'POST', '/auth/register', { body: { email: '{{customerEmail}}', password: 'Passw0rd!', firstName: 'A', lastName: 'B' }, test: ok(409) }),
      req('Login - wrong password (401)', 'POST', '/auth/login', { body: { email: '{{customerEmail}}', password: 'wrongpass1' }, test: ok(401) }),
      req('Logout', 'POST', '/auth/logout', { token: 'customerToken', test: ok() }),
    ]),
    folder('2. Profile', [
      req('Get my profile', 'GET', '/users/me', { token: 'customerToken', test: ok() }),
      req('Get profile - no token (401)', 'GET', '/users/me', { test: ok(401) }),
      req('Update profile', 'PUT', '/users/me', { token: 'customerToken', body: { firstName: 'Postman', shippingAddress: ADDRESS }, test: ok() }),
      req('Update profile - bad postal code (400)', 'PUT', '/users/me', { token: 'customerToken', body: { shippingAddress: { ...ADDRESS, postalCode: '12345' } }, test: ok(400) }),
      req('Purchase history', 'GET', '/users/me/orders', { token: 'customerToken', test: ok() }),
      req('Wishlist - add', 'POST', '/wishlist/{{itemId}}', { token: 'customerToken' }),
      req('Wishlist - list', 'GET', '/wishlist', { token: 'customerToken', test: ok() }),
    ]),
    folder('3. Catalog', [
      req('List all', 'GET', '/items', { test: ok(), save: ['pm.collectionVariables.set("itemId", pm.response.json().items[0]._id);'] }),
      req('Filter by category', 'GET', '/items?category=Laptops', { test: ok() }),
      req('Filter by brands', 'GET', '/items?brand=Apple,Samsung', { test: ok() }),
      req('Search keyword', 'GET', '/items?q=noise', { test: ok() }),
      req('Sort price high to low', 'GET', '/items?sort=price-desc', { test: ok() }),
      req('Sort name A-Z', 'GET', '/items?sort=name-asc', { test: ok() }),
      req('Price range + in stock', 'GET', '/items?minPrice=100&maxPrice=600&inStock=true', { test: ok() }),
      req('Bad sort value (400)', 'GET', '/items?sort=cheapest', { test: ok(400) }),
      req('min > max price (400)', 'GET', '/items?minPrice=900&maxPrice=10', { test: ok(400) }),
      req('Categories', 'GET', '/items/categories', { test: ok() }),
      req('Brands', 'GET', '/items/brands?category=Audio', { test: ok() }),
      req('Models', 'GET', '/items/models?brand=Apple', { test: ok() }),
      req('Filter by model', 'GET', '/items?model=Air%20M4', { test: ok() }),
      req('Item details', 'GET', '/items/{{itemId}}', { test: ok() }),
      req('Item - bad id (400)', 'GET', '/items/abc', { test: ok(400) }),
      req('Item - not found (404)', 'GET', '/items/aaaaaaaaaaaaaaaaaaaaaaaa', { test: ok(404) }),
      req('Reviews', 'GET', '/items/{{itemId}}/reviews', { test: ok() }),
      req('Add review - rating 7 (400)', 'POST', '/items/{{itemId}}/reviews', { token: 'customerToken', body: { rating: 7 }, test: ok(400) }),
    ]),
    folder('4. Cart', [
      req('Add item', 'POST', '/cart/items', { token: 'customerToken', body: { itemId: '{{itemId}}', quantity: 1 }, test: ok() }),
      req('Add item - quantity 9999 (400)', 'POST', '/cart/items', { token: 'customerToken', body: { itemId: '{{itemId}}', quantity: 9999 }, test: ok(400) }),
      req('Add item - quantity "two" (400)', 'POST', '/cart/items', { token: 'customerToken', body: { itemId: '{{itemId}}', quantity: 'two' }, test: ok(400) }),
      req('Get cart', 'GET', '/cart', { token: 'customerToken', test: ok() }),
      req('Set quantity', 'PUT', '/cart/items/{{itemId}}', { token: 'customerToken', body: { quantity: 2 }, test: ok() }),
      req('Merge guest cart', 'POST', '/cart/merge', { token: 'customerToken', body: { items: [{ itemId: '{{itemId}}', quantity: 1 }] }, test: ok() }),
      req('Remove item', 'DELETE', '/cart/items/{{itemId}}', { token: 'customerToken', test: ok() }),
      req('Get cart - no token (401)', 'GET', '/cart', { test: ok(401) }),
    ]),
    folder('5. Checkout (run 3 times to see the denial)', [
      req('Add item before checkout', 'POST', '/cart/items', { token: 'customerToken', body: { itemId: '{{itemId}}', quantity: 1 }, test: ok() }),
      req('Checkout - saved address + new card', 'POST', '/orders/checkout', { token: 'customerToken', body: { useSavedShipping: true, card: CARD }, save: ['pm.test("201 approved or 402 denied", () => pm.expect([201, 402]).to.include(pm.response.code));', 'if (pm.response.code === 201) pm.collectionVariables.set("orderId", pm.response.json().order._id);', 'if (pm.response.code === 402) { pm.test("denial message", () => pm.expect(pm.response.json().message).to.eql("Credit Card Authorization Failed.")); pm.collectionVariables.set("orderId", pm.response.json().details.orderId); }'] }),
      req('Checkout - empty cart (400)', 'POST', '/orders/checkout', { token: 'customerToken', body: { useSavedShipping: true, card: CARD } }),
      req('Checkout - bad CVV (400)', 'POST', '/orders/checkout', { token: 'customerToken', body: { useSavedShipping: true, card: { ...CARD, cvv: '1' } }, test: ok(400) }),
      req('Get order', 'GET', '/orders/{{orderId}}', { token: 'customerToken', test: ok() }),
      req('Payment service directly', 'POST', '/payment/authorize', { token: 'customerToken', body: { amount: 19.99, ...CARD } }),
    ]),
    folder('6. Admin', [
      req('Sales - as customer (403)', 'GET', '/admin/sales', { token: 'customerToken', test: ok(403) }),
      req('Sales history', 'GET', '/admin/sales', { token: 'adminToken', test: ok() }),
      req('Sales by customer', 'GET', '/admin/sales?customerId={{userId}}', { token: 'adminToken', test: ok() }),
      req('Sales by product', 'GET', '/admin/sales?itemId={{itemId}}', { token: 'adminToken', test: ok() }),
      req('Sales by date', 'GET', '/admin/sales?from=2026-11-01&to=2026-12-31', { token: 'adminToken', test: ok() }),
      req('Failed payments', 'GET', '/admin/sales?status=payment_failed', { token: 'adminToken', test: ok() }),
      req('Sales - bad date (400)', 'GET', '/admin/sales?from=2026-99-99', { token: 'adminToken', test: ok(400) }),
      req('Sales summary', 'GET', '/admin/sales/summary', { token: 'adminToken', test: ok() }),
      req('Order details', 'GET', '/admin/sales/{{orderId}}', { token: 'adminToken', test: ok() }),
      req('Approve a paid order - not allowed (409 or 200 if it was a denied one)', 'POST', '/admin/sales/{{orderId}}/approve', { token: 'adminToken', save: ['pm.test("200 or 409", () => pm.expect([200, 409]).to.include(pm.response.code));'] }),
      req('Inventory list (low stock)', 'GET', '/admin/items?lowStock=true', { token: 'adminToken', test: ok() }),
      req('Add product', 'POST', '/admin/items', { token: 'adminToken', body: { name: 'USB-C Hub', description: '7-in-1 USB-C hub', category: 'Accessories', brand: 'Anker', price: 59.99, quantity: 25 }, test: ok(201) }),
      req('Add product - missing fields (400)', 'POST', '/admin/items', { token: 'adminToken', body: { name: 'X' }, test: ok(400) }),
      req('Update price/quantity', 'PUT', '/admin/items/{{itemId}}', { token: 'adminToken', body: { price: 319.99, quantity: 50 }, test: ok() }),
      req('Add stock +5', 'PATCH', '/admin/items/{{itemId}}/stock', { token: 'adminToken', body: { change: 5, note: 'Delivery' }, test: ok() }),
      req('Remove too much stock (400)', 'PATCH', '/admin/items/{{itemId}}/stock', { token: 'adminToken', body: { change: -100000 }, test: ok(400) }),
      req('Inventory history', 'GET', '/admin/inventory/history', { token: 'adminToken', test: ok() }),
      req('Customers', 'GET', '/admin/users?q=postman', { token: 'adminToken', test: ok() }),
      req('Customer with history', 'GET', '/admin/users/{{userId}}', { token: 'adminToken', test: ok() }),
      req('Update customer', 'PUT', '/admin/users/{{userId}}', { token: 'adminToken', body: { shippingAddress: ADDRESS }, test: ok() }),
      req('Update customer - bad role (400)', 'PUT', '/admin/users/{{userId}}', { token: 'adminToken', body: { role: 'superuser' }, test: ok(400) }),
    ]),
    folder('7. Extras', [
      req('Chatbot - product question', 'POST', '/chat', { body: { message: 'laptops under 1000' }, test: ok() }),
      req('Chatbot - empty (400)', 'POST', '/chat', { body: {}, test: ok(400) }),
    ]),
  ],
};

const out = path.join(__dirname, '..', '..', 'docs', 'postman_collection.json');
fs.writeFileSync(out, `${json(collection)}\n`);
console.log(`Wrote ${out}`);
