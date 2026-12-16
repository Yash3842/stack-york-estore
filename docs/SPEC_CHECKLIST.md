# Project spec checklist

Every requirement in *EECS 4413 team Project Specifications (V1)*, where it lives in the code, and how it was verified.
"Live" = checked on <https://stack-york-estore.onrender.com> on Dec 16, 2026 with an end-to-end script (51/51 checks passed).
"Tests" = `backend/tests/api.test.js` (`npm test`, 51 tests).

## Design and implementation (required)

| Requirement | Where | Verified |
|---|---|---|
| Clear separation of front and back end | `frontend/` (static HTML/CSS/JS views) and `backend/` (REST API only) | Live |
| MVC, business logic separate from presentation | routes → `controllers/` → `services/` (business logic) → DAOs; views in `frontend/` | Code review |
| Web API mediating front and back end (API gateway) | `backend/src/routes/index.js`, documented in `docs/API.md` | Tests, Postman |
| DAO pattern | `backend/src/dao/`: `DAOFactory`, `mongo/*DAO.js`, `memory/` | Tests run on memory DAOs, live on Mongo DAOs |
| Other patterns | Factory (`DAOFactory`, `PaymentGatewayFactory`, `MailerFactory`), Singleton (`config/db.js`), Observer (`events/InventorySubject.js` logs every stock change) | Tests |
| Test cases for the back end | `backend/tests/api.test.js` (51), `docs/postman_collection.json`, curl examples in `docs/API.md` | `npm test` |
| Robustness to user input | `utils/validators.js` on every endpoint, central `errorHandler`, rate and size limits | Tests and live (bad phone, too much stock, bad item) |

## Customers (required, with or without login where the spec says so)

| Requirement | Where | Verified |
|---|---|---|
| Register with name, credit card, shipping address | `register.html`, `authService.register` | Live |
| Sign in / sign out | `login.html`, `/auth/login`, `/auth/logout` | Live |
| Profile page with info and purchase history; can update info | `account.html`, `PUT /users/me`, `GET /users/me/orders` | Live |
| List catalogue items, with images | `index.html` + `catalog.js`; official manufacturer photos (`credits.html`) | Live |
| Filter by category, brand, model | catalog filters, `GET /items?category=&brand=&model=` | Live |
| Search by keyword / type | header search with suggestions, `GET /items?q=` | Live |
| Sort by price (ascending/descending) and name | sort menu: `price-asc`, `price-desc`, `name-asc`, `name-desc` | Live |
| Product details incl. quantity remaining | `product.html` ("In stock - N available") | Live |
| Add to cart; edit/remove; total updates immediately | `cart.html`, `cart.js`, `/cart/*` | Live |
| Continue shopping keeps the cart | cart saved per account (and in the browser for guests) | Live |
| Ordering more than the inventory gives an error | cart and checkout stock checks (409) | Live |
| Inventory decreases on checkout | `orderService.checkout` | Live |
| Not signed in: sign in or create an account (cart kept) | `checkout.html` | UI crawl |
| New account with default billing and shipping | `register.html` | Live |
| Signed in: saved card/address loaded; can use temporary ones | `checkout.html` | Live (temporary card did not overwrite the profile) |
| Payment service that denies every 3rd request | separate `payment-service/` REST service | Live: 201, 201, 402 |
| Denied: "Credit Card Authorization Failed.", try again or quit | checkout dialog | Live (exact text; retry succeeded) |
| Approved: order summary, stock reduced, cart emptied, in purchase history | `order.html?new=1` | Live |

## Administrators (required)

| Requirement | Where | Verified |
|---|---|---|
| Sales history filtered by customer, product, date; order details | `admin.html` → Sales history | Live |
| Customer accounts with info and purchase history; update info | Admin → Customers | Live |
| Change inventory quantity (add / reduce) | Admin → Inventory → Adjust stock | Live |
| Add new items (description, quantity, images) | Admin → Inventory → Add product | Tests |
| Inventory history | Admin → Inventory history | Live |

## Extra features (bonus)

- Payment as a separate REST web service; Factory, Singleton and Observer patterns.
- Cart kept after logging out and back in; several saved accounts with an account switcher.
- Wish list that survives sign-out.
- Reviews with 5-star ratings and photo/video attachments.
- Store helper chatbot: product search, order tracking, returns and cancellations, in English and French.
- Real emails through Brevo: verification codes, password reset, order confirmation, cancellation, return and refund.
- Featured / hot / best-selling / new products; "Almost gone - N left" and "Sold out" badges.
- Passwords hashed with bcrypt; only card brand, last 4 digits and expiry stored; Google sign-in.
- Product options (colour, storage, size) with prices and photos per option; official manufacturer photos with credits.
- Cancel an order before it ships (reason list, automatic refund and restock); return delivered orders within 30 days (RMA, admin refund).
- Admin: sales summary with charts, report printable / saved as PDF, image upload, change product images, approve rejected payments, approve returns.
- Bilingual (English / French Canada) UI, chat, emails and product descriptions.

## Deployment and deliverables

| Item | Status |
|---|---|
| Cloud deployment incl. database at a public address | Render (store + payment service) + MongoDB Atlas: <https://stack-york-estore.onrender.com> |
| Docker so TAs can run it on other machines | `docker compose up --build` → <http://localhost:5050> (store, payment service, MongoDB) |
| Source code on GitHub with TA access | <https://github.com/Yash3842/stack-york-estore> (add the TA as a collaborator) |
| Design report (10-15 pages) | Being written by a team member; `docs/ARCHITECTURE.md`, `docs/API.md` and this checklist are source material |
| Presentation | Register a customer account live; sign in to the admin dashboard with the store's admin account (`ADMIN_EMAIL`) |
