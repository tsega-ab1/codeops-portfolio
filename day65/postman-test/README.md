# Addis Eats API — Postman Testing Report

## CodeOps Days 54–65

**Project:** Addis Eats API (NestJS)  
**Testing tool:** Postman  
**Collection:** Addis Eats API Testing (one folder per day, Day 54 to Day 65)  
**Environment:** Addis Eats Local — base URL variable `{{baseUrl}}`  
**Known base URL:** `http://localhost:3000/api`  
**Coverage:** Day 54 through Day 65

**Collection structure (`postman-test/postman/collections`):**

![Postman collection structure - Addis Eats API Testing, one folder per day](images/postman-collection-structure.png)

---

# Day 54 — Orders API

### Test 54.1 — Get All Orders

- **Method:** `GET`
- **Request:** `{{baseUrl}}/orders`
- **Auth:** No authentication was specified.
- **Body:** None
- **Expected response:** `200 OK`
- **Actual response:** `200 OK`
- **Why this response occurred:** The endpoint successfully handled the request and returned the orders collection. HTTP 200 indicates that the read operation completed successfully.
- **Description:** Verifies that the Orders API can retrieve the collection of orders.

**Postman screenshot (request and response — `200 OK`, 8 ms, 2.31 KB):**

![Day 54.1 - Get All Orders returning 200 OK](images/day54_get-all-orders_200.png)

---

# Day 55 — Domain Error Filter

The focused Day 55 tests verified how the API translates domain errors into HTTP responses. The collection folder is **Day 55 - Dishes Api**.

### Test 55.1 — Missing Order

- **Method:** `GET`
- **Request:** `{{baseUrl}}/orders/999`
- **Auth:** No Auth
- **Body:** None
- **Expected response:** `404 Not Found`
- **Actual response:** `404 Not Found`
- **Why this response occurred:** The requested order does not exist. The order-not-found domain error is mapped by the domain error filter to HTTP 404.
- **Description:** Confirms that a missing order is reported as a not-found resource instead of an unhandled server error.

### Test 55.2 — Missing Restaurant

- **Method:** `GET`
- **Request:** `{{baseUrl}}/restaurants/99`
- **Auth:** No Auth
- **Body:** None
- **Expected response:** `404 Not Found`
- **Actual response:** `404 Not Found`
- **Why this response occurred:** Restaurant ID 99 did not identify an existing restaurant. The restaurant-not-found domain error is mapped to HTTP 404.
- **Description:** Verifies consistent not-found handling for restaurant resources.

### Test 55.3 — Missing Dish

- **Method:** `GET`
- **Request:** `{{baseUrl}}/dishes/99`
- **Auth:** No Auth
- **Body:** None
- **Expected response:** `404 Not Found`
- **Actual response:** `404 Not Found`
- **Why this response occurred:** Dish ID 99 did not identify an existing dish. The dish-not-found domain error is mapped to HTTP 404.
- **Description:** Confirms that requests for non-existent dishes return the correct not-found status.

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
- **Actual response:** `400 Bad Request`
- **Why this response occurred:** The request attempted to create a dish using restaurant ID 99, which is unknown to the application. The domain error filter maps the unknown-restaurant domain error to HTTP 400.
- **Description:** Verifies that the API rejects a dish linked to an unknown restaurant and returns a client-error response.

**Day 55 result:** 4 focused tests passed — three `404` responses and one `400` response.

---

# Day 56 — Restaurant-Specific Dishes

### Test 56.1 — Get Dishes for a Restaurant

- **Method:** `GET`
- **Request:** `{{baseUrl}}/restaurants/1/dishes`
- **Params:** None
- **Auth:** Not configured in the request
- **Body:** None
- **Expected response:** `200 OK`
- **Why this response is expected:** Restaurant ID 1 is used to request its associated dishes. A successful request should return the dishes associated with that restaurant.
- **Description:** Checks the restaurant-to-dishes relationship endpoint and verifies that the returned dishes belong to the requested restaurant.

**Postman screenshot (request setup):**

![Day 56.1 - Get Restaurant Dishes request in Postman](images/day56_get-restaurant-dishes.png)

---

# Day 57 — URI Versioning

Five requests from the Day 57 folder are documented below.

### Test 57.1 — Get All Dishes

- **Method:** `GET`
- **Request:** `{{baseUrl}}/dishes`
- **Auth:** Not configured in the request
- **Post-response tests:**
  - `Status code is 200` — response status is 200.
  - `Returns paginated dishes` — `response.data` is an array and `response.meta` exists.
- **Expected response:** `200 OK` with a paginated body (`data` array and `meta` object).
- **Description:** Verifies that the versioned dishes collection returns a paginated list.

**Postman screenshot (request and test script):**

