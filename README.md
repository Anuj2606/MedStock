# MedStock

## 1. Project name and description

**MedStock** is a MERN pharmacy stock and expiry tracker built for a single small pharmacy owner. It tracks medicine batches separately with their expiry dates, reorder levels, and supplier contacts, shows what needs attention on a dashboard, records sales using FEFO (First Expired, First Out), and prepares supplier restock drafts before sending. It solves two everyday shop problems: finding expired stock after it is already on the shelf, and selling stock the shop does not actually have or should not sell.

## 2. Features and functionality

All features below exist in the current codebase:

- **Auth**
  - First-owner signup (`POST /api/auth/signup`), closed after the first account is created (`409 SIGNUP_CLOSED`).
  - Email and password login (`POST /api/auth/login`) with case-insensitive email lookup, bcrypt password hashing (`bcryptjs`, 12 salt rounds on signup/seed), and a 12-hour JWT.
  - Protected routes reject missing, malformed, or wrong-role tokens with `401 UNAUTHORIZED`.
  - Sign-in and sign-up UI (`client/src/pages/Login.jsx`) storing the token in `localStorage`.
- **Medicine management**
  - Create, list, filter, edit, and delete medicine batches (`name`, `batchNo`, `quantity`, `expiryDate`, `reorderLevel`, `supplierName`, `supplierPhone`, `supplierEmail`).
  - Rejects negative or non-integer quantities, past expiry dates in IST, and duplicate `(name, batchNo)` pairs.
  - Supports server filters `?filter=expired`, `?filter=expiring` (today to +30 days in IST), and `?filter=low` (`quantity <= reorderLevel`).
  - UI search, supplier filter, status filter pills, pagination, and add/edit modal (`client/src/pages/Medicines.jsx`).
- **Sales**
  - Records sales inside a MongoDB transaction by either `medicineId` or `name` using FEFO allocation across non-expired batches.
  - Blocks sales of expired batches and sales exceeding available non-expired stock without modifying stock.
  - Lists sales newest first with seller, timestamp (IST), medicine name, batch allocations, and status (`client/src/pages/Sales.jsx`).
- **Returns**
  - Returns a sale once inside a MongoDB transaction (`POST /api/sales/:id/return`), restoring each batch's allocated quantity and marking the sale `returned`.
  - Rejects returning the same sale twice (`409 SALE_ALREADY_RETURNED`).
- **Dashboard**
  - Returns live counts and lists for expired batches, batches expiring within 30 days (with `daysLeft` and `actionNeeded`), and low-stock batches.
  - Compact UI with inline filter on expiring batches, quick `Remove`, `Record sale`, `Draft restock`, and `Open` Doosey actions (`client/src/pages/Dashboard.jsx`).
- **Restock drafts**
  - Creates saved email or WhatsApp restock drafts without sending anything.
  - Lets the owner fetch and edit draft text before sending; sent drafts cannot be edited.
  - Sending requires `confirm: true`. Email uses Nodemailer SMTP; WhatsApp generates a `https://wa.me/` link and stays `drafted` until the owner confirms `{ confirm: true, opened: true }`.
- **Doosey assistant and voice input**
  - Authenticated chat powered by Google Gemini (`gemini-3-flash-preview`) with saved conversation history and a max of 3 validated tool calls per message (`get_expiring`, `get_low_stock`, `get_medicine`, `draft_restock`).
  - Can create restock drafts when asked, never sends messages, and excludes supplier contact details from tool responses sent back to the model.
  - Browser Web Speech API voice input (`en-IN`) in `client/src/pages/Assistant.jsx`.
- **Testing**
  - Automated backend integration test suites using Jest, Supertest, and `mongodb-memory-server` covering health, auth, medicines, sales/FEFO/returns, restock drafts, and the assistant API.

## 3. Technologies used

Versions taken from `client/package.json` and `server/package.json`:

- **Frontend**
  - React `^19.1.0` / React DOM `^19.1.0`
  - Vite `^6.3.5` (`@vitejs/plugin-react` `^4.7.0`)
  - Tailwind CSS `^3.4.17` (PostCSS `^8.5.6`, Autoprefixer `^10.4.21`)
- **Backend**
  - Node.js (ES modules, `"type": "module"`)
  - Express `^5.1.0`
  - Mongoose `^8.19.1`
  - Zod `^4.1.12`
  - `jsonwebtoken` `^9.0.2`
  - `bcryptjs` `^3.0.2`
  - Nodemailer `^7.0.6`
  - `cors` `^2.8.5`, `dotenv` `^16.6.1`, `nodemon` `^3.1.10` (dev)
