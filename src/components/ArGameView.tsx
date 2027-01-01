import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Camera,
  Coins,
  Compass,
  Crosshair,
  Download,
  Flame,
  Lock,
  LogOut,
  PackageOpen,
  Radar,
  Radio,
  Shield,
  Sparkles,
  Volume2,
  VolumeX,
  Zap,
} from 'lucide-react';
import {
  PLAYER_PALETTE,
  type HitEventPayload,
  type IncomingProjectilePayload,
  type KillFeedItem,
  type PlayerColorKey,
  type RoomState,
  type WeaponKind,
} from '../../shared/protocol';
import { soundEngine } from '../audio/soundEngine';
import {
  ArThreeEngine,
  type ProjectedEntityHud,
  type RadarIncomingBlip,
} from '../engine/arThreeEngine';
import { TacticalHudCanvas, type HudRect, type TargetBoxMeta } from '../engine/hudCanvas';
import {
  RARITY_META,
  SKIN_CATALOG,
  WEAPON_CATALOG,
  WEAPON_ORDER,
  computeEffectiveCoolRate,
  computeEffectiveDamage,
  saveGachaProfile,
  type GachaProfile,
  type SkinId,
  type WeaponId,
} from '../game/arsenal';
import { startCameraStream, stopCameraStream, type CameraFacing } from '../vision/cameraManager';
import { PersonDetectorService, type TrackedPerson } from '../vision/personDetector';
import { GachaModal } from './GachaModal';
import { TacticalSectorMap } from './TacticalSectorMap';

export interface SoloMatchResult {
  waveReached: number;
  score: number;
  kills: number;
  shotsFired: number;
  shotsHit: number;
  energyHits: number;
  damageBlocked: number;
  creditsEarned: number;
  survivedSec: number;
}

interface ArGameViewProps {
  mode: 'solo' | 'pvp';
  playerName: string;
  playerColor: PlayerColorKey;
  gachaProfile: GachaProfile;
  onUpdateGachaProfile: (next: GachaProfile) => void;
  room: RoomState | null;
  myPlayerId: string | null;
  latestHitEvent: HitEventPayload | null;
  latestIncoming: IncomingProjectilePayload | null;
  latestShockwave: { attackerId: string; attackerName: string; color: PlayerColorKey; seq: number } | null;
  killFeed: KillFeedItem[];
  onSendShield: (active: boolean) => void;
  onSendAttack: (
    weapon: WeaponKind,
    targetId?: string,
    isCrit?: boolean,
    charge?: number
  ) => void;
  onSendIntercepted: (projectileId: string) => void;
  onSoloFinished: (result: SoloMatchResult) => void;
  onRecordedClip: (clipUrl: string) => void;
  onExit: () => void;
}

