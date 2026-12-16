-- Undo for migrations/0006_leads.sql. NOT a migration: run by hand only to roll back.
-- Order: first redeploy the app version from before 0006 (it never reads
-- these columns), then run this. It deletes the lead source, won/lost,
-- consent records and lead history collected since the deploy, so export
-- them first if they matter.
begin;

drop trigger if exists messages_lead_timing on public.messages;
drop trigger if exists contacts_lead_history on public.contacts;
drop trigger if exists contacts_lead_rules on public.contacts;
drop function if exists public.lead_dashboard(uuid, timestamptz, timestamptz, text);
drop function if exists private.messages_lead_timing();
drop function if exists private.contacts_lead_history();
drop function if exists private.contacts_lead_rules();
drop table if exists public.lead_events;

drop index if exists public.contacts_ws_created_idx;
drop index if exists public.contacts_ws_status_idx;
alter table public.contacts
  drop constraint if exists contacts_lost_reason_only_when_lost,
  drop constraint if exists contacts_consent_needs_method,
  drop column if exists lead_source,
  drop column if exists lead_source_detail,
  drop column if exists lead_status,
  drop column if exists lost_reason,
  drop column if exists status_changed_at,
  drop column if exists first_inbound_at,
  drop column if exists first_response_at,
  drop column if exists consent_basis,
  drop column if exists consent_method,
  drop column if exists consent_at;
alter table public.pipeline_stages drop column if exists outcome;

-- create_workspace as it was in 0001.
create or replace function public.create_workspace(p_name text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  ws uuid;
  uid uuid := (select auth.uid());
begin
  if uid is null then raise exception 'not authenticated'; end if;
  insert into public.workspaces (name) values (trim(p_name)) returning id into ws;
  insert into public.workspace_members (workspace_id, user_id, role) values (ws, uid, 'owner');
  insert into public.pipeline_stages (workspace_id, name, position, color) values
    (ws, 'New lead', 0, '#64748b'), (ws, 'Contacted', 1, '#0ea5e9'),
    (ws, 'Qualified', 2, '#8b5cf6'), (ws, 'Won', 3, '#22c55e'), (ws, 'Lost', 4, '#ef4444');
  insert into public.audit_log (workspace_id, actor, action) values (ws, uid, 'workspace.create');
  return ws;
end $$;

commit;
