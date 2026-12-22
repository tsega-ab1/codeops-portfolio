# Day 74 — Assessment readiness checklist

## Repository and generated contract

- [ ] Clean clone succeeds by following README.md without help from the author.
- [ ] Local Redis is reachable; no Docker prerequisite is assumed.
- [ ] `npm ci` and `npm run build` pass from the Day 75 project folder.
- [ ] `npm run export:openapi` produces no diff against committed `openapi.json`.
- [x] All 27 HTTP operations are represented with route tags, request/response schemas, examples and documented refusal cases.
- [ ] `/docs` can be used with the Bearer Authorize control.

## Logs and privacy

- [ ] One order request is traced through HTTP completion, order creation, confirmation queue, worker start, email delivery and job completion with one requestId.
- [ ] `grep -nE 'eyJ|@|\+251|\b09[0-9]{8}\b' app.log` returns no credentials or contact details.
- [ ] The order payload is not logged; redaction covers authorization headers, passwords, emails, tokens and phone fields.

## Documents

- [x] DESIGN.md has no unresolved Section 7 rows.
- [x] GAPS.md contains the accepted limitations and deliberately refused scope.
- [x] SECURITY.md retains the dated security history.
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

## Automated checks verified in CI — Day 74 run #69

- [x] Nest build and shell/Node script syntax
- [x] Jest unit suite — 26 suites / 292 tests
- [x] Generated OpenAPI matches committed 27-operation contract
- [x] Postman collection structure checker
- [x] 46-call authorization matrix — zero failures
- [x] Live dish room isolation check
- [x] Order-to-worker correlation log check — one requestId throughout, no token/email/phone leakage
- [x] Thirteen security attacks and additional security checks
- [x] Newman collection — 62 requests / 66 assertions / zero failures

CI evidence: [Day 74 GitHub Actions run #69](https://github.com/tsega-ab1/codeops-portfolio/actions/runs/50049122097)

## Manual checks — do not tick until performed

- [ ] A classmate/observer follows README.md in silence and reaches the green suite.
- [ ] First eight-step rehearsal is timed.
- [ ] Second eight-step rehearsal is timed; target under 10 minutes.
- [ ] Six assessment answers have been said aloud.
- [ ] The exact demo commands needed for the presentation have been run on the presentation laptop.
