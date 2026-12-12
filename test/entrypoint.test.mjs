import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { once } from 'node:events';
import { copyFile, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { optionalFiles, publicFiles } from '../scripts/build.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const exec = promisify(execFile);

test('the game serves the original room and the challenge modules and model', async (t) => {
  const server = spawn(process.execPath, [join(root, 'scripts/serve.mjs'), '--port=0'], {
    cwd: root, stdio: ['ignore', 'pipe', 'pipe'],
  });
  t.after(async () => {
    if (server.pid && server.exitCode === null && server.signalCode === null) {
      const stopped = once(server, 'exit');
      server.kill();
      await stopped;
    }
  });
  const origin = await new Promise((resolve, reject) => {
    let out = '', err = '';
    const timer = setTimeout(() => reject(new Error(`No server address: ${err}`)), 10000);
    server.stderr.on('data', chunk => { err += chunk; });
    server.stdout.on('data', chunk => {
      out += chunk;
      const match = out.match(/http:\/\/127\.0\.0\.1:\d+\//);
      if (match) { clearTimeout(timer); resolve(match[0]); }
    });
    server.once('error', error => { clearTimeout(timer); reject(error); });
    server.once('exit', code => { clearTimeout(timer); reject(new Error(`Server exited ${code}: ${err}`)); });
  });
  const request = (path = '', options = {}) => fetch(new URL(path, origin), {
    signal: AbortSignal.timeout(5000), ...options,
  });
  const entry = await request();
  assert.equal(entry.status, 200);
  assert.match(entry.headers.get('content-type'), /^text\/html\b/);
  const html = await entry.text();
  assert.match(html, /<script\b[^>]*src=["'][^"']*src\/app\.mjs[^"']*["']/i);
  assert.match(html, /\bsrc\/styles\.css\b/);
  const expectedMime = { html: 'text/html', mjs: 'text/javascript', css: 'text/css', json: 'application/json', png: 'image/png' };
  for (const required of ['src/challenge.mjs', 'src/challenge-policy.mjs', 'assets/challenge-model.json']) {
    assert.ok(publicFiles.includes(required), `missing required challenge asset: ${required}`);
  }
  for (const name of publicFiles) {
    const response = await request(name);
    assert.equal(response.status, 200, name);
    assert.equal(response.headers.get('content-type')?.split(';')[0], expectedMime[name.split('.').pop()], name);
    const bytes = Buffer.from(await response.arrayBuffer());
    assert.deepEqual(bytes, await readFile(join(root, name)), name);
    if (name.endsWith('.json')) {
      const model = JSON.parse(bytes);
      assert.ok(model && typeof model === 'object' && Object.keys(model).length > 0, name);
    }
    if (name === 'assets/sprites.png') assert.equal(bytes.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
  }
  const model = await request('assets/model.json?from=game', { method: 'HEAD' });
  assert.equal(model.status, 200);
  assert.equal(await model.text(), '');
  assert.ok(Number(model.headers.get('content-length')) > 0);
  assert.equal((await request('not-a-game-resource')).status, 404);
  assert.equal((await request('src/')).status, 404);
  assert.equal((await request('', { method: 'POST' })).status, 405);
});

async function listedFiles(directory, prefix = '') {
  const names = [];
  for (const item of await readdir(directory, { withFileTypes: true })) {
    const name = `${prefix}${item.name}`;
    if (item.isDirectory()) names.push(...await listedFiles(join(directory, item.name), `${name}/`));
    else names.push(name);
  }
  return names.sort();
}

test('a second build produces only the same public bytes, removing stale output', async (t) => {
  const fixture = await mkdtemp(join(tmpdir(), 'cheese-site-'));
  t.after(() => rm(fixture, { recursive: true, force: true }));
  const files = [];
  for (const name of ['scripts/build.mjs', ...publicFiles, ...optionalFiles]) {
    await mkdir(dirname(join(fixture, name)), { recursive: true });
    try {
      await copyFile(join(root, name), join(fixture, name));
    } catch (error) {
      if (error.code === 'ENOENT' && optionalFiles.includes(name)) continue;
      throw error;
    }
    if (!name.startsWith('scripts/')) files.push(name);
  }
  await writeFile(join(fixture, 'notes.txt'), 'Not a public asset.');
  const dist = join(fixture, 'dist');
  const run = () => exec(process.execPath, [join(fixture, 'scripts/build.mjs')], { cwd: fixture });
  await run();
  await writeFile(join(dist, 'old-output.txt'), 'Stale output.');
  await run();
  assert.deepEqual(await listedFiles(dist), files.sort());
  for (const name of files) assert.deepEqual(await readFile(join(dist, name)), await readFile(join(fixture, name)), name);
});
