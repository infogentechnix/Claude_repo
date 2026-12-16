-- Lead tracking, conversion and the dashboard.
--
-- Australian law this follows:
--   * Spam Act 2003: a commercial message needs the person's consent
--     (express, or inferred from an existing relationship), and the business
--     must be able to show it. Each contact records the consent basis, how and
--     when it was given, and every change is kept in lead_events. Saying STOP
--     withdraws consent and it cannot be re-recorded while the contact is opted out.
--   * Privacy Act 1988 (APPs 3, 6, 11): only the fields needed to follow up a
--     lead are collected, every row stays inside its workspace (RLS), and the
--     dashboard returns totals, not personal details.

-- ---------------------------------------------------------------- stages
-- Which stages close a lead. Moving a contact into one sets won or lost.
alter table public.pipeline_stages
  add column outcome text not null default 'open' check (outcome in ('open', 'won', 'lost'));
update public.pipeline_stages set outcome = 'won' where lower(name) = 'won';
update public.pipeline_stages set outcome = 'lost' where lower(name) = 'lost';

-- ---------------------------------------------------------------- contacts
alter table public.contacts
  -- Existing contacts get 'unknown'; new ones default to 'whatsapp' (they messaged in).
  add column lead_source text not null default 'unknown' check (lead_source in (
    'whatsapp', 'website', 'qr_code', 'facebook_ad', 'instagram_ad', 'google',
    'referral', 'phone', 'walk_in', 'event', 'other', 'unknown')),
  add column lead_source_detail text check (char_length(lead_source_detail) <= 120),
  add column lead_status text not null default 'open' check (lead_status in ('open', 'won', 'lost')),
  add column lost_reason text check (lost_reason in (
    'price', 'no_response', 'chose_competitor', 'not_a_fit', 'timing', 'other')),
  add column status_changed_at timestamptz,
  add column first_inbound_at timestamptz,
  add column first_response_at timestamptz,
  add column consent_basis text not null default 'none' check (consent_basis in ('none', 'express', 'inferred')),
  add column consent_method text check (char_length(consent_method) <= 200),
  add column consent_at timestamptz,
  add constraint contacts_lost_reason_only_when_lost check (lead_status = 'lost' or lost_reason is null),
  add constraint contacts_consent_needs_method check (consent_basis = 'none' or coalesce(char_length(trim(consent_method)), 0) > 0);
alter table public.contacts alter column lead_source set default 'whatsapp';

-- Backfill the first-message time for contacts that already wrote in.
update public.contacts c set first_inbound_at = (
  select min(m.created_at) from public.messages m
  join public.conversations v on v.id = m.conversation_id
  where v.contact_id = c.id and m.direction = 'in');
update public.contacts c set first_response_at = (
  select min(m.created_at) from public.messages m
  join public.conversations v on v.id = m.conversation_id
  where v.contact_id = c.id and m.direction = 'out' and m.sent_by is not null
    and m.created_at >= c.first_inbound_at)
where c.first_inbound_at is not null;

create index contacts_ws_created_idx on public.contacts (workspace_id, created_at);
create index contacts_ws_status_idx on public.contacts (workspace_id, lead_status, status_changed_at);

-- Members may set the lead fields. first_inbound_at, first_response_at,
-- status_changed_at and consent_at are set only by the database.
grant update (lead_source, lead_source_detail, lead_status, lost_reason, consent_basis, consent_method)
  on public.contacts to authenticated;
grant insert (lead_source, lead_source_detail, lead_status, lost_reason, consent_basis, consent_method)
  on public.contacts to authenticated;

-- ---------------------------------------------------------------- history
create table public.lead_events (
  id bigint generated always as identity primary key,
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  contact_id uuid not null,
  kind text not null check (kind in ('created', 'stage', 'status', 'source', 'consent')),
  from_value text check (char_length(from_value) <= 200),
  to_value text check (char_length(to_value) <= 200),
  actor uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  foreign key (contact_id, workspace_id) references public.contacts (id, workspace_id) on delete cascade
);
create index lead_events_contact_idx on public.lead_events (contact_id, created_at);
alter table public.lead_events enable row level security;
revoke all on public.lead_events from public, anon, authenticated;
grant select on public.lead_events to authenticated;
create policy lead_events_select on public.lead_events for select to authenticated
  using (private.is_member(workspace_id));

-- ---------------------------------------------------------------- rules
-- Keeps stage, status and consent consistent whoever writes the row.
create function private.contacts_lead_rules() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  stage_outcome text;
  old_stage_outcome text;
