export type WeaponId =
  | 'rail_carbine'
  | 'pulse_shotgun'
  | 'vortex_smg'
  | 'omega_lance'
  | 'solar_nova';

export type Rarity = 'common' | 'rare' | 'epic' | 'legendary' | 'mythic';

export type SkinId =
  | 'obsidian'
  | 'arctic_chrome'
  | 'cyber_jade'
  | 'crimson_viper'
  | 'solar_apex'
  | 'quantum_prism';

export interface RarityMeta {
  id: Rarity;
  label: string;
  hex: string;
  glow: string;
  bg: string;
  order: number;
  dupShards: number;
}

export const RARITY_META: Record<Rarity, RarityMeta> = {
  common: {
    id: 'common',
    label: 'COMMON',
    hex: '#94a3b8',
    glow: 'rgba(148, 163, 184, 0.35)',
    bg: 'rgba(148, 163, 184, 0.14)',
    order: 1,
    dupShards: 15,
  },
  rare: {
    id: 'rare',
    label: 'RARE',
    hex: '#00f0ff',
    glow: 'rgba(0, 240, 255, 0.45)',
    bg: 'rgba(0, 240, 255, 0.14)',
    order: 2,
    dupShards: 30,
  },
  epic: {
    id: 'epic',
    label: 'EPIC',
    hex: '#19ff8c',
    glow: 'rgba(25, 255, 140, 0.5)',
    bg: 'rgba(25, 255, 140, 0.14)',
    order: 3,
    dupShards: 60,
  },
  legendary: {
    id: 'legendary',
    label: 'LEGENDARY',
    hex: '#ffb800',
    glow: 'rgba(255, 184, 0, 0.58)',
    bg: 'rgba(255, 184, 0, 0.15)',
    order: 4,
    dupShards: 120,
  },
  mythic: {
    id: 'mythic',
    label: 'MYTHIC',
    hex: '#ff2e63',
    glow: 'rgba(255, 46, 99, 0.65)',
    bg: 'rgba(255, 46, 99, 0.18)',
    order: 5,
    dupShards: 220,
  },
};

export interface WeaponSpec {
  id: WeaponId;
  slot: number; // 1..5 exact HUD dock order
  code: string;
  name: string;
  shortName: string;
  role: string;
  baseRarity: Rarity;
  damage: number; // per pellet or hit
  pellets: number;
  spreadRad: number;
  fireIntervalMs: number;
  heatPerShot: number;
  coolRate: number;
  overheatCoolRate: number;
  critMult: number;
  shieldMult: number;
  splashRadius: number;
  isProjectile: boolean;
  projectileSpeed: number;
  recoilZ: number;
  recoilPitch: number;
  recoilRoll: number;
  screenShake: number;
  tracerColor: string;
  tracerRadius: number;
  beamLife: number;
  pvpWeaponKind: 'blaster' | 'energy_ball';
  reticleStyle: 'cross' | 'scatter' | 'diamond' | 'sniper' | 'nova';
  statBars: { dmg: number; rof: number; range: number; blast: number };
}

export const WEAPON_ORDER: WeaponId[] = [
  'rail_carbine',
  'pulse_shotgun',
  'vortex_smg',
  'omega_lance',
  'solar_nova',
];

