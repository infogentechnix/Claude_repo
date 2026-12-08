-- Move the RLS helper functions out of the API-exposed "public" schema, so
-- they are no longer callable as /rest/v1/rpc endpoints. Policies reference
-- functions by OID, so they keep working unchanged.
create schema if not exists private;
revoke all on schema private from public, anon;
grant usage on schema private to authenticated, service_role;
alter function public.is_member(uuid) set schema private;
alter function public.has_role(uuid, public.member_role[]) set schema private;
