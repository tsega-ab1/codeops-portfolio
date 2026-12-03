# Addis Eats API — Postman Testing Report

## CodeOps Days 54–65

**Project:** Addis Eats API (NestJS)  
**Testing tool:** Postman  
**Collection:** Addis Eats API Testing (one folder per day, Day 54 to Day 65)  
**Environment:** Addis Eats Local — base URL variable `{{baseUrl}}`  
**Known base URL:** `http://localhost:3000/api`  
**Coverage:** Day 54 through Day 65

> **Documentation note:** Where an exact request, response body, or result could not be confirmed, it is marked **Not recovered** rather than guessed. Request details marked *(from screenshot)* are read directly from the Postman screenshots in `images/`. Passwords and tokens are redacted.

---

# Day 54 — Orders API

### Test 54.1 — Get All Orders

- **Method:** `GET`
- **Request:** `{{baseUrl}}/orders`
- **Auth:** No authentication was specified.
- **Body:** None
- **Expected response:** `200 OK`
- **Actual response:** `200 OK` — confirmed by the user.
- **Why this response occurred:** The endpoint successfully handled the request and returned the orders collection. HTTP 200 indicates that the read operation completed successfully.
- **Description:** Verifies that the Orders API can retrieve the collection of orders.

**Postman screenshot (request and response — `200 OK`, 8 ms, 2.31 KB):**

![Day 54.1 - Get All Orders returning 200 OK](images/day54_get-all-orders_200.png)

### Other Day 54 tests discussed

The following tests were included in the Day 54 testing plan, but their actual results were not recovered:

| Test | Request | Expected status | Actual status |
|---|---|---:|---|
| Get one order | `GET {{baseUrl}}/orders/1` | 200 | Not recovered |
| Get a missing order | `GET {{baseUrl}}/orders/9999` | 404 | Not recovered |
| Create an order | `POST {{baseUrl}}/orders` | 201 | Not recovered |
| Invalid order data | `POST {{baseUrl}}/orders` with invalid/missing fields | 400 | Not recovered |

**Create-order body used in the test plan:**

```json
{
  "customer": "Tsega Test",
  "area": "Bole",
  "totalSantim": 45000,
  "phone": "0912345678"
}
```

---

# Day 55 — Domain Error Filter

The focused Day 55 tests verified how the API translates domain errors into HTTP responses. The collection folder is **Day 55 - Dishes Api**.

### Test 55.1 — Missing Order

- **Method:** `GET`
- **Request:** `{{baseUrl}}/orders/999`
- **Auth:** No Auth
- **Body:** None
- **Expected response:** `404 Not Found`
- **Actual response:** `404 Not Found` — passed.
- **Why this response occurred:** The requested order does not exist. The order-not-found domain error is mapped by the domain error filter to HTTP 404.
- **Description:** Confirms that a missing order is reported as a not-found resource instead of an unhandled server error.

**Postman screenshot:** _Screenshot not yet attached._

### Test 55.2 — Missing Restaurant

- **Method:** `GET`
- **Request:** `{{baseUrl}}/restaurants/99`
- **Auth:** No Auth
- **Body:** None
- **Expected response:** `404 Not Found`
- **Actual response:** `404 Not Found` — passed.
- **Why this response occurred:** Restaurant ID 99 did not identify an existing restaurant. The restaurant-not-found domain error is mapped to HTTP 404.
- **Description:** Verifies consistent not-found handling for restaurant resources.

**Postman screenshot:** _Screenshot not yet attached._

### Test 55.3 — Missing Dish

- **Method:** `GET`
- **Request:** `{{baseUrl}}/dishes/99`
- **Auth:** No Auth
- **Body:** None
- **Expected response:** `404 Not Found`
- **Actual response:** `404 Not Found` — passed.
- **Why this response occurred:** Dish ID 99 did not identify an existing dish. The dish-not-found domain error is mapped to HTTP 404.
- **Description:** Confirms that requests for non-existent dishes return the correct not-found status.

