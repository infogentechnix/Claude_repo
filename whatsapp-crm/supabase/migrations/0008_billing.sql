-- Subscriptions. Every workspace gets a 14-day trial (no card needed); after
-- that it needs a paid plan, bought through Stripe Checkout. Stripe is the
-- source of truth: the webhook re-reads the subscription and stores it here.
--
-- Plan limits are enforced in the database (users, lead links), so a bug in
-- the app can't hand out more than a plan includes. Inbound WhatsApp messages
-- are always stored, whatever the plan state, so no customer message is lost.

create table public.workspace_billing (
  workspace_id uuid primary key references public.workspaces (id) on delete cascade,
  plan text not null default 'trial' check (plan in ('trial', 'starter', 'growth', 'pro')),
  status text not null default 'trialing'
    check (status in ('trialing', 'active', 'past_due', 'unpaid', 'canceled', 'incomplete', 'incomplete_expired', 'paused')),
  trial_ends_at timestamptz not null default (now() + interval '14 days'),
  stripe_customer_id text unique check (stripe_customer_id ~ '^cus_[A-Za-z0-9]+$'),
  stripe_subscription_id text unique check (stripe_subscription_id ~ '^sub_[A-Za-z0-9]+$'),
  current_period_end timestamptz,
  cancel_at_period_end boolean not null default false,
  updated_at timestamptz not null default now()
);

alter table public.workspace_billing enable row level security;
revoke all on public.workspace_billing from public, anon, authenticated;
-- Members see their plan (for the trial banner and limits); only the server writes.
grant select on public.workspace_billing to authenticated;
create policy workspace_billing_select on public.workspace_billing for select to authenticated
  using (private.is_member(workspace_id));

-- Existing workspaces start a fresh 14-day trial.
insert into public.workspace_billing (workspace_id)
select id from public.workspaces
on conflict (workspace_id) do nothing;

create function private.workspaces_billing_row() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.workspace_billing (workspace_id) values (new.id) on conflict do nothing;
  return null;
end $$;
create trigger workspaces_billing_row after insert on public.workspaces
  for each row execute function private.workspaces_billing_row();

-- ---------------------------------------------------------------- limits
-- The trial gets Growth's limits. null = unlimited.
create function private.plan_limits(p_plan text, out seats int, out lead_links int)
language sql immutable set search_path = '' as $$
  select case p_plan when 'starter' then 2 when 'growth' then 5 when 'pro' then 15 else 5 end,
         case p_plan when 'starter' then 3 when 'growth' then 20 when 'pro' then null else 20 end;
$$;

