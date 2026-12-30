import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Camera,
  Compass,
  Crosshair,
  Download,
  Flame,
  LogOut,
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
import { ArThreeEngine } from '../engine/arThreeEngine';
import { TacticalHudCanvas, type TargetBoxMeta } from '../engine/hudCanvas';
import { startCameraStream, stopCameraStream, type CameraFacing } from '../vision/cameraManager';
import { PersonDetectorService, type TrackedPerson } from '../vision/personDetector';

export interface SoloMatchResult {
  waveReached: number;
  score: number;
  kills: number;
  shotsFired: number;
  shotsHit: number;
  energyHits: number;
  damageBlocked: number;
  survivedSec: number;
}

interface ArGameViewProps {
  mode: 'solo' | 'pvp';
  playerName: string;
  playerColor: PlayerColorKey;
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
  const webglCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const hudCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const engineRef = useRef<ArThreeEngine | null>(null);
  const hudRef = useRef<TacticalHudCanvas | null>(null);
  const detectorRef = useRef<PersonDetectorService | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  // State for UI HUD bars
  const [facing, setFacing] = useState<CameraFacing>('environment');
  const [simCamera, setSimCamera] = useState(false);
  const [camNotice, setCamNotice] = useState<string | null>(null);
  const [visionReady, setVisionReady] = useState(false);
  const [muted, setMuted] = useState(false);
  const [gyroNeedsPerm, setGyroNeedsPerm] = useState(false);

  // Recording state
  const [isRec, setIsRec] = useState(false);
  const [recSec, setRecSec] = useState(0);
  const [clipUrl, setClipUrl] = useState<string | null>(null);

  // Solo state mirrored for React HUD
  const [soloWave, setSoloWave] = useState(1);
  const [soloHp, setSoloHp] = useState(150);
  const [soloMaxHp] = useState(150);
  const [soloShieldEnergy, setSoloShieldEnergy] = useState(100);
  const [soloUlt, setSoloUlt] = useState(0);
  const [soloScore, setSoloScore] = useState(0);
  const [waveBanner, setWaveBanner] = useState<string | null>('WAVE 01 // RECON INCURSION');

  // Shared combat controls state
  const [shieldActiveUi, setShieldActiveUi] = useState(false);
  const [energyCooldownFrac, setEnergyCooldownFrac] = useState(0);
  const [chargePct, setChargePct] = useState(0);
  const [detectedTrackInfo, setDetectedTrackInfo] = useState<
    Array<{ trackId: string; assignedPlayerId: string | null; assignedName: string }>
  >([]);
  const [matchSecondsLeft, setMatchSecondsLeft] = useState(0);

  // Mutable refs used inside 60fps loop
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

  // Solo simulation mutable ref
  const soloRef = useRef({
    hp: 150,
    maxHp: 150,
    shieldEnergy: 100,
    ultCharge: 0,
    wave: 1,
    score: 0,
    kills: 0,
    shotsFired: 0,
    shotsHit: 0,
    energyHits: 0,
    damageBlocked: 0,
    startedAt: Date.now(),
    nextWaveTimeout: 0,
    spawningWave: false,
    ended: false,
  });

  // Keep latest room & callback refs so 60fps loop mounts once per arena session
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