**Postman screenshot:** _Screenshot not yet attached._

### Test 55.4 — Dish References an Unknown Restaurant

- **Method:** `POST`
- **Request:** `{{baseUrl}}/dishes`
- **Auth:** No Auth
- **Body:** raw JSON

```json
{
  "name": "Ghost Dish",
  "priceSantim": 15000,
  "restaurantId": 99
}
```

- **Expected response:** `400 Bad Request`
- **Actual response:** `400 Bad Request` — passed.
- **Why this response occurred:** The request attempted to create a dish using restaurant ID 99, which is unknown to the application. The domain error filter maps the unknown-restaurant domain error to HTTP 400.
- **Description:** Verifies that the API rejects a dish linked to an unknown restaurant and returns a client-error response.

**Postman screenshot:** _Screenshot not yet attached._

**Day 55 result:** 4 focused tests passed — three `404` responses and one `400` response.

---

# Day 56 — Restaurant-Specific Dishes

### Test 56.1 — Get Dishes for a Restaurant

- **Method:** `GET`
- **Request:** `{{baseUrl}}/restaurants/1/dishes` *(from screenshot)*
- **Params:** None *(from screenshot)*
- **Auth:** Not configured in the request *(from screenshot)*
- **Body:** None
- **Expected response:** `200 OK`
- **Actual response:** Not recovered.
- **Why this response is expected:** Restaurant ID 1 is used to request its associated dishes. A successful request should return the dishes associated with that restaurant.
- **Description:** Checks the restaurant-to-dishes relationship endpoint and verifies that the returned dishes belong to the requested restaurant.

**Postman screenshot (request setup):**

![Day 56.1 - Get Restaurant Dishes request in Postman](images/day56_get-restaurant-dishes.png)

---

# Day 57 — URI Versioning

Five requests from the Day 57 folder are documented below. Request details and the assertions in each **After response** script are read from the screenshots; actual status codes from the runs were not recovered.

### Test 57.1 — Get All Dishes

- **Method:** `GET`
- **Request:** `{{baseUrl}}/dishes`
- **Auth:** Not configured in the request
- **Post-response tests (from screenshot):**
  - `Status code is 200` — response status is 200.
  - `Returns paginated dishes` — `response.data` is an array and `response.meta` exists.
- **Expected response:** `200 OK` with a paginated body (`data` array and `meta` object).
- **Actual response:** Not recovered.
- **Description:** Verifies that the versioned dishes collection returns a paginated list.

**Postman screenshot (request and test script):**

![Day 57.1 - Get All Dishes request and tests](images/day57_get-all-dishes.png)

### Test 57.2 — Reject Unversioned Dishes Route

- **Method:** `GET`
- **Request:** `http://localhost:3000/api/dishes` (full URL, not `{{baseUrl}}`) *(from screenshot)*
- **Post-response test (from screenshot):** `Unversioned route returns 404` — response status is 404.
- **Expected response:** `404 Not Found`
- **Actual response:** Not recovered.
- **Description:** Confirms that the old, unversioned route is no longer served once URI versioning is in place.

**Postman screenshot (request and test script):**

![Day 57.2 - Reject unversioned dishes route](images/day57_reject-unversioned-route.png)

### Test 57.3 — Filter Open Restaurants

- **Method:** `GET`
- **Request:** `{{baseUrl}}/restaurants?isOpen=true`
- **Params:** `isOpen=true`
- **Post-response tests (from screenshot):**
  - `Status code is 200`
  - `Only open restaurants are returned` — `response.data` is an array and every restaurant has `isOpen` equal to `true`.
- **Expected response:** `200 OK`, with only open restaurants.
- **Actual response:** Not recovered.
- **Description:** Verifies the `isOpen` query-parameter filter on the restaurants collection.

**Postman screenshot (request and test script):**

![Day 57.3 - Filter open restaurants](images/day57_filter-open-restaurants.png)

### Test 57.4 — Create Restaurant