export const WEAPON_CATALOG: Record<WeaponId, WeaponSpec> = {
  rail_carbine: {
    id: 'rail_carbine',
    slot: 1,
    code: 'VX-9',
    name: 'VX-9 RAIL-CARBINE',
    shortName: 'RAIL',
    role: 'Balanced Precision Pulse Rifle',
    baseRarity: 'rare',
    damage: 24,
    pellets: 1,
    spreadRad: 0.004,
    fireIntervalMs: 130,
    heatPerShot: 0.11,
    coolRate: 0.34,
    overheatCoolRate: 0.48,
    critMult: 1.65,
    shieldMult: 1.0,
    splashRadius: 0,
    isProjectile: false,
    projectileSpeed: 0,
    recoilZ: 0.075,
    recoilPitch: 0.068,
    recoilRoll: 0.018,
    screenShake: 0.012,
    tracerColor: '#00f0ff',
    tracerRadius: 0.015,
    beamLife: 0.12,
    pvpWeaponKind: 'blaster',
    reticleStyle: 'cross',
    statBars: { dmg: 60, rof: 72, range: 82, blast: 15 },
  },
  pulse_shotgun: {
    id: 'pulse_shotgun',
    slot: 2,
    code: 'K-44',
    name: 'K-44 PULSE SHOTGUN',
    shortName: 'SHOTGUN',
    role: '6-Pellet Breacher • Heavy Shield Shred',
    baseRarity: 'rare',
    damage: 14,
    pellets: 6,
    spreadRad: 0.062,
    fireIntervalMs: 420,
    heatPerShot: 0.24,
    coolRate: 0.36,
    overheatCoolRate: 0.5,
    critMult: 1.45,
    shieldMult: 1.4,
    splashRadius: 0,
    isProjectile: false,
    projectileSpeed: 0,
    recoilZ: 0.14,
    recoilPitch: 0.15,
    recoilRoll: 0.045,
    screenShake: 0.036,
    tracerColor: '#ff7b29',
    tracerRadius: 0.012,
    beamLife: 0.11,
    pvpWeaponKind: 'blaster',
    reticleStyle: 'scatter',
    statBars: { dmg: 88, rof: 38, range: 45, blast: 52 },
  },
  vortex_smg: {
    id: 'vortex_smg',
    slot: 3,
    code: 'Z-7',
    name: 'Z-7 VORTEX SMG',
    shortName: 'SMG',
    role: 'Twin-Drum High-ROF Shredder',
    baseRarity: 'epic',
    damage: 15,
    pellets: 1,
    spreadRad: 0.019,
    fireIntervalMs: 70,
    heatPerShot: 0.055,
    coolRate: 0.38,
    overheatCoolRate: 0.52,
    critMult: 1.5,
    shieldMult: 1.05,
    splashRadius: 0,
    isProjectile: false,
    projectileSpeed: 0,
    recoilZ: 0.052,
    recoilPitch: 0.044,
    recoilRoll: 0.024,
    screenShake: 0.008,
    tracerColor: '#19ff8c',
    tracerRadius: 0.011,
    beamLife: 0.085,
    pvpWeaponKind: 'blaster',
    reticleStyle: 'diamond',
    statBars: { dmg: 54, rof: 98, range: 64, blast: 12 },
  },
  omega_lance: {
    id: 'omega_lance',
    slot: 4,
    code: 'OM-1',
    name: 'OMEGA LANCE SNIPER',
    shortName: 'LANCE',
    role: 'Hyper-Beam Rail • 2.4x Weakpoint Crit',
    baseRarity: 'legendary',
    damage: 88,
    pellets: 1,
    spreadRad: 0.0,
    fireIntervalMs: 620,
    heatPerShot: 0.32,
    coolRate: 0.36,
    overheatCoolRate: 0.5,
    critMult: 2.4,
    shieldMult: 1.35,
    splashRadius: 0,
    isProjectile: false,
    projectileSpeed: 0,
    recoilZ: 0.165,
    recoilPitch: 0.175,
    recoilRoll: 0.028,
    screenShake: 0.048,
    tracerColor: '#ffb800',
    tracerRadius: 0.026,
    beamLife: 0.24,
    pvpWeaponKind: 'blaster',
    reticleStyle: 'sniper',
    statBars: { dmg: 98, rof: 26, range: 100, blast: 28 },
  },
  solar_nova: {
    id: 'solar_nova',
    slot: 5,
    code: 'SN-X',
    name: 'SOLAR NOVA CANNON',
    shortName: 'NOVA',
    role: 'Explosive Plasma Mortar • Wide AOE',
    baseRarity: 'mythic',
    damage: 76,
    pellets: 1,
    spreadRad: 0.008,
    fireIntervalMs: 560,
    heatPerShot: 0.28,
    coolRate: 0.34,
    overheatCoolRate: 0.48,
    critMult: 1.6,
    shieldMult: 1.6,
    splashRadius: 3.1,
    isProjectile: true,
    projectileSpeed: 21,
    recoilZ: 0.18,
    recoilPitch: 0.145,
    recoilRoll: 0.04,
    screenShake: 0.055,
    tracerColor: '#ff2e63',
    tracerRadius: 0.2,
    beamLife: 0.2,
    pvpWeaponKind: 'energy_ball',
    reticleStyle: 'nova',
    statBars: { dmg: 92, rof: 32, range: 76, blast: 100 },
  },
};

