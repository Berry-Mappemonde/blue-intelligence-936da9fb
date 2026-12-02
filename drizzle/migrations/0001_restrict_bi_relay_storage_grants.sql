REVOKE ALL ON TABLE public.bi_relay_entries, public.bi_snapshots FROM anon, authenticated, PUBLIC;
GRANT ALL ON TABLE public.bi_relay_entries, public.bi_snapshots TO service_role;