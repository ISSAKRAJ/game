import assert from 'node:assert/strict';
import { RoomManager } from './roomManager.mjs';

function makeMockSocket() {
  const sent = [];
  return {
    readyState: 1,
    sent,
    send(str) {
      sent.push(JSON.parse(str));
    },
  };
}

async function runTests() {
  const rm = new RoomManager();
  rm.startLoop();

  const p1Ws = makeMockSocket();
  const p2Ws = makeMockSocket();
  rm.registerSocket('p1', p1Ws);
  rm.registerSocket('p2', p2Ws);

  // 1. Create & Join Room
  const room = rm.createRoom('p1', { name: 'Alpha', color: 'cyan', settings: { maxHp: 100 } });
  assert.equal(room.code.length, 4);
  assert.equal(room.players.length, 1);

  rm.joinRoom('p2', { code: room.code, name: 'Bravo', color: 'crimson' });
  assert.equal(room.players.length, 2);

  // 2. Start Match
  rm.startMatch('p1');
  assert.equal(room.phase, 'playing');

  // 3. Blaster Hit drops health bar
  rm.handleAttack('p1', { weapon: 'blaster', targetId: 'p2', isCrit: false });
  const p2 = room.players.find((p) => p.id === 'p2');
  assert.equal(p2.hp, 82);

  // 4. Defensive Shield blocks blaster damage
  await new Promise((r) => setTimeout(r, 110));
  rm.setShieldState('p2', true);
  assert.equal(p2.shieldActive, true);
  rm.handleAttack('p1', { weapon: 'blaster', targetId: 'p2', isCrit: true });
  assert.equal(p2.hp, 82, 'Shield must block blaster hit');
  assert.ok(p2.damageBlocked >= 30);

  // 5. Energy Ball incoming projectile & interception
  p2Ws.sent.length = 0;
  rm.handleAttack('p1', { weapon: 'energy_ball', targetId: 'p2', charge: 1.0 });
  const incoming = p2Ws.sent.find((m) => m.type === 'incoming_projectile');
  assert.ok(incoming, 'Target should receive incoming_projectile');
  rm.handleIncomingIntercepted('p2', incoming.projectile.projectileId);
  assert.equal(rm.pendingProjectiles.size, 0, 'Intercepted projectile must cancel');

  // 6. Unshielded Energy Ball hits after travel time
  rm.setShieldState('p2', false);
  await new Promise((r) => setTimeout(r, 950));
  rm.handleAttack('p1', { weapon: 'energy_ball', targetId: 'p2', charge: 1.0 });
  await new Promise((r) => setTimeout(r, 1050));
  assert.ok(p2.hp < 82, 'Unshielded Energy Ball should deal damage');

  // 7. Holo-Bot creation in a fresh room
  const room2 = rm.createRoom('p1', { name: 'SoloHost', color: 'emerald' });
  rm.addBot('p1');
  assert.equal(room2.players.length, 2);
  assert.equal(room2.players[1].isBot, true);

  rm.stopLoop();
  console.log('ALL ROOM & COMBAT SERVER TESTS PASSED!');
}

runTests().catch((err) => {
  console.error(err);
  process.exit(1);
});
