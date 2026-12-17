# Day 74 — Assessment readiness checklist

## Repository and generated contract

- [ ] Clean clone succeeds by following README.md without help from the author.
- [ ] Local Redis is reachable; no Docker prerequisite is assumed.
- [ ] `npm ci` and `npm run build` pass from the Day 73 folder.
- [ ] `npm run export:openapi` produces no diff against committed `openapi.json`.
- [ ] All 24 HTTP operations are represented with route tags, request/response schemas, examples and documented refusal cases.
- [ ] `/docs` can be used with the Bearer Authorize control.

## Logs and privacy

- [ ] One order request is traced through HTTP completion, order creation, confirmation queue, worker start, email delivery and job completion with one requestId.
- [ ] `grep -nE 'eyJ|@|\\+251|\\b09[0-9]{8}\\b' app.log` returns no credentials or contact details.
- [ ] The order payload is not logged; redaction covers authorization headers, passwords, emails, tokens and phone fields.

## Documents

- [ ] DESIGN.md has no unresolved Section 7 rows.
- [ ] GAPS.md contains the accepted limitations and deliberately refused scope.
- [ ] SECURITY.md retains the dated security history.
- [ ] README.md was checked from the perspective of a stranger.
- [ ] The README silent test was performed by an observer; record the result below.

Observer: ____________________    Date: ____________________  
Hesitations/questions: ______________________________________________________  
README corrections made: ___________________________________________________

## Demonstration

- [ ] demo.md commands were run successfully, not just copied.
- [ ] First rehearsal timed: ______
- [ ] Second rehearsal timed: ______ (target under 10 minutes).
- [ ] Fallback repository walkthrough is ready.
- [ ] Six assessment answers have been said aloud.

## Automated checks verified in CI

- [ ] Nest build
- [ ] Jest unit suite
- [ ] OpenAPI export diff
- [ ] Postman collection structure checker
- [ ] 46-call authorization matrix
- [ ] Live dish room isolation check
- [ ] Order-to-worker correlation log check
- [ ] Thirteen security attacks and additional security checks
- [ ] Newman collection: 62 requests / 66 assertions
