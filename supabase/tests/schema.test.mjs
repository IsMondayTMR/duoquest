import test, { before, beforeEach, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { createAdventureApi } from '../../mobile/src/adventure-api.ts';
import { createAdventureController } from '../../mobile/src/adventure-controller.ts';
import { initialAdventureState } from '../../mobile/src/adventure-state.ts';
import { getActiveSetEffect } from '../../mobile/src/wardrobe-state.ts';

let db;
const userId = '11111111-1111-4111-8111-111111111111';

before(async () => {
  db = new PGlite();
  // Minimal local emulation of Supabase Auth for database smoke checks only.
  await db.exec(`
    create role anon;
    create role authenticated;
    create schema auth;
    create table auth.users (id uuid primary key);
    create function auth.uid() returns uuid language sql stable as
      $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    insert into auth.users values ('${userId}');
  `);
  await db.exec(fs.readFileSync(new URL('../migrations/20261213085753_adventure.sql', import.meta.url), 'utf8'));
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
});

test('read-only access check covers both client roles and detects permission drift', async () => {
  const sql = fs.readFileSync(new URL('../checks/adventure-access.sql', import.meta.url), 'utf8');
  const initial = {
    private_tables: 9, rls_tables: 9, private_schema_access: false,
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
      ...initial, rls_tables: 8, private_table_grants: true, signed_out_rpc: 1,
    }]);
  } finally {
    await db.exec('rollback');
  }
  assert.deepEqual((await db.query(sql)).rows, [initial]);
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
      update duoquest_private.claim_config set claims_enabled = true;
    `);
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
