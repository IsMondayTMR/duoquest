-- DuoQuest M3 prototype. No published events or ownership are granted here.
-- Deploy only after reviewing supabase/README.md and the development thresholds.
begin;

create schema if not exists duoquest_private;
revoke all on schema duoquest_private from public, anon, authenticated;

create table duoquest_private.claim_config (
  id smallint primary key check (id = 1),
  claims_enabled boolean not null default false,
  profile text not null default 'development' check (profile in ('development', 'production')),
  claim_radius_m double precision not null check (claim_radius_m > 0 and claim_radius_m <= 1000),
  max_accuracy_m double precision not null check (max_accuracy_m > 0 and max_accuracy_m <= 1000),
  max_fix_age_s integer not null check (max_fix_age_s between 1 and 300),
  max_future_skew_s integer not null check (max_future_skew_s between 0 and 30),
  max_nearby_radius_m double precision not null check (max_nearby_radius_m > 0 and max_nearby_radius_m <= 10000)
);

-- Examples for development only. This is not a finalized product rule.
insert into duoquest_private.claim_config
  (id, claims_enabled, profile, claim_radius_m, max_accuracy_m, max_fix_age_s, max_future_skew_s, max_nearby_radius_m)
values (1, false, 'development', 60, 50, 30, 5, 2000);

create table duoquest_private.cosmetics (
  id text primary key,
  slot text not null check (slot in ('head', 'top', 'bottom', 'shoes', 'back', 'hand')),
  set_id text not null,
  display_name text not null,
  rarity text not null check (rarity in ('common', 'uncommon', 'rare', 'epic', 'legendary')),
  active boolean not null default true,
  unique (id, slot)
);

insert into duoquest_private.cosmetics (id, slot, set_id, display_name, rarity) values
  ('forest-head', 'head', 'forest', '花叶头环', 'rare'),
  ('forest-top', 'top', 'forest', '森灵上衣', 'rare'),
  ('forest-bottom', 'bottom', 'forest', '藤叶下装', 'rare'),
  ('forest-shoes', 'shoes', 'forest', '林间靴', 'rare'),
  ('forest-back', 'back', 'forest', '绿叶斗篷', 'rare'),
  ('forest-hand', 'hand', 'forest', '蘑菇法杖', 'rare'),
  ('traveler-head', 'head', 'traveler', '旅行帽', 'common'),
  ('cafe-hand', 'hand', 'cafe', '咖啡杯', 'uncommon');

create table duoquest_private.regions (
  id text primary key,
  biome text not null,
  label text not null,
  enabled boolean not null default false,
  min_latitude double precision not null check (min_latitude between -90 and 90),
  max_latitude double precision not null check (max_latitude between -90 and 90),
  min_longitude double precision not null check (min_longitude between -180 and 180),
  max_longitude double precision not null check (max_longitude between -180 and 180),
  check (min_latitude < max_latitude),
  check (min_longitude < max_longitude),
  unique (id, biome)
);

create table duoquest_private.reward_pools (
  id text primary key,
  biome text not null,
  active boolean not null default false,
  unique (id, biome)
);

create table duoquest_private.reward_pool_items (
  pool_id text not null references duoquest_private.reward_pools(id),
  item_id text not null references duoquest_private.cosmetics(id),
  weight integer not null check (weight between 1 and 100000),
  primary key (pool_id, item_id)
);

create table duoquest_private.chest_events (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  title text not null,
  safe_label text not null,
  latitude double precision not null check (latitude between -90 and 90),
  longitude double precision not null check (longitude between -180 and 180),
  region_id text not null,
  pool_id text not null,
  biome text not null,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  active boolean not null default false,
  is_development boolean not null default false,
  check (starts_at < ends_at),
  foreign key (region_id, biome) references duoquest_private.regions(id, biome),
  foreign key (pool_id, biome) references duoquest_private.reward_pools(id, biome)
);

create index chest_events_active_window on duoquest_private.chest_events (active, starts_at, ends_at);

