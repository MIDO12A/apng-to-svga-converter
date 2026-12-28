/**
 * Offline static server for the built app (dist/).
 * No dependencies - plain Node.js http. Just double-click a launcher:
 *   OPEN-OFFLINE.bat   (Windows)
 *   open-offline.sh    (Linux / macOS)
 * Serves http://localhost:30001 with the headers the app needs
 * (COOP/COEP for WASM threads, Range support for video seeking).
 */
const http = require('http');
const fs = require('fs');
const path = require('path');

const ROOT = process.env.OFFLINE_ROOT
  ? path.resolve(process.env.OFFLINE_ROOT)
  : path.join(__dirname, 'dist');
const HOST = process.env.HOST || '127.0.0.1';
const BASE_PORT = parseInt(process.env.PORT || '30001', 10);

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.wasm': 'application/wasm',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.bmp': 'image/bmp',
  '.avif': 'image/avif',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.mov': 'video/quicktime',
  '.mp3': 'audio/mpeg',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.pag': 'application/octet-stream',
  '.svga': 'application/octet-stream',
  '.txt': 'text/plain; charset=utf-8',
};

if (!fs.existsSync(path.join(ROOT, 'index.html'))) {
  console.error(`[offline] Build not found in ${ROOT}`);
  console.error('[offline] Run once:  npm run build');
  process.exit(1);
}

function sendFile(req, res, filePath, stat) {
  const ext = path.extname(filePath).toLowerCase();
  const type = MIME[ext] || 'application/octet-stream';
  const headers = {
    'Content-Type': type,
    'Cross-Origin-Opener-Policy': 'same-origin',
    'Cross-Origin-Embedder-Policy': 'require-corp',
    'Accept-Ranges': 'bytes',
  };

  if (filePath.includes(`${path.sep}assets${path.sep}`)) {
    headers['Cache-Control'] = 'public, max-age=31536000, immutable';
  } else if (ext === '.html') {
    headers['Cache-Control'] = 'no-cache';
  }

  // HTTP Range (video seeking / partial media reads)
  const range = req.headers.range;
  if (range) {
    const m = /^bytes=(\d*)-(\d*)$/.exec(range);
    if (m) {
      let start = m[1] ? parseInt(m[1], 10) : 0;
      let end = m[2] ? parseInt(m[2], 10) : stat.size - 1;
      if (!m[1] && m[2]) {
        start = Math.max(0, stat.size - parseInt(m[2], 10));
        end = stat.size - 1;
      }
      if (start <= end && start < stat.size) {
        end = Math.min(end, stat.size - 1);
        res.writeHead(206, {
          ...headers,
          'Content-Range': `bytes ${start}-${end}/${stat.size}`,
          'Content-Length': end - start + 1,
        });
        fs.createReadStream(filePath, { start, end }).pipe(res);
        return;
      }
    }
  }

  res.writeHead(200, { ...headers, 'Content-Length': stat.size });
  fs.createReadStream(filePath).pipe(res);
}

const server = http.createServer((req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost');
    let pathname = decodeURIComponent(url.pathname);
    if (pathname === '/') pathname = '/index.html';

    const filePath = path.resolve(ROOT, '.' + pathname);
    if (!filePath.startsWith(ROOT)) {
      res.writeHead(403);
      res.end('Forbidden');
      return;
    }

    fs.stat(filePath, (err, stat) => {
      if (!err && stat.isFile()) {
        sendFile(req, res, filePath, stat);
        return;
      }
      // SPA fallback: extensionless routes serve index.html
      if (!path.extname(pathname)) {
        const indexPath = path.join(ROOT, 'index.html');
        fs.stat(indexPath, (iErr, iStat) => {
          if (iErr) {
            res.writeHead(404);
            res.end('Not found');
            return;
          }
          sendFile(req, res, indexPath, iStat);
        });
        return;
      }
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not found: ' + pathname);
    });
  } catch (e) {
    res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Server error: ' + e.message);
  }
});

function listen(port, attempt) {
  server.once('error', (err) => {
    if (err.code === 'EADDRINUSE' && attempt < 10) {
      listen(port + 1, attempt + 1);
      return;
    }
    console.error('[offline] Failed to start:', err.message);
    process.exit(1);
  });
  server.listen(port, HOST, () => {
    console.log('');
    console.log('  SVGA Converter is running OFFLINE');
    console.log(`  Local:   http://localhost:${port}/`);
    console.log('  Close this window to stop the server.');
    console.log('');
  });
}

listen(BASE_PORT, 0);
