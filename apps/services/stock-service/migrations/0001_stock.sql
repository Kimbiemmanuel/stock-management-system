CREATE TABLE stock_positions (
  site_id varchar(64) NOT NULL,
  product_id varchar(128) NOT NULL,
  currency char(3) NOT NULL,
  quantity numeric NOT NULL CHECK (quantity >= 0),
  inventory_value numeric NOT NULL CHECK (inventory_value >= 0),
  aggregate_version bigint NOT NULL CHECK (aggregate_version >= 0),
  PRIMARY KEY (site_id, product_id)
);
CREATE TABLE stock_movements (
  movement_id uuid PRIMARY KEY,
  operation_id varchar(128) NOT NULL UNIQUE,
  request_body jsonb NOT NULL,
  event_body jsonb NOT NULL,
  recorded_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE stock_outbox (
  event_id uuid PRIMARY KEY,
  movement_id uuid NOT NULL REFERENCES stock_movements(movement_id),
  event_type text NOT NULL,
  payload jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  published_at timestamptz
);
CREATE INDEX stock_outbox_pending ON stock_outbox(created_at) WHERE published_at IS NULL;

