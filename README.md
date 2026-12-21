# MedStock

[![CI](https://github.com/Anuj2606/MedStock/actions/workflows/ci.yml/badge.svg)](https://github.com/Anuj2606/MedStock/actions/workflows/ci.yml)

## 1. Project name and description

**MedStock** is a MERN pharmacy stock and expiry tracker for small pharmacies. Each owner signs up and gets a private inventory: medicine batches with expiry dates, reorder levels and supplier contacts; a dashboard that shows what needs attention; sales that always use the earliest-expiring stock first (FEFO); and supplier restock drafts that are only sent after the owner confirms.

It solves two everyday shop problems: finding expired stock after it is already on the shelf, and selling stock the shop does not have or must not sell. It also includes **Doosey**, a chat assistant that answers questions about the owner's own stock, expiry, sales and restock orders.

## 2. Features and functionality

- **Accounts**
  - Open signup, login with case-insensitive email, bcrypt password hashing and a 12-hour JWT.
  - Forgot / reset password by emailed link (30-minute, single-use token; the reply is the same for known and unknown emails).
  - Profile page; changing the password signs out every other session.
  - If a token is rejected, the app returns to the login page.
  - Every record belongs to one owner and every query is filtered by it, so owners never see each other's data.
- **Medicines (batches)**
  - Add, edit, delete, search and filter batches (`name`, `batchNo`, `quantity`, `expiryDate`, `price`, `reorderLevel`, supplier name / phone / email).
  - Rejects negative or fractional quantities, past expiry dates (in IST) and duplicate `(name, batchNo)` pairs.
  - A medicine keeps one spelling: "paracetamol 500 MG" reuses the existing "Paracetamol 500 mg".
  - Name suggestions and a next-batch-number helper when adding.
  - Status filters: Expired, expiring within 30 days, low stock. Lists scroll inside the page and paginate beyond 20 batches.
- **Sales and returns**
  - Sells by batch or by medicine name, taking stock from the earliest-expiring batch first and spanning batches when needed.
  - Blocks expired batches and sales larger than the available non-expired stock; a blocked sale changes nothing.
  - Sales and returns run inside MongoDB transactions. A sale can be returned once, which restores each batch.
  - Sale history and CSV export with a date range.
- **Dashboard** – counts and lists of expired batches, batches expiring within 30 days, and low-stock batches, with shortcuts to record a sale or draft a restock.
- **Expiry loss report** – expired units still in stock and their money value for a chosen date range.
- **Restock**
  - Saves email or WhatsApp restock drafts without sending anything; unsent drafts can be edited or cancelled.
  - Sending needs an explicit confirmation. Email goes through SMTP and includes a unique, expiring supplier link; WhatsApp opens a `wa.me` link and the order is marked sent only after the owner confirms.
  - The supplier opens the email link, sees the order and presses "Mark as dispatched". A link works once.
  - A Live orders view shows every order and its status history (`drafted → sent → dispatched`, or `cancelled`).
- **Doosey assistant**
  - Answers from the owner's own data in a few milliseconds: what is expiring, low stock, stock and price of a medicine, sales and returns for a period, supplier and restock status, expiry loss.
  - Can prepare a restock draft in a short conversation; it never sends anything and never shows supplier phone or email.
  - Saved chat history, suggested questions, voice input and a read-aloud button (English, using the browser's speech features).
  - Optional Google Gemini fallback for questions the built-in logic cannot answer (see Architecture).
- **Other** – back arrows on every page, loading skeletons, toasts and confirm dialogs.

## 3. Technologies used

Versions are from `client/package.json` and `server/package.json`.

- **Frontend:** React `^19.1.0`, Vite `^6.3.5`, Tailwind CSS `^3.4.17`
- **Backend:** Node.js (ES modules), Express `^5.1.0`, Mongoose `^8.19.1`, Zod `^4.1.12`, `jsonwebtoken`, `bcryptjs`, Nodemailer `^7.0.6`, `cors`, `dotenv`, `nodemon` (dev)
- **Database:** MongoDB (Atlas, or a local replica set; transactions need a replica set)
- **AI (optional):** Google Gemini API (`gemini-3-flash-preview`) used only as a fallback inside Doosey
- **Testing:** Jest `^30.2.0`, Supertest `^7.1.4`, `mongodb-memory-server` `^10.2.3`

## 4. Application architecture

```text
React client (Vite, hand-rolled routing, token in localStorage)
        |  HTTP JSON + Authorization: Bearer <token>
        v
Express app (CORS + JSON)
        |
        v
authenticate (JWT) -> validate (Zod)
        |
        v
Routes -> Controllers -> Services -> Mongoose models -> MongoDB
                           |
                           +-> Nodemailer (SMTP)   +-> Gemini (Doosey fallback only)
        v
errorHandler  ->  { error: { code, message, details } }
```

- **Routes** (`server/src/routes/`) set paths and attach validation.
- **Controllers** (`server/src/controllers/`) read validated input and shape the JSON response.
- **Services** (`server/src/services/`) hold the business rules, transactions and email.
- **Models** (`server/src/models/`): `User`, `Medicine`, `Sale`, `RestockDraft`, `AssistantConversation`.
- **Middleware** (`server/src/middleware/`): `auth.js` (JWT), `validate.js` (Zod), `errorHandler.js`.

**Key rules**

- **Expiry is computed, never stored as a flag**, against today's date in IST (`Asia/Kolkata`, `server/src/utils/date.js`).
- **FEFO:** a sale sorts the medicine's batches by `{ expiryDate, _id }` and deducts from the earliest non-expired ones. Errors: `400 EXPIRED_BATCH`, `400 INSUFFICIENT_STOCK`.
- **Owner isolation:** every query includes the owner's `userId`; another owner's record looks like `404 NOT_FOUND`.
- **Draft before send:** creating a draft sends nothing. Sending needs `confirm: true`; WhatsApp also needs `opened: true`.
- **Supplier link:** only a hash of the token is stored; it expires after 7 days and works once.

### How Doosey answers (RAG pipeline)

```text
question -> router (intent rules, typo fixes, medicine/supplier entity linking, slots)
              |
              +-- known intent -> handler -> cached per-owner snapshot of the data -> reply (no LLM)
              |
              +-- unknown -> BM25 retrieval over the owner's data -> Gemini with validated tools
                             (max 3 tool calls, 5-minute cache) -> reply
                             if Gemini is unavailable -> friendly fallback reply (HTTP 200)
```

- The snapshot is built per owner and invalidated whenever medicines, sales or restock orders change (a Mongoose plugin), so answers are never stale.
- Most questions are answered by the handlers, so they are fast and cost no API calls; Gemini is only a fallback.
- Replies are written in plain, human-style English. Supplier contact details are never included, and tools can only create drafts.

### API endpoints

All routes are under `/api`. "Auth" means a Bearer token is required.

| Method | Path | Auth | Purpose |
|---|---|---|---|
| `GET` | `/health` | No | Health check |
| `POST` | `/auth/signup` | No | Create an owner account |
| `POST` | `/auth/login` | No | Log in, returns a 12-hour JWT |
| `POST` | `/auth/forgot-password` | No | Email a reset link (same reply for any email) |
| `POST` | `/auth/reset-password` | No | Set a new password with a reset token |
| `GET` / `PATCH` | `/auth/me` | Yes | Read / update the profile |
| `PATCH` | `/auth/password` | Yes | Change password (signs out other sessions) |
| `GET` | `/dashboard` | Yes | Expired, expiring (30 days) and low-stock lists |
| `GET` | `/medicines` | Yes | List batches; optional `?filter=expired\|expiring\|low` |
| `POST` | `/medicines` | Yes | Create a batch |
| `PUT` / `DELETE` | `/medicines/:id` | Yes | Update / delete a batch |
| `GET` | `/medicines/suggest` | Yes | Medicine name suggestions |
| `GET` | `/medicines/next-batch` | Yes | Suggested next batch number |
| `GET` | `/sales` | Yes | Sale history, newest first |
| `POST` | `/sales` | Yes | Record a FEFO sale (`medicineId` or `name`) |
| `POST` | `/sales/:id/return` | Yes | Return a sale once and restore stock |
| `GET` | `/sales/export.csv` | Yes | Export sales as CSV |
| `GET` | `/reports/expiry-loss` | Yes | Expiry loss for a date range |
| `POST` | `/restock/drafts` | Yes | Create an email or WhatsApp draft |
| `GET` / `PUT` | `/restock/drafts/:id` | Yes | Read / edit an unsent draft |
| `POST` | `/restock/drafts/:id/send` | Yes | Send (needs `confirm: true`) |
| `POST` | `/restock/drafts/:id/cancel` | Yes | Cancel an unsent draft |
| `GET` | `/restock/orders` | Yes | All orders with status history |
| `GET` | `/supplier/orders?token=` | No (token) | Supplier views an order |
| `POST` | `/supplier/orders/dispatch` | No (token) | Supplier marks it dispatched |
| `GET` | `/assistant/suggestions` | Yes | Suggested Doosey questions |
| `GET` | `/assistant/conversations` | Yes | List saved chats |
| `GET` | `/assistant/conversations/:id` | Yes | One saved chat |
| `POST` | `/assistant/chat` | Yes | Ask Doosey |

Errors always look like `{ "error": { "code", "message", "details" } }`.

## 5. Setup and installation instructions

### Prerequisites

- **Node.js 18 or newer** (developed and tested on Node 22).
- **MongoDB** as a replica set: an Atlas cluster, a local replica set, or the temporary one started by `npm run db:dev`. Sales and returns use transactions.

### Steps

1. Clone and install:
   ```bash
   git clone https://github.com/Anuj2606/MedStock.git
   cd MedStock
   cd server && npm install
   cd ../client && npm install
   ```
2. Create the env files (on Windows PowerShell use `Copy-Item` instead of `cp`):
   ```bash
   cp server/.env.example server/.env
   cp client/.env.example client/.env
   ```
3. Edit `server/.env` (at least `MONGODB_URI` and `JWT_SECRET`).

### Environment variables

Server (`server/.env`):

| Variable | Purpose |
|---|---|
| `MONGODB_URI` | MongoDB connection string (required, must be a replica set). |
| `JWT_SECRET` | Secret for signing tokens (required, at least 32 characters). |
| `PORT` | API port (default `5000`). |
| `CLIENT_ORIGIN` | Allowed CORS origin and the base of emailed links (default `http://localhost:5173`). |
| `OWNER_EMAIL`, `OWNER_PASSWORD` | Used only by `npm run seed` (password at least 12 characters). |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASSWORD`, `SMTP_FROM` | Real email for restock orders and password reset (optional; Mailtrap works for testing). |
| `LLM_API_KEY` | Google AI Studio key for Doosey's Gemini fallback (optional). |

Client (`client/.env`): `VITE_API_URL`, default `http://localhost:5000/api`.

Without SMTP, drafts can still be created, edited and reviewed, but sending an email returns `503 SMTP_NOT_CONFIGURED` and the draft stays a draft. Without `LLM_API_KEY`, Doosey still answers everything its built-in logic understands.

## 6. Instructions to run the application

1. **Database.** Use Atlas or a local replica set, or start a temporary in-memory one (data is lost when it stops):
   ```bash
   cd server
   npm run db:dev
   ```
   It prints a URI (port `27018`); put it in `MONGODB_URI`.
2. **API** at http://localhost:5000:
   ```bash
   cd server
   npm run dev
   ```
3. **Client** at http://localhost:5173:
   ```bash
   cd client
   npm run dev
   ```
4. Open http://localhost:5173 and **Sign up**. Optionally run `npm run seed` in `server/` to create the owner from `OWNER_EMAIL` / `OWNER_PASSWORD` and five sample medicines.
5. Run the backend tests (they start their own in-memory database):
   ```bash
   cd server
   npm test
   ```

Production build of the client: `cd client && npm run build`.

## 7. Screenshots

| Dashboard | Medicines |
|---|---|
| ![Dashboard](docs/screenshots/dashboard.png) | ![Medicines](docs/screenshots/medicines.png) |

| Restock draft and confirm | Live orders with status timeline |
|---|---|
| ![Restock draft and confirm](docs/screenshots/restock-draft-confirm.png) | ![Live orders](docs/screenshots/live-orders.png) |

| Expiry loss report | Doosey assistant |
|---|---|
| ![Expiry loss](docs/screenshots/expiry-loss.png) | ![Doosey](docs/screenshots/doosey.png) |

- **Demo video:** link to be added.
- **Live app:** not deployed; the app runs locally as described above.

## 8. AI development experience (Code0)

I used the **Code0 VS Code extension** as a second pair of eyes on the existing code: understanding a flow, reviewing a service for bugs, writing a test, triaging a test failure and planning a new endpoint. I ran eight prompts in total. The five tasks below are the ones that produced something worth documenting; the others were a first attempt that failed on login errors and a request to write up this log. I did not take its output on trust. For each task I re-ran the tests or reproduced the behaviour in the running app before acting on it.

What worked well:
- Explaining unfamiliar code with exact file and function names, which made it quick to check.
- Reviewing a service and listing concrete issues with line references.
- Writing a test that follows the style of the existing tests.
- Planning before editing: for a new API it checked the existing code, asked a clarifying question and wrote a plan first.

Where it fell short:
- Early attempts failed with "Not logged in" errors; I switched Code0's model provider inside the extension and asked again. One long task then stopped at a 25-request cap I had set, before it gave an answer.
- It could not click through the UI, so it could only check that the client builds. I tested the pages myself in the browser.
- One review finding was rarer than it first sounds (task 2 below), which is why every claim was checked before any change.

## 9. Code0 tasks

### Task 1 – Understand how a sale is recorded

- **Prompt:** "Explain how a sale is recorded in this project, from the React Sales page to MongoDB. Cover the route, controller, service, FEFO batch selection, the transaction, and what happens when stock is short or a batch is expired. Name the files and functions involved."
- **How it helped:** It gave a layer-by-layer walkthrough: `Sales.jsx` → `api()` → the sales route and Zod validator → `postSale` → `createSale`, which picks batches earliest-expiry first and does everything inside one transaction. It flagged two surprises: the batch you select is not necessarily the batch that is sold, and selling by name was case-sensitive.
- **What I verified myself:** I read `createSale` and then tested the rules against a running copy: the earliest-expiry batch is sold first and a sale can span batches; an expired batch gives `EXPIRED_BATCH`; short stock gives `INSUFFICIENT_STOCK` with stock unchanged; and three simultaneous sales of 3 units against 5 in stock let exactly one succeed.
- **Outcome:** The explanation was accurate. The case-sensitivity point became a bug I fixed (task 2).

### Task 2 – Review the sales service for bugs

- **Prompt:** "Review the sales service for bugs like overselling, wrong error codes or missing validation. List each issue with the line and why it's a problem. Don't change files yet."
- **How it helped:** It found no way to oversell (transaction, conditional stock decrement, retry on write conflicts) and listed eight possible issues with line numbers.
- **What I verified myself:** I tested four of the eight against the real app:
  - Real: selling by name was case-sensitive; `name` and `soldBy` had no maximum length (a 5,000-character `soldBy` was accepted); the CSV export does not neutralise cells that start with `=`; and a bad `medicineId` is reported as "Invalid sale id".
  - **Accurate but rare:** it flagged that returning a sale can give `404 NOT_FOUND` instead of `409`. Code0 itself noted this is rarely hit. In normal use a second return gives `409 SALE_ALREADY_RETURNED`, and the 404 only appears when two returns race each other.
  - I did not check the other four.
- **Outcome:** I fixed the case-sensitive name lookup and added maximum lengths, with regression tests in `sales.test.js` and `medicines.test.js`. The CSV and error-message items are listed under known limitations.

### Task 3 – Test that owners cannot see each other's data

- **Prompt:** "Write a test that two owners can't see each other's medicines or sales. Match the existing multitenancy tests."
- **How it helped:** It added "hides each owner's medicines and sales from the other owner" to `server/tests/multitenancy.test.js`. The test runs in both directions and checks listing, search, CSV export, and that editing, selling and returning the other owner's records give the same `404 NOT_FOUND` response, with stock and sale statuses unchanged.
- **What I verified myself:** I read the test, ran it (2 of 2 passing) and then ran the whole suite. I also repeated the check by hand against a running app with a second account: every list was empty and every edit, delete, sale, draft and read of the first owner's records returned 404.
- **Outcome:** Kept and committed. It protects the most important rule in the app.

### Task 4 – Triage a failing test

- **Prompt:** "I changed the Sales API and a test fails. Here is the error output: [paste it]. Find the cause and propose a fix." The error output was missing; I had left the placeholder in.
- **How it helped:** It noticed the missing output, checked the repository (clean tree, no Sales API change), ran the sales tests (10 of 10) and the full suite (84 of 84 at the time), and said it could not reproduce a failure without the real output.
- **What I verified myself:** I re-ran the suite on my own; it passed.
- **Outcome:** No bug existed, so nothing was changed. It showed that the tool will not invent a cause when the evidence is missing.

### Task 5 – Plan a new API endpoint

- **Prompt:** "Add GET /api/restock/drafts to list the owner's drafts, newest first, with a status filter. Follow the existing route, controller, service and Zod patterns. Filter by userId."
- **How it helped:** Instead of editing straight away it opened a plan. It noticed that `GET /api/restock/orders` already lists drafts newest first and asked how the two should relate. I answered "you decide", and it proposed one shared service function used by both routes, a Zod query schema that only allows `status` values `drafted`, `sent`, `dispatched` or `cancelled` (extra keys rejected), `{ userId }` on every query, and tests for ordering, the filter, bad input, owner isolation and a missing token.
- **What I verified myself:** I checked the plan against the code: the four status values match the `RestockDraft` model, `/api/restock` is already behind the `authenticate` middleware, and `/orders` would keep working unchanged.
- **Outcome:** A plan only. The endpoint is not part of this repository; listing orders is already covered by `GET /api/restock/orders`.

## 10. Testing and bug fixes

**Automated:** 90 tests in 10 suites, all passing.

```text
Test Suites: 10 passed, 10 total
Tests:       90 passed, 90 total
```

The suites in `server/tests/` cover health and 404 format, auth, password reset, dashboard, medicines (validation, IST filters, name casing), sales (FEFO, blocked sales, returns, limits), restock (drafts, edit, confirm, cancel, supplier dispatch, with mocked email), expiry-loss reports, owner isolation, and Doosey.

**Manual:** I tested every page and workflow in the browser and the API against a throwaway database with a local mail catcher, so nothing was sent to a real address. This covered accounts and password reset, medicine validation, FEFO and parallel sales, returns, restock including the supplier dispatch page, the expiry-loss report, owner isolation and 28 Doosey questions.

| Bug found | Fix |
|---|---|
| An expired or invalid login token left the user on a broken dashboard instead of the login page | The client now signs out and shows the login page |
| Medicine names were case-sensitive ("paracetamol 500 MG" became a second medicine; selling by name was case-sensitive) | One spelling is kept per medicine and name lookups ignore case |
| `soldBy` and the sale `name` had no length limit | Maximum lengths added |
| A restock draft quantity of 10,000,000 was accepted | Quantity capped at 100,000 |
| Doosey answered price questions with stock, and had awkward wording and money formatting | Added price answers; wording and ₹ formatting fixed |

Each fix has a regression test.

## 11. Known limitations

- **Sales are recorded by hand.** There is no billing or barcode integration, so stock only changes when a sale is entered.
- **WhatsApp is manual.** The owner opens the `wa.me` link and sends the message; delivery is not tracked and the supplier cannot mark a WhatsApp order as dispatched (only email orders carry the dispatch link).
- **Email needs SMTP.** Emailed links (password reset, supplier dispatch) are built from `CLIENT_ORIGIN`, so they only open on the same machine until the app is deployed at a public address.
- **Doosey**
  - Replies and voice are English only (the browser's speech features must be supported).
  - Gemini is optional and only a fallback; the free tier has a small quota, the model name is fixed in code, and a request can use at most 3 tool calls. Only inventory fields are sent to Gemini, never supplier contact details.
  - A short phrase such as "order paracetamol 650" can read 650 as the quantity. It only creates a draft, and quantities are capped at 100,000.
  - The message box sends with the button only, not the Enter key.
- **Medicines search is exact text,** so a typo such as "ibuprofin" finds nothing (Doosey is typo-tolerant).
- **Low stock is per batch,** not per medicine.
- **Password rules differ:** signup and reset need 6 characters; changing the password needs 8.
- **Small details:** the CSV export does not neutralise cells that start with `=`; a malformed `medicineId` in a sale is reported as "Invalid sale id"; on very narrow phone screens the top navigation is clipped.
- **Fixed settings:** timezone is `Asia/Kolkata`, tokens last 12 hours with no refresh token, CORS allows one origin, and transactions need a MongoDB replica set.

## 12. Future scope

- Automatic sales recording: a `POST /api/sales/ingest` endpoint for a billing or POS system (same FEFO and expiry rules), plus CSV upload and barcode scanning.
- Doosey replies and voice in Hindi and other languages.
- A WhatsApp Business integration with delivery tracking and a supplier dispatch link.
- Typo-tolerant medicine search and low-stock alerts per medicine.
- Staff roles and multiple shops under one owner.
- Deployment with a public URL so emailed links work for suppliers.

## Project structure

```text
MedStock/
├── README.md
├── docs/screenshots/           # screenshots used above
├── client/
│   └── src/
│       ├── App.jsx             # routing, header, session handling
│       ├── api/client.js       # fetch wrapper
│       ├── components/         # modal, dialogs, toast, pagination, badges
│       ├── pages/              # Dashboard, Medicines, Sales, ExpiryLoss, Restock,
│       │                       # Assistant (Doosey), Account, Login, ResetPassword, SupplierOrder
│       └── utils/
└── server/
    ├── scripts/                # seed.js, dev-database.js
    ├── src/
    │   ├── app.js, server.js
    │   ├── config/             # env, database
    │   ├── controllers/  routes/  validators/  models/  middleware/
    │   ├── services/           # business rules, email, assistant
    │   ├── rag/                # Doosey: router, intents, handlers, snapshot, BM25, cache
    │   ├── llm/                # Gemini tool definitions
    │   └── utils/date.js       # IST helpers
    └── tests/                  # Jest + Supertest suites
```

## License

Released under the [MIT License](LICENSE).
