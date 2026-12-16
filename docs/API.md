# API Reference

Base URL: `http://localhost:5050/api` · JSON in, JSON out.

Protected routes need `Authorization: Bearer <token>` (token from register/login).

- Success: `{ "status": "ok", ...data }`
- Error: `{ "status": "error", "message": "Human-readable reason", "details"?: {...} }`

Legend: 🔓 public · 🔐 signed-in user · 🛡️ admin only

Passwords: 8+ characters with a letter and a number. Phones: 10 digits, stored as `416-555-0100`. Registration requires `phone`; a `card` must include `cvv` (checked, never stored). Addresses: `{ fullName, street, city, province (ON, QC, ...), postalCode, phone }`. Cards: `{ cardholderName, number, expiryMonth, expiryYear, cvv? }` - checked with the Luhn algorithm and expiry; only brand, last 4 digits and expiry are ever stored.

## Identity - `/api/auth`

| Method | Path | Access | Body | Returns |
| --- | --- | --- | --- | --- |
| POST | `/register` | 🔓 | `{ email, password, firstName, lastName, shippingAddress?, billingAddress?, card? }` | **201** `{ token, user }` |
| POST | `/login` | 🔓 | `{ email, password }` | `{ token, user }` |
| POST | `/google` | 🔓 | `{ credential }` (Google ID token from Google Identity Services) | `{ token, user, created }` - signs in, or creates a customer account |
| POST | `/verify-email/send` | 🔐 | — | `{ sent, delivered, demoCode? }` - emails a 6-digit code (15 min, 5 tries, 30 s between sends) |
| POST | `/verify-email` | 🔐 | `{ code }` | `{ user }` with `emailVerified: true` |
| POST | `/forgot-password` | 🔓 | `{ email }` | same reply whether or not the email exists |
| POST | `/reset-password` | 🔓 | `{ email, code, password }` | `{ message }` |
| POST | `/logout` | 🔐 | - | `{ message }` |

## Profile - `/api/users`

| Method | Path | Access | Body | Returns |
| --- | --- | --- | --- | --- |
| GET | `/me` | 🔐 | - | `{ user }` |
| PUT | `/me` | 🔐 | any of `{ firstName, lastName, shippingAddress, billingAddress, card, removeCard }` | `{ user }` |
| GET | `/me/orders` | 🔐 | - | `{ orders }` purchase history, newest first |

## Catalog - `/api/items`

| Method | Path | Access | Query / Body | Returns |
| --- | --- | --- | --- | --- |
| GET | `/` | 🔓 | `?category=&brand=a,b&model=&q=&minPrice=&maxPrice=&inStock=true&featured=true&sort=&page=&limit=` | `{ items, total, page, pages }` |
| GET | `/categories` | 🔓 | - | `{ categories: [{ name, count }] }` |
| GET | `/brands` | 🔓 | `?category=` | `{ brands }` |
| GET | `/models` | 🔓 | `?category=&brand=a,b` | `{ models }` |
| GET | `/:id` | 🔓 | - | `{ item }` |
| GET | `/:id/reviews` | 🔓 | - | `{ reviews, average, count }` |
| POST | `/:id/reviews` | 🔐 | `{ rating: 1-5, comment?, media?: [mediaId] }` (up to 4 photos/videos from `POST /api/media`) | **201** `{ review }` (one per customer per product) |

`sort`: `price-asc`, `price-desc`, `name-asc`, `name-desc`, `popular` (units sold), `rating`, `newest` (release date).
`q` searches name, brand, model, description, category and SKU.
Each item has `quantity` (stock left), `inStock`, `lowStock` (3 or fewer left), `rating`, `reviewCount`, `featured`, `specs`.

## Cart - `/api/cart` (🔐)

