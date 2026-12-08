-- WhatsApp CRM: initial schema.
-- Security model:
--   * Every row belongs to a workspace. Row-Level Security limits users to
--     workspaces they are members of.
--   * WhatsApp access tokens live in whatsapp_account_secrets, which has RLS on
--     and NO policies: only the server (service role) can read it.
--   * Messages, memberships and the audit log are written only by the server
--     (service role), so a browser can never forge a sent message or grant
--     itself a role.
--   * Composite foreign keys stop a row pointing at another workspace's rows.

create type public.member_role as enum ('owner', 'admin', 'agent');

create table public.workspaces (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 100),
  created_at timestamptz not null default now()
);

create table public.workspace_members (
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  role public.member_role not null default 'agent',
  display_name text check (char_length(display_name) <= 100),
  created_at timestamptz not null default now(),
  primary key (workspace_id, user_id)
);
create index workspace_members_user_idx on public.workspace_members (user_id);

-- Membership helpers. SECURITY DEFINER so policies can call them without
-- recursing into workspace_members' own policies.
create function public.is_member(ws uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.workspace_members m
    where m.workspace_id = ws and m.user_id = (select auth.uid())
  );
$$;

create function public.has_role(ws uuid, roles public.member_role[]) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.workspace_members m
    where m.workspace_id = ws and m.user_id = (select auth.uid()) and m.role = any (roles)
  );
$$;

create table public.whatsapp_accounts (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  phone_number_id text not null unique check (phone_number_id ~ '^[0-9]{5,30}$'),
  waba_id text not null check (waba_id ~ '^[0-9]{5,30}$'),
  display_phone text check (char_length(display_phone) <= 40),
  label text check (char_length(label) <= 100),
  created_at timestamptz not null default now(),
  unique (id, workspace_id)
);

create table public.whatsapp_account_secrets (
  account_id uuid primary key references public.whatsapp_accounts (id) on delete cascade,
  access_token_enc text not null,
  updated_at timestamptz not null default now()
);

create table public.pipeline_stages (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 60),
  position int not null default 0,
  color text not null default '#64748b' check (color ~ '^#[0-9a-fA-F]{6}$'),
  unique (workspace_id, name),
  unique (id, workspace_id)
);

create table public.contacts (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  wa_id text not null check (wa_id ~ '^[0-9]{6,20}$'),
  name text check (char_length(name) <= 120),
  email text check (char_length(email) <= 254),
  tags text[] not null default '{}' check (cardinality(tags) <= 30),
  stage_id uuid,
  deal_value numeric(12, 2) check (deal_value >= 0),
  notes text check (char_length(notes) <= 5000),
  opted_out boolean not null default false,
  opted_out_at timestamptz,
  last_inbound_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (workspace_id, wa_id),
  unique (id, workspace_id),
  foreign key (stage_id, workspace_id)
    references public.pipeline_stages (id, workspace_id) on delete set null (stage_id)
);
create index contacts_tags_idx on public.contacts using gin (tags);

create table public.conversations (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  contact_id uuid not null,
  account_id uuid not null,
  status text not null default 'open' check (status in ('open', 'pending', 'closed')),
  assigned_to uuid references auth.users (id) on delete set null,
  last_message_at timestamptz not null default now(),
  last_message_preview text,
  unread_count int not null default 0 check (unread_count >= 0),
  created_at timestamptz not null default now(),
  unique (contact_id, account_id),
  unique (id, workspace_id),
  foreign key (contact_id, workspace_id)
    references public.contacts (id, workspace_id) on delete cascade,
  foreign key (account_id, workspace_id)
    references public.whatsapp_accounts (id, workspace_id) on delete cascade
);
create index conversations_ws_last_idx on public.conversations (workspace_id, last_message_at desc);

create table public.messages (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  conversation_id uuid not null,
  wamid text unique,
  direction text not null check (direction in ('in', 'out')),
  type text not null default 'text' check (char_length(type) <= 30),
  body text check (char_length(body) <= 8192),
  status text not null check (status in ('received', 'queued', 'sent', 'delivered', 'read', 'failed')),
  error text check (char_length(error) <= 500),
  sent_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  foreign key (conversation_id, workspace_id)
    references public.conversations (id, workspace_id) on delete cascade
);
create index messages_conv_created_idx on public.messages (conversation_id, created_at);

create table public.auto_replies (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  keyword text not null check (char_length(keyword) between 1 and 60),
  match_type text not null default 'exact' check (match_type in ('exact', 'contains')),
  reply text not null check (char_length(reply) between 1 and 4096),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (workspace_id, keyword)
);

