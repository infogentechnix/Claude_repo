-- Stage 2: lead capture. Tracked WhatsApp links (for a website button, a QR
-- code or an ad) and an optional hosted lead form per link.
--
-- A link opens WhatsApp with a pre-filled message ending in "[ref CODE]".
-- When that message arrives, the new contact is credited to the link.
-- The form records Spam Act consent only when the visitor ticks the box.

-- ---------------------------------------------------------------- links
create table public.lead_links (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  code text not null unique check (code ~ '^[A-HJ-NP-Z2-9]{6}$'),
  name text not null check (char_length(trim(name)) between 1 and 80),
  source text not null check (source in ('whatsapp', 'website', 'qr_code', 'facebook_ad', 'instagram_ad',
    'google', 'referral', 'phone', 'walk_in', 'event', 'other')),
  source_detail text check (char_length(source_detail) <= 120),
  wa_number text not null check (wa_number ~ '^[0-9]{8,15}$'),
  prefill text not null default '' check (char_length(prefill) <= 300),
  form_enabled boolean not null default false,
  form_heading text check (char_length(form_heading) <= 120),
  privacy_url text check (privacy_url ~ '^https://[^[:space:]]{4,}$' and char_length(privacy_url) <= 300),
  active boolean not null default true,
  clicks integer not null default 0 check (clicks >= 0),
  form_submissions integer not null default 0 check (form_submissions >= 0),
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  unique (id, workspace_id)
);
create index lead_links_ws_idx on public.lead_links (workspace_id, created_at desc);

alter table public.lead_links enable row level security;
revoke all on public.lead_links from public, anon, authenticated;
grant select, delete on public.lead_links to authenticated;
-- Counters, the code and the owner are set by the server, never by a member.
grant insert (workspace_id, code, name, source, source_detail, wa_number, prefill, form_enabled,
  form_heading, privacy_url, active) on public.lead_links to authenticated;
grant update (name, source, source_detail, wa_number, prefill, form_enabled, form_heading,
  privacy_url, active) on public.lead_links to authenticated;

create policy lead_links_select on public.lead_links for select to authenticated
  using (private.is_member(workspace_id));
create policy lead_links_insert on public.lead_links for insert to authenticated
  with check (private.has_role(workspace_id, '{owner,admin}'));
create policy lead_links_update on public.lead_links for update to authenticated
  using (private.has_role(workspace_id, '{owner,admin}'))
  with check (private.has_role(workspace_id, '{owner,admin}'));
create policy lead_links_delete on public.lead_links for delete to authenticated
  using (private.has_role(workspace_id, '{owner,admin}'));

create function private.lead_links_stamp() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.created_by := (select auth.uid());
  new.clicks := 0;
  new.form_submissions := 0;
  return new;
end $$;
create trigger lead_links_stamp before insert on public.lead_links
  for each row execute function private.lead_links_stamp();

-- Which link brought a contact in. Set by the system only.
alter table public.contacts add column lead_link_id uuid;
alter table public.contacts add constraint contacts_lead_link_fk
  foreign key (lead_link_id, workspace_id) references public.lead_links (id, workspace_id)
  on delete set null (lead_link_id);
create index contacts_lead_link_idx on public.contacts (lead_link_id) where lead_link_id is not null;

-- ---------------------------------------------------------------- attribution
-- The first message from a contact that carries "[ref CODE]" credits the
-- contact to that link (same workspace, active link). Returning contacts keep
-- their original source.
create function private.messages_lead_attribution() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  ref text;
  link public.lead_links;
begin
  if new.direction <> 'in' or new.body is null then return null; end if;
  ref := (regexp_match(new.body, '\[ref ([A-HJ-NP-Z2-9]{6})\]'))[1];
  if ref is null then return null; end if;
  select * into link from public.lead_links l
  where l.code = ref and l.workspace_id = new.workspace_id and l.active;
  if not found then return null; end if;

  update public.contacts c set
    lead_link_id = link.id,
    lead_source = link.source,
    lead_source_detail = left(coalesce(nullif(trim(link.source_detail), ''), link.name), 120)
  from public.conversations v
  where v.id = new.conversation_id and c.id = v.contact_id
    and c.lead_link_id is null
    and (c.first_inbound_at is null or c.first_inbound_at >= new.created_at)
    and not exists (
      select 1 from public.messages m
      where m.conversation_id = new.conversation_id and m.direction = 'in'
        and m.id <> new.id and m.created_at < new.created_at
    );
  return null;
