import http from 'node:http';
import https from 'node:https';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { WebSocketServer } from 'ws';
import selfsigned from 'selfsigned';
import { RoomManager } from './roomManager.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const HTTP_PORT = Number(process.env.PORT) || 3000;
const HTTPS_PORT = Number(process.env.HTTPS_PORT) || 3443;

function getLanIps() {
  const nets = os.networkInterfaces();
  const ips = [];
  for (const name of Object.keys(nets)) {
    for (const net of nets[name] || []) {
      if (net.family === 'IPv4' && !net.internal) {
        ips.push(net.address);
      }
    }
  }
  // Prefer typical private LAN ranges first
  ips.sort((a, b) => {
    const score = (ip) =>
      ip.startsWith('192.168.') ? 0 : ip.startsWith('10.') ? 1 : ip.startsWith('172.') ? 2 : 3;
    return score(a) - score(b);
  });
  return ips;
}

function handleClientMessage(roomManager, playerId, raw) {
  let msg;
  try {
    msg = JSON.parse(raw.toString());
  } catch {
    return;
  }

  switch (msg.type) {
    case 'create_room':
      roomManager.createRoom(playerId, msg);
      break;
    case 'join_room':
      roomManager.joinRoom(playerId, msg);
      break;
    case 'leave_room':
      roomManager.leaveRoom(playerId);
      break;
    case 'update_player':
      roomManager.updatePlayer(playerId, msg);
      break;
    case 'update_settings':
      roomManager.updateSettings(playerId, msg);
      break;
    case 'toggle_ready':
      roomManager.toggleReady(playerId, msg);
      break;
    case 'add_bot':
      roomManager.addBot(playerId);
      break;
    case 'remove_bot':
      roomManager.removeBot(playerId, msg.botId);
      break;
    case 'start_match':
      roomManager.startMatch(playerId);
      break;
    case 'rematch':
      roomManager.rematch(playerId);
      break;
    case 'shield_state':
      roomManager.setShieldState(playerId, msg.active);
      break;
    case 'attack':
      roomManager.handleAttack(playerId, msg);
      break;
    case 'incoming_intercepted':
      roomManager.handleIncomingIntercepted(playerId, msg.projectileId);
      break;
    default:
      break;
  }
}

async function createTlsCredentials(lanIps) {
  const altNames = [
    { type: 2, value: 'localhost' },
    { type: 7, ip: '127.0.0.1' },
    { type: 7, ip: '::1' },
    ...lanIps.map((ip) => ({ type: 7, ip })),
  ];
  const nowMs = Date.now();
  const pems = await selfsigned.generate(
    [{ name: 'commonName', value: 'Aether Strike AR Local' }],
    {
      keySize: 2048,
      algorithm: 'sha256',
      notBeforeDate: new Date(nowMs - 180 * 86400 * 1000),
      notAfterDate: new Date(nowMs + 200 * 86400 * 1000),
      extensions: [
        { name: 'basicConstraints', cA: false },
        {
          name: 'keyUsage',
          digitalSignature: true,
          keyEncipherment: true,
        },
        { name: 'extKeyUsage', serverAuth: true },
        { name: 'subjectAltName', altNames },
      ],
    }
  );
  return { key: pems.private, cert: pems.cert };
}

function listenWithFallback(server, preferredPort, maxTries = 25) {
  return new Promise((resolve, reject) => {
    let port = preferredPort;
    let attempts = 0;

    const tryListen = () => {
      const onError = (err) => {
        server.removeListener('listening', onListening);
        if (err && err.code === 'EADDRINUSE' && attempts < maxTries) {
          attempts += 1;
          port += 1;
          tryListen();
        } else {
          reject(err);
        }
      };

      const onListening = () => {
        server.removeListener('error', onError);
        const addr = server.address();
        resolve(typeof addr === 'object' && addr ? addr.port : port);
      };

      server.once('error', onError);
      server.once('listening', onListening);
      server.listen(port, '0.0.0.0');
    };

    tryListen();
  });
}

