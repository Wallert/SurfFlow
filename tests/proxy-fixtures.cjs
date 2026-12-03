/* Loopback-only wire-protocol fixtures. No third-party proxy or Tor is used. */
const http = require('node:http');
const https = require('node:https');
const net = require('node:net');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');

async function createFixtures() {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'surfflow-fixtures-'));
  const keyFile = path.join(temp, 'key.pem'), certFile = path.join(temp, 'cert.pem');
  try {
    execFileSync(process.env.OPENSSL_PATH || 'openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-sha256', '-nodes', '-keyout', keyFile, '-out', certFile, '-days', '2', '-subj', '/CN=SurfFlow local fixture', '-addext', 'subjectAltName=DNS:cloudflare.com,DNS:www.cloudflare.com,DNS:protected.test,IP:127.0.0.1'], { stdio: 'pipe', windowsHide: true });
  } catch (error) { fs.rmSync(temp, { recursive: true }); throw new Error('TLS fixtures require OpenSSL (set OPENSSL_PATH): ' + error.message); }
  const tlsOptions = { key: fs.readFileSync(keyFile), cert: fs.readFileSync(certFile) };
  const spki = crypto.createHash('sha256').update(new crypto.X509Certificate(tlsOptions.cert).publicKey.export({ format: 'der', type: 'spki' })).digest('base64');
  const requests = [], connections = [], sockets = new Set(), servers = [];
  let holdTrace = false, traceStarted = 0;
  function response(route) {
    return (req, res) => {
      requests.push({ route, url: req.url });
      res.setHeader('Connection', 'close');
      res.setHeader('Cache-Control', 'no-store');
      if (req.url === '/cdn-cgi/trace') {
        traceStarted++;
        if (holdTrace) return;
        res.setHeader('Content-Type', 'text/plain'); return res.end('ip=203.0.113.7\ncolo=BRU\nloc=DE\n');
      }
      res.setHeader('Content-Type', 'text/html');
      res.end('<!doctype html><title>' + route + '</title><h1>' + route + '</h1>');
    };
  }
  function track(socket) { sockets.add(socket); socket.on('error', () => {}); socket.on('close', () => sockets.delete(socket)); }
  async function listen(server) {
    servers.push(server); server.on('connection', track);
    await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
    return server;
  }
  const direct = await listen(http.createServer(response('direct-origin')));
  const origin = await listen(http.createServer(response('proxied-origin')));
  const secureOrigin = await listen(https.createServer(tlsOptions, response('proxied-tls-origin')));
  const credentials = Buffer.from('matrix-user:matrix-password').toString('base64');
  function authorized(req, res) {
    if (req.headers['proxy-authorization'] === 'Basic ' + credentials) return true;
    res.writeHead(407, { 'Proxy-Authenticate': 'Basic realm="SurfFlow matrix"', Connection: 'close' }); res.end(); return false;
  }
  function httpProxy(route, secure = false) {
    const handler = (req, res) => {
      if (!authorized(req, res)) return;
      connections.push({ route, host: new URL(req.url).hostname, authenticated: true });
      response('proxied-origin')(req, res);
    };
    const server = secure ? https.createServer(tlsOptions, handler) : http.createServer(handler);
    server.on('connect', (req, socket, head) => {
      if (req.headers['proxy-authorization'] !== 'Basic ' + credentials) {
        socket.end('HTTP/1.1 407 Proxy Authentication Required\r\nProxy-Authenticate: Basic realm="SurfFlow matrix"\r\nConnection: close\r\n\r\n'); return;
      }
      const [host, port] = req.url.split(':');
      connections.push({ route, host, authenticated: true });
      const upstream = net.connect(Number(port) === 443 ? secureOrigin.address().port : origin.address().port, '127.0.0.1'); track(upstream);
      upstream.once('connect', () => { socket.write('HTTP/1.1 200 Connection Established\r\n\r\n'); if (head.length) upstream.write(head); socket.pipe(upstream).pipe(socket); });
      upstream.on('error', () => socket.destroy()); socket.on('close', () => upstream.destroy());
    });
    server.on('tlsClientError', () => {});
    return server;
  }
  const plainProxy = await listen(httpProxy('http'));
  const secureProxy = await listen(httpProxy('https', true));
  function socksProxy(version) {
    return net.createServer(socket => {
      let buffer = Buffer.alloc(0), greeted = version === 4, connected = false;
      function onData(bytes) {
        buffer = Buffer.concat([buffer, bytes]);
        if (!greeted) {
          if (buffer.length < 2 || buffer.length < 2 + buffer[1]) return;
          if (buffer[0] !== 5 || !buffer.subarray(2, 2 + buffer[1]).includes(0)) return socket.end(Buffer.from([5, 255]));
          buffer = buffer.subarray(2 + buffer[1]); greeted = true; socket.write(Buffer.from([5, 0]));
        }
        if (connected) return;
        let host, port, length;
        if (version === 5) {
          if (buffer.length < 5) return;
          if (buffer[0] !== 5 || buffer[1] !== 1) return socket.destroy();
          if (buffer[3] === 3) {
            length = 7 + buffer[4]; if (buffer.length < length) return;
            host = buffer.subarray(5, 5 + buffer[4]).toString(); port = buffer.readUInt16BE(5 + buffer[4]);
          } else if (buffer[3] === 1) {
            length = 10; if (buffer.length < length) return;
            host = [...buffer.subarray(4, 8)].join('.'); port = buffer.readUInt16BE(8);
          } else return socket.destroy();
        } else {
          if (buffer.length < 9 || buffer[0] !== 4 || buffer[1] !== 1) return;
          length = buffer.indexOf(0, 8) + 1; if (!length) return;
          port = buffer.readUInt16BE(2); host = [...buffer.subarray(4, 8)].join('.');
        }
        connected = true; socket.removeListener('data', onData);
        connections.push({ route: 'socks' + version, host, port });
        const upstream = net.connect(port === 443 ? secureOrigin.address().port : origin.address().port, '127.0.0.1'); track(upstream);
        upstream.once('connect', () => {
          socket.write(version === 5 ? Buffer.from([5, 0, 0, 1, 127, 0, 0, 1, 0, 0]) : Buffer.from([0, 90, 0, 0, 127, 0, 0, 1]));
          if (buffer.length > length) upstream.write(buffer.subarray(length));
          socket.pipe(upstream).pipe(socket);
        });
        upstream.on('error', () => socket.destroy()); socket.on('close', () => upstream.destroy());
      }
      socket.on('data', onData);
    });
  }
  const socks5 = await listen(socksProxy(5)), socks4 = await listen(socksProxy(4));
  const proxies = { http:plainProxy, https:secureProxy, socks5, socks4 };
  const ports = Object.fromEntries(Object.entries(proxies).map(([type, server]) => [type, server.address().port]));
  return {
    spki, requests, connections,
    directPort: direct.address().port,
    config(type) { return { type, host: '127.0.0.1', port: ports[type], username: type.startsWith('socks') ? '' : 'matrix-user', password: type.startsWith('socks') ? '' : 'matrix-password' }; },
    async stopProxy(type) { for (const socket of sockets) socket.destroy(); proxies[type].closeAllConnections?.(); await new Promise(resolve => proxies[type].close(resolve)); },
    async restartProxy(type) { await new Promise((resolve, reject) => { proxies[type].once('error', reject); proxies[type].listen(ports[type], '127.0.0.1', resolve); }); },
    holdTrace(value) { holdTrace = value; }, get traceStarted() { return traceStarted; },
    async close() {
      for (const socket of sockets) socket.destroy();
      await Promise.all(servers.map(server => new Promise(resolve => server.close(resolve))));
      // mkdtemp made this exact child, and no user browser/profile path is accepted.
      if (path.dirname(temp) !== path.resolve(os.tmpdir()) || !path.basename(temp).startsWith('surfflow-fixtures-')) throw new Error('Invalid fixture cleanup path');
      fs.rmSync(temp, { recursive: true, force: true });
    }
  };
}
module.exports = { createFixtures };