- **Database**
  - MongoDB (Atlas for production, local replica set or `mongodb-memory-server` for dev/tests)
- **Testing**
  - Jest `^30.2.0`
  - Supertest `^7.1.4`
  - `mongodb-memory-server` `^10.2.3`

## 4. Application architecture

The backend follows a four-layer structure with shared middleware:

- **Routes** (`server/src/routes/`) define paths and attach validation middleware.
- **Controllers** (`server/src/controllers/`) read validated input, call services or models, and format JSON responses.
- **Services** (`server/src/services/`) hold business rules, transactions, SMTP delivery, and Gemini API calls.
- **Models** (`server/src/models/`) define Mongoose schemas and unique indexes (`User`, `Medicine`, `Sale`, `RestockDraft`, `AssistantConversation`).
- **Middleware** (`server/src/middleware/`):
  - `auth.js` verifies the Bearer JWT and checks `role === 'owner'`.
  - `validate.js` validates `body`, `query`, or `params` with Zod and stores clean data on `request.validated`.
  - `errorHandler.js` returns `{ error: { code, message, details } }` and hides internal details on `500` responses.

Key domain rules:

- **Expiry in IST:** Expiry is never stored as a boolean flag. It is computed against today's date in `Asia/Kolkata` using `server/src/utils/date.js`.
- **FEFO sales:** `createSale` sorts batches for the medicine name by `{ expiryDate: 1, _id: 1 }` and deducts from the earliest-expiring non-expired batches first.
- **Sale guards:** Sales are rejected with `400 EXPIRED_BATCH` if the selected `medicineId` is expired, and `400 INSUFFICIENT_STOCK` if total non-expired stock is below the requested quantity. Both sales and returns run in MongoDB transactions.
- **Draft-before-send restock:** Creating a restock draft stores `status: 'drafted'` and sends nothing. `POST /api/restock/drafts/:id/send` requires `confirm: true` in the request body; WhatsApp drafts also stay `drafted` until `opened: true` is sent.

```text
React Client (Vite)
        |
        | HTTP JSON + Authorization: Bearer <token>
        v
Express App (CORS + JSON parser)
        |
        v
Middleware: authenticate (JWT) -> validate (Zod)
        |
        v
Routes -> Controllers -> Services -> Mongoose Models -> MongoDB
        |                   |
        |                   +-> Nodemailer (SMTP) / Google Gemini API
        v
errorHandler ({ error: { code, message, details } })
```

### API endpoints

Copied directly from `server/src/app.js` and `server/src/routes/*.js`:

| Method | Path | Auth | Purpose |
|---|---|---|---|
| `GET` | `/api/health` | No | Health check (`{ status: "ok" }`) |
| `POST` | `/api/auth/signup` | No | Create the first (and only) owner account |
| `POST` | `/api/auth/login` | No | Authenticate owner and return 12-hour JWT |
| `GET` | `/api/dashboard` | Yes | Counts and lists for expired, expiring (30d), and low stock |
| `GET` | `/api/medicines` | Yes | List medicines; optional `?filter=expired\|expiring\|low` |
| `POST` | `/api/medicines` | Yes | Create a medicine batch |
| `PUT` | `/api/medicines/:id` | Yes | Update a medicine batch |
| `DELETE` | `/api/medicines/:id` | Yes | Delete a medicine batch |
| `GET` | `/api/sales` | Yes | List recorded sales, newest first |
| `POST` | `/api/sales` | Yes | Record a FEFO sale (`medicineId` or `name`, `quantity`, optional `soldBy`) |
| `POST` | `/api/sales/:id/return` | Yes | Return a sale once and restore allocated stock |
| `POST` | `/api/restock/drafts` | Yes | Create an email or WhatsApp restock draft |
| `GET` | `/api/restock/drafts/:id` | Yes | Fetch a saved restock draft |
| `PUT` | `/api/restock/drafts/:id` | Yes | Edit the message of an unsent restock draft |
| `POST` | `/api/restock/drafts/:id/send` | Yes | Send email or get/confirm WhatsApp link (`confirm: true` required) |
| `GET` | `/api/assistant/conversations` | Yes | List saved Doosey conversations |
| `GET` | `/api/assistant/conversations/:id` | Yes | Fetch a single Doosey conversation |
| `POST` | `/api/assistant/chat` | Yes | Send a chat message to Doosey |

## 5. Setup and installation instructions

### Prerequisites

- **Node.js 18 or newer** (neither `package.json` sets an `engines` field; Node 18+ is the target tested version — `<VERIFY_YOUR_NODE_VERSION>`).
- **MongoDB** (Atlas cluster or a local replica set; transactions require a replica set).

