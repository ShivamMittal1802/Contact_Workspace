# Contact Workspace

A focused CRM application for browsing, finding, and updating contacts, organizing them with tags, and reviewing their activity. Built with React, TypeScript, Express, and MongoDB as one Node.js project. A single production process serves both the frontend and `/api` routes on the same domain.

## Requirements

- Node.js **20.19+** (Node 22 LTS recommended) and npm 10+.
- **MongoDB Atlas**, or MongoDB 6+ running as a replica set. Transactions are required; a standalone MongoDB server is deliberately rejected at startup.
- A modern browser.

## Quick start

Run these commands from the repository root:

```sh
npm ci
cp .env.example .env
```

Choose one database option:

- **Atlas:** replace `MONGODB_URI` in `.env` with your Atlas connection string. Create a database user and allow your development machine's IP in Atlas Network Access. Keep credentials out of Git.
- **Local MongoDB:** with `mongod` installed, run `npm run db:local` in a separate terminal. This starts a single-node replica set using the port and replica-set name in `.env`'s `MONGODB_URI` (by default `127.0.0.1:27018`). Set `MONGOD_BINARY` in `.env` if the executable is not on your PATH, for example `/opt/homebrew/bin/mongod`. Data is retained in the ignored `.local/mongodb/` directory; `MONGODB_DATA_DIR` can override that path. The helper supports unauthenticated local MongoDB; Atlas does not need this command.

Then initialize demo data and start the application:

```sh
npm run seed
npm run dev
```

Open **http://localhost:5173**. The API listens on **http://127.0.0.1:4000**; Vite proxies `/api` to it. Keep the database terminal open when using local MongoDB.

The seed creates **200 fictional contacts**, five tags, and initial tag activity. Names, companies, dates, and missing optional fields vary. Emails use the reserved `example.com` domain. Seeding refuses to modify a nonempty contact/tag database. To start a separate demo, choose a new `MONGODB_DATABASE` and seed it.

## Commands

| Command                | Purpose                                                       |
| ---------------------- | ------------------------------------------------------------- |
| `npm run dev`          | Run the API and Vite together                                 |
| `npm run db:local`     | Run an installed MongoDB as a local replica set               |
| `npm run seed`         | Seed an empty database                                        |
| `npm run typecheck`    | Check frontend and backend TypeScript                         |
| `npm test`             | Run database integration tests and frontend interaction tests |
| `npm run build`        | Build the frontend and bundle the API                         |
| `npm start`            | Serve the built application and API from one Node process     |
| `npm run verify`       | Type checks, integration tests, and production builds         |
| `npm run format:check` | Check formatting                                              |
| `npm run format`       | Format source and documentation                               |

`npm run dev` starts Vite and Express together for frontend hot reload and API development. To run them individually, use `npm run dev:client` or `npm run dev:server`. Production uses one process through `npm start`.

Tests use `mongodb-memory-server` with WiredTiger and a real replica set. They never connect to `MONGODB_URI`. On this project's original macOS environment they reuse `/opt/homebrew/bin/mongod` if present; elsewhere the test runner downloads a temporary MongoDB binary. An installed binary can be selected with `MONGOMS_SYSTEM_BINARY=/absolute/path/to/mongod npm test`.

## Environment

The API, seed command, Vite development server, and local MongoDB helper read `.env` from the repository root. Environment variables supplied by the shell or hosting service take precedence. Keep `.env` private; commit only the placeholder `.env.example`. Restart the relevant processes after changing their configuration. Leave `NODE_ENV` out of the shared file: the API defaults to development, and Vite selects the appropriate build mode. Set `NODE_ENV=production` in the deployment environment.

| Variable           | Default / requirement                                                         |
| ------------------ | ----------------------------------------------------------------------------- |
| `MONGODB_URI`      | Required; Atlas or a transaction-capable replica set                          |
| `MONGODB_DATABASE` | `contact_workspace`                                                           |
| `PORT`             | `4000`                                                                        |
| `HOST`             | `127.0.0.1`; use `0.0.0.0` in a container or hosting service                  |
| `WEB_HOST`         | `127.0.0.1`; Vite development server bind address                             |
| `WEB_PORT`         | `5173`; Vite fails if this port is occupied                                   |
| `API_PROXY_TARGET` | Optional development proxy override; otherwise derived from `HOST` and `PORT` |
| `MONGODB_DATA_DIR` | `.local/mongodb`, relative to the repository root; local helper only          |
| `MONGOD_BINARY`    | `mongod`; local helper executable or absolute path                            |
| `NODE_ENV`         | `development`; use `production` when deployed                                 |
| `CORS_ORIGIN`      | `http://localhost:5173`; exact allowed browser origin                         |
| `LOG_LEVEL`        | `info`; accepts standard Pino levels, including `silent`                      |

