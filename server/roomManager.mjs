import { randomUUID } from 'node:crypto';

const PALETTE_KEYS = ['cyan', 'crimson', 'emerald', 'amber', 'violet', 'magenta'];

const DEFAULT_RGB = {
  cyan: { r: 0, g: 240, b: 255 },
  crimson: { r: 255, g: 46, b: 99 },
  emerald: { r: 25, g: 255, b: 140 },
  amber: { r: 255, g: 184, b: 0 },
  violet: { r: 168, g: 85, b: 247 },
  magenta: { r: 255, g: 78, b: 205 },
};

const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

function generateRoomCode(existing) {
  for (let attempt = 0; attempt < 100; attempt++) {
    let code = '';
    for (let i = 0; i < 4; i++) {
      code += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)];
    }
    if (!existing.has(code)) return code;
  }
  return randomUUID().slice(0, 4).toUpperCase();
}

export class RoomManager {
  constructor() {
    this.rooms = new Map(); // code -> room
    this.sockets = new Map(); // playerId -> ws
    this.playerRoom = new Map(); // playerId -> code
    this.pendingProjectiles = new Map(); // projectileId -> { roomCode, payload, timer }
    this.botCounter = 1;
    this.tickInterval = null;
  }

  startLoop() {
    if (this.tickInterval) return;
    this.tickInterval = setInterval(() => this.tick(), 100);
  }

  stopLoop() {
    if (this.tickInterval) {
      clearInterval(this.tickInterval);
      this.tickInterval = null;
    }
    for (const entry of this.pendingProjectiles.values()) {
      clearTimeout(entry.timer);
    }
    this.pendingProjectiles.clear();
  }

  registerSocket(playerId, ws) {
    this.sockets.set(playerId, ws);
  }

  unregisterSocket(playerId) {
    this.sockets.delete(playerId);
    const code = this.playerRoom.get(playerId);
    if (code) {
      this.leaveRoom(playerId);
    }
  }

  sendToPlayer(playerId, msg) {
    const ws = this.sockets.get(playerId);
    if (ws && ws.readyState === 1) {
      ws.send(JSON.stringify(msg));
    }
  }

  broadcastRoom(room, msg) {
    const data = JSON.stringify(msg);
    for (const p of room.players) {
      if (p.isBot) continue;
      const ws = this.sockets.get(p.id);
      if (ws && ws.readyState === 1) {
        ws.send(data);
      }
    }
  }

  serializeRoom(room) {
    return {
      code: room.code,
      hostId: room.hostId,
      phase: room.phase,
      settings: { ...room.settings },
      players: room.players.map((p) => ({
        id: p.id,
        name: p.name,
        color: p.color,
        signatureRgb: { ...p.signatureRgb },
        team: p.team,
        hp: Math.round(p.hp),
        maxHp: p.maxHp,
        shieldEnergy: Math.round(p.shieldEnergy),
        maxShieldEnergy: p.maxShieldEnergy,
        shieldActive: p.shieldActive,
        ultCharge: Math.round(p.ultCharge),
        kills: p.kills,
        deaths: p.deaths,
        score: p.score,
        damageDealt: Math.round(p.damageDealt),
        damageBlocked: Math.round(p.damageBlocked),
        shotsFired: p.shotsFired,
        shotsHit: p.shotsHit,
        energyHits: p.energyHits,
        alive: p.alive,
        respawnAt: p.respawnAt,
        isBot: p.isBot,
        ready: p.ready,
        connected: p.connected,
      })),
      startedAt: room.startedAt,
      endsAt: room.endsAt,
      winnerId: room.winnerId,
      winnerTeam: room.winnerTeam,
      serverTime: Date.now(),
    };
  }