export interface SkinSpec {
  id: SkinId;
  name: string;
  rarity: Rarity;
  bodyHex: string;
  trimHex: string;
  accentHex: string;
  metalness: number;
  roughness: number;
  emissiveMult: number;
  bonusDmgPct: number;
}

export const SKIN_ORDER: SkinId[] = [
  'obsidian',
  'arctic_chrome',
  'cyber_jade',
  'crimson_viper',
  'solar_apex',
  'quantum_prism',
];

export const SKIN_CATALOG: Record<SkinId, SkinSpec> = {
  obsidian: {
    id: 'obsidian',
    name: 'OBSIDIAN CARBON',
    rarity: 'common',
    bodyHex: '#1f2630',
    trimHex: '#4b5869',
    accentHex: '#00f0ff',
    metalness: 0.86,
    roughness: 0.3,
    emissiveMult: 1.0,
    bonusDmgPct: 0,
  },
  arctic_chrome: {
    id: 'arctic_chrome',
    name: 'ARCTIC CHROME',
    rarity: 'rare',
    bodyHex: '#b9c6d4',
    trimHex: '#506478',
    accentHex: '#00d9ff',
    metalness: 0.94,
    roughness: 0.18,
    emissiveMult: 1.2,
    bonusDmgPct: 5,
  },
  cyber_jade: {
    id: 'cyber_jade',
    name: 'CYBER JADE',
    rarity: 'epic',
    bodyHex: '#122922',
    trimHex: '#2e6b58',
    accentHex: '#19ff8c',
    metalness: 0.88,
    roughness: 0.24,
    emissiveMult: 1.45,
    bonusDmgPct: 10,
  },
  crimson_viper: {
    id: 'crimson_viper',
    name: 'CRIMSON VIPER',
    rarity: 'epic',
    bodyHex: '#2a1219',
    trimHex: '#7a2238',
    accentHex: '#ff2e63',
    metalness: 0.85,
    roughness: 0.22,
    emissiveMult: 1.5,
    bonusDmgPct: 12,
  },
  solar_apex: {
    id: 'solar_apex',
    name: 'SOLAR APEX GOLD',
    rarity: 'legendary',
    bodyHex: '#2d2312',
    trimHex: '#d4a02c',
    accentHex: '#ffb800',
    metalness: 0.96,
    roughness: 0.16,
    emissiveMult: 1.75,
    bonusDmgPct: 18,
  },
  quantum_prism: {
    id: 'quantum_prism',
    name: 'QUANTUM PRISM',
    rarity: 'mythic',
    bodyHex: '#171d29',
    trimHex: '#e2f4ff',
    accentHex: '#ff4d6d',
    metalness: 0.98,
    roughness: 0.12,
    emissiveMult: 2.0,
    bonusDmgPct: 25,
  },
};

export interface GachaReward {
  uid: string;
  kind: 'weapon' | 'skin' | 'credits';
  itemId: string;
  name: string;
  rarity: Rarity;
  isNew: boolean;
  shardsGained: number;
  creditsGained: number;
}

export interface GachaProfile {
  credits: number;
  shards: number;
  unlockedWeapons: WeaponId[];
  weaponLevels: Record<WeaponId, number>;
  unlockedSkins: SkinId[];
  equippedWeapon: WeaponId;
  equippedSkins: Record<WeaponId, SkinId>;
  totalPulls: number;
  pullsSinceEpic: number;
  pullsSinceLegendary: number;
  history: GachaReward[];
}

export const GACHA_COST_1X = 100;
export const GACHA_COST_5X = 450;
export const GACHA_COST_10X = 850;
export const PITY_EPIC = 10;
export const PITY_LEGENDARY = 30;
const STORAGE_KEY = 'aether_gacha_profile_v1';