Changing `PORT` in `.env` updates both the API listener and Vite's proxy target. Set `API_PROXY_TARGET` only when using a separately hosted development API. If you change the frontend origin, update `CORS_ORIGIN` to match. Vite also supports its standard mode-specific environment files. Only `VITE_*` values are exposed to browser code; never use that prefix for secrets. The frontend uses relative `/api` URLs, so the production build needs no embedded database credentials or API URL.

## Architecture

```text
src/
  server/
    app.ts                 HTTP routes, middleware, and application factory
    config.ts              Root environment loading and validation
    contact-service.ts     Contact queries and transactional business rules
    database.ts            Typed documents, indexes, and transaction boundary
    errors.ts              Consistent public error responses
    index.ts               Connection lifecycle and single HTTP server
    seed.ts                Deterministic fictional demo data
  client/
    components/            Accessible controls and tag picker
    pages/                 Contact directory and contact detail screens
    api.ts                 Typed HTTP client and API errors
    hooks.ts               Abortable resource loading
  shared/index.ts          Request schemas, DTOs, and shared constraints
tests/
  server/                  Integration tests against a real replica set
  client/                  Interaction and development configuration tests
scripts/
  local-database.mjs       Local replica set lifecycle helper
  build-server.mjs         Production server bundler
dist/                      Generated, ignored build output
  client/                  Compiled React application and static assets
  server/index.js          Production Node.js entrypoint
package.json               Single dependency manifest and application commands
vite.config.ts             Frontend build and development proxy
vitest.config.ts           Unified test runner
vercel.json                Explicit Container deployment preset
```

The HTTP layer parses untrusted input with strict Zod schemas before invoking the service. The service owns business rules and database transactions. Shared schemas keep frontend and backend validation consistent, while the backend and unique indexes remain authoritative. The API exposes explicit DTOs rather than database documents. CSS Modules keep component styles local.

No repository abstraction is added over the MongoDB driver: the database operations are already small and explicit. `createApp()` accepts its database and logger, enabling integration tests without starting the production server. Application startup validates configuration, connects to MongoDB, creates indexes, and checks transaction support before accepting traffic. Logs use request IDs and omit request bodies, query strings, and contact IDs.

## Data model

| Collection   | Stored data                                                                                              |
| ------------ | -------------------------------------------------------------------------------------------------------- |
| `contacts`   | Names, optional email/phone/company, tag IDs, timestamps, integer version, normalized search/sort fields |
| `tags`       | Display name and normalized unique name                                                                  |
| `activities` | Contact ID, event type, timestamp, changed fields with previous/new values, or tag name                  |

- First name is required. Text is trimmed and blank optional fields are removed from storage.
- Email is optional, lowercased, and protected by a **partial unique index** on `emailNormalized`. Multiple absent emails are allowed. A database collision returns `409 EMAIL_EXISTS` with a field error.
- Phone accepts international numbers with 7–15 digits and common formatting. Duplicate phone numbers are allowed. `phoneDigits` supports formatting-independent searches.
- Tag names are trimmed, Unicode-normalized, and unique without regard to case. Creating an existing name returns the existing tag. Removing a contact's tag leaves the global tag intact.
- Supporting indexes cover stable name/date ordering, company/date filtering, tag/date filtering, and recent activity.

## Directory and interaction rules

- Search matches partial first name, last name, full name, or email without regard to case. Phone-like searches also match normalized digits. Search text is escaped before constructing regular expressions.
- Company is an exact filter; tag is a tag-ID filter. All active conditions are combined with AND.
- Sorting supports first name then last name, or created date, in either direction. Every order includes `_id` as a deterministic tie-breaker. Default: newest first.
- Pagination uses 20 contacts per page. Search, filtering, sorting, and pagination are performed by the API. URL parameters preserve the directory view when returning from a contact.
- Search is debounced by 300ms. Requests are aborted on changes and unmount; late responses cannot overwrite current results.
- Selection is limited to the current page. Page/search/filter/sort changes clear it. Bulk success clears selection; failure retains it for retry. Reloading stale results explicitly clears selection.
- Saving and tag mutations disable duplicate actions. Cancel, in-app navigation, and browser unload protect unsaved edits. Conflict responses preserve the draft until the user explicitly loads the latest version.

