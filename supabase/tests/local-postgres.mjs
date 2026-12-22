// Helpers for one disposable cluster per test process. Never connect to an
// existing database or read an app URL, password or session.
import assert from 'node:assert/strict';
import { execFile, execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const host = '127.0.0.1';
const cache = fileURLToPath(new URL('../../.cache/', import.meta.url));
const tools = process.env.DUOQUEST_PG_BIN ?? '';
const bin = name => path.join(tools, process.platform === 'win32' ? name + '.exe' : name);
const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^PG/i.test(key)));
const opts = { windowsHide: true, encoding: 'utf8', env, timeout: 30000 };
const password = randomBytes(32).toString('hex');
let dir, data, port;

export function session(name, query, hold = false) {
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

export async function sql(query) {
  const { error, output } = await session('observer', query).result;
  if (error) throw error;
  return output;
}

export async function freePort() {
  const listener = net.createServer();
  await new Promise((resolve, reject) => listener.once('error', reject).listen(0, host, resolve));
  const available = listener.address().port;
  await new Promise(resolve => listener.close(resolve));
  return available;
}

export async function startPostgres() {
  port = await freePort();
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
  return { port, dir };
}

export function stopPostgres() {
  if (!dir) return;
  const target = fs.realpathSync(dir);
  assert.equal(path.dirname(target), fs.realpathSync(cache));
  assert.match(path.basename(target), /^dq-postgres-[a-zA-Z0-9]{6}$/);
  if (fs.existsSync(path.join(data, 'postmaster.pid'))) {
    execFileSync(bin('pg_ctl'), ['stop', '-D', data, '-m', 'fast', '-w', '-t', '20'], opts);
  }
  fs.rmSync(target, { recursive: true, maxRetries: 5, retryDelay: 100 });
}
