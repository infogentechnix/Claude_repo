-- Demo data for clients trying the CRM.
--
-- An owner or admin can load a small, realistic set of leads and WhatsApp
-- chats into their workspace, and remove all of it in one step. Demo rows are
-- marked is_demo, live on a "demo" WhatsApp account that never talks to Meta,
-- and use ACMA's fictional mobile numbers (0491 570 xxx range reserved for
-- drama), so no real person can ever be messaged.
--
-- Rules:
--   * is_demo is set only by load_demo_data (no member grant on the column).
--   * A demo contact can only be in a conversation on a demo account, and a
--     real contact only on a real account (trigger below).
--   * Replies in a demo chat are recorded by demo_reply; nothing is sent.

-- ---------------------------------------------------------------- columns
alter table public.whatsapp_accounts add column is_demo boolean not null default false;
alter table public.contacts add column is_demo boolean not null default false;

-- A demo account's ids can never match a real Meta id (those are numeric).
alter table public.whatsapp_accounts drop constraint whatsapp_accounts_phone_number_id_check;
alter table public.whatsapp_accounts drop constraint whatsapp_accounts_waba_id_check;
alter table public.whatsapp_accounts
  add constraint whatsapp_accounts_phone_number_id_check check (
    (not is_demo and phone_number_id ~ '^[0-9]{5,30}$')
    or (is_demo and phone_number_id ~ '^demo-[0-9a-f-]{36}$')),
  add constraint whatsapp_accounts_waba_id_check check (
    (not is_demo and waba_id ~ '^[0-9]{5,30}$') or (is_demo and waba_id = 'demo'));
create unique index whatsapp_accounts_one_demo on public.whatsapp_accounts (workspace_id) where is_demo;

-- ---------------------------------------------------------------- guard
create function private.conversations_demo_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  contact_demo boolean;
  account_demo boolean;
begin
  select is_demo into contact_demo from public.contacts where id = new.contact_id;
  select is_demo into account_demo from public.whatsapp_accounts where id = new.account_id;
  if contact_demo is distinct from account_demo then
    raise exception 'Demo contacts stay on the demo number, and real contacts on a real one.'
      using errcode = 'CR422';
  end if;
  return new;
end $$;

create trigger conversations_demo_guard before insert or update of contact_id, account_id on public.conversations
  for each row execute function private.conversations_demo_guard();

-- ---------------------------------------------------------------- load
create function public.load_demo_data(p_workspace uuid) returns int
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := (select auth.uid());
  acc uuid;
  d record;
  c_id uuid;
  conv uuid;
  stage uuid;
  made int := 0;
  m jsonb;
  last_in timestamptz;
  last_at timestamptz;
  last_body text;
  unread int;