## Concurrency and atomicity

Each mutation submits the version it read. The server checks that version and writes with a `{ _id, version }` filter, incrementing the version only for an actual change. A stale operation returns **`409 VERSION_CONFLICT`**. Tags advance the same version, so an old form cannot silently overwrite a contact changed by another action.

Contact changes and their activity records commit in one MongoDB transaction. A form save creates one `CONTACT_UPDATED` event containing every changed field. Individual tag actions create `TAG_ADDED` or `TAG_REMOVED`. No-op saves and redundant tag operations do not change timestamps, versions, or history.

Bulk assignment accepts at most 20 unique `{ id, version }` entries. The batch checks every contact, adds the tag without replacing other fields/tags, and writes an activity only for a changed contact. A stale or missing contact aborts **the entire batch**, including earlier writes and activity. The MongoDB driver's transaction helper retries transient transaction errors; the version check still rejects a stale request after a competing transaction wins. Operations inside each transaction run sequentially.

The detail page shows the latest 20 events in stable newest-first order. No actor is recorded because authentication is out of scope.

## API

Successful entity/list responses use `{ data: ... }`. The contact directory also returns `pagination: { page, pageSize, total, totalPages }`.

| Method | Route                           | Input / behavior                                                        |
| ------ | ------------------------------- | ----------------------------------------------------------------------- |
| GET    | `/api/health`                   | Database readiness                                                      |
| GET    | `/api/contacts`                 | `q`, `company`, `tagId`, `sort`, `page`                                 |
| GET    | `/api/contacts/:id`             | Contact detail                                                          |
| PUT    | `/api/contacts/:id`             | All editable fields plus `version`; omitted optional fields are cleared |
| GET    | `/api/contacts/:id/activity`    | Latest 20 events                                                        |
| GET    | `/api/companies`                | Company filter choices                                                  |
| GET    | `/api/tags`                     | Available tags                                                          |
| POST   | `/api/tags`                     | `{ name }`; idempotent normalized creation                              |
| PUT    | `/api/contacts/:id/tags/:tagId` | `{ version }`; assign tag                                               |
| DELETE | `/api/contacts/:id/tags/:tagId` | `{ version }`; remove tag                                               |
| POST   | `/api/contacts/bulk-tags`       | `{ tagId, contacts: [{ id, version }] }`                                |

Sort values: `created_desc`, `created_asc`, `name_asc`, `name_desc`. IDs must be 24 hexadecimal characters; page numbers are bounded to 1–100,000. Unsupported query/body fields are rejected. Requests are limited to 32KB. API responses are not browser-cached.

Errors use `{ error: { code, message, fields?, requestId } }`. Expected statuses: `400` invalid input, `404` missing resources, `409` duplicate email or stale version, `413` oversized request, and `500` unexpected failure. Internal errors are logged without exposing stack traces to the browser. Security headers are supplied by Helmet.

## Verification

Integration tests cover invalid input/IDs, blank optional fields, case-insensitive email collisions under simultaneous requests, concurrent and stale writes, no-op behavior, activity ordering and limits, literal search, formatted phone search, combined filters, stable sorting/pagination, concurrent tag creation, idempotent assignment/removal, bulk limits, and transactional rollback after partial work.

Frontend interaction tests use Testing Library and jsdom to verify debouncing, late-response protection, history restoration, page-only selection resets, failed bulk retry, conflict draft preservation, explicit latest-version reload, and unsaved navigation/unload protection. They complement a visual browser review; they do not measure responsive layout.

For a manual review:

1. Browse the seeded directory; search by name/email/phone, combine filters, change sort, and paginate.
2. Select contacts, assign a tag, and verify selection reset. Change a filter/page and verify selection is cleared.
3. Edit a contact, save, and inspect activity. Try an invalid email, a duplicate email, and clearing optional values.
4. Open the same contact in two tabs. Save in one; save a different draft in the other. Verify the conflict, retained draft, and explicit reload confirmation.
5. Add/remove a tag. Confirm it remains available globally and that unchanged actions create no history.
6. Make an unsaved edit and navigate away, cancel, or reload. Confirm draft protection.
7. Stop the API to inspect failure states. Restart the application and confirm persisted data.

