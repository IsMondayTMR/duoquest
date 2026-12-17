-- Restrict development chests without publishing events, inviting users or
-- changing the global switch. Existing RPC signatures and grants are preserved.
begin;

create table duoquest_private.pilot_access (
  user_id uuid not null references auth.users(id) on delete cascade,
  event_id uuid not null references duoquest_private.chest_events(id) on delete cascade,
  expires_at timestamptz not null check (pg_catalog.isfinite(expires_at)),
  primary key (user_id, event_id)
);
create index pilot_access_event on duoquest_private.pilot_access (event_id);
alter table duoquest_private.pilot_access enable row level security;
revoke all on table duoquest_private.pilot_access from public, anon, authenticated;

-- A single undecodable event would invalidate the entire mobile response.
-- Match normalizeNearby in mobile/src/adventure-api.ts. JavaScript counts
-- supplementary characters as two UTF-16 units and trims Unicode whitespace.
create function duoquest_private.mobile_event_valid(e duoquest_private.chest_events)
returns boolean language sql immutable strict set search_path = '' as $$
  select e.title ~ U&'[^[:space:]\00A0\1680\2000-\200A\2028\2029\202F\205F\3000\FEFF]'
    and e.safe_label ~ U&'[^[:space:]\00A0\1680\2000-\200A\2028\2029\202F\205F\3000\FEFF]'
    and e.id::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
    and e.biome collate "C" ~ '^[a-zA-Z0-9_-]{1,40}$'
    and pg_catalog.length(pg_catalog.regexp_replace(e.title, U&'[\+010000-\+10FFFF]', 'xx', 'g')) <= 200
    and pg_catalog.length(pg_catalog.regexp_replace(e.safe_label, U&'[\+010000-\+10FFFF]', 'xx', 'g')) <= 500
    and e.starts_at >= timestamptz '1970-01-01 00:00:00+00'
    and e.ends_at < timestamptz '10000-01-01 00:00:00+00';
$$;
revoke all on function duoquest_private.mobile_event_valid(duoquest_private.chest_events)
  from public, anon, authenticated;

create or replace function public.get_nearby_events(
  p_latitude double precision, p_longitude double precision,
  p_radius_m double precision default 1000
)
returns jsonb language plpgsql stable security definer set search_path = '' set timezone = 'UTC' as $$
declare
  v_user uuid := duoquest_private.require_user();
  v_now timestamptz := pg_catalog.statement_timestamp();
  v_config duoquest_private.claim_config%rowtype;
begin
  if p_latitude is null or p_latitude not between -90 and 90
    or p_longitude is null or p_longitude not between -180 and 180
    or p_radius_m is null or p_radius_m <= 0 or p_radius_m > 10000 then
    raise exception using errcode = '22023', message = 'INVALID_LOCATION';
  end if;
  select * into v_config from duoquest_private.claim_config where id = 1;
  if not found or not v_config.claims_enabled then return '[]'::jsonb; end if;
  return coalesce((
    select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
      'id', q.id, 'title', q.title, 'safe_label', q.safe_label,
      'latitude', q.latitude, 'longitude', q.longitude, 'biome', q.biome,
      'starts_at', q.starts_at, 'ends_at', q.available_until, 'distance_m', q.distance_m,
      'claimed', exists (select 1 from duoquest_private.claim_receipts c where c.user_id = v_user and c.event_id = q.id),
      'is_development', q.is_development
    ) order by q.distance_m, q.id)
    from (
      select e.*, duoquest_private.distance_m(p_latitude, p_longitude, e.latitude, e.longitude) as distance_m,
        case when e.is_development then least(e.ends_at, a.expires_at) else e.ends_at end as available_until
      from duoquest_private.chest_events e
      join duoquest_private.regions r on r.id = e.region_id and r.biome = e.biome
      join duoquest_private.reward_pools p on p.id = e.pool_id and p.biome = e.biome
      left join duoquest_private.pilot_access a on a.event_id = e.id and a.user_id = v_user
      where e.active and r.enabled and p.active
        and e.is_development = (v_config.profile = 'development')
        and (not e.is_development or a.expires_at > v_now)
        and duoquest_private.mobile_event_valid(e)
        and e.starts_at <= v_now and e.ends_at > v_now
        and exists (
          select 1 from duoquest_private.reward_pool_items i
          join duoquest_private.cosmetics c on c.id = i.item_id and c.active
          where i.pool_id = e.pool_id and i.weight > 0
        )
        and e.latitude between r.min_latitude and r.max_latitude
        and e.longitude between r.min_longitude and r.max_longitude
        and duoquest_private.distance_m(p_latitude, p_longitude, e.latitude, e.longitude)
          <= least(p_radius_m, v_config.max_nearby_radius_m)
      order by distance_m, e.id limit 100
    ) q
  ), '[]'::jsonb);
end;
$$;