export function ArGameView({
  mode,
  playerName,
  playerColor,
  gachaProfile,
  onUpdateGachaProfile,
  room,
  myPlayerId,
  latestHitEvent,
  latestIncoming,
  latestShockwave,
  killFeed,
  onSendShield,
  onSendAttack,
  onSendIntercepted,
  onSoloFinished,
  onRecordedClip,
  onExit,
}: ArGameViewProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const backdropCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const webglCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const hudCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const radarSlotRef = useRef<HTMLButtonElement | null>(null);

  const engineRef = useRef<ArThreeEngine | null>(null);
  const hudRef = useRef<TacticalHudCanvas | null>(null);
  const detectorRef = useRef<PersonDetectorService | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  // Camera & System state
  const [facing, setFacing] = useState<CameraFacing>('environment');
  const [simCamera, setSimCamera] = useState(false);
  const [camNotice, setCamNotice] = useState<string | null>(null);
  const [visionReady, setVisionReady] = useState(false);
  const [muted, setMuted] = useState(false);
  const [gyroNeedsPerm, setGyroNeedsPerm] = useState(false);

  // Overlays (Armory Gacha & Live Expanded Sector Map)
  const [showGacha, setShowGacha] = useState(false);
  const [showMap, setShowMap] = useState(false);

  // Recording state
  const [isRec, setIsRec] = useState(false);
  const [recSec, setRecSec] = useState(0);
  const [clipUrl, setClipUrl] = useState<string | null>(null);

  // Solo HUD mirrored state
  const [soloWave, setSoloWave] = useState(1);
  const [soloHp, setSoloHp] = useState(150);
  const [soloMaxHp] = useState(150);
  const [soloShieldEnergy, setSoloShieldEnergy] = useState(100);
  const [soloUlt, setSoloUlt] = useState(0);
  const [soloScore, setSoloScore] = useState(0);
  const [soloHostilesCount, setSoloHostilesCount] = useState(0);
  const [waveBanner, setWaveBanner] = useState<string | null>('WAVE 01 // FORMATION LOCKED');
  const [heatPct, setHeatPct] = useState(0);
  const [overheatedUi, setOverheatedUi] = useState(false);

  // Live map snapshot mirrored ~12Hz for React Hostile Order List & Sector Map modal
  const [liveEntities, setLiveEntities] = useState<ProjectedEntityHud[]>([]);
  const [liveIncomingBlips, setLiveIncomingBlips] = useState<RadarIncomingBlip[]>([]);
  const [liveCameraYaw, setLiveCameraYaw] = useState(0);

  // Shared combat controls state
  const [shieldActiveUi, setShieldActiveUi] = useState(false);
  const [energyCooldownFrac, setEnergyCooldownFrac] = useState(0);
  const [chargePct, setChargePct] = useState(0);
  const [detectedTrackInfo, setDetectedTrackInfo] = useState<
    Array<{ trackId: string; assignedPlayerId: string | null; assignedName: string }>
  >([]);
  const [matchSecondsLeft, setMatchSecondsLeft] = useState(0);

  // Refs synced inside 60fps loop
  const profileRef = useRef(gachaProfile);
  profileRef.current = gachaProfile;
  const onUpdateProfileRef = useRef(onUpdateGachaProfile);
  onUpdateProfileRef.current = onUpdateGachaProfile;
  const showGachaRef = useRef(showGacha);
  showGachaRef.current = showGacha;
  const showMapRef = useRef(showMap);
  showMapRef.current = showMap;

  const aimRef = useRef({ x: window.innerWidth / 2, y: window.innerHeight / 2, hasPointer: false });
  const shieldActiveRef = useRef(false);
  const chargingRef = useRef<{ active: boolean; startedAt: number }>({ active: false, startedAt: 0 });
  const weaponHeatRef = useRef(0);
  const overheatedRef = useRef(false);
  const lastFireAtRef = useRef(0);
  const lastEnergyCastAtRef = useRef(0);
  const firingHeldRef = useRef(false);
  const damageFlashRef = useRef(0);
  const incomingWarnUntilRef = useRef(0);
  const targetsRef = useRef<TargetBoxMeta[]>([]);
  const trackedPeopleRef = useRef<TrackedPerson[]>([]);
  const keysHeldRef = useRef<Set<string>>(new Set());
  const radarRectRef = useRef<HudRect>({ x: 12, y: 74, size: 136 });

  const soloRef = useRef({
    hp: 150,
    maxHp: 150,
    shieldEnergy: 100,
    ultCharge: 0,
    wave: 1,
    score: 0,
    kills: 0,
    creditsEarned: 0,
    shotsFired: 0,
    shotsHit: 0,
    energyHits: 0,
    damageBlocked: 0,
    startedAt: Date.now(),
    nextWaveTimeout: 0,
    spawningWave: false,
    ended: false,
  });

  const roomRef = useRef(room);
  roomRef.current = room;
  const myIdRef = useRef(myPlayerId);
  myIdRef.current = myPlayerId;
  const facingRef = useRef(facing);
  facingRef.current = facing;
  const simCameraRef = useRef(simCamera);
  simCameraRef.current = simCamera;
  const isRecRef = useRef(isRec);
  isRecRef.current = isRec;
  const chargeRatioRef = useRef(0);
  const myColorHexRef = useRef(PLAYER_PALETTE[playerColor]?.hex || '#00f0ff');
  myColorHexRef.current = PLAYER_PALETTE[playerColor]?.hex || '#00f0ff';

  const myPalette = PLAYER_PALETTE[playerColor] || PLAYER_PALETTE.cyan;
  const myPvpPlayer = room?.players.find((p) => p.id === myPlayerId) || null;
  const activeWeaponId = gachaProfile.equippedWeapon;
  const activeWeaponSpec = WEAPON_CATALOG[activeWeaponId];
  const activeSkinId = gachaProfile.equippedSkins[activeWeaponId] || 'obsidian';
  const activeSkinSpec = SKIN_CATALOG[activeSkinId] || SKIN_CATALOG.obsidian;
  const activeWeaponLevel = gachaProfile.weaponLevels[activeWeaponId] || 1;
  const activeWeaponDmg = computeEffectiveDamage(activeWeaponId, activeWeaponLevel, activeSkinId);
  const activeAccentHex =
    activeSkinId === 'obsidian' ? activeWeaponSpec.tracerColor : activeSkinSpec.accentHex;

  // Pause simulation while Armory Gacha or Sector Map modal is open in Solo mode
  useEffect(() => {
    engineRef.current?.setPaused(mode === 'solo' && (showGacha || showMap));
  }, [mode, showGacha, showMap]);

  const awardCredits = useCallback((amount: number) => {
    if (amount <= 0) return;
    soloRef.current.creditsEarned += amount;
    const prev = profileRef.current;
    const next: GachaProfile = { ...prev, credits: prev.credits + amount };
    profileRef.current = next;
    saveGachaProfile(next);
    onUpdateProfileRef.current(next);
  }, []);

  const switchWeapon = useCallback((weaponId: WeaponId) => {
    const prof = profileRef.current;
    if (!prof.unlockedWeapons.includes(weaponId)) return;
    const skin = prof.equippedSkins[weaponId] || 'obsidian';
    const next: GachaProfile = { ...prof, equippedWeapon: weaponId };
    profileRef.current = next;
    saveGachaProfile(next);
    onUpdateProfileRef.current(next);
    weaponHeatRef.current = Math.max(0, weaponHeatRef.current * 0.45);
    overheatedRef.current = false;
    setOverheatedUi(false);
    engineRef.current?.setWeapon(weaponId, skin);
    soundEngine.playWeaponSwitch();
  }, []);

  const bootCamera = useCallback(async (targetFacing: CameraFacing) => {
    stopCameraStream(streamRef.current, videoRef.current);
    streamRef.current = null;
    if (!videoRef.current) return;
    const res = await startCameraStream(videoRef.current, targetFacing);
    streamRef.current = res.stream;
    setFacing(res.facing);
    setSimCamera(res.simulated);
    setCamNotice(res.notice);
  }, []);

  useEffect(() => {
    void bootCamera('environment');
    return () => {
      stopCameraStream(streamRef.current, videoRef.current);
    };
  }, [bootCamera]);

  // Initialize PersonDetector in PvP mode
  useEffect(() => {
    if (mode !== 'pvp') return;
    const detector = new PersonDetectorService();
    detectorRef.current = detector;
    detector.init().then((ok) => setVisionReady(ok));
    return () => {
      detector.dispose();
      detectorRef.current = null;
      setVisionReady(false);
    };
  }, [mode]);

  // Full 360° DeviceOrientation Quaternion listener (alpha, beta, gamma)
  useEffect(() => {
    const devOrient = window.DeviceOrientationEvent as unknown as {
      requestPermission?: () => Promise<'granted' | 'denied'>;
    };
    if (devOrient && typeof devOrient.requestPermission === 'function') {
      setGyroNeedsPerm(true);
      return;
    }

    const onOrient = (e: DeviceOrientationEvent) => {
      engineRef.current?.applyGyroOrientation(e.alpha, e.beta, e.gamma);
    };
    window.addEventListener('deviceorientation', onOrient);
    return () => window.removeEventListener('deviceorientation', onOrient);
  }, []);

  const requestIosGyro = async () => {
    const devOrient = window.DeviceOrientationEvent as unknown as {
      requestPermission?: () => Promise<'granted' | 'denied'>;
    };
    try {
      if (devOrient?.requestPermission) {
        const res = await devOrient.requestPermission();
        if (res === 'granted') {
          setGyroNeedsPerm(false);
          window.addEventListener('deviceorientation', (e) => {
            engineRef.current?.applyGyroOrientation(e.alpha, e.beta, e.gamma);
          });
        }
      }
    } catch {
      setGyroNeedsPerm(false);
    }
  };

  // Spawn an ordered non-overlapping wave in Solo Alien Invasion
  const spawnSoloWave = useCallback((waveNum: number) => {
    const engine = engineRef.current;
    if (!engine) return;
    soloRef.current.spawningWave = false;
    const count = engine.spawnOrderedWave(waveNum);
    setSoloHostilesCount(count);
    const isBossWave = waveNum % 3 === 0;
    setWaveBanner(
      isBossWave
        ? `WAVE ${String(waveNum).padStart(2, '0')} // APEX LEVIATHAN`
        : `WAVE ${String(waveNum).padStart(2, '0')} // ${count} HOSTILES IN FORMATION`
    );
    window.setTimeout(() => setWaveBanner(null), 2400);
  }, []);

  const setShield = useCallback(
    (active: boolean) => {
      const currEnergy =
        mode === 'pvp' ? myPvpPlayer?.shieldEnergy ?? 100 : soloRef.current.shieldEnergy;
      const want = active && currEnergy >= 8;
      if (shieldActiveRef.current === want) return;
      shieldActiveRef.current = want;
      setShieldActiveUi(want);
      engineRef.current?.setPlayerShield(want, myPalette.hex);
      soundEngine.playShieldActivate(want);
      if (mode === 'pvp') onSendShield(want);
    },
    [mode, myPalette.hex, myPvpPlayer?.shieldEnergy, onSendShield]
  );

  // Fire currently equipped weapon
  const fireBlaster = useCallback(() => {
    if (showGachaRef.current || showMapRef.current) return;
    if (mode === 'pvp' && myPvpPlayer && !myPvpPlayer.alive) return;
    if (mode === 'solo' && soloRef.current.ended) return;
    if (overheatedRef.current) return;

    const prof = profileRef.current;
    const wid = prof.equippedWeapon;
    const spec = WEAPON_CATALOG[wid];
    const skin = prof.equippedSkins[wid] || 'obsidian';
    const lv = prof.weaponLevels[wid] || 1;
    const tracerColor = skin === 'obsidian' ? spec.tracerColor : SKIN_CATALOG[skin].accentHex;
    const dmgPerHit = computeEffectiveDamage(wid, lv, skin);

    const now = performance.now();
    if (now - lastFireAtRef.current < spec.fireIntervalMs) return;
    lastFireAtRef.current = now;

    const engine = engineRef.current;
    const hud = hudRef.current;
    if (!engine || !hud) return;

    soundEngine.playWeaponShot(wid, weaponHeatRef.current);
    hud.addRecoilBloom(wid === 'pulse_shotgun' || wid === 'omega_lance' ? 18 : 10);
    weaponHeatRef.current = Math.min(1, weaponHeatRef.current + spec.heatPerShot);
    if (weaponHeatRef.current >= 0.99) {
      overheatedRef.current = true;
      setOverheatedUi(true);
      soundEngine.playOverheatVent();
      hud.spawnFloatingText(aimRef.current.x, aimRef.current.y - 28, 'COOLING VENT', '#ffb800', 0.9);
    }

    const w = window.innerWidth;
    const h = window.innerHeight;
    const ndcX = (aimRef.current.x / w) * 2 - 1;
    const ndcY = -(aimRef.current.y / h) * 2 + 1;

    if (mode === 'solo') {
      soloRef.current.shotsFired += 1;
    }

    const visRes = engine.fireEquippedWeapon({
      ndcX,
      ndcY,
      weaponId: wid,
      damagePerHit: dmgPerHit,
      colorHex: tracerColor,
      onAlienHit: (alien, dmg, isCrit, _sx, _sy, isSplash) => {
        if (mode === 'solo') {
          if (!isSplash) soloRef.current.shotsHit += 1;
          soloRef.current.ultCharge = Math.min(100, soloRef.current.ultCharge + (isSplash ? 5 : 8));
          setSoloUlt(Math.round(soloRef.current.ultCharge));
          const res = engine.damageAlien(alien, dmg, isCrit, spec.shieldMult, Boolean(isSplash));
          soundEngine.playHitConfirm(isCrit);
          hud.triggerHitMarker(res.blocked ? '#00f0ff' : '#ffffff', isCrit);
        }
      },
    });

    if (visRes.hitIncomingId) {
      soundEngine.playExplosion(false);
      hud.spawnFloatingText(aimRef.current.x, aimRef.current.y, 'ORB INTERCEPTED!', '#7df9ff', 1.1);
      if (mode === 'pvp') onSendIntercepted(visRes.hitIncomingId);
      return;
    }

    if (mode === 'pvp') {
      const ax = aimRef.current.x;
      const ay = aimRef.current.y;
      const hitTarget = targetsRef.current.find(
        (t) =>
          (t.kind === 'person' || t.kind === 'holobot') &&
          ax >= t.box.x - 10 &&
          ax <= t.box.x + t.box.width + 10 &&
          ay >= t.box.y - 10 &&
          ay <= t.box.y + t.box.height + 10
      );

      if (hitTarget) {
        const isCrit = ay <= hitTarget.box.y + hitTarget.box.height * 0.24;
        hud.triggerHitMarker(hitTarget.shieldActive ? '#00f0ff' : '#ffffff', isCrit);
        soundEngine.playHitConfirm(isCrit);
        onSendAttack(spec.pvpWeaponKind, hitTarget.id, isCrit, 0.7);
      } else {
        onSendAttack(spec.pvpWeaponKind);
      }
    }
  }, [mode, myPvpPlayer, onSendAttack, onSendIntercepted]);

  const beginEnergyCharge = useCallback(() => {
    if (showGachaRef.current || showMapRef.current) return;
    if (mode === 'pvp' && myPvpPlayer && !myPvpPlayer.alive) return;
    if (mode === 'solo' && soloRef.current.ended) return;
    const now = performance.now();
    if (now - lastEnergyCastAtRef.current < 1300) return;
    if (chargingRef.current.active) return;

    chargingRef.current = { active: true, startedAt: now };
    soundEngine.startEnergyCharge();
  }, [mode, myPvpPlayer]);

  const releaseEnergyCharge = useCallback(() => {
    if (!chargingRef.current.active) return;
    const elapsedMs = performance.now() - chargingRef.current.startedAt;
    chargingRef.current.active = false;
    setChargePct(0);

    const chargeRatio = Math.max(0.45, Math.min(1, elapsedMs / 1100));
    lastEnergyCastAtRef.current = performance.now();

    const engine = engineRef.current;
    const hud = hudRef.current;
    if (!engine || !hud) return;

    engine.setEnergyChargeState(false, 0, myPalette.hex);
    soundEngine.playEnergyLaunch(chargeRatio);
    hud.addRecoilBloom(18);

    const w = window.innerWidth;
    const h = window.innerHeight;
    const ndcX = (aimRef.current.x / w) * 2 - 1;
    const ndcY = -(aimRef.current.y / h) * 2 + 1;

    if (mode === 'solo') soloRef.current.shotsFired += 1;

    engine.launchEnergyBall(ndcX, ndcY, chargeRatio, myPalette.hex, (alien, dmg, isCrit, _sx, _sy, isSplash) => {
      if (mode === 'solo') {
        soloRef.current.shotsHit += 1;
        soloRef.current.energyHits += 1;
        soloRef.current.ultCharge = Math.min(100, soloRef.current.ultCharge + 16);
        setSoloUlt(Math.round(soloRef.current.ultCharge));
        engine.damageAlien(alien, dmg, isCrit, 1.35, Boolean(isSplash));
        soundEngine.playExplosion(true);
        hud.triggerHitMarker('#00f0ff', true);
      }
    });

    if (mode === 'pvp') {
      const ax = aimRef.current.x;
      const ay = aimRef.current.y;
      let bestTarget: TargetBoxMeta | null = null;
      let bestDist = Infinity;
      for (const t of targetsRef.current) {
        if (t.kind !== 'person' && t.kind !== 'holobot') continue;
        const cx = t.box.x + t.box.width / 2;
        const cy = t.box.y + t.box.height / 2;
        const inBox =
          ax >= t.box.x - 45 &&
          ax <= t.box.x + t.box.width + 45 &&
          ay >= t.box.y - 45 &&
          ay <= t.box.y + t.box.height + 45;
        const d = Math.hypot(ax - cx, ay - cy);
        if (inBox && d < bestDist) {
          bestDist = d;
          bestTarget = t;
        }
      }
      if (bestTarget) {
        hud.spawnFloatingText(
          bestTarget.box.x + bestTarget.box.width / 2,
          bestTarget.box.y,
          'ORB LOCKED!',
          myPalette.hex,
          1.1
        );
        onSendAttack('energy_ball', bestTarget.id, chargeRatio > 0.85, chargeRatio);
      } else {
        onSendAttack('energy_ball', undefined, false, chargeRatio);
      }
    }
  }, [mode, myPalette.hex, onSendAttack]);

  const triggerEmpShockwave = useCallback(() => {
    const engine = engineRef.current;
    const hud = hudRef.current;
    if (!engine || !hud) return;

    if (mode === 'solo') {
      if (soloRef.current.ultCharge < 100 || soloRef.current.ended) return;
      soloRef.current.ultCharge = 0;
      setSoloUlt(0);
      soundEngine.playShockwave();
      engine.spawnShockwaveEffect('#ffb800');
      hud.spawnFloatingText(window.innerWidth / 2, window.innerHeight * 0.34, 'EMP NOVA PULSE!', '#ffb800', 1.3);
      engine.applyEmpBlastToAllAliens(95);
    } else {
      if (!myPvpPlayer || myPvpPlayer.ultCharge < 100 || !myPvpPlayer.alive) return;
      soundEngine.playShockwave();
      engine.spawnShockwaveEffect(myColorHexRef.current);
      onSendAttack('shockwave');
    }
  }, [mode, myPvpPlayer, onSendAttack]);

  const fireBlasterRef = useRef(fireBlaster);
  fireBlasterRef.current = fireBlaster;
  const setShieldRef = useRef(setShield);
  setShieldRef.current = setShield;
  const spawnSoloWaveRef = useRef(spawnSoloWave);
  spawnSoloWaveRef.current = spawnSoloWave;
  const onSoloFinishedRef = useRef(onSoloFinished);
  onSoloFinishedRef.current = onSoloFinished;
  const awardCreditsRef = useRef(awardCredits);
  awardCreditsRef.current = awardCredits;

  // Main 60fps AR loop
  useEffect(() => {
    if (!webglCanvasRef.current || !hudCanvasRef.current) return;

    const engine = new ArThreeEngine(webglCanvasRef.current);
    const hud = new TacticalHudCanvas(hudCanvasRef.current);
    hud.setBackdropCanvas(backdropCanvasRef.current);
    engineRef.current = engine;
    hudRef.current = hud;

    // Initialize weapon model & skin immediately
    const initialW = profileRef.current.equippedWeapon;
    const initialS = profileRef.current.equippedSkins[initialW] || 'obsidian';
    engine.setWeapon(initialW, initialS, true);

    const measureRadar = () => {
      if (radarSlotRef.current) {
        const r = radarSlotRef.current.getBoundingClientRect();
        if (r.width > 0) {
          radarRectRef.current = { x: r.left, y: r.top, size: Math.min(r.width, r.height) };
        }
      }
    };

    const handleResize = () => {
      const w = window.visualViewport?.width || window.innerWidth;
      const h = window.visualViewport?.height || window.innerHeight;
      engine.resize(w, h);
      hud.resize(w, h);
      window.setTimeout(measureRadar, 60);
      if (!aimRef.current.hasPointer) {
        aimRef.current.x = w / 2;
        aimRef.current.y = h / 2;
      }
    };
    handleResize();
    window.addEventListener('resize', handleResize);
    window.addEventListener('orientationchange', handleResize);
    window.visualViewport?.addEventListener('resize', handleResize);

    engine.setCallbacks({
      onAlienDamaged: (_alien, dmg, isCrit, blocked, sx, sy, isSplash) => {
        if (blocked) {
          hud.spawnFloatingText(sx, sy, `SHD -${dmg}`, '#00f0ff', 0.96);
        } else if (isSplash) {
          hud.spawnFloatingText(sx, sy, `AOE -${dmg}`, '#ff9f1c', 0.96);
        } else {
          hud.spawnFloatingText(
            sx,
            sy,
            isCrit ? `CRIT -${dmg}` : `-${dmg}`,
            isCrit ? '#ffb800' : '#ff4d6d',
            isCrit ? 1.2 : 0.95
          );
        }
      },
      onAlienKilled: (alien, sx, sy) => {
        soundEngine.playExplosion(alien.kind === 'apex_leviathan');
        const pts = alien.kind === 'apex_leviathan' ? 500 : alien.kind === 'xenon_stalker' ? 180 : 100;
        const cr = alien.kind === 'apex_leviathan' ? 350 : alien.kind === 'xenon_stalker' ? 45 : 25;
        soloRef.current.kills += 1;
        soloRef.current.score += pts;
        soloRef.current.ultCharge = Math.min(100, soloRef.current.ultCharge + 15);
        awardCreditsRef.current(cr);
        setSoloScore(soloRef.current.score);
        setSoloUlt(Math.round(soloRef.current.ultCharge));
        hud.spawnFloatingText(sx, sy - 16, `+${pts} | +${cr} CR`, '#19ff8c', 1.15);
      },
      onEnemyAttack: (payload) => {
        if (mode !== 'solo' || soloRef.current.ended) return;
        const s = soloRef.current;
        if (shieldActiveRef.current && s.shieldEnergy > 8) {
          soundEngine.playShieldDeflect();
          engine.triggerShieldImpactPulse();
          const blockRatio = payload.kind === 'energy_ball' ? 0.85 : 1.0;
          const blocked = Math.round(payload.damage * blockRatio);
          const chip = payload.damage - blocked;
          s.damageBlocked += blocked;
          s.shieldEnergy = Math.max(0, s.shieldEnergy - (payload.kind === 'energy_ball' ? 30 : 14));
          s.hp = Math.max(0, s.hp - chip);
          s.ultCharge = Math.min(100, s.ultCharge + 12);
          if (s.shieldEnergy <= 0) setShieldRef.current(false);
          hud.spawnFloatingText(window.innerWidth / 2, window.innerHeight * 0.44, `BLOCKED ${blocked}`, '#7df9ff', 1.05);
        } else {
          soundEngine.playDamageTaken();
          engine.triggerScreenShake(payload.kind === 'energy_ball' ? 0.08 : 0.04);
          damageFlashRef.current = 1.0;
          s.hp = Math.max(0, s.hp - payload.damage);
          hud.spawnFloatingText(window.innerWidth / 2, window.innerHeight * 0.56, `-${payload.damage} HP`, '#ff2e63', 1.15);
        }
        setSoloHp(Math.round(s.hp));
        setSoloShieldEnergy(Math.round(s.shieldEnergy));
        setSoloUlt(Math.round(s.ultCharge));

        if (s.hp <= 0 && !s.ended) {
          s.ended = true;
          onSoloFinishedRef.current({
            waveReached: s.wave,
            score: s.score,
            kills: s.kills,
            shotsFired: s.shotsFired,
            shotsHit: s.shotsHit,
            energyHits: s.energyHits,
            damageBlocked: s.damageBlocked,
            creditsEarned: s.creditsEarned,
            survivedSec: Math.round((Date.now() - s.startedAt) / 1000),
          });
        }
      },
    });

    if (mode === 'solo') {
      spawnSoloWaveRef.current(1);
    }

    let rafId = 0;
    let lastTime = performance.now();
    const startTime = lastTime;
    let lastDetectMs = 0;
    let lastMapSyncMs = 0;
    let lastChargeUiPct = 0;

    const loop = (now: number) => {
      rafId = requestAnimationFrame(loop);
      const dt = Math.min(0.05, (now - lastTime) / 1000);
      lastTime = now;
      const elapsed = (now - startTime) / 1000;
      const w = window.innerWidth;
      const h = window.innerHeight;
      measureRadar();

      // Smooth keyboard 360° panning & strafe banking
      let strafeX = 0;
      let strafeY = 0;
      if (!showGachaRef.current && !showMapRef.current) {
        const keys = keysHeldRef.current;
        if (keys.has('arrowleft') || keys.has('a')) {
          engine.addLookDelta(-210 * dt, 0);
          strafeX -= 1;
        }
        if (keys.has('arrowright') || keys.has('d')) {
          engine.addLookDelta(210 * dt, 0);
          strafeX += 1;
        }
        if (keys.has('arrowup') || keys.has('w')) {
          engine.addLookDelta(0, -165 * dt);
          strafeY += 1;
        }
        if (keys.has('arrowdown') || keys.has('s')) {
          engine.addLookDelta(0, 165 * dt);
          strafeY -= 1;
        }
      }
      engine.setStrafeInput(strafeX, strafeY);

      // Smooth aim point passed to 3D weapon kinematics so gun physically tracks crosshair!
      engine.setAimNdc((aimRef.current.x / w) * 2 - 1, -(aimRef.current.y / h) * 2 + 1);

      const curProf = profileRef.current;
      const curSpec = WEAPON_CATALOG[curProf.equippedWeapon];
      const curSkin = curProf.equippedSkins[curProf.equippedWeapon] || 'obsidian';
      const curLv = curProf.weaponLevels[curProf.equippedWeapon] || 1;
      const coolBase = computeEffectiveCoolRate(curProf.equippedWeapon, curLv);
      const curAccent =
        curSkin === 'obsidian' ? curSpec.tracerColor : SKIN_CATALOG[curSkin].accentHex;

      // Weapon cooling & auto-fire
      if (weaponHeatRef.current > 0) {
        const rate = overheatedRef.current
          ? curSpec.overheatCoolRate * (coolBase / curSpec.coolRate)
          : coolBase;
        weaponHeatRef.current = Math.max(0, weaponHeatRef.current - dt * rate);
        if (overheatedRef.current && weaponHeatRef.current <= 0.16) {
          overheatedRef.current = false;
          setOverheatedUi(false);
        }
      }
      engine.setWeaponHeat(weaponHeatRef.current, overheatedRef.current);

      if (firingHeldRef.current && !showGachaRef.current && !showMapRef.current) {
        fireBlasterRef.current();
      }

      // Charging Energy Ball
      if (chargingRef.current.active) {
        const ratio = Math.min(1, (now - chargingRef.current.startedAt) / 1100);
        chargeRatioRef.current = ratio;
        engine.setEnergyChargeState(true, ratio, myColorHexRef.current);
        const pct = Math.round(ratio * 100);
        if (pct !== lastChargeUiPct) {
          lastChargeUiPct = pct;
          setChargePct(pct);
        }
      } else {
        chargeRatioRef.current = 0;
        lastChargeUiPct = 0;
      }

      const orbElapsed = now - lastEnergyCastAtRef.current;
      setEnergyCooldownFrac(orbElapsed < 1300 ? 1 - orbElapsed / 1300 : 0);

      // Solo shield energy & wave clear bonus
      if (mode === 'solo' && !soloRef.current.ended && !showGachaRef.current) {
        const s = soloRef.current;
        if (shieldActiveRef.current) {
          s.shieldEnergy = Math.max(0, s.shieldEnergy - dt * 20);
          if (s.shieldEnergy <= 0) setShieldRef.current(false);
        } else {
          s.shieldEnergy = Math.min(100, s.shieldEnergy + dt * 16);
        }
        setSoloShieldEnergy(Math.round(s.shieldEnergy));

        const aliveCount = engine.getActiveAliensCount();
        if (aliveCount === 0 && !s.spawningWave) {
          s.spawningWave = true;
          const bonusCr = 100 + s.wave * 20;
          awardCreditsRef.current(bonusCr);
          hud.spawnFloatingText(w / 2, h * 0.25, `WAVE CLEAR +${bonusCr} CR`, '#ffb800', 1.25);
          s.wave += 1;
          setSoloWave(s.wave);
          s.nextWaveTimeout = window.setTimeout(() => {
            if (!soloRef.current.ended) spawnSoloWaveRef.current(s.wave);
          }, 1450);
        }
      }

      // PvP Holo-Bots & Person detection
      const currentRoom = roomRef.current;
      const myId = myIdRef.current;
      if (mode === 'pvp' && currentRoom) {
        const bots = currentRoom.players
          .filter((p) => p.isBot && p.id !== myId)
          .map((p) => ({
            id: p.id,
            name: p.name,
            color: p.color,
            hp: p.hp,
            maxHp: p.maxHp,
            shieldActive: p.shieldActive,
            alive: p.alive,
          }));
        engine.syncHoloBots(bots);

        if (currentRoom.endsAt) {
          setMatchSecondsLeft(Math.max(0, Math.ceil((currentRoom.endsAt - Date.now()) / 1000)));
        }
        const myServerPlayer = currentRoom.players.find((p) => p.id === myId);
        if (myServerPlayer && !myServerPlayer.shieldActive && shieldActiveRef.current) {
          shieldActiveRef.current = false;
          setShieldActiveUi(false);
          engine.setPlayerShield(false, myColorHexRef.current);
        }

        if (detectorRef.current?.isReady() && videoRef.current && now - lastDetectMs >= 42) {
          lastDetectMs = now;
          const opps = currentRoom.players.filter(
            (p) =>
              p.id !== myId &&
              (currentRoom.settings.teamMode !== 'teams' || p.team !== myServerPlayer?.team)
          );
          const people = detectorRef.current.detectFrame(
            videoRef.current,
            now,
            w,
            h,
            facingRef.current === 'user',
            opps
          );
          trackedPeopleRef.current = people;
          setDetectedTrackInfo(
            people.map((p) => ({
              trackId: p.trackId,
              assignedPlayerId: p.assignedPlayerId,
              assignedName:
                currentRoom.players.find((pl) => pl.id === p.assignedPlayerId)?.name || 'Unassigned',
            }))
          );
        }
      }

      damageFlashRef.current = Math.max(0, damageFlashRef.current - dt * 2.5);
      engine.update(dt, elapsed);

      const projectedEntities = engine.getProjectedEntities();
      const incomingBlips = engine.getIncomingRadarBlips();
      const cameraYaw = engine.getCameraYaw();
      const targets = hud.buildTargets({
        trackedPeople: trackedPeopleRef.current,
        roomPlayers: currentRoom?.players || [],
        projectedEntities,
        myPlayerId: myId,
      });
      targetsRef.current = targets;

      const curShieldEnergy =
        mode === 'pvp'
          ? currentRoom?.players.find((p) => p.id === myId)?.shieldEnergy ?? 100
          : soloRef.current.shieldEnergy;

      hud.render({
        dt,
        elapsed,
        width: w,
        height: h,
        simulatedCamera: simCameraRef.current,
        aimX: aimRef.current.x,
        aimY: aimRef.current.y,
        weaponHeat: weaponHeatRef.current,
        overheated: overheatedRef.current,
        energyCharge: chargingRef.current.active ? chargeRatioRef.current : 0,
        shieldEnergy: curShieldEnergy,
        shieldActive: shieldActiveRef.current,
        weaponSpec: curSpec,
        accentHex: curAccent,
        targets,
        projectedEntities,
        incomingBlips,
        cameraYaw,
        radarRect: radarRectRef.current,
        damageFlash: damageFlashRef.current,
        incomingWarning: Date.now() < incomingWarnUntilRef.current,
      });

      // Throttled UI sync for Hostile Order List, Heat Bar, and Sector Map (~10Hz)
      if (now - lastMapSyncMs > 100) {
        lastMapSyncMs = now;
        setSoloHostilesCount(projectedEntities.filter((e) => e.kind === 'alien').length);
        setLiveEntities(projectedEntities);
        setLiveIncomingBlips(incomingBlips);
        setLiveCameraYaw(cameraYaw);
        setHeatPct(Math.round(weaponHeatRef.current * 100));
        if (isRecRef.current) setRecSec(hud.getRecordingElapsedSec());
      }
    };

    rafId = requestAnimationFrame(loop);

    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', handleResize);
      window.removeEventListener('orientationchange', handleResize);
      window.visualViewport?.removeEventListener('resize', handleResize);
      if (soloRef.current.nextWaveTimeout) clearTimeout(soloRef.current.nextWaveTimeout);
      soundEngine.stopEnergyCharge();
      engine.dispose();
    };
  }, [mode]);

  // PvP hit, incoming orb, and shockwave events
  useEffect(() => {
    if (!latestHitEvent || mode !== 'pvp') return;
    const myId = myPlayerId;
    const hud = hudRef.current;
    const engine = engineRef.current;
    if (!hud || !engine) return;

    if (latestHitEvent.targetId === myId) {
      if (latestHitEvent.blocked) {
        soundEngine.playShieldDeflect();
        engine.triggerShieldImpactPulse();
        hud.spawnFloatingText(window.innerWidth / 2, window.innerHeight * 0.44, 'AEGIS BLOCKED!', '#7df9ff', 1.2);
      } else {
        soundEngine.playDamageTaken();
        damageFlashRef.current = 1.0;
        engine.triggerScreenShake(latestHitEvent.weapon === 'energy_ball' ? 0.08 : 0.04);
        hud.spawnFloatingText(window.innerWidth / 2, window.innerHeight * 0.56, `-${latestHitEvent.damage} HP`, '#ff2e63', 1.2);
      }
    } else if (latestHitEvent.attackerId === myId) {
      const targetBox = targetsRef.current.find((t) => t.id === latestHitEvent.targetId);
      const tx = targetBox ? targetBox.box.x + targetBox.box.width / 2 : aimRef.current.x;
      const ty = targetBox ? targetBox.box.y + 18 : aimRef.current.y - 18;
      if (latestHitEvent.blocked) {
        soundEngine.playShieldDeflect();
        hud.spawnFloatingText(tx, ty, 'SHIELD BLOCKED!', '#00f0ff', 1.05);
      } else if (latestHitEvent.eliminated) {
        soundEngine.playExplosion(true);
        hud.spawnFloatingText(tx, ty, `ELIMINATED +100`, '#19ff8c', 1.25);
      } else {
        hud.spawnFloatingText(
          tx,
          ty,
          latestHitEvent.isCrit ? `CRIT -${latestHitEvent.damage}` : `-${latestHitEvent.damage}`,
          latestHitEvent.isCrit ? '#ffb800' : '#ff4d6d',
          latestHitEvent.isCrit ? 1.2 : 1.0
        );
      }
    }
  }, [latestHitEvent, mode, myPlayerId]);

  useEffect(() => {
    if (!latestIncoming || mode !== 'pvp') return;
    const engine = engineRef.current;
    if (!engine) return;
    const pal = PLAYER_PALETTE[latestIncoming.color] || PLAYER_PALETTE.crimson;
    incomingWarnUntilRef.current = Date.now() + latestIncoming.travelMs;
    soundEngine.playIncomingWarning();
    engine.spawnIncomingProjectile({
      id: latestIncoming.projectileId,
      isEnergyBall: true,
      damage: latestIncoming.damage,
      travelSec: latestIncoming.travelMs / 1000,
      colorHex: pal.hex,
      fromName: latestIncoming.attackerName,
    });
  }, [latestIncoming, mode]);

  useEffect(() => {
    if (!latestShockwave || mode !== 'pvp') return;
    const engine = engineRef.current;
    if (!engine) return;
    const pal = PLAYER_PALETTE[latestShockwave.color] || PLAYER_PALETTE.amber;
    soundEngine.playShockwave();
    engine.spawnShockwaveEffect(pal.hex);
  }, [latestShockwave, mode]);

  // Keyboard shortcuts: 1-5 weapons, M map, G gacha, WASD/Arrows pan, Q shield, E orb, F EMP, Space fire
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const k = e.key.toLowerCase();
      keysHeldRef.current.add(k);
      if (e.repeat) return;

      if (k === 'm') {
        setShowMap((prev) => !prev);
        return;
      }
      if (k === 'g' && mode === 'solo') {
        setShowGacha((prev) => !prev);
        return;
      }
      if (k === 'escape') {
        setShowGacha(false);
        setShowMap(false);
        return;
      }
      if (['1', '2', '3', '4', '5'].includes(k)) {
        const wid = WEAPON_ORDER[Number(k) - 1];
        if (wid) switchWeapon(wid);
        return;
      }
      if (k === 'q' || k === 'shift') setShield(true);
      if (k === 'e') beginEnergyCharge();
      if (k === 'f') triggerEmpShockwave();
      if (k === ' ') {
        e.preventDefault();
        firingHeldRef.current = true;
        fireBlaster();
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      const k = e.key.toLowerCase();
      keysHeldRef.current.delete(k);
      if (k === 'q' || k === 'shift') setShield(false);
      if (k === 'e') releaseEnergyCharge();
      if (k === ' ') firingHeldRef.current = false;
    };
    const onWheel = (e: WheelEvent) => {
      if (showGachaRef.current || showMapRef.current) return;
      const unlocked = profileRef.current.unlockedWeapons;
      if (unlocked.length <= 1) return;
      const curIdx = unlocked.indexOf(profileRef.current.equippedWeapon);
      const nextIdx = (curIdx + (e.deltaY > 0 ? 1 : -1) + unlocked.length) % unlocked.length;
      switchWeapon(unlocked[nextIdx]);
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('wheel', onWheel, { passive: true });
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('wheel', onWheel);
    };
  }, [beginEnergyCharge, fireBlaster, mode, releaseEnergyCharge, setShield, switchWeapon, triggerEmpShockwave]);

  // Pointer aim & smooth 360° drag-panning
  const dragRef = useRef<{ active: boolean; lastX: number; lastY: number; moved: boolean }>({
    active: false,
    lastX: 0,
    lastY: 0,
    moved: false,
  });

  const handleViewportPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('button, a, .ar-ui-interactive')) return;
    soundEngine.unlock();
    if (e.button === 2) {
      beginEnergyCharge();
      return;
    }
    aimRef.current = { x: e.clientX, y: e.clientY, hasPointer: true };
    dragRef.current = { active: true, lastX: e.clientX, lastY: e.clientY, moved: false };
    if (e.pointerType === 'mouse') {
      firingHeldRef.current = true;
      fireBlaster();
    }
  };

  const handleViewportPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'mouse') {
      aimRef.current = { x: e.clientX, y: e.clientY, hasPointer: true };
    }
    if (dragRef.current.active) {
      const dx = e.clientX - dragRef.current.lastX;
      const dy = e.clientY - dragRef.current.lastY;
      if (Math.abs(dx) + Math.abs(dy) > 4) dragRef.current.moved = true;
      if (e.pointerType !== 'mouse' || e.buttons === 4) {
        engineRef.current?.addLookDelta(dx, dy);
      }
      dragRef.current.lastX = e.clientX;
      dragRef.current.lastY = e.clientY;
    }
  };

  const handleViewportPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button === 2) {
      releaseEnergyCharge();
      return;
    }
    firingHeldRef.current = false;
    if (dragRef.current.active && !dragRef.current.moved && e.pointerType !== 'mouse') {
      aimRef.current = { x: e.clientX, y: e.clientY, hasPointer: true };
      fireBlaster();
    }
    dragRef.current.active = false;
  };

  const toggleRecording = async () => {
    const hud = hudRef.current;
    if (!hud || !videoRef.current || !webglCanvasRef.current) return;
    if (!isRec) {
      const ok = hud.startRecording(videoRef.current, webglCanvasRef.current, facing === 'user');
      if (ok) {
        setIsRec(true);
        setRecSec(0);
      }
    } else {
      setIsRec(false);
      const url = await hud.stopRecording();
      if (url) {
        setClipUrl(url);
        onRecordedClip(url);
      }
    }
  };

  const cycleTrackAssignment = (trackId: string, currentAssignedId: string | null) => {
    if (!room || !detectorRef.current) return;
    const opps = room.players.filter((p) => p.id !== myPlayerId && !p.isBot);
    if (opps.length === 0) return;
    const idx = opps.findIndex((p) => p.id === currentAssignedId);
    const next = opps[(idx + 1) % opps.length];
    detectorRef.current.pinTrackToPlayer(trackId, next.id);
  };

  const hp = mode === 'pvp' ? myPvpPlayer?.hp ?? 0 : soloHp;
  const maxHp = mode === 'pvp' ? myPvpPlayer?.maxHp ?? 150 : soloMaxHp;
  const shieldEnergy = mode === 'pvp' ? myPvpPlayer?.shieldEnergy ?? 100 : soloShieldEnergy;
  const ultCharge = mode === 'pvp' ? myPvpPlayer?.ultCharge ?? 0 : soloUlt;
  const isEliminated = mode === 'pvp' && myPvpPlayer && !myPvpPlayer.alive;
  const respawnLeft =
    isEliminated && myPvpPlayer?.respawnAt
      ? Math.max(1, Math.ceil((myPvpPlayer.respawnAt - Date.now()) / 1000))
      : 0;

  const sortedHostiles = [...liveEntities].sort((a, b) => a.distance - b.distance).slice(0, 5);

  return (
    <div
      className="ar-viewport"
      onContextMenu={(e) => e.preventDefault()}
      onPointerDown={handleViewportPointerDown}
      onPointerMove={handleViewportPointerMove}
      onPointerUp={handleViewportPointerUp}
    >
      <video
        ref={videoRef}
        className="ar-video"
        playsInline
        muted
        style={{ transform: facing === 'user' ? 'scaleX(-1)' : 'none', opacity: simCamera ? 0 : 1 }}
      />
      <canvas ref={backdropCanvasRef} className="ar-backdrop" style={{ opacity: simCamera ? 1 : 0 }} />
      <canvas ref={webglCanvasRef} className="ar-webgl" />
      <canvas ref={hudCanvasRef} className="ar-hud-canvas" />

      {/* STRICT 3x3 ORDERED PERIMETER HUD GRID — CENTER ALWAYS CLEAR! */}
      <div className="ar-ui-grid">
        {/* 1. TOP EDGE BAR (3 rigid columns, zero wrapping) */}
        <header className="hud-top-bar">
          {/* Top-Left: Vitals & Credits */}
          <div className="glass-panel hud-top-left">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 3 }}>
              <span className="font-display" style={{ fontSize: '0.62rem', fontWeight: 700, color: myPalette.hex }}>
                {playerName.toUpperCase().slice(0, 11)}
              </span>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3, fontSize: '0.64rem', color: '#ffb800', fontWeight: 700 }}>
                <Coins size={11} /> {gachaProfile.credits}
              </span>
            </div>
            <div style={{ width: '100%', height: 6, background: 'rgba(255,255,255,0.12)', marginBottom: 4 }}>
              <div
                style={{
                  width: `${Math.max(0, Math.min(100, (hp / Math.max(1, maxHp)) * 100))}%`,
                  height: '100%',
                  background: hp / maxHp > 0.5 ? '#19ff8c' : hp / maxHp > 0.25 ? '#ffb800' : '#ff2e63',
                  transition: 'width 0.14s ease',
                }}
              />
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <div style={{ flex: 1, height: 4, background: 'rgba(255,255,255,0.1)' }}>
                <div
                  style={{
                    width: `${Math.max(0, Math.min(100, shieldEnergy))}%`,
                    height: '100%',
                    background: '#00f0ff',
                    transition: 'width 0.1s linear',
                  }}
                />
              </div>
              <span className="font-display" style={{ fontSize: '0.56rem', color: '#9cdbff' }}>
                {Math.round(hp)}HP
              </span>
            </div>
          </div>

          {/* Top-Center: Compact Single-Row Telemetry */}
          <div className="glass-panel hud-top-center">
            {mode === 'solo' ? (
              <>
                <div style={{ textAlign: 'center' }}>
                  <div style={{ fontSize: '0.52rem', color: 'var(--text-muted)' }}>WAVE</div>
                  <div className="font-display" style={{ fontSize: '0.88rem', fontWeight: 800, color: '#00f0ff' }}>
                    {String(soloWave).padStart(2, '0')}
                  </div>
                </div>
                <div style={{ textAlign: 'center' }}>
                  <div style={{ fontSize: '0.52rem', color: 'var(--text-muted)' }}>ALIENS</div>
                  <div className="font-display" style={{ fontSize: '0.88rem', fontWeight: 800, color: soloHostilesCount > 0 ? '#ff4d6d' : '#19ff8c' }}>
                    {String(soloHostilesCount).padStart(2, '0')}
                  </div>
                </div>
                <div style={{ textAlign: 'center' }}>
                  <div style={{ fontSize: '0.52rem', color: 'var(--text-muted)' }}>SCORE</div>
                  <div className="font-display" style={{ fontSize: '0.88rem', fontWeight: 800 }}>
                    {soloScore}
                  </div>
                </div>
              </>
            ) : (
              <>
                <div style={{ textAlign: 'center' }}>
                  <div style={{ fontSize: '0.52rem', color: 'var(--text-muted)' }}>ROOM {room?.code}</div>
                  <div className="font-display" style={{ fontSize: '0.88rem', fontWeight: 800, color: '#00f0ff' }}>
                    {Math.floor(matchSecondsLeft / 60)}:{String(matchSecondsLeft % 60).padStart(2, '0')}
                  </div>
                </div>
                <div style={{ textAlign: 'center' }}>
                  <div style={{ fontSize: '0.52rem', color: 'var(--text-muted)' }}>KILLS</div>
                  <div className="font-display" style={{ fontSize: '0.88rem', fontWeight: 800, color: '#19ff8c' }}>
                    {myPvpPlayer?.kills ?? 0}
                  </div>
                </div>
                <div style={{ textAlign: 'center' }}>
                  <div style={{ fontSize: '0.52rem', color: 'var(--text-muted)' }}>AI</div>
                  <div className="font-display" style={{ fontSize: '0.72rem', fontWeight: 700, color: visionReady ? '#19ff8c' : '#ffb800' }}>
                    {visionReady ? 'LOCK' : 'BOOT'}
                  </div>
                </div>
              </>
            )}
          </div>

          {/* Top-Right: Exact Ordered Action Rail */}
          <div className="hud-top-right">
            {mode === 'solo' && (
              <button
                type="button"
                className="btn-tactical btn-amber hud-rail-btn"
                onClick={() => setShowGacha(true)}
                title="Open Gacha Supply Drops & Armory [G]"
              >
                <PackageOpen size={13} />
                <span className="hud-rail-label">DROPS</span>
              </button>
            )}
            <button
              type="button"
              className="btn-tactical btn-ghost hud-rail-btn"
              onClick={() => setShowMap(true)}
              title="Open Live 360° Sector Map [M]"
            >
              <Radar size={13} color="#00f0ff" />
              <span className="hud-rail-label">MAP</span>
            </button>
            <button
              type="button"
              className={`btn-tactical hud-rail-btn ${isRec ? 'btn-crimson' : 'btn-ghost'}`}
              onClick={toggleRecording}
              title="Record AR Battle"
            >
              {isRec ? <span className="rec-dot" /> : <Radio size={13} />}
              {isRec ? `${recSec}s` : null}
            </button>
            {clipUrl && !isRec && (
              <a
                href={clipUrl}
                download={`aether-strike-${Date.now()}.webm`}
                className="btn-tactical hud-rail-btn"
                style={{ textDecoration: 'none' }}
                title="Save Recorded Clip"
              >
                <Download size={13} />
              </a>
            )}
            {gyroNeedsPerm && (
              <button type="button" className="btn-tactical hud-rail-btn" onClick={requestIosGyro} title="Enable 360° Gyro Tracking">
                <Compass size={13} />
              </button>
            )}
            <button
              type="button"
              className="btn-tactical btn-ghost hud-rail-btn"
              onClick={() => void bootCamera(facing === 'environment' ? 'user' : 'environment')}
              title="Switch Camera"
            >
              <Camera size={13} />
            </button>
            <button
              type="button"
              className="btn-tactical btn-ghost hud-rail-btn"
              onClick={() => {
                engineRef.current?.resetLook();
                aimRef.current = { x: window.innerWidth / 2, y: window.innerHeight / 2, hasPointer: false };
              }}
              title="Recenter 360° View"
            >
              <Crosshair size={13} />
            </button>
            <button
              type="button"
              className="btn-tactical btn-ghost hud-rail-btn"
              onClick={() => {
                const next = !muted;
                setMuted(next);
                soundEngine.setMuted(next);
              }}
              title="Mute / Unmute"
            >
              {muted ? <VolumeX size={13} /> : <Volume2 size={13} />}
            </button>
            <button type="button" className="btn-tactical btn-crimson hud-rail-btn" onClick={onExit} title="Exit Arena">
              <LogOut size={13} />
            </button>
          </div>
        </header>

        {/* 2. LEFT RAIL: Exact Live Radar Slot + Ordered Hostile Tracker */}
        <aside className="hud-left-rail">
          <button
            ref={radarSlotRef}
            type="button"
            className="hud-radar-hitbox"
            onClick={() => setShowMap(true)}
            title="Live Alien Map — Click to expand [M]"
          />
          <button
            type="button"
            className="hud-radar-caption"
            onClick={() => setShowMap(true)}
            title="Open Live 360° Sector Map [M]"
          >
            LIVE MAP [M]
          </button>

          {mode === 'solo' && (
            <div className="hud-hostile-list">
              {sortedHostiles.map((h) => {
                const deg = Math.round((h.bearingRad * 180) / Math.PI);
                return (
                  <button
                    key={h.id}
                    type="button"
                    className="hud-hostile-row"
                    onClick={() => engineRef.current?.focusEntity(h.id)}
                    title="Click to smoothly face this alien"
                  >
                    <span
                      style={{
                        width: 6,
                        height: 6,
                        borderRadius: '50%',
                        background: h.colorHex,
                      }}
                    />
                    <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {h.isBoss ? 'BOSS' : h.alienKind === 'xenon_stalker' ? 'VANG' : 'DRONE'} {Math.abs(deg)}°{deg >= 0 ? 'R' : 'L'}
                    </span>
                    <span className="font-display" style={{ fontSize: '0.58rem', color: '#9cdbff' }}>
                      {Math.round(h.distance)}m
                    </span>
                  </button>
                );
              })}
            </div>
          )}

          {camNotice && (
            <div style={{ fontSize: '0.58rem', color: '#ffd98e', background: 'rgba(6,12,24,0.75)', padding: '3px 6px', border: '1px solid rgba(255,184,0,0.28)', width: 136 }}>
              HOLO ARENA ACTIVE
            </div>
          )}
        </aside>

        {/* 3. CENTER ARENA — 100% CLEAR FOR ENEMY SIGHTLINES! */}
        <main className="hud-center-clear">
          {waveBanner && (
            <div
              className="font-display"
              style={{
                padding: '4px 14px',
                background: 'rgba(4, 14, 26, 0.86)',
                border: '1px solid rgba(0, 240, 255, 0.45)',
                fontSize: '0.68rem',
                fontWeight: 800,
                letterSpacing: '0.1em',
                color: '#dff8ff',
              }}
            >
              {waveBanner}
            </div>
          )}

          {isEliminated && (
            <div style={{ marginTop: 'auto', marginBottom: 'auto', textAlign: 'center' }} className="glass-panel chamfer-card">
              <div style={{ padding: '20px 30px' }}>
                <div className="font-display" style={{ fontSize: '1.15rem', fontWeight: 900, color: '#ff2e63', marginBottom: 6 }}>
                  ELIMINATED
                </div>
                <div style={{ color: '#c4d4ea', fontSize: '0.9rem' }}>
                  REDEPLOYING IN <strong className="font-display">{respawnLeft}s</strong>
                </div>
              </div>
            </div>
          )}
        </main>

        {/* 4. RIGHT RAIL: Active Weapon Card + Slim Kill Feed */}
        <aside className="hud-right-rail">
          <div className="glass-panel hud-weapon-card" style={{ borderLeftColor: activeAccentHex }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span className="font-display" style={{ fontSize: '0.58rem', color: RARITY_META[activeWeaponSpec.baseRarity].hex }}>
                {RARITY_META[activeWeaponSpec.baseRarity].label}
              </span>
              <span className="font-display" style={{ fontSize: '0.58rem', color: '#8ab4d8' }}>
                LV.{activeWeaponLevel}
              </span>
            </div>
            <div className="font-display" style={{ fontSize: '0.7rem', fontWeight: 800, marginTop: 1, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
              {activeWeaponSpec.code} {activeWeaponSpec.shortName}
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.6rem', color: 'var(--text-muted)', marginTop: 2 }}>
              <span>DMG {activeWeaponDmg}{activeWeaponSpec.pellets > 1 ? `×${activeWeaponSpec.pellets}` : ''}</span>
              <span style={{ color: overheatedUi ? '#ffb800' : '#9cdbff' }}>
                {overheatedUi ? 'VENT' : `${heatPct}%`}
              </span>
            </div>
            <div style={{ width: '100%', height: 4, background: 'rgba(255,255,255,0.1)', marginTop: 3 }}>
              <div
                style={{
                  width: `${Math.min(100, heatPct)}%`,
                  height: '100%',
                  background: overheatedUi || heatPct > 78 ? '#ff2e63' : heatPct > 45 ? '#ffb800' : activeAccentHex,
                  transition: 'width 0.08s linear',
                }}
              />
            </div>
          </div>

          {killFeed.slice(0, 3).map((item) => (
            <div
              key={item.id}
              className="glass-panel"
              style={{ padding: '3px 7px', fontSize: '0.62rem', display: 'flex', justifyContent: 'space-between', gap: 4 }}
            >
              <span style={{ color: PLAYER_PALETTE[item.attackerColor].hex, fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {item.attackerName}
              </span>
              <span style={{ color: PLAYER_PALETTE[item.targetColor].hex, fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {item.targetName}
              </span>
            </div>
          ))}
        </aside>

        {/* 5. BOTTOM EDGE BAR: Left Controls | Ordered 5-Slot Weapon Dock | Right Fire Controls */}
        <footer className="hud-bottom-bar">
          <div className="hud-bottom-left">
            <button
              type="button"
              className={`combat-pad-btn combat-pad-shield ${shieldActiveUi ? 'active' : ''}`}
              onPointerDown={(e) => {
                e.stopPropagation();
                soundEngine.unlock();
                setShield(!shieldActiveRef.current);
              }}
            >
              <Shield size={20} color={shieldActiveUi ? '#ffffff' : '#00f0ff'} />
              <span className="font-display" style={{ fontSize: '0.5rem', fontWeight: 700 }}>
                {shieldActiveUi ? 'ON' : 'SHIELD'}
              </span>
            </button>
            <button
              type="button"
              className={`combat-pad-btn combat-pad-emp ${ultCharge >= 100 ? 'ready' : ''}`}
              disabled={ultCharge < 100}
              onClick={(e) => {
                e.stopPropagation();
                triggerEmpShockwave();
              }}
              style={{ opacity: ultCharge >= 100 ? 1 : 0.55 }}
            >
              <Zap size={17} color="#ffb800" />
              <span className="font-display" style={{ fontSize: '0.5rem', fontWeight: 700 }}>
                {ultCharge >= 100 ? 'EMP' : `${Math.round(ultCharge)}%`}
              </span>
            </button>
          </div>

          <div className="hud-bottom-center">
            {mode === 'pvp' && detectedTrackInfo.length > 0 && (
              <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', justifyContent: 'center' }}>
                {detectedTrackInfo.map((info) => (
                  <button
                    key={info.trackId}
                    type="button"
                    className="btn-tactical btn-ghost"
                    style={{ padding: '2px 7px', fontSize: '0.6rem' }}
                    onClick={() => cycleTrackAssignment(info.trackId, info.assignedPlayerId)}
                  >
                    TAG: {info.assignedName} ↻
                  </button>
                ))}
              </div>
            )}

            {/* Exact Ordered Weapon Loadout Dock [1]..[5] */}
            <div className="hud-weapon-dock">
              {WEAPON_ORDER.map((wid) => {
                const spec = WEAPON_CATALOG[wid];
                const meta = RARITY_META[spec.baseRarity];
                const unlocked = gachaProfile.unlockedWeapons.includes(wid);
                const selected = activeWeaponId === wid;
                return (
                  <button
                    key={wid}
                    type="button"
                    disabled={!unlocked}
                    className={`weapon-slot-btn ${selected ? 'active' : ''}`}
                    style={{
                      borderColor: selected ? meta.hex : 'rgba(255,255,255,0.14)',
                      boxShadow: selected ? `0 0 12px ${meta.glow}` : 'none',
                    }}
                    onClick={(e) => {
                      e.stopPropagation();
                      switchWeapon(wid);
                    }}
                    title={unlocked ? `${spec.name} [${spec.slot}]` : 'Unlock via Supply Drops [G]'}
                  >
                    <div style={{ display: 'flex', width: '100%', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.52rem', color: meta.hex }}>
                      <span className="font-display">[{spec.slot}]</span>
                      {unlocked ? (
                        <span style={{ width: 5, height: 5, borderRadius: '50%', background: meta.hex }} />
                      ) : (
                        <Lock size={8} color="#8b9bb4" />
                      )}
                    </div>
                    <div className="font-display" style={{ fontSize: '0.55rem', fontWeight: 700, whiteSpace: 'nowrap' }}>
                      {spec.shortName}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="hud-bottom-right">
            <button
              type="button"
              className="combat-pad-btn combat-pad-orb"
              onPointerDown={(e) => {
                e.stopPropagation();
                soundEngine.unlock();
                if (e.pointerType !== 'mouse') {
                  aimRef.current = { x: window.innerWidth / 2, y: window.innerHeight / 2, hasPointer: false };
                }
                beginEnergyCharge();
              }}
              onPointerUp={(e) => {
                e.stopPropagation();
                releaseEnergyCharge();
              }}
              onPointerLeave={() => {
                if (chargingRef.current.active) releaseEnergyCharge();
              }}
              style={{ opacity: energyCooldownFrac > 0 ? 0.52 : 1 }}
            >
              <Sparkles size={18} color="#7df9ff" />
              <span className="font-display" style={{ fontSize: '0.5rem', fontWeight: 700 }}>
                {chargePct > 0 ? `${chargePct}%` : 'ORB'}
              </span>
            </button>
            <button
              type="button"
              className="combat-pad-btn combat-pad-fire"
              onPointerDown={(e) => {
                e.stopPropagation();
                soundEngine.unlock();
                if (e.pointerType !== 'mouse') {
                  aimRef.current = { x: window.innerWidth / 2, y: window.innerHeight / 2, hasPointer: false };
                }
                firingHeldRef.current = true;
                fireBlaster();
              }}
              onPointerUp={(e) => {
                e.stopPropagation();
                firingHeldRef.current = false;
              }}
              onPointerLeave={() => {
                firingHeldRef.current = false;
              }}
            >
              <Flame size={22} color="#ff4d6d" />
              <span className="font-display" style={{ fontSize: '0.56rem', fontWeight: 800 }}>
                FIRE
              </span>
            </button>
          </div>
        </footer>
      </div>

      {/* Expandable Interactive 360° Live Sector Map */}
      {showMap && (
        <TacticalSectorMap
          entities={liveEntities}
          incomingBlips={liveIncomingBlips}
          cameraYaw={liveCameraYaw}
          onFocusEntity={(id) => engineRef.current?.focusEntity(id)}
          onClose={() => setShowMap(false)}
        />
      )}

      {/* Mid-run Gacha & Armory Modal (pauses solo combat automatically) */}
      {showGacha && (
        <GachaModal
          profile={gachaProfile}
          onUpdateProfile={(next) => {
            profileRef.current = next;
            onUpdateGachaProfile(next);
          }}
          onEquipWeapon={(wid) => {
            const skin = profileRef.current.equippedSkins[wid] || 'obsidian';
            engineRef.current?.setWeapon(wid, skin);
          }}
          onEquipSkin={(wid, sid: SkinId) => {
            if (wid === profileRef.current.equippedWeapon) {
              engineRef.current?.applyWeaponSkin(sid);
            }
          }}
          onClose={() => setShowGacha(false)}
        />
      )}
    </div>
  );
}
