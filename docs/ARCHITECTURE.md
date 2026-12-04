# Architecture and Design

Material for the project report: how the system is split up, which design patterns are used (with file names), the data model and the main flows.

## 1. Tiers

| Tier | What | Where |
| --- | --- | --- |
| Presentation (View) | Static HTML pages + vanilla JS that only talk to the REST API | `frontend/` |
| API gateway (Controller) | Express routes map URL + method to a controller; controllers turn HTTP into service calls and results into JSON | `backend/src/routes`, `backend/src/controllers` |
| Business logic (Model) | One service per component: identity, catalog, cart, ordering, admin, chat | `backend/src/services` |
| Data access | DAOs - the only code that touches the database | `backend/src/dao` |
| Data | MongoDB (Docker, local or Atlas) | `backend/src/models` (schemas) |
| Payment | Separate REST web service | `payment-service/` |

The front end and back end are fully separate: the browser never sees the database, and every page works only through the JSON API (`frontend/js/api.js`). The backend can also serve the static files so the app runs from one URL, but the frontend can be hosted elsewhere by changing `frontend/js/config.js`.

```mermaid
flowchart LR
  subgraph Browser
    V[HTML views + JS]
  end
  V -- JSON over HTTP --> R[Routes]
  R --> C[Controllers]
  C --> S[Services]
  S --> F[DAOFactory]
  F --> MD[Mongo DAOs] --> DB[(MongoDB)]
  F -.tests/demo.-> MM[Memory DAOs]
  S --> PG[PaymentGatewayFactory] -- REST --> PS[payment-service]
  S --> O[InventorySubject] --> L[InventoryLogObserver]
  O --> W[LowStockObserver]
```

### Suggested components from the spec, and where they are

| Spec component | Implementation |
| --- | --- |
| A. Data Access | `dao/DAOFactory.js`, `dao/mongo/*`, `dao/memory/*` - configurable via `DATA_STORE` |
| B. Catalog | `services/catalogService.js`, `GET /api/items...` |
| C. Ordering | `services/orderService.js`, `POST /api/orders/checkout` |
| D. Identity management | `services/authService.js`, `middleware/auth.js`, `/api/auth/*` |
| E. Shopping cart | `services/cartService.js`, `/api/cart/*` (state kept per user in the DB) |
| F. Controller / API gateway | `routes/index.js` + `controllers/index.js` |
| G-K. Views | `index.html` (catalog), `cart.html`, `checkout.html`, `login.html` / `register.html`, `admin.html`, plus `product.html`, `account.html`, `order.html` |

## 2. Design patterns

| Pattern | Where | Why |
| --- | --- | --- |
| **MVC** | Views in `frontend/`, controllers in `backend/src/controllers`, model = services + DAOs | Presentation and business logic are completely separate; the API is the only link. |
| **DAO** | `backend/src/dao/mongo/Mongo*DAO.js` and `backend/src/dao/memory/index.js` | Services call methods like `itemDAO.decrementStock(id, qty)` and never see Mongoose. Both families have the same interface, so the store can be swapped. |
| **Factory** | `dao/DAOFactory.js` | Builds the right DAO family (`mongo` or `memory`) from configuration. Services just ask for `DAOFactory.get('item')`. |
| **Factory** | `services/payment/PaymentGatewayFactory.js` | Creates `HttpPaymentGateway` (calls the payment web service) or `LocalPaymentGateway`; checkout only knows `authorize()`. |
| **Singleton** | `config/db.js` (`Database.getInstance()`), DAO instances cached in `DAOFactory`, shared gateway in `PaymentGatewayFactory.get()` | One connection pool and one payment counter for the whole app. |
| **Observer** | `events/InventorySubject.js` | Every stock change (sale, restock, adjustment, new product) is published; `InventoryLogObserver` writes inventory history and `LowStockObserver` tracks low-stock alerts. Checkout and admin code don't know who is listening. |
| **Facade** | `frontend/js/api.js` (`Cart` object) | One cart interface for pages, whether the visitor is a guest (browser storage) or signed in (server cart). |
| **Middleware chain** | `middleware/auth.js`, `middleware/errorHandler.js` | Authentication, admin checks and error formatting are applied the same way on every route. |

