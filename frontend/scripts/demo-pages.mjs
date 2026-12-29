// Prepares dist-demo/ for a Pages project page served under `<base>` (such as /lifekit-dashboard/):
// the manifest's root paths move under the base, and 404.html is the app's own page so a deep link
// reaches the router. `ng build --base-href` already moves the bundle's own files.
import {createHash} from 'node:crypto';
import {copyFileSync, readFileSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';

const base = process.argv[2];
if (!base || !base.startsWith('/') || !base.endsWith('/')) {
  console.error('usage: node scripts/demo-pages.mjs /<repo>/');
  process.exit(1);
}

const dist = join(import.meta.dirname, '..', 'dist-demo');
const file = join(dist, 'manifest.webmanifest');
const manifest = JSON.parse(readFileSync(file, 'utf8'));
const moved = path => `${base}${path.replace(/^\//, '')}`;
for (const key of ['id', 'start_url', 'scope']) {
  manifest[key] = moved(manifest[key]);
}
manifest.icons = manifest.icons.map(icon => ({...icon, src: moved(icon.src)}));
const rewritten = `${JSON.stringify(manifest, null, 2)}\n`;
writeFileSync(file, rewritten);
// ngsw.json holds the manifest's SHA-1 and the service worker prefetches the manifest: a stale
// hash makes it reject the version and run degraded, so the demo would never work offline.
const ngswFile = join(dist, 'ngsw.json');
const ngsw = JSON.parse(readFileSync(ngswFile, 'utf8'));
const hash = createHash('sha1').update(rewritten).digest('hex');
// The table's keys carry the base href, so the key is found, not built.
for (const key of Object.keys(ngsw.hashTable).filter(k => k.endsWith('/manifest.webmanifest'))) {
  ngsw.hashTable[key] = hash;
}
writeFileSync(ngswFile, JSON.stringify(ngsw));
copyFileSync(join(dist, 'index.html'), join(dist, '404.html'));