- **Request:** `{{baseUrl}}/restaurants`
- **Body:** raw JSON

```json
{
  "name": "Postman Test Restaurant",
  "area": "Bole",
  "isOpen": true
}
```

- **Post-response tests:** Present (Scripts tab is marked).
- **Expected response:** `201 Created`
- **Actual response:** Not recovered.
- **Description:** Creates a restaurant so the next request can read it back.

**Postman screenshot (request body):**

![Day 57.4 - Create Restaurant request body](images/day57_create-restaurant.png)

### Test 57.5 — Get Created Restaurant

- **Method:** `GET`
- **Request:** `{{baseUrl}}/restaurants/2`
- **Post-response tests (from screenshot, partially visible):**
  - `Restaurant created successfully` — status is 201.
  - `Location header points to the new restaurant` — `Location` header exists and matches `/restaurants/<digits>`.
  - `Created restaurant has the correct name` — further assertions below the visible area.
- **Actual response:** Not recovered.
- **Description:** Reads back the restaurant created in 57.4 and checks the creation response contract (status, `Location` header, name).

**Postman screenshot (request and test script):**

![Day 57.5 - Get Created Restaurant tests](images/day57_get-created-restaurant.png)

---

# Day 58 — Validation and Errors

### Test 58.1 — Malformed Order ID

- **Method:** `GET`
- **Request:** `{{baseUrl}}/orders/boom`
- **Auth:** No Auth
- **Body:** None
- **Expected response:** `400 Bad Request`
- **Actual response:** `400 Bad Request` — confirmed.
- **Why this response occurred:** The route expects an order identifier in the required format. The value `boom` is malformed, so the request is rejected as invalid input rather than treated as a valid order lookup.
- **Description:** Verifies that malformed identifiers are handled as client errors.

**Postman screenshot:** _Screenshot not yet attached._

### Test 58.2 — Dish Does Not Belong to the Selected Restaurant

- **Method:** Not recovered
- **Request:** The final Day 58 test checked a dish/restaurant relationship.
- **Auth / Body:** Exact request details not recovered.
- **Expected response:** `422 Unprocessable Entity`
- **Actual response:** `422 Unprocessable Entity` — confirmed.
- **Why this response occurred:** The submitted operation used a dish that did not belong to the selected restaurant. The application rejected the semantically invalid relationship. HTTP 422 indicates that the request could be understood but could not be processed because of the domain validation rule.
- **Description:** Confirms that the API enforces the business rule connecting a dish to its restaurant.

**Postman screenshot:** _Screenshot not yet attached._

### Test 58.3 — Invalid TeleBirr Phone Number

- **Method:** `POST` *(from screenshot)*
- **Request:** `{{baseUrl}}/orders` *(from screenshot)*
- **Body:** raw JSON *(from screenshot, partially visible)*

```json
{
  "customer": "Almaz Bekele",
  "area": "Bole",
  "restaurantId": 1,
  "paymentMethod": "TELEBIRR",
  "phone": "0812345678",
  "lines": [ { "dishId": 1, ... } ]
}
```

- **Expected response:** `400 Bad Request`
- **Actual response:** `400 Bad Request` — confirmed *(from screenshot: 197 ms, 420 B)*.
- **Why this response occurred:** The order uses `TELEBIRR` as the payment method with a phone number the API does not accept for that method, so validation rejects the request as invalid input before any order is created. The response body was not stored in the screenshot.
- **Description:** Verifies that the phone number is validated against the selected payment method.

**Postman screenshot (request and response — `400 Bad Request`):**

![Day 58.3 - Invalid TeleBirr Phone returning 400](images/day58_invalid-telebirr-phone_400.png)

### Test 58.4 — Order From a Closed Restaurant

- **Method:** `POST` *(from screenshot)*
- **Request:** `{{baseUrl}}/orders` *(from screenshot)*
- **Body:** raw JSON *(from screenshot, partially visible)*