create or replace function public.claim_chest(
  p_event_id uuid, p_latitude double precision, p_longitude double precision,
  p_accuracy_m double precision, p_fix_captured_at timestamptz
)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  v_user uuid := duoquest_private.require_user();
  v_receipt duoquest_private.claim_receipts%rowtype;
  v_config duoquest_private.claim_config%rowtype;
  v_event record;
  v_now timestamptz;
  v_access_until timestamptz;
  v_item text;
  v_draw double precision;
  v_owned boolean;
begin
  -- Serialize all ownership/equipment writes for this user, including claims at
  -- different events which happen to drop the same cosmetic.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('duoquest:user:' || v_user::text, 0));
  -- A lost response can still be recovered after a pilot ends. This path
  -- only reads the caller's original receipt and never draws a new reward.
  select * into v_receipt from duoquest_private.claim_receipts
    where user_id = v_user and event_id = p_event_id;
  if found then return duoquest_private.receipt_json(v_receipt, true); end if;

  select * into v_config from duoquest_private.claim_config where id = 1 for share;
  if not found or not v_config.claims_enabled then
    raise exception using errcode = 'P0001', message = 'CLAIMS_DISABLED';
  end if;
  select e.*, r.enabled as region_enabled, r.min_latitude, r.max_latitude,
    r.min_longitude, r.max_longitude, p.active as pool_active
    into v_event
    from duoquest_private.chest_events e
    join duoquest_private.regions r on r.id = e.region_id and r.biome = e.biome
    join duoquest_private.reward_pools p on p.id = e.pool_id and p.biome = e.biome
    where e.id = p_event_id and e.is_development = (v_config.profile = 'development')
      and duoquest_private.mobile_event_valid(e)
    for share of e, r, p;
  if not found then
    raise exception using errcode = 'P0001', message = 'EVENT_NOT_AVAILABLE';
  end if;
  -- Serialize new claims with revocation. Check expiry after any lock wait.
  if v_event.is_development then
    select a.expires_at into v_access_until from duoquest_private.pilot_access a
      where a.user_id = v_user and a.event_id = p_event_id for share;
  end if;
  v_now := pg_catalog.clock_timestamp();
  if (v_event.is_development and (v_access_until is null or v_access_until <= v_now))
    or not v_event.active or not v_event.region_enabled or not v_event.pool_active
    or v_event.starts_at > v_now or v_event.ends_at <= v_now
    or v_event.latitude not between v_event.min_latitude and v_event.max_latitude
    or v_event.longitude not between v_event.min_longitude and v_event.max_longitude then
    raise exception using errcode = 'P0001', message = 'EVENT_NOT_AVAILABLE';
  end if;
  if p_latitude is null or p_latitude not between -90 and 90
    or p_longitude is null or p_longitude not between -180 and 180 then
    raise exception using errcode = '22023', message = 'INVALID_LOCATION';
  end if;
  if p_accuracy_m is null or p_accuracy_m <= 0 or p_accuracy_m > v_config.max_accuracy_m then
    raise exception using errcode = '22023', message = 'LOCATION_INACCURATE';
  end if;
  if p_fix_captured_at is null
    or p_fix_captured_at < v_now - pg_catalog.make_interval(secs => v_config.max_fix_age_s)
    or p_fix_captured_at > v_now + pg_catalog.make_interval(secs => v_config.max_future_skew_s) then
    raise exception using errcode = '22023', message = 'LOCATION_STALE';
  end if;
  if duoquest_private.distance_m(p_latitude, p_longitude, v_event.latitude, v_event.longitude) > v_config.claim_radius_m then
    raise exception using errcode = 'P0001', message = 'LOCATION_TOO_FAR';
  end if;

  -- Pool and weights are server-owned. No reward ID or biome is accepted from
  -- the client. These development weights are not finalized drop probabilities.
  v_draw := pg_catalog.random();
  select candidates.item_id into v_item
  from (
    select i.item_id,
      pg_catalog.sum(i.weight::bigint) over (order by i.item_id) as cumulative_weight,
      pg_catalog.sum(i.weight::bigint) over () as total_weight
    from duoquest_private.reward_pool_items i
    join duoquest_private.cosmetics c on c.id = i.item_id and c.active
    where i.pool_id = v_event.pool_id
  ) candidates
  where candidates.cumulative_weight > v_draw * candidates.total_weight
  order by candidates.cumulative_weight limit 1;
  if v_item is null then
    raise exception using errcode = 'P0001', message = 'REWARD_POOL_EMPTY';
  end if;
  select exists (select 1 from duoquest_private.owned_cosmetics i where i.user_id = v_user and i.item_id = v_item) into v_owned;
  insert into duoquest_private.claim_receipts (user_id, event_id, item_id, acquired_at, already_owned)
    values (v_user, p_event_id, v_item, v_now, v_owned) returning * into v_receipt;
  insert into duoquest_private.owned_cosmetics (user_id, item_id, first_event_id, acquired_at)
    values (v_user, v_item, p_event_id, v_now) on conflict (user_id, item_id) do nothing;
  return duoquest_private.receipt_json(v_receipt, false);
end;
$$;

commit;