begin
  if uid is null or not private.has_role(p_workspace, '{owner,admin}') then
    raise exception 'Only the owner or an admin can load demo data.' using errcode = '42501';
  end if;
  if exists (select 1 from public.whatsapp_accounts where workspace_id = p_workspace and is_demo) then
    raise exception 'Demo data is already loaded.' using errcode = 'CR409';
  end if;

  insert into public.whatsapp_accounts (workspace_id, phone_number_id, waba_id, display_phone, label, is_demo)
  values (p_workspace, 'demo-' || gen_random_uuid(), 'demo', '+61 491 570 000', 'Demo number', true)
  returning id into acc;

  -- name, number, source, source detail, stage, value, consent, days ago, lost reason, opted out, chat
  -- chat: [direction, minutes ago, text]
  for d in
    select * from (values
      ('Priya Sharma', '61491570006', 'website', 'Quote form', 'New lead', 450, 'express', 0, null, false,
       '[["in", 25, "Hi! Do you have anything free this Saturday morning?"]]'),
      ('Liam O''Connor', '61491570156', 'facebook_ad', 'Spring promo', 'Contacted', 1200, 'express', 2, null, false,
       '[["in", 2900, "Saw your ad. How much for a 3 bedroom house?"], ["out", 2880, "Hi Liam, thanks for asking! A 3 bedroom is $1,200 including everything. Want me to book you in?"], ["in", 180, "Sounds good. Can you do next Thursday?"]]'),
      ('Mei Chen', '61491570157', 'google', null, 'Qualified', 2400, 'inferred', 4, null, false,
       '[["in", 5800, "Hello, I need a quote for our office in Parramatta."], ["out", 5770, "Hi Mei, happy to help. Roughly how many square metres?"], ["in", 5700, "About 300."], ["out", 5650, "Thanks! That comes to $2,400 a month. I will email the full quote today."], ["in", 600, "Got it, I am showing my manager tomorrow."]]'),
      ('Jack Wilson', '61491570158', 'referral', 'Referred by Emma', 'Won', 1800, 'express', 9, null, false,
       '[["in", 12900, "Emma said you did a great job for her. Can you do the same for me?"], ["out", 12850, "Of course Jack! Booked you in for Friday at 9am."], ["in", 12800, "Perfect, thanks!"]]'),
      ('Aisha Rahman', '61491570159', 'qr_code', 'Shop counter', 'New lead', 300, 'express', 2, null, false,
       '[["in", 3100, "Hi, I scanned the code in your shop. Do you deliver?"]]'),
      ('Tom Nguyen', '61491570313', 'instagram_ad', null, 'Lost', 900, 'inferred', 12, 'price', false,
       '[["in", 17000, "How much is the premium package?"], ["out", 16950, "Hi Tom, the premium package is $900."], ["in", 16000, "Bit over my budget, sorry. Maybe later."]]'),
      ('Sophie Martin', '61491570737', 'whatsapp', null, 'Contacted', 650, 'inferred', 1, null, false,
       '[["in", 1500, "Are you open on public holidays?"], ["out", 1480, "Hi Sophie, yes, 9am to 3pm. Would you like a booking?"], ["in", 50, "Yes please, for Monday."]]'),
      ('Daniel Kim', '61491571266', 'website', 'Contact page', 'Won', 3200, 'express', 18, null, false,
       '[["in", 25900, "We would like a regular weekly service."], ["out", 25850, "Great, Daniel. Weekly is $3,200 a quarter. Shall I send the agreement?"], ["in", 25800, "Yes please."]]'),
      ('Olivia Brown', '61491571491', 'event', 'Home Show 2026', 'Qualified', 1500, 'express', 6, null, false,
       '[["in", 8700, "We met at the Home Show. Can you send me your prices?"], ["out", 8650, "Hi Olivia, lovely to meet you! The package we discussed is $1,500."]]'),
      ('Noah Patel', '61491571804', 'phone', null, 'New lead', null, 'none', 3, null, true,
       '[["in", 4400, "Who is this?"], ["out", 4380, "Hi Noah, it is the team you called yesterday about a quote."], ["in", 4300, "STOP"]]')
    ) as t(name, wa_id, source, detail, stage_name, value, consent, days, lost, opted, chat)
  loop
    -- Skip a number the workspace already has (for example a real contact).
    continue when exists (select 1 from public.contacts where workspace_id = p_workspace and wa_id = d.wa_id);

    select id into stage from public.pipeline_stages
    where workspace_id = p_workspace and name = d.stage_name order by position limit 1;

    insert into public.contacts (workspace_id, wa_id, name, tags, stage_id, deal_value, notes, lead_source,
      lead_source_detail, lost_reason, consent_basis, consent_method, is_demo, created_at)
    values (p_workspace, d.wa_id, d.name, '{demo}', stage, d.value,
      'Demo lead. Remove all demo data from Getting started on the dashboard.',
      d.source, d.detail, case when stage is null then null else d.lost end,
      d.consent, case d.consent when 'express' then 'Ticked the consent box (demo)'
                                when 'inferred' then 'Messaged us first (demo)' end,
      true, now() - make_interval(days => d.days, hours => 2))
    returning id into c_id;

    insert into public.conversations (workspace_id, contact_id, account_id)
    values (p_workspace, c_id, acc) returning id into conv;

    last_in := null; last_at := null; last_body := null; unread := 0;
    for m in select * from jsonb_array_elements(d.chat::jsonb) loop
      last_at := now() - make_interval(mins => (m->>1)::int);
      last_body := m->>2;
      insert into public.messages (workspace_id, conversation_id, direction, type, body, status, sent_by, created_at)
      values (p_workspace, conv, m->>0, 'text', last_body,
        case when m->>0 = 'in' then 'received' else 'read' end,
        case when m->>0 = 'out' then uid end, last_at);
      if m->>0 = 'in' then last_in := last_at; unread := unread + 1; else unread := 0; end if;
    end loop;

    update public.conversations
    set last_message_at = last_at, last_message_preview = left(last_body, 140), unread_count = unread,
        status = case when d.stage_name in ('Won', 'Lost') then 'closed' else 'open' end
    where id = conv;

    update public.contacts
    set last_inbound_at = last_in,
        opted_out = d.opted, opted_out_at = case when d.opted then last_in end,
        status_changed_at = case when lead_status = 'open' then null else now() - make_interval(days => greatest(d.days - 2, 0)) end
    where id = c_id;

    update public.lead_events set created_at = now() - make_interval(days => d.days, hours => 2)
    where contact_id = c_id and kind in ('created', 'consent');

    made := made + 1;
  end loop;

  insert into public.audit_log (workspace_id, actor, action) values (p_workspace, uid, 'demo.load');
  return made;
