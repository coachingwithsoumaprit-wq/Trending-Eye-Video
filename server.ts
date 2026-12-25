import http from 'http';
import fs from 'fs';
import path from 'path';
import {fileURLToPath} from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PORT = Number(process.env.PORT || 3000);

const STATIC_FILES = new Map([
  ['/', {file: 'index.html', type: 'text/html; charset=utf-8'}],
  ['/index.html', {file: 'index.html', type: 'text/html; charset=utf-8'}],
  ['/style.css', {file: 'style.css', type: 'text/css; charset=utf-8'}],
  ['/app.js', {file: 'app.js', type: 'text/javascript; charset=utf-8'}],
]);

const server = http.createServer((req, res) => {
  const urlPath = (req.url || '/').split('?')[0];
  const entry = STATIC_FILES.get(urlPath);

  if (!entry) {
    res.writeHead(404, {'Content-Type': 'text/plain; charset=utf-8'});
    res.end('Not Found');
    return;
  }

  const resolved = path.resolve(__dirname, entry.file);
  if (!resolved.startsWith(__dirname + path.sep) || !fs.existsSync(resolved)) {
    res.writeHead(404, {'Content-Type': 'text/plain; charset=utf-8'});
    res.end('Not Found');
    return;
  }

  res.writeHead(200, {
    'Content-Type': entry.type,
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Cache-Control': 'no-cache',
  });
  fs.createReadStream(resolved).pipe(res);
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`Glyphstream static preview listening on http://localhost:${PORT}`);
});