export function getUpgradeCost(currentLevel: number): number {
  return currentLevel * 45;
}

export function createDefaultGachaProfile(): GachaProfile {
  return {
    credits: 1500,
    shards: 40,
    unlockedWeapons: ['rail_carbine', 'pulse_shotgun'],
    weaponLevels: {
      rail_carbine: 1,
      pulse_shotgun: 1,
      vortex_smg: 1,
      omega_lance: 1,
      solar_nova: 1,
    },
    unlockedSkins: ['obsidian', 'arctic_chrome'],
    equippedWeapon: 'rail_carbine',
    equippedSkins: {
      rail_carbine: 'obsidian',
      pulse_shotgun: 'obsidian',
      vortex_smg: 'cyber_jade',
      omega_lance: 'solar_apex',
      solar_nova: 'quantum_prism',
    },
    totalPulls: 0,
    pullsSinceEpic: 0,
    pullsSinceLegendary: 0,
    history: [],
  };
}

export function loadGachaProfile(): GachaProfile {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return createDefaultGachaProfile();
    const parsed = JSON.parse(raw) as Partial<GachaProfile>;
    const base = createDefaultGachaProfile();
    return {
      ...base,
      ...parsed,
      weaponLevels: { ...base.weaponLevels, ...(parsed.weaponLevels || {}) },
      equippedSkins: { ...base.equippedSkins, ...(parsed.equippedSkins || {}) },
      unlockedWeapons:
        Array.isArray(parsed.unlockedWeapons) && parsed.unlockedWeapons.length > 0
          ? (parsed.unlockedWeapons.filter((w) => w in WEAPON_CATALOG) as WeaponId[])
          : base.unlockedWeapons,
      unlockedSkins:
        Array.isArray(parsed.unlockedSkins) && parsed.unlockedSkins.length > 0
          ? (parsed.unlockedSkins.filter((s) => s in SKIN_CATALOG) as SkinId[])
          : base.unlockedSkins,
      history: Array.isArray(parsed.history) ? parsed.history.slice(0, 24) : [],
    };
  } catch {
    return createDefaultGachaProfile();
  }
}

export function saveGachaProfile(profile: GachaProfile) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(profile));
  } catch {
    // ignore storage quota issues
  }
}

export function computeEffectiveDamage(
  weaponId: WeaponId,
  level: number,
  skinId: SkinId
): number {
  const spec = WEAPON_CATALOG[weaponId];
  const skin = SKIN_CATALOG[skinId] || SKIN_CATALOG.obsidian;
  const lvMult = 1 + (Math.max(1, Math.min(5, level)) - 1) * 0.12;
  const skinMult = 1 + skin.bonusDmgPct / 100;
  return Math.round(spec.damage * lvMult * skinMult);
}

export function computeEffectiveCoolRate(weaponId: WeaponId, level: number): number {
  const spec = WEAPON_CATALOG[weaponId];
  return spec.coolRate * (1 + (Math.max(1, Math.min(5, level)) - 1) * 0.08);
}

function rollRarity(sinceEpic: number, sinceLeg: number): Rarity {
  if (sinceLeg >= PITY_LEGENDARY - 1) {
    return Math.random() < 0.3 ? 'mythic' : 'legendary';
  }
  if (sinceEpic >= PITY_EPIC - 1) {
    const r = Math.random();
    if (r < 0.08) return 'mythic';
    if (r < 0.32) return 'legendary';
    return 'epic';
  }
  const roll = Math.random() * 100;
  if (roll < 3.5) return 'mythic';
  if (roll < 14) return 'legendary';
  if (roll < 36) return 'epic';
  if (roll < 72) return 'rare';
  return 'common';
}

