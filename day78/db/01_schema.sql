-- Day 78 · Addis Eats PostgreSQL schema · PostgreSQL 16
-- Run in a NEW/local teaching database. No DROP statements.
-- IF NOT EXISTS supports reruns; this file is not a migration for old table shapes.

CREATE SCHEMA IF NOT EXISTS addis_eats;
SET search_path = addis_eats, public;
BEGIN;

CREATE TABLE IF NOT EXISTS media_assets (
  id bigint GENERATED ALWAYS AS IDENTITY,
  storage_key text NOT NULL,
  thumb_key text NOT NULL,
  original_name text NOT NULL,
  detected_type text NOT NULL,
  content_type text NOT NULL DEFAULT 'image/webp',
  size_bytes bigint NOT NULL,
  thumb_size_bytes bigint NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT media_assets_pkey PRIMARY KEY (id),
  CONSTRAINT media_assets_storage_key_unique UNIQUE (storage_key),
  CONSTRAINT media_assets_thumb_key_unique UNIQUE (thumb_key),
  CONSTRAINT media_assets_storage_key_nonblank CHECK (length(btrim(storage_key)) > 0),
  CONSTRAINT media_assets_thumb_key_nonblank CHECK (length(btrim(thumb_key)) > 0),
  CONSTRAINT media_assets_size_positive CHECK (size_bytes > 0),
  CONSTRAINT media_assets_thumb_size_positive CHECK (thumb_size_bytes > 0),
  CONSTRAINT media_assets_content_type_webp CHECK (content_type = 'image/webp')
);

CREATE TABLE IF NOT EXISTS restaurants (
  id bigint GENERATED ALWAYS AS IDENTITY,
  name text NOT NULL,
  area text NOT NULL,
  is_open boolean NOT NULL DEFAULT true,
  image_asset_id bigint,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT restaurants_pkey PRIMARY KEY (id),
  CONSTRAINT restaurants_image_asset_unique UNIQUE (image_asset_id),
  CONSTRAINT restaurants_image_asset_fk FOREIGN KEY (image_asset_id)
    REFERENCES media_assets(id) ON DELETE SET NULL,
  CONSTRAINT restaurants_name_nonblank CHECK (length(btrim(name)) >= 2),
  CONSTRAINT restaurants_area_valid CHECK (area IN ('Bole','Kazanchis','Piassa','Megenagna'))
);

CREATE TABLE IF NOT EXISTS users (
  id bigint GENERATED ALWAYS AS IDENTITY,
  email text NOT NULL,
  password_hash text NOT NULL,
  refresh_hash text,
  restaurant_id bigint,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT users_pkey PRIMARY KEY (id),
  CONSTRAINT users_email_unique UNIQUE (email),
  CONSTRAINT users_restaurant_fk FOREIGN KEY (restaurant_id)
    REFERENCES restaurants(id) ON DELETE RESTRICT,
  CONSTRAINT users_email_format CHECK (
    email = lower(email) AND email ~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$'
  ),
  CONSTRAINT users_password_hash_nonblank CHECK (length(password_hash) > 0)
);

CREATE TABLE IF NOT EXISTS user_roles (
  user_id bigint NOT NULL,
  role text NOT NULL,
  CONSTRAINT user_roles_pkey PRIMARY KEY (user_id, role),
  CONSTRAINT user_roles_user_fk FOREIGN KEY (user_id)
    REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT user_roles_value_valid CHECK (role IN ('customer','courier','restaurant','staff'))
);

