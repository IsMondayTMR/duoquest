-- Owner-only grant review after the optional migration. It does not test
-- policy behavior or Auth wiring. Never call the hook to inspect its state.
with clients(role_name) as (values ('anon'::name), ('authenticated'::name)),
objects as (
  select 'duoquest_auth.signup_budget'::regclass as counter,
         'duoquest_auth.before_user_created(jsonb)'::regprocedure as hook,
         'supabase_auth_admin'::name as auth_role
)
select
  hourly_limit,
  case when window_start >= date_trunc('hour', statement_timestamp(), 'UTC')
       then admitted else 0 end as admitted_this_hour,
  (select relrowsecurity from pg_class where oid = counter) as rls_enabled,
  (select not prosecdef and 'search_path=""' = any(proconfig) from pg_proc where oid = hook)
    as invoker_with_empty_path,
  exists (
    select from clients
    where has_schema_privilege(role_name, 'duoquest_auth', 'USAGE,CREATE')
       or has_function_privilege(role_name, hook, 'EXECUTE')
       or has_table_privilege(role_name, counter, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
       or has_any_column_privilege(role_name, counter, 'SELECT,INSERT,UPDATE,REFERENCES')
  ) as client_grants,
  has_schema_privilege(auth_role, 'duoquest_auth', 'USAGE')
    and has_function_privilege(auth_role, hook, 'EXECUTE')
    and has_table_privilege(auth_role, counter, 'SELECT')
    and has_column_privilege(auth_role, counter, 'window_start', 'UPDATE')
    and has_column_privilege(auth_role, counter, 'admitted', 'UPDATE') as auth_has_required_grants,
  has_column_privilege(auth_role, counter, 'hourly_limit', 'UPDATE') as auth_can_set_limit
from objects cross join duoquest_auth.signup_budget where id = 1;
