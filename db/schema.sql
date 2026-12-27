-- From the ChatLedger design document, section 8
CREATE TABLE vendors (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email VARCHAR(255) NOT NULL UNIQUE,
  password_hash VARCHAR(255) NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_login_at TIMESTAMPTZ
);

CREATE TABLE business_profiles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  vendor_id UUID NOT NULL UNIQUE REFERENCES vendors(id),
  business_name VARCHAR(150) NOT NULL,
  whatsapp_number VARCHAR(20) NOT NULL,
  phone_number_id VARCHAR(40),
  address TEXT,
  timezone VARCHAR(50) NOT NULL DEFAULT 'Asia/Kolkata',
  context_window_hours INTEGER NOT NULL DEFAULT 48
    CHECK (context_window_hours > 0),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE password_reset_tokens (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  vendor_id UUID NOT NULL REFERENCES vendors(id),
  token_hash VARCHAR(128) NOT NULL UNIQUE,
  expires_at TIMESTAMPTZ NOT NULL,
  used_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE customers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  vendor_id UUID NOT NULL REFERENCES vendors(id),
  wa_id VARCHAR(20) NOT NULL,
  display_name VARCHAR(100),
  first_seen_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (vendor_id, wa_id)
);

CREATE TABLE messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  vendor_id UUID NOT NULL REFERENCES vendors(id),
  customer_id UUID NOT NULL REFERENCES customers(id),
  wamid VARCHAR(120) NOT NULL UNIQUE,
  direction VARCHAR(3) NOT NULL CHECK (direction IN ('IN', 'OUT')),
  type VARCHAR(10) NOT NULL CHECK (type IN ('text', 'image')),
  body TEXT,
  sent_at TIMESTAMPTZ NOT NULL,
  received_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  raw_payload JSONB NOT NULL,
  processing_status VARCHAR(10) NOT NULL DEFAULT 'PENDING'
    CHECK (processing_status IN ('PENDING', 'DONE', 'FAILED'))
);

CREATE TABLE media_files (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  message_id UUID NOT NULL UNIQUE REFERENCES messages(id),
  storage_path TEXT NOT NULL,
  mime_type VARCHAR(40) NOT NULL,
  sha256 CHAR(64) NOT NULL,
  perceptual_hash VARCHAR(32),
  width INTEGER,
  height INTEGER,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE products (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  vendor_id UUID NOT NULL REFERENCES vendors(id),
  name VARCHAR(120) NOT NULL,
  aliases TEXT[],
  unit VARCHAR(20) NOT NULL DEFAULT 'kg',
  base_price NUMERIC(10,2) CHECK (base_price >= 0),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  UNIQUE (vendor_id, name)
);

CREATE TABLE orders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  vendor_id UUID NOT NULL REFERENCES vendors(id),
  customer_id UUID NOT NULL REFERENCES customers(id),
  order_no VARCHAR(20) NOT NULL UNIQUE,
  status VARCHAR(12) NOT NULL DEFAULT 'DRAFT'
    CHECK (status IN ('DRAFT', 'CONFIRMED', 'PREPARING', 'DELIVERED',
                      'ARCHIVED', 'CANCELLED')),
  payment_status VARCHAR(16) NOT NULL DEFAULT 'UNPAID'
    CHECK (payment_status IN ('UNPAID', 'PROOF_RECEIVED', 'VERIFIED')),
  delivery_at TIMESTAMPTZ,
  delivery_text VARCHAR(120),
  fulfilment VARCHAR(10) CHECK (fulfilment IN ('DELIVERY', 'PICKUP')),
  address TEXT,
  notes TEXT,
  dietary_flags JSONB NOT NULL DEFAULT '{}',
  total_amount NUMERIC(10,2) CHECK (total_amount >= 0),
  needs_review BOOLEAN NOT NULL DEFAULT FALSE,
  confirmed_at TIMESTAMPTZ,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE order_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id UUID NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  product_id UUID REFERENCES products(id),
  product_name VARCHAR(120) NOT NULL,
  quantity NUMERIC(8,2) NOT NULL CHECK (quantity > 0),
  unit VARCHAR(20) NOT NULL,
  size VARCHAR(40),
  variant_note VARCHAR(200),
  unit_price NUMERIC(10,2) CHECK (unit_price >= 0),
  confidence NUMERIC(3,2) CHECK (confidence BETWEEN 0 AND 1)
);

