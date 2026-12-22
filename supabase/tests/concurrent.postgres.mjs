// Optional lock contention checks using emulated Auth and separate sessions.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test, { before, after } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { session, sql, startPostgres, stopPostgres } from './local-postgres.mjs';

const user = '11111111-1111-4111-8111-111111111111';
const chest = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const other = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

after(stopPostgres);
before(async () => {
  await startPostgres();
  await sql(`
    create role anon;
    create role authenticated;
    create role supabase_auth_admin;
    create schema auth;
    create table auth.users (id uuid primary key);
    create function auth.uid() returns uuid language sql stable as
      $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    insert into auth.users values ('${user}');
  `);
  const migrations = new URL('../migrations/', import.meta.url);
  for (const name of fs.readdirSync(migrations).filter(name => name.endsWith('.sql')).sort()) {
    await sql(fs.readFileSync(new URL(name, migrations), 'utf8'));
  }
  await sql(`
    insert into duoquest_private.regions values ('test', 'forest', 'Test', true, 37, 38, -123, -122);
    insert into duoquest_private.reward_pools values ('test', 'forest', true);
    insert into duoquest_private.reward_pool_items values ('test', 'forest-head', 1);
    insert into duoquest_private.chest_events
      (id, title, safe_label, latitude, longitude, region_id, pool_id, biome, starts_at, ends_at, active, is_development)
      select id, 'Test', 'Synthetic', 37.5, -122.5, 'test', 'test', 'forest',
        now() - interval '1 hour', now() + interval '1 hour', true, true
      from (values ('${chest}'::uuid), ('${other}'::uuid)) as events(id);
    update duoquest_private.claim_config set claims_enabled = true;
  `);
});

const claim = id => `
  set role authenticated;
  set "request.jwt.claim.sub" = '${user}';
  select public.claim_chest('${id}', 37.5, -122.5, 8, clock_timestamp());`;

async function observe(condition) {
  const deadline = Date.now() + 10000;
  do {
    if (await sql(`select exists (select from pg_stat_activity where ${condition});`) === 't') return;
    await delay(30);
  } while (Date.now() < deadline);
  assert.fail('Expected concurrent session state was not observed: ' + condition);
}

async function contendClaims(...args) {
  await sql(`
    truncate duoquest_private.claim_receipts cascade;
    truncate duoquest_private.pilot_access;
    insert into duoquest_private.pilot_access
      select '${user}', id, now() + interval '1 hour' from duoquest_private.chest_events;
  `);
  return contend(...args);
}

async function contend(firstQuery, secondQuery, beforeCommit = '') {
  // Use a marker after the query so the transient idle state following BEGIN
  // cannot be mistaken for a transaction that already holds the target lock.
  const first = session('starting', `begin;\n${firstQuery}\nset application_name = 'holder';`, true);
  let second;
  try {
    await observe("application_name = 'holder' and state = 'idle in transaction'");
    second = session('waiter', secondQuery);
    // Prove overlap rather than relying on a delay or two quick sequential calls.
    await observe(`application_name = 'waiter' and wait_event_type = 'Lock'
      and (select pid from pg_stat_activity where application_name = 'holder') = any(pg_blocking_pids(pid))`);
  } finally {
    first.finish(beforeCommit + '\ncommit;');
    await Promise.all([first.result, second?.result]);
  }
  const holder = await first.result;
  if (holder.error) throw holder.error;
  return [holder.output, await second.result];
}

const counts = () => sql(`select (select count(*) from duoquest_private.claim_receipts),
  (select count(*) from duoquest_private.owned_cosmetics);`);

test('two sessions claiming one event receive the same single receipt', async () => {
  const [first, second] = await contendClaims(claim(chest), claim(chest));
  if (second.error) throw second.error;
  assert.equal(JSON.parse(first).idempotent, false);
  assert.deepEqual(JSON.parse(second.output), { ...JSON.parse(first), idempotent: true });
  assert.equal(await counts(), '1|1');
});

test('two events dropping the same item preserve one first acquisition', async () => {
  const [first, second] = await contendClaims(claim(chest), claim(other));
  if (second.error) throw second.error;
  assert.equal(JSON.parse(first).already_owned, false);
  assert.equal(JSON.parse(second.output).already_owned, true);
  assert.equal(await counts(), '2|1');
  assert.equal(await sql('select first_event_id from duoquest_private.owned_cosmetics;'), chest);
});

test('a claim waiting behind a revocation cannot award an item after commit', async () => {
  const [, second] = await contendClaims(
    `delete from duoquest_private.pilot_access where user_id = '${user}' and event_id = '${chest}';`, claim(chest),
  );
  assert.ok(second.error);
  assert.match(second.stderr, /EVENT_NOT_AVAILABLE/);
  assert.equal(await counts(), '0|0');
});

test('the access cutoff is evaluated after the lock wait, not at request start', async () => {
  const target = `where user_id = '${user}' and event_id = '${chest}'`;
  const [, second] = await contendClaims(
    `select event_id from duoquest_private.pilot_access ${target} for update;`,
    claim(chest),
    `update duoquest_private.pilot_access set expires_at = clock_timestamp() ${target};`,
  );
  assert.ok(second.error);
  assert.match(second.stderr, /EVENT_NOT_AVAILABLE/);
  assert.equal(await counts(), '0|0');
});

test('two Auth sessions competing for the last anonymous signup allow exactly one', async () => {
  // Pin the counter ahead of the clock so a real UTC rollover during the
  // observed lock wait cannot legitimately admit both requests.
  await sql(`update duoquest_auth.signup_budget set hourly_limit = 2, admitted = 1,
    window_start = date_trunc('hour', clock_timestamp(), 'UTC') + interval '1 hour';`);
  const signup = `
    set role supabase_auth_admin;
    select duoquest_auth.before_user_created('{"metadata":{"name":"before-user-created"},"user":{"is_anonymous":true}}');
  `;
  const [first, second] = await contend(signup, signup);
  if (second.error) throw second.error;
  assert.deepEqual(JSON.parse(first), {});
  assert.equal(JSON.parse(second.output).error.http_code, 429);
  assert.equal(await sql('select admitted from duoquest_auth.signup_budget;'), '2');
});