```json
{
  "customer": "Almaz Bekele",
  "area": "Bole",
  "restaurantId": 3,
  "lines": [ { "dishId": 5, "quantity": 1 } ]
}
```

- **Expected response:** `409 Conflict`
- **Actual response:** `409 Conflict` — confirmed *(from screenshot: 5 ms, 402 B)*.
- **Why this response occurred:** The request is well-formed, but it conflicts with the current state of the system: the selected restaurant (ID 3) is closed and cannot accept orders. HTTP 409 signals that state conflict rather than bad input. The response body was not stored in the screenshot.
- **Description:** Confirms that orders cannot be placed with a closed restaurant.

**Postman screenshot (request and response — `409 Conflict`):**

![Day 58.4 - Closed Restaurant returning 409](images/day58_closed-restaurant_409.png)

---

# Day 59 — Cross-Cutting Behaviour

The Day 59 session covered request-pipeline behavior (guards, pipes, interceptors, timeout). The recovered notes confirm these observed status codes:

| Test area | Actual status | What the result demonstrates |
|---|---:|---|
| Unauthorized request | 401 | The request was not authenticated or did not provide valid credentials. |
| Forbidden request | 403 | The request was recognized but did not have the required permission. |
| Successful no-content response | 204 | The operation succeeded and intentionally returned no response body. |
| Successful request | 200 | The request passed the relevant checks and completed successfully. |
| Invalid input | 400 | The request was rejected because its input was invalid. |

### Test 59.1 — Request Timeout

- **Method:** `GET`
- **Request:** `{{baseUrl}}/debug/slow?ms=6000`
- **Auth:** No Auth
- **Header:** `x-api-key: STAFF_API_KEY`
- **Expected response:** `408 Request Timeout`
- **Actual response:** `408 Request Timeout` — confirmed.
- **Observed behavior:** The request was configured to take approximately 6 seconds, while the timeout limit was approximately 5 seconds.
- **Why this response occurred:** The request exceeded the configured processing time limit. The timeout handling returned HTTP 408 instead of allowing the request to continue indefinitely.
- **Description:** Verifies that the timeout mechanism stops an overly slow request and reports a timeout response.

**Postman screenshot:** _Screenshot not yet attached._

### Test 59.2 — Unsafe Request ID

- **Method:** `GET`
- **Request:** `{{baseUrl}}/orders` *(from screenshot)*
- **Header:** `X-Request-id: bad id` *(from screenshot)*
- **Actual response:** Not recovered.
- **Description:** Sends a request-ID header containing a space to check how the API handles an unsafe client-supplied correlation ID (for example, rejecting or replacing it rather than echoing it into logs and responses).

**Postman screenshot (request setup):**

![Day 59.2 - Unsafe Request ID request in Postman](images/day59_unsafe-request-id.png)

**Other Day 59 evidence:** _Screenshot not yet attached._ Screenshots for the 401, 403, 204, 200, and 400 tests are still to be attached.

---

# Day 60 — Logging and Documentation

The Day 60 work covered structured logging and Swagger/OpenAPI documentation.

### Test 60.1 — Swagger OpenAPI Spec

- **Method:** `GET`
- **Request:** `http://localhost:3000/docs-json` *(from screenshot)*
- **Params / Body:** None
- **Expected response:** `200 OK` with the generated OpenAPI document as JSON.
- **Actual response:** Not recovered.
- **Why this check matters:** `/docs-json` serves the machine-readable OpenAPI specification that Swagger UI renders. A valid JSON response shows the API contract (routes, parameters, schemas) is being generated.

**Postman screenshot (request setup):**

![Day 60.1 - Swagger OpenAPI spec request in Postman](images/day60_swagger-openapi-spec.png)

**Structured-logging evidence (server log output):** _Screenshot not yet attached._

---

# Day 61 — Authentication

The Day 61 work covered authentication endpoints and token-based access.

### Test 61.1 — Login as Customer