create table public.audit_log (
  id bigint generated always as identity primary key,
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  actor uuid references auth.users (id) on delete set null,
  action text not null,
  detail jsonb not null default '{}',
  created_at timestamptz not null default now()
);
create index audit_log_ws_idx on public.audit_log (workspace_id, created_at desc);

-- A row may never be moved to another workspace.
create function public.prevent_workspace_change() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.workspace_id <> old.workspace_id then
    raise exception 'workspace_id cannot be changed';
  end if;
  return new;
end $$;

create function public.touch_updated_at() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end $$;

do $$
declare t text;
begin
  foreach t in array array['whatsapp_accounts','pipeline_stages','contacts','conversations','messages','auto_replies','workspace_members']
  loop
    execute format('create trigger %I_ws_lock before update on public.%I for each row execute function public.prevent_workspace_change()', t, t);
  end loop;
end $$;
create trigger contacts_touch before update on public.contacts
  for each row execute function public.touch_updated_at();

-- ---------------------------------------------------------------- RLS
alter table public.workspaces enable row level security;
alter table public.workspace_members enable row level security;
alter table public.whatsapp_accounts enable row level security;
alter table public.whatsapp_account_secrets enable row level security;
alter table public.pipeline_stages enable row level security;
alter table public.contacts enable row level security;
alter table public.conversations enable row level security;
alter table public.messages enable row level security;
alter table public.auto_replies enable row level security;
alter table public.audit_log enable row level security;

-- Nothing is readable without signing in.
revoke all on all tables in schema public from anon;
revoke all on all functions in schema public from anon, public;

create policy ws_select on public.workspaces for select to authenticated
  using (public.is_member(id));
create policy ws_update on public.workspaces for update to authenticated
  using (public.has_role(id, '{owner,admin}')) with check (public.has_role(id, '{owner,admin}'));

-- Memberships: readable by co-members; changed only by the server.
create policy members_select on public.workspace_members for select to authenticated
  using (public.is_member(workspace_id));

-- WhatsApp numbers: readable by members; connected only by the server
-- (because the token must be encrypted there).
create policy wa_select on public.whatsapp_accounts for select to authenticated
  using (public.is_member(workspace_id));
-- whatsapp_account_secrets: no policies on purpose.

create policy stages_select on public.pipeline_stages for select to authenticated
  using (public.is_member(workspace_id));
create policy stages_write on public.pipeline_stages for all to authenticated
  using (public.has_role(workspace_id, '{owner,admin}'))
  with check (public.has_role(workspace_id, '{owner,admin}'));

create policy contacts_select on public.contacts for select to authenticated
  using (public.is_member(workspace_id));
create policy contacts_insert on public.contacts for insert to authenticated
  with check (public.is_member(workspace_id));
create policy contacts_update on public.contacts for update to authenticated
  using (public.is_member(workspace_id)) with check (public.is_member(workspace_id));
create policy contacts_delete on public.contacts for delete to authenticated
  using (public.has_role(workspace_id, '{owner,admin}'));

create policy conv_select on public.conversations for select to authenticated
  using (public.is_member(workspace_id));
create policy conv_update on public.conversations for update to authenticated
  using (public.is_member(workspace_id)) with check (public.is_member(workspace_id));

create policy msg_select on public.messages for select to authenticated
  using (public.is_member(workspace_id));

create policy ar_select on public.auto_replies for select to authenticated
  using (public.is_member(workspace_id));
create policy ar_write on public.auto_replies for all to authenticated
  using (public.has_role(workspace_id, '{owner,admin}'))
  with check (public.has_role(workspace_id, '{owner,admin}'));

create policy audit_select on public.audit_log for select to authenticated
  using (public.has_role(workspace_id, '{owner,admin}'));

-- Agents may only change a conversation's status, assignee and unread count.
revoke update on public.conversations from authenticated;
grant update (status, assigned_to, unread_count) on public.conversations to authenticated;
-- Members may not flip the opt-out flag back on a contact who said STOP.
revoke update on public.contacts from authenticated;
grant update (name, email, tags, stage_id, deal_value, notes) on public.contacts to authenticated;
revoke insert on public.contacts from authenticated;
grant insert (workspace_id, wa_id, name, email, tags, stage_id, deal_value, notes) on public.contacts to authenticated;

-- ---------------------------------------------------------------- RPCs
create function public.create_workspace(p_name text) returns uuid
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