end $$;

-- Runs before messages_lead_timing (triggers fire in name order).
create trigger messages_lead_attribution after insert on public.messages
  for each row execute function private.messages_lead_attribution();

-- ---------------------------------------------------------------- server-only
-- Opening a link: counts the click and returns where to send the visitor.
create function public.lead_link_open(p_code text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  link public.lead_links;
begin
  if p_code is null or p_code !~ '^[A-HJ-NP-Z2-9]{6}$' then
    return jsonb_build_object('ok', false);
  end if;
  update public.lead_links set clicks = clicks + 1
  where code = p_code and active
  returning * into link;
  if not found then return jsonb_build_object('ok', false); end if;
  return jsonb_build_object('ok', true, 'wa_number', link.wa_number, 'prefill', link.prefill, 'code', link.code);
end $$;

-- What the public form page needs to show (no counters, no workspace id).
create function public.lead_form_info(p_code text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  r record;
begin
  if p_code is null or p_code !~ '^[A-HJ-NP-Z2-9]{6}$' then return null; end if;
  select l.form_heading, l.privacy_url, l.prefill, l.wa_number, w.name as business
  into r
  from public.lead_links l join public.workspaces w on w.id = l.workspace_id
  where l.code = p_code and l.active and l.form_enabled;
  if not found then return null; end if;
  return jsonb_build_object('business', r.business, 'heading', r.form_heading, 'privacy_url', r.privacy_url,
    'prefill', r.prefill, 'wa_number', r.wa_number);
end $$;

-- A form submission. New contacts take the link's source; existing ones keep
-- theirs. Consent is recorded only when the box was ticked, and never for a
-- contact who replied STOP (they must send START).
create function public.submit_lead_form(
  p_code text, p_name text, p_wa_id text, p_message text, p_consent boolean
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  link public.lead_links;
  c public.contacts;
  is_new boolean;
  note text;
begin
  if p_code is null or p_code !~ '^[A-HJ-NP-Z2-9]{6}$' then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
  if p_wa_id is null or p_wa_id !~ '^[0-9]{8,15}$' then return jsonb_build_object('ok', false, 'reason', 'bad_phone'); end if;
  select * into link from public.lead_links where code = p_code and active and form_enabled;
  if not found then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;

  select * into c from public.contacts where workspace_id = link.workspace_id and wa_id = p_wa_id;
  is_new := not found;
  if is_new then
    insert into public.contacts (workspace_id, wa_id, name, lead_source, lead_source_detail, lead_link_id)
    values (link.workspace_id, p_wa_id, nullif(left(trim(p_name), 120), ''), link.source,
      left(coalesce(nullif(trim(link.source_detail), ''), link.name), 120), link.id)
    returning * into c;
  elsif c.lead_link_id is null then
    update public.contacts set lead_link_id = link.id where id = c.id returning * into c;
  end if;

  note := left(trim(coalesce(p_message, '')), 1000);
  if note <> '' then
    update public.contacts set notes = left(
      concat_ws(E'\n\n', nullif(notes, ''), 'Web form (' || to_char(now() at time zone 'Australia/Sydney', 'DD Mon YYYY') || '): ' || note),
      5000)
    where id = c.id;
  end if;

  if coalesce(p_consent, false) and not c.opted_out and c.consent_basis <> 'express' then
    update public.contacts set consent_basis = 'express',
      consent_method = left('Ticked the marketing box on the web form "' || link.name || '"', 200)
    where id = c.id;
  end if;

  update public.lead_links set form_submissions = form_submissions + 1 where id = link.id;
  return jsonb_build_object('ok', true, 'new_contact', is_new, 'wa_number', link.wa_number,
    'prefill', link.prefill, 'code', link.code);
end $$;

revoke all on function public.lead_link_open(text), public.lead_form_info(text),
  public.submit_lead_form(text, text, text, text, boolean) from public, anon, authenticated;
grant execute on function public.lead_link_open(text), public.lead_form_info(text),
  public.submit_lead_form(text, text, text, text, boolean) to service_role;
revoke all on function private.lead_links_stamp(), private.messages_lead_attribution() from public, anon, authenticated;
