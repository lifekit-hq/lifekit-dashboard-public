// Serves the production build (dist/, or the folder DIST_DIR names, such as the demo's) the way the backend does: static files, with every unknown
// extensionless path answered by index.html (the SPA fallback). Used only by the Playwright
// webServer, so the e2e tests run against the built bundle rather than the dev server. It also
// answers as the run's proxy, which `e2e/serve.ts` relies on: a request line carrying the full URL
// is served by its path.
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {extname, join, normalize} from 'node:path';

const root = join(import.meta.dirname, '..', process.env.DIST_DIR ?? 'dist');
const port = Number(process.env.PORT);
const types = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
};

// Serve the bundle under a path, as GitHub Pages serves a project page (`/<repo>/`): only requests
// under it are answered.
const basePath = (process.env.BASE_PATH ?? '').replace(/\/$/, '');

const server = createServer(async (req, res) => {
  const requested = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  if (basePath && !requested.startsWith(`${basePath}/`)) {
    res.writeHead(404).end();
    return;
  }
  const path = normalize(requested.slice(basePath.length));
  const file = extname(path) ? join(root, path) : join(root, 'index.html');
  try {
    const body = await readFile(file.startsWith(root) ? file : join(root, 'index.html'));
    res.writeHead(200, {'content-type': types[extname(file)] ?? 'application/octet-stream'});
    res.end(body);
  } catch {
    res.writeHead(404).end();
  }
});
// Playwright's `request` fixture reaches the page through its proxy by a tunnel (CONNECT): this
// server opens it and answers the requests inside it itself.
server.on('connect', (_req, socket, head) => {
  socket.write('HTTP/1.1 200 Connection Established\r\n\r\n');
  if (head.length > 0) {
    socket.unshift(head);
  }
  server.emit('connection', socket);
});
server.listen(port, '127.0.0.1');
