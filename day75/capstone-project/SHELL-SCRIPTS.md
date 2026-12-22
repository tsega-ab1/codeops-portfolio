# Day 75 — Shell Script Guide

This document explains the Bash (`.sh`) scripts included in the Addis Eats capstone project. These scripts are development and testing helpers. They are not part of the NestJS application's runtime.

A shell script is a text file containing terminal commands that Bash executes in sequence. It automates repeatable tasks such as starting test instances, sending HTTP requests, checking expected responses, and running Postman through Newman.

## Script inventory

| Script | Main purpose | Local prerequisites | Main effects |
|---|---|---|---|
| `attack.sh` | Runs the security attack suite in `attack.mjs`. | A configured `.env`; dependencies installed; the NestJS app can build. | Builds the app, starts three local test instances on ports 3057–3059, writes their logs under `/tmp`, runs the attack checks, and stops the started processes on exit. |
| `run-all.sh` | Replays the cases in `expected.md` and checks the expected status, message, standard error fields, and absence of stack traces. | A running local API; `.env` with `SEED_PASSWORD`; seeded staff account; Node.js and curl. | Sends valid and invalid API requests. The valid-order control creates an order, so use a disposable local database. |
| `scripts/authz-matrix.sh` | Checks route access for customer, courier, restaurant, staff, and anonymous callers. | A running local API and Redis; seeded development accounts; `TEST_PASSWORD` or `SEED_PASSWORD`. | Makes 46 authorization checks. It creates and deletes test orders, changes a dish name and order statuses, and logs out the four seeded accounts. Run only against a disposable local database; reset/reseed after the test if you need the original sample state. |
| `scripts/run-postman.sh` | Runs a Postman collection with Newman and exports an HTML report. | Newman and `newman-reporter-htmlextra`; `TEST_PASSWORD`; a local Postman environment file. | Runs the older `postman/addis-eats.postman_collection.json` and writes `reports/api-tests.html`. It does not currently run the Day 75 `Backend Assessment` collection. |

## How to run them

Open a terminal at the capstone project root:

```bash
cd day75/capstone-project
```

Run a script with Bash:

```bash
bash attack.sh
bash run-all.sh
bash scripts/authz-matrix.sh
bash scripts/run-postman.sh
```

The `run-all.sh` script accepts an optional API base URL:

```bash
bash run-all.sh http://127.0.0.1:3000/api/v1
```

The authorization matrix reads `.env` if present and accepts the seed password through the environment:

```bash
TEST_PASSWORD="$SEED_PASSWORD" bash scripts/authz-matrix.sh
```

For the security attack suite, use the optional `--write` flag only when you intentionally want the script to update `SECURITY.md` with the result of that run:

```bash
bash attack.sh --write
```

## Important safety notes

1. Run these scripts only against your own local development environment. Do not point them at shared staging or production.
2. Use disposable development data for `run-all.sh` and especially `scripts/authz-matrix.sh`; they create records or change seeded records as part of their checks.
3. Keep `.env` and real passwords, tokens, and local Postman environments out of Git.
4. The Day 75 Postman artifact is `postman/backend-assessment.postman_collection.json`. The current `scripts/run-postman.sh` still expects the older collection and a local environment file that is not included in this cleaned Day 75 folder. Therefore, do not treat `npm run test:api` as the runner for the Backend Assessment collection until that script and its environment template are deliberately updated.
5. The Backend Assessment collection was separately run in Postman and its owner-confirmed result is recorded in [`reports/report.md`](./reports/report.md). That Postman run is distinct from running the Newman script.

## What each script does not do

- A script does not replace the API source code in `src/`.
- A script does not start the full development stack for every test; the API and Redis prerequisites must be prepared as described above.
- A successful script run proves only the checks implemented by that script, not that every possible behaviour is bug-free.

## Related files

- [`attack.mjs`](./attack.mjs) — security cases called by `attack.sh`.
- [`expected.md`](./expected.md) — request cases used by `run-all.sh`.
- [`scripts/authz-matrix.sh`](./scripts/authz-matrix.sh) — executable role/route matrix.
- [`postman/backend-assessment.postman_collection.json`](./postman/backend-assessment.postman_collection.json) — Day 75 assessment collection.
- [`reports/report.md`](./reports/report.md) — confirmed Postman assessment result.