begin
  -- A stage that closes the lead decides won or lost.
  if new.stage_id is distinct from (case when tg_op = 'UPDATE' then old.stage_id end) then
    select outcome into stage_outcome from public.pipeline_stages where id = new.stage_id;
    if tg_op = 'UPDATE' and old.stage_id is not null then
      select outcome into old_stage_outcome from public.pipeline_stages where id = old.stage_id;
    end if;
    if stage_outcome in ('won', 'lost') then
      new.lead_status := stage_outcome;
    elsif tg_op = 'UPDATE' and old_stage_outcome in ('won', 'lost')
          and new.lead_status is not distinct from old.lead_status then
      new.lead_status := 'open';  -- moved back out of Won/Lost: reopened
    end if;
  end if;

  if tg_op = 'INSERT' then
    new.status_changed_at := case when new.lead_status = 'open' then null else now() end;
  elsif new.lead_status is distinct from old.lead_status then
    new.status_changed_at := now();
  end if;
  if new.lead_status <> 'lost' then
    new.lost_reason := null;
  end if;

  -- STOP withdraws consent (Spam Act: unsubscribe must be honoured).
  if new.opted_out and (tg_op = 'INSERT' or not old.opted_out) then
    new.consent_basis := 'none';
    new.consent_method := null;
  elsif new.opted_out and new.consent_basis <> 'none' then
    raise exception 'This contact has opted out; consent cannot be recorded until they opt back in.'
      using errcode = 'P0001';
  end if;

  if new.consent_basis = 'none' then
    new.consent_method := null;
  end if;
  if tg_op = 'INSERT' or new.consent_basis is distinct from old.consent_basis
     or new.consent_method is distinct from old.consent_method then
    new.consent_at := case when new.consent_basis = 'none' then null else now() end;
  end if;
  return new;
end $$;

create trigger contacts_lead_rules before insert or update on public.contacts
  for each row execute function private.contacts_lead_rules();

-- Writes the history row for each change (who and when).
create function private.contacts_lead_history() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  who uuid := (select auth.uid());
begin
  if tg_op = 'INSERT' then
    insert into public.lead_events (workspace_id, contact_id, kind, to_value, actor)
    values (new.workspace_id, new.id, 'created', new.lead_source, who);
    if new.consent_basis <> 'none' then
      insert into public.lead_events (workspace_id, contact_id, kind, to_value, actor)
      values (new.workspace_id, new.id, 'consent', new.consent_basis || ': ' || left(new.consent_method, 180), who);
    end if;
    return null;
  end if;
  if new.stage_id is distinct from old.stage_id then
    insert into public.lead_events (workspace_id, contact_id, kind, from_value, to_value, actor)
    values (new.workspace_id, new.id, 'stage', old.stage_id::text, new.stage_id::text, who);
  end if;
  if new.lead_status is distinct from old.lead_status then
    insert into public.lead_events (workspace_id, contact_id, kind, from_value, to_value, actor)
    values (new.workspace_id, new.id, 'status', old.lead_status,
            new.lead_status || coalesce(' (' || new.lost_reason || ')', ''), who);
  end if;
  if new.lead_source is distinct from old.lead_source then
    insert into public.lead_events (workspace_id, contact_id, kind, from_value, to_value, actor)
    values (new.workspace_id, new.id, 'source', old.lead_source, new.lead_source, who);
  end if;
  if new.consent_basis is distinct from old.consent_basis or new.consent_method is distinct from old.consent_method then
    insert into public.lead_events (workspace_id, contact_id, kind, from_value, to_value, actor)
    values (new.workspace_id, new.id, 'consent', old.consent_basis,
            new.consent_basis || coalesce(': ' || left(new.consent_method, 180), ''), who);
  end if;
  return null;
end $$;

create trigger contacts_lead_history after insert or update on public.contacts
  for each row execute function private.contacts_lead_history();