CREATE TABLE IF NOT EXISTS dishes (
  id bigint GENERATED ALWAYS AS IDENTITY,
  restaurant_id bigint NOT NULL,
  sku text NOT NULL,
  name text NOT NULL,
  price_santim bigint NOT NULL,
  image_asset_id bigint,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT dishes_pkey PRIMARY KEY (id),
  CONSTRAINT dishes_sku_unique UNIQUE (sku),
  CONSTRAINT dishes_image_asset_unique UNIQUE (image_asset_id),
  CONSTRAINT dishes_restaurant_fk FOREIGN KEY (restaurant_id)
    REFERENCES restaurants(id) ON DELETE RESTRICT,
  CONSTRAINT dishes_image_asset_fk FOREIGN KEY (image_asset_id)
    REFERENCES media_assets(id) ON DELETE SET NULL,
  CONSTRAINT dishes_sku_nonblank CHECK (length(btrim(sku)) >= 2),
  CONSTRAINT dishes_name_nonblank CHECK (length(btrim(name)) >= 2),
  CONSTRAINT dishes_price_positive CHECK (price_santim BETWEEN 1 AND 10000000)
);

CREATE TABLE IF NOT EXISTS orders (
  id bigint GENERATED ALWAYS AS IDENTITY,
  customer_user_id bigint NOT NULL,
  courier_user_id bigint,
  restaurant_id bigint NOT NULL,
  customer_name_snapshot text NOT NULL,
  area text NOT NULL,
  status text NOT NULL DEFAULT 'PENDING',
  payment_method text NOT NULL DEFAULT 'CASH',
  telebirr_phone text,
  delivery_fee_santim bigint NOT NULL DEFAULT 0,
  total_santim bigint NOT NULL,
  customer_note text,
  placed_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT orders_pkey PRIMARY KEY (id),
  CONSTRAINT orders_customer_fk FOREIGN KEY (customer_user_id)
    REFERENCES users(id) ON DELETE RESTRICT,
  CONSTRAINT orders_courier_fk FOREIGN KEY (courier_user_id)
    REFERENCES users(id) ON DELETE RESTRICT,
  CONSTRAINT orders_restaurant_fk FOREIGN KEY (restaurant_id)
    REFERENCES restaurants(id) ON DELETE RESTRICT,
  CONSTRAINT orders_customer_name_nonblank CHECK (length(btrim(customer_name_snapshot)) >= 2),
  CONSTRAINT orders_area_valid CHECK (area IN ('Bole','Kazanchis','Piassa','Megenagna')),
  CONSTRAINT orders_status_valid CHECK (status IN ('PENDING','PREPARING','ON_THE_WAY','DELIVERED','CANCELLED')),
  CONSTRAINT orders_payment_method_valid CHECK (payment_method IN ('CASH','TELEBIRR')),
  CONSTRAINT orders_telebirr_phone_required CHECK (payment_method <> 'TELEBIRR' OR telebirr_phone IS NOT NULL),
  CONSTRAINT orders_telebirr_phone_form CHECK (telebirr_phone IS NULL OR telebirr_phone ~ '^\+2519[0-9]{8}$'),
  CONSTRAINT orders_delivery_fee_nonnegative CHECK (delivery_fee_santim >= 0),
  CONSTRAINT orders_total_nonnegative CHECK (total_santim >= 0),
  CONSTRAINT orders_total_covers_delivery_fee CHECK (total_santim >= delivery_fee_santim),
  CONSTRAINT orders_customer_note_length CHECK (customer_note IS NULL OR length(customer_note) <= 500)
);

CREATE TABLE IF NOT EXISTS order_items (
  order_id bigint NOT NULL,
  dish_id bigint NOT NULL,
  quantity integer NOT NULL,
  dish_name_snapshot text NOT NULL,
  unit_santim_snapshot bigint NOT NULL,
  line_total_santim bigint GENERATED ALWAYS AS
    (quantity::bigint * unit_santim_snapshot) STORED,
  CONSTRAINT order_items_pkey PRIMARY KEY (order_id, dish_id),
  CONSTRAINT order_items_order_fk FOREIGN KEY (order_id)
    REFERENCES orders(id) ON DELETE CASCADE,
  CONSTRAINT order_items_dish_fk FOREIGN KEY (dish_id)
    REFERENCES dishes(id) ON DELETE RESTRICT,
  CONSTRAINT order_items_quantity_valid CHECK (quantity BETWEEN 1 AND 20),
  CONSTRAINT order_items_dish_name_nonblank CHECK (length(btrim(dish_name_snapshot)) >= 2),
  CONSTRAINT order_items_unit_price_positive CHECK (unit_santim_snapshot > 0)
);

