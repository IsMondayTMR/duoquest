-- Run as project owner, never from the app. No user IDs, coordinates or writes.
-- This checks effective database permissions, not Data API exposure or venue safety.
with client_roles(role_name) as (values ('anon'::name), ('authenticated'::name)),
private_tables as (
  select oid, relrowsecurity
  from pg_class
  where relnamespace = 'duoquest_private'::regnamespace and relkind in ('r', 'p')
),
rpc as (
  select p.oid, p.prosecdef, p.proconfig
  from pg_proc p
  where p.pronamespace = 'public'::regnamespace
    and p.proname in ('get_adventure_state', 'get_nearby_events', 'claim_chest', 'equip_cosmetic', 'equip_outfit')
)
select
  (select count(*)::int from private_tables) as private_tables,
  (select count(*)::int from private_tables where relrowsecurity) as rls_tables,
  exists (select from client_roles where has_schema_privilege(role_name, 'duoquest_private', 'USAGE,CREATE'))
    as private_schema_access,
  exists (
    select from client_roles cross join private_tables
    where has_table_privilege(role_name, oid, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
       or has_any_column_privilege(role_name, oid, 'SELECT,INSERT,UPDATE,REFERENCES')
  ) as private_table_grants,
  exists (
    select from client_roles cross join pg_proc p
    where p.pronamespace = 'duoquest_private'::regnamespace and has_function_privilege(role_name, p.oid, 'EXECUTE')
  ) as private_function_grants,
  (select count(*)::int from rpc) as rpc_count,
  (select count(*)::int from rpc where has_function_privilege('anon', oid, 'EXECUTE')) as signed_out_rpc,
  (select count(*)::int from rpc where has_function_privilege('authenticated', oid, 'EXECUTE')) as signed_in_rpc,
  (select count(*)::int from rpc where prosecdef and 'search_path=""' = any(proconfig)) as definer_with_empty_path,
  (select profile from duoquest_private.claim_config where id = 1) as profile,
  (select claims_enabled from duoquest_private.claim_config where id = 1) as claims_enabled,
  (select count(*)::int from duoquest_private.regions) as regions,
  (select count(*)::int from duoquest_private.reward_pools) as reward_pools,
  (select count(*)::int from duoquest_private.chest_events) as events,
  (select count(*)::int from duoquest_private.claim_receipts) as receipts,
  (select count(distinct slot)::int from duoquest_private.cosmetics
   where active and set_id = 'forest' and id = 'forest-' || slot) as forest_slots;