  createPlayerObj({ id, name, color, signatureRgb, team, maxHp, isBot = false }) {
    const safeColor = PALETTE_KEYS.includes(color) ? color : 'cyan';
    return {
      id,
      name: (name || 'Striker').trim().slice(0, 18) || 'Striker',
      color: safeColor,
      signatureRgb: signatureRgb || { ...DEFAULT_RGB[safeColor] },
      team: team ?? null,
      hp: maxHp,
      maxHp,
      shieldEnergy: 100,
      maxShieldEnergy: 100,
      shieldActive: false,
      ultCharge: 0,
      kills: 0,
      deaths: 0,
      score: 0,
      damageDealt: 0,
      damageBlocked: 0,
      shotsFired: 0,
      shotsHit: 0,
      energyHits: 0,
      alive: true,
      respawnAt: null,
      isBot,
      ready: isBot,
      connected: true,
      lastFireAt: 0,
      lastEnergyAt: 0,
      botNextActionAt: Date.now() + 1800,
      botShieldUntil: 0,
    };
  }

  createRoom(playerId, payload) {
    this.leaveRoom(playerId);
    const code = generateRoomCode(this.rooms);
    const settings = {
      maxHp: [100, 150, 200].includes(payload.settings?.maxHp)
        ? payload.settings.maxHp
        : 150,
      matchDurationSec: [120, 180, 300].includes(payload.settings?.matchDurationSec)
        ? payload.settings.matchDurationSec
        : 180,
      teamMode: payload.settings?.teamMode === 'teams' ? 'teams' : 'ffa',
      respawnSec: 4,
      killLimit: clamp(Number(payload.settings?.killLimit) || 10, 3, 50),
    };

    const host = this.createPlayerObj({
      id: playerId,
      name: payload.name,
      color: payload.color,
      signatureRgb: payload.signatureRgb,
      team: settings.teamMode === 'teams' ? 'alpha' : null,
      maxHp: settings.maxHp,
    });
    host.ready = true;

    const room = {
      code,
      hostId: playerId,
      phase: 'lobby',
      settings,
      players: [host],
      startedAt: null,
      endsAt: null,
      winnerId: null,
      winnerTeam: null,
      dirty: false,
    };

    this.rooms.set(code, room);
    this.playerRoom.set(playerId, code);
    this.sendToPlayer(playerId, {
      type: 'welcome',
      playerId,
      room: this.serializeRoom(room),
    });
    return room;
  }

  joinRoom(playerId, payload) {
    const code = String(payload.code || '')
      .trim()
      .toUpperCase();
    const room = this.rooms.get(code);
    if (!room) {
      this.sendToPlayer(playerId, {
        type: 'error',
        message: `Room "${code}" not found. Check the code and try again.`,
      });
      return null;
    }
    if (room.players.length >= 12) {
      this.sendToPlayer(playerId, {
        type: 'error',
        message: `Room "${code}" is full (max 12 players).`,
      });
      return null;
    }

    this.leaveRoom(playerId);

    const usedColors = new Set(room.players.map((p) => p.color));
    let chosenColor = PALETTE_KEYS.includes(payload.color) ? payload.color : 'cyan';
    if (usedColors.has(chosenColor)) {
      const freeColor = PALETTE_KEYS.find((c) => !usedColors.has(c));
      if (freeColor) chosenColor = freeColor;
    }

    let team = null;
    if (room.settings.teamMode === 'teams') {
      const alphaCount = room.players.filter((p) => p.team === 'alpha').length;
      const bravoCount = room.players.filter((p) => p.team === 'bravo').length;
      team = alphaCount <= bravoCount ? 'alpha' : 'bravo';
    }

    const player = this.createPlayerObj({
      id: playerId,
      name: payload.name,
      color: chosenColor,
      signatureRgb: payload.signatureRgb,
      team,
      maxHp: room.settings.maxHp,
    });

    // If joining mid-match, spawn directly in arena
    if (room.phase === 'playing') {
      player.ready = true;
    }

    room.players.push(player);
    this.playerRoom.set(playerId, code);

    const serialized = this.serializeRoom(room);
    this.sendToPlayer(playerId, {
      type: 'welcome',
      playerId,
      room: serialized,
    });
    this.broadcastRoom(room, { type: 'room_state', room: serialized });
    return room;
  }