![Day 57.1 - Get All Dishes request and tests](images/day57_get-all-dishes.png)

### Test 57.2 — Reject Unversioned Dishes Route

- **Method:** `GET`
- **Request:** `http://localhost:3000/api/dishes` (full URL, not `{{baseUrl}}`)
- **Post-response test:** `Unversioned route returns 404` — response status is 404.
- **Expected response:** `404 Not Found`
- **Description:** Confirms that the old, unversioned route is no longer served once URI versioning is in place.

**Postman screenshot (request and test script):**

![Day 57.2 - Reject unversioned dishes route](images/day57_reject-unversioned-route.png)

### Test 57.3 — Filter Open Restaurants

- **Method:** `GET`
- **Request:** `{{baseUrl}}/restaurants?isOpen=true`
- **Params:** `isOpen=true`
- **Post-response tests:**
  - `Status code is 200`
  - `Only open restaurants are returned` — `response.data` is an array and every restaurant has `isOpen` equal to `true`
- **Expected response:** `200 OK`, with only open restaurants.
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
- **Description:** Creates a restaurant so the next request can read it back.

**Postman screenshot (request body):**

![Day 57.4 - Create Restaurant request body](images/day57_create-restaurant.png)

### Test 57.5 — Get Created Restaurant

- **Method:** `GET`
- **Request:** `{{baseUrl}}/restaurants/2`
- **Post-response tests:**
  - `Restaurant created successfully` — status is 201.
  - `Location header points to the new restaurant` — `Location` header exists and matches `/restaurants/<digits>`
  - `Created restaurant has the correct name`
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
- **Actual response:** `400 Bad Request`
- **Why this response occurred:** The route expects an order identifier in the required format. The value `boom` is malformed, so the request is rejected as invalid input rather than treated as a valid order lookup.
- **Description:** Verifies that malformed identifiers are handled as client errors.

### Test 58.2 — Dish Does Not Belong to the Selected Restaurant

- **Request:** The final Day 58 test checked a dish/restaurant relationship.
- **Expected response:** `422 Unprocessable Entity`
- **Actual response:** `422 Unprocessable Entity`
- **Why this response occurred:** The submitted operation used a dish that did not belong to the selected restaurant. The application rejected the semantically invalid relationship. HTTP 422 indicates that the request could be understood but could not be processed because of the domain validation rule.
- **Description:** Confirms that the API enforces the business rule connecting a dish to its restaurant.

### Test 58.3 — Invalid TeleBirr Phone Number

- **Method:** `POST`
- **Request:** `{{baseUrl}}/orders`
- **Body:** raw JSON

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
- **Actual response:** `400 Bad Request`
- **Why this response occurred:** The order uses `TELEBIRR` as the payment method with a phone number the API does not accept for that method, so validation rejects the request as invalid input before any order is created.
- **Description:** Verifies that the phone number is validated against the selected payment method.

**Postman screenshot (request and response — `400 Bad Request`):**

![Day 58.3 - Invalid TeleBirr Phone returning 400](images/day58_invalid-telebirr-phone_400.png)

### Test 58.4 — Order From a Closed Restaurant

- **Method:** `POST`
- **Request:** `{{baseUrl}}/orders`
- **Body:** raw JSON

```json
{
  "customer": "Almaz Bekele",
  "area": "Bole",
  "restaurantId": 3,
  "lines": [ { "dishId": 5, "quantity": 1 } ]
}
```

- **Expected response:** `409 Conflict`
- **Actual response:** `409 Conflict`
- **Why this response occurred:** The request is well-formed, but it conflicts with the current state of the system: the selected restaurant (ID 3) is closed and cannot accept orders. HTTP 409 signals that state conflict rather than bad input.
- **Description:** Confirms that orders cannot be placed with a closed restaurant.

**Postman screenshot (request and response — `409 Conflict`):**

![Day 58.4 - Closed Restaurant returning 409](images/day58_closed-restaurant_409.png)

---

# Day 59 — Cross-Cutting Behaviour

The Day 59 session covered request-pipeline behavior (guards, pipes, interceptors, timeout). Observed status codes:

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
- **Actual response:** `408 Request Timeout`
- **Observed behavior:** The request was configured to take approximately 6 seconds, while the timeout limit was approximately 5 seconds.
- **Why this response occurred:** The request exceeded the configured processing time limit. The timeout handling returned HTTP 408 instead of allowing the request to continue indefinitely.
- **Description:** Verifies that the timeout mechanism stops an overly slow request and reports a timeout response.

### Test 59.2 — Unsafe Request ID

- **Method:** `GET`
- **Request:** `{{baseUrl}}/orders`
- **Header:** `X-Request-id: bad id`
- **Description:** Sends a request-ID header containing a space to check how the API handles an unsafe client-supplied correlation ID (for example, rejecting or replacing it rather than echoing it into logs and responses).

