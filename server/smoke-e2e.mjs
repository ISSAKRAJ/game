import assert from 'node:assert/strict';
import http from 'node:http';
import https from 'node:https';
import { WebSocket } from 'ws';
import { startServer } from './index.mjs';

function fetchJson(url, insecureHttps = false) {
  return new Promise((resolve, reject) => {
    const client = url.startsWith('https:') ? https : http;
    const req = client.get(
      url,
      insecureHttps ? { rejectUnauthorized: false } : {},
      (res) => {
        let body = '';
        res.on('data', (d) => (body += d));
        res.on('end', () => resolve({ status: res.statusCode, body }));
      }
    );
    req.on('error', reject);
  });
}

function connectWs(url) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    const inbox = [];
    ws.on('message', (data) => {
      inbox.push(JSON.parse(data.toString()));
    });
    ws.on('open', () => resolve({ ws, inbox }));
    ws.on('error', reject);
  });
}

async function waitForMessage(inbox, predicate, timeoutMs = 3000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const found = inbox.find(predicate);
    if (found) return found;
    await new Promise((r) => setTimeout(r, 25));
  }
  throw new Error('Timed out waiting for WebSocket message');
}

async function run() {
  process.env.NODE_ENV = 'production';
  const srv = await startServer({ httpPort: 3199, httpsPort: 3599 });

  try {
    // 1. Probe HTTP REST endpoints & static assets
    const health = await fetchJson('http://localhost:3199/api/health');
    assert.equal(health.status, 200);
    assert.equal(JSON.parse(health.body).ok, true);

    const info = await fetchJson('http://localhost:3199/api/server-info');
    assert.equal(info.status, 200);
    const infoJson = JSON.parse(info.body);
    assert.equal(infoJson.httpPort, 3199);
    assert.equal(infoJson.httpsPort, 3599);

    const htmlRes = await fetchJson('http://localhost:3199/');
    assert.equal(htmlRes.status, 200);
    assert.ok(htmlRes.body.includes('AETHER STRIKE AR'));

    const modelRes = await fetchJson('http://localhost:3199/models/efficientdet_lite0.tflite');
    assert.equal(modelRes.status, 200);

    // 2. Verify HTTPS LAN server responds if available
    if (srv.httpsServer) {
      const httpsHealth = await fetchJson('https://localhost:3599/api/health', true);
      assert.equal(httpsHealth.status, 200);
    }

    // 3. Real WebSocket 2-player combat flow
    const c1 = await connectWs('ws://localhost:3199/ws');
    const c2 = await connectWs('ws://localhost:3199/ws');

    c1.ws.send(JSON.stringify({ type: 'create_room', name: 'Viper', color: 'cyan' }));
    const w1 = await waitForMessage(c1.inbox, (m) => m.type === 'welcome');
    const roomCode = w1.room.code;

    c2.ws.send(JSON.stringify({ type: 'join_room', code: roomCode, name: 'Ghost', color: 'crimson' }));
    const w2 = await waitForMessage(c2.inbox, (m) => m.type === 'welcome');
    const p2Id = w2.playerId;

    c1.ws.send(JSON.stringify({ type: 'start_match' }));
    await waitForMessage(c2.inbox, (m) => m.type === 'room_state' && m.room.phase === 'playing');

    // Player 1 shoots Player 2 -> verify health bar drops
    c1.ws.send(JSON.stringify({ type: 'attack', weapon: 'blaster', targetId: p2Id, isCrit: false }));
    const hit = await waitForMessage(c2.inbox, (m) => m.type === 'hit_event' && m.event.targetId === p2Id);
    assert.equal(hit.event.damage, 18);
    assert.equal(hit.event.remainingHp, 132);

    // Player 2 raises Shield -> Player 1 Energy Ball hits Shield -> verify blocked
    c2.ws.send(JSON.stringify({ type: 'shield_state', active: true }));
    await waitForMessage(c1.inbox, (m) => m.type === 'room_state' && m.room.players.find((p) => p.id === p2Id)?.shieldActive);

    c1.ws.send(JSON.stringify({ type: 'attack', weapon: 'energy_ball', targetId: p2Id, charge: 0.9 }));
    const inc = await waitForMessage(c2.inbox, (m) => m.type === 'incoming_projectile');
    assert.equal(inc.projectile.targetId, p2Id);

    const orbHit = await waitForMessage(
      c2.inbox,
      (m) => m.type === 'hit_event' && m.event.weapon === 'energy_ball',
      2500
    );
    assert.equal(orbHit.event.blocked, true);

    c1.ws.close();
    c2.ws.close();
    console.log('ALL E2E HTTP/HTTPS/WEBSOCKET COMBAT TESTS PASSED!');
  } finally {
    await srv.close();
  }
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
