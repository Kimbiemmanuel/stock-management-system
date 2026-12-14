CREATE TABLE IF NOT EXISTS acc_events (
  event_id varchar(128) PRIMARY KEY,
  event_type varchar(96) NOT NULL,
  payload jsonb NOT NULL,
  processing_status varchar(16) NOT NULL CHECK (processing_status IN ('PENDING', 'PROCESSED', 'INCOMPLETE')),
  reason varchar(64),
  received_at timestamptz NOT NULL DEFAULT now(),
  processed_at timestamptz
);

CREATE TABLE IF NOT EXISTS acc_positions (
  site_id varchar(64) NOT NULL,
  product_id varchar(128) NOT NULL,
  currency char(3) NOT NULL,
  quantity_numerator text,
  quantity_denominator text,
  inventory_value_numerator text,
  inventory_value_denominator text,
  aggregate_version bigint NOT NULL DEFAULT 0,
  as_of timestamptz,
  completeness varchar(16) NOT NULL CHECK (completeness IN ('CURRENT', 'INCOMPLETE')),
  incomplete_reason varchar(64),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (site_id, product_id),
  CHECK (
    (quantity_numerator IS NULL AND quantity_denominator IS NULL AND inventory_value_numerator IS NULL AND inventory_value_denominator IS NULL)
    OR
    (quantity_numerator IS NOT NULL AND quantity_denominator IS NOT NULL AND inventory_value_numerator IS NOT NULL AND inventory_value_denominator IS NOT NULL)
  )
);

CREATE TABLE IF NOT EXISTS acc_stock_movements (
  event_id varchar(128) PRIMARY KEY REFERENCES acc_events(event_id),
  movement_id varchar(128) NOT NULL,
  site_id varchar(64) NOT NULL,
  product_id varchar(128) NOT NULL,
  currency char(3) NOT NULL,
  aggregate_version bigint NOT NULL,
  movement_type varchar(24) NOT NULL,
  quantity_numerator text NOT NULL,
  quantity_denominator text NOT NULL,
  value_numerator text,
  value_denominator text,
  occurred_at timestamptz NOT NULL,
  reference_type varchar(32),
  reference_id varchar(128),
  reference_line_id varchar(128),
  UNIQUE (site_id, product_id, aggregate_version)
);
CREATE INDEX IF NOT EXISTS acc_stock_movements_invoice_ref_idx
  ON acc_stock_movements(reference_id, reference_line_id, occurred_at)
  WHERE reference_type = 'INVOICE';

CREATE TABLE IF NOT EXISTS acc_invoice_lines (
  invoice_id varchar(128) NOT NULL,
  line_id varchar(128) NOT NULL,
  event_id varchar(128) NOT NULL REFERENCES acc_events(event_id),
  site_id varchar(64) NOT NULL,
  product_id varchar(128) NOT NULL,
  currency char(3) NOT NULL,
  quantity_numerator text NOT NULL,
  quantity_denominator text NOT NULL,
  revenue_numerator text NOT NULL,
  revenue_denominator text NOT NULL,
  posted_at timestamptz NOT NULL,
  PRIMARY KEY (invoice_id, line_id)
);

CREATE TABLE IF NOT EXISTS acc_credit_note_lines (
  credit_note_id varchar(128) NOT NULL,
  original_invoice_id varchar(128) NOT NULL,
  original_invoice_line_id varchar(128) NOT NULL,
  event_id varchar(128) NOT NULL REFERENCES acc_events(event_id),
  site_id varchar(64) NOT NULL,
  product_id varchar(128) NOT NULL,
  currency char(3) NOT NULL,
  quantity_numerator text NOT NULL,
  quantity_denominator text NOT NULL,
  credit_numerator text NOT NULL,
  credit_denominator text NOT NULL,
  issued_at timestamptz NOT NULL,
  PRIMARY KEY (credit_note_id, original_invoice_line_id)
);

CREATE INDEX IF NOT EXISTS acc_invoice_lines_site_period_idx ON acc_invoice_lines(site_id, posted_at, product_id);
CREATE INDEX IF NOT EXISTS acc_credit_note_lines_site_period_idx ON acc_credit_note_lines(site_id, issued_at, product_id);
