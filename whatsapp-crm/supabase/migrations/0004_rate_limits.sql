-- Brute-force protection for sign-in and sign-up.
-- Keys are SHA-256 hashes made by the app (e.g. of "signin:email:<address>"),
-- so the table never holds an email address or IP in clear text.
-- Only the server (service_role) can touch it.

create table if not exists private.rate_limit_hits (
  key_hash text not null check (length(key_hash) = 64),
  hit_at timestamptz not null default now()
);
create index if not exists rate_limit_hits_key_time on private.rate_limit_hits (key_hash, hit_at);
alter table private.rate_limit_hits enable row level security;
revoke all on private.rate_limit_hits from public, anon, authenticated;

-- Records one attempt for p_key_hash and says whether the caller is now over
-- p_max attempts inside the last p_window_seconds. Old rows for the key are pruned.
create or replace function public.hit_rate_limit(p_key_hash text, p_max int, p_window_seconds int)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count int;
begin
  if p_key_hash !~ '^[0-9a-f]{64}$' or p_max < 1 or p_window_seconds < 1 or p_window_seconds > 86400 then
    raise exception 'invalid rate limit arguments';
  end if;
  delete from private.rate_limit_hits
   where key_hash = p_key_hash and hit_at < now() - make_interval(secs => p_window_seconds);
  insert into private.rate_limit_hits (key_hash) values (p_key_hash);
  select count(*) into v_count from private.rate_limit_hits where key_hash = p_key_hash;
  return v_count > p_max;
end;
$$;

create or replace function public.clear_rate_limit(p_key_hash text)
returns void
language sql
security definer
set search_path = ''
as $$
  delete from private.rate_limit_hits where key_hash = p_key_hash;
$$;

revoke all on function public.hit_rate_limit(text, int, int) from public, anon, authenticated;
revoke all on function public.clear_rate_limit(text) from public, anon, authenticated;
grant execute on function public.hit_rate_limit(text, int, int) to service_role;
grant execute on function public.clear_rate_limit(text) to service_role;
