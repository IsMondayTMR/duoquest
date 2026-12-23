// Optional integration check with a local Supabase Auth executable. Uses an
// isolated Auth schema and the real mobile SDK, without the hosted gateway.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { createAdventureIdentity } from '../../mobile/src/adventure-auth.ts';
import { freePort, host, sql, startPostgres, stopPostgres } from './local-postgres.mjs';

const { AuthClient } = createRequire(new URL('../../mobile/package.json', import.meta.url))('@supabase/supabase-js');
const migration = new URL('../migrations/20261222204056_anonymous_signup_budget.sql', import.meta.url);

async function startAuth(t, executable, { port, dir }, { captcha = false } = {}) {
  const secret = randomBytes(32).toString('hex');
  await sql(`
    create role postgres;
    create role anon;
    create role authenticated;
    create role supabase_auth_admin login password '${secret}';
    create schema auth authorization supabase_auth_admin;
  `);
  await sql(fs.readFileSync(migration, 'utf8'));

  const apiPort = await freePort();
  const url = `http://${host}:${apiPort}`;
  // Use the fresh cluster directory and an allowlist. Never inherit project
  // configuration, an external database URL, a mailer or third-party hooks.
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) =>
    /^(SystemRoot|WINDIR|PATH|TEMP|TMP)$/i.test(name)));
  const child = spawn(executable, [], {
    cwd: dir, windowsHide: true, stdio: 'ignore',
    env: {
      ...env,
      GOTRUE_DB_DRIVER: 'postgres',
      DB_NAMESPACE: 'auth',
      DATABASE_URL: `postgres://supabase_auth_admin:${secret}@${host}:${port}/postgres?sslmode=disable&search_path=auth`,
      GOTRUE_API_HOST: host, PORT: String(apiPort), API_EXTERNAL_URL: url, GOTRUE_SITE_URL: url,
      GOTRUE_JWT_SECRET: randomBytes(32).toString('hex'),
      GOTRUE_EXTERNAL_ANONYMOUS_USERS_ENABLED: 'true',
      GOTRUE_HOOK_BEFORE_USER_CREATED_ENABLED: 'true',
      GOTRUE_HOOK_BEFORE_USER_CREATED_URI: 'pg-functions://postgres/duoquest_auth/before_user_created',
      ...(captcha && {
        GOTRUE_SECURITY_CAPTCHA_ENABLED: 'true',
        GOTRUE_SECURITY_CAPTCHA_PROVIDER: 'turnstile',
        GOTRUE_SECURITY_CAPTCHA_SECRET: randomBytes(32).toString('hex'),
      }),
    },
  });
  const closed = new Promise(resolve => child.once('close', resolve));
  let failed = false;
  child.once('error', () => { failed = true; });
  t.after(async () => {
    if (child.exitCode === null && !failed) child.kill();
    await closed;
  });
  const deadline = Date.now() + 20000;
  while (Date.now() < deadline) {
    if (failed || child.exitCode !== null) {
      assert.fail('Local Auth failed to start. Check executable and version.');
    }
    const health = await fetch(url + '/health', { redirect: 'error', signal: AbortSignal.timeout(1000) }).catch(() => null);
    if (health?.ok) return url;
    await delay(100);
  }
  assert.fail('Local Auth startup timed out');
}

test('local Auth enforces anonymous limits through the mobile SDK and preserves session refresh', async t => {
  assert.ok(process.env.DUOQUEST_AUTH_BIN, 'Set DUOQUEST_AUTH_BIN to a local Supabase Auth executable.');
  const executable = path.resolve(process.env.DUOQUEST_AUTH_BIN);
  let url;
  try {
    url = await startAuth(t, executable, await startPostgres());
  } finally {
    t.after(stopPostgres);
  }
  const client = () => new AuthClient({ url, persistSession: false, autoRefreshToken: false, detectSessionInUrl: false });
  const counts = () => sql(`select admitted, (select count(*) from auth.users where is_anonymous),
    (select count(*) from auth.sessions) from duoquest_auth.signup_budget;`);
  const active = client();
  const existing = createAdventureIdentity(active);
  const id = await existing.startUser();
  assert.ok(id);
  assert.equal(await counts(), '0|1|1');

  await sql('update duoquest_auth.signup_budget set hourly_limit = 1;');
  assert.ok(await createAdventureIdentity(client()).startUser());
  assert.equal(await counts(), '1|2|2');
  // Freeze the exhausted fixture across any real UTC hour change.
  await sql("update duoquest_auth.signup_budget set window_start = window_start + interval '1 hour';");
  const blocked = client();
  const { error } = await blocked.signInAnonymously();
  assert.equal(error?.status, 429);
  assert.equal(error.message, 'Anonymous signup limit reached.');
  let now = Date.now();
  const retry = createAdventureIdentity(blocked, { now: () => now });
  await assert.rejects(retry.startUser(), { code: 'AUTH_RATE_LIMITED' });
  assert.equal(retry.signupWaitSeconds(), 60);
  assert.equal(await counts(), '1|2|2');

  const refreshed = await active.refreshSession();
  assert.ok(!refreshed.error && refreshed.data.user?.id === id);
  assert.ok((await existing.cachedUser()) === id);
  assert.equal(await counts(), '1|2|2');

  // Age the database window separately from the device retry timer.
  await sql("update duoquest_auth.signup_budget set window_start = clock_timestamp() - interval '1 hour';");
  await assert.rejects(retry.startUser(), { code: 'AUTH_RATE_LIMITED' });
  now += 60_000;
  assert.equal(retry.signupWaitSeconds(), 0);
  assert.equal(await counts(), '1|2|2');
  assert.ok(await retry.startUser());
  assert.equal(await counts(), '1|3|3');
});

test('local Auth rejects a missing CAPTCHA before consuming quota or creating a guest session', async t => {
  assert.ok(process.env.DUOQUEST_AUTH_BIN, 'Set DUOQUEST_AUTH_BIN to a local Supabase Auth executable.');
  const executable = path.resolve(process.env.DUOQUEST_AUTH_BIN);
  let url;
  try {
    url = await startAuth(t, executable, await startPostgres(), { captcha: true });
  } finally {
    t.after(stopPostgres);
  }
  await sql('update duoquest_auth.signup_budget set hourly_limit = 1;');
  const counts = () => sql(`select admitted, (select count(*) from auth.users where is_anonymous),
    (select count(*) from auth.sessions) from duoquest_auth.signup_budget;`);
  assert.equal(await counts(), '0|0|0');
  const client = new AuthClient({ url, persistSession: false, autoRefreshToken: false, detectSessionInUrl: false });
  // Auth rejects an omitted token locally, before contacting the CAPTCHA provider.
  const { error } = await client.signInAnonymously();
  assert.equal(error?.status, 400);
  assert.equal(error.code, 'captcha_failed');
  assert.equal(await counts(), '0|0|0');
});
