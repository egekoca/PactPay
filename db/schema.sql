CREATE TABLE orders (
  id uuid PRIMARY KEY,
  merchant_id uuid NOT NULL,
  booking_ref text NOT NULL,
  destination text NOT NULL,
  target_code text NOT NULL,
  target_issuer text NOT NULL,
  total_units bigint NOT NULL CHECK (total_units > 0),
  terms jsonb NOT NULL,
  status text NOT NULL CHECK (status IN ('OPEN','PAID','CANCELLED','REFUNDED')),
  version integer NOT NULL DEFAULT 1 CHECK (version > 0),
  primary_hold_seconds integer NOT NULL CHECK (primary_hold_seconds > 0),
  backup_hold_seconds integer NOT NULL CHECK (backup_hold_seconds > 0),
  released_variant char(1) CHECK (released_variant IN ('A','B')),
  inventory_held boolean NOT NULL DEFAULT true,
  UNIQUE (merchant_id, booking_ref)
);
CREATE TABLE participants (
  order_id uuid NOT NULL REFERENCES orders(id),
  participant_id text NOT NULL,
  display_name text NOT NULL,
  address text CHECK (address ~ '^G[A-Z2-7]{55}$'),
  PRIMARY KEY (order_id, participant_id),
  UNIQUE (order_id, address)
);
CREATE TABLE invites (
  code_digest text PRIMARY KEY CHECK (length(code_digest) = 64),
  order_id uuid NOT NULL,
  participant_id text NOT NULL,
  redeemed_at_seconds bigint CHECK (redeemed_at_seconds > 0),
  UNIQUE (order_id, participant_id),
  FOREIGN KEY (order_id, participant_id) REFERENCES participants(order_id, participant_id)
);
CREATE TABLE attempts (
  id uuid PRIMARY KEY,
  order_id uuid NOT NULL REFERENCES orders(id),
  revision integer NOT NULL CHECK (revision > 0),
  network text NOT NULL CHECK (network IN ('LOCAL','TESTNET','PUBLIC')),
  channel text NOT NULL,
  tx_seq numeric(20,0) NOT NULL CHECK (tx_seq > 0),
  start_a bigint NOT NULL CHECK (start_a > 0),
  end_a bigint NOT NULL CHECK (end_a >= start_a),
  start_b bigint NOT NULL CHECK (start_b = end_a + 1),
  end_b bigint NOT NULL CHECK (end_b >= start_b),
  expected_hash text CHECK (length(expected_hash) = 64),
  stage text NOT NULL CHECK (stage IN
    ('COLLECTING','SIGNING','SUBMITTED','UNKNOWN','SETTLED','FAILED','EXPIRED','VOID')),
  UNIQUE (order_id,revision),
  UNIQUE (order_id,id)
);
-- Conflicts include UNKNOWN. Resolve stale attempts before releasing a channel.
CREATE UNIQUE INDEX single_open_order ON attempts(order_id)
  WHERE stage IN ('COLLECTING','SIGNING','SUBMITTED','UNKNOWN');
CREATE UNIQUE INDEX single_busy_channel ON attempts(network,channel)
  WHERE stage IN ('COLLECTING','SIGNING','SUBMITTED','UNKNOWN');
CREATE UNIQUE INDEX single_settled_order ON attempts(order_id) WHERE stage='SETTLED';
CREATE TABLE plans (
  attempt_id uuid REFERENCES attempts(id),
  variant char(1) CHECK (variant IN ('A','B')),
  body_hash text NOT NULL UNIQUE CHECK (length(body_hash)=64 AND translate(body_hash,'0123456789abcdef','')=''),
  unsigned_xdr text NOT NULL,
  legs jsonb NOT NULL,
  refs jsonb NOT NULL DEFAULT '{}',
  quote_until bigint,
  PRIMARY KEY (attempt_id,variant),
  UNIQUE (attempt_id,variant,body_hash)
);
CREATE TABLE approvals (
  attempt_id uuid NOT NULL,
  variant char(1) NOT NULL,
  body_hash text NOT NULL,
  participant_id text NOT NULL,
  signer text NOT NULL,
  signature_ciphertext bytea NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (attempt_id,variant,participant_id),
  UNIQUE (attempt_id,variant,signer),
  FOREIGN KEY (attempt_id,variant,body_hash) REFERENCES plans(attempt_id,variant,body_hash)
);
CREATE TABLE publish_jobs (
  dedupe_key text PRIMARY KEY,
  attempt_id uuid NOT NULL REFERENCES attempts(id),
  order_id uuid NOT NULL REFERENCES orders(id),
  variant char(1) NOT NULL CHECK (variant IN ('A','B')),
  claimed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
-- One attempt can own at most one publication, so parallel release calls collapse into one job.
CREATE UNIQUE INDEX single_publish_per_attempt ON publish_jobs(attempt_id);
CREATE TABLE settlements (
  order_id uuid PRIMARY KEY,
  attempt_id uuid NOT NULL,
  variant char(1) NOT NULL,
  tx_hash text NOT NULL UNIQUE,
  ledger bigint NOT NULL CHECK (ledger>0),
  credited_units bigint NOT NULL CHECK (credited_units > 0),
  confirmed_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (order_id,attempt_id) REFERENCES attempts(order_id,id),
  FOREIGN KEY (attempt_id,variant,tx_hash) REFERENCES plans(attempt_id,variant,body_hash)
);
CREATE TABLE requests (
  actor_id text NOT NULL, operation text NOT NULL, idempotency_key text NOT NULL,
  request_digest text NOT NULL, result_ref text,
  PRIMARY KEY(actor_id,operation,idempotency_key)
);
CREATE TABLE outbox (
  event_id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, order_id uuid NOT NULL REFERENCES orders(id),
  kind text NOT NULL, dedupe_key text NOT NULL UNIQUE, body jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(), delivered_at timestamptz
);
CREATE TABLE refunds (
  order_id uuid PRIMARY KEY REFERENCES settlements(order_id),
  tx_hash text UNIQUE, state text NOT NULL CHECK (state IN ('REQUESTED','SUBMITTED','UNKNOWN','CONFIRMED','FAILED')),
  CHECK (state NOT IN ('SUBMITTED','CONFIRMED','UNKNOWN') OR tx_hash IS NOT NULL)
);
