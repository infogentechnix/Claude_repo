-- Rolls back 0007_lead_capture.sql. Contacts keep their lead_source and
-- lead_source_detail; only the link reference and the links themselves go.
drop trigger if exists messages_lead_attribution on public.messages;
drop function if exists private.messages_lead_attribution();
drop function if exists public.submit_lead_form(text, text, text, text, boolean);
drop function if exists public.lead_form_info(text);
drop function if exists public.lead_link_open(text);
alter table public.contacts drop column if exists lead_link_id;
drop table if exists public.lead_links;
drop function if exists private.lead_links_stamp();
