import { Peer, type DataConnection } from 'peerjs';
import {
  PLAYER_PALETTE,
  type ClientToServerMessage,
  type HitEventPayload,
  type IncomingProjectilePayload,
  type PlayerColorKey,
  type PlayerState,
  type RgbColor,
  type RoomSettings,
  type RoomState,
  type ServerToClientMessage,
  type WeaponKind,
} from '../../shared/protocol';

const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const PEER_PREFIX = 'aether-strike-ar-room-';

const ICE_CONFIG = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
  ],
};

interface InternalP2PPlayer extends PlayerState {
  lastFireAt: number;
  lastEnergyAt: number;
  botNextActionAt: number;
  botShieldUntil: number;
}

function clamp(v: number, min: number, max: number) {
  return Math.max(min, Math.min(max, v));
}

function makeCode(): string {
  let out = '';
  for (let i = 0; i < 4; i++) {
    out += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)];
  }
  return out;
}

function makeId(prefix = 'p'): string {
  return `${prefix}-${Math.random().toString(36).slice(2, 9)}`;
}

export class P2PRoomHost {
  private peer: Peer | null = null;
  private connections = new Map<string, DataConnection>(); // playerId -> conn
  private pendingProjectiles = new Map<string, number>(); // projId -> timer
  private tickTimer: number | null = null;
  private botCounter = 1;
  private hostPlayerId: string;
  private room: {
    code: string;
    hostId: string;
    phase: 'lobby' | 'playing' | 'ended';
    settings: RoomSettings;
    players: InternalP2PPlayer[];
    startedAt: number | null;
    endsAt: number | null;
    winnerId: string | null;
    winnerTeam: 'alpha' | 'bravo' | null;
    dirty: boolean;
  };
  private onLocalMsg: (msg: ServerToClientMessage) => void;

  constructor(
    hostName: string,
    hostColor: PlayerColorKey,
    signatureRgb: RgbColor | undefined,
    settingsPatch: Partial<RoomSettings> | undefined,
    onLocalMsg: (msg: ServerToClientMessage) => void
  ) {
    this.onLocalMsg = onLocalMsg;
    this.hostPlayerId = makeId('host');

    const settings: RoomSettings = {
      maxHp: settingsPatch?.maxHp && [100, 150, 200].includes(settingsPatch.maxHp) ? settingsPatch.maxHp : 150,
      matchDurationSec:
        settingsPatch?.matchDurationSec && [120, 180, 300].includes(settingsPatch.matchDurationSec)
          ? settingsPatch.matchDurationSec
          : 180,
      teamMode: settingsPatch?.teamMode === 'teams' ? 'teams' : 'ffa',
      respawnSec: 4,
      killLimit: clamp(Number(settingsPatch?.killLimit) || 10, 3, 50),
    };

    const host = this.makePlayer({
      id: this.hostPlayerId,
      name: hostName,
      color: hostColor,
      signatureRgb,
      team: settings.teamMode === 'teams' ? 'alpha' : null,
      maxHp: settings.maxHp,
    });
    host.ready = true;

    this.room = {
      code: makeCode(),
      hostId: this.hostPlayerId,
      phase: 'lobby',
      settings,
      players: [host],
      startedAt: null,
      endsAt: null,
      winnerId: null,
      winnerTeam: null,
      dirty: false,
    };
  }

  getHostPlayerId() {
    return this.hostPlayerId;
  }

