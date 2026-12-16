-- ============================================================================
--  سایت رستوران — اسکیمای دیتابیس Cloudflare D1 (SQLite)
--  اجرا:  npx wrangler d1 execute restaurant-db --remote --file=schema.sql
--  امن برای اجرای دوباره؛ داده‌ها را پاک نمی‌کند.
--  مرورگر هیچ‌وقت مستقیم به دیتابیس دسترسی ندارد؛ فقط Worker (public/_worker.js).
-- ============================================================================

CREATE TABLE IF NOT EXISTS categories (
  id      TEXT PRIMARY KEY,
  name_fa TEXT NOT NULL,
  name_en TEXT NOT NULL,
  sort    INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS items (
  id          TEXT PRIMARY KEY,
  category_id TEXT NOT NULL REFERENCES categories(id),
  name_fa     TEXT NOT NULL DEFAULT '',
  name_en     TEXT NOT NULL DEFAULT '',
  desc_fa     TEXT NOT NULL DEFAULT '',
  desc_en     TEXT NOT NULL DEFAULT '',
  price       INTEGER NOT NULL CHECK (price BETWEEN 0 AND 1000000000),
  cost        INTEGER NOT NULL DEFAULT 0 CHECK (cost BETWEEN 0 AND 1000000000),
  available   INTEGER NOT NULL DEFAULT 1,
  archived    INTEGER NOT NULL DEFAULT 0,          -- حذف نرم: از منو می‌رود ولی در گزارش‌ها می‌ماند
  created_at  TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS dining_tables (
  id         TEXT PRIMARY KEY,
  number     INTEGER NOT NULL UNIQUE CHECK (number BETWEEN 1 AND 999),
  label      TEXT NOT NULL DEFAULT '',
  access_key TEXT NOT NULL,                       -- کلید مخفی داخل لینک QR؛ با «تعویض کلید» عوض می‌شود
  active     INTEGER NOT NULL DEFAULT 1,
  qr_image   TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS orders (
  id                TEXT PRIMARY KEY,
  client_request_id TEXT NOT NULL UNIQUE,
  table_id          TEXT REFERENCES dining_tables(id) ON DELETE SET NULL,
  table_number      INTEGER NOT NULL,
  customer_name     TEXT NOT NULL DEFAULT '',
  note              TEXT NOT NULL DEFAULT '',
  status            TEXT NOT NULL DEFAULT 'pending_payment' CHECK (status IN ('pending_payment','active','delivered')),
  receipt_number    TEXT,
  total             INTEGER NOT NULL DEFAULT 0,
  created_at        TEXT NOT NULL,
  paid_at           TEXT,
  delivered_at      TEXT
);
CREATE INDEX IF NOT EXISTS orders_status_idx ON orders (status, paid_at);
CREATE INDEX IF NOT EXISTS orders_delivered_idx ON orders (status, delivered_at);
CREATE INDEX IF NOT EXISTS orders_table_idx ON orders (table_id, status, created_at);

CREATE TABLE IF NOT EXISTS order_items (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id   TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  item_id    TEXT REFERENCES items(id) ON DELETE SET NULL,
  name_fa    TEXT NOT NULL,
  name_en    TEXT NOT NULL,
  qty        INTEGER NOT NULL CHECK (qty BETWEEN 1 AND 20),
  unit_price INTEGER NOT NULL,
  unit_cost  INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS order_items_order_idx ON order_items (order_id);
CREATE INDEX IF NOT EXISTS order_items_item_idx ON order_items (item_id);

CREATE TABLE IF NOT EXISTS payments (
  id          TEXT PRIMARY KEY,
  order_id    TEXT NOT NULL REFERENCES orders(id),
  provider    TEXT NOT NULL,
  authority   TEXT NOT NULL UNIQUE,
  amount      INTEGER NOT NULL,
  status      TEXT NOT NULL DEFAULT 'started' CHECK (status IN ('started','paid','failed','duplicate')),
  ref_id      TEXT,
  created_at  TEXT NOT NULL,
  verified_at TEXT
);
CREATE INDEX IF NOT EXISTS payments_order_idx ON payments (order_id);

-- شماره‌ی رسید (RC-10001, RC-10002, ...)
CREATE TABLE IF NOT EXISTS counters (k TEXT PRIMARY KEY, v INTEGER NOT NULL);
INSERT OR IGNORE INTO counters (k, v) VALUES ('receipt', 10000);

-- نشست‌های مدیر/آشپز (فقط هش توکن ذخیره می‌شود)
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  role       TEXT NOT NULL,
  pw_tag     TEXT NOT NULL,      -- با عوض کردن رمز، همه‌ی نشست‌های قبلی خودکار باطل می‌شوند
  expires_at INTEGER NOT NULL
);

-- محدودیت حدس رمز (هر IP حداکثر ۱۰ تلاش ناموفق در ۱۵ دقیقه)
CREATE TABLE IF NOT EXISTS login_fails (ip TEXT NOT NULL, at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS login_fails_idx ON login_fails (ip, at);
