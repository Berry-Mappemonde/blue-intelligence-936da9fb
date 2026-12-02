CREATE TABLE public.bi_relay_entries (
  cache_key text PRIMARY KEY,
  body jsonb NOT NULL,
  expires_at timestamptz NOT NULL
);
GRANT ALL ON public.bi_relay_entries TO service_role;
ALTER TABLE public.bi_relay_entries ENABLE ROW LEVEL SECURITY;
CREATE INDEX bi_relay_entries_expires_at_idx ON public.bi_relay_entries (expires_at);

CREATE TABLE public.bi_snapshots (
  id text PRIMARY KEY,
  snapshot_key text NOT NULL,
  body jsonb NOT NULL,
  expires_at timestamptz NOT NULL
);
GRANT ALL ON public.bi_snapshots TO service_role;
ALTER TABLE public.bi_snapshots ENABLE ROW LEVEL SECURITY;
CREATE INDEX bi_snapshots_key_expiry_idx ON public.bi_snapshots (snapshot_key, expires_at DESC);
CREATE INDEX bi_snapshots_expires_at_idx ON public.bi_snapshots (expires_at);