  start(): Promise<void> {
    return new Promise((resolve, reject) => {
      const tryStart = (attemptsLeft: number) => {
        const peer = new Peer(`${PEER_PREFIX}${this.room.code}`, {
          config: ICE_CONFIG,
        });
        this.peer = peer;

        peer.on('open', () => {
          this.tickTimer = window.setInterval(() => this.tick(), 100);
          this.onLocalMsg({
            type: 'welcome',
            playerId: this.hostPlayerId,
            room: this.serializeRoom(),
          });
          resolve();
        });

        peer.on('connection', (conn) => {
          const remotePlayerId = makeId('p');
          conn.on('open', () => {
            this.connections.set(remotePlayerId, conn);
          });
          conn.on('data', (raw) => {
            const msg = raw as ClientToServerMessage;
            this.handleMessage(remotePlayerId, msg);
          });
          conn.on('close', () => {
            this.connections.delete(remotePlayerId);
            this.removePlayer(remotePlayerId);
          });
          conn.on('error', () => {
            this.connections.delete(remotePlayerId);
            this.removePlayer(remotePlayerId);
          });
        });

        peer.on('error', (err) => {
          if (err.type === 'unavailable-id' && attemptsLeft > 0) {
            peer.destroy();
            this.room.code = makeCode();
            tryStart(attemptsLeft - 1);
          } else {
            reject(new Error(err.message || 'Unable to host WebRTC room'));
          }
        });
      };

      tryStart(5);
    });
  }

  private makePlayer({
    id,
    name,
    color,
    signatureRgb,
    team,
    maxHp,
    isBot = false,
  }: {
    id: string;
    name: string;
    color: PlayerColorKey;
    signatureRgb?: RgbColor;
    team: 'alpha' | 'bravo' | null;
    maxHp: number;
    isBot?: boolean;
  }): InternalP2PPlayer {
    const safeColor = PLAYER_PALETTE[color] ? color : 'cyan';
    const baseRgb = PLAYER_PALETTE[safeColor].rgb;
    return {
      id,
      name: (name || 'Striker').trim().slice(0, 18) || 'Striker',
      color: safeColor,
      signatureRgb: signatureRgb || { ...baseRgb },
      team,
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
      botNextActionAt: Date.now() + 2000,
      botShieldUntil: 0,
    };
  }

