-- Platform admin: the people who run ReplyBay (not a workspace's own admins).
-- They can set the monthly price that new sign-ups pay, and give any workspace
-- a complimentary (free) plan, for example the operator's other businesses.
--
-- Rules:
-- * Admins are listed in private.platform_admins, which only the database
--   owner can change (by SQL in the Supabase dashboard). No app path adds one.
-- * Every admin function checks auth.uid() itself, so a bug in the app can't
--   let a normal user call them. Every change is logged.
-- * A price change applies to new sign-ups only: existing subscriptions keep
--   the Stripe price they were sold. plan_prices only stores what the site shows.

create table private.platform_admins (
  user_id uuid primary key references auth.users (id) on delete cascade,
  added_at timestamptz not null default now()
);
alter table private.platform_admins enable row level security;
revoke all on private.platform_admins from public, anon, authenticated;

create table private.platform_audit (
  id bigint generated always as identity primary key,
  actor uuid references auth.users (id) on delete set null,
  action text not null,
  detail jsonb not null default '{}',
  created_at timestamptz not null default now()
);
alter table private.platform_audit enable row level security;
revoke all on private.platform_audit from public, anon, authenticated;

create function private.is_platform_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from private.platform_admins a where a.user_id = auth.uid());
$$;

-- Lets the app ask "am I an admin?" about the signed-in user only.
create function public.is_platform_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select private.is_platform_admin();
$$;

-- ---------------------------------------------------------------- prices
-- The price new sign-ups see, in cents, GST included. Anyone may read it (the
-- landing page shows it); only admin functions write it.
create table public.plan_prices (
  plan text primary key check (plan in ('starter', 'growth', 'pro')),
  amount_cents int not null check (amount_cents between 100 and 10000000),
  stripe_price_id text check (stripe_price_id ~ '^price_[A-Za-z0-9]+$'),
  updated_at timestamptz not null default now()
);
alter table public.plan_prices enable row level security;
revoke all on public.plan_prices from public, anon, authenticated;
grant select on public.plan_prices to anon, authenticated;
-- Prices are public on the website by design; nothing secret is in this table.
create policy plan_prices_read on public.plan_prices for select to anon, authenticated using (true);

insert into public.plan_prices (plan, amount_cents) values
  ('starter', 4900), ('growth', 12900), ('pro', 29900);

-- ---------------------------------------------------------------- complimentary plans
alter table public.workspace_billing
  add column complimentary_plan text check (complimentary_plan in ('starter', 'growth', 'pro')),
  add column complimentary_until timestamptz,
  add column complimentary_note text check (char_length(complimentary_note) <= 200);

-- The plan whose limits apply now: a current complimentary plan wins.
create function private.effective_plan(p_ws uuid) returns text
language sql stable security definer set search_path = '' as $$
  select case
    when b.complimentary_plan is not null and (b.complimentary_until is null or b.complimentary_until > now())
      then b.complimentary_plan
    else b.plan end
  from public.workspace_billing b where b.workspace_id = p_ws;
$$;