-- Stores one inbound WhatsApp message atomically. Idempotent on wamid, so
-- Meta's webhook retries never create duplicates. Server (service role) only.
create function public.ingest_inbound(
  p_phone_number_id text, p_wa_id text, p_profile_name text, p_wamid text,
  p_type text, p_body text, p_sent_at timestamptz, p_opt text
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  acc public.whatsapp_accounts;
  c_id uuid;
  conv_id uuid;
  inserted boolean := false;
  opted boolean;
begin
  select * into acc from public.whatsapp_accounts where phone_number_id = p_phone_number_id;
  if not found then return jsonb_build_object('ok', false, 'reason', 'unknown_number'); end if;

  insert into public.contacts (workspace_id, wa_id, name, last_inbound_at)
  values (acc.workspace_id, p_wa_id, nullif(left(p_profile_name, 120), ''), p_sent_at)
  on conflict (workspace_id, wa_id) do update set
    name = coalesce(public.contacts.name, excluded.name),
    last_inbound_at = greatest(public.contacts.last_inbound_at, excluded.last_inbound_at)
  returning id into c_id;

  if p_opt = 'out' then
    update public.contacts set opted_out = true, opted_out_at = now() where id = c_id;
  elsif p_opt = 'in' then
    update public.contacts set opted_out = false, opted_out_at = null where id = c_id;
  end if;
  select opted_out into opted from public.contacts where id = c_id;

  insert into public.conversations (workspace_id, contact_id, account_id)
  values (acc.workspace_id, c_id, acc.id)
  on conflict (contact_id, account_id) do nothing;
  select id into conv_id from public.conversations where contact_id = c_id and account_id = acc.id;

  insert into public.messages (workspace_id, conversation_id, wamid, direction, type, body, status, created_at)
  values (acc.workspace_id, conv_id, p_wamid, 'in', left(p_type, 30), left(p_body, 8192), 'received', p_sent_at)
  on conflict (wamid) do nothing;
  get diagnostics inserted = row_count;

  if inserted then
    update public.conversations set
      last_message_at = greatest(last_message_at, p_sent_at),
      last_message_preview = left(p_body, 140),
      unread_count = unread_count + 1,
      status = case when status = 'closed' then 'open' else status end
    where id = conv_id;
  end if;

  return jsonb_build_object('ok', true, 'inserted', inserted, 'workspace_id', acc.workspace_id,
    'account_id', acc.id, 'contact_id', c_id, 'conversation_id', conv_id, 'opted_out', opted);
end $$;

-- Applies a delivery receipt without ever moving status backwards
-- (e.g. a late "delivered" never overwrites "read").
create function public.apply_status(p_wamid text, p_status text, p_error text)
returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  rank_new int := case p_status when 'sent' then 1 when 'delivered' then 2 when 'read' then 3 when 'failed' then 9 else -1 end;
begin
  if rank_new < 0 then return false; end if;
  update public.messages m set status = p_status, error = left(p_error, 500)
  where m.wamid = p_wamid and m.direction = 'out'
    and (case m.status when 'queued' then 0 when 'sent' then 1 when 'delivered' then 2 when 'read' then 3 when 'failed' then 9 else 0 end) < rank_new;
  return found;
end $$;

-- Records an outbound message the server has just sent. Server only.
create function public.record_outbound(
  p_conversation_id uuid, p_wamid text, p_type text, p_body text, p_status text,
  p_error text, p_sent_by uuid
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  conv public.conversations;
  msg_id uuid;
begin
  select * into conv from public.conversations where id = p_conversation_id;
  if not found then raise exception 'conversation not found'; end if;
  insert into public.messages (workspace_id, conversation_id, wamid, direction, type, body, status, error, sent_by)
  values (conv.workspace_id, conv.id, p_wamid, 'out', p_type, left(p_body, 8192), p_status, left(p_error, 500), p_sent_by)
  returning id into msg_id;
  update public.conversations set last_message_at = now(), last_message_preview = left(p_body, 140)
  where id = conv.id;
  return msg_id;
end $$;

revoke all on function public.create_workspace(text) from public, anon;
revoke all on function public.ingest_inbound(text, text, text, text, text, text, timestamptz, text) from public, anon, authenticated;
revoke all on function public.apply_status(text, text, text) from public, anon, authenticated;
revoke all on function public.record_outbound(uuid, text, text, text, text, text, uuid) from public, anon, authenticated;
grant execute on function public.create_workspace(text) to authenticated;
grant execute on function public.is_member(uuid), public.has_role(uuid, public.member_role[]) to authenticated;
grant execute on function public.ingest_inbound(text, text, text, text, text, text, timestamptz, text),
  public.apply_status(text, text, text),
  public.record_outbound(uuid, text, text, text, text, text, uuid) to service_role;

-- Live inbox updates (Supabase Realtime respects RLS).
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.messages, public.conversations;
  end if;
end $$;