CREATE TABLE extraction_runs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  message_id UUID NOT NULL REFERENCES messages(id),
  order_id UUID REFERENCES orders(id),
  model VARCHAR(60) NOT NULL,
  prompt_version VARCHAR(20) NOT NULL,
  raw_output JSONB NOT NULL,
  overall_confidence NUMERIC(3,2) CHECK (overall_confidence BETWEEN 0 AND 1),
  needs_review BOOLEAN NOT NULL DEFAULT FALSE,
  status VARCHAR(10) NOT NULL CHECK (status IN ('OK', 'INVALID', 'FAILED')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE field_sources (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id UUID NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  message_id UUID NOT NULL REFERENCES messages(id),
  field_name VARCHAR(60) NOT NULL,
  extracted_value TEXT,
  confidence NUMERIC(3,2),
  edited_by_vendor BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE payments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  vendor_id UUID NOT NULL REFERENCES vendors(id),
  media_id UUID NOT NULL UNIQUE REFERENCES media_files(id),
  matched_order_id UUID REFERENCES orders(id),
  amount NUMERIC(10,2) CHECK (amount > 0),
  utr_number VARCHAR(12) UNIQUE CHECK (utr_number ~ '^[0-9]{12}$'),
  paid_at TIMESTAMPTZ,
  payer_name VARCHAR(100),
  app_name VARCHAR(20),
  ocr_engine VARCHAR(20),
  ocr_confidence NUMERIC(3,2),
  match_score SMALLINT CHECK (match_score BETWEEN 0 AND 100),
  status VARCHAR(16) NOT NULL DEFAULT 'PROOF_RECEIVED'
    CHECK (status IN ('PROOF_RECEIVED', 'VERIFIED', 'REJECTED',
                      'UNREADABLE')),
  verified_by UUID REFERENCES vendors(id),
  verified_at TIMESTAMPTZ,
  raw_text TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE review_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  vendor_id UUID NOT NULL REFERENCES vendors(id),
  type VARCHAR(24) NOT NULL
    CHECK (type IN ('DUPLICATE_UTR', 'DUPLICATE_IMAGE', 'UNMATCHED_PAYMENT',
                    'MISSING_DETAILS', 'CHANGE_REQUEST_LOCKED',
                    'LOW_CONFIDENCE')),
  severity VARCHAR(6) NOT NULL DEFAULT 'MEDIUM'
    CHECK (severity IN ('LOW', 'MEDIUM', 'HIGH')),
  status VARCHAR(10) NOT NULL DEFAULT 'OPEN'
    CHECK (status IN ('OPEN', 'RESOLVED', 'DISMISSED')),
  order_id UUID REFERENCES orders(id),
  payment_id UUID REFERENCES payments(id),
  message_id UUID REFERENCES messages(id),
  detail JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  resolved_at TIMESTAMPTZ,
  resolved_by UUID REFERENCES vendors(id),
  resolution_note TEXT
);

CREATE TABLE audit_log (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  vendor_id UUID NOT NULL REFERENCES vendors(id),
  entity_type VARCHAR(30) NOT NULL,
  entity_id UUID NOT NULL,
  action VARCHAR(40) NOT NULL,
  old_value JSONB,
  new_value JSONB,
  actor VARCHAR(10) NOT NULL CHECK (actor IN ('VENDOR', 'SYSTEM', 'LLM')),
  actor_id UUID REFERENCES vendors(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_media_sha256 ON media_files (sha256);

CREATE INDEX idx_media_phash ON media_files (perceptual_hash);

CREATE INDEX idx_orders_dashboard ON orders (vendor_id, status, created_at);

CREATE INDEX idx_orders_customer ON orders (customer_id, status);

CREATE INDEX idx_review_open ON review_items (vendor_id, status);

CREATE INDEX idx_audit_entity ON audit_log (entity_type, entity_id, 
created_at);