  leaveRoom(playerId) {
    const code = this.playerRoom.get(playerId);
    if (!code) return;
    this.playerRoom.delete(playerId);
    const room = this.rooms.get(code);
    if (!room) return;

    room.players = room.players.filter((p) => p.id !== playerId);

    const humanPlayers = room.players.filter((p) => !p.isBot);
    if (humanPlayers.length === 0) {
      this.cleanupRoomProjectiles(code);
      this.rooms.delete(code);
      return;
    }

    if (room.hostId === playerId) {
      room.hostId = humanPlayers[0].id;
      humanPlayers[0].ready = true;
    }

    this.broadcastRoom(room, {
      type: 'room_state',
      room: this.serializeRoom(room),
    });
  }

  cleanupRoomProjectiles(code) {
    for (const [projId, entry] of this.pendingProjectiles.entries()) {
      if (entry.roomCode === code) {
        clearTimeout(entry.timer);
        this.pendingProjectiles.delete(projId);
      }
    }
  }

  getRoomForPlayer(playerId) {
    const code = this.playerRoom.get(playerId);
    if (!code) return { room: null, player: null };
    const room = this.rooms.get(code);
    if (!room) return { room: null, player: null };
    const player = room.players.find((p) => p.id === playerId) || null;
    return { room, player };
  }

  updatePlayer(playerId, payload) {
    const { room, player } = this.getRoomForPlayer(playerId);
    if (!room || !player) return;

    if (typeof payload.name === 'string' && payload.name.trim()) {
      player.name = payload.name.trim().slice(0, 18);
    }
    if (payload.color && PALETTE_KEYS.includes(payload.color)) {
      player.color = payload.color;
      if (!payload.signatureRgb) {
        player.signatureRgb = { ...DEFAULT_RGB[payload.color] };
      }
    }
    if (
      payload.signatureRgb &&
      typeof payload.signatureRgb.r === 'number' &&
      typeof payload.signatureRgb.g === 'number' &&
      typeof payload.signatureRgb.b === 'number'
    ) {
      player.signatureRgb = {
        r: clamp(Math.round(payload.signatureRgb.r), 0, 255),
        g: clamp(Math.round(payload.signatureRgb.g), 0, 255),
        b: clamp(Math.round(payload.signatureRgb.b), 0, 255),
      };
    }
    if (room.settings.teamMode === 'teams' && (payload.team === 'alpha' || payload.team === 'bravo')) {
      player.team = payload.team;
    }

    this.broadcastRoom(room, { type: 'room_state', room: this.serializeRoom(room) });
  }

  updateSettings(playerId, payload) {
    const { room } = this.getRoomForPlayer(playerId);
    if (!room || room.hostId !== playerId || room.phase !== 'lobby') return;

    const s = payload.settings || {};
    if ([100, 150, 200].includes(s.maxHp)) {
      room.settings.maxHp = s.maxHp;
      for (const p of room.players) {
        p.maxHp = s.maxHp;
        p.hp = s.maxHp;
      }
    }
    if ([120, 180, 300].includes(s.matchDurationSec)) {
      room.settings.matchDurationSec = s.matchDurationSec;
    }
    if (s.teamMode === 'ffa' || s.teamMode === 'teams') {
      room.settings.teamMode = s.teamMode;
      room.players.forEach((p, idx) => {
        p.team = s.teamMode === 'teams' ? (idx % 2 === 0 ? 'alpha' : 'bravo') : null;
      });
    }
    if (typeof s.killLimit === 'number') {
      room.settings.killLimit = clamp(Math.round(s.killLimit), 3, 50);
    }

    this.broadcastRoom(room, { type: 'room_state', room: this.serializeRoom(room) });
  }

