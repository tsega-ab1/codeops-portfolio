# Addis Eats API — Backend Capstone (Day 74)

NestJS and TypeScript backend for the Addis Eats food-delivery capstone. It provides authentication, restaurant and menu browsing, orders, image uploads, support messages, background notifications and selected Socket.IO events.

## Requirements

- Node.js and npm
- Redis running locally
- Docker is not required

## Run locally

From the portfolio repository root:

```bash
cd day74/addis-eats-api
npm ci
cp .env.example .env
```

Edit `.env` and set three values:

- `JWT_ACCESS_SECRET`: a unique secret of at least 32 characters
- `JWT_REFRESH_SECRET`: a different unique secret of at least 32 characters
- `SEED_PASSWORD`: a password of at least 10 characters for the development accounts

Generate a secret with:

```bash
node -p "require('crypto').randomBytes(48).toString('hex')"
```

Start Redis in one terminal and confirm it responds:

```bash
sudo systemctl start redis-server
redis-cli ping
```

If Redis has no system service, run `redis-server` in its own terminal. Then start the API:

```bash
npm run start:dev
```

Development users and sample records are created when the API starts. They are held in memory, so they reset when the process restarts. There is no separate `npm run seed` command.

## Open the API

- Swagger UI: [http://127.0.0.1:3000/docs](http://127.0.0.1:3000/docs)
- API base URL: `http://127.0.0.1:3000/api/v1`

The five development accounts are `staff@example.et`, `almaz@example.et`, `dawit@example.et`, `kebede@example.et` and `abyssinia@example.et`. They all use the local `SEED_PASSWORD`. Never reuse these credentials outside your local development environment.

## Verify

Run the build and unit tests:

```bash
npm run build
npm test -- --runInBand
```

Check the Postman collection structure and confirm the committed OpenAPI file is reproducible:

```bash
npm run test:api:check
npm run export:openapi
git diff -- openapi.json
```

For the live request-to-worker trace, open a second terminal in this folder and load the local settings:

```bash
set -a
. ./.env
set +a
export TEST_PASSWORD="$SEED_PASSWORD"
export BASE_URL="http://127.0.0.1:3000/api/v1"
export APP_LOG="/tmp/addis-eats-day74.log"
node scripts/log-correlation-demo.mjs
```

For the full Newman run, install Newman and its HTML reporter, then prepare the ignored local environment file:

```bash
npm install -g newman newman-reporter-htmlextra
cp postman/local.postman_environment.example.json postman/local.postman_environment.json
```

With the API still running and `TEST_PASSWORD` exported as above:

```bash
npm run test:api
```

The authorization, upload/security and Postman checks can create or cancel test records and consume rate-limit buckets. Run them only against your own local development API, never shared staging or production.

## Assessment files

- [DESIGN.md](DESIGN.md) — architecture, data model, endpoint contract and decisions.
- [GAPS.md](GAPS.md) — accepted limitations and deliberately deferred scope.
- [SECURITY.md](SECURITY.md) — dated security audit evidence.
- [docs/day74-closure-record.md](docs/day74-closure-record.md) — completed design closure and CI evidence.
- [openapi.json](openapi.json) — committed generated API contract.
- [demo.md](demo.md) — eight-step demonstration and six prepared answers.
- [day74-checklist.md](day74-checklist.md) — verification, silent README test and rehearsal record.
- [docs/implementation-history.md](docs/implementation-history.md) — longer historical technical notes.

Day 74 CI run [#69 passed](https://github.com/tsega-ab1/codeops-portfolio/actions/runs/50049122097), including the build, 292 unit tests, generated OpenAPI comparison, the request-to-worker trace and the 62-request / 66-assertion Newman run. The observer test and timed human rehearsals are manual; record them in `day74-checklist.md` only after they are actually performed.
