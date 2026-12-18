select policyname, tablename, cmd
from pg_policies
where schemaname = 'public'
  and tablename in ('stores', 'products', 'messages', 'media', 'site_versions', 'account_settings', 'agent_usage')
order by tablename, policyname;

select proname from pg_proc
where pronamespace = 'public'::regnamespace
  and proname in ('consume_quota', 'is_live_store', 'settle_order');

select id, public from storage.buckets where id in ('store-assets', 'store-private');

select column_name
from information_schema.columns
where table_schema = 'public' and table_name = 'live_stores'
order by ordinal_position;