  toggleReady(playerId, payload) {
    const { room, player } = this.getRoomForPlayer(playerId);
    if (!room || !player || room.phase !== 'lobby') return;
    player.ready = typeof payload.ready === 'boolean' ? payload.ready : !player.ready;
    this.broadcastRoom(room, { type: 'room_state', room: this.serializeRoom(room) });
  }

  addBot(playerId) {
    const { room } = this.getRoomForPlayer(playerId);
    if (!room || room.hostId !== playerId || room.phase !== 'lobby') return;
    if (room.players.length >= 12) return;

    const usedColors = new Set(room.players.map((p) => p.color));
    const botColor = PALETTE_KEYS.find((c) => !usedColors.has(c)) || 'crimson';
    const num = this.botCounter++;
    const botNames = ['Holo-Vex', 'Holo-Nova', 'Holo-Kael', 'Holo-Zed'];
    const name = botNames[(num - 1) % botNames.length];
    let team = null;
    if (room.settings.teamMode === 'teams') {
      const alphaCount = room.players.filter((p) => p.team === 'alpha').length;
      const bravoCount = room.players.filter((p) => p.team === 'bravo').length;
      team = alphaCount <= bravoCount ? 'alpha' : 'bravo';
    }

    const bot = this.createPlayerObj({
      id: `bot-${randomUUID().slice(0, 6)}`,
      name,
      color: botColor,
      team,
      maxHp: room.settings.maxHp,
      isBot: true,
    });
    room.players.push(bot);
    this.broadcastRoom(room, { type: 'room_state', room: this.serializeRoom(room) });
  }

  removeBot(playerId, botId) {
    const { room } = this.getRoomForPlayer(playerId);
    if (!room || room.hostId !== playerId || room.phase !== 'lobby') return;
    room.players = room.players.filter((p) => !(p.id === botId && p.isBot));
    this.broadcastRoom(room, { type: 'room_state', room: this.serializeRoom(room) });
  }

  resetMatchStats(room) {
    const now = Date.now();
    for (const p of room.players) {
      p.maxHp = room.settings.maxHp;
      p.hp = room.settings.maxHp;
      p.shieldEnergy = p.maxShieldEnergy;
      p.shieldActive = false;
      p.ultCharge = 0;
      p.kills = 0;
      p.deaths = 0;
      p.score = 0;
      p.damageDealt = 0;
      p.damageBlocked = 0;
      p.shotsFired = 0;
      p.shotsHit = 0;
      p.energyHits = 0;
      p.alive = true;
      p.respawnAt = null;
      p.botNextActionAt = now + 2000 + Math.random() * 1500;
      p.botShieldUntil = 0;
    }
    room.winnerId = null;
    room.winnerTeam = null;
  }

  startMatch(playerId) {
    const { room } = this.getRoomForPlayer(playerId);
    if (!room || room.hostId !== playerId) return;
    if (room.players.length < 2) {
      this.sendToPlayer(playerId, {
        type: 'error',
        message: 'Need at least 2 players (or add a Holo-Bot) to start a Power Battle.',
      });
      return;
    }

    this.cleanupRoomProjectiles(room.code);
    this.resetMatchStats(room);
    const now = Date.now();
    room.phase = 'playing';
    room.startedAt = now;
    room.endsAt = now + room.settings.matchDurationSec * 1000;

    this.broadcastRoom(room, { type: 'room_state', room: this.serializeRoom(room) });
  }

  rematch(playerId) {
    const { room } = this.getRoomForPlayer(playerId);
    if (!room || room.hostId !== playerId) return;
    this.cleanupRoomProjectiles(room.code);
    this.resetMatchStats(room);
    room.phase = 'lobby';
    room.startedAt = null;
    room.endsAt = null;
    for (const p of room.players) {
      p.ready = p.id === room.hostId || p.isBot;
    }
    this.broadcastRoom(room, { type: 'room_state', room: this.serializeRoom(room) });
  }