create table duoquest_private.claim_receipts (
  user_id uuid not null references auth.users(id) on delete cascade,
  event_id uuid not null references duoquest_private.chest_events(id),
  item_id text not null references duoquest_private.cosmetics(id),
  acquired_at timestamptz not null,
  already_owned boolean not null,
  primary key (user_id, event_id),
  unique (user_id, event_id, item_id)
);

create table duoquest_private.owned_cosmetics (
  user_id uuid not null references auth.users(id) on delete cascade,
  item_id text not null references duoquest_private.cosmetics(id),
  first_event_id uuid not null,
  acquired_at timestamptz not null,
  primary key (user_id, item_id),
  foreign key (user_id, first_event_id, item_id)
    references duoquest_private.claim_receipts(user_id, event_id, item_id) on delete cascade
);

create table duoquest_private.equipped_cosmetics (
  user_id uuid not null references auth.users(id) on delete cascade,
  slot text not null check (slot in ('head', 'top', 'bottom', 'shoes', 'back', 'hand')),
  item_id text not null,
  primary key (user_id, slot),
  foreign key (user_id, item_id) references duoquest_private.owned_cosmetics(user_id, item_id) on delete cascade,
  foreign key (item_id, slot) references duoquest_private.cosmetics(id, slot)
);

-- RPC-only access. RLS is an additional boundary, including if SELECT is
-- accidentally granted later; the definer functions still filter auth.uid().
alter table duoquest_private.claim_config enable row level security;
alter table duoquest_private.cosmetics enable row level security;
alter table duoquest_private.regions enable row level security;
alter table duoquest_private.reward_pools enable row level security;
alter table duoquest_private.reward_pool_items enable row level security;
alter table duoquest_private.chest_events enable row level security;
alter table duoquest_private.claim_receipts enable row level security;
alter table duoquest_private.owned_cosmetics enable row level security;
alter table duoquest_private.equipped_cosmetics enable row level security;

create policy receipts_self_read on duoquest_private.claim_receipts
  for select to authenticated using (user_id = (select auth.uid()));
create policy ownership_self_read on duoquest_private.owned_cosmetics
  for select to authenticated using (user_id = (select auth.uid()));
create policy equipment_self_read on duoquest_private.equipped_cosmetics
  for select to authenticated using (user_id = (select auth.uid()));

create function duoquest_private.require_user()
returns uuid language plpgsql stable set search_path = '' as $$
declare v_user uuid := auth.uid();
begin
  if v_user is null or not exists (select 1 from auth.users u where u.id = v_user) then
    raise exception using errcode = 'PT401', message = 'AUTH_REQUIRED';
  end if;
  return v_user;
end;
$$;

create function duoquest_private.distance_m(
  p_latitude_a double precision, p_longitude_a double precision,
  p_latitude_b double precision, p_longitude_b double precision
)
returns double precision language sql immutable strict set search_path = '' as $$
  select 12742017.6 * pg_catalog.asin(pg_catalog.sqrt(least(1.0, greatest(0.0,
    pg_catalog.power(pg_catalog.sin(pg_catalog.radians(p_latitude_b - p_latitude_a) / 2), 2)
    + pg_catalog.cos(pg_catalog.radians(p_latitude_a)) * pg_catalog.cos(pg_catalog.radians(p_latitude_b))
    * pg_catalog.power(pg_catalog.sin(pg_catalog.radians(p_longitude_b - p_longitude_a) / 2), 2)
  ))));
$$;

create function duoquest_private.receipt_json(
  p_receipt duoquest_private.claim_receipts, p_idempotent boolean
)
returns jsonb language sql stable strict set search_path = '' as $$
  select pg_catalog.jsonb_build_object(
    'event_id', p_receipt.event_id, 'item_id', p_receipt.item_id,
    'acquired_at', p_receipt.acquired_at, 'already_owned', p_receipt.already_owned,
    'idempotent', p_idempotent
  );
$$;

-- Once receipts exist, an event UUID may be retired but not repurposed as a
-- different location or reward pool. Published event generation is a later task.
create function duoquest_private.guard_claimed_event_identity()
returns trigger language plpgsql set search_path = '' as $$
begin
  if (new.id, new.latitude, new.longitude, new.region_id, new.pool_id, new.biome, new.is_development)
     is distinct from
     (old.id, old.latitude, old.longitude, old.region_id, old.pool_id, old.biome, old.is_development)
     and exists (select 1 from duoquest_private.claim_receipts c where c.event_id = old.id) then
    raise exception using errcode = '23514', message = 'EVENT_ID_IMMUTABLE';
  end if;
  return new;