create function private.has_complimentary(p_ws uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((
    select b.complimentary_plan is not null and (b.complimentary_until is null or b.complimentary_until > now())
    from public.workspace_billing b where b.workspace_id = p_ws), false);
$$;

create or replace function private.billing_active(p_ws uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.has_complimentary(p_ws) or coalesce((
    select case
      when b.status in ('active', 'past_due') then true
      when b.status = 'trialing' then b.trial_ends_at > now()
      else false end
    from public.workspace_billing b where b.workspace_id = p_ws), false);
$$;

create or replace function public.workspace_entitlement(p_ws uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  b public.workspace_billing;
  lim record;
  comp boolean;
begin
  if not private.is_member(p_ws) then return null; end if;
  select * into b from public.workspace_billing where workspace_id = p_ws;
  if not found then return null; end if;
  comp := private.has_complimentary(p_ws);
  select * into lim from private.plan_limits(private.effective_plan(p_ws));
  return jsonb_build_object(
    'plan', private.effective_plan(p_ws), 'status', b.status, 'active', private.billing_active(p_ws),
    'trial_ends_at', b.trial_ends_at, 'current_period_end', b.current_period_end,
    'cancel_at_period_end', b.cancel_at_period_end, 'has_subscription', b.stripe_subscription_id is not null,
    'complimentary', comp, 'complimentary_until', case when comp then b.complimentary_until end,
    'seat_limit', lim.seats, 'link_limit', lim.lead_links,
    'seats_used', (select count(*) from public.workspace_members m where m.workspace_id = p_ws),
    'links_used', (select count(*) from public.lead_links l where l.workspace_id = p_ws));
end $$;

create or replace function private.enforce_seat_limit() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  lim int;
begin
  perform 1 from public.workspace_billing where workspace_id = new.workspace_id for update;
  if not found then return new; end if;
  if new.role = 'owner' and not exists (select 1 from public.workspace_members m where m.workspace_id = new.workspace_id) then
    return new;
  end if;
  if not private.billing_active(new.workspace_id) then
    raise exception 'Your trial or plan has ended. Choose a plan to add people.' using errcode = 'CR402';
  end if;
  lim := (private.plan_limits(private.effective_plan(new.workspace_id))).seats;
  if lim is not null and (select count(*) from public.workspace_members m where m.workspace_id = new.workspace_id) >= lim then
    raise exception 'Your plan includes % users. Upgrade to add more.', lim using errcode = 'CR402';
  end if;
  return new;
end $$;

create or replace function private.enforce_link_limit() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  lim int;
begin
  perform 1 from public.workspace_billing where workspace_id = new.workspace_id for update;
  if not private.billing_active(new.workspace_id) then
    raise exception 'Your trial or plan has ended. Choose a plan to create links.' using errcode = 'CR402';
  end if;
  lim := (private.plan_limits(coalesce(private.effective_plan(new.workspace_id), 'trial'))).lead_links;
  if lim is not null and (select count(*) from public.lead_links l where l.workspace_id = new.workspace_id) >= lim then
    raise exception 'Your plan includes % lead links. Upgrade to add more.', lim using errcode = 'CR402';
  end if;
  return new;
end $$;

-- ---------------------------------------------------------------- admin functions
create function public.admin_list_workspaces()
returns table (
  workspace_id uuid, name text, created_at timestamptz, owner_email text, members bigint,
  plan text, status text, trial_ends_at timestamptz, has_subscription boolean,
  complimentary_plan text, complimentary_until timestamptz, complimentary_note text
)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_platform_admin() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  return query
  select w.id, w.name, w.created_at,
    (select u.email::text from public.workspace_members m join auth.users u on u.id = m.user_id
      where m.workspace_id = w.id and m.role = 'owner' order by m.created_at limit 1),
    (select count(*) from public.workspace_members m where m.workspace_id = w.id),
    b.plan, b.status, b.trial_ends_at, b.stripe_subscription_id is not null,
    b.complimentary_plan, b.complimentary_until, b.complimentary_note
  from public.workspaces w
  left join public.workspace_billing b on b.workspace_id = w.id
  order by w.created_at desc
  limit 500;
end $$;

-- p_plan null removes the complimentary plan. p_until null = no end date.
create function public.admin_set_complimentary(p_ws uuid, p_plan text, p_until timestamptz, p_note text)
returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_platform_admin() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if p_plan is not null and p_plan not in ('starter', 'growth', 'pro') then
    raise exception 'unknown plan';
  end if;
  if p_until is not null and p_until <= now() then
    raise exception 'the end date must be in the future';
  end if;
  update public.workspace_billing set
    complimentary_plan = p_plan,
    complimentary_until = case when p_plan is null then null else p_until end,
    complimentary_note = case when p_plan is null then null else nullif(trim(p_note), '') end,
    updated_at = now()
  where workspace_id = p_ws;
  if not found then raise exception 'unknown workspace'; end if;
  insert into public.audit_log (workspace_id, actor, action, detail)
  values (p_ws, auth.uid(), 'billing.complimentary', jsonb_build_object('plan', p_plan, 'until', p_until));
  insert into private.platform_audit (actor, action, detail)
  values (auth.uid(), 'workspace.complimentary', jsonb_build_object('workspace', p_ws, 'plan', p_plan, 'until', p_until, 'note', p_note));
end $$;

-- Records a new price after the server created it in Stripe.
create function public.admin_set_plan_price(p_plan text, p_amount_cents int, p_stripe_price_id text)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  old_amount int;
begin
  if not private.is_platform_admin() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  select amount_cents into old_amount from public.plan_prices where plan = p_plan for update;
  if not found then raise exception 'unknown plan'; end if;
  update public.plan_prices set amount_cents = p_amount_cents, stripe_price_id = p_stripe_price_id, updated_at = now()
  where plan = p_plan;
  insert into private.platform_audit (actor, action, detail)
  values (auth.uid(), 'plan.price', jsonb_build_object('plan', p_plan, 'from', old_amount, 'to', p_amount_cents, 'price', p_stripe_price_id));
end $$;

create function public.admin_recent_changes()
returns table (created_at timestamptz, actor_email text, action text, detail jsonb)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_platform_admin() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  return query
  select a.created_at, u.email::text, a.action, a.detail
  from private.platform_audit a left join auth.users u on u.id = a.actor
  order by a.created_at desc limit 50;
end $$;

revoke all on function private.is_platform_admin(), private.effective_plan(uuid), private.has_complimentary(uuid)
  from public, anon, authenticated;
grant execute on function private.effective_plan(uuid), private.has_complimentary(uuid) to authenticated, service_role;
revoke all on function public.is_platform_admin(), public.admin_list_workspaces(),
  public.admin_set_complimentary(uuid, text, timestamptz, text), public.admin_set_plan_price(text, int, text),
  public.admin_recent_changes() from public, anon;
grant execute on function public.is_platform_admin(), public.admin_list_workspaces(),
  public.admin_set_complimentary(uuid, text, timestamptz, text), public.admin_set_plan_price(text, int, text),
  public.admin_recent_changes() to authenticated;