  setShieldState(playerId, active) {
    const { room, player } = this.getRoomForPlayer(playerId);
    if (!room || !player || room.phase !== 'playing' || !player.alive) return;

    const wantActive = Boolean(active) && player.shieldEnergy >= 8;
    if (player.shieldActive !== wantActive) {
      player.shieldActive = wantActive;
      this.broadcastRoom(room, { type: 'room_state', room: this.serializeRoom(room) });
    }
  }

  handleAttack(playerId, payload) {
    const { room, player: attacker } = this.getRoomForPlayer(playerId);
    if (!room || !attacker || room.phase !== 'playing' || !attacker.alive) return;

    const now = Date.now();
    const weapon = payload.weapon || 'blaster';

    if (weapon === 'blaster') {
      if (now - attacker.lastFireAt < 90) return;
      attacker.lastFireAt = now;
      attacker.shotsFired += 1;

      if (!payload.targetId) {
        room.dirty = true;
        return;
      }

      const target = room.players.find((p) => p.id === payload.targetId);
      if (!target || !target.alive || target.id === attacker.id) return;
      if (room.settings.teamMode === 'teams' && attacker.team && attacker.team === target.team) {
        return;
      }

      const isCrit = Boolean(payload.isCrit);
      const rawDmg = isCrit ? 30 : 18;
      attacker.shotsHit += 1;
      this.applyHit(room, attacker, target, 'blaster', rawDmg, isCrit);
      return;
    }

    if (weapon === 'energy_ball') {
      if (now - attacker.lastEnergyAt < 900) return;
      attacker.lastEnergyAt = now;
      attacker.shotsFired += 1;

      const charge = clamp(Number(payload.charge) || 0.65, 0.3, 1);
      const rawDmg = Math.round(38 + charge * 32); // 48..70

      if (!payload.targetId) {
        room.dirty = true;
        return;
      }
      const target = room.players.find((p) => p.id === payload.targetId);
      if (!target || !target.alive || target.id === attacker.id) return;
      if (room.settings.teamMode === 'teams' && attacker.team && attacker.team === target.team) {
        return;
      }

      const projectileId = randomUUID().slice(0, 10);
      const travelMs = target.isBot ? 650 : 950;
      const projPayload = {
        projectileId,
        attackerId: attacker.id,
        attackerName: attacker.name,
        targetId: target.id,
        color: attacker.color,
        damage: rawDmg,
        charge,
        travelMs,
        issuedAt: now,
      };

      // Send incoming warning projectile to human target so they can raise Defensive Shield or shoot it!
      if (!target.isBot) {
        this.sendToPlayer(target.id, {
          type: 'incoming_projectile',
          projectile: projPayload,
        });
      }

      const timer = setTimeout(() => {
        this.pendingProjectiles.delete(projectileId);
        if (room.phase !== 'playing' || !target.alive) return;
        attacker.shotsHit += 1;
        attacker.energyHits += 1;
        this.applyHit(room, attacker, target, 'energy_ball', rawDmg, charge > 0.88);
      }, travelMs);

      this.pendingProjectiles.set(projectileId, {
        roomCode: room.code,
        payload: projPayload,
        timer,
      });
      return;
    }

    if (weapon === 'shockwave') {
      if (attacker.ultCharge < 100) return;
      attacker.ultCharge = 0;

      this.broadcastRoom(room, {
        type: 'shockwave_pulse',
        attackerId: attacker.id,
        attackerName: attacker.name,
        color: attacker.color,
      });

      const targets = payload.targetId
        ? room.players.filter((p) => p.id === payload.targetId)
        : room.players.filter((p) => p.id !== attacker.id);

      for (const target of targets) {
        if (!target.alive) continue;
        if (room.settings.teamMode === 'teams' && attacker.team && attacker.team === target.team) {
          continue;
        }
        // Shockwave shatters active shield and deals burst damage
        if (target.shieldActive) {
          target.shieldActive = false;
          target.shieldEnergy = Math.max(0, target.shieldEnergy - 55);
        }
        this.applyHit(room, attacker, target, 'shockwave', 36, false, true);
      }
      this.broadcastRoom(room, { type: 'room_state', room: this.serializeRoom(room) });
    }
  }