end;
$$;

create trigger chest_event_identity_guard before update on duoquest_private.chest_events
  for each row execute function duoquest_private.guard_claimed_event_identity();

create function public.get_adventure_state()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_user uuid := duoquest_private.require_user();
begin
  return pg_catalog.jsonb_build_object(
    'owned', coalesce((
      select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
        'item_id', i.item_id, 'event_id', i.first_event_id, 'acquired_at', i.acquired_at
      ) order by i.acquired_at, i.item_id)
      from duoquest_private.owned_cosmetics i where i.user_id = v_user
    ), '[]'::jsonb),
    'equipped', (
      select pg_catalog.jsonb_object_agg(s.slot, e.item_id)
      from (values ('head'), ('top'), ('bottom'), ('shoes'), ('back'), ('hand')) as s(slot)
      left join duoquest_private.equipped_cosmetics e on e.user_id = v_user and e.slot = s.slot
    ),
    'receipts', coalesce((
      select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
        'event_id', c.event_id, 'item_id', c.item_id,
        'acquired_at', c.acquired_at, 'already_owned', c.already_owned
      ) order by c.acquired_at, c.event_id)
      from duoquest_private.claim_receipts c where c.user_id = v_user
    ), '[]'::jsonb),
    'server_time', pg_catalog.statement_timestamp()
  );
end;
$$;

create function public.get_nearby_events(
  p_latitude double precision, p_longitude double precision,
  p_radius_m double precision default 1000
)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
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
      'starts_at', q.starts_at, 'ends_at', q.ends_at, 'distance_m', q.distance_m,
      'claimed', exists (select 1 from duoquest_private.claim_receipts c where c.user_id = v_user and c.event_id = q.id),
      'is_development', q.is_development
    ) order by q.distance_m, q.id)
    from (
      select e.*, duoquest_private.distance_m(p_latitude, p_longitude, e.latitude, e.longitude) as distance_m
      from duoquest_private.chest_events e
      join duoquest_private.regions r on r.id = e.region_id and r.biome = e.biome
      join duoquest_private.reward_pools p on p.id = e.pool_id and p.biome = e.biome
      where e.active and r.enabled and p.active
        and e.starts_at <= v_now and e.ends_at > v_now
        and e.latitude between r.min_latitude and r.max_latitude
        and e.longitude between r.min_longitude and r.max_longitude
        and duoquest_private.distance_m(p_latitude, p_longitude, e.latitude, e.longitude)
          <= least(p_radius_m, v_config.max_nearby_radius_m)
      order by distance_m, e.id limit 100
    ) q
  ), '[]'::jsonb);
end;
$$;

create function public.claim_chest(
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
  v_item text;
  v_draw double precision;
  v_owned boolean;
begin
  -- Serialize all ownership/equipment writes for this user, including claims at
  -- different events which happen to drop the same cosmetic.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('duoquest:user:' || v_user::text, 0));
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
    where e.id = p_event_id for share of e, r, p;
  v_now := pg_catalog.clock_timestamp();
  if not found or not v_event.active or not v_event.region_enabled or not v_event.pool_active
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

create function public.equip_cosmetic(p_slot text, p_item_id text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  v_user uuid := duoquest_private.require_user();
  v_slot text;
begin
  if p_slot is null or p_slot not in ('head', 'top', 'bottom', 'shoes', 'back', 'hand') then
    raise exception using errcode = '22023', message = 'INVALID_SLOT';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('duoquest:user:' || v_user::text, 0));
  if p_item_id is null then
    delete from duoquest_private.equipped_cosmetics where user_id = v_user and slot = p_slot;
  else
    select c.slot into v_slot from duoquest_private.cosmetics c where c.id = p_item_id and c.active;
    if not found or v_slot <> p_slot then
      raise exception using errcode = '22023', message = 'SLOT_MISMATCH';
    end if;
    if not exists (select 1 from duoquest_private.owned_cosmetics i where i.user_id = v_user and i.item_id = p_item_id) then
      raise exception using errcode = '42501', message = 'ITEM_NOT_OWNED';
    end if;
    insert into duoquest_private.equipped_cosmetics (user_id, slot, item_id) values (v_user, p_slot, p_item_id)
      on conflict (user_id, slot) do update set item_id = excluded.item_id;
  end if;
  return public.get_adventure_state();