## 3. Data model

Stored in MongoDB collections. Ids are 24-character hex strings.

```mermaid
erDiagram
  USER ||--o| CART : has
  USER ||--o{ ORDER : places
  USER ||--o{ REVIEW : writes
  ITEM ||--o{ REVIEW : receives
  ITEM ||--o{ INVENTORY_LOG : "stock changes"
  ORDER ||--|{ ORDER_LINE : contains
  ITEM ||--o{ ORDER_LINE : "sold as"
  USER {
    string _id PK
    string email UK
    string passwordHash "bcrypt"
    string firstName
    string lastName
    string role "customer | admin"
    Address shippingAddress
    Address billingAddress
    SavedCard card "brand, last4, expiry only"
  }
  ITEM {
    string _id PK
    string sku UK
    string name
    string description
    string category
    string brand
    string model
    number price
    number quantity "stock left"
    string imageUrl
    map specs
    bool featured
    number salesCount
  }
  CART {
    string userId FK
    array items "itemId, quantity"
  }
  ORDER {
    string _id PK
    string orderNumber UK
    string userId FK
    number subtotal
    number shippingCost
    number taxRate
    number tax
    number total
    Address shippingAddress
    Address billingAddress
    object payment "brand, last4, authorizationId"
    string status "paid | payment_failed"
    date createdAt
  }
  ORDER_LINE {
    string itemId FK
    string name
    number price "price at time of sale"
    number quantity
    number lineTotal
  }
  REVIEW {
    string itemId FK
    string userId FK
    number rating "1-5"
    string comment
  }
  INVENTORY_LOG {
    string itemId FK
    number change
    number quantityAfter
    string reason "created | sale | restock | adjustment"
    string by
  }
```

Design notes:
- Order lines copy the product name and price at the time of sale, so sales history stays correct if a price changes later.
- The full card number and CVV are never stored - only brand, last 4 digits and expiry. Passwords are hashed with bcrypt.
- The cart is a separate document per user so it survives logout/login.

## 4. Checkout flow

```mermaid
sequenceDiagram
  participant B as Browser
  participant O as orderService
  participant I as ItemDAO
  participant P as Payment service
  B->>O: POST /api/orders/checkout
  O->>O: load cart, check stock, resolve address and card (saved or temporary)
  loop each cart line
    O->>I: decrementStock(id, qty) - atomic, only if enough stock
  end
  Note over O,I: any line short: undo reserved lines, 409
  O->>P: POST /api/payment/authorize
  alt denied (every 3rd request)
    O->>I: restoreStock for every line
    O-->>B: 402 "Credit Card Authorization Failed." (cart untouched: Try again / Cancel)
  else approved
    O->>O: save order, empty cart, notify inventory observers
    O-->>B: 201 order - order summary page
  end
```

Reserving stock before asking for payment means two customers can never both buy the last unit: the database only decrements when `quantity >= qty` (`MongoItemDAO.decrementStock`).

## 5. Robustness to user input

- Every input goes through `backend/src/utils/validators.js`: required fields, lengths, email format, password rules, Canadian province and postal code, phone, card number (Luhn), expiry not in the past, CVV, quantities as whole numbers, ids, dates, price ranges.
- Errors always come back as `{ status: "error", message }` with the right status code (400/401/402/403/404/409); malformed JSON returns 400, not a crash.
- The UI validates too (quantity clamped to stock, passwords must match, min price ≤ max price) and shows server messages next to the form.
- Output is HTML-escaped in the views to prevent script injection.

## 6. Testing

- `backend/tests/api.test.js` - 27 automated tests against the real Express app, on the in-memory DAOs (`npm test`) or on MongoDB (`npm run test:mongo`).
- `docs/postman_collection.json` - every endpoint with a valid and an invalid request; the login request saves the token for the rest.
- Manual run-through of every use case in a browser, including the payment denial on every 3rd attempt.
