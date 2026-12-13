import { createHash } from 'node:crypto';
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = new URL('../dist/', import.meta.url);
const files = (await readdir(root, { recursive: true, withFileTypes: true }))
  .filter(entry => entry.isFile() && entry.name !== 'sw.js')
  .map(entry => join(entry.parentPath, entry.name)).sort();
const hash = createHash('sha256');
for (const path of files) hash.update(await readFile(path));
hash.update(await readFile(new URL(import.meta.url)));
const version = hash.digest('hex').slice(0, 16);
const urls = files.map(path => '/' + relative(fileURLToPath(root), path).split(sep).join('/'))
  .map(path => path === '/index.html' ? '/' : path);
await writeFile(new URL('sw.js', root), `
const CACHE = 'revisit-${version}';
const FILES = ${JSON.stringify(urls)};
self.addEventListener('install', event => event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(FILES))));
self.addEventListener('activate', event => event.waitUntil((async () => {
  await Promise.all((await caches.keys()).filter(key => key.startsWith('revisit-') && key !== CACHE).map(key => caches.delete(key)));
  await self.clients.claim();
})()));
self.addEventListener('fetch', event => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET' || url.origin !== self.location.origin) return;
  if (event.request.mode === 'navigate') {
    if (url.pathname === '/' || url.pathname === '/index.html') {
      event.respondWith(fetch(event.request).catch(() => caches.match('/')));
    }
  } else if (FILES.includes(url.pathname)) {
    // Match the same URL-only request used to precache public assets. Servers
    // can vary these responses by Origin, which module requests may include.
    event.respondWith(caches.open(CACHE).then(cache => cache.match(url.href))
      .then(match => match || fetch(event.request)));
  }
});
`);
console.log(`Offline cache prepared for ${files.length} assets.`);