end;
$$;

create function public.equip_outfit(p_equipped jsonb)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  v_user uuid := duoquest_private.require_user();
  v_entry record;
  v_item text;
  v_item_slot text;
begin
  if p_equipped is null or pg_catalog.jsonb_typeof(p_equipped) <> 'object'
    or not (p_equipped ?& array['head', 'top', 'bottom', 'shoes', 'back', 'hand'])
    or (select pg_catalog.count(*) from pg_catalog.jsonb_object_keys(p_equipped)) <> 6 then
    raise exception using errcode = '22023', message = 'INVALID_OUTFIT';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('duoquest:user:' || v_user::text, 0));
  for v_entry in select * from pg_catalog.jsonb_each(p_equipped) loop
    if pg_catalog.jsonb_typeof(v_entry.value) = 'null' then continue; end if;
    if pg_catalog.jsonb_typeof(v_entry.value) <> 'string' then
      raise exception using errcode = '22023', message = 'INVALID_OUTFIT';
    end if;
    v_item := pg_catalog.jsonb_extract_path_text(p_equipped, v_entry.key);
    select c.slot into v_item_slot from duoquest_private.cosmetics c where c.id = v_item and c.active;
    if not found or v_item_slot <> v_entry.key then
      raise exception using errcode = '22023', message = 'SLOT_MISMATCH';
    end if;
    if not exists (select 1 from duoquest_private.owned_cosmetics i where i.user_id = v_user and i.item_id = v_item) then
      raise exception using errcode = '42501', message = 'ITEM_NOT_OWNED';
    end if;
  end loop;
  -- Validation completed before replacement. An error rolls back the function's
  -- entire statement; partially equipped sets cannot be committed.
  delete from duoquest_private.equipped_cosmetics where user_id = v_user;
  insert into duoquest_private.equipped_cosmetics (user_id, slot, item_id)
    select v_user, j.key, pg_catalog.jsonb_extract_path_text(p_equipped, j.key)
    from pg_catalog.jsonb_each(p_equipped) j where pg_catalog.jsonb_typeof(j.value) <> 'null';
  return public.get_adventure_state();
end;
$$;

revoke all on all tables in schema duoquest_private from public, anon, authenticated;
revoke all on all functions in schema duoquest_private from public, anon, authenticated;
alter default privileges in schema duoquest_private revoke all on tables from public, anon, authenticated;
alter default privileges in schema duoquest_private revoke all on functions from public, anon, authenticated;

revoke all on function public.get_adventure_state() from public, anon, authenticated;
revoke all on function public.get_nearby_events(double precision, double precision, double precision) from public, anon, authenticated;
revoke all on function public.claim_chest(uuid, double precision, double precision, double precision, timestamptz) from public, anon, authenticated;
revoke all on function public.equip_cosmetic(text, text) from public, anon, authenticated;
revoke all on function public.equip_outfit(jsonb) from public, anon, authenticated;
grant execute on function public.get_adventure_state() to authenticated;
grant execute on function public.get_nearby_events(double precision, double precision, double precision) to authenticated;
grant execute on function public.claim_chest(uuid, double precision, double precision, double precision, timestamptz) to authenticated;
grant execute on function public.equip_cosmetic(text, text) to authenticated;
grant execute on function public.equip_outfit(jsonb) to authenticated;

comment on table duoquest_private.claim_config is
  'M3 example thresholds: 60m reach, <=50m reported accuracy, <=30s fix age, <=5s future skew. Not finalized product rules.';
comment on function public.claim_chest(uuid, double precision, double precision, double precision, timestamptz) is
  'Atomic personal claim. Validates server event, pool, region, time and reported GPS. Client-provided GPS can be spoofed; this is not strong physical-presence proof.';

commit;
