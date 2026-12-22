import test, { before, beforeEach, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { createAdventureApi } from '../../mobile/src/adventure-api.ts';
import { createAdventureController } from '../../mobile/src/adventure-controller.ts';
import { initialAdventureState } from '../../mobile/src/adventure-state.ts';
import { getActiveSetEffect, WARDROBE_ITEMS } from '../../mobile/src/wardrobe-state.ts';

let db;
const userId = '11111111-1111-4111-8111-111111111111';
const reviewSql = fs.readFileSync(new URL('../checks/pilot-events.sql', import.meta.url), 'utf8');
const emptyReview = {
  profile: 'development', claims_enabled: false, active_events: 0, profile_mismatch: 0,
  blank_labels: 0, unsupported_metadata: 0, outside_region: 0, disabled_region: 0, disabled_pool: 0,
  no_active_rewards: 0, invalid_window: 0, expired: 0, scheduled: 0, current_events: 0,
};

before(async () => {
  db = new PGlite();
  // Minimal local emulation of Supabase Auth for database smoke checks only.
  await db.exec(`
    create role anon;
    create role authenticated;
    create role supabase_auth_admin;
    create schema auth;
    create table auth.users (id uuid primary key);
    create function auth.uid() returns uuid language sql stable as
      $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    insert into auth.users values ('${userId}');
  `);
  const migrations = new URL('../migrations/', import.meta.url);
  for (const name of fs.readdirSync(migrations).filter(name => name.endsWith('.sql')).sort()) {
    await db.exec(fs.readFileSync(new URL(name, migrations), 'utf8'));
    if (name === '20261213085753_adventure.sql') {
      // The owner review must also work before the access migration is installed.
      assert.deepEqual((await db.query(reviewSql)).rows, [emptyReview]);
    }
  }
});
after(async () => { await db?.close(); });

async function asRole(role, subject, run) {
  await db.query("select set_config('request.jwt.claim.sub', $1, false)", [subject ?? '']);
  await db.exec(`set role ${role}`);
  try { return await run(); } finally { await db.exec('reset role'); }
}

test('schema installs with claims disabled and no published events', async () => {
  const config = await db.query('select claims_enabled from duoquest_private.claim_config');
  assert.equal(config.rows[0].claims_enabled, false);
  const events = await db.query('select count(*)::integer as n from duoquest_private.chest_events');
  assert.equal(events.rows[0].n, 0);
  assert.deepEqual((await db.query('select * from duoquest_private.pilot_access')).rows, []);
  assert.deepEqual((await db.query(reviewSql)).rows, [emptyReview]);
});

test('every active seeded cosmetic has a matching mobile item and equipment slot', async () => {
  const slots = new Map(WARDROBE_ITEMS.map(item => [item.id, item.slot]));
  const { rows } = await db.query('select id, slot from duoquest_private.cosmetics where active');
  assert.ok(rows.length > 0);
  for (const { id, slot } of rows) {
    assert.ok(slots.has(id), `Mobile cannot decode receipts for ${id}`);
    assert.equal(slots.get(id), slot, `Equipment slot mismatch for ${id}`);
  }
});

test('read-only access check covers both client roles and detects permission drift', async () => {
  const sql = fs.readFileSync(new URL('../checks/adventure-access.sql', import.meta.url), 'utf8');
  const initial = {
    private_tables: 10, rls_tables: 10, private_schema_access: false,
    private_table_grants: false, private_function_grants: false,
    rpc_count: 5, signed_out_rpc: 0, signed_in_rpc: 5, definer_with_empty_path: 5,
    profile: 'development', claims_enabled: false, regions: 0, reward_pools: 0, events: 0, receipts: 0, forest_slots: 6,
  };
  assert.deepEqual((await db.query(sql)).rows, [initial]);
  // Simulate a configuration mistake only in this disposable PGlite transaction.
  await db.exec('begin');
  try {
    await db.exec(`
      grant select (id) on duoquest_private.cosmetics to authenticated;
      grant execute on function public.get_adventure_state() to public;
      alter table duoquest_private.cosmetics disable row level security;
    `);
    assert.deepEqual((await db.query(sql)).rows, [{
      ...initial, rls_tables: 9, private_table_grants: true, signed_out_rpc: 1,
    }]);
  } finally {
    await db.exec('rollback');
  }
  assert.deepEqual((await db.query(sql)).rows, [initial]);
});

describe('optional anonymous signup budget', () => {
  const review = fs.readFileSync(new URL('../checks/signup-budget.sql', import.meta.url), 'utf8');
  const status = async () => (await db.query(review)).rows[0];
  const runHook = user => asRole('supabase_auth_admin', null, async () => {
    const event = { metadata: { name: 'before-user-created' }, user };
    return (await db.query('select duoquest_auth.before_user_created($1::jsonb) as decision',
      [JSON.stringify(event)])).rows[0].decision;
  });
  const guest = { is_anonymous: true, user_metadata: { is_anonymous: false } };

  test('installation leaves the limit unset and records no admissions', async () => {
    assert.deepEqual(await runHook(guest), {});
    assert.deepEqual(await status(), {
      hourly_limit: null, admitted_this_hour: 0, rls_enabled: true, invoker_with_empty_path: true,
      client_grants: false, auth_has_required_grants: true, auth_can_set_limit: false,
    });
    assert.equal((await db.query('select window_start from duoquest_auth.signup_budget')).rows[0].window_start, null);
  });

  test('clients cannot invoke the hook or read counters and Auth cannot raise the cap', async () => {
    for (const role of ['anon', 'authenticated']) {
      await asRole(role, userId, async () => {
        await assert.rejects(db.query("select duoquest_auth.before_user_created('{}')"), { code: '42501' });
        await assert.rejects(db.query('select * from duoquest_auth.signup_budget'), { code: '42501' });
        await assert.rejects(db.query('update duoquest_auth.signup_budget set admitted = 0'), { code: '42501' });
      });
    }
    await asRole('supabase_auth_admin', null, async () => {
      await assert.rejects(db.query('update duoquest_auth.signup_budget set hourly_limit = null'), { code: '42501' });
      await assert.rejects(db.query('delete from duoquest_auth.signup_budget'), { code: '42501' });
    });
    await assert.rejects(db.query('update duoquest_auth.signup_budget set hourly_limit = 0'), { code: '23514' });
  });

  test('the read-only review detects unexpected client column grants and Auth configuration access', async () => {
    await db.exec('begin');
    try {
      await db.exec(`
        grant select (admitted) on duoquest_auth.signup_budget to authenticated;
        grant update (hourly_limit) on duoquest_auth.signup_budget to supabase_auth_admin;
      `);
      const result = await status();
      assert.equal(result.client_grants, true);
      assert.equal(result.auth_can_set_limit, true);
    } finally {
      await db.exec('rollback');
    }
  });

  test('only the Auth guest flag spends quota, refusals return a numeric 429 without further writes', async () => {
    await db.exec('begin');
    try {
      await db.exec('update duoquest_auth.signup_budget set hourly_limit = 2');
      assert.deepEqual(await runHook(guest), {});
      // Keep both admissions in the same window if the wall clock rolls over.
      await db.exec("update duoquest_auth.signup_budget set window_start = window_start + interval '1 hour'");
      assert.deepEqual(await runHook({ is_anonymous: true }), {});
      const full = await status();
      assert.equal(full.admitted_this_hour, 2);
      const { error } = await runHook(guest);
      assert.equal(error.http_code, 429);
      assert.equal(typeof error.message, 'string');
      assert.ok(error.message.trim());
      assert.deepEqual(await runHook({ is_anonymous: false, user_metadata: { is_anonymous: true } }), {});
      assert.deepEqual(await runHook({ user_metadata: { is_anonymous: true } }), {});
      assert.deepEqual(await status(), full);
      await db.exec('update duoquest_auth.signup_budget set hourly_limit = null');
      assert.deepEqual(await runHook(guest), {});
      assert.equal((await status()).admitted_this_hour, 2);
    } finally {
      await db.exec('rollback');
    }
  });

  test('a missing Auth update policy cannot silently admit uncounted guests', async () => {
    await db.exec('begin');
    try {
      await db.exec(`
        update duoquest_auth.signup_budget set hourly_limit = 1;
        drop policy count_signups on duoquest_auth.signup_budget;
        set local role supabase_auth_admin;
      `);
      await assert.rejects(
        db.query(`select duoquest_auth.before_user_created('{"user":{"is_anonymous":true}}')`),
        { code: 'P0002' },
      );
    } finally {
      await db.exec('rollback');
    }
  });

  test('an exhausted prior hour rolls over at the UTC boundary regardless of session timezone', async () => {
    await db.exec('begin');
    try {
      await db.exec(`
        set local timezone = 'Asia/Kathmandu';
        update duoquest_auth.signup_budget set hourly_limit = 1, admitted = 1,
          window_start = date_trunc('hour', clock_timestamp(), 'UTC') - interval '1 hour';
      `);
      assert.equal((await status()).admitted_this_hour, 0);
      assert.deepEqual(await runHook(guest), {});
      const { rows } = await db.query(`
        select admitted, window_start = date_trunc('hour', clock_timestamp(), 'UTC') as current_window
        from duoquest_auth.signup_budget
      `);
      assert.deepEqual(rows, [{ admitted: 1, current_window: true }]);
    } finally {
      await db.exec('rollback');
    }
  });
});

test('anonymous database role cannot call the adventure RPC', async () => {
  await asRole('anon', null, async () => {
    await assert.rejects(db.query('select public.get_adventure_state()'), { code: '42501' });
  });
});

test('authenticated role still needs a valid user subject', async () => {
  await asRole('authenticated', null, async () => {
    await assert.rejects(db.query('select public.get_adventure_state()'));
  });
});

test('new authenticated user starts with empty ownership and receipts', async () => {
  await asRole('authenticated', userId, async () => {
    const result = await db.query('select public.get_adventure_state() as state');
    assert.deepEqual(result.rows[0].state.owned, []);
    assert.deepEqual(result.rows[0].state.receipts, []);
    assert.ok(Object.values(result.rows[0].state.equipped).every(item => item === null));
  });
});

test('authenticated client cannot read or mint private inventory directly', async () => {
  await asRole('authenticated', userId, async () => {
    await assert.rejects(db.query('select * from duoquest_private.owned_cosmetics'), { code: '42501' });
    await assert.rejects(db.query('select * from duoquest_private.chest_events'), { code: '42501' });
  });
});

test('unowned equipment and incomplete outfit snapshots are rejected', async () => {
  await asRole('authenticated', userId, async () => {
    await assert.rejects(db.query("select public.equip_cosmetic('head', 'forest-head')"));
    await assert.rejects(db.query("select public.equip_outfit('{\"head\":null}'::jsonb)"));
  });
});

// Exercise the mobile adapter's actual named arguments and response decoder.
// Only transport and auth.uid() are simulated. Each call has its own commit.
function localClient(subject) {
  return {
    async rpc(name, args = {}) {
      const names = Object.keys(args);
      assert.ok([name, ...names].every(key => /^[a-z_]+$/.test(key)));
      const bindings = names.map((key, i) => `${key} => $${i + 1}`).join(', ');
      return asRole('authenticated', subject, async () => {
        try {
          const result = await db.query(`select public.${name}(${bindings}) as data`, Object.values(args));
          return { data: result.rows[0].data, error: null };
        } catch (error) {
          return { data: null, error };
        }
      });
    },
  };
}

describe('mobile RPCs against the local database', () => {
  const secondUser = '22222222-2222-4222-8222-222222222222';
  const chest = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  const duplicate = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
  const fix = () => ({ coordinate: [-122.5, 37.5], accuracy: 8, timestamp: Date.now(), mocked: false });
  const api = createAdventureApi(localClient(userId));
  const forest = {
    head: 'forest-head', top: 'forest-top', bottom: 'forest-bottom',
    shoes: 'forest-shoes', back: 'forest-back', hand: 'forest-hand',
  };
  const rewards = Object.values(forest);
  const connect = (currentFix = fix) => createAdventureController({
    api: createAdventureApi(localClient(userId)),
    startUser: async () => userId, cachedUser: async () => userId,
  }, currentFix);

  before(async () => {
    // Test-only fixtures. One possible drop makes duplicate rewards deterministic.
    await db.exec(`
      insert into auth.users values ('${secondUser}');
      insert into duoquest_private.regions values ('test', 'forest', 'Test', true, 37, 38, -123, -122);
      insert into duoquest_private.reward_pools values ('test', 'forest', true);
      insert into duoquest_private.reward_pool_items values ('test', 'forest-head', 1);
      insert into duoquest_private.chest_events
        (id, title, safe_label, latitude, longitude, region_id, pool_id, biome, starts_at, ends_at, active, is_development)
      select id, 'Test chest', 'Test only', 37.5, -122.5, 'test', 'test', 'forest',
        now() - interval '1 hour', now() + interval '1 hour', true, true
      from (values ('${chest}'::uuid), ('${duplicate}'::uuid)) as events(id);
    `);

    // Local rehearsal only. A second synthetic location is outside the original
    // fixtures' search radius. At equal distance the RPC sorts by event UUID.
    for (const [index, item] of rewards.entries()) {
      const pool = 'test-pool-' + (index + 1);
      await db.query("insert into duoquest_private.reward_pools values ($1, 'forest', true)", [pool]);
      await db.query('insert into duoquest_private.reward_pool_items values ($1, $2, 1)', [pool, item]);
      await db.query(`
        insert into duoquest_private.chest_events
          (id, title, safe_label, latitude, longitude, region_id, pool_id, biome, starts_at, ends_at, active, is_development)
        values ($1, 'Forest chest', 'Test only', 37.6, -122.5, 'test', $2, 'forest',
          now() - interval '1 hour', now() + interval '1 hour', true, true)
      `, ['f04e5700-0000-4000-8000-00000000000' + (index + 1), pool]);
    }
  });

  beforeEach(async () => {
    await db.exec(`
      truncate duoquest_private.claim_receipts cascade;
      truncate duoquest_private.pilot_access;
      update duoquest_private.claim_config set claims_enabled = true, profile = 'development';
      insert into duoquest_private.pilot_access (user_id, event_id, expires_at)
        select u.id, e.id, now() + interval '1 hour'
        from auth.users u cross join duoquest_private.chest_events e;
    `);
  });

  test('pilot review counts overlapping defects, excludes inactive events and ignores the switch', async () => {
    await db.exec('begin');
    try {
      await db.exec(`
        update duoquest_private.claim_config set claims_enabled = false;
        update duoquest_private.chest_events set starts_at = now() + interval '10 minutes' where id = '${chest}';
        update duoquest_private.chest_events set ends_at = now() where id = '${duplicate}';
        update duoquest_private.chest_events set title = E'\\t ', ends_at = 'infinity' where pool_id = 'test-pool-1';
        update duoquest_private.chest_events set latitude = 36, is_development = false where pool_id = 'test-pool-2';
        update duoquest_private.reward_pools set active = false where id = 'test-pool-3';
        update duoquest_private.cosmetics set active = false where id = 'forest-shoes';
        update duoquest_private.chest_events set active = false, safe_label = '' where pool_id = 'test-pool-5';
      `);
      const expected = {
        ...emptyReview, active_events: 7, profile_mismatch: 1, blank_labels: 1, invalid_window: 1, unsupported_metadata: 1,
        outside_region: 1, disabled_pool: 1, no_active_rewards: 1, expired: 1, scheduled: 1, current_events: 1,
      };
      assert.deepEqual((await db.query(reviewSql)).rows, [expected]);
      await db.exec('update duoquest_private.regions set enabled = false');
      assert.deepEqual((await db.query(reviewSql)).rows, [{
        ...expected, disabled_region: 7, scheduled: 0, current_events: 0,
      }]);
      await db.exec('delete from duoquest_private.claim_config');
      assert.deepEqual((await db.query(reviewSql)).rows, [{
        ...expected, profile: null, claims_enabled: null, profile_mismatch: 7,
        disabled_region: 7, scheduled: 0, current_events: 0,
      }]);
    } finally {
      await db.exec('rollback');
    }
  });

  test('neither client role can read, add or extend grants and invitations must expire', async () => {
    await db.exec('truncate duoquest_private.pilot_access');
    for (const role of ['anon', 'authenticated']) {
      await asRole(role, role === 'anon' ? null : userId, async () => {
        await assert.rejects(db.query('select * from duoquest_private.pilot_access'), { code: '42501' });
        await assert.rejects(db.query(
          "insert into duoquest_private.pilot_access values ($1, $2, now() + interval '1 day')", [userId, chest],
        ), { code: '42501' });
        await assert.rejects(db.query('update duoquest_private.pilot_access set expires_at = now()'), { code: '42501' });
      });
    }
    await assert.rejects(db.query(
      "insert into duoquest_private.pilot_access values ($1, $2, 'infinity')", [userId, chest],
    ), { code: '23514' });
  });

  test('development discovery and new claims require the same user, event and unexpired grant', async () => {
    await db.exec('truncate duoquest_private.pilot_access');
    assert.deepEqual(await api.listNearby(fix()), []);
    await assert.rejects(api.claimChest(chest, fix()), { code: 'EVENT_NOT_AVAILABLE' });
    const grants = await db.query(`
      insert into duoquest_private.pilot_access values
        ($1, $2, now() + interval '15 minutes'), ($1, $3, now()), ($4, $3, now() + interval '2 hours')
      returning user_id, event_id, expires_at
    `, [userId, chest, duplicate, secondUser]);
    const other = createAdventureApi(localClient(secondUser));
    const mine = await api.listNearby(fix());
    const theirs = await other.listNearby(fix());
    assert.deepEqual(mine.map(e => e.id), [chest]);
    assert.deepEqual(theirs.map(e => e.id), [duplicate]);
    const invitation = grants.rows.find(row => row.event_id === chest);
    const event = await db.query('select ends_at from duoquest_private.chest_events where id = $1', [duplicate]);
    assert.equal(mine[0].expiresAt, invitation.expires_at.getTime());
    assert.equal(theirs[0].expiresAt, event.rows[0].ends_at.getTime());
    await assert.rejects(api.claimChest(duplicate, fix()), { code: 'EVENT_NOT_AVAILABLE' });
    await assert.rejects(other.claimChest(chest, fix()), { code: 'EVENT_NOT_AVAILABLE' });
    assert.deepEqual(await api.getState(), initialAdventureState);
    assert.deepEqual(await other.getState(), initialAdventureState);
    assert.equal((await api.claimChest(chest, fix())).idempotent, false);
  });

  test('revocation after discovery removes only the rejected chest and leaves its neighbor claimable', async () => {
    const player = connect();
    await player.restore();
    await player.search();
    assert.deepEqual(player.getSnapshot().chests.map(e => e.id), [chest, duplicate]);
    await db.query('delete from duoquest_private.pilot_access where user_id = $1 and event_id = $2', [userId, chest]);
    await player.claim(chest);
    const state = player.getSnapshot();
    assert.deepEqual(state.chests.map(e => e.id), [duplicate]);
    assert.equal(state.reward, null);
    assert.deepEqual(state.inventory, initialAdventureState);
    assert.deepEqual(await api.getState(), initialAdventureState);
    await player.claim(duplicate);
    assert.deepEqual(player.getSnapshot().inventory.claims.map(r => r.eventId), [duplicate]);
  });

  test('revoking access blocks new claims but the owner can recover an existing receipt', async () => {
    const first = await api.claimChest(chest, fix());
    const original = await api.getState();
    await db.exec('delete from duoquest_private.pilot_access');
    assert.deepEqual(await api.listNearby(fix()), []);
    await assert.rejects(api.claimChest(duplicate, fix()), { code: 'EVENT_NOT_AVAILABLE' });
    const other = createAdventureApi(localClient(secondUser));
    await assert.rejects(other.claimChest(chest, fix()), { code: 'EVENT_NOT_AVAILABLE' });
    await db.exec('update duoquest_private.claim_config set claims_enabled = false');
    assert.deepEqual(await api.claimChest(chest, fix()), { ...first, idempotent: true });
    assert.deepEqual(await api.getState(), original);
    assert.deepEqual(await other.getState(), initialAdventureState);
  });

  test('profiles isolate development and ordinary events for both discovery and settlement', async () => {
    await db.query('update duoquest_private.chest_events set is_development = false where id = $1', [duplicate]);
    try {
      assert.deepEqual((await api.listNearby(fix())).map(e => e.id), [chest]);
      await assert.rejects(api.claimChest(duplicate, fix()), { code: 'EVENT_NOT_AVAILABLE' });
      await db.exec("update duoquest_private.claim_config set profile = 'production'");
      await db.query('delete from duoquest_private.pilot_access where event_id = $1', [duplicate]);
      assert.deepEqual((await api.listNearby(fix())).map(e => e.id), [duplicate]);
      await assert.rejects(api.claimChest(chest, fix()), { code: 'EVENT_NOT_AVAILABLE' });
      assert.equal((await api.claimChest(duplicate, fix())).idempotent, false);
      await assert.rejects(db.query(
        'update duoquest_private.chest_events set is_development = true where id = $1', [duplicate],
      ), { code: '23514', message: 'EVENT_ID_IMMUTABLE' });
    } finally {
      // Reset this disposable fixture only after removing its dependent receipt.
      await db.exec('truncate duoquest_private.claim_receipts cascade');
      await db.query('update duoquest_private.chest_events set is_development = true where id = $1', [duplicate]);
    }
  });

  test('an unsupported event cannot break nearby results for a valid neighbor or be claimed directly', async () => {
    try {
      const title = '🌲'.repeat(100);
      await db.query('update duoquest_private.chest_events set title = $1 where id = $2', [title, chest]);
      for (const [badTitle, badLabel] of [
        [title + 'a', 'Test only'], ['Test chest', '🌲'.repeat(251)], ['\u00a0\u3000', 'Test only'],
      ]) {
        await db.query('update duoquest_private.chest_events set title = $1, safe_label = $2 where id = $3',
          [badTitle, badLabel, duplicate]);
        const list = await api.listNearby(fix());
        assert.deepEqual(list.map(e => e.id), [chest]);
        assert.equal(list[0].title, title);
        await assert.rejects(api.claimChest(duplicate, fix()), { code: 'EVENT_NOT_AVAILABLE' });
        const [review] = (await db.query(reviewSql)).rows;
        assert.equal(review.current_events, 7);
        assert.equal(review.unsupported_metadata + review.blank_labels, 1);
      }
      assert.deepEqual(await api.getState(), initialAdventureState);
    } finally {
      await db.exec("update duoquest_private.chest_events set title = 'Test chest', safe_label = 'Test only' where pool_id = 'test'");
    }
  });

  test('incomplete event metadata, unbounded windows and empty pools cannot produce rewards', async () => {
    try {
      await db.query("update duoquest_private.chest_events set safe_label = E' \\t' where id = $1", [chest]);
      await db.query("update duoquest_private.chest_events set ends_at = 'infinity' where id = $1", [duplicate]);
      assert.deepEqual(await api.listNearby(fix()), []);
      for (const id of [chest, duplicate]) {
        await assert.rejects(api.claimChest(id, fix()), { code: 'EVENT_NOT_AVAILABLE' });
      }
      await db.exec(`
        update duoquest_private.chest_events set safe_label = 'Test only', ends_at = now() + interval '1 hour'
          where pool_id = 'test';
        update duoquest_private.cosmetics set active = false where id = 'forest-head';
      `);
      assert.deepEqual(await api.listNearby(fix()), []);
      await assert.rejects(api.claimChest(chest, fix()), { code: 'REWARD_POOL_EMPTY' });
      assert.deepEqual(await api.getState(), initialAdventureState);
    } finally {
      await db.exec(`
        update duoquest_private.chest_events set safe_label = 'Test only', ends_at = now() + interval '1 hour'
          where pool_id = 'test';
        update duoquest_private.cosmetics set active = true where id = 'forest-head';
      `);
    }
  });

  test('the mobile controller can find, claim, equip and restore through the SQL functions', async () => {
    const player = connect();
    await player.start();
    await player.search();
    assert.equal(player.getSnapshot().chests[0].claimed, false);
    await player.claim(chest);
    assert.equal(player.getSnapshot().reward.receipt.itemId, 'forest-head');
    await player.equip({ type: 'equip', itemId: 'forest-head' });
    const reopened = connect();
    await reopened.restore();
    await reopened.search();
    const { inventory, chests } = reopened.getSnapshot();
    assert.equal(inventory.wardrobe.equipped.head, 'forest-head');
    assert.equal(inventory.owned.length, 1);
    assert.equal(inventory.claims.length, 1);
    assert.equal(chests[0].claimed, true);
  });

  test('six deterministic forest drops survive replays and restore a complete outfit without preview items', async () => {
    const forestFix = () => ({ ...fix(), coordinate: [-122.5, 37.6] });
    const player = connect(forestFix);
    await player.start();
    await player.search();
    const { chests } = player.getSnapshot();
    assert.equal(chests.length, 6);
    assert.equal(new Set(chests.map(event => event.id)).size, 6);
    assert.ok(chests.every(event => event.isDevelopment && !event.claimed && event.biome === 'forest'));
    const wearSet = { type: 'wear-set', setId: 'forest' };
    for (const [index, event] of chests.entries()) {
      await player.equip(wearSet);
      assert.deepEqual(player.getSnapshot().inventory.wardrobe, initialAdventureState.wardrobe);
      await player.claim(event.id);
      const { reward } = player.getSnapshot();
      assert.equal(reward.receipt.eventId, event.id);
      assert.equal(reward.receipt.itemId, rewards[index]);
      assert.equal(reward.idempotent, false);
      assert.equal(reward.alreadyOwned, false);
      // The UI suppresses a repeat claim. Retry via the RPC adapter to check server replay.
      assert.deepEqual(await api.claimChest(event.id, forestFix()), { ...reward, idempotent: true });
    }
    await player.equip(wearSet);
    assert.deepEqual(player.getSnapshot().inventory.wardrobe.equipped, forest);
    await assert.rejects(api.equipOutfit({ ...forest, head: 'traveler-head' }), { code: 'ITEM_NOT_OWNED' });

    const reopened = connect(forestFix);
    await reopened.restore();
    await reopened.search();
    const restored = reopened.getSnapshot();
    assert.deepEqual(restored.inventory, player.getSnapshot().inventory);
    assert.deepEqual(restored.chests.map(event => event.id), chests.map(event => event.id));
    assert.ok(restored.chests.every(event => event.claimed));
    assert.deepEqual(restored.inventory.claims.map(r => r.eventId).sort(), chests.map(event => event.id).sort());
    assert.deepEqual(restored.inventory.owned.map(r => r.itemId).sort(), Object.values(forest).sort());
    assert.equal(getActiveSetEffect(restored.inventory.wardrobe)?.setId, 'forest');
  });

  test('disabled collection hides active chests and rejects direct claims', async () => {
    await db.exec('update duoquest_private.claim_config set claims_enabled = false');
    assert.deepEqual(await api.listNearby(fix()), []);
    await assert.rejects(api.claimChest(chest, fix()), { code: 'CLAIMS_DISABLED' });
    assert.deepEqual(await api.getState(), initialAdventureState);
  });

  test('nearby browsing alone cannot settle a claim with an invalid fix', async () => {
    const distant = { ...fix(), coordinate: [-122.5, 37.505] };
    const [event] = await api.listNearby(distant);
    assert.equal(event.id, chest);
    assert.equal(event.isDevelopment, true);
    assert.deepEqual(event.coordinate, fix().coordinate);
    assert.ok(event.distanceMeters > 550 && event.distanceMeters < 560);
    assert.deepEqual(await api.listNearby(distant, 100), []);
    await assert.rejects(api.claimChest(chest, distant), { code: 'LOCATION_TOO_FAR' });
    await assert.rejects(api.claimChest(chest, { ...fix(), accuracy: 51 }), { code: 'LOCATION_INACCURATE' });
    await assert.rejects(api.claimChest(chest, { ...fix(), timestamp: Date.now() - 60_000 }), { code: 'LOCATION_STALE' });
    assert.deepEqual(await api.getState(), initialAdventureState);
  });

  test('lost response, retry and duplicate drop preserve exactly one first acquisition', async () => {
    const client = localClient(userId);
    const disconnected = createAdventureApi({
      async rpc(name, args) {
        const result = await client.rpc(name, args);
        if (result.error) return result;
        throw new Error('Connection lost after commit');
      },
    });
    await assert.rejects(disconnected.claimChest(chest, fix()), { code: 'NETWORK_ERROR' });
    const [first] = (await api.getState()).owned;
    assert.equal(first.itemId, 'forest-head');
    assert.deepEqual(await api.claimChest(chest, fix()), { receipt: first, alreadyOwned: false, idempotent: true });
    const second = await api.claimChest(duplicate, fix());
    assert.equal(second.alreadyOwned, true);
    assert.equal(second.idempotent, false);
    const restored = await api.getState();
    assert.deepEqual(restored.owned, [first]);
    assert.deepEqual(restored.claims, [first, second.receipt]);
  });

  test('a fresh client restores equipment, rejected outfits roll back and players stay independent', async () => {
    await api.claimChest(chest, fix());
    const equipped = await api.equipCosmetic('head', 'forest-head');
    assert.equal(equipped.wardrobe.equipped.head, 'forest-head');
    const empty = initialAdventureState.wardrobe.equipped;
    await assert.rejects(api.equipOutfit({ ...empty, top: 'forest-top' }), { code: 'ITEM_NOT_OWNED' });
    assert.deepEqual(await createAdventureApi(localClient(userId)).getState(), equipped);

    const other = createAdventureApi(localClient(secondUser));
    assert.deepEqual(await other.getState(), initialAdventureState);
    assert.equal((await other.listNearby(fix()))[0].claimed, false);
    assert.equal((await api.listNearby(fix()))[0].claimed, true);
    await assert.rejects(other.equipCosmetic('head', 'forest-head'), { code: 'ITEM_NOT_OWNED' });
    const claim = await other.claimChest(chest, fix());
    assert.equal(claim.idempotent, false);
    assert.equal(claim.alreadyOwned, false);
    assert.deepEqual((await other.getState()).wardrobe.equipped, empty);
    assert.deepEqual(await api.getState(), equipped);

    assert.deepEqual((await api.equipOutfit(empty)).wardrobe.equipped, empty);
    assert.deepEqual(await api.equipOutfit(equipped.wardrobe.equipped), equipped);
    assert.deepEqual((await api.equipCosmetic('head', null)).wardrobe.equipped, empty);
  });
});
