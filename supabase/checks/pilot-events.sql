-- Owner-only configuration review. Counts may overlap. Time buckets ignore
-- the global switch and do not establish participant access or venue safety.
with config as (
  select profile, claims_enabled from duoquest_private.claim_config where id = 1
), checks as (
  select e.starts_at, e.ends_at,
    e.is_development is distinct from (c.profile = 'development') as profile_mismatch,
    -- Equivalent to the migration's mobile_event_valid, also usable before installation.
    not (e.title ~ U&'[^[:space:]\00A0\1680\2000-\200A\2028\2029\202F\205F\3000\FEFF]'
      and e.safe_label ~ U&'[^[:space:]\00A0\1680\2000-\200A\2028\2029\202F\205F\3000\FEFF]') as blank_labels,
    not (e.id::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
      and e.biome collate "C" ~ '^[a-zA-Z0-9_-]{1,40}$'
      and pg_catalog.length(pg_catalog.regexp_replace(e.title, U&'[\+010000-\+10FFFF]', 'xx', 'g')) <= 200
      and pg_catalog.length(pg_catalog.regexp_replace(e.safe_label, U&'[\+010000-\+10FFFF]', 'xx', 'g')) <= 500
      and e.starts_at >= timestamptz '1970-01-01 00:00:00+00'
      and e.ends_at < timestamptz '10000-01-01 00:00:00+00') as unsupported_metadata,
    e.latitude not between r.min_latitude and r.max_latitude
      or e.longitude not between r.min_longitude and r.max_longitude as outside_region,
    not r.enabled as disabled_region,
    not p.active as disabled_pool,
    not exists (
      select from duoquest_private.reward_pool_items i
      join duoquest_private.cosmetics a on a.id = i.item_id and a.active
      where i.pool_id = p.id and i.weight > 0
    ) as no_active_rewards,
    not isfinite(e.starts_at) or not isfinite(e.ends_at) or e.starts_at >= e.ends_at as invalid_window
  from duoquest_private.chest_events e
  join duoquest_private.regions r on r.id = e.region_id and r.biome = e.biome
  join duoquest_private.reward_pools p on p.id = e.pool_id and p.biome = e.biome
  left join config c on true
  where e.active
), reviewed as (
  select *, not (profile_mismatch or blank_labels or unsupported_metadata or outside_region or disabled_region
    or disabled_pool or no_active_rewards or invalid_window) as configured
  from checks
)
select
  (select profile from config) as profile,
  (select claims_enabled from config) as claims_enabled,
  count(*)::int as active_events,
  count(*) filter (where profile_mismatch)::int as profile_mismatch,
  count(*) filter (where blank_labels)::int as blank_labels,
  count(*) filter (where unsupported_metadata)::int as unsupported_metadata,
  count(*) filter (where outside_region)::int as outside_region,
  count(*) filter (where disabled_region)::int as disabled_region,
  count(*) filter (where disabled_pool)::int as disabled_pool,
  count(*) filter (where no_active_rewards)::int as no_active_rewards,
  count(*) filter (where invalid_window)::int as invalid_window,
  count(*) filter (where not invalid_window and ends_at <= statement_timestamp())::int as expired,
  count(*) filter (where configured and starts_at > statement_timestamp())::int as scheduled,
  count(*) filter (where configured and starts_at <= statement_timestamp() and ends_at > statement_timestamp())::int as current_events
from reviewed;