- **Method:** `POST`
- **Request:** `{{baseUrl}}/auth/login` *(from screenshot)*
- **Body:** raw JSON with `email` (`almaz@example.et`) and `password` *(password redacted)*
- **Actual response:** Not recovered.
- **Description:** Authenticates the Almaz customer account and obtains an access token for protected routes.

**Postman screenshot (request body; password redacted):**

![Day 61.1 - Login as Customer request in Postman](images/day61_login-as-customer.png)

### Other Day 61 tests

| Test | Purpose | Actual status |
|---|---|---|
| Register | Create an account | Not recovered |
| Login | Authenticate and obtain a token | Not recovered |
| Access current user (`me`) | Verify an authenticated user's identity | Not recovered |
| Access protected route without valid authentication | Verify rejection of unauthenticated access | 401 was part of the authentication testing history; exact Day 61 association not confirmed |

**Why these checks matter:** Registration creates an account, login verifies credentials and issues an access token, and protected endpoints use the token to identify the caller.

---

# Day 62 — Role-Based Authorization

### Test 62.1 — Login to Obtain a Token

- **Method:** `POST`
- **Request:** `{{baseUrl}}/auth/login`
- **Body:** JSON containing the test user's email and password.
- **User/account used:** Almaz customer account.
- **Actual response:** `200 OK` — confirmed.
- **Why this response occurred:** The supplied login credentials were accepted, so the API successfully authenticated the user and returned a token for subsequent requests.
- **Description:** Obtains a bearer token to use when testing access permissions.

**Postman screenshot:** _Screenshot not yet attached._

### Test 62.2 — Read Another Customer's Order

