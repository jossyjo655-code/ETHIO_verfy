export const schemaStatements = [
  "CREATE TABLE IF NOT EXISTS staff_accounts (id text PRIMARY KEY, name text NOT NULL, role text NOT NULL CHECK (role IN ('admin','cashier')), salt text NOT NULL, password_hash text NOT NULL)",
  'CREATE TABLE IF NOT EXISTS destinations (id text PRIMARY KEY, config jsonb NOT NULL)',
  'CREATE TABLE IF NOT EXISTS attempts (id bigserial PRIMARY KEY, at timestamptz NOT NULL DEFAULT now(), cashier text NOT NULL, cashier_id text NOT NULL, provider text NOT NULL, reference text NOT NULL, status text NOT NULL, amount bigint, shift_id bigint)',
  'CREATE TABLE IF NOT EXISTS claims (provider text NOT NULL, canonical text NOT NULL, reference text NOT NULL, cashier text NOT NULL, at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(provider,canonical), UNIQUE(provider,reference))',
  'CREATE TABLE IF NOT EXISTS shifts (id bigserial PRIMARY KEY, cashier_id text NOT NULL, opened timestamptz NOT NULL DEFAULT now(), closed timestamptz)',
  'CREATE UNIQUE INDEX IF NOT EXISTS one_open_shift ON shifts (cashier_id) WHERE closed IS NULL',
  'CREATE TABLE IF NOT EXISTS settlements (id bigserial PRIMARY KEY, shift_id bigint NOT NULL REFERENCES shifts(id), at timestamptz NOT NULL DEFAULT now(), amount bigint NOT NULL CHECK(amount > 0), note text NOT NULL)',
  'CREATE INDEX IF NOT EXISTS attempts_at ON attempts (at DESC)',
  'CREATE TABLE IF NOT EXISTS staff_sessions (token_hash text PRIMARY KEY, staff_id text NOT NULL REFERENCES staff_accounts(id) ON DELETE CASCADE, password_hash text NOT NULL, expires_at timestamptz NOT NULL)',
  'CREATE INDEX IF NOT EXISTS staff_sessions_expiry ON staff_sessions(expires_at)'
];