-- Can this workspace use paid features right now? Past-due keeps access while
-- Stripe retries the card; canceled, unpaid and an ended trial do not.
create function private.billing_active(p_ws uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((
    select case
      when b.status in ('active', 'past_due') then true
      when b.status = 'trialing' then b.trial_ends_at > now()
      else false end
    from public.workspace_billing b where b.workspace_id = p_ws), false);
$$;

-- What the app shows: plan, state, limits and current usage.
create function public.workspace_entitlement(p_ws uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  b public.workspace_billing;
  lim record;
begin
  if not private.is_member(p_ws) then return null; end if;
  select * into b from public.workspace_billing where workspace_id = p_ws;
  if not found then return null; end if;
  select * into lim from private.plan_limits(b.plan);
  return jsonb_build_object(
    'plan', b.plan, 'status', b.status, 'active', private.billing_active(p_ws),
    'trial_ends_at', b.trial_ends_at, 'current_period_end', b.current_period_end,
    'cancel_at_period_end', b.cancel_at_period_end, 'has_subscription', b.stripe_subscription_id is not null,
    'seat_limit', lim.seats, 'link_limit', lim.lead_links,
    'seats_used', (select count(*) from public.workspace_members m where m.workspace_id = p_ws),
    'links_used', (select count(*) from public.lead_links l where l.workspace_id = p_ws));
end $$;

-- Error code CR402: "your plan doesn't allow this". The app turns it into a
-- message with a link to the billing page.
create function private.enforce_seat_limit() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  b public.workspace_billing;
  lim int;
begin
  select * into b from public.workspace_billing where workspace_id = new.workspace_id for update;
  if not found then return new; end if;
  -- The owner of a brand-new workspace is always allowed.
  if new.role = 'owner' and not exists (select 1 from public.workspace_members m where m.workspace_id = new.workspace_id) then
    return new;
  end if;
  if not private.billing_active(new.workspace_id) then
    raise exception 'Your trial or plan has ended. Choose a plan to add people.' using errcode = 'CR402';
  end if;
  lim := (private.plan_limits(b.plan)).seats;
  if lim is not null and (select count(*) from public.workspace_members m where m.workspace_id = new.workspace_id) >= lim then
    raise exception 'Your plan includes % users. Upgrade to add more.', lim using errcode = 'CR402';
  end if;
  return new;
end $$;
create trigger workspace_members_seat_limit before insert on public.workspace_members
  for each row execute function private.enforce_seat_limit();

create function private.enforce_link_limit() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  b public.workspace_billing;
  lim int;
begin
  select * into b from public.workspace_billing where workspace_id = new.workspace_id for update;
  if not private.billing_active(new.workspace_id) then
    raise exception 'Your trial or plan has ended. Choose a plan to create links.' using errcode = 'CR402';
  end if;
  lim := (private.plan_limits(coalesce(b.plan, 'trial'))).lead_links;
  if lim is not null and (select count(*) from public.lead_links l where l.workspace_id = new.workspace_id) >= lim then
    raise exception 'Your plan includes % lead links. Upgrade to add more.', lim using errcode = 'CR402';
  end if;
  return new;
end $$;
create trigger lead_links_limit before insert on public.lead_links
  for each row execute function private.enforce_link_limit();

-- People can't send replies or templates without an active plan. Messages
-- sent by the system (sent_by null: STOP/START confirmations, auto-replies)
-- still go out, because the Spam Act requires the opt-out to keep working.
create function private.enforce_send_allowed() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.direction = 'out' and new.sent_by is not null and not private.billing_active(new.workspace_id) then
    raise exception 'Your trial or plan has ended. Choose a plan to keep replying.' using errcode = 'CR402';
  end if;
  return new;
end $$;
create trigger messages_send_allowed before insert on public.messages
  for each row execute function private.enforce_send_allowed();

-- ---------------------------------------------------------------- Stripe sync (server only)
-- Links a workspace to its Stripe customer (set once, before Checkout).
create function public.billing_set_customer(p_ws uuid, p_customer text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.workspace_billing set stripe_customer_id = p_customer, updated_at = now()
  where workspace_id = p_ws and (stripe_customer_id is null or stripe_customer_id = p_customer);
  if not found then raise exception 'workspace already has a different Stripe customer'; end if;
end $$;

-- Stores the subscription exactly as Stripe reports it now. The webhook always
-- re-reads the subscription from Stripe first, so the order events arrive in
-- doesn't matter. A canceled subscription leaves the plan name for history.
create function public.billing_sync(
  p_ws uuid, p_customer text, p_subscription text, p_plan text, p_status text,
  p_trial_end timestamptz, p_period_end timestamptz, p_cancel_at_period_end boolean
) returns void
language plpgsql security definer set search_path = '' as $$
declare
  b public.workspace_billing;
begin
  select * into b from public.workspace_billing where workspace_id = p_ws for update;
  if not found then raise exception 'unknown workspace %', p_ws; end if;
  if b.stripe_customer_id is not null and b.stripe_customer_id <> p_customer then
    raise exception 'subscription customer does not match the workspace';
  end if;
  -- An old subscription ending must not overwrite a newer live one.
  if b.stripe_subscription_id is not null and b.stripe_subscription_id <> p_subscription
     and b.status not in ('canceled', 'incomplete_expired') and p_status in ('canceled', 'incomplete_expired') then
    return;
  end if;
  update public.workspace_billing set
    stripe_customer_id = p_customer,
    stripe_subscription_id = p_subscription,
    plan = p_plan,
    status = p_status,
    trial_ends_at = case when p_status = 'trialing' and p_trial_end is not null then p_trial_end else trial_ends_at end,
    current_period_end = p_period_end,
    cancel_at_period_end = coalesce(p_cancel_at_period_end, false),
    updated_at = now()
  where workspace_id = p_ws;
  insert into public.audit_log (workspace_id, actor, action, detail)
  values (p_ws, null, 'billing.sync', jsonb_build_object('plan', p_plan, 'status', p_status, 'subscription', p_subscription));
end $$;

revoke all on function public.billing_set_customer(uuid, text),
  public.billing_sync(uuid, text, text, text, text, timestamptz, timestamptz, boolean) from public, anon, authenticated;
grant execute on function public.billing_set_customer(uuid, text),
  public.billing_sync(uuid, text, text, text, text, timestamptz, timestamptz, boolean) to service_role;
revoke all on function public.workspace_entitlement(uuid) from public, anon;
grant execute on function public.workspace_entitlement(uuid) to authenticated, service_role;
revoke all on function private.workspaces_billing_row(), private.enforce_seat_limit(), private.enforce_link_limit(),
  private.enforce_send_allowed(), private.billing_active(uuid), private.plan_limits(text) from public, anon, authenticated;
grant execute on function private.billing_active(uuid), private.plan_limits(text) to authenticated, service_role;
