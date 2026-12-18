// Test-only static server for the repo that sends Cache-Control and counts image requests on the server side.
// Plain JS (with cache-server.d.mts for types), so the TypeScript specs need no @types/node dependency.
// page.route can't be used for cache tests: "Enabling routing disables http cache" (Playwright docs).
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { resolve, sep } from 'node:path';

const ROOT = process.cwd();
const TYPES = { html: 'text/html', js: 'text/javascript', css: 'text/css' };

export async function startCacheServer() {
  const served = [];
  const server = createServer(async (req, res) => {
    const path = (req.url ?? '/').split('?')[0];
    res.setHeader('Cache-Control', 'max-age=3600');
    if (path.startsWith('/img/')) {
      served.push(path.slice(5).replace(/\.\w+$/, ''));
      res.setHeader('Content-Type', 'image/svg+xml').end('<svg xmlns="http://www.w3.org/2000/svg"/>');
      return;
    }
    try {
      // Only files inside the repo, whatever ../ the URL holds.
      const file = resolve(ROOT, `.${path}`);
      if (!file.startsWith(ROOT + sep)) throw new Error('outside the repo');
      const body = await readFile(file);
      res.setHeader('Content-Type', TYPES[path.split('.').pop()] ?? 'application/octet-stream').end(body);
    } catch {
      res.writeHead(404).end();
    }
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return {
    url: `http://127.0.0.1:${server.address().port}`,
    served,
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}
