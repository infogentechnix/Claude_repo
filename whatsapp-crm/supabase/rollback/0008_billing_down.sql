-- Rolls back 0008_billing.sql: removes plans, trial and limits. Stripe
-- subscriptions are NOT canceled by this; cancel them in Stripe first.
drop trigger if exists messages_send_allowed on public.messages;
drop trigger if exists lead_links_limit on public.lead_links;
drop trigger if exists workspace_members_seat_limit on public.workspace_members;
drop trigger if exists workspaces_billing_row on public.workspaces;
drop function if exists public.billing_sync(uuid, text, text, text, text, timestamptz, timestamptz, boolean);
drop function if exists public.billing_set_customer(uuid, text);
drop function if exists public.workspace_entitlement(uuid);
drop function if exists private.enforce_send_allowed();
drop function if exists private.enforce_link_limit();
drop function if exists private.enforce_seat_limit();
drop function if exists private.workspaces_billing_row();
drop function if exists private.billing_active(uuid);
drop function if exists private.plan_limits(text);
drop table if exists public.workspace_billing;