- **Method:** `GET`
- **Request:** `{{baseUrl}}/orders/2` *(from screenshot)*
- **Auth:** Bearer Token *(token masked in the screenshot)*
- **Expected response:** An ownership/permission check should stop a customer from reading an order that belongs to someone else (typically `403 Forbidden`, or `404` if the API hides other customers' orders).
- **Actual response:** Not recovered.
- **Description:** Authenticated as the Almaz customer, requests order 2 to verify that customers cannot read other customers' orders.

**Postman screenshot (request setup):**

![Day 62.2 - Read Another Customer Order request in Postman](images/day62_read-another-customer-order.png)

**Why authorization responses matter:** Authentication establishes who the caller is; authorization checks whether that authenticated caller is allowed to perform the requested action. A `403` response indicates that the caller lacks the required permission.

---

# Day 63 — API Security

### Test 63.1 — Health Check

- **Method:** `GET`
- **Request:** `{{baseUrl}}/health`
- **Auth:** No Auth
- **Body:** None
- **Expected response:** `200 OK`
- **Actual response:** `200 OK` — confirmed.
- **Why this response occurred:** The health endpoint responded successfully, indicating that the API process was available to handle the health request.
- **Description:** Verifies that the health endpoint is reachable.

**Postman screenshot (request setup — request named *Security Headers*):**

![Day 63.1 - Security Headers / health request in Postman](images/day63_security-headers.png)

### Test 63.2 — Security Headers

The user confirmed that the security-header check was completed on the same `/health` request.

| Header check | Observed result | Meaning |
|---|---|---|
| `X-Content-Type-Options` | `nosniff` | Tells browsers not to guess the response content type. |
| `Content-Security-Policy` | Contains `default-src 'none'` | Applies a restrictive default policy for resource loading. |
| `X-Powered-By` | Absent | Avoids exposing the framework-identification header. |

**Description:** Confirms that the API response includes expected defensive headers and does not expose the `X-Powered-By` header.

**Postman screenshot (response headers):** _Screenshot not yet attached._

---

# Day 64 — File Uploads

### Test 64.1 — Upload Restaurant Image

- **Method:** `POST` *(from screenshot)*
- **Request:** `{{baseUrl}}/restaurants/1/image` *(from screenshot)*
- **Auth:** Configured in the request *(from screenshot)*
- **Body:** `form-data`, key `file` of type **File** *(from screenshot)*. The application accepts JPEG, PNG, or WebP files smaller than 2 MB.
- **Expected response:** `201 Created`
- **Actual response:** `201 Created` — confirmed.
- **Response fields confirmed:** `imageUrl`, `thumbUrl`, and `imageName`.
- **Why this response occurred:** The upload was accepted and the API created the image resource/record. HTTP 201 indicates successful creation. The returned fields identify the uploaded image and its thumbnail.
- **Description:** Verifies that the image upload flow accepts a supported image and returns references to the uploaded image and thumbnail.

**Postman screenshot (request setup):**

![Day 64.1 - Upload Restaurant Image request in Postman](images/day64_upload-restaurant-image.png)

---

# Day 65 — Notifications (Email)

The Day 65 work covered the order email/notification flow.

### Test 65.1 — Login as Almaz

- **Method:** `POST`
- **Request:** `{{baseUrl}}/auth/login` *(from screenshot)*
- **Body:** JSON with `email` (`almaz@example.et`) and `password` *(password redacted)*
- **Actual login status:** Not recovered.
- **Description:** Obtains a customer token so an order can be placed and the notification flow triggered.

**Postman screenshot (request body; password redacted):**

![Day 65.1 - Login as Almaz request in Postman](images/day65_login-as-almaz.png)

### Test 65.2 — Order Email / Notification

The exact Day 65 email/notification request, actual status code, and response body were not recovered.

**Why this feature is tested:** Email/notification functionality verifies that the application can trigger an external communication action after the relevant order event. A successful API response alone may not prove email delivery; the notification output/log or test inbox should also be checked.

**Postman / terminal / email screenshots:** _Screenshot not yet attached._

---

# Overall Test Summary

| Day | Feature area | Confirmed actual results | Screenshots attached |
|---|---|---|---|
| 54 | Orders API | `GET /orders` → 200 (response screenshot) | 1 |
| 55 | Domain error filter | 404, 404, 404, 400 — all 4 focused tests passed | 0 |
| 56 | Restaurant dishes | Request documented; actual result not recovered | 1 |
| 57 | URI versioning | 5 requests documented; actual results not recovered | 5 |
| 58 | Validation and domain rules | 400 (malformed ID), 422, 400 (TeleBirr phone), 409 (closed restaurant) | 2 |
| 59 | Cross-cutting behaviour | 401, 403, 204, 200, 400 observed; timeout test → 408 | 1 |
| 60 | Logging and Swagger | `/docs-json` request documented; result not recovered | 1 |
| 61 | Authentication | Login request documented; results not recovered | 1 |
| 62 | Role-based authorization | Almaz login → 200 | 1 |
| 63 | API security | Health check → 200; security headers confirmed | 1 |
| 64 | File uploads | 201; `imageUrl`, `thumbUrl`, `imageName` returned | 1 |
| 65 | Notifications | Login request documented; email result not recovered | 1 |

## Screenshot checklist

- [x] Day 54 — Orders API (request and 200 response)
- [ ] Day 55 — Four DomainErrorFilter tests
- [x] Day 56 — Restaurant dishes (request)
- [x] Day 57 — URI versioning (5 requests)
- [ ] Day 58 — TeleBirr 400 and closed-restaurant 409 attached; malformed ID and dish/restaurant 422 still to add
- [ ] Day 59 — Guard, pipe, no-content, and timeout results (unsafe request ID request attached)
- [x] Day 60 — Swagger request (logging evidence still to add)
- [x] Day 61 — Login request (register and `me` still to add)
- [ ] Day 62 — Role-based access results (requests attached)
- [x] Day 63 — Health request (response headers still to add)
- [x] Day 64 — Image upload request (201 response still to add)
- [ ] Day 65 — Email/notification evidence (login request attached)

---

## Notes

1. Each screenshot sits directly below its matching test.
2. Passwords and tokens are redacted or masked in every screenshot.
3. Do not treat an expected status as an actual result unless the Postman response confirms it.

