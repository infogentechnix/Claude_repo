-- Defence in depth: RLS (no policies) already hides every row of the encrypted
-- token table from users. Also drop the table-level grants Supabase adds by
-- default, so a future policy mistake still could not expose it.
-- Only the server (service_role) reads or writes these tokens.
revoke all on public.whatsapp_account_secrets from anon, authenticated;