### Steps

1. Clone the repository:
   ```bash
   git clone <REPO_URL>
   cd MedStock
   ```
2. Install server and client dependencies:
   ```bash
   cd server && npm install
   cd ../client && npm install
   ```
3. Copy the example env files:
   ```bash
   cp server/.env.example server/.env
   cp client/.env.example client/.env
   ```

### Environment variables

Server (`server/.env`):

| Variable | Example placeholder | Purpose |
|---|---|---|
| `MONGODB_URI` | `<your-atlas-uri>` | MongoDB connection string (required). |
| `PORT` | `5000` | Port the Express API listens on (default `5000`). |
| `CLIENT_ORIGIN` | `http://localhost:5173` | Allowed CORS origin for the frontend (default `http://localhost:5173`). |
| `JWT_SECRET` | `<random-secret-min-32-chars>` | Secret used to sign and verify JWTs (required, min 32 chars). |
| `OWNER_EMAIL` | `<owner-email>` | Owner email used only by `npm run seed` (optional). |
| `OWNER_PASSWORD` | `<strong-password-min-12-chars>` | Owner password used only by `npm run seed` (optional, min 12 chars). |
| `SMTP_HOST` | `<smtp-host>` | SMTP server hostname for real email sending (optional). |
| `SMTP_PORT` | `587` | SMTP server port (optional). |
| `SMTP_SECURE` | `false` | Use TLS (`true` or `false`, default `false`). |
| `SMTP_USER` | `<smtp-user>` | SMTP username (optional). |
| `SMTP_PASSWORD` | `<smtp-password>` | SMTP password (optional). |
| `SMTP_FROM` | `<sender-name-and-email>` | `From` header for restock emails (optional). |
| `LLM_API_KEY` | `<your-google-ai-studio-api-key>` | Google Gemini API key for Doosey chat (optional). |

Client (`client/.env`):

| Variable | Example placeholder | Purpose |
|---|---|---|
| `VITE_API_URL` | `http://localhost:5000/api` | Base URL for backend API requests. |

SMTP variables are needed only to send real emails. Creating, editing, and reviewing restock drafts works without SMTP configured (attempting to confirm an email send returns `503 SMTP_NOT_CONFIGURED`).

### Creating the owner account

You can create the single owner account in either way:

- **Signup UI:** Start the app and submit the **Sign up** form (`POST /api/auth/signup`, minimum 6-character password). Signup closes immediately after the first owner exists.
- **Seed script:** Set `OWNER_EMAIL` and `OWNER_PASSWORD` (minimum 12 characters) in `server/.env` and run `npm run seed` inside `server/`. This upserts the owner account and 5 sample medicines.

## 6. Instructions to run the application

Start the optional in-memory replica set database (only if you do not have Atlas or a local replica set running):

```bash
cd server
npm run db:dev
```

Seed sample data and the owner account (requires `OWNER_EMAIL` and `OWNER_PASSWORD` in `server/.env`):

```bash
cd server
npm run seed
```

Start the API server (`http://localhost:5000`):

```bash
cd server
npm run dev
```

Start the React client (`http://localhost:5173`):

```bash
cd client
npm run dev
```

Run the backend test suite:

```bash
cd server
npm test
```

## 7. Screenshots or a short demonstration

See [docs/screenshots/README.md](docs/screenshots/README.md) for the required captures.

- **Dashboard:** ![Dashboard](docs/screenshots/dashboard.png)
- **Medicines:** ![Medicines](docs/screenshots/medicines.png)
- **Sales (including a blocked sale):** ![Sales and blocked sale](docs/screenshots/sales-blocked.png)
- **Restock draft and confirm:** ![Restock draft and confirm](docs/screenshots/restock-draft-confirm.png)

- **Demo video:** [Demo video](<DEMO_LINK>)
- **Live app:** [Live app](<LIVE_LINK>) — Note: the free-tier backend may take about 30 seconds to wake up on the first request.

## 8. AI development experience (Code0)

The Code0 VS Code extension was used during development. Real prompts, outputs, checks, and manual fixes are documented in [CODE0-LOG.md](CODE0-LOG.md).

## 9. Known limitations