end $$;

-- ---------------------------------------------------------------- remove
create function public.remove_demo_data(p_workspace uuid) returns int
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := (select auth.uid());
  gone int;
begin
  if uid is null or not private.has_role(p_workspace, '{owner,admin}') then
    raise exception 'Only the owner or an admin can remove demo data.' using errcode = '42501';
  end if;
  delete from public.contacts where workspace_id = p_workspace and is_demo;
  get diagnostics gone = row_count;
  delete from public.whatsapp_accounts where workspace_id = p_workspace and is_demo;
  insert into public.audit_log (workspace_id, actor, action) values (p_workspace, uid, 'demo.remove');
  return gone;
end $$;

-- ---------------------------------------------------------------- reply
-- Records a reply in a demo chat. Nothing leaves the building.
create function public.demo_reply(p_conversation uuid, p_type text, p_body text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := (select auth.uid());
  conv public.conversations;
  msg uuid;
begin
  select * into conv from public.conversations where id = p_conversation;
  if not found or uid is null or not private.is_member(conv.workspace_id) then
    raise exception 'Conversation not found.' using errcode = 'P0002';
  end if;
  if not exists (select 1 from public.whatsapp_accounts where id = conv.account_id and is_demo) then
    raise exception 'Not a demo conversation.' using errcode = 'CR422';
  end if;
  if exists (select 1 from public.contacts where id = conv.contact_id and opted_out) then
    raise exception 'This contact replied STOP.' using errcode = 'CR422';
  end if;
  if p_type not in ('text', 'template') or coalesce(char_length(trim(p_body)), 0) = 0 then
    raise exception 'Type a message.' using errcode = '22023';
  end if;

  insert into public.messages (workspace_id, conversation_id, direction, type, body, status, sent_by)
  values (conv.workspace_id, conv.id, 'out', p_type, left(p_body, 4096), 'sent', uid)
  returning id into msg;
  update public.conversations
  set last_message_at = now(), last_message_preview = left(p_body, 140), unread_count = 0
  where id = conv.id;
  return msg;
end $$;

revoke all on function public.load_demo_data(uuid), public.remove_demo_data(uuid),
  public.demo_reply(uuid, text, text) from public, anon;
grant execute on function public.load_demo_data(uuid), public.remove_demo_data(uuid),
  public.demo_reply(uuid, text, text) to authenticated;
revoke all on function private.conversations_demo_guard() from public, anon, authenticated;
