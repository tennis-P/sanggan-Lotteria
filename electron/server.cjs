// exe 안에서 작은 웹서버를 띄웁니다.
// - http://127.0.0.1:4747        : 프로그램 화면 (OBS 브라우저 소스에서도 열 수 있음)
// - ws://127.0.0.1:4747/sync     : 프로그램 ↔ OBS 오버레이 실시간 동기화 중계
const http = require('http');
const fs = require('fs');
const path = require('path');
const { WebSocketServer } = require('ws');

const PORT = 4747;
const ROOT = path.join(__dirname, '../dist');
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.json': 'application/json',
  '.woff2': 'font/woff2',
};

function startServer() {
  const server = http.createServer((req, res) => {
    const urlPath = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    let file = path.join(ROOT, urlPath);
    if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
      file = path.join(ROOT, 'index.html');
    }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] ?? 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  });

  // 한 쪽에서 받은 메시지를 나머지 모두에게 그대로 전달
  const wss = new WebSocketServer({ server, path: '/sync' });
  wss.on('connection', (socket) => {
    socket.on('message', (data) => {
      for (const client of wss.clients) {
        if (client !== socket && client.readyState === 1) client.send(data.toString());
      }
    });
  });

  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(PORT, '127.0.0.1', () => resolve(`http://127.0.0.1:${PORT}/`));
  });
}

module.exports = { startServer, PORT };
