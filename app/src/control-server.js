const http = require('http');

function startControl(lifecycle) {
  const token = process.env.FOOTPRINT_CONTROL_TOKEN;
  if (!token || token.length < 32) throw new Error('需要至少 32 字符的 FOOTPRINT_CONTROL_TOKEN');
  const server = http.createServer(async (req, res) => {
    res.setHeader('Content-Type', 'application/json');
    if (req.headers.authorization !== `Bearer ${token}`) { res.writeHead(403); return res.end('{}'); }
    try {
      if (req.method === 'GET' && req.url === '/status') return res.end(JSON.stringify(lifecycle.status()));
      if (req.method === 'POST' && req.url === '/drain') {
        // Return immediately. The controller polls status; a dropped control
        // connection never cancels drain and never starts a docker-stop timer.
        const timeout = Number(process.env.DRAIN_TIMEOUT_MS || 90000);
        if (!Number.isFinite(timeout) || timeout < 1) throw new Error('Invalid drain timeout');
        void lifecycle.drain(timeout).catch(() => lifecycle.holdUnknown('drain failure'));
        res.writeHead(202); return res.end(JSON.stringify(lifecycle.status()));
      }
      res.writeHead(404); res.end('{}');
    } catch { res.writeHead(503); res.end(JSON.stringify({ error: 'control failed' })); }
  });
  server.listen(Number(process.env.CONTROL_PORT || 3002), '127.0.0.1');
  return server;
}
module.exports = { startControl };
