import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { PGlite } from '@electric-sql/pglite';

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
  await db.exec(fs.readFileSync(new URL('../migrations/202612110001_adventure.sql', import.meta.url), 'utf8'));
});
after(async () => { await db?.close(); });

async function asRole(role, subject, run) {
  await db.query("select set_config('request.jwt.claim.sub', $1, false)", [subject ?? '']);
  await db.exec(`set role ${role}`);
  try { return await run(); } finally { await db.exec('reset role'); }
}

test('draft installs with claims disabled and no published events', async () => {
  const config = await db.query('select claims_enabled from duoquest_private.claim_config');
  assert.equal(config.rows[0].claims_enabled, false);
  const events = await db.query('select count(*)::integer as n from duoquest_private.chest_events');
  assert.equal(events.rows[0].n, 0);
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