-- First message in, and the first reply from a person (auto-replies don't count).
create function private.messages_lead_timing() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.direction = 'in' then
    update public.contacts c set first_inbound_at = new.created_at
    from public.conversations v
    where v.id = new.conversation_id and c.id = v.contact_id
      and (c.first_inbound_at is null or c.first_inbound_at > new.created_at);
  elsif new.sent_by is not null and new.status <> 'failed' then
    update public.contacts c set first_response_at = new.created_at
    from public.conversations v
    where v.id = new.conversation_id and c.id = v.contact_id
      and c.first_inbound_at is not null and c.first_response_at is null
      and new.created_at >= c.first_inbound_at;
  end if;
  return null;
end $$;

create trigger messages_lead_timing after insert on public.messages
  for each row execute function private.messages_lead_timing();

-- New workspaces: Won and Lost close the lead.
create or replace function public.create_workspace(p_name text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  ws uuid;
  uid uuid := (select auth.uid());
begin
  if uid is null then raise exception 'not authenticated'; end if;
  insert into public.workspaces (name) values (trim(p_name)) returning id into ws;
  insert into public.workspace_members (workspace_id, user_id, role) values (ws, uid, 'owner');
  insert into public.pipeline_stages (workspace_id, name, position, color, outcome) values
    (ws, 'New lead', 0, '#64748b', 'open'), (ws, 'Contacted', 1, '#0ea5e9', 'open'),
    (ws, 'Qualified', 2, '#8b5cf6', 'open'), (ws, 'Won', 3, '#22c55e', 'won'), (ws, 'Lost', 4, '#ef4444', 'lost');
  insert into public.audit_log (workspace_id, actor, action) values (ws, uid, 'workspace.create');
  return ws;
end $$;

-- ---------------------------------------------------------------- dashboard
-- Totals for one workspace and period. Runs as the caller, so RLS applies;
-- the membership check gives a clear error instead of empty numbers.
-- Per-person figures go only to owners and admins.
create function public.lead_dashboard(p_workspace uuid, p_from timestamptz, p_to timestamptz, p_tz text)
returns jsonb
language plpgsql stable security invoker set search_path = '' as $$
declare
  result jsonb;
  is_manager boolean;
begin
  if not private.is_member(p_workspace) then
    raise exception 'not a member of this workspace' using errcode = '42501';
  end if;
  if p_to <= p_from or p_to - p_from > interval '400 days' then
    raise exception 'invalid period';
  end if;
  is_manager := private.has_role(p_workspace, '{owner,admin}');

  with
  c as (select * from public.contacts where workspace_id = p_workspace),
  new_leads as (select * from c where created_at >= p_from and created_at < p_to),
  closed as (select * from c where lead_status in ('won', 'lost')
             and status_changed_at >= p_from and status_changed_at < p_to)
  select jsonb_build_object(
    'new_leads', (select count(*) from new_leads),
    'won', (select count(*) from closed where lead_status = 'won'),
    'lost', (select count(*) from closed where lead_status = 'lost'),
    'won_value', (select coalesce(sum(deal_value), 0) from closed where lead_status = 'won'),
    'open_leads', (select count(*) from c where lead_status = 'open' and stage_id is not null),
    'open_value', (select coalesce(sum(deal_value), 0) from c where lead_status = 'open' and stage_id is not null),
    'avg_first_response_minutes', (
      select round(avg(extract(epoch from (first_response_at - first_inbound_at)) / 60)::numeric, 1)
      from c where first_inbound_at >= p_from and first_inbound_at < p_to and first_response_at is not null),
    'awaiting_first_reply', (
      select count(*) from c where first_inbound_at is not null and first_response_at is null
        and not opted_out and lead_status = 'open'),
    'with_consent', (select count(*) from c where consent_basis <> 'none' and not opted_out),
    'opted_out', (select count(*) from c where opted_out),
    'by_source', coalesce((
      select jsonb_agg(s order by s.leads desc, s.source) from (
        select src.source,
               (select count(*) from new_leads n where n.lead_source = src.source) as leads,
               (select count(*) from closed x where x.lead_source = src.source and x.lead_status = 'won') as won,
               (select count(*) from closed x where x.lead_source = src.source and x.lead_status = 'lost') as lost,
               (select coalesce(sum(deal_value), 0) from closed x where x.lead_source = src.source and x.lead_status = 'won') as won_value
        from (select lead_source as source from new_leads union select lead_source from closed) src
      ) s), '[]'::jsonb),
    'lost_reasons', coalesce((
      select jsonb_agg(r order by r.count desc) from (
        select coalesce(lost_reason, 'not_given') as reason, count(*) as count
        from closed where lead_status = 'lost' group by 1
      ) r), '[]'::jsonb),
    'stages', coalesce((
      select jsonb_agg(st order by st.position) from (
        select s.name, s.color, s.position, s.outcome,
               count(c.id) as count, coalesce(sum(c.deal_value), 0) as value
        from public.pipeline_stages s
        left join c on c.stage_id = s.id
        where s.workspace_id = p_workspace
        group by s.id
      ) st), '[]'::jsonb),
    'daily', coalesce((
      select jsonb_agg(d order by d.day) from (
        select to_char((created_at at time zone p_tz)::date, 'YYYY-MM-DD') as day, count(*) as leads
        from new_leads group by 1
      ) d), '[]'::jsonb),
    'team', case when is_manager then coalesce((
      select jsonb_agg(t order by t.replies desc) from (
        select m.user_id, coalesce(m.display_name, 'Team member') as name, m.role,
               (select count(*) from public.messages msg
                 where msg.workspace_id = p_workspace and msg.sent_by = m.user_id
                   and msg.created_at >= p_from and msg.created_at < p_to) as replies,
               (select count(*) from public.conversations v
                 where v.workspace_id = p_workspace and v.assigned_to = m.user_id and v.status <> 'closed') as assigned_open,
               (select count(*) from closed x
                 where x.lead_status = 'won' and exists (
                   select 1 from public.conversations v
                   where v.contact_id = x.id and v.assigned_to = m.user_id)) as won
        from public.workspace_members m where m.workspace_id = p_workspace
      ) t), '[]'::jsonb) end
  ) into result;
  return result;
end $$;

revoke all on function public.lead_dashboard(uuid, timestamptz, timestamptz, text) from public, anon;
grant execute on function public.lead_dashboard(uuid, timestamptz, timestamptz, text) to authenticated;
revoke all on function private.contacts_lead_rules(), private.contacts_lead_history(), private.messages_lead_timing()
  from public, anon, authenticated;