export async function startServer({
  httpPort = HTTP_PORT,
  httpsPort = HTTPS_PORT,
  prod = process.argv.includes('--prod') || process.env.NODE_ENV === 'production',
} = {}) {
  const app = express();
  const lanIps = getLanIps();
  const roomManager = new RoomManager();
  roomManager.startLoop();

  let actualHttpPort = httpPort;
  let actualHttpsPort = httpsPort;

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, mode: prod ? 'production' : 'development', rooms: roomManager.rooms.size });
  });

  app.get('/api/server-info', (_req, res) => {
    const primaryLanIp = lanIps[0] || null;
    res.json({
      httpPort: actualHttpPort,
      httpsPort: actualHttpsPort,
      lanIps,
      httpUrl: `http://localhost:${actualHttpPort}`,
      httpsLanUrl: primaryLanIp
        ? `https://${primaryLanIp}:${actualHttpsPort}`
        : `https://localhost:${actualHttpsPort}`,
      recommendedJoinUrl: primaryLanIp
        ? `https://${primaryLanIp}:${actualHttpsPort}`
        : `http://localhost:${actualHttpPort}`,
    });
  });

  let viteServer = null;
  if (prod) {
    const distDir = path.join(rootDir, 'dist');
    app.use(express.static(distDir));
    app.get('/{*splat}', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    viteServer = await createViteServer({
      root: rootDir,
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false,
        allowedHosts: true,
      },
      appType: 'spa',
    });
    app.use(viteServer.middlewares);
  }

  const wss = new WebSocketServer({ noServer: true });

  wss.on('connection', (ws) => {
    const playerId = randomUUID().slice(0, 10);
    roomManager.registerSocket(playerId, ws);

    ws.on('message', (data) => {
      handleClientMessage(roomManager, playerId, data);
    });

    ws.on('close', () => {
      roomManager.unregisterSocket(playerId);
    });

    ws.on('error', () => {
      roomManager.unregisterSocket(playerId);
    });
  });

  const attachUpgrade = (server) => {
    server.on('upgrade', (request, socket, head) => {
      const url = new URL(request.url || '/', 'http://localhost');
      if (url.pathname === '/ws') {
        wss.handleUpgrade(request, socket, head, (ws) => {
          wss.emit('connection', ws, request);
        });
      } else {
        socket.destroy();
      }
    });
  };

  const httpServer = http.createServer(app);
  attachUpgrade(httpServer);

  let httpsServer = null;
  try {
    const tlsCreds = await createTlsCredentials(lanIps);
    httpsServer = https.createServer(tlsCreds, app);
    attachUpgrade(httpsServer);
  } catch (err) {
    console.warn('[AETHER STRIKE AR] Could not initialize HTTPS LAN server:', err.message);
  }

  actualHttpPort = await listenWithFallback(httpServer, httpPort);

  if (httpsServer) {
    actualHttpsPort = await listenWithFallback(httpsServer, httpsPort);
  }

  const primaryIp = lanIps[0];
  const localUrl = `http://localhost:${actualHttpPort}`;
  console.log('');
  console.log('=== AETHER STRIKE AR SERVER READY ===');
  console.log(`  Local PC:     ${localUrl}`);
  if (primaryIp) {
    console.log(`  Mobile LAN:   https://${primaryIp}:${actualHttpsPort}  (Camera & Gyro)`);
    console.log(`  Mobile Test:  http://${primaryIp}:${actualHttpPort}   (Check Wi-Fi reachability)`);
  }
  console.log('  Status:       Server is LIVE (keep this terminal open; Ctrl+C to stop)');
  console.log('  Mobile tip:   If phone times out, run "npm run allow-lan" in another terminal');
  console.log(`                or tunnel via "ngrok http ${actualHttpPort}"`);
  console.log('====================================');
  console.log('');

  return {
    httpServer,
    httpsServer,
    httpPort: actualHttpPort,
    httpsPort: actualHttpsPort,
    roomManager,
    close: async () => {
      roomManager.stopLoop();
      for (const client of wss.clients) {
        client.terminate();
      }
      wss.close();
      if (viteServer) {
        await viteServer.close();
      }
      httpServer.closeAllConnections?.();
      await new Promise((r) => httpServer.close(r));
      if (httpsServer) {
        httpsServer.closeAllConnections?.();
        await new Promise((r) => httpsServer.close(r));
      }
    },
  };
}

function openInBrowser(url) {
  try {
    if (process.platform === 'win32') {
      spawn('cmd', ['/c', 'start', '', url], { detached: true, stdio: 'ignore' }).unref();
    } else if (process.platform === 'darwin') {
      spawn('open', [url], { detached: true, stdio: 'ignore' }).unref();
    } else {
      spawn('xdg-open', [url], { detached: true, stdio: 'ignore' }).unref();
    }
  } catch {
    // non-fatal
  }
}

const isEntry = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isEntry) {
  startServer()
    .then((srv) => {
      if (!process.argv.includes('--no-open')) {
        openInBrowser(`http://localhost:${srv.httpPort}`);
      }
    })
    .catch((err) => {
      console.error('Failed to start server:', err);
      process.exit(1);
    });
}
