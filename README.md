# Stack@York - Electronics E-Store

EECS 4413 (Fall 2026) team project.

**Live site:** <https://stack-york-estore.onrender.com> (free hosting: the first visit after 15 idle minutes takes about a minute to wake up) An online electronics store where customers browse, filter, search and sort products, keep a cart, check out and see their purchase history, and where administrators manage sales history, inventory and customer accounts.

**Stack:** Node.js + Express (REST API, MVC + DAO) · MongoDB (Mongoose) · HTML/CSS/vanilla JavaScript · separate payment REST service · Docker

```
Browser (views)  ──HTTP/JSON──>  API gateway (routes + controllers)
                                    │
                                 services  (business logic: catalog, cart, ordering, identity, admin)
                                    │                    └──HTTP──> payment-service (deny every 3rd request)
                                 DAOFactory ──> Mongo DAOs ──> MongoDB
                                            └─> Memory DAOs (tests / zero-setup demo)
```


### English / Français
The whole store is bilingual (Canada): the **FR / EN** button in the header (or the English | Français links in the footer) switches every page, the store helper chat, money and date formats (fr-CA), product descriptions and API messages. A signed-in customer's choice is saved on their account, so order and verification emails arrive in the same language. Translations live in `frontend/js/i18n-fr.js` (UI) and `backend/scripts/products-fr.js` (product descriptions); `frontend/js/i18n.js` applies them.

## Run it

### Option 0 - VS Code (one click)

Open the folder in VS Code, go to **Run and Debug** (Cmd/Ctrl+Shift+D), choose **Run Stack@York** and press play. It installs dependencies, starts the payment service and the API, and opens <http://localhost:5050>. Requires Node.js 20+.

### Option 1 - Docker (whole app, one command)

```bash
docker compose up --build
```

Open <http://localhost:5050>. This starts MongoDB, the payment service and the API (which also serves the website), and loads the product catalogue on first start. Put `ADMIN_EMAIL=you@example.com` in a `.env` file next to `docker-compose.yml` to choose the admin account.

### Option 2 - Node.js, no database needed (fastest demo)

```bash
cd payment-service && npm install && npm start          # terminal 1 (port 5001)
cd backend && npm install && DATA_STORE=memory npm start # terminal 2 (port 5050)
```

Open <http://localhost:5050>. Data lives in memory and resets when the server restarts. On Windows PowerShell use `$env:DATA_STORE="memory"; npm start`.

### Option 3 - Node.js with MongoDB (local or Atlas)

```bash
cd backend
cp .env.example .env      # set MONGODB_URI (Atlas or mongodb://localhost:27017/estore) and JWT_SECRET
npm install
npm run seed              # product catalogue (use -- --reset to start over)
npm start
```

Start the payment service as in option 2, or set `PAYMENT_MODE=local` in `.env` to run the same payment rule inside the API.

### Accounts

There are no shared demo logins. Shoppers create their own account on the **Register** page (anyone can browse and use the cart; checking out requires signing in).

The store has exactly **one administrator**: the account whose email is set in the `ADMIN_EMAIL` setting (on Render, in `docker-compose.yml` via a `.env` file next to it, or in `backend/.env`). Register with that email once and it becomes the admin; every other account is a customer. Admins land on the admin dashboard after signing in.

Test card: `4242 4242 4242 4242`, any future expiry, any 3-digit CVV. **Every 3rd payment request is denied** and shows "Credit Card Authorization Failed." with *Try again* and *Cancel*.

## Tests

```bash
cd backend && npm test
```

