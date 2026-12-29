// Vite fingerprints these WebP filenames. Verify exact bytes before sharing
// one physical file across releases. The Worker preserves each public URL.
import {mkdir, readdir, readFile, rename, unlink} from 'node:fs/promises';
import {join} from 'node:path';

const root = 'dist/client/assets';
const shared = join(root, 'shared-webp');
await mkdir(shared, {recursive: true});
const seen = new Set();
for (const release of await readdir(root)) {
  if (!/^[0-9a-f-]{36}$/.test(release)) continue;
  for (const name of await readdir(join(root, release))) {
    if (!/^[\w.-]+\.webp$/.test(name)) continue;
    const source = join(root, release, name);
    const target = join(shared, name);
    if (seen.has(name)) {
      if (!(await readFile(source)).equals(await readFile(target))) {
        throw Error('Different release images share a filename: ' + name);
      }
      await unlink(source);
    } else {
      await rename(source, target);
      seen.add(name);
    }
  }
}