  // Initialize camera stream (and restart if camera flipped)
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
    detector.init().then((ok) => {
      setVisionReady(ok);
    });
    return () => {
      detector.dispose();
      detectorRef.current = null;
      setVisionReady(false);
    };
  }, [mode]);

  // Gyroscope setup (with iOS permission check)
  useEffect(() => {
    const devOrient = window.DeviceOrientationEvent as unknown as {
      requestPermission?: () => Promise<'granted' | 'denied'>;
    };
    if (devOrient && typeof devOrient.requestPermission === 'function') {
      setGyroNeedsPerm(true);
      return;
    }

    const onOrient = (e: DeviceOrientationEvent) => {
      engineRef.current?.applyGyroOrientation(e.alpha, e.beta);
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
            engineRef.current?.applyGyroOrientation(e.alpha, e.beta);
          });
        }
      }
    } catch {
      setGyroNeedsPerm(false);
    }
  };

  // Spawn a wave in Solo Alien Invasion mode
  const spawnSoloWave = useCallback((waveNum: number) => {
    const engine = engineRef.current;
    if (!engine) return;
    soloRef.current.spawningWave = false;
    const isBossWave = waveNum % 3 === 0;
    const drones = Math.min(6, 3 + Math.floor(waveNum * 0.8));
    const stalkers = waveNum >= 2 ? Math.min(4, Math.floor(waveNum * 0.6)) : 0;

    for (let i = 0; i < drones; i++) engine.spawnAlien('wraith_drone', waveNum);
    for (let i = 0; i < stalkers; i++) engine.spawnAlien('xenon_stalker', waveNum);
    if (isBossWave) {
      engine.spawnAlien('apex_leviathan', waveNum);
      setWaveBanner(`WAVE ${String(waveNum).padStart(2, '0')} // APEX LEVIATHAN DETECTED`);
    } else {
      setWaveBanner(`WAVE ${String(waveNum).padStart(2, '0')} // HOSTILE SIGNATURES LOCKED`);
    }
    setTimeout(() => setWaveBanner(null), 2600);
  }, []);

  // Shield toggle / hold handler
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
      if (mode === 'pvp') {
        onSendShield(want);
      }
    },
    [mode, myPalette.hex, myPvpPlayer?.shieldEnergy, onSendShield]
  );

  // Fire primary Rail-Carbine
  const fireBlaster = useCallback(() => {
    if (mode === 'pvp' && myPvpPlayer && !myPvpPlayer.alive) return;
    if (mode === 'solo' && soloRef.current.ended) return;
    if (overheatedRef.current) return;

    const now = performance.now();
    if (now - lastFireAtRef.current < 135) return;
    lastFireAtRef.current = now;

    const engine = engineRef.current;
    const hud = hudRef.current;
    if (!engine || !hud) return;

    soundEngine.playBlasterShot(weaponHeatRef.current);
    hud.addRecoilBloom(11);
    weaponHeatRef.current = Math.min(1, weaponHeatRef.current + 0.14);
    if (weaponHeatRef.current >= 0.99) {
      overheatedRef.current = true;
      hud.spawnFloatingText(aimRef.current.x, aimRef.current.y - 30, 'COOLING VENT', '#ffb800', 0.9);
    }

    const w = window.innerWidth;
    const h = window.innerHeight;
    const ndcX = (aimRef.current.x / w) * 2 - 1;
    const ndcY = -(aimRef.current.y / h) * 2 + 1;

    if (mode === 'solo') {
      soloRef.current.shotsFired += 1;
    }

    const visRes = engine.fireBlasterVisual(
      ndcX,
      ndcY,
      myPalette.hex,
      (alien, dmg, isCrit) => {
        if (mode === 'solo') {
          soloRef.current.shotsHit += 1;
          soloRef.current.ultCharge = Math.min(100, soloRef.current.ultCharge + 9);
          setSoloUlt(Math.round(soloRef.current.ultCharge));
          const res = engine.damageAlien(alien, dmg, isCrit);
          soundEngine.playHitConfirm(isCrit);
          hud.triggerHitMarker(res.blocked ? '#00f0ff' : '#ffffff', isCrit);
        }
      }
    );

    if (visRes.hitIncomingId) {
      soundEngine.playExplosion(false);
      hud.spawnFloatingText(aimRef.current.x, aimRef.current.y, 'ORB INTERCEPTED!', '#7df9ff', 1.1);
      if (mode === 'pvp') {
        onSendIntercepted(visRes.hitIncomingId);
      }
      return;
    }

    // In PvP mode, check hit against tracked live people or 3D Holo-Bots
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
        onSendAttack('blaster', hitTarget.id, isCrit);
      } else {
        onSendAttack('blaster');
      }
    }
  }, [mode, myPalette.hex, myPvpPlayer, onSendAttack, onSendIntercepted]);

  // Begin / release Energy Ball Attack
  const beginEnergyCharge = useCallback(() => {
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

    if (mode === 'solo') {
      soloRef.current.shotsFired += 1;
    }

    engine.launchEnergyBall(ndcX, ndcY, chargeRatio, myPalette.hex, (alien, dmg, isCrit) => {
      if (mode === 'solo') {
        soloRef.current.shotsHit += 1;
        soloRef.current.energyHits += 1;
        soloRef.current.ultCharge = Math.min(100, soloRef.current.ultCharge + 18);
        setSoloUlt(Math.round(soloRef.current.ultCharge));
        engine.damageAlien(alien, dmg, isCrit);
        soundEngine.playExplosion(true);
        hud.triggerHitMarker('#00f0ff', true);
      }
    });

    if (mode === 'pvp') {
      const ax = aimRef.current.x;
      const ay = aimRef.current.y;
      // Generous plasma orb lock cone around reticle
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

  // EMP Shockwave Nova
  const triggerEmpShockwave = useCallback(() => {
    const engine = engineRef.current;
    const hud = hudRef.current;
    if (!engine || !hud) return;

    if (mode === 'solo') {
      if (soloRef.current.ultCharge < 100 || soloRef.current.ended) return;
      soloRef.current.ultCharge = 0;
      setSoloUlt(0);
      soundEngine.playShockwave();
      engine.spawnShockwaveEffect(myColorHexRef.current);
      hud.spawnFloatingText(window.innerWidth / 2, window.innerHeight * 0.38, 'EMP NOVA PULSE!', '#ffb800', 1.35);
      engine.applyEmpBlastToAllAliens(90);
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

  // Main Three.js + HUD + Vision 60fps loop (mounts once per arena mode)
  useEffect(() => {
    if (!webglCanvasRef.current || !hudCanvasRef.current) return;

    const engine = new ArThreeEngine(webglCanvasRef.current);
    const hud = new TacticalHudCanvas(hudCanvasRef.current);
    engineRef.current = engine;
    hudRef.current = hud;

    const handleResize = () => {
      const w = window.innerWidth;
      const h = window.innerHeight;
      engine.resize(w, h);
      hud.resize(w, h);
      if (!aimRef.current.hasPointer) {
        aimRef.current.x = w / 2;
        aimRef.current.y = h / 2;
      }
    };
    handleResize();
    window.addEventListener('resize', handleResize);

    engine.setCallbacks({
      onAlienDamaged: (_alien, dmg, isCrit, blocked, sx, sy) => {
        if (blocked) {
          hud.spawnFloatingText(sx, sy, `SHIELD -${dmg}`, '#00f0ff', 1.0);
        } else {
          hud.spawnFloatingText(
            sx,
            sy,
            isCrit ? `CRIT -${dmg}` : `-${dmg}`,
            isCrit ? '#ffb800' : '#ff4d6d',
            isCrit ? 1.25 : 1.0
          );
        }
      },
      onAlienKilled: (alien, sx, sy) => {
        soundEngine.playExplosion(alien.kind === 'apex_leviathan');
        const pts = alien.kind === 'apex_leviathan' ? 500 : alien.kind === 'xenon_stalker' ? 180 : 100;
        soloRef.current.kills += 1;
        soloRef.current.score += pts;
        soloRef.current.ultCharge = Math.min(100, soloRef.current.ultCharge + 15);
        setSoloScore(soloRef.current.score);
        setSoloUlt(Math.round(soloRef.current.ultCharge));
        hud.spawnFloatingText(sx, sy - 20, `+${pts} ELIMINATED`, '#19ff8c', 1.2);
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
          s.shieldEnergy = Math.max(0, s.shieldEnergy - (payload.kind === 'energy_ball' ? 32 : 14));
          s.hp = Math.max(0, s.hp - chip);
          s.ultCharge = Math.min(100, s.ultCharge + 12);
          if (s.shieldEnergy <= 0) setShieldRef.current(false);
          hud.spawnFloatingText(
            window.innerWidth / 2,
            window.innerHeight * 0.45,
            `BLOCKED ${blocked}`,
            '#7df9ff',
            1.1
          );
        } else {
          soundEngine.playDamageTaken();
          engine.triggerScreenShake(payload.kind === 'energy_ball' ? 0.08 : 0.04);
          damageFlashRef.current = 1.0;
          s.hp = Math.max(0, s.hp - payload.damage);
          hud.spawnFloatingText(
            window.innerWidth / 2,
            window.innerHeight * 0.55,
            `-${payload.damage} HP`,
            '#ff2e63',
            1.2
          );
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
    let lastChargeUiPct = 0;

    const loop = (now: number) => {
      rafId = requestAnimationFrame(loop);
      const dt = Math.min(0.05, (now - lastTime) / 1000);
      lastTime = now;
      const elapsed = (now - startTime) / 1000;

      // Weapon cooling & continuous fire
      if (weaponHeatRef.current > 0) {
        weaponHeatRef.current = Math.max(0, weaponHeatRef.current - dt * (overheatedRef.current ? 0.45 : 0.32));
        if (overheatedRef.current && weaponHeatRef.current <= 0.15) {
          overheatedRef.current = false;
        }
      }
      engine.setWeaponHeat(weaponHeatRef.current);

      if (firingHeldRef.current) {
        fireBlasterRef.current();
      }

      // Charging Energy Ball update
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

      // Energy cooldown gauge
      const orbElapsed = now - lastEnergyCastAtRef.current;
      setEnergyCooldownFrac(orbElapsed < 1300 ? 1 - orbElapsed / 1300 : 0);

      // Solo shield energy & wave transitions
      if (mode === 'solo' && !soloRef.current.ended) {
        const s = soloRef.current;
        if (shieldActiveRef.current) {
          s.shieldEnergy = Math.max(0, s.shieldEnergy - dt * 22);
          if (s.shieldEnergy <= 0) setShieldRef.current(false);
        } else {
          s.shieldEnergy = Math.min(100, s.shieldEnergy + dt * 15);
        }
        setSoloShieldEnergy(Math.round(s.shieldEnergy));

        if (engine.getActiveAliensCount() === 0 && !s.spawningWave) {
          s.spawningWave = true;
          s.wave += 1;
          setSoloWave(s.wave);
          s.nextWaveTimeout = window.setTimeout(() => {
            if (!soloRef.current.ended) spawnSoloWaveRef.current(s.wave);
          }, 1500);
        }
      }

      // PvP Holo-Bots sync & MediaPipe live person detection (~24Hz detection throttle)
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

        if (
          detectorRef.current?.isReady() &&
          videoRef.current &&
          now - lastDetectMs >= 42
        ) {
          lastDetectMs = now;
          const opps = currentRoom.players.filter(
            (p) =>
              p.id !== myId &&
              (currentRoom.settings.teamMode !== 'teams' || p.team !== myServerPlayer?.team)
          );
          const people = detectorRef.current.detectFrame(
            videoRef.current,
            now,
            window.innerWidth,
            window.innerHeight,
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
        width: window.innerWidth,
        height: window.innerHeight,
        simulatedCamera: simCameraRef.current,
        aimX: aimRef.current.x,
        aimY: aimRef.current.y,
        weaponHeat: weaponHeatRef.current,
        energyCharge: chargingRef.current.active ? chargeRatioRef.current : 0,
        shieldEnergy: curShieldEnergy,
        shieldActive: shieldActiveRef.current,
        targets,
        projectedEntities,
        damageFlash: damageFlashRef.current,
        incomingWarning: Date.now() < incomingWarnUntilRef.current,
      });

      if (isRecRef.current) {
        setRecSec(hud.getRecordingElapsedSec());
      }
    };

    rafId = requestAnimationFrame(loop);

    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', handleResize);
      if (soloRef.current.nextWaveTimeout) clearTimeout(soloRef.current.nextWaveTimeout);
      soundEngine.stopEnergyCharge();
      engine.dispose();
    };
  }, [mode]);

  // React to incoming PvP Hit events, Energy Ball attacks, & Shockwaves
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
        hud.spawnFloatingText(
          window.innerWidth / 2,
          window.innerHeight * 0.56,
          `-${latestHitEvent.damage} HP`,
          '#ff2e63',
          1.25
        );
      }
    } else if (latestHitEvent.attackerId === myId) {
      const targetBox = targetsRef.current.find((t) => t.id === latestHitEvent.targetId);
      const tx = targetBox ? targetBox.box.x + targetBox.box.width / 2 : aimRef.current.x;
      const ty = targetBox ? targetBox.box.y + 20 : aimRef.current.y - 20;
      if (latestHitEvent.blocked) {
        soundEngine.playShieldDeflect();
        hud.spawnFloatingText(tx, ty, 'SHIELD BLOCKED!', '#00f0ff', 1.05);
      } else if (latestHitEvent.eliminated) {
        soundEngine.playExplosion(true);
        hud.spawnFloatingText(tx, ty, `ELIMINATED +100`, '#19ff8c', 1.3);
      } else {
        hud.spawnFloatingText(
          tx,
          ty,
          latestHitEvent.isCrit ? `CRIT -${latestHitEvent.damage}` : `-${latestHitEvent.damage}`,
          latestHitEvent.isCrit ? '#ffb800' : '#ff4d6d',
          latestHitEvent.isCrit ? 1.25 : 1.05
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

  // Desktop keyboard controls (Q/Shift = Shield, E = Energy Ball, F = EMP, Space = Fire)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const k = e.key.toLowerCase();
      if (k === 'arrowleft' || k === 'a') {
        engineRef.current?.addLookDelta(-28, 0);
        return;
      }
      if (k === 'arrowright' || k === 'd') {
        engineRef.current?.addLookDelta(28, 0);
        return;
      }
      if (k === 'arrowup' || k === 'w') {
        engineRef.current?.addLookDelta(0, -24);
        return;
      }
      if (k === 'arrowdown' || k === 's') {
        engineRef.current?.addLookDelta(0, 24);
        return;
      }
      if (e.repeat) return;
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
      if (k === 'q' || k === 'shift') setShield(false);
      if (k === 'e') releaseEnergyCharge();
      if (k === ' ') firingHeldRef.current = false;
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [beginEnergyCharge, fireBlaster, releaseEnergyCharge, setShield, triggerEmpShockwave]);

  // Pointer aim & drag-look across battlefield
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
      <canvas ref={webglCanvasRef} className="ar-webgl" />
      <canvas ref={hudCanvasRef} className="ar-hud-canvas" />

      <div className="ar-ui-layer" style={{ display: 'flex', flexDirection: 'column', justifyContent: 'space-between', padding: 12 }}>
        {/* TOP HUD BAR */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10 }}>
          {/* Left Operator Vitals */}
          <div className="glass-panel" style={{ padding: '10px 14px', minWidth: 205 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
              <span className="font-display" style={{ fontSize: '0.72rem', fontWeight: 700, color: myPalette.hex }}>
                {playerName.toUpperCase()}
              </span>
              <span className="font-display" style={{ fontSize: '0.76rem', fontWeight: 800 }}>
                {Math.round(hp)} / {maxHp} HP
              </span>
            </div>
            <div style={{ width: '100%', height: 8, background: 'rgba(255,255,255,0.12)', marginBottom: 6 }}>
              <div
                style={{
                  width: `${Math.max(0, Math.min(100, (hp / Math.max(1, maxHp)) * 100))}%`,
                  height: '100%',
                  background: hp / maxHp > 0.5 ? '#19ff8c' : hp / maxHp > 0.25 ? '#ffb800' : '#ff2e63',
                  transition: 'width 0.14s ease',
                }}
              />
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.7rem', color: '#8bd8ff', marginBottom: 3 }}>
              <span>AEGIS SHIELD</span>
              <span>{Math.round(shieldEnergy)}%</span>
            </div>
            <div style={{ width: '100%', height: 5, background: 'rgba(255,255,255,0.1)' }}>
              <div
                style={{
                  width: `${Math.max(0, Math.min(100, shieldEnergy))}%`,
                  height: '100%',
                  background: '#00f0ff',
                  transition: 'width 0.1s linear',
                }}
              />
            </div>
          </div>

          {/* Center Match / Wave Telemetry */}
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6 }}>
            <div className="glass-panel" style={{ padding: '7px 16px', display: 'flex', alignItems: 'center', gap: 16 }}>
              {mode === 'solo' ? (
                <>
                  <div style={{ textAlign: 'center' }}>
                    <div style={{ fontSize: '0.62rem', color: 'var(--text-muted)' }}>WAVE</div>
                    <div className="font-display" style={{ fontSize: '1rem', fontWeight: 800, color: '#00f0ff' }}>
                      {String(soloWave).padStart(2, '0')}
                    </div>
                  </div>
                  <div style={{ textAlign: 'center' }}>
                    <div style={{ fontSize: '0.62rem', color: 'var(--text-muted)' }}>SCORE</div>
                    <div className="font-display" style={{ fontSize: '1rem', fontWeight: 800 }}>
                      {soloScore}
                    </div>
                  </div>
                </>
              ) : (
                <>
                  <div style={{ textAlign: 'center' }}>
                    <div style={{ fontSize: '0.62rem', color: 'var(--text-muted)' }}>ROOM {room?.code}</div>
                    <div className="font-display" style={{ fontSize: '1rem', fontWeight: 800, color: '#00f0ff' }}>
                      {Math.floor(matchSecondsLeft / 60)}:{String(matchSecondsLeft % 60).padStart(2, '0')}
                    </div>
                  </div>
                  <div style={{ textAlign: 'center' }}>
                    <div style={{ fontSize: '0.62rem', color: 'var(--text-muted)' }}>KILLS</div>
                    <div className="font-display" style={{ fontSize: '1rem', fontWeight: 800, color: '#19ff8c' }}>
                      {myPvpPlayer?.kills ?? 0}
                    </div>
                  </div>
                  <div style={{ textAlign: 'center' }}>
                    <div style={{ fontSize: '0.62rem', color: 'var(--text-muted)' }}>VISION AI</div>
                    <div className="font-display" style={{ fontSize: '0.78rem', fontWeight: 700, color: visionReady ? '#19ff8c' : '#ffb800' }}>
                      {visionReady ? 'LOCKED' : 'BOOT'}
                    </div>
                  </div>
                </>
              )}
            </div>

            {camNotice && (
              <div className="glass-panel" style={{ padding: '4px 10px', fontSize: '0.72rem', color: '#ffd480' }}>
                {camNotice}
              </div>
            )}

            {waveBanner && (
              <div
                className="font-display"
                style={{
                  padding: '6px 16px',
                  background: 'rgba(0, 240, 255, 0.16)',
                  border: '1px solid rgba(0, 240, 255, 0.5)',
                  fontSize: '0.8rem',
                  fontWeight: 800,
                  letterSpacing: '0.1em',
                }}
              >
                {waveBanner}
              </div>
            )}

            {killFeed.slice(0, 3).map((item) => (
              <div
                key={item.id}
                className="glass-panel"
                style={{ padding: '3px 10px', fontSize: '0.72rem', display: 'flex', gap: 6 }}
              >
                <span style={{ color: PLAYER_PALETTE[item.attackerColor].hex, fontWeight: 700 }}>
                  {item.attackerName}
                </span>
                <span style={{ color: 'var(--text-muted)' }}>[{item.weapon.toUpperCase()}]</span>
                <span style={{ color: PLAYER_PALETTE[item.targetColor].hex, fontWeight: 700 }}>
                  {item.targetName}
                </span>
              </div>
            ))}
          </div>

          {/* Right Quick Actions & Battle Recorder */}
          <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'flex-end', gap: 6 }}>
            <button
              type="button"
              className={`btn-tactical ${isRec ? 'btn-crimson' : 'btn-ghost'}`}
              style={{ padding: '8px 11px', fontSize: '0.72rem' }}
              onClick={toggleRecording}
              title="Record AR Battle Video"
            >
              {isRec ? <span className="rec-dot" /> : <Radio size={14} />}
              {isRec ? `REC ${recSec}s` : 'REC'}
            </button>

            {clipUrl && !isRec && (
              <a
                href={clipUrl}
                download={`aether-strike-${Date.now()}.webm`}
                className="btn-tactical"
                style={{ padding: '8px 11px', fontSize: '0.72rem', textDecoration: 'none' }}
              >
                <Download size={14} /> SAVE CLIP
              </a>
            )}

            {gyroNeedsPerm && (
              <button
                type="button"
                className="btn-tactical"
                style={{ padding: '8px 11px', fontSize: '0.72rem' }}
                onClick={requestIosGyro}
              >
                <Compass size={14} /> GYRO
              </button>
            )}

            <button
              type="button"
              className="btn-tactical btn-ghost"
              style={{ padding: '8px 10px' }}
              onClick={() => void bootCamera(facing === 'environment' ? 'user' : 'environment')}
              title="Switch Camera"
            >
              <Camera size={15} />
            </button>

            <button
              type="button"
              className="btn-tactical btn-ghost"
              style={{ padding: '8px 10px' }}
              onClick={() => {
                engineRef.current?.resetLook();
                aimRef.current = { x: window.innerWidth / 2, y: window.innerHeight / 2, hasPointer: false };
              }}
              title="Recenter Aim"
            >
              <Crosshair size={15} />
            </button>

            <button
              type="button"
              className="btn-tactical btn-ghost"
              style={{ padding: '8px 10px' }}
              onClick={() => {
                const next = !muted;
                setMuted(next);
                soundEngine.setMuted(next);
              }}
              title="Mute / Unmute"
            >
              {muted ? <VolumeX size={15} /> : <Volume2 size={15} />}
            </button>

            <button
              type="button"
              className="btn-tactical btn-crimson"
              style={{ padding: '8px 10px' }}
              onClick={onExit}
              title="Exit Arena"
            >
              <LogOut size={15} />
            </button>
          </div>
        </div>

        {/* Center Respawn Overlay if Eliminated in PvP */}
        {isEliminated && (
          <div style={{ alignSelf: 'center', textAlign: 'center' }} className="glass-panel chamfer-card">
            <div style={{ padding: '22px 34px' }}>
              <div className="font-display" style={{ fontSize: '1.25rem', fontWeight: 900, color: '#ff2e63', marginBottom: 6 }}>
                SYSTEM CRITICAL // ELIMINATED
              </div>
              <div style={{ color: '#c4d4ea', fontSize: '0.95rem' }}>
                REDEPLOYING IN <strong className="font-display">{respawnLeft}s</strong>
              </div>
            </div>
          </div>
        )}

        {/* BOTTOM COMBAT RIG */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', gap: 12 }}>
          {/* Left Thumb Zone: Defensive Shield + EMP Pulse */}
          <div style={{ display: 'flex', alignItems: 'flex-end', gap: 12 }}>
            <button
              type="button"
              className={`combat-pad-btn combat-pad-shield ${shieldActiveUi ? 'active' : ''}`}
              onPointerDown={(e) => {
                e.stopPropagation();
                soundEngine.unlock();
                setShield(!shieldActiveRef.current);
              }}
            >
              <Shield size={24} color={shieldActiveUi ? '#ffffff' : '#00f0ff'} />
              <span className="font-display" style={{ fontSize: '0.58rem', fontWeight: 700 }}>
                {shieldActiveUi ? 'SHIELD ON' : 'SHIELD [Q]'}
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
              <Zap size={20} color="#ffb800" />
              <span className="font-display" style={{ fontSize: '0.56rem', fontWeight: 700 }}>
                {ultCharge >= 100 ? 'EMP [F]' : `${Math.round(ultCharge)}%`}
              </span>
            </button>
          </div>

          {/* Bottom-Center: Live Person Track Tag Reassign Pills (3+ player helper) + Desktop Controls Hint */}
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6 }}>
            {mode === 'pvp' && detectedTrackInfo.length > 0 && (
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', justifyContent: 'center' }}>
                {detectedTrackInfo.map((info) => (
                  <button
                    key={info.trackId}
                    type="button"
                    className="btn-tactical btn-ghost"
                    style={{ padding: '4px 10px', fontSize: '0.68rem' }}
                    onClick={() => cycleTrackAssignment(info.trackId, info.assignedPlayerId)}
                    title="Tap to swap friend identity on this live person track"
                  >
                    TAG: {info.assignedName} ↻
                  </button>
                ))}
              </div>
            )}
            <div
              className="glass-panel"
              style={{ padding: '4px 12px', fontSize: '0.72rem', color: 'var(--text-muted)', letterSpacing: '0.04em' }}
            >
              L-CLICK/TAP: FIRE • R-CLICK/HOLD E: ENERGY ORB • Q/SHIFT: SHIELD • DRAG: PAN 360°
            </div>
          </div>

          {/* Right Thumb Zone: Energy Ball Attack + Rapid Rail-Carbine */}
          <div style={{ display: 'flex', alignItems: 'flex-end', gap: 12 }}>
            <button
              type="button"
              className="combat-pad-btn combat-pad-orb"
              onPointerDown={(e) => {
                e.stopPropagation();
                soundEngine.unlock();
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
              <Sparkles size={22} color="#7df9ff" />
              <span className="font-display" style={{ fontSize: '0.56rem', fontWeight: 700 }}>
                {chargePct > 0 ? `${chargePct}%` : 'ORB [E]'}
              </span>
            </button>

            <button
              type="button"
              className="combat-pad-btn combat-pad-fire"
              onPointerDown={(e) => {
                e.stopPropagation();
                soundEngine.unlock();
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
              <Flame size={28} color="#ff4d6d" />
              <span className="font-display" style={{ fontSize: '0.64rem', fontWeight: 800 }}>
                FIRE
              </span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