53 automated API tests (Node's built-in test runner + supertest) cover every required use case and bad-input cases: registration/login validation, catalog filter/search/sort, cart stock limits, product options (price, separate lines, shared stock, bad values), cart kept across logout, checkout (inventory reduced, cart emptied, history updated), every-3rd payment denial with rollback, concurrent over-ordering (409), admin authorisation, sales filters, inventory changes and history, customer updates. They run on the in-memory DAOs so they need no database.

To run the same tests against a real MongoDB (wipes the `estore_test` database first):

```bash
cd backend && npm run test:mongo                       # uses mongodb://localhost:27017/estore_test
TEST_MONGODB_URI="mongodb+srv://.../estore_test" npm run test:mongo   # or an Atlas test database
```

A Postman collection with good and bad-input requests for every endpoint is in [`docs/postman_collection.json`](docs/postman_collection.json).

## Features

**Customers** - register with shipping address and card (CVV checked, never stored) · sign in/out with email or **Continue with Google** · catalog with official product photos from each brand's website or newsroom (credited under each photo and on the Photo credits page) and photo galleries · product options (colour, storage, memory, size) with prices that follow the choice · shop by brand · search suggestions (popular searches and live matches) · browse all / by category / by brand / by model · search suggestions · filter by price and stock · sort by price (both ways), name (A-Z, Z-A), best selling, top rated, newest · product details with stock left · cart with +/- quantity, remove, live totals, continue shopping · checkout with saved or temporary address/card · inventory checks (cannot order more than stock) · payment processing with retry · order summary · profile editing · purchase history.

**Administrators** - sales history filtered by customer, product, date and status, with order details · sales summary with revenue by category and by day, top products, low stock, print/save as PDF · inventory: add products (with main image and gallery uploads, options such as colour and storage), edit price/quantity/details, +/- stock · inventory history (every stock change, who and why) · customer accounts: search, view with purchase history, update info and card.

**Extras (bonus)** - switch between signed-in accounts and add another account · show/hide password · edit colour/storage right in the cart · photo and video reviews · "New" badges and release dates · store-helper chat with order tracking, quick replies and end-chat · email verification and password reset with 6-digit codes · order confirmation emails · wishlist kept after logout · payment as a separate REST web service · admins can approve a declined payment · Singleton, Factory and Observer patterns in addition to MVC + DAO · switchable data store · cart kept after logout and guest cart merged on login · reviews and 5-star ratings · "almost gone" low-stock badges · featured/hot products · store-helper chatbot · encrypted passwords (bcrypt) and masked cards · responsive layout.

## Project layout

```
backend/
  src/
    config/        index.js (env settings), db.js (Database Singleton)
    models/        Mongoose schemas
    dao/           DAOFactory.js, mongo/*DAO.js, memory/ (same interface), queryHelpers.js
    services/      authService, userService, catalogService, cartService, orderService, adminService, chatService
                   payment/PaymentGatewayFactory.js
    events/        InventorySubject.js (Observer)
    controllers/   one controller per area - HTTP in, JSON out
    routes/        URL -> controller map (API gateway)
    middleware/    JWT auth, admin check, central error handler
    utils/         validators, AppError, tax, ids
  scripts/         seed.js, seedData.js, products.js, generateImages.js
  tests/           api.test.js
payment-service/   stand-alone mock payment gateway
frontend/          index (catalog), product, cart, checkout, login, register, account, order, admin
docs/              API.md, ARCHITECTURE.md, postman_collection.json
docker-compose.yml
```

See [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) for the design write-up (layers, patterns, data model) and [`docs/API.md`](docs/API.md) for every endpoint.

## Deploying to the cloud (Render + MongoDB Atlas, free tiers)

1. **MongoDB Atlas:** create a free M0 cluster, a database user, and allow network access from anywhere (`0.0.0.0/0` - Render's free plan has no fixed IP). Copy the connection string and add the database name: `mongodb+srv://<user>:<password>@<cluster>.mongodb.net/estore`.
2. **Render:** New -> **Blueprint** -> pick this repository. `render.yaml` creates both services (`stack-york-payment` and `stack-york-estore`) and generates `JWT_SECRET`. Paste the Atlas string when it asks for `MONGODB_URI`.
3. Open `https://stack-york-estore.onrender.com`. The first start seeds the sample data.

Free services sleep after 15 minutes idle; the first request after that takes about a minute. If Render gives the payment service a different URL, update `PAYMENT_SERVICE_URL` on the store service.
