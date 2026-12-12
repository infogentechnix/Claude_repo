-- Tables fleet-stripe needs (PostgreSQL / Supabase). Merge into the main Fleet Manager schema later:
-- if the app already has drivers and rentals tables, add these columns to them instead.
-- Every row has a `version` used for compare-and-set updates:
--   update ... set ..., version = version + 1 where id = $1 and version = $expected
-- An update that touches 0 rows is a conflict: reload and retry.

create table if not exists drivers (
  id text primary key,
  version integer not null default 1,
  name text not null,
  email text not null,
  phone text,
  stripe_customer_id text unique
);

create table if not exists rentals (
  id text primary key,
  version integer not null default 1,
  driver_id text not null references drivers(id),
  car_id text not null,
  status text not null check (status in ('draft','checkout_open','pending_payment','active','past_due','ended')),
  checkout_attempt integer not null default 0,
  checkout_session_id text unique,
  checkout_amount_total integer,
  subscription_id text unique,
  subscription_status text,
  first_invoice_id text,
  bond_paid boolean not null default false,
  bond_refunded_cents integer not null default 0 check (bond_refunded_cents >= 0),
  latest_invoice_payment_failed boolean not null default false
);

create table if not exists extra_charges (
  id text primary key,
  version integer not null default 1,
  rental_id text not null references rentals(id),
  kind text not null check (kind in ('taxable','pass_through')),
  description text not null,
  amount_cents integer not null check (amount_cents > 0), -- GST inclusive
  status text not null check (status in ('pending','invoiced','paid','payment_failed','void','uncollectible')),
  invoice_id text unique,
  invoice_item_id text unique,
  finalized boolean not null default false
);

create table if not exists bond_refunds (
  id text primary key,
  version integer not null default 1,
  rental_id text not null references rentals(id),
  amount_cents integer not null check (amount_cents > 0),
  reason text not null,
  status text not null check (status in ('pending','issued')),
  credit_note_id text unique
);

-- Stripe event ids already applied. Insert in the same transaction that applies the event.
create table if not exists stripe_events (
  id text primary key,
  processed_at timestamptz not null default now()
);

-- If these live in Supabase, enable RLS and give the browser no direct access:
-- only the server (secret key) reads and writes them.
alter table drivers enable row level security;
alter table rentals enable row level security;
alter table extra_charges enable row level security;
alter table bond_refunds enable row level security;
alter table stripe_events enable row level security;