  private serializeRoom(): RoomState {
    return {
      code: this.room.code,
      hostId: this.room.hostId,
      phase: this.room.phase,
      settings: { ...this.room.settings },
      players: this.room.players.map((p) => ({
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
      startedAt: this.room.startedAt,
      endsAt: this.room.endsAt,
      winnerId: this.room.winnerId,
      winnerTeam: this.room.winnerTeam,
      serverTime: Date.now(),
    };
  }

  private sendTo(playerId: string, msg: ServerToClientMessage) {
    if (playerId === this.hostPlayerId) {
      this.onLocalMsg(msg);
      return;
    }
    const conn = this.connections.get(playerId);
    if (conn && conn.open) {
      conn.send(msg);
    }
  }

  private broadcast(msg: ServerToClientMessage) {
    this.onLocalMsg(msg);
    for (const conn of this.connections.values()) {
      if (conn.open) {
        conn.send(msg);
      }
    }
  }

  private removePlayer(playerId: string) {
    const before = this.room.players.length;
    this.room.players = this.room.players.filter((p) => p.id !== playerId);
    if (this.room.players.length !== before) {
      this.broadcast({ type: 'room_state', room: this.serializeRoom() });
    }
  }

  handleMessage(playerId: string, msg: ClientToServerMessage) {
    if (!msg || typeof msg !== 'object') return;
    switch (msg.type) {
      case 'join_room': {
        if (this.room.players.length >= 12) {
          this.sendTo(playerId, { type: 'error', message: 'Room is full (max 12 players).' });
          return;
        }
        const used = new Set(this.room.players.map((p) => p.color));
        const keys = Object.keys(PLAYER_PALETTE) as PlayerColorKey[];
        let color = PLAYER_PALETTE[msg.color] ? msg.color : 'cyan';
        if (used.has(color)) {
          color = keys.find((k) => !used.has(k)) || color;
        }
        let team: 'alpha' | 'bravo' | null = null;
        if (this.room.settings.teamMode === 'teams') {
          const a = this.room.players.filter((p) => p.team === 'alpha').length;
          const b = this.room.players.filter((p) => p.team === 'bravo').length;
          team = a <= b ? 'alpha' : 'bravo';
        }
        const p = this.makePlayer({
          id: playerId,
          name: msg.name,
          color,
          signatureRgb: msg.signatureRgb,
          team,
          maxHp: this.room.settings.maxHp,
        });
        if (this.room.phase === 'playing') p.ready = true;
        this.room.players.push(p);
        const snap = this.serializeRoom();
        this.sendTo(playerId, { type: 'welcome', playerId, room: snap });
        this.broadcast({ type: 'room_state', room: snap });
        break;
      }
      case 'update_player': {
        const p = this.room.players.find((pl) => pl.id === playerId);
        if (!p) return;
        if (msg.name?.trim()) p.name = msg.name.trim().slice(0, 18);
        if (msg.color && PLAYER_PALETTE[msg.color]) {
          p.color = msg.color;
          if (!msg.signatureRgb) p.signatureRgb = { ...PLAYER_PALETTE[msg.color].rgb };
        }
        if (msg.signatureRgb) p.signatureRgb = { ...msg.signatureRgb };
        if (this.room.settings.teamMode === 'teams' && (msg.team === 'alpha' || msg.team === 'bravo')) {
          p.team = msg.team;
        }
        this.broadcast({ type: 'room_state', room: this.serializeRoom() });
        break;
      }
      case 'update_settings': {
        if (playerId !== this.hostPlayerId || this.room.phase !== 'lobby') return;
        const s = msg.settings;
        if (s.maxHp && [100, 150, 200].includes(s.maxHp)) {
          this.room.settings.maxHp = s.maxHp;
          for (const p of this.room.players) {
            p.maxHp = s.maxHp;
            p.hp = s.maxHp;
          }
        }
        if (s.matchDurationSec && [120, 180, 300].includes(s.matchDurationSec)) {
          this.room.settings.matchDurationSec = s.matchDurationSec;
        }
        if (s.teamMode === 'ffa' || s.teamMode === 'teams') {
          this.room.settings.teamMode = s.teamMode;
          this.room.players.forEach((p, idx) => {
            p.team = s.teamMode === 'teams' ? (idx % 2 === 0 ? 'alpha' : 'bravo') : null;
          });
        }
        if (typeof s.killLimit === 'number') {
          this.room.settings.killLimit = clamp(Math.round(s.killLimit), 3, 50);
        }
        this.broadcast({ type: 'room_state', room: this.serializeRoom() });
        break;
      }
      case 'toggle_ready': {
        const p = this.room.players.find((pl) => pl.id === playerId);
        if (!p || this.room.phase !== 'lobby') return;
        p.ready = typeof msg.ready === 'boolean' ? msg.ready : !p.ready;
        this.broadcast({ type: 'room_state', room: this.serializeRoom() });
        break;
      }
      case 'add_bot': {
        if (playerId !== this.hostPlayerId || this.room.phase !== 'lobby') return;
        if (this.room.players.length >= 12) return;
        const used = new Set(this.room.players.map((p) => p.color));
        const keys = Object.keys(PLAYER_PALETTE) as PlayerColorKey[];
        const botColor = keys.find((k) => !used.has(k)) || 'crimson';
        const names = ['Holo-Vex', 'Holo-Nova', 'Holo-Kael', 'Holo-Zed'];
        const name = names[(this.botCounter++ - 1) % names.length];
        let team: 'alpha' | 'bravo' | null = null;
        if (this.room.settings.teamMode === 'teams') {
          const a = this.room.players.filter((p) => p.team === 'alpha').length;
          const b = this.room.players.filter((p) => p.team === 'bravo').length;
          team = a <= b ? 'alpha' : 'bravo';
        }
        this.room.players.push(
          this.makePlayer({
            id: makeId('bot'),
            name,
            color: botColor,
            team,
            maxHp: this.room.settings.maxHp,
            isBot: true,
          })
        );
        this.broadcast({ type: 'room_state', room: this.serializeRoom() });
        break;
      }
      case 'remove_bot': {
        if (playerId !== this.hostPlayerId || this.room.phase !== 'lobby') return;
        this.room.players = this.room.players.filter((p) => !(p.id === msg.botId && p.isBot));
        this.broadcast({ type: 'room_state', room: this.serializeRoom() });
        break;
      }
      case 'start_match': {
        if (playerId !== this.hostPlayerId) return;
        if (this.room.players.length < 2) {
          this.sendTo(playerId, {
            type: 'error',
            message: 'Need at least 2 players (or add a Holo-Bot) to start.',
          });
          return;
        }
        this.clearProjectiles();
        this.resetStats();
        const now = Date.now();
        this.room.phase = 'playing';
        this.room.startedAt = now;
        this.room.endsAt = now + this.room.settings.matchDurationSec * 1000;
        this.broadcast({ type: 'room_state', room: this.serializeRoom() });
        break;
      }
      case 'rematch': {
        if (playerId !== this.hostPlayerId) return;
        this.clearProjectiles();
        this.resetStats();
        this.room.phase = 'lobby';
        this.room.startedAt = null;
        this.room.endsAt = null;
        for (const p of this.room.players) {
          p.ready = p.id === this.hostPlayerId || p.isBot;
        }
        this.broadcast({ type: 'room_state', room: this.serializeRoom() });
        break;
      }
      case 'shield_state': {
        const p = this.room.players.find((pl) => pl.id === playerId);
        if (!p || this.room.phase !== 'playing' || !p.alive) return;
        const want = Boolean(msg.active) && p.shieldEnergy >= 8;
        if (p.shieldActive !== want) {
          p.shieldActive = want;
          this.broadcast({ type: 'room_state', room: this.serializeRoom() });
        }
        break;
      }
      case 'attack': {
        this.handleAttack(playerId, msg.weapon, msg.targetId, msg.isCrit, msg.charge);
        break;
      }
      case 'incoming_intercepted': {
        const t = this.pendingProjectiles.get(msg.projectileId);
        if (t !== undefined) {
          clearTimeout(t);
          this.pendingProjectiles.delete(msg.projectileId);
          const p = this.room.players.find((pl) => pl.id === playerId);
          if (p) {
            p.ultCharge = clamp(p.ultCharge + 14, 0, 100);
            p.score += 25;
            this.broadcast({ type: 'room_state', room: this.serializeRoom() });
          }
        }
        break;
      }
    }
  }

  private clearProjectiles() {
    for (const timer of this.pendingProjectiles.values()) {
      clearTimeout(timer);
    }
    this.pendingProjectiles.clear();
  }

  private resetStats() {
    const now = Date.now();
    for (const p of this.room.players) {
      p.maxHp = this.room.settings.maxHp;
      p.hp = this.room.settings.maxHp;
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
      p.botNextActionAt = now + 2000 + Math.random() * 1400;
      p.botShieldUntil = 0;
    }
    this.room.winnerId = null;
    this.room.winnerTeam = null;
  }

  private handleAttack(
    attackerId: string,
    weapon: WeaponKind,
    targetId?: string,
    isCrit?: boolean,
    charge?: number
  ) {
    const attacker = this.room.players.find((p) => p.id === attackerId);
    if (!attacker || this.room.phase !== 'playing' || !attacker.alive) return;
    const now = Date.now();

    if (weapon === 'blaster') {
      if (now - attacker.lastFireAt < 90) return;
      attacker.lastFireAt = now;
      attacker.shotsFired += 1;
      if (!targetId) {
        this.room.dirty = true;
        return;
      }
      const target = this.room.players.find((p) => p.id === targetId);
      if (!target || !target.alive || target.id === attacker.id) return;
      if (this.room.settings.teamMode === 'teams' && attacker.team && attacker.team === target.team) return;
      attacker.shotsHit += 1;
      this.applyHit(attacker, target, 'blaster', isCrit ? 30 : 18, Boolean(isCrit));
      return;
    }

    if (weapon === 'energy_ball') {
      if (now - attacker.lastEnergyAt < 900) return;
      attacker.lastEnergyAt = now;
      attacker.shotsFired += 1;
      const ch = clamp(Number(charge) || 0.65, 0.3, 1);
      const dmg = Math.round(38 + ch * 32);
      if (!targetId) {
        this.room.dirty = true;
        return;
      }
      const target = this.room.players.find((p) => p.id === targetId);
      if (!target || !target.alive || target.id === attacker.id) return;
      if (this.room.settings.teamMode === 'teams' && attacker.team && attacker.team === target.team) return;

      const projectileId = makeId('orb');
      const travelMs = target.isBot ? 650 : 950;
      const payload: IncomingProjectilePayload = {
        projectileId,
        attackerId: attacker.id,
        attackerName: attacker.name,
        targetId: target.id,
        color: attacker.color,
        damage: dmg,
        charge: ch,
        travelMs,
        issuedAt: now,
      };

      if (!target.isBot) {
        this.sendTo(target.id, { type: 'incoming_projectile', projectile: payload });
      }

      const timer = window.setTimeout(() => {
        this.pendingProjectiles.delete(projectileId);
        if (this.room.phase !== 'playing' || !target.alive) return;
        attacker.shotsHit += 1;
        attacker.energyHits += 1;
        this.applyHit(attacker, target, 'energy_ball', dmg, ch > 0.88);
      }, travelMs);
      this.pendingProjectiles.set(projectileId, timer);
      return;
    }

    if (weapon === 'shockwave') {
      if (attacker.ultCharge < 100) return;
      attacker.ultCharge = 0;
      this.broadcast({
        type: 'shockwave_pulse',
        attackerId: attacker.id,
        attackerName: attacker.name,
        color: attacker.color,
      });
      for (const t of this.room.players) {
        if (!t.alive || t.id === attacker.id) continue;
        if (this.room.settings.teamMode === 'teams' && attacker.team && attacker.team === t.team) continue;
        if (t.shieldActive) {
          t.shieldActive = false;
          t.shieldEnergy = Math.max(0, t.shieldEnergy - 55);
        }
        this.applyHit(attacker, t, 'shockwave', 36, false, true);
      }
      this.broadcast({ type: 'room_state', room: this.serializeRoom() });
    }
  }

  private applyHit(
    attacker: InternalP2PPlayer,
    target: InternalP2PPlayer,
    weapon: WeaponKind,
    rawDmg: number,
    isCrit: boolean,
    bypassShield = false
  ) {
    let blocked = false;
    let finalDmg = rawDmg;

    if (!bypassShield && target.shieldActive && target.shieldEnergy > 0) {
      if (weapon === 'blaster') {
        blocked = true;
        finalDmg = 0;
        target.shieldEnergy = Math.max(0, target.shieldEnergy - (isCrit ? 20 : 14));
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
          target.shieldEnergy = 0;
          target.shieldActive = false;
          finalDmg = Math.round(rawDmg * 0.65);
          target.damageBlocked += rawDmg - finalDmg;
        }
      }
      if (target.shieldEnergy <= 0) target.shieldActive = false;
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
      target.respawnAt = Date.now() + this.room.settings.respawnSec * 1000;
      attacker.kills += 1;
      attacker.score += 100;
      attacker.ultCharge = clamp(attacker.ultCharge + 22, 0, 100);

      this.broadcast({
        type: 'kill_feed',
        item: {
          id: makeId('kf'),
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

    const evt: HitEventPayload = {
      id: makeId('hit'),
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
    };
    this.broadcast({ type: 'hit_event', event: evt });
    this.checkMatchEnd();
    this.broadcast({ type: 'room_state', room: this.serializeRoom() });
  }

  private checkMatchEnd() {
    if (this.room.phase !== 'playing') return;
    const now = Date.now();
    const limit = this.room.settings.killLimit;

    if (this.room.settings.teamMode === 'teams') {
      const a = this.room.players.filter((p) => p.team === 'alpha').reduce((acc, p) => acc + p.kills, 0);
      const b = this.room.players.filter((p) => p.team === 'bravo').reduce((acc, p) => acc + p.kills, 0);
      if (a >= limit || b >= limit || (this.room.endsAt && now >= this.room.endsAt)) {
        this.room.phase = 'ended';
        this.room.winnerTeam = a === b ? null : a > b ? 'alpha' : 'bravo';
        const top = [...this.room.players].sort((x, y) => y.score - x.score)[0];
        this.room.winnerId = top ? top.id : null;
        this.clearProjectiles();
      }
      return;
    }

    const top = [...this.room.players].sort((x, y) => y.kills - x.kills || y.score - x.score)[0];
    if ((top && top.kills >= limit) || (this.room.endsAt && now >= this.room.endsAt)) {
      this.room.phase = 'ended';
      this.room.winnerId = top ? top.id : null;
      this.clearProjectiles();
    }
  }

  private tick() {
    if (this.room.phase !== 'playing') return;
    const now = Date.now();
    let changed = this.room.dirty;
    this.room.dirty = false;

    for (const p of this.room.players) {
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
          p.shieldEnergy = Math.max(0, p.shieldEnergy - 2.3);
          if (p.shieldEnergy <= 0) p.shieldActive = false;
          changed = true;
        } else if (p.shieldEnergy < p.maxShieldEnergy) {
          p.shieldEnergy = Math.min(p.maxShieldEnergy, p.shieldEnergy + 1.5);
          changed = true;
        }
      }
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
          const enemies = this.room.players.filter(
            (o) => o.id !== p.id && o.alive && (this.room.settings.teamMode !== 'teams' || o.team !== p.team)
          );
          if (enemies.length > 0) {
            const target = enemies[Math.floor(Math.random() * enemies.length)];
            const roll = Math.random();
            if (roll < 0.28 && p.shieldEnergy > 45) {
              p.botShieldUntil = now + 2200;
              p.shieldActive = true;
              changed = true;
            } else if (roll < 0.62) {
              this.handleAttack(p.id, 'energy_ball', target.id, false, 0.65);
            } else {
              this.handleAttack(p.id, 'blaster', target.id, false);
            }
          }
        }
      }
    }

    if (this.room.endsAt && now >= this.room.endsAt) {
      this.checkMatchEnd();
      changed = true;
    }

    if (changed) {
      this.broadcast({ type: 'room_state', room: this.serializeRoom() });
    }
  }

  destroy() {
    if (this.tickTimer !== null) {
      clearInterval(this.tickTimer);
      this.tickTimer = null;
    }
    this.clearProjectiles();
    for (const conn of this.connections.values()) {
      conn.close();
    }
    this.connections.clear();
    this.peer?.destroy();
    this.peer = null;
  }
}

export class P2PRoomClient {
  private peer: Peer | null = null;
  private conn: DataConnection | null = null;

  connectAndJoin(
    code: string,
    payload: ClientToServerMessage,
    onMsg: (msg: ServerToClientMessage) => void
  ): Promise<void> {
    return new Promise((resolve, reject) => {
      const peer = new Peer({ config: ICE_CONFIG });
      this.peer = peer;
      let settled = false;

      const timeout = window.setTimeout(() => {
        if (!settled) {
          settled = true;
          reject(new Error(`Room "${code}" not reachable. Make sure the Host's tab is open.`));
          this.destroy();
        }
      }, 9000);

      peer.on('open', () => {
        const conn = peer.connect(`${PEER_PREFIX}${code.trim().toUpperCase()}`, {
          reliable: true,
        });
        this.conn = conn;

        conn.on('open', () => {
          clearTimeout(timeout);
          if (!settled) {
            settled = true;
            conn.send(payload);
            resolve();
          }
        });

        conn.on('data', (raw) => {
          onMsg(raw as ServerToClientMessage);
        });

        conn.on('close', () => {
          onMsg({ type: 'error', message: 'Host disconnected from room.' });
        });

        conn.on('error', (err) => {
          clearTimeout(timeout);
          if (!settled) {
            settled = true;
            reject(new Error(err.message || `Could not join room "${code}"`));
          }
        });
      });

      peer.on('error', (err) => {
        clearTimeout(timeout);
        if (!settled) {
          settled = true;
          reject(new Error(err.message || `Room "${code}" not found.`));
        }
      });
    });
  }

  send(msg: ClientToServerMessage) {
    if (this.conn && this.conn.open) {
      this.conn.send(msg);
    }
  }

  destroy() {
    this.conn?.close();
    this.conn = null;
    this.peer?.destroy();
    this.peer = null;
  }
}
