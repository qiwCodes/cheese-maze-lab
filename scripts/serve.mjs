import { createServer } from 'node:http';
import { extname } from 'node:path';
import { parseArgs } from 'node:util';
import { optionalFiles, publicFiles, readPublicFile } from './build.mjs';

const mime = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
};
const routes = new Map([...publicFiles, ...optionalFiles].map(name => [`/${name}`, name]));
routes.set('/', 'index.html');

function start() {
  const { values } = parseArgs({ options: { port: { type: 'string' } } });
  const raw = values.port ?? process.env.PORT ?? '4173';
  if (!/^\d{1,5}$/.test(raw) || Number(raw) > 65535) throw new Error('Use a port from 0 to 65535.');
  const server = createServer(async (req, res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'no-store');
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405, { Allow: 'GET, HEAD' }).end();
      return;
    }
    // Literal route lookup: no URL component is passed through as a filesystem path.
    const name = routes.get(req.url?.split('?', 1)[0]);
    if (!name) { res.writeHead(404).end(); return; }
    try {
      const bytes = await readPublicFile(name);
      res.writeHead(200, { 'Content-Type': mime[extname(name)], 'Content-Length': bytes.length });
      res.end(req.method === 'HEAD' ? undefined : bytes);
    } catch (error) {
      res.writeHead(error.code === 'ENOENT' ? 404 : 500).end();
    }
  });
  server.on('error', (error) => {
    console.error(`Could not start Cheese Maze Lab: ${error.message}`);
    process.exitCode = 1;
  });
  server.listen(Number(raw), '127.0.0.1', () => {
    console.log(`Cheese Maze Lab: http://127.0.0.1:${server.address().port}/`);
  });
}

try {
  start();
} catch (error) {
  console.error(`Could not start Cheese Maze Lab: ${error.message}`);
  process.exitCode = 1;
}
