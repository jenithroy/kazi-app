// Stands in for Metro on :8081. The JavaScript bundle is the saved copy from the
// phone; the manifest and image/font assets come from a real Metro on :8082.
import http from 'node:http';
import fs from 'node:fs';

const bundlePath = process.argv[2];
const UPSTREAM = 8082;

http
  .createServer((req, res) => {
    const path = req.url.split('?')[0];
    if (path.endsWith('.bundle')) {
      console.log('bundle  -> saved copy', path);
      res.writeHead(200, {
        'Content-Type': 'application/javascript; charset=UTF-8',
        'Content-Length': fs.statSync(bundlePath).size,
        'Cache-Control': 'no-store',
      });
      if (req.method === 'HEAD') return res.end();
      return fs.createReadStream(bundlePath).pipe(res);
    }
    // A bundle built on Windows may name asset folders with backslashes.
    const url = req.url.replace(/%5C/gi, '%2F');
    const up = http.request(
      { host: 'localhost', port: UPSTREAM,path: url, method: req.method, headers: req.headers },
      (r) => {
        if (r.statusCode >= 400) console.log(r.statusCode, url.slice(0, 220));
        res.writeHead(r.statusCode, r.headers);
        r.pipe(res);
      },
    );
    up.on('error', (e) => {
      console.log('upstream error', e.message);
      res.writeHead(502).end();
    });
    req.pipe(up);
  })
  // No websocket upgrades: fast refresh would patch laptop code over the saved copy.
  .on('upgrade', (_req, socket) => socket.destroy())
  .listen(8081, '127.0.0.1', () => console.log('listening on 8081'));
