# Addis Eats ER Diagram

This is the **Addis Eats Module 5 mini-project** ER diagram, based on the current Module 4 application and the Day 77 target relational model. It is not the separate courier-payout exercise diagram, which requires the instructor’s missing 40-row CSV.

The diagram uses Mermaid ER notation and can be reviewed directly in GitHub.

```mermaid
erDiagram
    USERS {
        bigint id PK
        varchar email UK
        text password_hash
        text refresh_hash
        bigint restaurant_id FK
    }

    USER_ROLES {
        bigint user_id PK, FK
        varchar role PK
    }

    RESTAURANTS {
        bigint id PK
        varchar name
        varchar area
        boolean is_open
        bigint image_asset_id FK, UK
    }

    DISHES {
        bigint id PK
        bigint restaurant_id FK
        varchar sku UK
        varchar name
        bigint price_santim
        bigint image_asset_id FK, UK
    }

    ORDERS {
        bigint id PK
        bigint customer_user_id FK
        bigint courier_user_id FK
        bigint restaurant_id FK
        varchar customer_name_snapshot
        varchar area
        varchar status
        varchar payment_method
        varchar telebirr_phone
        bigint delivery_fee_santim
        bigint total_santim
        timestamptz placed_at
    }

    ORDER_ITEMS {
        bigint order_id PK, FK
        bigint dish_id PK, FK
        integer quantity
        varchar dish_name_snapshot
        bigint unit_santim_snapshot
    }

    SUPPORT_MESSAGES {
        bigint id PK
        bigint customer_user_id FK
        text message_text
        timestamptz created_at
        varchar triage_status
        varchar category
        varchar urgency
    }

    SUPPORT_TRIAGE_AUDITS {
        bigint id PK
        bigint support_message_id FK, UK
        varchar prompt_version
        varchar model
        text sent_text
        text raw_output
        varchar reason
        integer in_tokens
        integer out_tokens
        boolean cached
        integer duration_ms
    }

    MEDIA_ASSETS {
        bigint id PK
        varchar storage_key UK
        varchar thumb_key UK
        varchar original_name
        varchar detected_type
        varchar content_type
        bigint size_bytes
        bigint thumb_size_bytes
    }

    USERS ||--o{ USER_ROLES : has
    RESTAURANTS o|--o{ USERS : managed_by
    USERS ||--o{ ORDERS : places
    USERS o|--o{ ORDERS : courier_assignment
    RESTAURANTS ||--o{ DISHES : offers
    RESTAURANTS ||--o{ ORDERS : receives
    ORDERS ||--|{ ORDER_ITEMS : contains
    DISHES ||--o{ ORDER_ITEMS : appears_in
    USERS ||--o{ SUPPORT_MESSAGES : owns
    SUPPORT_MESSAGES ||--o| SUPPORT_TRIAGE_AUDITS : audited_by
    MEDIA_ASSETS o|--o| RESTAURANTS : restaurant_image
    MEDIA_ASSETS o|--o| DISHES : dish_image
```

## Planned payment extension (not in the current API)

The lecture’s teaching diagram includes an optional payment relation. The current capstone does not yet implement a provider settlement ledger, so this is deliberately kept out of the core diagram above. The planned cardinality is:

`ORDERS ||--o| PAYMENTS`

One order has zero or one payment record; every payment record belongs to exactly one order. The future table and its unique provider-reference rule are described in [schema-design.md](./schema-design.md).

## Read the cardinalities aloud

- One user can place zero or many orders; each order has exactly one customer.
- One courier user can be assigned zero or many orders; each order has zero or one courier.
- One restaurant offers zero or many dishes; each dish belongs to exactly one restaurant.
- One order contains one or more order items; each item belongs to one order.
- One dish may appear on zero or many order items; each order item refers to one dish.
