import { constants } from 'node:fs';
import { chmod, mkdir, mkdtemp, open, realpath, rename, rm, utimes, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

// `npm start` and `npm run build` publish exactly this set, never the checkout itself.
export const publicFiles = Object.freeze([
  'index.html', 'src/app.mjs', 'src/styles.css', 'src/maze.mjs', 'src/policy.mjs',
  'assets/model.json', 'assets/sprites.png',
  'src/challenge.mjs', 'src/challenge-policy.mjs', 'assets/challenge-model.json',
]);
export const optionalFiles = Object.freeze(['assets/sprites.json']);
const allPublicFiles = new Set([...publicFiles, ...optionalFiles]);
const projectRoot = await realpath(fileURLToPath(new URL('../', import.meta.url)));

export async function readPublicFile(name) {
  if (!allPublicFiles.has(name)) throw new Error('Not a public asset.');
  const filename = join(projectRoot, name);
  // A link in a public filename or its parent directory is not a public file.
  if (await realpath(filename) !== filename) throw new Error(`Public asset must not be a link: ${name}`);
  const file = await open(filename, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
  try {
    if (!(await file.stat()).isFile()) throw new Error(`Public asset must be a regular file: ${name}`);
    return await file.readFile();
  } finally {
    await file.close();
  }
}

async function build() {
  // Validate every source before touching a previous successful build.
  const files = [];
  for (const name of allPublicFiles) {
    try {
      files.push([name, await readPublicFile(name)]);
    } catch (error) {
      if (error.code === 'ENOENT' && optionalFiles.includes(name)) continue;
      throw error;
    }
  }
  const stage = await mkdtemp(join(projectRoot, '.cheese-build-'));
  const dist = join(projectRoot, 'dist');
  // Stable paths, file modes, bytes and mtimes; no timestamps in generated content.
  const timestamp = new Date('2000-01-01T00:00:00Z');
  const directories = new Set([stage]);
  try {
    for (const [name, bytes] of files) {
      const out = join(stage, name);
      directories.add(dirname(out));
      await mkdir(dirname(out), { recursive: true });
      await writeFile(out, bytes);
      await chmod(out, 0o644);
      await utimes(out, timestamp, timestamp);
    }
    for (const dir of directories) {
      await chmod(dir, 0o755);
      await utimes(dir, timestamp, timestamp);
    }
    await rm(dist, { recursive: true, force: true });
    await rename(stage, dist);
    console.log(`Built ${files.length} public files in dist/.`);
  } finally {
    await rm(stage, { recursive: true, force: true });
  }
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  build().catch((error) => {
    console.error(`Build failed: ${error.message}`);
    process.exitCode = 1;
  });
}