export function performGachaPulls(
  profile: GachaProfile,
  count: 1 | 5 | 10
): { nextProfile: GachaProfile; rewards: GachaReward[] } | null {
  const cost =
    count === 10 ? GACHA_COST_10X : count === 5 ? GACHA_COST_5X : GACHA_COST_1X;
  if (profile.credits < cost) return null;

  const next: GachaProfile = {
    ...profile,
    credits: profile.credits - cost,
    unlockedWeapons: [...profile.unlockedWeapons],
    weaponLevels: { ...profile.weaponLevels },
    unlockedSkins: [...profile.unlockedSkins],
    equippedSkins: { ...profile.equippedSkins },
    history: [...profile.history],
  };

  const rewards: GachaReward[] = [];

  for (let i = 0; i < count; i++) {
    const rarity = rollRarity(next.pullsSinceEpic, next.pullsSinceLegendary);
    next.totalPulls += 1;

    if (rarity === 'mythic' || rarity === 'legendary') {
      next.pullsSinceLegendary = 0;
      next.pullsSinceEpic = 0;
    } else if (rarity === 'epic') {
      next.pullsSinceEpic = 0;
      next.pullsSinceLegendary += 1;
    } else {
      next.pullsSinceEpic += 1;
      next.pullsSinceLegendary += 1;
    }

    let reward: GachaReward;

    if (rarity === 'mythic') {
      const pickWeapon = !next.unlockedWeapons.includes('solar_nova') || Math.random() < 0.6;
      if (pickWeapon) {
        const isNew = !next.unlockedWeapons.includes('solar_nova');
        if (isNew) {
          next.unlockedWeapons.push('solar_nova');
          next.equippedSkins.solar_nova = 'quantum_prism';
        }
        const shards = isNew ? 0 : RARITY_META.mythic.dupShards;
        next.shards += shards;
        reward = {
          uid: `pull-${Date.now()}-${i}-${Math.random()}`,
          kind: 'weapon',
          itemId: 'solar_nova',
          name: WEAPON_CATALOG.solar_nova.name,
          rarity: 'mythic',
          isNew,
          shardsGained: shards,
          creditsGained: 0,
        };
      } else {
        const isNew = !next.unlockedSkins.includes('quantum_prism');
        if (isNew) next.unlockedSkins.push('quantum_prism');
        const shards = isNew ? 0 : RARITY_META.mythic.dupShards;
        next.shards += shards;
        reward = {
          uid: `pull-${Date.now()}-${i}-${Math.random()}`,
          kind: 'skin',
          itemId: 'quantum_prism',
          name: `${SKIN_CATALOG.quantum_prism.name} FINISH`,
          rarity: 'mythic',
          isNew,
          shardsGained: shards,
          creditsGained: 0,
        };
      }
    } else if (rarity === 'legendary') {
      const pickWeapon = !next.unlockedWeapons.includes('omega_lance') || Math.random() < 0.58;
      if (pickWeapon) {
        const isNew = !next.unlockedWeapons.includes('omega_lance');
        if (isNew) next.unlockedWeapons.push('omega_lance');
        const shards = isNew ? 0 : RARITY_META.legendary.dupShards;
        next.shards += shards;
        reward = {
          uid: `pull-${Date.now()}-${i}-${Math.random()}`,
          kind: 'weapon',
          itemId: 'omega_lance',
          name: WEAPON_CATALOG.omega_lance.name,
          rarity: 'legendary',
          isNew,
          shardsGained: shards,
          creditsGained: 0,
        };
      } else {
        const isNew = !next.unlockedSkins.includes('solar_apex');
        if (isNew) next.unlockedSkins.push('solar_apex');
        const shards = isNew ? 0 : RARITY_META.legendary.dupShards;
        next.shards += shards;
        reward = {
          uid: `pull-${Date.now()}-${i}-${Math.random()}`,
          kind: 'skin',
          itemId: 'solar_apex',
          name: `${SKIN_CATALOG.solar_apex.name} FINISH`,
          rarity: 'legendary',
          isNew,
          shardsGained: shards,
          creditsGained: 0,
        };
      }
    } else if (rarity === 'epic') {
      const lockedEpicSkins: SkinId[] = (['cyber_jade', 'crimson_viper'] as SkinId[]).filter(
        (s) => !next.unlockedSkins.includes(s)
      );
      if (!next.unlockedWeapons.includes('vortex_smg') || Math.random() < 0.5) {
        const isNew = !next.unlockedWeapons.includes('vortex_smg');
        if (isNew) next.unlockedWeapons.push('vortex_smg');
        const shards = isNew ? 0 : RARITY_META.epic.dupShards;
        next.shards += shards;
        reward = {
          uid: `pull-${Date.now()}-${i}-${Math.random()}`,
          kind: 'weapon',
          itemId: 'vortex_smg',
          name: WEAPON_CATALOG.vortex_smg.name,
          rarity: 'epic',
          isNew,
          shardsGained: shards,
          creditsGained: 0,
        };
      } else {
        const chosenSkin: SkinId =
          lockedEpicSkins.length > 0
            ? lockedEpicSkins[Math.floor(Math.random() * lockedEpicSkins.length)]
            : Math.random() < 0.5
              ? 'cyber_jade'
              : 'crimson_viper';
        const isNew = !next.unlockedSkins.includes(chosenSkin);
        if (isNew) next.unlockedSkins.push(chosenSkin);
        const shards = isNew ? 0 : RARITY_META.epic.dupShards;
        next.shards += shards;
        reward = {
          uid: `pull-${Date.now()}-${i}-${Math.random()}`,
          kind: 'skin',
          itemId: chosenSkin,
          name: `${SKIN_CATALOG[chosenSkin].name} FINISH`,
          rarity: 'epic',
          isNew,
          shardsGained: shards,
          creditsGained: 0,
        };
      }
    } else if (rarity === 'rare') {
      if (Math.random() < 0.45) {
        const targetW: WeaponId = Math.random() < 0.5 ? 'rail_carbine' : 'pulse_shotgun';
        const isNew = !next.unlockedWeapons.includes(targetW);
        if (isNew) next.unlockedWeapons.push(targetW);
        const shards = isNew ? 0 : RARITY_META.rare.dupShards;
        next.shards += shards;
        reward = {
          uid: `pull-${Date.now()}-${i}-${Math.random()}`,
          kind: 'weapon',
          itemId: targetW,
          name: WEAPON_CATALOG[targetW].name,
          rarity: 'rare',
          isNew,
          shardsGained: shards,
          creditsGained: 0,
        };
      } else {
        const isNew = !next.unlockedSkins.includes('arctic_chrome');
        if (isNew) next.unlockedSkins.push('arctic_chrome');
        const shards = isNew ? 0 : RARITY_META.rare.dupShards;
        next.shards += shards;
        reward = {
          uid: `pull-${Date.now()}-${i}-${Math.random()}`,
          kind: 'skin',
          itemId: 'arctic_chrome',
          name: `${SKIN_CATALOG.arctic_chrome.name} FINISH`,
          rarity: 'rare',
          isNew,
          shardsGained: shards,
          creditsGained: 0,
        };
      }
    } else {
      // Common: tactical shard/credit supply cache
      const bonusCr = Math.random() < 0.5 ? 45 : 65;
      const bonusShards = 15;
      next.credits += bonusCr;
      next.shards += bonusShards;
      reward = {
        uid: `pull-${Date.now()}-${i}-${Math.random()}`,
        kind: 'credits',
        itemId: 'supply_cache',
        name: `+${bonusCr} CR / +${bonusShards} SHARDS`,
        rarity: 'common',
        isNew: false,
        shardsGained: bonusShards,
        creditsGained: bonusCr,
      };
    }

    rewards.push(reward);
  }

  next.history = [...rewards.slice().reverse(), ...next.history].slice(0, 24);
  saveGachaProfile(next);
  return { nextProfile: next, rewards };
}

export function upgradeWeaponLevel(
  profile: GachaProfile,
  weaponId: WeaponId
): GachaProfile | null {
  if (!profile.unlockedWeapons.includes(weaponId)) return null;
  const curLv = profile.weaponLevels[weaponId] || 1;
  if (curLv >= 5) return null;
  const cost = getUpgradeCost(curLv);
  if (profile.shards < cost) return null;
  const next: GachaProfile = {
    ...profile,
    shards: profile.shards - cost,
    weaponLevels: {
      ...profile.weaponLevels,
      [weaponId]: curLv + 1,
    },
  };
  saveGachaProfile(next);
  return next;
}