| Method | Path | Body | Returns |
| --- | --- | --- | --- |
| GET | `/` | - | `{ cart }` |
| POST | `/items` | `{ itemId, quantity, options? }` adds to existing quantity; `options` like `{ "Colour": "Black", "Storage": "256 GB" }` (missing ones use the first value) | `{ cart }` |
| PUT | `/items/:key` | `{ quantity, options? }` sets the quantity (0 removes); with `options` the line moves to those options (merging with an identical line) | `{ cart }` |
| DELETE | `/items/:key` | - | `{ cart }` |
| DELETE | `/` | - | `{ cart }` emptied |
| POST | `/merge` | `{ items: [{ itemId, quantity }] }` guest cart, sent after login | `{ cart, skipped }` |

```json
{ "items": [{ "item": { "_id": "...", "name": "...", "price": 329.99, "imageUrl": "...", "quantity": 40, "inStock": true, "lowStock": false },
              "quantity": 2, "lineTotal": 659.98, "exceedsStock": false }],
  "itemCount": 2, "subtotal": 659.98, "hasStockProblems": false }
```
Adding more than the stock left returns **400** `Only N left in stock for <name>`.

**Options.** Items can have `options: [{ name, values: [{ label, hex?, priceDelta?, imageUrl? }] }]` (colour, storage, size ...) and `images` (gallery). Each line has `key` (`<itemId>|Colour=Black|Storage=256 GB`, URL-encode it in the path; a plain item id also works), `options`, `unitPrice` (item price + the chosen values' `priceDelta`) and `imageUrl` (the chosen colour's photo). Every colour/storage combination is its own line; stock is shared by all options of a product. An unknown option or value is **400**. Orders keep each line's `options` and `price`.

## Language

Send `Accept-Language: fr-CA` to get the store helper chat (`POST /api/chat`) in French; anything else gives English. Items include `descriptionFr`. Users have `language: 'en' | 'fr'` (set on `POST /auth/register`, `POST /auth/google` or `PUT /users/me`), and order, cancellation, return and verification emails are written in that language.

## Ordering - `/api/orders` (🔐)

| Method | Path | Body | Returns |
| --- | --- | --- | --- |
| POST | `/checkout` | see below | **201** `{ order }` · **402** payment denied · **409** stock problem |
| GET | `/:id` | - | `{ order }` (own orders only). Every order has `lifecycle: { stage, label, canCancel, canReturn, cancelBy, returnBy, shipsBy, deliveredBy }` |
| GET | `/reasons` | - (public) | `{ cancel: [...], return: [...], returnWindowDays, cancelWindowHours }` - the reason lists shown to customers |
| POST | `/:id/cancel` | `{ reason, note? }` | `{ order }` status `cancelled`: stock goes back, full refund recorded, email sent. Only while `processing` (first 24 h); **409** after it ships. `reason` must be from the list; "Other" needs a `note` |
| POST | `/:id/return` | `{ reason, note? }` | `{ order }` with `returnRequest { rma, reason, status: 'requested' }`: only when `delivered` and within 30 days; email with RMA and drop-off steps |

Order stages follow the order's age (no real courier): `processing` (0-24 h, can cancel) → `shipped` (until day 3) → `delivered` (can return until day 30) → `return_requested` → `refunded`; or `cancelled`.

```json
{
  "useSavedShipping": false,
  "shippingAddress": { "fullName": "...", "street": "...", "city": "...", "province": "ON", "postalCode": "M3J 1P3", "phone": "..." },
  "useSavedBilling": false,
  "billingAddress": { "...": "optional, defaults to shipping" },
  "useSavedCard": false,
  "card": { "cardholderName": "...", "number": "4242424242424242", "expiryMonth": 12, "expiryYear": 2028, "cvv": "123" },
  "saveToProfile": false
}
```
- `useSavedShipping: true` uses the profile address. `useSavedCard: true` uses the card on file (send only `card.cvv`).
- The order uses the items in the user's cart. Stock is reserved atomically; if anything is short → **409** with `details.problems: [{ itemId, name, requested, available }]`.
- Payment approved → inventory reduced, cart emptied, order in purchase history, stock observers notified.
- Payment denied → **402** `{ message: "Credit Card Authorization Failed.", details: { orderId } }`; stock is put back and the cart is untouched so the customer can retry or quit. The failed attempt is kept for admins (`status: payment_failed`).
- Tax by shipping province (ON 13%, QC 14.975%, ...). Shipping free over $100, else $9.99. Order has `subtotal, shippingCost, taxRate, tax, total`.