  handleIncomingIntercepted(playerId, projectileId) {
    const entry = this.pendingProjectiles.get(projectileId);
    if (!entry || entry.payload.targetId !== playerId) return;
    clearTimeout(entry.timer);
    this.pendingProjectiles.delete(projectileId);
    const { room, player } = this.getRoomForPlayer(playerId);
    if (room && player) {
      player.ultCharge = clamp(player.ultCharge + 14, 0, 100);
      player.score += 25;
      this.broadcastRoom(room, { type: 'room_state', room: this.serializeRoom(room) });
    }
  }

  applyHit(room, attacker, target, weapon, rawDmg, isCrit, bypassShield = false) {
    let blocked = false;
    let finalDmg = rawDmg;

    if (!bypassShield && target.shieldActive && target.shieldEnergy > 0) {
      if (weapon === 'blaster') {
        blocked = true;
        finalDmg = 0;
        const drain = isCrit ? 20 : 14;
        target.shieldEnergy = Math.max(0, target.shieldEnergy - drain);
        target.damageBlocked += rawDmg;
        target.ultCharge = clamp(target.ultCharge + 6, 0, 100);
        target.score += 10;
      } else if (weapon === 'energy_ball') {
        if (target.shieldEnergy >= 25) {
          blocked = true;
          finalDmg = Math.round(rawDmg * 0.15);
          target.shieldEnergy = Math.max(0, target.shieldEnergy - 36);
          target.damageBlocked += rawDmg - finalDmg;
          target.ultCharge = clamp(target.ultCharge + 18, 0, 100);
          target.score += 30;
        } else {
          // Shield breaks under energy ball!
          target.shieldEnergy = 0;
          target.shieldActive = false;
          finalDmg = Math.round(rawDmg * 0.65);
          target.damageBlocked += rawDmg - finalDmg;
        }
      }
      if (target.shieldEnergy <= 0) {
        target.shieldActive = false;
      }
    }

    target.hp = Math.max(0, target.hp - finalDmg);
    if (finalDmg > 0) {
      attacker.damageDealt += finalDmg;
      attacker.score += finalDmg;
      attacker.ultCharge = clamp(attacker.ultCharge + (weapon === 'energy_ball' ? 18 : 10), 0, 100);
    }

    let eliminated = false;
    if (target.hp <= 0 && target.alive) {
      eliminated = true;
      target.alive = false;
      target.shieldActive = false;
      target.deaths += 1;
      target.respawnAt = Date.now() + room.settings.respawnSec * 1000;
      attacker.kills += 1;
      attacker.score += 100;
      attacker.ultCharge = clamp(attacker.ultCharge + 22, 0, 100);

      this.broadcastRoom(room, {
        type: 'kill_feed',
        item: {
          id: randomUUID().slice(0, 8),
          attackerId: attacker.id,
          attackerName: attacker.name,
          attackerColor: attacker.color,
          targetId: target.id,
          targetName: target.name,
          targetColor: target.color,
          weapon,
          timestamp: Date.now(),
        },
      });
    }

    this.broadcastRoom(room, {
      type: 'hit_event',
      event: {
        id: randomUUID().slice(0, 8),
        attackerId: attacker.id,
        attackerName: attacker.name,
        targetId: target.id,
        targetName: target.name,
        weapon,
        damage: finalDmg,
        blocked,
        isCrit,
        remainingHp: Math.round(target.hp),
        eliminated,
        timestamp: Date.now(),
      },
    });

    this.checkMatchEnd(room);
    this.broadcastRoom(room, { type: 'room_state', room: this.serializeRoom(room) });
  }

