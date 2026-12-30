export type PlayerColorKey =
  | 'cyan'
  | 'crimson'
  | 'emerald'
  | 'amber'
  | 'violet'
  | 'magenta';

export interface RgbColor {
  r: number;
  g: number;
  b: number;
}

export const PLAYER_PALETTE: Record<
  PlayerColorKey,
  { label: string; hex: string; glow: string; rgb: RgbColor }
> = {
  cyan: {
    label: 'Cyber Cyan',
    hex: '#00f0ff',
    glow: 'rgba(0, 240, 255, 0.55)',
    rgb: { r: 0, g: 240, b: 255 },
  },
  crimson: {
    label: 'Crimson Fury',
    hex: '#ff2e63',
    glow: 'rgba(255, 46, 99, 0.55)',
    rgb: { r: 255, g: 46, b: 99 },
  },
  emerald: {
    label: 'Plasma Lime',
    hex: '#19ff8c',
    glow: 'rgba(25, 255, 140, 0.55)',
    rgb: { r: 25, g: 255, b: 140 },
  },
  amber: {
    label: 'Solar Gold',
    hex: '#ffb800',
    glow: 'rgba(255, 184, 0, 0.55)',
    rgb: { r: 255, g: 184, b: 0 },
  },
  violet: {
    label: 'Void Violet',
    hex: '#a855f7',
    glow: 'rgba(168, 85, 247, 0.55)',
    rgb: { r: 168, g: 85, b: 247 },
  },
  magenta: {
    label: 'Neon Pulse',
    hex: '#ff4ecd',
    glow: 'rgba(255, 78, 205, 0.55)',
    rgb: { r: 255, g: 78, b: 205 },
  },
};

export type TeamId = 'alpha' | 'bravo' | null;
export type MatchPhase = 'lobby' | 'playing' | 'ended';
export type WeaponKind = 'blaster' | 'energy_ball' | 'shockwave';

export interface RoomSettings {
  maxHp: 100 | 150 | 200;
  matchDurationSec: 120 | 180 | 300;
  teamMode: 'ffa' | 'teams';
  respawnSec: number;
  killLimit: number;
}

export interface PlayerState {
  id: string;
  name: string;
  color: PlayerColorKey;
  signatureRgb: RgbColor;
  team: TeamId;
  hp: number;
  maxHp: number;
  shieldEnergy: number;
  maxShieldEnergy: number;
  shieldActive: boolean;
  ultCharge: number;
  kills: number;
  deaths: number;
  score: number;
  damageDealt: number;
  damageBlocked: number;
  shotsFired: number;
  shotsHit: number;
  energyHits: number;
  alive: boolean;
  respawnAt: number | null;
  isBot: boolean;
  ready: boolean;
  connected: boolean;
}

export interface RoomState {
  code: string;
  hostId: string;
  phase: MatchPhase;
  settings: RoomSettings;
  players: PlayerState[];
  startedAt: number | null;
  endsAt: number | null;
  winnerId: string | null;
  winnerTeam: TeamId;
  serverTime: number;
}

export interface HitEventPayload {
  id: string;
  attackerId: string;
  attackerName: string;
  targetId: string;
  targetName: string;
  weapon: WeaponKind;
  damage: number;
  blocked: boolean;
  isCrit: boolean;
  remainingHp: number;
  eliminated: boolean;
  timestamp: number;
}

export interface IncomingProjectilePayload {
  projectileId: string;
  attackerId: string;
  attackerName: string;
  targetId: string;
  color: PlayerColorKey;
  damage: number;
  charge: number;
  travelMs: number;
  issuedAt: number;
}

export interface KillFeedItem {
  id: string;
  attackerId: string;
  attackerName: string;
  attackerColor: PlayerColorKey;
  targetId: string;
  targetName: string;
  targetColor: PlayerColorKey;
  weapon: WeaponKind;
  timestamp: number;
}

export type ClientToServerMessage =
  | {
      type: 'create_room';
      name: string;
      color: PlayerColorKey;
      signatureRgb?: RgbColor;
      settings?: Partial<RoomSettings>;
    }
  | {
      type: 'join_room';
      code: string;
      name: string;
      color: PlayerColorKey;
      signatureRgb?: RgbColor;
    }
  | { type: 'leave_room' }
  | {
      type: 'update_player';
      name?: string;
      color?: PlayerColorKey;
      signatureRgb?: RgbColor;
      team?: TeamId;
    }
  | { type: 'update_settings'; settings: Partial<RoomSettings> }
  | { type: 'toggle_ready'; ready?: boolean }
  | { type: 'add_bot' }
  | { type: 'remove_bot'; botId: string }
  | { type: 'start_match' }
  | { type: 'rematch' }
  | { type: 'shield_state'; active: boolean }
  | {
      type: 'attack';
      weapon: WeaponKind;
      targetId?: string;
      isCrit?: boolean;
      charge?: number;
    }
  | { type: 'incoming_intercepted'; projectileId: string };

export type ServerToClientMessage =
  | { type: 'welcome'; playerId: string; room: RoomState }
  | { type: 'room_state'; room: RoomState }
  | { type: 'hit_event'; event: HitEventPayload }
  | { type: 'incoming_projectile'; projectile: IncomingProjectilePayload }
  | { type: 'kill_feed'; item: KillFeedItem }
  | { type: 'shockwave_pulse'; attackerId: string; attackerName: string; color: PlayerColorKey }
  | { type: 'error'; message: string };