## Production build and deployment

```sh
npm ci --include=dev
npm run verify
npm start
```

`npm run build` compiles React into `dist/client` and bundles Express into `dist/server/index.js`. `npm start` runs that server, which serves the static assets, handles browser routes such as `/contacts/:id`, and handles `/api` requests. Atlas supplies persistence independently of the application filesystem. For a Node host, use the repository root, build with `npm ci --include=dev && npm run build`, start with `npm start`, and set `HOST=0.0.0.0`, `NODE_ENV=production`, `MONGODB_URI`, `MONGODB_DATABASE`, and `CORS_ORIGIN` to the deployed origin. Let the host supply `PORT`. Use `/api/health` for readiness. Seed the selected Atlas database once through a trusted terminal with the same environment.

A `Dockerfile` is also provided. Build with `docker build -t contact-workspace .`, then run with `docker run --env-file .env -e HOST=0.0.0.0 -e NODE_ENV=production -p 4000:4000 contact-workspace`. A local replica-set URI pointing to `127.0.0.1` does not refer to the host from inside a container; use Atlas for this example.

Deployment and GitHub publication are separate follow-up steps. No hosting account or Atlas credentials are included in this repository.

For Vercel, import the repository root as one **Container** project. `vercel.json` explicitly selects that preset, and the root Dockerfile builds and starts the complete application. Keep container build/start settings at their defaults. Set `PORT=4000` in Vercel so its container routing matches the app, `HOST=0.0.0.0`, `MONGODB_URI` to the Atlas connection string, `MONGODB_DATABASE=contact_workspace`, and `CORS_ORIGIN` to the final HTTPS application origin. `LOG_LEVEL=info` is optional, and the Dockerfile already sets `NODE_ENV=production`. Development-only Vite and local MongoDB settings are unnecessary in production. Container Runtime is currently in Beta; see [Vercel's Container Runtime documentation](https://vercel.com/docs/functions/runtimes/container). After deployment, verify `/api/health`, `/contacts`, and direct loading of a contact detail URL.

## Scale considerations and limitations

This implementation prioritizes correctness and a complete take-home workflow. It does not claim that substring regex search and offset pagination handle millions of contacts efficiently.

- **Millions of contacts per account:** introduce account IDs, authorization, account-prefixed indexes, cursor/keyset pagination, and measured compound indexes for common query combinations. Use Atlas Search or a dedicated search index for substring/text queries. Avoid unbounded distinct company lists; use paginated filter suggestions and rethink exact total counts.
- **Millions of updates per day:** keep transactions short, tune connection pools, partition/archive activity history, monitor contention, and use a transactional outbox for asynchronous side effects. Preserve version checks and unique indexes as consistency boundaries.
- **Frequent searches and filters:** debounce clients, cancel stale requests, add appropriate rate limits, inspect query plans, and cache safe read/reference data with explicit invalidation. Set capacity targets and measure p95/p99 latency under representative data and traffic.
- **Many simultaneous users:** run stateless API replicas behind a load balancer, use managed MongoDB scaling, establish timeouts and retry budgets, centralize observability, and add authentication, tenant isolation, audit actors, and access controls before expanding scope.

Intentional exclusions: authentication, workspaces/tenancy, contact creation/deletion, global tag rename/delete, and full activity pagination. This version assumes trusted access; CORS is not access control. Successful but ambiguously acknowledged network mutations may require reloading to see their committed result; stale versions prevent a retry from overwriting data. Live directory totals and rows are separate reads and may briefly differ during concurrent changes. Phone validation supports common international formatting, not extensions or country-specific numbering rules.

## AI usage

**Tool:** OpenAI Codex / ChatGPT.

**Used for:** requirements review, implementation structure, frontend/backend code, seed data, integration tests, documentation, and verification assistance.

**Suggestion changed:** an initially selected Vitest 3 dependency was replaced with a patched Vitest 4 release after the dependency audit identified advisories. Another explicit design decision was to use MongoDB transactions for contact/activity and bulk changes rather than independent writes that could leave incomplete history or partial batches.

The submitted code should be reviewed and understood by its author. Be prepared to explain the version predicate, partial email index, transaction boundary, and documented scale tradeoffs.