**Postman screenshot (request setup):**

![Day 59.2 - Unsafe Request ID request in Postman](images/day59_unsafe-request-id.png)

---

# Day 60 — Logging and Documentation

The Day 60 work covered structured logging and Swagger/OpenAPI documentation.

### Test 60.1 — Swagger OpenAPI Spec

- **Method:** `GET`
- **Request:** `http://localhost:3000/docs-json`
- **Params / Body:** None
- **Expected response:** `200 OK` with the generated OpenAPI document as JSON.
- **Why this check matters:** `/docs-json` serves the machine-readable OpenAPI specification that Swagger UI renders. A valid JSON response shows the API contract (routes, parameters, schemas) is being generated.

**Postman screenshot (request setup):**

![Day 60.1 - Swagger OpenAPI spec request in Postman](images/day60_swagger-openapi-spec.png)

---

# Day 61 — Authentication

The Day 61 work covered authentication endpoints and token-based access.

### Test 61.1 — Login as Customer

- **Method:** `POST`
- **Request:** `{{baseUrl}}/auth/login`
- **Body:** raw JSON with `email` (`almaz@example.et`) and `password` (password redacted)
- **Description:** Authenticates the Almaz customer account and obtains an access token for protected routes.

**Postman screenshot (request body; password redacted):**

![Day 61.1 - Login as Customer request in Postman](images/day61_login-as-customer.png)

**Why this check matters:** Login verifies the credentials and issues the access token that protected endpoints use to identify the caller.

---

# Day 62 — Role-Based Authorization

### Test 62.1 — Login to Obtain a Token

- **Method:** `POST`
- **Request:** `{{baseUrl}}/auth/login`
- **Body:** JSON containing the test user's email and password.
- **User/account used:** Almaz customer account.
- **Actual response:** `200 OK`
- **Why this response occurred:** The supplied login credentials were accepted, so the API successfully authenticated the user and returned a token for subsequent requests.
- **Description:** Obtains a bearer token to use when testing access permissions.

### Test 62.2 — Read Another Customer's Order

- **Method:** `GET`
- **Request:** `{{baseUrl}}/orders/2`
- **Auth:** Bearer Token (token masked)
- **Expected response:** An ownership/permission check should stop a customer from reading an order that belongs to someone else (typically `403 Forbidden`, or `404` if the API hides other customers' orders).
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
- **Actual response:** `200 OK`
- **Why this response occurred:** The health endpoint responded successfully, indicating that the API process was available to handle the health request.
- **Description:** Verifies that the health endpoint is reachable.

**Postman screenshot (request named *Security Headers*):**

![Day 63.1 - Security Headers / health request in Postman](images/day63_security-headers.png)

### Test 63.2 — Security Headers

The security-header check was run on the same `/health` request.

| Header check | Observed result | Meaning |
|---|---|---|
| `X-Content-Type-Options` | `nosniff` | Tells browsers not to guess the response content type. |
| `Content-Security-Policy` | Contains `default-src 'none'` | Applies a restrictive default policy for resource loading. |
| `X-Powered-By` | Absent | Avoids exposing the framework-identification header. |

**Description:** Confirms that the API response includes expected defensive headers and does not expose the `X-Powered-By` header.

---

# Day 64 — File Uploads

### Test 64.1 — Upload Restaurant Image

- **Method:** `POST`
- **Request:** `{{baseUrl}}/restaurants/1/image`
- **Auth:** Configured in the request
- **Body:** `form-data`, key `file` of type **File**. The application accepts JPEG, PNG, or WebP files smaller than 2 MB.
- **Expected response:** `201 Created`
- **Actual response:** `201 Created`
- **Response fields:** `imageUrl`, `thumbUrl`, and `imageName`
- **Why this response occurred:** The upload was accepted and the API created the image resource/record. HTTP 201 indicates successful creation. The returned fields identify the uploaded image and its thumbnail.
- **Description:** Verifies that the image upload flow accepts a supported image and returns references to the uploaded image and thumbnail.

**Postman screenshot (request setup):**

![Day 64.1 - Upload Restaurant Image request in Postman](images/day64_upload-restaurant-image.png)

---

# Day 65 — Notifications

The Day 65 work covered the order notification flow.

### Test 65.1 — Login as Almaz

- **Method:** `POST`
- **Request:** `{{baseUrl}}/auth/login`
- **Body:** JSON with `email` (`almaz@example.et`) and `password` (password redacted)
- **Description:** Obtains a customer token so an order can be placed and the notification flow triggered.

**Postman screenshot (request body; password redacted):**

![Day 65.1 - Login as Almaz request in Postman](images/day65_login-as-almaz.png)

