// Optional multi-session checks. Start a disposable local cluster, never accept
// an existing database URL and never use the app's credentials or Auth server.
import assert from 'node:assert/strict';
import { execFile, execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import test, { before, after } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

const host = '127.0.0.1';
const user = '11111111-1111-4111-8111-111111111111';
const chest = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const other = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const cache = fileURLToPath(new URL('../../.cache/', import.meta.url));
const tools = process.env.DUOQUEST_PG_BIN ?? '';
const bin = name => path.join(tools, process.platform === 'win32' ? name + '.exe' : name);
const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^PG/i.test(key)));
const opts = { windowsHide: true, encoding: 'utf8', env, timeout: 30000 };
const password = randomBytes(32).toString('hex');
let dir, data, port;

function session(name, query, hold = false) {
  let child;
  const result = new Promise(resolve => {
    child = execFile(bin('psql'), [
      '-X', '-qAtw', '-v', 'ON_ERROR_STOP=1', '-h', host, '-p', String(port), '-U', 'dq_test', '-d', 'postgres',
    ], { ...opts, env: { ...env, PGAPPNAME: name, PGPASSWORD: password, PGCLIENTENCODING: 'UTF8' } },
    (error, stdout, stderr) => resolve({ error, output: stdout.trim(), stderr }));
  });
  child.stdin.write(query + '\n');
  if (!hold) child.stdin.end();
  return { result, finish: query => child.stdin.end(query + '\n') };
}

async function sql(query) {
  const { error, output } = await session('observer', query).result;
  if (error) throw error;
  return output;
}

before(async () => {
  const listener = net.createServer();
  await new Promise((resolve, reject) => listener.once('error', reject).listen(0, host, resolve));
  port = listener.address().port;
  await new Promise(resolve => listener.close(resolve));
  fs.mkdirSync(cache, { recursive: true });
  dir = fs.mkdtempSync(path.join(cache, 'dq-postgres-'));
  data = path.join(dir, 'data');
  const pw = path.join(dir, 'pw');
  fs.writeFileSync(pw, password + '\n', { mode: 0o600, flag: 'wx' });
  try {
    execFileSync(bin('initdb'), [
      '-D', data, '--no-locale', '-E', 'UTF8', '-U', 'dq_test', '-A', 'scram-sha-256', '--pwfile=' + pw,
    ], opts);
  } finally {
    fs.unlinkSync(pw);
  }
  // Do not pass Node's pipes to the long-lived server on Windows. pg_ctl
  // exits after startup, but inherited handles would keep execFileSync waiting.
  execFileSync(bin('pg_ctl'), [
    'start', '-D', data, '-l', path.join(dir, 'server.log'), '-w', '-t', '20',
    '-o', `-h ${host} -p ${port} -c timezone=UTC -c idle_in_transaction_session_timeout=20000`,
  ], { ...opts, stdio: 'ignore' });
  // Verify the freshly initialized cluster before any SQL that writes.
  assert.equal(fs.realpathSync(await sql('show data_directory;')), fs.realpathSync(data));
  await sql(`
    create role anon;
    create role authenticated;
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

after(() => {
  if (!dir) return;
  const target = fs.realpathSync(dir);
  assert.equal(path.dirname(target), fs.realpathSync(cache));
  assert.match(path.basename(target), /^dq-postgres-[a-zA-Z0-9]{6}$/);
  if (fs.existsSync(path.join(data, 'postmaster.pid'))) {
    execFileSync(bin('pg_ctl'), ['stop', '-D', data, '-m', 'fast', '-w', '-t', '20'], opts);
  }
  fs.rmSync(target, { recursive: true, maxRetries: 5, retryDelay: 100 });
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

async function contend(firstQuery, secondQuery, beforeCommit = '') {
  await sql(`
    truncate duoquest_private.claim_receipts cascade;
    truncate duoquest_private.pilot_access;
    insert into duoquest_private.pilot_access
      select '${user}', id, now() + interval '1 hour' from duoquest_private.chest_events;
  `);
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
  const [first, second] = await contend(claim(chest), claim(chest));
  if (second.error) throw second.error;
  assert.equal(JSON.parse(first).idempotent, false);
  assert.deepEqual(JSON.parse(second.output), { ...JSON.parse(first), idempotent: true });
  assert.equal(await counts(), '1|1');
});

test('two events dropping the same item preserve one first acquisition', async () => {
  const [first, second] = await contend(claim(chest), claim(other));
  if (second.error) throw second.error;
  assert.equal(JSON.parse(first).already_owned, false);
  assert.equal(JSON.parse(second.output).already_owned, true);
  assert.equal(await counts(), '2|1');
  assert.equal(await sql('select first_event_id from duoquest_private.owned_cosmetics;'), chest);
});

test('a claim waiting behind a revocation cannot award an item after commit', async () => {
  const [, second] = await contend(
    `delete from duoquest_private.pilot_access where user_id = '${user}' and event_id = '${chest}';`, claim(chest),
  );
  assert.ok(second.error);
  assert.match(second.stderr, /EVENT_NOT_AVAILABLE/);
  assert.equal(await counts(), '0|0');
});

test('the access cutoff is evaluated after the lock wait, not at request start', async () => {
  const target = `where user_id = '${user}' and event_id = '${chest}'`;
  const [, second] = await contend(
    `select event_id from duoquest_private.pilot_access ${target} for update;`,
    claim(chest),
    `update duoquest_private.pilot_access set expires_at = clock_timestamp() ${target};`,
  );
  assert.ok(second.error);
  assert.match(second.stderr, /EVENT_NOT_AVAILABLE/);
  assert.equal(await counts(), '0|0');
});
