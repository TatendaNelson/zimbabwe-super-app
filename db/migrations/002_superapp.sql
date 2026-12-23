-- 002_superapp.sql — Multi-vertical Zimbabwe Super App (food, groceries, retail, services, parcel)
-- Safe to run on a fresh database or on top of an existing 001_init.sql database.

ALTER TABLE restaurants
  ADD COLUMN IF NOT EXISTS vertical TEXT NOT NULL DEFAULT 'food'
    CHECK (vertical IN ('food', 'groceries', 'retail', 'services', 'parcel'));

CREATE INDEX IF NOT EXISTS restaurants_vertical_idx ON restaurants(vertical, city_id, status);

-- Parcel & courier jobs reuse the same orders + deliveries + ledger pipeline.
-- pickup_* holds the collection point; delivery_* holds the drop-off point.
ALTER TABLE orders
  ADD COLUMN IF NOT EXISTS vertical TEXT NOT NULL DEFAULT 'food'
    CHECK (vertical IN ('food', 'groceries', 'retail', 'services', 'parcel')),
  ADD COLUMN IF NOT EXISTS pickup_address_text TEXT,
  ADD COLUMN IF NOT EXISTS pickup_lat NUMERIC(10,7),
  ADD COLUMN IF NOT EXISTS pickup_lng NUMERIC(10,7),
  ADD COLUMN IF NOT EXISTS parcel_description TEXT,
  ADD COLUMN IF NOT EXISTS parcel_size TEXT CHECK (parcel_size IS NULL OR parcel_size IN ('document','small','medium','large')),
  ADD COLUMN IF NOT EXISTS scheduled_for TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS orders_vertical_idx ON orders(vertical, created_at DESC);

-- Add OneMoney (Paynow mobile money) and bank_transfer (honest unavailable slot) to the payment rails.
ALTER TABLE orders DROP CONSTRAINT IF EXISTS orders_payment_method_check;
ALTER TABLE orders ADD CONSTRAINT orders_payment_method_check
  CHECK (payment_method IN ('cash','ecocash','onemoney','innbucks','card','zipit','bank_transfer'));

ALTER TABLE payments DROP CONSTRAINT IF EXISTS payments_method_check;
ALTER TABLE payments ADD CONSTRAINT payments_method_check
  CHECK (method IN ('cash','ecocash','onemoney','innbucks','card','zipit','bank_transfer'));