- **Single shop, single owner:** The `User` model enforces a unique index on `{ role: 1 }` with enum `['owner']`. Once one account exists, signup returns `409 SIGNUP_CLOSED`.
- **Manual WhatsApp sending:** Restock generates a `https://wa.me/` link for the owner to open and send manually. Actual delivery is not tracked.
- **No billing, GST, supplier orders, or payments:** The app tracks stock, sales quantities, returns, and restock drafts only.
- **No barcode scanning:** Medicines and batches are entered and searched manually.
- **No prescriptions or multi-shop stock:** Only one shop inventory is supported, with no patient or prescription records.
- **SMTP required for email:** Sending restock emails fails with `503 SMTP_NOT_CONFIGURED` until all SMTP variables are set.
- **Doosey requires Gemini API key:** Chat returns `503 LLM_NOT_CONFIGURED` without `LLM_API_KEY`, sends chat messages and basic inventory fields (no supplier contact details) to Google Gemini, uses hardcoded model `gemini-3-flash-preview`, and caps tool calls at 3 per message.
- **Voice input browser support:** Uses the Web Speech API (`SpeechRecognition` / `webkitSpeechRecognition`) with language hardcoded to `en-IN`; unsupported browsers fall back to typing.
- **Other code-level limits and hardcoded values:**
  - Timezone is hardcoded to `Asia/Kolkata` (IST) on server and client.
  - JWT lifetime is hardcoded to `12h` with no refresh token or server-side revocation.
  - Updating any field on an already-expired medicine fails with `400 PAST_EXPIRY_DATE` unless `expiryDate` is also moved to today or later.
  - Selecting an expired `medicineId` in Sales blocks the sale even if another non-expired batch with the same name has stock.
  - There is no endpoint to list all historical restock drafts; the Restock page only loads the current or Doosey-linked draft.
  - `supplierEmail` is trimmed as a string on the API without email-format validation.
  - CORS allows only one `CLIENT_ORIGIN`.
  - Transactions in sales and returns require a MongoDB replica set (Atlas or `npm run db:dev`).

## Testing

Backend tests live in `server/tests/` (`health.test.js`, `auth.test.js`, `medicines.test.js`, `sales.test.js`, `restock.test.js`, `assistant.test.js`) and run with Jest, Supertest, and `mongodb-memory-server` (with `MongoMemoryReplSet` for transactional sales tests). They cover health checks, 404 error formatting, signup/login/JWT protection, medicine validation and IST filters, FEFO allocation, blocked expired/short-stock sales, single-return stock restoration, restock draft/edit/confirm flows with mocked Nodemailer, and Doosey tool validation/conversation history with mocked Gemini `fetch`.

> **Test run status:** `npm test` could not be executed in this environment because `powershell` was not available on `PATH`. Run `cd server && npm test` locally and replace the placeholders below with the actual output.

- **Passed:** `<TEST_PASS_COUNT>`
- **Summary output:**

```text
<TEST_SUMMARY_OUTPUT>
```

## Future work

- WhatsApp Cloud API integration for automated delivery tracking
- Multiple shops and staff roles
- Email verification and password reset
- Expiry loss reports
- Bulk restock across multiple low-stock batches in one draft

## Project structure

```text
MedStock/
├── CODE0-LOG.md
├── README.md
├── docs/
│   └── screenshots/
│       └── README.md
├── client/
│   ├── .env.example
│   ├── index.html
│   ├── package.json
│   ├── postcss.config.js
│   ├── tailwind.config.js
│   ├── vite.config.js
│   └── src/
│       ├── App.jsx
│       ├── main.jsx
│       ├── styles.css
│       ├── api/
│       │   └── client.js
│       ├── components/
│       │   ├── Feedback.jsx
│       │   ├── Field.jsx
│       │   ├── Pagination.jsx
│       │   └── StatusBadge.jsx
│       ├── pages/
│       │   ├── Assistant.jsx
│       │   ├── Dashboard.jsx
│       │   ├── Login.jsx
│       │   ├── Medicines.jsx
│       │   ├── Restock.jsx
│       │   └── Sales.jsx
│       └── utils/
│           └── batchStatus.js
└── server/
    ├── .env.example
    ├── package.json
    ├── scripts/
    │   ├── dev-database.js
    │   └── seed.js
    ├── src/
    │   ├── app.js
    │   ├── server.js
    │   ├── config/
    │   │   ├── db.js
    │   │   └── env.js
    │   ├── controllers/
    │   ├── llm/
    │   │   └── medstockTools.js
    │   ├── middleware/
    │   │   ├── auth.js
    │   │   ├── errorHandler.js
    │   │   └── validate.js
    │   ├── models/
    │   ├── routes/
    │   ├── services/
    │   ├── utils/
    │   │   └── date.js
    │   └── validators/
    └── tests/
        ├── assistant.test.js
        ├── auth.test.js
        ├── health.test.js
        ├── medicines.test.js
        ├── restock.test.js
        ├── sales.test.js
        └── helpers/
            └── auth.js
```

## License

TODO: choose a license