  checkMatchEnd(room) {
    if (room.phase !== 'playing') return;
    const now = Date.now();
    const limit = room.settings.killLimit;

    if (room.settings.teamMode === 'teams') {
      const alphaKills = room.players
        .filter((p) => p.team === 'alpha')
        .reduce((acc, p) => acc + p.kills, 0);
      const bravoKills = room.players
        .filter((p) => p.team === 'bravo')
        .reduce((acc, p) => acc + p.kills, 0);

      if (alphaKills >= limit || bravoKills >= limit || (room.endsAt && now >= room.endsAt)) {
        room.phase = 'ended';
        room.winnerTeam =
          alphaKills === bravoKills ? null : alphaKills > bravoKills ? 'alpha' : 'bravo';
        const top = [...room.players].sort((a, b) => b.score - a.score)[0];
        room.winnerId = top ? top.id : null;
        this.cleanupRoomProjectiles(room.code);
      }
      return;
    }

    const topByKills = [...room.players].sort((a, b) => b.kills - a.kills || b.score - a.score)[0];
    if ((topByKills && topByKills.kills >= limit) || (room.endsAt && now >= room.endsAt)) {
      room.phase = 'ended';
      room.winnerId = topByKills ? topByKills.id : null;
      this.cleanupRoomProjectiles(room.code);
    }
  }

  tick() {
    const now = Date.now();
    for (const room of this.rooms.values()) {
      if (room.phase !== 'playing') continue;
      let changed = room.dirty;
      room.dirty = false;

      for (const p of room.players) {
        if (!p.alive && p.respawnAt && now >= p.respawnAt) {
          p.alive = true;
          p.hp = p.maxHp;
          p.shieldEnergy = p.maxShieldEnergy;
          p.shieldActive = false;
          p.respawnAt = null;
          changed = true;
        }

        if (p.alive) {
          if (p.shieldActive) {
            p.shieldEnergy = Math.max(0, p.shieldEnergy - 2.3); // ~23/sec
            if (p.shieldEnergy <= 0) {
              p.shieldActive = false;
            }
            changed = true;
          } else if (p.shieldEnergy < p.maxShieldEnergy) {
            p.shieldEnergy = Math.min(p.maxShieldEnergy, p.shieldEnergy + 1.5); // ~15/sec
            changed = true;
          }
        }

        // Holo-Bot autonomous Power Battle AI
        if (p.isBot && p.alive) {
          if (p.botShieldUntil > now && !p.shieldActive && p.shieldEnergy >= 25) {
            p.shieldActive = true;
            changed = true;
          } else if (p.botShieldUntil <= now && p.shieldActive) {
            p.shieldActive = false;
            changed = true;
          }

          if (now >= p.botNextActionAt) {
            p.botNextActionAt = now + 2200 + Math.random() * 2000;
            const enemies = room.players.filter(
              (other) =>
                other.id !== p.id &&
                other.alive &&
                (room.settings.teamMode !== 'teams' || other.team !== p.team)
            );
            if (enemies.length > 0) {
              const target = enemies[Math.floor(Math.random() * enemies.length)];
              const roll = Math.random();
              if (roll < 0.28 && p.shieldEnergy > 45) {
                p.botShieldUntil = now + 2200;
                p.shieldActive = true;
                changed = true;
              } else if (roll < 0.62) {
                this.handleAttack(p.id, {
                  weapon: 'energy_ball',
                  targetId: target.id,
                  charge: 0.65,
                });
              } else {
                this.handleAttack(p.id, {
                  weapon: 'blaster',
                  targetId: target.id,
                  isCrit: false,
                });
              }
            }
          }
        }
      }

      if (room.endsAt && now >= room.endsAt) {
        this.checkMatchEnd(room);
        changed = true;
      }

      if (changed) {
        this.broadcastRoom(room, { type: 'room_state', room: this.serializeRoom(room) });
      }
    }
  }
}