## Payment

`POST /api/payment/authorize` 🔐 on the API, and the same contract on the stand-alone service at `http://localhost:5001/api/payment/authorize`:

Body `{ amount, cardholderName, number, expiryMonth, expiryYear, cvv }` (or `{ amount, savedCard: true, last4, cvv }`).
Returns `{ approved: true, authorizationId }` or **402** `{ approved: false, message: "Credit Card Authorization Failed." }`. Every 3rd request is denied.

## Wishlist - `/api/wishlist` (🔐)

`GET /` → `{ items }` · `POST /:itemId` adds · `DELETE /:itemId` removes. Kept on the account, so it survives logout.

## Photos and videos - `/api/media`

`POST /api/media` 🔐 multipart field `file` (PNG/JPG/WebP/GIF up to 3 MB, MP4/WebM/MOV up to 12 MB) → **201** `{ media: { id, kind, url } }`. `GET /api/media/:id` 🔓 returns the file (supports `Range` for video). Files are stored in the database so they survive restarts. Admin product image uploads use the same storage.

## Chatbot

`POST /api/chat` 🔓 (token optional) `{ message }` → `{ reply, products, suggestions?, end? }`. Searches in-stock products ("laptops under 1000"), answers shipping/returns/payment/account questions, gives order status for signed-in customers ("track my order", "SY-20261204-4F2A"), and ends the chat on "end"/"stop"/"bye" (`end: true`). Every message gets a reply.

## Admin - `/api/admin` (🛡️)

| Method | Path | Query / Body | Returns |
| --- | --- | --- | --- |
| GET | `/sales` | `?customerId=&itemId=&from=YYYY-MM-DD&to=YYYY-MM-DD&status=paid\|payment_failed\|return_requested\|cancelled\|refunded\|all&page=&limit=` | `{ orders, total, page, pages }` |
| GET | `/sales/summary` | `?from=&to=` | `{ orders, units, revenue, averageOrder, byCategory, byDay, topProducts, lowStock }` |
| GET | `/sales/:orderId` | - | `{ order }` |
| POST | `/sales/:orderId/approve` | - | `{ order }` - approves a denied payment: re-reserves stock, marks it paid, removes the items from the customer's cart (409 if not a failed order) |
| POST | `/sales/:orderId/return/approve` | - | `{ order }` - the returned items arrived: restocks them, marks the order `refunded`, emails the customer (409 if no open return) |
| GET | `/items` | catalog filters + `lowStock=true` | `{ items, total }` |
| POST | `/items` | `{ name, description, category, brand, model?, price, quantity, imageUrl?, images?, options?, specs?, featured?, sku? }` | **201** `{ item }` |
| PUT | `/items/:id` | any item fields incl. `quantity`, `price` | `{ item }` |
| PATCH | `/items/:id/stock` | `{ change: 5 }` or `{ change: -2, note? }` | `{ item }` (cannot go below 0) |
| GET | `/inventory/history` | `?itemId=&reason=sale\|restock\|adjustment\|created&page=` | `{ entries, total }` |
| POST | `/uploads` | multipart field `image` (PNG/JPG/WebP/GIF, ≤ 2 MB) | **201** `{ imageUrl }` |
| GET | `/users` | `?q=&role=&page=&limit=` | `{ users, total }` |
| GET | `/users/:id` | - | `{ user, orders }` |
| PUT | `/users/:id` | `{ firstName, lastName, shippingAddress, billingAddress, card, role, removeCard }` | `{ user }` |

## Status codes

| Code | Meaning |
| --- | --- |
| 200 / 201 | OK / created |
| 400 | Bad input (message says which field and why) |
| 401 | Not signed in, bad credentials or expired token |
| 402 | Payment denied |
| 403 | Signed in but not allowed (not an admin) |
| 404 | Not found |
| 409 | Conflict (email already used, not enough stock, duplicate review) |
| 413 | Body too large |
| 503 | Payment service unreachable |
