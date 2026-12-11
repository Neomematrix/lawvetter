import {createHash} from 'node:crypto';
import {mkdir, readFile, readdir, writeFile} from 'node:fs/promises';
import {join} from 'node:path';

const root = 'dist/client/assets';
const manifest = JSON.parse(await readFile('dist/client/.vite/manifest.json', 'utf8'));
const current = new Set(Object.values(manifest).flatMap(item => [item.file, ...(item.css || [])]));
const groups = new Map();
for (const release of await readdir(root)) {
  if (!/^[0-9a-f-]{36}$/.test(release)) continue;
  for (const name of await readdir(join(root, release))) {
    if (!name.endsWith('.css') || current.has('assets/' + release + '/' + name)) continue;
    const path = join(root, release, name);
    const css = await readFile(path, 'utf8');
    if (css.length < 16384 || /@import/i.test(css)) continue;
    // Moving styles is safe only when their resources are independent of the CSS URL.
    if ([...css.matchAll(/url\(\s*["']?([^)'"]+)/gi)].some(match => !/^(?:\/|https?:|data:)/i.test(match[1]))) continue;
    const hash = createHash('sha256').update(css).digest('hex');
    if (!groups.has(hash)) groups.set(hash, []);
    groups.get(hash).push(path);
  }
}
const shared = join(root, 'shared-css');
await mkdir(shared, {recursive:true});
for (const [hash, paths] of groups) {
  if (paths.length < 2) continue;
  await writeFile(join(shared, hash + '.css'), await readFile(paths[0]));
  for (const path of paths) await writeFile(path, '@import url("/api/site-assets/shared-css/' + hash + '.css");\n');
}