CREATE TABLE IF NOT EXISTS support_messages (
  id bigint GENERATED ALWAYS AS IDENTITY,
  customer_user_id bigint NOT NULL,
  message_text text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  triage_status text NOT NULL DEFAULT 'PENDING',
  category text,
  urgency text,
  CONSTRAINT support_messages_pkey PRIMARY KEY (id),
  CONSTRAINT support_messages_customer_fk FOREIGN KEY (customer_user_id)
    REFERENCES users(id) ON DELETE RESTRICT,
  CONSTRAINT support_messages_text_valid CHECK (length(btrim(message_text)) BETWEEN 1 AND 1000),
  CONSTRAINT support_messages_triage_status_valid CHECK (triage_status IN ('PENDING','CLASSIFIED','FALLBACK')),
  CONSTRAINT support_messages_category_valid CHECK (
    category IS NULL OR category IN ('DELIVERY_FAILURE','FOOD_QUALITY','PAYMENT','ACCOUNT','OTHER')
  ),
  CONSTRAINT support_messages_urgency_valid CHECK (urgency IS NULL OR urgency IN ('LOW','HIGH'))
);

CREATE TABLE IF NOT EXISTS support_triage_audits (
  id bigint GENERATED ALWAYS AS IDENTITY,
  support_message_id bigint NOT NULL,
  prompt_version text NOT NULL,
  model text NOT NULL,
  sent_text text NOT NULL,
  raw_output text,
  reason text,
  in_tokens integer NOT NULL DEFAULT 0,
  out_tokens integer NOT NULL DEFAULT 0,
  cached boolean NOT NULL DEFAULT false,
  duration_ms integer NOT NULL DEFAULT 0,
  CONSTRAINT support_triage_audits_pkey PRIMARY KEY (id),
  CONSTRAINT support_triage_audits_message_unique UNIQUE (support_message_id),
  CONSTRAINT support_triage_audits_message_fk FOREIGN KEY (support_message_id)
    REFERENCES support_messages(id) ON DELETE CASCADE,
  CONSTRAINT support_triage_audits_prompt_nonblank CHECK (length(prompt_version) > 0),
  CONSTRAINT support_triage_audits_model_nonblank CHECK (length(model) > 0),
  CONSTRAINT support_triage_audits_reason_valid CHECK (
    reason IS NULL OR reason IN ('timeout','budget','provider','not_json','invalid_values')
  ),
  CONSTRAINT support_triage_audits_in_tokens_nonnegative CHECK (in_tokens >= 0),
  CONSTRAINT support_triage_audits_out_tokens_nonnegative CHECK (out_tokens >= 0),
  CONSTRAINT support_triage_audits_duration_nonnegative CHECK (duration_ms >= 0)
);

CREATE OR REPLACE FUNCTION set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = addis_eats, pg_temp
AS $function$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS restaurants_set_updated_at ON restaurants;
CREATE TRIGGER restaurants_set_updated_at BEFORE UPDATE ON restaurants
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
DROP TRIGGER IF EXISTS users_set_updated_at ON users;
CREATE TRIGGER users_set_updated_at BEFORE UPDATE ON users
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
DROP TRIGGER IF EXISTS dishes_set_updated_at ON dishes;
CREATE TRIGGER dishes_set_updated_at BEFORE UPDATE ON dishes
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
DROP TRIGGER IF EXISTS orders_set_updated_at ON orders;
CREATE TRIGGER orders_set_updated_at BEFORE UPDATE ON orders
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

COMMIT;

-- Inspect with psql:
--   \dt addis_eats.*
--   \d+ addis_eats.orders
--   \d+ addis_eats.order_items
