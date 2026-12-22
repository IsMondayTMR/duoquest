-- Optional development pilot. Installing this does not attach an Auth hook.
-- The project owner must separately choose a positive limit and wire the hook.
create schema duoquest_auth;
revoke all on schema duoquest_auth from public, anon, authenticated;
grant usage on schema duoquest_auth to supabase_auth_admin;

-- One project-wide counter. Keep no request, address, or identity details.
create table duoquest_auth.signup_budget (
  id smallint primary key check (id = 1),
  hourly_limit integer check (hourly_limit > 0),
  window_start timestamptz,
  admitted integer not null default 0 check (admitted >= 0),
  check ((window_start is null) = (admitted = 0))
);
insert into duoquest_auth.signup_budget (id) values (1);

alter table duoquest_auth.signup_budget enable row level security;
revoke all on duoquest_auth.signup_budget from public, anon, authenticated, supabase_auth_admin;
grant select, update (window_start, admitted) on duoquest_auth.signup_budget to supabase_auth_admin;
create policy read_signup_budget on duoquest_auth.signup_budget
  for select to supabase_auth_admin using (id = 1);
create policy count_signups on duoquest_auth.signup_budget
  for update to supabase_auth_admin using (id = 1) with check (id = 1);

create function duoquest_auth.before_user_created(event jsonb)
returns jsonb
language plpgsql volatile security invoker
set search_path = ''
as $$
declare
  budget duoquest_auth.signup_budget%rowtype;
  current_hour timestamptz;
begin
  -- Only the Auth server's boolean is authoritative. Ignore user metadata.
  if event #> '{user,is_anonymous}' is distinct from 'true'::jsonb then
    return '{}'::jsonb;
  end if;

  select * into strict budget from duoquest_auth.signup_budget where id = 1 for update;
  if budget.hourly_limit is null then
    return '{}'::jsonb;
  end if;

  -- Sample the server clock after acquiring the row. Concurrent admissions
  -- must see the previous commit, including a rollover or a changed limit.
  current_hour := date_trunc('hour', clock_timestamp(), 'UTC');
  if budget.window_start is null or budget.window_start < current_hour then
    budget.window_start := current_hour;
    budget.admitted := 0;
  end if;
  if budget.admitted >= budget.hourly_limit then
    return '{"error":{"http_code":429,"message":"Anonymous signup limit reached."}}'::jsonb;
  end if;

  -- The Auth service can still fail to create the user after this admission.
  update duoquest_auth.signup_budget
     set window_start = budget.window_start, admitted = budget.admitted + 1
   where id = 1;
  if not found then
    raise exception 'Signup counter unavailable';
  end if;
  return '{}'::jsonb;
end;
$$;

revoke all on function duoquest_auth.before_user_created(jsonb) from public, anon, authenticated;
grant execute on function duoquest_auth.before_user_created(jsonb) to supabase_auth_admin;
