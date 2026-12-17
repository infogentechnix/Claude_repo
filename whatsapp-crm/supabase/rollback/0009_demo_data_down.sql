-- Rolls back 0009_demo_data.sql: deletes all demo leads, chats and demo
-- numbers, then removes the demo functions and columns.
delete from public.contacts where is_demo;
delete from public.whatsapp_accounts where is_demo;
drop trigger if exists conversations_demo_guard on public.conversations;
drop function if exists private.conversations_demo_guard();
drop function if exists public.demo_reply(uuid, text, text);
drop function if exists public.remove_demo_data(uuid);
drop function if exists public.load_demo_data(uuid);
drop index if exists public.whatsapp_accounts_one_demo;
alter table public.whatsapp_accounts drop constraint whatsapp_accounts_phone_number_id_check;
alter table public.whatsapp_accounts drop constraint whatsapp_accounts_waba_id_check;
alter table public.whatsapp_accounts
  add constraint whatsapp_accounts_phone_number_id_check check (phone_number_id ~ '^[0-9]{5,30}$'),
  add constraint whatsapp_accounts_waba_id_check check (waba_id ~ '^[0-9]{5,30}$');
alter table public.whatsapp_accounts drop column is_demo;
alter table public.contacts drop column is_demo;
