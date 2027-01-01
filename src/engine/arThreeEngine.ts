import * as THREE from 'three';
import { PLAYER_PALETTE, type PlayerColorKey } from '../../shared/protocol';
import {
  SKIN_CATALOG,
  WEAPON_CATALOG,
  type SkinId,
  type SkinSpec,
  type WeaponId,
} from '../game/arsenal';
import {
  createBrushedTitaniumTexture,
  createCarbonMetalTexture,
  createChitinTexture,
  createEnergyBallMaterial,
  createGlowSpriteTexture,
  createHexShieldMaterial,
  createMuzzleFlareTexture,
  createTacticalEnvMap,
} from './proceduralTextures';

export type AlienKind = 'wraith_drone' | 'xenon_stalker' | 'apex_leviathan';

export interface AlienTrailPoint {
  x: number;
  z: number;
}

export interface AlienEntity {
  id: string;
  kind: AlienKind;
  name: string;
  mesh: THREE.Group;
  coreMat: THREE.MeshStandardMaterial;
  armorMat: THREE.MeshStandardMaterial;
  glowSprite: THREE.Sprite;
  shieldMesh?: THREE.Mesh;
  shieldMat?: THREE.ShaderMaterial;
  spinRings: THREE.Mesh[];
  blades: THREE.Mesh[];
  hp: number;
  maxHp: number;
  shieldHp: number;
  maxShieldHp: number;
  yaw: number;
  pitch: number;
  basePitch: number;
  distance: number;
  baseDistance: number;
  orbitSpeed: number;
  bobPhase: number;
  attackTimer: number;
  attackFlash: number;
  hitFlash: number;
  radiusWorld: number;
  trail: AlienTrailPoint[];
  trailTimer: number;
  smokeTimer: number;
}

export interface ProjectedEntityHud {
  id: string;
  kind: 'alien' | 'holobot';
  alienKind?: AlienKind;
  name: string;
  screenX: number;
  screenY: number;
  width: number;
  height: number;
  visible: boolean;
  hp: number;
  maxHp: number;
  shieldActive: boolean;
  shieldHp: number;
  maxShieldHp: number;
  distance: number;
  bearingRad: number; // relative to view forward (-PI..PI)
  worldBearingRad: number; // absolute world yaw
  worldX: number;
  worldZ: number;
  isBoss: boolean;
  colorHex: string;
  attackFlash: number;
  trail: AlienTrailPoint[];
}

export interface RadarIncomingBlip {
  id: string;
  x: number;
  z: number;
  isEnergyBall: boolean;
  colorHex: string;
  progress: number; // 0..1 from spawn to player
}

export interface EnemyAttackCallbackPayload {
  kind: 'plasma_bolt' | 'energy_ball';
  damage: number;
  fromName: string;
  colorHex: string;
  projectileId: string;
}

export interface HoloBotConfig {
  id: string;
  name: string;
  color: PlayerColorKey;
  hp: number;
  maxHp: number;
  shieldActive: boolean;
  alive: boolean;
}

interface WeaponRigParts {
  id: WeaponId;
  root: THREE.Group;
  slide: THREE.Group;
  spinParts: THREE.Object3D[];
  pumpPart?: THREE.Object3D;
  muzzleAnchor: THREE.Object3D;
  ejectAnchor: THREE.Object3D;
  bodyMats: THREE.MeshStandardMaterial[];
  trimMats: THREE.MeshStandardMaterial[];
  accentMats: THREE.MeshStandardMaterial[];
  heatMat: THREE.MeshStandardMaterial;
  diegeticHeatBar: THREE.Mesh;
  diegeticHeatMat: THREE.MeshBasicMaterial;
  laserLine: THREE.Mesh;
  laserMat: THREE.MeshBasicMaterial;
  basePos: THREE.Vector3;
  baseRot: THREE.Euler;
}

interface ActiveProjectile {
  id: string;
  mesh: THREE.Group;
  shaderMat?: THREE.ShaderMaterial;
  velocity: THREE.Vector3;
  origin: THREE.Vector3;
  age: number;
  maxAge: number;
  isFriendly: boolean;
  isEnergyBall: boolean;
  damage: number;
  splashRadius: number;
  shieldMult: number;
  colorHex: string;
  fromName?: string;
  onResolveHit?: (
    alien: AlienEntity,
    damage: number,
    isCrit: boolean,
    screenX: number,
    screenY: number,
    isSplash?: boolean
  ) => void;
}

interface SparkParticle {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  age: number;
  maxAge: number;
  rotSpeed: THREE.Vector3;
  gravity: number;
}

interface LaserBeam {
  group: THREE.Group;
  coreMat: THREE.MeshBasicMaterial;
  glowMat: THREE.MeshBasicMaterial;
  age: number;
  maxAge: number;
}

interface ShockwaveRing {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  age: number;
  maxAge: number;
  maxScale: number;
}

interface HoloBotVisual {
  id: string;
  config: HoloBotConfig;
  group: THREE.Group;
  shieldMesh: THREE.Mesh;
  shieldMat: THREE.ShaderMaterial;
  yaw: number;
  distance: number;
  strafePhase: number;
  strafeSpeed: number;
}

function wrapAngle(a: number): number {
  let out = a;
  while (out > Math.PI) out -= Math.PI * 2;
  while (out < -Math.PI) out += Math.PI * 2;
  return out;
}

export class ArThreeEngine {
  private canvas: HTMLCanvasElement;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private envMap: THREE.Texture;

  // Textures
  private carbonTex: THREE.CanvasTexture;
  private brushedTex: THREE.CanvasTexture;
  private chitinTex: THREE.CanvasTexture;
  private glowTex: THREE.CanvasTexture;
  private flareTex: THREE.CanvasTexture;

  // Shared Geometries for crisp low-overhead particles
  private sparkGeo = new THREE.OctahedronGeometry(0.055, 0);
  private casingGeo = new THREE.BoxGeometry(0.016, 0.012, 0.042);

  // Weapon system
  private weaponAnchor: THREE.Group;
  private weaponRigs = new Map<WeaponId, WeaponRigParts>();
  private currentWeaponId: WeaponId = 'rail_carbine';
  private currentSkinId: SkinId = 'obsidian';
  private activeRig!: WeaponRigParts;
  private muzzleFlashGroup: THREE.Group;
  private muzzleFlareSprite: THREE.Sprite;
  private muzzleRingMesh: THREE.Mesh;
  private muzzleRingMat: THREE.MeshBasicMaterial;
  private muzzleLight: THREE.PointLight;
  private muzzleFlashTimer = 0;

  // Procedural FPS weapon kinematics state
  private aimNdc = new THREE.Vector2(0, 0);
  private smoothAimNdc = new THREE.Vector2(0, 0);
  private prevCamYaw = 0;
  private prevCamPitch = 0;
  private swayOffset = new THREE.Vector3();
  private swayRot = new THREE.Vector3();
  private strafeInput = new THREE.Vector2(0, 0);
  private recoilOffset = 0;
  private recoilPitch = 0;
  private recoilRoll = 0;
  private recoilYaw = 0;
  private pumpCycle = 0;
  private swapPhase = 0; // 0 = ready, >0 dipping/rising animation
  private pendingSwap?: { weaponId: WeaponId; skinId: SkinId };
  private weaponHeat = 0;
  private isOverheated = false;
  private ventSparkTimer = 0;
  private spinVelocity = 0;

  // Charging Energy Ball in left emitter
  private chargeGroup: THREE.Group;
  private chargeMat: THREE.ShaderMaterial;
  private chargeGlow: THREE.Sprite;
  private chargeRings: THREE.Mesh[] = [];
  private currentCharge = 0;
  private isCharging = false;

  // Player Defensive Shield dome
  private playerShieldMesh: THREE.Mesh;
  private playerShieldMat: THREE.ShaderMaterial;
  private playerShieldOpacity = 0;
  private playerShieldActive = false;
  private playerShieldPulse = 0;

  // Smooth 360° AR Camera Tracking (Quaternion Fusion + Adaptive SLERP + Inertial Drag)
  private targetLookYaw = 0;
  private targetLookPitch = 0;
  private lookYaw = 0;
  private lookPitch = 0;
  private lookYawVel = 0;
  private lookPitchVel = 0;
  private gyroEnabled = false;
  private gyroCalibQuatInv = new THREE.Quaternion();
  private hasGyroCalib = false;
  private rawGyroQuat = new THREE.Quaternion();
  private smoothGyroQuat = new THREE.Quaternion();
  private baseGyroForward = new THREE.Vector3(0, 0, -1);
  private desiredCamQuat = new THREE.Quaternion();
  private smoothCamQuat = new THREE.Quaternion();
  private focusActive = false;
  private focusTargetYaw = 0;
  private focusTargetPitch = 0;
  private screenShake = 0;
  private paused = false;
  private isPortrait = false;
  private arSmoothFactor = 12.0; // adaptive 360° tracking responsiveness

  // 3D Ambient parallax dust field
  private dustPoints: THREE.Points;

  // World entities
  private aliens: AlienEntity[] = [];
  private holoBots = new Map<string, HoloBotVisual>();
  private projectiles: ActiveProjectile[] = [];
  private particles: SparkParticle[] = [];
  private beams: LaserBeam[] = [];
  private shockwaves: ShockwaveRing[] = [];
  private entityCounter = 1;

  // Callbacks
  private onEnemyAttack?: (payload: EnemyAttackCallbackPayload) => void;
  private onAlienKilled?: (alien: AlienEntity, screenX: number, screenY: number) => void;
  private onAlienDamaged?: (
    alien: AlienEntity,
    damage: number,
    isCrit: boolean,
    blocked: boolean,
    screenX: number,
    screenY: number,
    isSplash?: boolean
  ) => void;

  // Reusable math temporaries
  private readonly tmpVecA = new THREE.Vector3();
  private readonly tmpVecB = new THREE.Vector3();
  private readonly tmpEuler = new THREE.Euler(0, 0, 0, 'YXZ');
  private readonly tmpQuat = new THREE.Quaternion();
  private readonly zAxis = new THREE.Vector3(0, 0, 1);
  private readonly qFlipX = new THREE.Quaternion(-Math.sqrt(0.5), 0, 0, Math.sqrt(0.5));
  private readonly qScreen = new THREE.Quaternion();

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      alpha: true,
      antialias: true,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: true,
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.28;

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(62, 16 / 9, 0.05, 90);
    this.scene.add(this.camera);

    this.envMap = createTacticalEnvMap(this.renderer);
    this.scene.environment = this.envMap;

    this.carbonTex = createCarbonMetalTexture();
    this.brushedTex = createBrushedTitaniumTexture();
    this.chitinTex = createChitinTexture('#ff2e63');
    this.glowTex = createGlowSpriteTexture();
    this.flareTex = createMuzzleFlareTexture();

    // Rich three-point + hemisphere studio lighting for crisp metallic depth
    const hemi = new THREE.HemisphereLight(0xaadfff, 0x1a2233, 1.05);
    this.scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(0xf2faff, 2.5);
    keyLight.position.set(5, 8, 6);
    this.scene.add(keyLight);

    const rimCyan = new THREE.DirectionalLight(0x00e5ff, 1.65);
    rimCyan.position.set(-6, 3, -5);
    this.scene.add(rimCyan);

    const rimAmber = new THREE.DirectionalLight(0xff8c42, 0.9);
    rimAmber.position.set(6, -2, -4);
    this.scene.add(rimAmber);

    // 360° Ambient Depth Parallax Motes
    this.dustPoints = this.buildAmbientDustField();
    this.scene.add(this.dustPoints);

    // Weapon anchor attached to camera
    this.weaponAnchor = new THREE.Group();
    this.camera.add(this.weaponAnchor);

    // Shared muzzle flash FX attached to whichever weapon is active
    this.muzzleFlashGroup = new THREE.Group();
    this.muzzleFlareSprite = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: this.flareTex,
        color: 0x7df9ff,
        transparent: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    this.muzzleFlareSprite.scale.set(0.55, 0.55, 1);
    this.muzzleFlashGroup.add(this.muzzleFlareSprite);

    this.muzzleRingMat = new THREE.MeshBasicMaterial({
      color: 0x00f0ff,
      transparent: true,
      opacity: 0.9,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.muzzleRingMesh = new THREE.Mesh(
      new THREE.RingGeometry(0.04, 0.085, 24),
      this.muzzleRingMat
    );
    this.muzzleFlashGroup.add(this.muzzleRingMesh);

    this.muzzleLight = new THREE.PointLight(0x00f0ff, 0, 7);
    this.muzzleFlashGroup.add(this.muzzleLight);
    this.muzzleFlashGroup.visible = false;

    // Prebuild all 5 distinct weapon models for instant zero-lag switching!
    const allIds: WeaponId[] = [
      'rail_carbine',
      'pulse_shotgun',
      'vortex_smg',
      'omega_lance',
      'solar_nova',
    ];
    for (const wid of allIds) {
      const rig = this.buildWeaponModel(wid);
      rig.root.visible = wid === this.currentWeaponId;
      this.weaponRigs.set(wid, rig);
      this.weaponAnchor.add(rig.root);
    }
    this.activeRig = this.weaponRigs.get(this.currentWeaponId)!;
    this.activeRig.muzzleAnchor.add(this.muzzleFlashGroup);
    this.applyWeaponSkin(this.currentSkinId);

    // Build charging plasma singularity orb near left emitter
    this.chargeMat = createEnergyBallMaterial('#00f0ff');
    this.chargeGlow = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: this.glowTex,
        color: 0x00f0ff,
        transparent: true,
        opacity: 0.72,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    this.chargeGroup = this.buildChargeOrbGroup();
    this.chargeGroup.visible = false;
    this.camera.add(this.chargeGroup);

    // Build player Defensive Hex Shield dome right in front of visor
    this.playerShieldMat = createHexShieldMaterial('#00e5ff');
    const shieldGeo = new THREE.SphereGeometry(0.95, 36, 24, 0, Math.PI, 0.25, Math.PI - 0.5);
    this.playerShieldMesh = new THREE.Mesh(shieldGeo, this.playerShieldMat);
    this.playerShieldMesh.position.set(0, -0.02, -0.45);
    this.playerShieldMesh.rotation.y = Math.PI;
    this.playerShieldMesh.visible = false;
    this.camera.add(this.playerShieldMesh);

    this.resize(window.innerWidth, window.innerHeight);
  }

  private buildAmbientDustField(): THREE.Points {
    const count = 240;
    const pos = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      const theta = Math.random() * Math.PI * 2;
      const phi = (Math.random() - 0.35) * Math.PI * 0.72;
      const r = 6 + Math.random() * 24;
      pos[i * 3] = Math.sin(theta) * Math.cos(phi) * r;
      pos[i * 3 + 1] = Math.sin(phi) * r;
      pos[i * 3 + 2] = -Math.cos(theta) * Math.cos(phi) * r;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const mat = new THREE.PointsMaterial({
      size: 0.14,
      map: this.glowTex,
      color: 0x7df9ff,
      transparent: true,
      opacity: 0.42,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    return new THREE.Points(geo, mat);
  }

  private createWeaponMaterials(accentHex: string) {
    const bodyMat = new THREE.MeshStandardMaterial({
      color: 0x1f2630,
      metalness: 0.86,
      roughness: 0.3,
      bumpMap: this.carbonTex,
      bumpScale: 0.01,
    });
    const trimMat = new THREE.MeshStandardMaterial({
      color: 0x4b5869,
      metalness: 0.92,
      roughness: 0.22,
      bumpMap: this.brushedTex,
      bumpScale: 0.008,
    });
    const gripMat = new THREE.MeshStandardMaterial({
      color: 0x0f141a,
      metalness: 0.28,
      roughness: 0.78,
      bumpMap: this.carbonTex,
      bumpScale: 0.016,
    });
    const accentMat = new THREE.MeshStandardMaterial({
      color: accentHex,
      emissive: new THREE.Color(accentHex),
      emissiveIntensity: 2.1,
      metalness: 0.35,
      roughness: 0.18,
    });
    const heatMat = new THREE.MeshStandardMaterial({
      color: 0x00b4d8,
      emissive: new THREE.Color(0x0090cc),
      emissiveIntensity: 1.2,
      metalness: 0.65,
      roughness: 0.28,
    });
    return { bodyMat, trimMat, gripMat, accentMat, heatMat };
  }

  private addDiegeticHeatBar(parent: THREE.Group, y: number, z: number) {
    const backing = new THREE.Mesh(
      new THREE.PlaneGeometry(0.056, 0.012),
      new THREE.MeshBasicMaterial({ color: 0x070d16, transparent: true, opacity: 0.85 })
    );
    backing.position.set(0, y, z);
    parent.add(backing);

    const diegeticHeatMat = new THREE.MeshBasicMaterial({
      color: 0x00f0ff,
      transparent: true,
      opacity: 0.95,
    });
    const diegeticHeatBar = new THREE.Mesh(
      new THREE.PlaneGeometry(0.048, 0.006),
      diegeticHeatMat
    );
    diegeticHeatBar.position.set(0, y, z + 0.001);
    parent.add(diegeticHeatBar);
    return { diegeticHeatBar, diegeticHeatMat };
  }

  private addLaserLine(parent: THREE.Group, y: number, startZ: number, colorHex: string) {
    const laserMat = new THREE.MeshBasicMaterial({
      color: colorHex,
      transparent: true,
      opacity: 0.22,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const laserLine = new THREE.Mesh(
      new THREE.CylinderGeometry(0.0013, 0.0013, 14, 6),
      laserMat
    );
    laserLine.rotation.x = Math.PI / 2;
    laserLine.position.set(0, y, startZ - 7);
    parent.add(laserLine);
    return { laserLine, laserMat };
  }

  private buildWeaponModel(id: WeaponId): WeaponRigParts {
    const spec = WEAPON_CATALOG[id];
    const { bodyMat, trimMat, gripMat, accentMat, heatMat } = this.createWeaponMaterials(
      spec.tracerColor
    );

    const root = new THREE.Group();
    const slide = new THREE.Group();
    const spinParts: THREE.Object3D[] = [];
    let pumpPart: THREE.Object3D | undefined;
    const muzzleAnchor = new THREE.Object3D();
    const ejectAnchor = new THREE.Object3D();
    root.add(slide);

    let diegeticY = 0.088;
    let diegeticZ = 0.22;
    let laserY = -0.015;
    let laserStartZ = -0.45;
    let basePos = new THREE.Vector3(0.28, -0.26, -0.44);
    let baseRot = new THREE.Euler(0.02, 0.06, -0.02);

    if (id === 'rail_carbine') {
      // VX-9 Precision Rail-Carbine
      const receiver = new THREE.Mesh(new THREE.BoxGeometry(0.092, 0.112, 0.54), bodyMat);
      receiver.position.set(0, 0, -0.04);
      slide.add(receiver);

      const upperShroud = new THREE.Mesh(new THREE.BoxGeometry(0.082, 0.052, 0.62), trimMat);
      upperShroud.position.set(0, 0.068, -0.14);
      slide.add(upperShroud);

      const grip = new THREE.Mesh(new THREE.BoxGeometry(0.058, 0.16, 0.082), gripMat);
      grip.position.set(0, -0.11, 0.14);
      grip.rotation.x = 0.28;
      slide.add(grip);

      const foregrip = new THREE.Mesh(new THREE.BoxGeometry(0.044, 0.11, 0.062), gripMat);
      foregrip.position.set(0, -0.095, -0.17);
      foregrip.rotation.x = -0.22;
      slide.add(foregrip);

      for (const side of [-1, 1]) {
        const rail = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.036, 0.46), trimMat);
        rail.position.set(side * 0.034, 0.035, -0.41);
        slide.add(rail);
        for (let i = 0; i < 4; i++) {
          const fin = new THREE.Mesh(new THREE.BoxGeometry(0.016, 0.028, 0.03), heatMat);
          fin.position.set(side * 0.05, 0.02, -0.05 - i * 0.055);
          slide.add(fin);
        }
      }

      const plasmaCore = new THREE.Mesh(
        new THREE.CylinderGeometry(0.012, 0.012, 0.48, 12),
        accentMat
      );
      plasmaCore.rotation.x = Math.PI / 2;
      plasmaCore.position.set(0, 0.035, -0.39);
      slide.add(plasmaCore);

      // Holographic Reflex Optic
      const sightBase = new THREE.Mesh(new THREE.BoxGeometry(0.062, 0.014, 0.095), bodyMat);
      sightBase.position.set(0, 0.102, -0.03);
      const hoodL = new THREE.Mesh(new THREE.BoxGeometry(0.008, 0.048, 0.072), bodyMat);
      hoodL.position.set(-0.027, 0.128, -0.03);
      const hoodR = hoodL.clone();
      hoodR.position.x = 0.027;
      const hoodTop = new THREE.Mesh(new THREE.BoxGeometry(0.062, 0.008, 0.072), trimMat);
      hoodTop.position.set(0, 0.152, -0.03);
      const holoRing = new THREE.Mesh(
        new THREE.RingGeometry(0.005, 0.008, 16),
        new THREE.MeshBasicMaterial({ color: spec.tracerColor, side: THREE.DoubleSide })
      );
      holoRing.position.set(0, 0.128, -0.028);
      slide.add(sightBase, hoodL, hoodR, hoodTop, holoRing);

      muzzleAnchor.position.set(0, 0.035, -0.66);
      ejectAnchor.position.set(0.065, 0.045, 0.02);
      diegeticY = 0.062;
      diegeticZ = 0.232;
      laserStartZ = -0.6;
    } else if (id === 'pulse_shotgun') {
      // K-44 Wide Quad-Choke Breacher Shotgun
      const receiver = new THREE.Mesh(new THREE.BoxGeometry(0.142, 0.126, 0.44), bodyMat);
      receiver.position.set(0, 0, -0.02);
      slide.add(receiver);

      const shroud = new THREE.Mesh(new THREE.BoxGeometry(0.152, 0.056, 0.48), trimMat);
      shroud.position.set(0, 0.064, -0.14);
      slide.add(shroud);

      // Quad thick plasma choke barrels
      const offsets: Array<[number, number]> = [
        [-0.036, 0.028],
        [0.036, 0.028],
        [-0.036, -0.022],
        [0.036, -0.022],
      ];
      for (const [ox, oy] of offsets) {
        const brl = new THREE.Mesh(
          new THREE.CylinderGeometry(0.021, 0.024, 0.38, 10),
          trimMat
        );
        brl.rotation.x = Math.PI / 2;
        brl.position.set(ox, oy, -0.36);
        slide.add(brl);

        const tip = new THREE.Mesh(
          new THREE.TorusGeometry(0.021, 0.004, 8, 16),
          accentMat
        );
        tip.position.set(ox, oy, -0.55);
        slide.add(tip);
      }

      // Movable pump foregrip
      const pump = new THREE.Group();
      const pumpBody = new THREE.Mesh(new THREE.BoxGeometry(0.132, 0.072, 0.18), gripMat);
      pumpBody.position.set(0, -0.076, -0.25);
      const pumpRail = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.018, 0.16), heatMat);
      pumpRail.position.set(0, -0.048, -0.25);
      pump.add(pumpBody, pumpRail);
      slide.add(pump);
      pumpPart = pump;

      const grip = new THREE.Mesh(new THREE.BoxGeometry(0.068, 0.165, 0.09), gripMat);
      grip.position.set(0, -0.11, 0.13);
      grip.rotation.x = 0.32;
      slide.add(grip);

      // Machined upper picatinny rib & sleek low-profile fiber sights
      const topRib = new THREE.Mesh(new THREE.BoxGeometry(0.056, 0.016, 0.42), bodyMat);
      topRib.position.set(0, 0.098, -0.14);
      slide.add(topRib);

      for (let r = 0; r < 5; r++) {
        const notch = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.008, 0.018), trimMat);
        notch.position.set(0, 0.107, -0.3 + r * 0.065);
        slide.add(notch);
      }

      const ironL = new THREE.Mesh(new THREE.BoxGeometry(0.009, 0.016, 0.03), accentMat);
      ironL.position.set(-0.028, 0.111, -0.02);
      const ironR = ironL.clone();
      ironR.position.x = 0.028;
      const frontBead = new THREE.Mesh(new THREE.BoxGeometry(0.01, 0.014, 0.024), accentMat);
      frontBead.position.set(0, 0.112, -0.34);
      slide.add(ironL, ironR, frontBead);

      muzzleAnchor.position.set(0, 0.005, -0.58);
      ejectAnchor.position.set(0.088, 0.04, 0.0);
      diegeticY = 0.064;
      diegeticZ = 0.205;
      laserY = -0.06;
      laserStartZ = -0.52;
      basePos = new THREE.Vector3(0.29, -0.28, -0.43);
    } else if (id === 'vortex_smg') {
      // Z-7 Compact Bullpup Twin-Drum SMG
      const body = new THREE.Mesh(new THREE.BoxGeometry(0.078, 0.128, 0.38), bodyMat);
      body.position.set(0, 0.01, -0.02);
      slide.add(body);

      const shroud = new THREE.Mesh(new THREE.BoxGeometry(0.086, 0.042, 0.42), trimMat);
      shroud.position.set(0, 0.082, -0.06);
      slide.add(shroud);

      // Spinning Twin Side Vortex Drums!
      for (const side of [-1, 1]) {
        const drum = new THREE.Group();
        drum.position.set(side * 0.068, -0.022, -0.08);
        const cyl = new THREE.Mesh(
          new THREE.CylinderGeometry(0.048, 0.048, 0.038, 16),
          trimMat
        );
        cyl.rotation.z = Math.PI / 2;
        drum.add(cyl);
        for (let k = 0; k < 4; k++) {
          const coil = new THREE.Mesh(
            new THREE.BoxGeometry(0.042, 0.012, 0.084),
            accentMat
          );
          coil.rotation.x = (k * Math.PI) / 4;
          drum.add(coil);
        }
        slide.add(drum);
        spinParts.push(drum);
      }

      const muzzleCollar = new THREE.Mesh(
        new THREE.CylinderGeometry(0.03, 0.026, 0.22, 12),
        heatMat
      );
      muzzleCollar.rotation.x = Math.PI / 2;
      muzzleCollar.position.set(0, 0.025, -0.29);
      slide.add(muzzleCollar);

      const grip = new THREE.Mesh(new THREE.BoxGeometry(0.052, 0.145, 0.072), gripMat);
      grip.position.set(0, -0.1, 0.1);
      grip.rotation.x = 0.24;
      slide.add(grip);

      // Micro holographic diamond sight
      const sightRing = new THREE.Mesh(
        new THREE.TorusGeometry(0.024, 0.004, 8, 4),
        trimMat
      );
      sightRing.position.set(0, 0.125, -0.06);
      const sightDot = new THREE.Mesh(
        new THREE.SphereGeometry(0.004, 8, 8),
        new THREE.MeshBasicMaterial({ color: spec.tracerColor })
      );
      sightDot.position.set(0, 0.125, -0.06);
      slide.add(sightRing, sightDot);

      muzzleAnchor.position.set(0, 0.025, -0.42);
      ejectAnchor.position.set(0.062, 0.065, 0.05);
      diegeticY = 0.068;
      diegeticZ = 0.175;
      laserStartZ = -0.38;
      basePos = new THREE.Vector3(0.25, -0.24, -0.4);
    } else if (id === 'omega_lance') {
      // OM-1 Extra-Long Anti-Materiel Rail Lance Sniper
      const receiver = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.12, 0.56), bodyMat);
      receiver.position.set(0, 0, -0.02);
      slide.add(receiver);

      // Long segmented split magnetic rails
      for (const side of [-1, 1]) {
        const longRail = new THREE.Mesh(
          new THREE.BoxGeometry(0.018, 0.044, 0.92),
          trimMat
        );
        longRail.position.set(side * 0.036, 0.032, -0.58);
        slide.add(longRail);
      }

      // Exposed glowing accelerator spine segments
      for (let i = 0; i < 6; i++) {
        const node = new THREE.Mesh(
          new THREE.BoxGeometry(0.046, 0.022, 0.072),
          i % 2 === 0 ? accentMat : heatMat
        );
        node.position.set(0, 0.032, -0.24 - i * 0.125);
        slide.add(node);
      }

      // Dual-ring elevated Sniper Scope
      const scopeTube = new THREE.Mesh(
        new THREE.CylinderGeometry(0.028, 0.032, 0.36, 16),
        bodyMat
      );
      scopeTube.rotation.x = Math.PI / 2;
      scopeTube.position.set(0, 0.128, -0.08);
      const lensRingF = new THREE.Mesh(
        new THREE.TorusGeometry(0.03, 0.004, 8, 20),
        accentMat
      );
      lensRingF.position.set(0, 0.128, -0.26);
      const lensRingB = new THREE.Mesh(
        new THREE.TorusGeometry(0.026, 0.004, 8, 20),
        trimMat
      );
      lensRingB.position.set(0, 0.128, 0.1);
      slide.add(scopeTube, lensRingF, lensRingB);

      const bipodMount = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.026, 0.12), gripMat);
      bipodMount.position.set(0, -0.068, -0.32);
      slide.add(bipodMount);

      const grip = new THREE.Mesh(new THREE.BoxGeometry(0.056, 0.17, 0.082), gripMat);
      grip.position.set(0, -0.115, 0.16);
      grip.rotation.x = 0.28;
      slide.add(grip);

      muzzleAnchor.position.set(0, 0.032, -1.06);
      ejectAnchor.position.set(0.066, 0.055, 0.04);
      diegeticY = 0.06;
      diegeticZ = 0.262;
      laserStartZ = -0.98;
      basePos = new THREE.Vector3(0.27, -0.25, -0.45);
      baseRot = new THREE.Euler(0.015, 0.045, -0.015);
    } else {
      // SN-X Solar Nova Cannon (heavy plasma containment launcher)
      const chassis = new THREE.Mesh(new THREE.BoxGeometry(0.155, 0.148, 0.5), bodyMat);
      chassis.position.set(0, -0.01, -0.04);
      slide.add(chassis);

      // Spinning plasma containment rings & core
      const coreMesh = new THREE.Mesh(new THREE.IcosahedronGeometry(0.058, 1), accentMat);
      coreMesh.position.set(0, 0.04, -0.34);
      slide.add(coreMesh);
      spinParts.push(coreMesh);

      for (let i = 0; i < 2; i++) {
        const ring = new THREE.Mesh(
          new THREE.TorusGeometry(0.095 + i * 0.018, 0.012, 8, 28),
          i === 0 ? trimMat : heatMat
        );
        ring.position.set(0, 0.04, -0.34);
        ring.rotation.x = i === 0 ? 0.8 : -0.7;
        ring.rotation.y = i * 1.1;
        slide.add(ring);
        spinParts.push(ring);
      }

      // Three outer accelerator cage rails
      for (let k = 0; k < 3; k++) {
        const a = (k * Math.PI * 2) / 3 + Math.PI / 6;
        const rail = new THREE.Mesh(new THREE.BoxGeometry(0.028, 0.028, 0.44), trimMat);
        rail.position.set(Math.cos(a) * 0.092, 0.04 + Math.sin(a) * 0.092, -0.38);
        slide.add(rail);
      }

      const muzzleFunnel = new THREE.Mesh(
        new THREE.TorusGeometry(0.095, 0.016, 10, 24),
        accentMat
      );
      muzzleFunnel.position.set(0, 0.04, -0.59);
      slide.add(muzzleFunnel);

      const grip = new THREE.Mesh(new THREE.BoxGeometry(0.072, 0.17, 0.095), gripMat);
      grip.position.set(0, -0.125, 0.14);
      grip.rotation.x = 0.28;
      slide.add(grip);

      muzzleAnchor.position.set(0, 0.04, -0.63);
      ejectAnchor.position.set(0.092, 0.05, 0.0);
      diegeticY = 0.068;
      diegeticZ = 0.215;
      laserY = -0.05;
      laserStartZ = -0.58;
      basePos = new THREE.Vector3(0.3, -0.29, -0.44);
    }

    const { diegeticHeatBar, diegeticHeatMat } = this.addDiegeticHeatBar(
      slide,
      diegeticY,
      diegeticZ
    );
    const { laserLine, laserMat } = this.addLaserLine(
      slide,
      laserY,
      laserStartZ,
      spec.tracerColor
    );

    slide.add(muzzleAnchor, ejectAnchor);
    root.position.copy(basePos);
    root.rotation.copy(baseRot);

    return {
      id,
      root,
      slide,
      spinParts,
      pumpPart,
      muzzleAnchor,
      ejectAnchor,
      bodyMats: [bodyMat],
      trimMats: [trimMat],
      accentMats: [accentMat],
      heatMat,
      diegeticHeatBar,
      diegeticHeatMat,
      laserLine,
      laserMat,
      basePos,
      baseRot,
    };
  }

  private buildChargeOrbGroup(): THREE.Group {
    const group = new THREE.Group();
    const core = new THREE.Mesh(new THREE.SphereGeometry(0.14, 28, 28), this.chargeMat);
    group.add(core);
    this.chargeGlow.scale.set(0.62, 0.62, 1);
    group.add(this.chargeGlow);

    for (let i = 0; i < 2; i++) {
      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(0.19, 0.008, 8, 36),
        new THREE.MeshBasicMaterial({
          color: i === 0 ? 0x00f0ff : 0xffffff,
          transparent: true,
          opacity: 0.88,
          blending: THREE.AdditiveBlending,
        })
      );
      ring.rotation.x = i === 0 ? 0.9 : -0.6;
      ring.rotation.y = i === 0 ? 0.4 : 1.1;
      group.add(ring);
      this.chargeRings.push(ring);
    }

    group.position.set(-0.24, -0.17, -0.78);
    return group;
  }

  // Public Weapon & Skin Controls
  setWeapon(weaponId: WeaponId, skinId: SkinId, instant = false) {
    if (!this.weaponRigs.has(weaponId)) return;
    if (instant || weaponId === this.currentWeaponId) {
      this.currentWeaponId = weaponId;
      this.currentSkinId = skinId;
      this.weaponRigs.forEach((rig, id) => {
        rig.root.visible = id === weaponId;
      });
      this.activeRig = this.weaponRigs.get(weaponId)!;
      this.activeRig.muzzleAnchor.add(this.muzzleFlashGroup);
      this.applyWeaponSkin(skinId);
      this.swapPhase = instant ? 0 : 0.45;
      return;
    }
    this.pendingSwap = { weaponId, skinId };
    this.swapPhase = 1.0;
  }

  applyWeaponSkin(skinId: SkinId) {
    this.currentSkinId = skinId;
    const skin: SkinSpec = SKIN_CATALOG[skinId] || SKIN_CATALOG.obsidian;
    const rig = this.activeRig;
    if (!rig) return;
    const spec = WEAPON_CATALOG[rig.id];
    const accent = skin.id === 'obsidian' ? spec.tracerColor : skin.accentHex;

    for (const m of rig.bodyMats) {
      m.color.set(skin.bodyHex);
      m.metalness = skin.metalness;
      m.roughness = skin.roughness;
    }
    for (const m of rig.trimMats) {
      m.color.set(skin.trimHex);
      m.metalness = Math.min(1, skin.metalness + 0.05);
      m.roughness = Math.max(0.1, skin.roughness - 0.05);
    }
    for (const m of rig.accentMats) {
      m.color.set(accent);
      m.emissive.set(accent);
      m.emissiveIntensity = 1.9 * skin.emissiveMult;
    }
    rig.laserMat.color.set(accent);
    this.muzzleFlareSprite.material.color.set(accent);
    this.muzzleRingMat.color.set(accent);
  }

  getActiveTracerColor(): string {
    const skin = SKIN_CATALOG[this.currentSkinId] || SKIN_CATALOG.obsidian;
    const spec = WEAPON_CATALOG[this.currentWeaponId];
    return skin.id === 'obsidian' ? spec.tracerColor : skin.accentHex;
  }

  setPaused(p: boolean) {
    this.paused = p;
  }

  setAimNdc(ndcX: number, ndcY: number) {
    this.aimNdc.set(
      THREE.MathUtils.clamp(ndcX, -0.95, 0.95),
      THREE.MathUtils.clamp(ndcY, -0.95, 0.95)
    );
  }

  setStrafeInput(x: number, y: number) {
    this.strafeInput.set(x, y);
  }

  setCallbacks(cbs: {
    onEnemyAttack?: (payload: EnemyAttackCallbackPayload) => void;
    onAlienKilled?: (alien: AlienEntity, screenX: number, screenY: number) => void;
    onAlienDamaged?: (
      alien: AlienEntity,
      damage: number,
      isCrit: boolean,
      blocked: boolean,
      screenX: number,
      screenY: number,
      isSplash?: boolean
    ) => void;
  }) {
    this.onEnemyAttack = cbs.onEnemyAttack;
    this.onAlienKilled = cbs.onAlienKilled;
    this.onAlienDamaged = cbs.onAlienDamaged;
  }

  resize(width: number, height: number) {
    if (width <= 0 || height <= 0) return;
    this.renderer.setSize(width, height, false);
    const aspect = width / height;
    this.isPortrait = aspect < 0.85;
    this.camera.aspect = aspect;
    // Widen vertical FOV smoothly on portrait phones so horizontal sightline stays wide!
    const targetFov = this.isPortrait
      ? THREE.MathUtils.clamp(62 + (0.95 - aspect) * 44, 62, 86)
      : height < 500 && width > height
        ? 58
        : 62;
    this.camera.fov = targetFov;
    this.camera.updateProjectionMatrix();

    // Keep the full 3D weapon clearly framed inside narrow portrait screens
    if (this.isPortrait) {
      this.weaponAnchor.position.set(-0.12, -0.05, -0.06);
      this.weaponAnchor.scale.setScalar(0.76);
    } else if (height < 500 && width > height) {
      this.weaponAnchor.position.set(-0.02, 0.02, 0.0);
      this.weaponAnchor.scale.setScalar(0.86);
    } else {
      this.weaponAnchor.position.set(0, 0, 0);
      this.weaponAnchor.scale.setScalar(1.0);
    }
  }

  /**
   * Full 360° DeviceOrientation Quaternion tracking with screen rotation compensation
   * and adaptive SLERP smoothing (kills jitter while remaining snappy on fast 360° turns).
   */
  applyGyroOrientation(alpha: number | null, beta: number | null, gamma: number | null = 0) {
    if (alpha === null || beta === null) return;
    const aRad = THREE.MathUtils.degToRad(alpha);
    const bRad = THREE.MathUtils.degToRad(beta);
    const gRad = THREE.MathUtils.degToRad(gamma ?? 0);

    const screenAngleDeg =
      (window.screen?.orientation?.angle ??
        (window as unknown as { orientation?: number }).orientation ??
        0) as number;
    const orientRad = THREE.MathUtils.degToRad(screenAngleDeg);

    // W3C Z-X'-Y'' intrinsic rotation converted cleanly to Three.js world frame
    const euler = new THREE.Euler(bRad, aRad, -gRad, 'YXZ');
    const q = new THREE.Quaternion().setFromEuler(euler);
    q.multiply(this.qFlipX);
    q.multiply(this.qScreen.setFromAxisAngle(this.zAxis, -orientRad));

    if (!this.hasGyroCalib) {
      this.hasGyroCalib = true;
      this.gyroEnabled = true;
      // Extract only initial horizontal yaw so horizon stays true in 360°!
      this.baseGyroForward.set(0, 0, -1).applyQuaternion(q);
      const initYaw = Math.atan2(this.baseGyroForward.x, -this.baseGyroForward.z);
      this.gyroCalibQuatInv.setFromAxisAngle(new THREE.Vector3(0, 1, 0), initYaw).invert();
      this.smoothGyroQuat.copy(this.gyroCalibQuatInv).multiply(q);
      this.rawGyroQuat.copy(this.smoothGyroQuat);
      return;
    }

    this.gyroEnabled = true;
    this.rawGyroQuat.copy(this.gyroCalibQuatInv).multiply(q);
  }

  /**
   * Inertial smooth look delta for mouse drag, touch swipe, and keyboard pan.
   */
  addLookDelta(dx: number, dy: number) {
    this.focusActive = false;
    const dYaw = -dx * 0.0036;
    const dPitch = -dy * 0.003;
    this.targetLookYaw += dYaw;
    this.targetLookPitch = THREE.MathUtils.clamp(this.targetLookPitch + dPitch, -0.88, 0.88);
    this.lookYawVel = THREE.MathUtils.clamp(this.lookYawVel + dYaw * 1.4, -0.18, 0.18);
    this.lookPitchVel = THREE.MathUtils.clamp(this.lookPitchVel + dPitch * 1.2, -0.14, 0.14);
  }

  /**
   * Smoothly turns 360° AR view toward a specific Alien or Holo-Bot when tapped on Live Map.
   */
  focusEntity(entityId: string): boolean {
    const alien = this.aliens.find((a) => a.id === entityId);
    if (alien) {
      const pos = alien.mesh.position;
      const yawTo = Math.atan2(-pos.x, -pos.z);
      const horiz = Math.hypot(pos.x, pos.z);
      const pitchTo = THREE.MathUtils.clamp(Math.atan2(pos.y, Math.max(0.1, horiz)), -0.7, 0.7);
      this.focusTargetYaw = this.lookYaw + wrapAngle(yawTo - this.lookYaw);
      this.focusTargetPitch = pitchTo;
      this.focusActive = true;
      return true;
    }
    const bot = this.holoBots.get(entityId);
    if (bot) {
      const pos = bot.group.position;
      const yawTo = Math.atan2(-pos.x, -pos.z);
      this.focusTargetYaw = this.lookYaw + wrapAngle(yawTo - this.lookYaw);
      this.focusTargetPitch = 0;
      this.focusActive = true;
      return true;
    }
    return false;
  }

  resetLook() {
    this.focusActive = false;
    this.targetLookYaw = 0;
    this.targetLookPitch = 0;
    this.lookYawVel = 0;
    this.lookPitchVel = 0;
    this.hasGyroCalib = false;
  }

  triggerScreenShake(amount = 0.04) {
    this.screenShake = Math.min(0.14, this.screenShake + amount);
  }

  setPlayerShield(active: boolean, colorHex = '#00e5ff') {
    this.playerShieldActive = active;
    this.playerShieldMat.uniforms.uColor.value.set(colorHex);
  }

  triggerShieldImpactPulse() {
    this.playerShieldPulse = 1.0;
  }

  setEnergyChargeState(charging: boolean, chargeRatio: number, colorHex = '#00f0ff') {
    this.isCharging = charging;
    this.currentCharge = THREE.MathUtils.clamp(chargeRatio, 0, 1);
    this.chargeMat.uniforms.uColor.value.set(colorHex);
    this.chargeGlow.material.color.set(colorHex);
  }

  setWeaponHeat(heat: number, overheated = false) {
    this.weaponHeat = THREE.MathUtils.clamp(heat, 0, 1);
    this.isOverheated = overheated;
  }

  /**
   * Spawns a complete Solo wave in a crisp, ordered, non-overlapping crescent formation
   * strictly inside the player's clear center combat zone!
   */
  spawnOrderedWave(wave: number): number {
    const isBossWave = wave % 3 === 0;
    const droneCount = Math.min(6, 3 + Math.floor(wave * 0.7));
    const stalkerCount = wave >= 2 ? Math.min(4, Math.floor(wave * 0.55)) : 0;

    let spawned = 0;

    // 1. Boss anchored high-center back echelon so minions flank cleanly
    if (isBossWave) {
      this.spawnAlien('apex_leviathan', wave, {
        yaw: 0,
        pitch: 0.21,
        distance: 13.0,
        orbitSpeed: 0.14,
      });
      spawned += 1;
    }

    // 2. Stalkers on symmetric mid-echelon flanks
    const yawSpread = this.isPortrait ? 0.62 : 1.0;
    for (let i = 0; i < stalkerCount; i++) {
      const frac = stalkerCount === 1 ? 0 : i / (stalkerCount - 1) - 0.5;
      const yaw =
        (frac * 1.15 + (stalkerCount % 2 === 0 && i >= stalkerCount / 2 ? 0.12 : -0.12)) *
        yawSpread;
      this.spawnAlien('xenon_stalker', wave, {
        yaw: THREE.MathUtils.clamp(yaw, -0.78, 0.78),
        pitch: 0.08 + (i % 2) * 0.06,
        distance: 10.6 + (i % 2) * 0.8,
        orbitSpeed: (i % 2 === 0 ? 1 : -1) * 0.16,
      });
      spawned += 1;
    }

    // 3. Drones evenly fanned across the clear upper/outer crescent arc
    for (let i = 0; i < droneCount; i++) {
      const frac = droneCount === 1 ? 0 : i / (droneCount - 1) - 0.5;
      const yaw = frac * 1.48 * yawSpread;
      const archPitch = 0.14 + (1 - Math.abs(frac) * 1.6) * 0.11;
      this.spawnAlien('wraith_drone', wave, {
        yaw,
        pitch: THREE.MathUtils.clamp(archPitch, 0.09, 0.28),
        distance: 8.6 + (i % 2) * 1.1,
        orbitSpeed: (i % 2 === 0 ? 1 : -1) * (0.18 + (i % 3) * 0.03),
      });
      spawned += 1;
    }

    return spawned;
  }

  /**
   * Builds a high-detail articulated biomech alien with soft additive glow aura & optional 3D hex shield.
   */
  spawnAlien(
    kind: AlienKind,
    wave: number,
    slot?: { yaw: number; pitch: number; distance: number; orbitSpeed: number }
  ): AlienEntity {
    const id = `alien-${this.entityCounter++}`;
    const group = new THREE.Group();

    const accentHex =
      kind === 'apex_leviathan' ? '#ff9f1c' : kind === 'xenon_stalker' ? '#ff2e63' : '#00e5ff';
    const accentColor = new THREE.Color(accentHex);

    const armorMat = new THREE.MeshStandardMaterial({
      color: kind === 'apex_leviathan' ? 0x222634 : 0x192030,
      metalness: 0.88,
      roughness: 0.24,
      bumpMap: this.chitinTex,
      bumpScale: 0.03,
    });
    const coreMat = new THREE.MeshStandardMaterial({
      color: accentColor,
      emissive: accentColor,
      emissiveIntensity: 2.6,
      metalness: 0.25,
      roughness: 0.16,
    });
    const darkMetalMat = new THREE.MeshStandardMaterial({
      color: 0x0c111a,
      metalness: 0.92,
      roughness: 0.3,
    });

    const spinRings: THREE.Mesh[] = [];
    const blades: THREE.Mesh[] = [];
    let maxHp = 85;
    let maxShieldHp = 0;
    let name = 'WRAITH-IX RECON';
    let baseDistance = slot?.distance ?? 8.8;
    let radiusWorld = 0.85;
    let glowSize = 1.9;

    if (kind === 'wraith_drone') {
      maxHp = 70 + wave * 14;
      name = 'WRAITH-IX RECON';
      radiusWorld = 0.85;
      glowSize = 1.85;

      const hull = new THREE.Mesh(new THREE.OctahedronGeometry(0.44, 1), armorMat);
      hull.scale.set(1.28, 0.72, 1.48);
      group.add(hull);

      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.16, 16, 16), coreMat);
      eye.position.set(0, 0.02, 0.52);
      group.add(eye);

      for (const side of [-1, 1]) {
        const wing = new THREE.Mesh(new THREE.BoxGeometry(0.78, 0.055, 0.38), armorMat);
        wing.position.set(side * 0.64, 0.04, -0.05);
        wing.rotation.z = side * -0.22;
        wing.rotation.y = side * 0.28;
        group.add(wing);

        const tip = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.048, 0.26), coreMat);
        tip.position.set(side * 0.98, -0.02, -0.14);
        group.add(tip);
        blades.push(wing);
      }

      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.66, 0.028, 10, 32), coreMat);
      ring.rotation.x = Math.PI / 2;
      group.add(ring);
      spinRings.push(ring);
    } else if (kind === 'xenon_stalker') {
      maxHp = 145 + wave * 24;
      maxShieldHp = wave >= 4 ? 45 : 0;
      name = 'XENON VANGUARD';
      baseDistance = slot?.distance ?? 10.6;
      radiusWorld = 1.08;
      glowSize = 2.4;

      const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.2, 0.94, 8), armorMat);
      group.add(torso);
      const ribCore = new THREE.Mesh(new THREE.OctahedronGeometry(0.27, 1), coreMat);
      ribCore.position.set(0, 0.1, 0.2);
      group.add(ribCore);

      const head = new THREE.Mesh(new THREE.ConeGeometry(0.26, 0.56, 6), armorMat);
      head.rotation.x = Math.PI / 2 + 0.3;
      head.position.set(0, 0.68, 0.14);
      group.add(head);

      for (const side of [-1, 1]) {
        const visor = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.036, 0.08), coreMat);
        visor.position.set(side * 0.1, 0.68, 0.27);
        visor.rotation.z = side * -0.25;
        group.add(visor);

        const pauldron = new THREE.Mesh(new THREE.BoxGeometry(0.35, 0.24, 0.38), armorMat);
        pauldron.position.set(side * 0.46, 0.38, 0);
        pauldron.rotation.z = side * -0.35;
        group.add(pauldron);

        const scythe = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.92, 0.18), darkMetalMat);
        scythe.position.set(side * 0.65, -0.05, 0.16);
        scythe.rotation.z = side * 0.24;
        const edge = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.84, 0.06), coreMat);
        edge.position.set(side * -0.045, 0, 0.075);
        scythe.add(edge);
        group.add(scythe);
        blades.push(scythe);
      }
    } else {
      // APEX LEVIATHAN BOSS
      maxHp = 520 + wave * 95;
      maxShieldHp = 160;
      name = 'APEX LEVIATHAN';
      baseDistance = slot?.distance ?? 13.0;
      radiusWorld = 1.75;
      glowSize = 4.2;

      const coreSphere = new THREE.Mesh(new THREE.IcosahedronGeometry(0.72, 1), coreMat);
      group.add(coreSphere);

      const shell = new THREE.Mesh(new THREE.DodecahedronGeometry(0.95, 0), armorMat);
      shell.scale.set(1.18, 0.92, 1.18);
      group.add(shell);

      for (let i = 0; i < 2; i++) {
        const ring = new THREE.Mesh(
          new THREE.TorusGeometry(1.42 + i * 0.34, 0.06, 10, 40),
          i === 0 ? armorMat : coreMat
        );
        ring.rotation.x = i === 0 ? 0.55 : -0.6;
        ring.rotation.y = i * 0.9;
        group.add(ring);
        spinRings.push(ring);
      }

      for (const side of [-1, 1]) {
        const cannon = new THREE.Mesh(
          new THREE.CylinderGeometry(0.15, 0.19, 1.16, 8),
          darkMetalMat
        );
        cannon.rotation.x = Math.PI / 2;
        cannon.position.set(side * 1.2, -0.1, 0.25);
        const muzzle = new THREE.Mesh(
          new THREE.CylinderGeometry(0.11, 0.11, 0.14, 8),
          coreMat
        );
        muzzle.rotation.x = Math.PI / 2;
        muzzle.position.set(side * 1.2, -0.1, 0.85);
        group.add(cannon, muzzle);
        blades.push(cannon);
      }
    }

    // Additive soft HDR glow aura sprite behind every alien core for instant readability!
    const glowSprite = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: this.glowTex,
        color: accentHex,
        transparent: true,
        opacity: kind === 'apex_leviathan' ? 0.52 : 0.38,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    glowSprite.scale.set(glowSize, glowSize, 1);
    glowSprite.position.set(0, 0.08, -0.05);
    group.add(glowSprite);

    // Optional visible 3D Hex Energy Shield Dome on shielded units
    let shieldMesh: THREE.Mesh | undefined;
    let shieldMat: THREE.ShaderMaterial | undefined;
    if (maxShieldHp > 0) {
      shieldMat = createHexShieldMaterial(accentHex);
      shieldMesh = new THREE.Mesh(
        new THREE.SphereGeometry(radiusWorld * 1.18, 24, 18),
        shieldMat
      );
      group.add(shieldMesh);
    }

    const yaw = slot?.yaw ?? (Math.random() - 0.5) * 1.3;
    const basePitch = slot?.pitch ?? 0.16;
    const entity: AlienEntity = {
      id,
      kind,
      name,
      mesh: group,
      coreMat,
      armorMat,
      glowSprite,
      shieldMesh,
      shieldMat,
      spinRings,
      blades,
      hp: maxHp,
      maxHp,
      shieldHp: maxShieldHp,
      maxShieldHp,
      yaw: this.lookYaw + yaw,
      pitch: basePitch,
      basePitch,
      distance: baseDistance,
      baseDistance,
      orbitSpeed: slot?.orbitSpeed ?? (Math.random() > 0.5 ? 1 : -1) * 0.18,
      bobPhase: Math.random() * Math.PI * 2,
      attackTimer: 2.9 + Math.random() * 2.5,
      attackFlash: 0,
      hitFlash: 0,
      radiusWorld,
      trail: [],
      trailTimer: 0,
      smokeTimer: 0,
    };

    this.updateAlienPosition(entity);
    entity.trail.push({ x: entity.mesh.position.x, z: entity.mesh.position.z });
    this.scene.add(group);
    this.aliens.push(entity);
    return entity;
  }

  private updateAlienPosition(a: AlienEntity) {
    const cosP = Math.cos(a.pitch);
    a.mesh.position.set(
      Math.sin(a.yaw) * cosP * a.distance,
      Math.sin(a.pitch) * a.distance + 0.22,
      -Math.cos(a.yaw) * cosP * a.distance
    );
    a.mesh.lookAt(0, 0, 0);
  }

  clearAliens() {
    for (const a of this.aliens) {
      this.scene.remove(a.mesh);
    }
    this.aliens = [];
  }

  syncHoloBots(bots: HoloBotConfig[]) {
    const activeIds = new Set(bots.map((b) => b.id));
    for (const [id, vis] of this.holoBots.entries()) {
      if (!activeIds.has(id)) {
        this.scene.remove(vis.group);
        this.holoBots.delete(id);
      }
    }

    bots.forEach((bot, idx) => {
      let vis = this.holoBots.get(bot.id);
      const palette = PLAYER_PALETTE[bot.color] || PLAYER_PALETTE.crimson;
      if (!vis) {
        const group = new THREE.Group();
        const bodyMat = new THREE.MeshStandardMaterial({
          color: 0x151c28,
          metalness: 0.85,
          roughness: 0.25,
          emissive: new THREE.Color(palette.hex),
          emissiveIntensity: 0.35,
          transparent: true,
          opacity: 0.92,
        });
        const visorMat = new THREE.MeshStandardMaterial({
          color: palette.hex,
          emissive: new THREE.Color(palette.hex),
          emissiveIntensity: 2.3,
        });

        const torso = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.72, 0.32), bodyMat);
        torso.position.y = 0.05;
        const chestCore = new THREE.Mesh(new THREE.OctahedronGeometry(0.11, 0), visorMat);
        chestCore.position.set(0, 0.14, 0.17);
        const head = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.32, 0.28), bodyMat);
        head.position.y = 0.62;
        const visor = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.075, 0.05), visorMat);
        visor.position.set(0, 0.64, 0.14);

        const armL = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.62, 0.18), bodyMat);
        armL.position.set(-0.4, 0.05, 0);
        const armR = armL.clone();
        armR.position.x = 0.4;

        const legs = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.78, 0.26), bodyMat);
        legs.position.y = -0.72;

        const shieldMat = createHexShieldMaterial(palette.hex);
        const shieldMesh = new THREE.Mesh(new THREE.SphereGeometry(0.95, 28, 20), shieldMat);
        shieldMesh.position.y = -0.05;
        shieldMesh.visible = false;

        group.add(torso, chestCore, head, visor, armL, armR, legs, shieldMesh);
        this.scene.add(group);

        vis = {
          id: bot.id,
          config: bot,
          group,
          shieldMesh,
          shieldMat,
          yaw: (idx % 2 === 0 ? -0.35 : 0.35) + (idx * 0.12 - 0.06),
          distance: 5.8 + idx * 1.1,
          strafePhase: idx * 2.1,
          strafeSpeed: 0.55 + idx * 0.12,
        };
        this.holoBots.set(bot.id, vis);
      }
      vis.config = bot;
      vis.group.visible = bot.alive;
    });
  }

  /**
   * Fires the currently equipped weapon with unique pellet count, projectile type, recoil, casing eject,
   * muzzle flare, and dual-core laser beams!
   */
  fireEquippedWeapon({
    ndcX,
    ndcY,
    weaponId,
    damagePerHit,
    colorHex,
    onAlienHit,
  }: {
    ndcX: number;
    ndcY: number;
    weaponId: WeaponId;
    damagePerHit: number;
    colorHex: string;
    onAlienHit?: (
      alien: AlienEntity,
      damage: number,
      isCrit: boolean,
      sx: number,
      sy: number,
      isSplash?: boolean
    ) => void;
  }): { hitAlien: AlienEntity | null; isCrit: boolean; hitIncomingId: string | null } {
    const spec = WEAPON_CATALOG[weaponId];

    // Gun movement kickback + weapon-specific roll/pump/spin
    this.recoilOffset = Math.min(0.22, this.recoilOffset + spec.recoilZ);
    this.recoilPitch = Math.min(0.22, this.recoilPitch + spec.recoilPitch);
    this.recoilRoll += (Math.random() > 0.5 ? 1 : -1) * spec.recoilRoll;
    this.recoilYaw += (Math.random() - 0.5) * 0.025;
    this.triggerScreenShake(spec.screenShake);
    this.spinVelocity = Math.min(26, this.spinVelocity + (weaponId === 'vortex_smg' ? 9 : 14));
    if (weaponId === 'pulse_shotgun') {
      this.pumpCycle = 1.0;
    }

    // Crisp muzzle flare sprite + shock ring + dynamic light
    this.muzzleFlashTimer = weaponId === 'omega_lance' ? 0.1 : 0.06;
    this.muzzleFlashGroup.visible = true;
    this.muzzleFlashGroup.rotation.z = Math.random() * Math.PI;
    const flareScale =
      weaponId === 'pulse_shotgun'
        ? 0.95
        : weaponId === 'omega_lance'
          ? 0.85
          : weaponId === 'solar_nova'
            ? 1.0
            : 0.54;
    this.muzzleFlareSprite.scale.set(flareScale, flareScale, 1);
    this.muzzleFlareSprite.material.color.set(colorHex);
    this.muzzleRingMat.color.set(colorHex);
    this.muzzleRingMat.opacity = 0.95;
    this.muzzleRingMesh.scale.setScalar(0.5);
    this.muzzleLight.color.set(colorHex);
    this.muzzleLight.intensity = weaponId === 'omega_lance' || weaponId === 'pulse_shotgun' ? 9.5 : 6.8;

    this.camera.updateMatrixWorld(true);
    const muzzleWorld = new THREE.Vector3();
    this.muzzleFlashGroup.getWorldPosition(muzzleWorld);

    // Eject physical glowing casing / energy cell!
    this.spawnEjectedCasing(colorHex);

    // Solar Nova fires explosive mortar shell projectile
    if (spec.isProjectile) {
      this.launchEnergyBall(
        ndcX,
        ndcY,
        0.55,
        colorHex,
        onAlienHit,
        damagePerHit,
        spec.splashRadius,
        spec.projectileSpeed,
        muzzleWorld,
        spec.shieldMult
      );
      return { hitAlien: null, isCrit: false, hitIncomingId: null };
    }

    // Check shooting down incoming enemy Energy Balls along center ray
    const centerRay = new THREE.Raycaster();
    centerRay.setFromCamera(new THREE.Vector2(ndcX, ndcY), this.camera);
    for (const proj of this.projectiles) {
      if (proj.isFriendly || !proj.isEnergyBall) continue;
      if (centerRay.ray.distanceToPoint(proj.mesh.position) < 0.72) {
        this.spawnExplosionParticles(proj.mesh.position.clone(), proj.colorHex, 26, 1.35);
        this.spawnImpactRing(proj.mesh.position.clone(), proj.colorHex, 2.2);
        this.scene.remove(proj.mesh);
        proj.age = proj.maxAge + 1;
        this.spawnLaserBeam(
          muzzleWorld,
          proj.mesh.position.clone(),
          colorHex,
          spec.tracerRadius,
          spec.beamLife
        );
        return { hitAlien: null, isCrit: false, hitIncomingId: proj.id };
      }
    }

    // Fire 1 or N spread pellets (Shotgun!)
    let firstHitAlien: AlienEntity | null = null;
    let anyCrit = false;

    for (let p = 0; p < spec.pellets; p++) {
      const rx = ndcX + (Math.random() - 0.5) * spec.spreadRad * 2.2;
      const ry = ndcY + (Math.random() - 0.5) * spec.spreadRad * 2.2;
      const raycaster = new THREE.Raycaster();
      raycaster.setFromCamera(new THREE.Vector2(rx, ry), this.camera);

      let hitPoint = raycaster.ray.origin
        .clone()
        .add(raycaster.ray.direction.clone().multiplyScalar(26));

      const hits = raycaster.intersectObjects(
        this.aliens.map((a) => a.mesh),
        true
      );
      if (hits.length > 0) {
        const hit = hits[0];
        hitPoint = hit.point.clone();
        let obj: THREE.Object3D | null = hit.object;
        while (obj && obj.parent !== this.scene) {
          obj = obj.parent;
        }
        const alien = this.aliens.find((a) => a.mesh === obj) || null;
        if (alien) {
          const localY = hitPoint.y - alien.mesh.position.y;
          const isCrit = localY > alien.radiusWorld * 0.2;
          const dmg = Math.round(damagePerHit * (isCrit ? spec.critMult : 1));
          if (!firstHitAlien) firstHitAlien = alien;
          if (isCrit) anyCrit = true;

          const projPos = this.worldToScreen(hitPoint);
          this.spawnExplosionParticles(
            hitPoint,
            colorHex,
            weaponId === 'omega_lance' ? 22 : 10,
            weaponId === 'omega_lance' ? 1.1 : 0.72
          );
          if (weaponId === 'omega_lance') {
            this.spawnImpactRing(hitPoint, colorHex, 1.8);
          }
          onAlienHit?.(alien, dmg, isCrit, projPos.x, projPos.y, false);
        }
      }

      this.spawnLaserBeam(
        muzzleWorld,
        hitPoint,
        colorHex,
        spec.tracerRadius,
        spec.beamLife
      );
    }

    return { hitAlien: firstHitAlien, isCrit: anyCrit, hitIncomingId: null };
  }

  private spawnEjectedCasing(colorHex: string) {
    if (!this.activeRig) return;
    const ejectPos = new THREE.Vector3();
    this.activeRig.ejectAnchor.getWorldPosition(ejectPos);

    const mat = new THREE.MeshBasicMaterial({
      color: colorHex,
      transparent: true,
      opacity: 0.9,
      blending: THREE.AdditiveBlending,
    });
    const mesh = new THREE.Mesh(this.casingGeo, mat);
    mesh.position.copy(ejectPos);

    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(this.camera.quaternion);
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(this.camera.quaternion);
    const vel = right
      .multiplyScalar(1.4 + Math.random() * 0.8)
      .addScaledVector(up, 1.1 + Math.random() * 0.7);
    this.scene.add(mesh);
    this.particles.push({
      mesh,
      vel,
      age: 0,
      maxAge: 0.48,
      rotSpeed: new THREE.Vector3(12, 18, 9),
      gravity: 6.2,
    });
  }

  private spawnVentSpark(colorHex: string) {
    if (!this.activeRig) return;
    const pos = new THREE.Vector3();
    this.activeRig.ejectAnchor.getWorldPosition(pos);
    const mat = new THREE.MeshBasicMaterial({
      color: colorHex,
      transparent: true,
      opacity: 0.85,
      blending: THREE.AdditiveBlending,
    });
    const mesh = new THREE.Mesh(this.sparkGeo, mat);
    mesh.scale.setScalar(0.45);
    mesh.position.copy(pos);
    const up = new THREE.Vector3((Math.random() - 0.5) * 0.7, 1.2, (Math.random() - 0.5) * 0.5)
      .applyQuaternion(this.camera.quaternion);
    this.scene.add(mesh);
    this.particles.push({
      mesh,
      vel: up,
      age: 0,
      maxAge: 0.35,
      rotSpeed: new THREE.Vector3(4, 4, 4),
      gravity: -0.5,
    });
  }

  launchEnergyBall(
    ndcX: number,
    ndcY: number,
    charge: number,
    colorHex = '#00f0ff',
    onResolveHit?: (
      alien: AlienEntity,
      damage: number,
      isCrit: boolean,
      sx: number,
      sy: number,
      isSplash?: boolean
    ) => void,
    overrideDamage?: number,
    overrideSplash?: number,
    overrideSpeed?: number,
    overrideOrigin?: THREE.Vector3,
    shieldMult = 1.25
  ) {
    const raycaster = new THREE.Raycaster();
    raycaster.setFromCamera(new THREE.Vector2(ndcX, ndcY), this.camera);

    this.camera.updateMatrixWorld(true);
    const spawnPos = overrideOrigin ? overrideOrigin.clone() : new THREE.Vector3();
    if (!overrideOrigin) {
      this.chargeGroup.getWorldPosition(spawnPos);
    }

    const aimFar = raycaster.ray.origin
      .clone()
      .add(raycaster.ray.direction.clone().multiplyScalar(14));
    const dir = aimFar.sub(spawnPos).normalize();

    const orbGroup = new THREE.Group();
    const shaderMat = createEnergyBallMaterial(colorHex);
    const scale = 0.72 + charge * 0.72;
    const sphere = new THREE.Mesh(new THREE.SphereGeometry(0.24 * scale, 24, 24), shaderMat);
    orbGroup.add(sphere);

    const glow = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: this.glowTex,
        color: colorHex,
        transparent: true,
        opacity: 0.8,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    glow.scale.set(1.15 * scale, 1.15 * scale, 1);
    orbGroup.add(glow);

    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(0.32 * scale, 0.015, 8, 32),
      new THREE.MeshBasicMaterial({
        color: colorHex,
        transparent: true,
        opacity: 0.92,
        blending: THREE.AdditiveBlending,
      })
    );
    ring.rotation.x = 1.0;
    orbGroup.add(ring);

    const orbLight = new THREE.PointLight(colorHex, 3.8, 7);
    orbGroup.add(orbLight);

    orbGroup.position.copy(spawnPos);
    this.scene.add(orbGroup);

    this.recoilOffset = Math.max(this.recoilOffset, 0.14);
    this.recoilPitch = Math.max(this.recoilPitch, 0.11);

    this.projectiles.push({
      id: `p-${this.entityCounter++}`,
      mesh: orbGroup,
      shaderMat,
      origin: spawnPos.clone(),
      velocity: dir.multiplyScalar(overrideSpeed ?? 17 + charge * 5),
      age: 0,
      maxAge: 2.2,
      isFriendly: true,
      isEnergyBall: true,
      damage: overrideDamage ?? Math.round(72 + charge * 64),
      splashRadius: overrideSplash ?? 2.8,
      shieldMult,
      colorHex,
      onResolveHit,
    });
  }

  spawnIncomingProjectile({
    id,
    originWorld,
    isEnergyBall,
    damage,
    travelSec,
    colorHex,
    fromName,
  }: {
    id: string;
    originWorld?: THREE.Vector3;
    isEnergyBall: boolean;
    damage: number;
    travelSec: number;
    colorHex: string;
    fromName: string;
  }) {
    const start =
      originWorld ||
      new THREE.Vector3(
        (Math.random() - 0.5) * 4.5,
        0.3 + (Math.random() - 0.5) * 1.4,
        -10.5
      ).applyQuaternion(this.camera.quaternion);

    const target = this.camera.position
      .clone()
      .add(new THREE.Vector3(0, -0.05, -0.35).applyQuaternion(this.camera.quaternion));
    const speed = start.distanceTo(target) / Math.max(0.3, travelSec);
    const vel = target.sub(start).normalize().multiplyScalar(speed);

    const group = new THREE.Group();
    let shaderMat: THREE.ShaderMaterial | undefined;
    if (isEnergyBall) {
      shaderMat = createEnergyBallMaterial(colorHex);
      const mesh = new THREE.Mesh(new THREE.SphereGeometry(0.36, 24, 24), shaderMat);
      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(0.47, 0.02, 8, 32),
        new THREE.MeshBasicMaterial({
          color: colorHex,
          transparent: true,
          opacity: 0.92,
          blending: THREE.AdditiveBlending,
        })
      );
      ring.rotation.x = 0.8;
      group.add(mesh, ring);
    } else {
      const bolt = new THREE.Mesh(
        new THREE.SphereGeometry(0.11, 12, 12),
        new THREE.MeshBasicMaterial({ color: 0xffffff })
      );
      const glow = new THREE.Sprite(
        new THREE.SpriteMaterial({
          map: this.glowTex,
          color: colorHex,
          transparent: true,
          opacity: 0.88,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        })
      );
      glow.scale.set(0.65, 0.65, 1);
      group.add(bolt, glow);
    }

    group.position.copy(start);
    this.scene.add(group);

    this.projectiles.push({
      id,
      mesh: group,
      shaderMat,
      origin: start.clone(),
      velocity: vel,
      age: 0,
      maxAge: travelSec,
      isFriendly: false,
      isEnergyBall,
      damage,
      splashRadius: 0,
      shieldMult: 1,
      colorHex,
      fromName,
    });
  }

  spawnShockwaveEffect(colorHex = '#00f0ff') {
    const mat = new THREE.MeshBasicMaterial({
      color: colorHex,
      transparent: true,
      opacity: 0.92,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(new THREE.RingGeometry(0.2, 0.44, 48), mat);
    const forward = new THREE.Vector3(0, 0, -1.5).applyQuaternion(this.camera.quaternion);
    mesh.position.copy(this.camera.position).add(forward);
    mesh.quaternion.copy(this.camera.quaternion);
    this.scene.add(mesh);

    this.shockwaves.push({
      mesh,
      mat,
      age: 0,
      maxAge: 0.55,
      maxScale: 16,
    });
    this.triggerScreenShake(0.065);
  }

  private spawnImpactRing(pos: THREE.Vector3, colorHex: string, maxScale = 2.0) {
    const mat = new THREE.MeshBasicMaterial({
      color: colorHex,
      transparent: true,
      opacity: 0.88,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(new THREE.RingGeometry(0.14, 0.28, 28), mat);
    mesh.position.copy(pos);
    mesh.lookAt(this.camera.position);
    this.scene.add(mesh);
    this.shockwaves.push({
      mesh,
      mat,
      age: 0,
      maxAge: 0.34,
      maxScale,
    });
  }

  damageAlien(
    alien: AlienEntity,
    rawDmg: number,
    isCrit: boolean,
    shieldMult = 1.0,
    isSplash = false
  ): { killed: boolean; blocked: boolean; actualDmg: number } {
    alien.hitFlash = 1.0;
    let actualDmg = rawDmg;
    let blocked = false;

    if (alien.shieldHp > 0) {
      blocked = true;
      const absorbed = Math.min(alien.shieldHp, rawDmg * shieldMult);
      alien.shieldHp = Math.max(0, alien.shieldHp - absorbed);
      actualDmg = Math.max(3, Math.round(rawDmg * 0.3));
    }

    alien.hp = Math.max(0, alien.hp - actualDmg);
    const posScreen = this.worldToScreen(alien.mesh.position);
    this.onAlienDamaged?.(
      alien,
      actualDmg,
      isCrit,
      blocked,
      posScreen.x,
      posScreen.y,
      isSplash
    );

    if (alien.hp <= 0) {
      this.spawnExplosionParticles(
        alien.mesh.position.clone(),
        alien.kind === 'apex_leviathan' ? '#ff9f1c' : '#00f0ff',
        alien.kind === 'apex_leviathan' ? 48 : 26,
        alien.kind === 'apex_leviathan' ? 1.85 : 1.15
      );
      this.spawnImpactRing(
        alien.mesh.position.clone(),
        alien.kind === 'apex_leviathan' ? '#ff9f1c' : '#ff2e63',
        alien.kind === 'apex_leviathan' ? 10 : 5
      );
      this.scene.remove(alien.mesh);
      this.aliens = this.aliens.filter((a) => a.id !== alien.id);
      this.onAlienKilled?.(alien, posScreen.x, posScreen.y);
      return { killed: true, blocked, actualDmg };
    }
    return { killed: false, blocked, actualDmg };
  }

  private spawnLaserBeam(
    start: THREE.Vector3,
    end: THREE.Vector3,
    colorHex: string,
    radius = 0.015,
    maxAge = 0.12
  ) {
    const dist = start.distanceTo(end);
    if (dist < 0.1) return;
    const group = new THREE.Group();

    const coreMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.98,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const coreGeom = new THREE.CylinderGeometry(radius * 0.45, radius * 0.65, dist, 6);
    coreGeom.rotateX(Math.PI / 2);
    const coreMesh = new THREE.Mesh(coreGeom, coreMat);

    const glowMat = new THREE.MeshBasicMaterial({
      color: colorHex,
      transparent: true,
      opacity: 0.62,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const glowGeom = new THREE.CylinderGeometry(radius * 1.9, radius * 2.5, dist, 8);
    glowGeom.rotateX(Math.PI / 2);
    const glowMesh = new THREE.Mesh(glowGeom, glowMat);

    group.add(glowMesh, coreMesh);
    group.position.copy(start).lerp(end, 0.5);
    group.lookAt(end);
    this.scene.add(group);
    this.beams.push({ group, coreMat, glowMat, age: 0, maxAge });
  }

  spawnExplosionParticles(pos: THREE.Vector3, colorHex: string, count = 20, scale = 1.0) {
    for (let i = 0; i < count; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: i % 3 === 0 ? 0xffffff : colorHex,
        transparent: true,
        opacity: 1,
        blending: THREE.AdditiveBlending,
      });
      const mesh = new THREE.Mesh(this.sparkGeo, mat);
      mesh.scale.setScalar(scale * (0.65 + Math.random() * 0.8));
      mesh.position.copy(pos);
      const vel = new THREE.Vector3(
        (Math.random() - 0.5) * 2,
        (Math.random() - 0.5) * 2,
        (Math.random() - 0.5) * 2
      )
        .normalize()
        .multiplyScalar((2.8 + Math.random() * 5.8) * scale);
      this.scene.add(mesh);
      this.particles.push({
        mesh,
        vel,
        age: 0,
        maxAge: 0.42 + Math.random() * 0.36,
        rotSpeed: new THREE.Vector3(Math.random() * 9, Math.random() * 9, Math.random() * 9),
        gravity: 2.2,
      });
    }
  }

  worldToScreen(worldPos: THREE.Vector3): { x: number; y: number; inFront: boolean } {
    const w = this.canvas.clientWidth || window.innerWidth;
    const h = this.canvas.clientHeight || window.innerHeight;
    const v = worldPos.clone().project(this.camera);
    return {
      x: (v.x * 0.5 + 0.5) * w,
      y: (-v.y * 0.5 + 0.5) * h,
      inFront: v.z < 1 && v.z > -1,
    };
  }

  getProjectedEntities(): ProjectedEntityHud[] {
    const w = this.canvas.clientWidth || window.innerWidth;
    const h = this.canvas.clientHeight || window.innerHeight;
    const forward = new THREE.Vector3(0, 0, -1).applyQuaternion(this.camera.quaternion);
    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(this.camera.quaternion);
    const results: ProjectedEntityHud[] = [];

    for (const a of this.aliens) {
      const toEntity = this.tmpVecA.copy(a.mesh.position).sub(this.camera.position).normalize();
      const bearingRad = Math.atan2(toEntity.dot(right), toEntity.dot(forward));
      const p = this.worldToScreen(a.mesh.position);
      const pixelSize = Math.max(48, (a.radiusWorld * 1.95 * h) / Math.max(1.5, a.distance));
      const visible = p.inFront && p.x > -80 && p.x < w + 80 && p.y > -80 && p.y < h + 80;
      results.push({
        id: a.id,
        kind: 'alien',
        alienKind: a.kind,
        name: a.name,
        screenX: p.x,
        screenY: p.y,
        width: pixelSize,
        height: pixelSize,
        visible,
        hp: a.hp,
        maxHp: a.maxHp,
        shieldActive: a.shieldHp > 0,
        shieldHp: a.shieldHp,
        maxShieldHp: a.maxShieldHp,
        distance: a.distance,
        bearingRad,
        worldBearingRad: a.yaw,
        worldX: a.mesh.position.x,
        worldZ: a.mesh.position.z,
        isBoss: a.kind === 'apex_leviathan',
        colorHex:
          a.kind === 'apex_leviathan'
            ? '#ff9f1c'
            : a.kind === 'xenon_stalker'
              ? '#ff2e63'
              : '#00e5ff',
        attackFlash: a.attackFlash,
        trail: a.trail,
      });
    }

    for (const bot of this.holoBots.values()) {
      if (!bot.config.alive) continue;
      const pos = bot.group.position;
      const toEntity = this.tmpVecA.copy(pos).sub(this.camera.position).normalize();
      const bearingRad = Math.atan2(toEntity.dot(right), toEntity.dot(forward));
      const p = this.worldToScreen(pos);
      const pixelH = Math.max(110, (1.85 * h) / Math.max(1.5, bot.distance));
      const pixelW = pixelH * 0.48;
      const palette = PLAYER_PALETTE[bot.config.color] || PLAYER_PALETTE.crimson;
      const visible = p.inFront && p.x > -100 && p.x < w + 100 && p.y > -100 && p.y < h + 100;
      results.push({
        id: bot.id,
        kind: 'holobot',
        name: bot.config.name,
        screenX: p.x,
        screenY: p.y,
        width: pixelW,
        height: pixelH,
        visible,
        hp: bot.config.hp,
        maxHp: bot.config.maxHp,
        shieldActive: bot.config.shieldActive,
        shieldHp: bot.config.shieldActive ? 100 : 0,
        maxShieldHp: 100,
        distance: bot.distance,
        bearingRad,
        worldBearingRad: Math.atan2(pos.x, -pos.z),
        worldX: pos.x,
        worldZ: pos.z,
        isBoss: false,
        colorHex: palette.hex,
        attackFlash: 0,
        trail: [],
      });
    }

    return results;
  }

  getIncomingRadarBlips(): RadarIncomingBlip[] {
    const out: RadarIncomingBlip[] = [];
    for (const p of this.projectiles) {
      if (p.isFriendly) continue;
      out.push({
        id: p.id,
        x: p.mesh.position.x,
        z: p.mesh.position.z,
        isEnergyBall: p.isEnergyBall,
        colorHex: p.colorHex,
        progress: Math.min(1, p.age / Math.max(0.1, p.maxAge)),
      });
    }
    return out;
  }

  getCameraYaw(): number {
    this.tmpVecB.set(0, 0, -1).applyQuaternion(this.camera.quaternion);
    return Math.atan2(this.tmpVecB.x, -this.tmpVecB.z);
  }

  getActiveAliensCount(): number {
    return this.aliens.length;
  }

  applyEmpBlastToAllAliens(damage: number): number {
    let hitCount = 0;
    for (const alien of [...this.aliens]) {
      alien.shieldHp = 0;
      this.spawnExplosionParticles(alien.mesh.position.clone(), '#ffb800', 16, 1.05);
      this.spawnImpactRing(alien.mesh.position.clone(), '#ffb800', 4.5);
      this.damageAlien(alien, damage, true, 1.5, true);
      hitCount += 1;
    }
    return hitCount;
  }

  update(dt: number, elapsed: number) {
    // 1. Silky-smooth 360° AR Camera Tracking (Focus glide / Inertial drag / Adaptive Gyro SLERP)
    if (this.focusActive) {
      const k = 1 - Math.exp(-9.5 * dt);
      this.targetLookYaw += (this.focusTargetYaw - this.targetLookYaw) * k;
      this.targetLookPitch += (this.focusTargetPitch - this.targetLookPitch) * k;
      if (
        Math.abs(this.focusTargetYaw - this.targetLookYaw) < 0.01 &&
        Math.abs(this.focusTargetPitch - this.targetLookPitch) < 0.01
      ) {
        this.focusActive = false;
      }
    } else {
      // Subtle momentum glide when panning quickly
      this.targetLookYaw += this.lookYawVel * dt * 6.5;
      this.targetLookPitch = THREE.MathUtils.clamp(
        this.targetLookPitch + this.lookPitchVel * dt * 6.5,
        -0.88,
        0.88
      );
      const decay = Math.exp(-8.5 * dt);
      this.lookYawVel *= decay;
      this.lookPitchVel *= decay;
    }

    const panLerp = 1 - Math.exp(-15.0 * dt);
    this.lookYaw += (this.targetLookYaw - this.lookYaw) * panLerp;
    this.lookPitch += (this.targetLookPitch - this.lookPitch) * panLerp;

    if (this.gyroEnabled && this.hasGyroCalib) {
      // Adaptive quaternion SLERP: ultra-steady when holding still, fast when spinning 360°!
      const angleDiff = this.smoothGyroQuat.angleTo(this.rawGyroQuat);
      const speedBoost = Math.min(26, angleDiff * 24);
      const alpha = 1 - Math.exp(-(this.arSmoothFactor + speedBoost) * dt);
      this.smoothGyroQuat.slerp(this.rawGyroQuat, alpha);
      this.tmpEuler.set(this.lookPitch, this.lookYaw, 0, 'YXZ');
      this.tmpQuat.setFromEuler(this.tmpEuler);
      this.desiredCamQuat.copy(this.tmpQuat).multiply(this.smoothGyroQuat);
    } else {
      this.tmpEuler.set(this.lookPitch, this.lookYaw, 0, 'YXZ');
      this.desiredCamQuat.setFromEuler(this.tmpEuler);
    }

    const camAlpha = 1 - Math.exp(-22.0 * dt);
    this.smoothCamQuat.slerp(this.desiredCamQuat, camAlpha);
    this.camera.quaternion.copy(this.smoothCamQuat);

    // Subtle screen shake on recoil/impact
    if (this.screenShake > 0.001) {
      this.camera.position.set(
        (Math.random() - 0.5) * this.screenShake,
        (Math.random() - 0.5) * this.screenShake,
        0
      );
      this.screenShake = Math.max(0, this.screenShake - dt * 0.28);
    } else {
      this.camera.position.set(0, 0, 0);
    }

    // 2. Full Procedural FPS Gun Movement & Kinematics
    this.updateWeaponKinematics(dt, elapsed);

    // 3. Charging Energy Ball animation
    if (this.isCharging) {
      this.chargeGroup.visible = true;
      const sc = 0.35 + this.currentCharge * 0.95;
      this.chargeGroup.scale.setScalar(sc);
      this.chargeMat.uniforms.uTime.value = elapsed;
      this.chargeMat.uniforms.uIntensity.value = 0.78 + this.currentCharge * 0.55;
      this.chargeRings.forEach((ring, idx) => {
        ring.rotation.z += dt * (4.2 + idx * 3.1);
        ring.rotation.x += dt * (2.6 - idx * 1.4);
      });
    } else {
      this.chargeGroup.visible = false;
    }

    // 4. Player Defensive Shield shader update
    const targetOpacity = this.playerShieldActive ? 0.88 : 0;
    this.playerShieldOpacity += (targetOpacity - this.playerShieldOpacity) * Math.min(1, dt * 14);
    this.playerShieldPulse = Math.max(0, this.playerShieldPulse - dt * 3.2);
    this.playerShieldMesh.visible = this.playerShieldOpacity > 0.02;
    this.playerShieldMat.uniforms.uTime.value = elapsed;
    this.playerShieldMat.uniforms.uOpacity.value = this.playerShieldOpacity;
    this.playerShieldMat.uniforms.uImpactPulse.value = this.playerShieldPulse;

    // 5. Animate subtle parallax dust rotation
    this.dustPoints.rotation.y += dt * 0.018;

    // Freeze combat entities when paused (e.g. player opened Gacha Armory mid-wave)
    if (!this.paused) {
      this.updateAliens(dt, elapsed);
      this.updateHoloBots(dt, elapsed);
      this.updateProjectiles(dt, elapsed);
    }

    // 6. Always finish crisp VFX animations
    this.beams = this.beams.filter((b) => {
      b.age += dt;
      if (b.age >= b.maxAge) {
        this.scene.remove(b.group);
        b.group.traverse((child) => {
          if (child instanceof THREE.Mesh) {
            child.geometry.dispose();
          }
        });
        b.coreMat.dispose();
        b.glowMat.dispose();
        return false;
      }
      const f = 1 - b.age / b.maxAge;
      b.coreMat.opacity = f;
      b.glowMat.opacity = f * 0.65;
      return true;
    });

    this.shockwaves = this.shockwaves.filter((s) => {
      s.age += dt;
      if (s.age >= s.maxAge) {
        this.scene.remove(s.mesh);
        s.mesh.geometry.dispose();
        s.mat.dispose();
        return false;
      }
      const prog = s.age / s.maxAge;
      s.mesh.scale.setScalar(1 + prog * s.maxScale);
      s.mat.opacity = (1 - prog) * 0.88;
      return true;
    });

    this.particles = this.particles.filter((pt) => {
      pt.age += dt;
      if (pt.age >= pt.maxAge) {
        this.scene.remove(pt.mesh);
        (pt.mesh.material as THREE.Material).dispose();
        return false;
      }
      pt.vel.y -= pt.gravity * dt;
      pt.mesh.position.addScaledVector(pt.vel, dt);
      pt.vel.multiplyScalar(0.96);
      pt.mesh.rotation.x += pt.rotSpeed.x * dt;
      pt.mesh.rotation.y += pt.rotSpeed.y * dt;
      const mat = pt.mesh.material as THREE.MeshBasicMaterial;
      mat.opacity = 1 - pt.age / pt.maxAge;
      return true;
    });

    this.renderer.render(this.scene, this.camera);
  }

  private updateWeaponKinematics(dt: number, elapsed: number) {
    const rig = this.activeRig;
    if (!rig) return;

    // Handle swap dip -> switch -> rise animation
    if (this.swapPhase > 0) {
      this.swapPhase = Math.max(0, this.swapPhase - dt * 3.8);
      if (this.pendingSwap && this.swapPhase <= 0.5) {
        const { weaponId, skinId } = this.pendingSwap;
        this.pendingSwap = undefined;
        this.currentWeaponId = weaponId;
        this.weaponRigs.forEach((r, id) => {
          r.root.visible = id === weaponId;
        });
        this.activeRig = this.weaponRigs.get(weaponId)!;
        this.activeRig.muzzleAnchor.add(this.muzzleFlashGroup);
        this.applyWeaponSkin(skinId);
      }
    }

    const active = this.activeRig;
    // Measure camera turn velocity for inertial lag & banking
    const curYaw = this.getCameraYaw();
    const dYaw = wrapAngle(curYaw - this.prevCamYaw);
    const dPitch = this.lookPitch - this.prevCamPitch;
    this.prevCamYaw = curYaw;
    this.prevCamPitch = this.lookPitch;

    // Smooth aim tracking toward crosshair NDC
    const aimSmooth = 1 - Math.exp(-16 * dt);
    this.smoothAimNdc.lerp(this.aimNdc, aimSmooth);

    const targetSwayX = THREE.MathUtils.clamp(-dYaw * 2.2 - this.strafeInput.x * 0.022, -0.06, 0.06);
    const targetSwayY = THREE.MathUtils.clamp(dPitch * 1.8 - Math.abs(this.strafeInput.x) * 0.01, -0.05, 0.05);
    const targetRoll = THREE.MathUtils.clamp(dYaw * 3.2 - this.strafeInput.x * 0.075, -0.18, 0.18);

    const swayLerp = 1 - Math.exp(-11 * dt);
    this.swayOffset.x += (targetSwayX - this.swayOffset.x) * swayLerp;
    this.swayOffset.y += (targetSwayY - this.swayOffset.y) * swayLerp;
    this.swayRot.z += (targetRoll - this.swayRot.z) * swayLerp;

    // Breathing figure-8 + brisk bob when turning or strafing
    const moveEnergy = Math.min(1, Math.abs(dYaw) * 24 + this.strafeInput.length());
    const breathX = Math.sin(elapsed * (1.8 + moveEnergy * 3.6)) * (0.006 + moveEnergy * 0.009);
    const breathY = Math.cos(elapsed * (3.6 + moveEnergy * 7.2)) * (0.004 + moveEnergy * 0.008);

    // Recoil spring decay
    const recDecay = Math.exp(-14 * dt);
    this.recoilOffset *= recDecay;
    this.recoilPitch *= recDecay;
    this.recoilRoll *= recDecay;
    this.recoilYaw *= recDecay;

    // Pump action handle motion on shotgun
    if (this.pumpCycle > 0) {
      this.pumpCycle = Math.max(0, this.pumpCycle - dt * 3.1);
    }
    if (active.pumpPart) {
      active.pumpPart.position.z = Math.sin(this.pumpCycle * Math.PI) * 0.085;
    }

    // Spinning barrels/drums/containment rings
    this.spinVelocity = Math.max(1.2, this.spinVelocity * Math.exp(-4.5 * dt));
    active.spinParts.forEach((part, idx) => {
      part.rotation.x += dt * (idx === 0 ? this.spinVelocity : this.spinVelocity * 0.7);
      if (active.id === 'solar_nova') {
        part.rotation.y += dt * (idx === 0 ? 1.8 : -2.6);
      }
    });

    // Swap drop offset (smooth bell curve dipping down out of view)
    const dip = this.swapPhase > 0 ? Math.sin(this.swapPhase * Math.PI) : 0;

    // Overheat cant-and-vent animation
    const ventTilt = this.isOverheated ? 0.36 : 0;
    const chargeTilt = this.isCharging ? -0.14 : 0;

    active.root.position.set(
      active.basePos.x + this.swayOffset.x + breathX + this.smoothAimNdc.x * 0.075,
      active.basePos.y + this.swayOffset.y + breathY + this.smoothAimNdc.y * 0.05 - dip * 0.24,
      active.basePos.z + this.recoilOffset * 0.55
    );

    // Aim barrel directly toward pointer/reticle + inertial roll + overheat tilt!
    active.root.rotation.set(
      active.baseRot.x + this.smoothAimNdc.y * 0.24 + this.recoilPitch * 0.4 - dip * 0.55,
      active.baseRot.y - this.smoothAimNdc.x * 0.26 + this.recoilYaw,
      active.baseRot.z + this.swayRot.z + this.recoilRoll + ventTilt + chargeTilt
    );

    active.slide.position.set(0, 0, this.recoilOffset * 0.85);
    active.slide.rotation.set(this.recoilPitch * 0.65, 0, 0);

    // Diegetic 3D heat bar right on the back of the gun!
    const coolCol = new THREE.Color(0x00d9ff);
    const hotCol = new THREE.Color(0xff385c);
    const heatColor = coolCol.lerp(hotCol, this.weaponHeat);
    active.heatMat.color.copy(heatColor);
    active.heatMat.emissive.copy(heatColor);
    active.heatMat.emissiveIntensity = 0.8 + this.weaponHeat * 2.8;
    active.diegeticHeatBar.scale.x = Math.max(0.05, this.weaponHeat);
    active.diegeticHeatBar.position.x = -(1 - Math.max(0.05, this.weaponHeat)) * 0.024;
    active.diegeticHeatMat.color.copy(heatColor);

    if (this.isOverheated) {
      this.ventSparkTimer -= dt;
      if (this.ventSparkTimer <= 0) {
        this.ventSparkTimer = 0.08;
        this.spawnVentSpark('#ffb800');
      }
    }

    // Muzzle flash fade & shock ring expand
    if (this.muzzleFlashTimer > 0) {
      this.muzzleFlashTimer -= dt;
      const t = Math.max(0, this.muzzleFlashTimer / 0.06);
      this.muzzleRingMesh.scale.setScalar(0.5 + (1 - t) * 2.4);
      this.muzzleRingMat.opacity = Math.min(1, t * 1.1);
      if (this.muzzleFlashTimer <= 0) {
        this.muzzleFlashGroup.visible = false;
        this.muzzleLight.intensity = 0;
      }
    }
  }

  private updateAliens(dt: number, elapsed: number) {
    // 1. Keep clean orbital separation so enemies never pile right on top of each other!
    for (let i = 0; i < this.aliens.length; i++) {
      for (let j = i + 1; j < this.aliens.length; j++) {
        const a = this.aliens[i];
        const b = this.aliens[j];
        const dy = wrapAngle(a.yaw - b.yaw);
        const minSep = a.kind === 'apex_leviathan' || b.kind === 'apex_leviathan' ? 0.34 : 0.25;
        if (Math.abs(dy) < minSep) {
          const push = (minSep - Math.abs(dy)) * 0.6 * dt * (dy >= 0 ? 1 : -1);
          a.yaw += push;
          b.yaw -= push;
        }
      }
    }

    for (const a of this.aliens) {
      a.yaw += a.orbitSpeed * dt;
      a.bobPhase += dt * (a.kind === 'wraith_drone' ? 2.4 : 1.6);
      a.distance = a.baseDistance + Math.sin(a.bobPhase * 0.65) * 0.75;
      a.pitch = a.basePitch + Math.sin(a.bobPhase * 0.45) * 0.08;
      this.updateAlienPosition(a);

      // Update live motion trail (~1.5s breadcrumb history for Live Alien Map!)
      a.trailTimer -= dt;
      if (a.trailTimer <= 0) {
        a.trailTimer = 0.16;
        a.trail.push({ x: a.mesh.position.x, z: a.mesh.position.z });
        if (a.trail.length > 9) a.trail.shift();
      }

      a.spinRings.forEach((ring, idx) => {
        ring.rotation.z += dt * (2.3 + idx * 1.25);
        ring.rotation.y += dt * (idx === 0 ? 0.9 : -1.15);
      });
      a.blades.forEach((blade, idx) => {
        blade.rotation.x = Math.sin(elapsed * 3.4 + idx) * 0.16;
      });

      // Pulsing glow aura + visible 3D hex shield on shielded enemies
      const glowPulse = 0.34 + 0.12 * Math.sin(elapsed * 4.5 + a.bobPhase);
      a.glowSprite.material.opacity = glowPulse + a.attackFlash * 0.32;
      if (a.shieldMesh && a.shieldMat) {
        a.shieldMesh.visible = a.shieldHp > 0;
        a.shieldMat.uniforms.uTime.value = elapsed;
        a.shieldMat.uniforms.uOpacity.value = a.shieldHp > 0 ? 0.78 : 0;
        a.shieldMat.uniforms.uImpactPulse.value = a.hitFlash;
      }

      // Low-HP damage sparks
      if (a.hp < a.maxHp * 0.45) {
        a.smokeTimer -= dt;
        if (a.smokeTimer <= 0) {
          a.smokeTimer = 0.25 + Math.random() * 0.2;
          this.spawnExplosionParticles(a.mesh.position.clone(), '#ffb800', 2, 0.48);
        }
      }

      if (a.hitFlash > 0) {
        a.hitFlash = Math.max(0, a.hitFlash - dt * 6);
        a.armorMat.emissive.setHex(0xffffff);
        a.armorMat.emissiveIntensity = a.hitFlash * 0.72;
      } else {
        a.armorMat.emissiveIntensity = 0;
      }

      a.attackFlash = Math.max(0, a.attackFlash - dt * 1.6);
      a.attackTimer -= dt;
      if (a.attackTimer <= 0) {
        const isBossBall = a.kind === 'apex_leviathan' && Math.random() < 0.65;
        a.attackTimer =
          a.kind === 'apex_leviathan'
            ? 2.4 + Math.random() * 1.2
            : a.kind === 'xenon_stalker'
              ? 3.0 + Math.random() * 1.6
              : 3.8 + Math.random() * 2.2;
        a.attackFlash = 1.0;

        const projId = `enemy-${this.entityCounter++}`;
        const travelSec = isBossBall ? 1.25 : 0.92;
        const colorHex = isBossBall ? '#ff9f1c' : '#ff2e63';
        const dmg = isBossBall ? 34 : a.kind === 'xenon_stalker' ? 16 : 10;

        this.spawnIncomingProjectile({
          id: projId,
          originWorld: a.mesh.position.clone(),
          isEnergyBall: isBossBall,
          damage: dmg,
          travelSec,
          colorHex,
          fromName: a.name,
        });
      }
    }
  }

  private updateHoloBots(dt: number, elapsed: number) {
    for (const bot of this.holoBots.values()) {
      if (!bot.config.alive) continue;
      bot.strafePhase += dt * bot.strafeSpeed;
      const yaw = bot.yaw + Math.sin(bot.strafePhase) * 0.38;
      bot.group.position.set(
        Math.sin(yaw) * bot.distance,
        -0.1 + Math.sin(bot.strafePhase * 2) * 0.14,
        -Math.cos(yaw) * bot.distance
      );
      bot.group.lookAt(0, 0, 0);

      const sOpacity = bot.config.shieldActive ? 0.9 : 0;
      bot.shieldMesh.visible = bot.config.shieldActive;
      bot.shieldMat.uniforms.uTime.value = elapsed;
      bot.shieldMat.uniforms.uOpacity.value = sOpacity;
    }
  }

  private updateProjectiles(dt: number, elapsed: number) {
    const remainingProj: ActiveProjectile[] = [];
    for (const p of this.projectiles) {
      p.age += dt;
      p.mesh.position.addScaledVector(p.velocity, dt);
      if (p.shaderMat) {
        p.shaderMat.uniforms.uTime.value = elapsed;
      }
      p.mesh.rotation.y += dt * 4.5;

      let consumed = false;
      if (p.isFriendly && p.isEnergyBall) {
        for (const a of this.aliens) {
          if (p.mesh.position.distanceTo(a.mesh.position) <= a.radiusWorld + 0.5) {
            consumed = true;
            this.spawnExplosionParticles(p.mesh.position.clone(), p.colorHex, 36, 1.55);
            this.spawnImpactRing(p.mesh.position.clone(), p.colorHex, 6.2);
            const screen = this.worldToScreen(a.mesh.position);
            p.onResolveHit?.(a, p.damage, true, screen.x, screen.y, false);
            for (const other of [...this.aliens]) {
              if (
                other.id !== a.id &&
                other.mesh.position.distanceTo(p.mesh.position) <= p.splashRadius
              ) {
                const s2 = this.worldToScreen(other.mesh.position);
                p.onResolveHit?.(
                  other,
                  Math.round(p.damage * 0.55),
                  false,
                  s2.x,
                  s2.y,
                  true
                );
              }
            }
            break;
          }
        }
      }

      if (!consumed && p.age >= p.maxAge) {
        consumed = true;
        if (!p.isFriendly) {
          this.onEnemyAttack?.({
            kind: p.isEnergyBall ? 'energy_ball' : 'plasma_bolt',
            damage: p.damage,
            fromName: p.fromName || 'Hostile',
            colorHex: p.colorHex,
            projectileId: p.id,
          });
          if (p.isEnergyBall) {
            this.spawnExplosionParticles(p.mesh.position.clone(), p.colorHex, 20, 1.05);
          }
        }
      }

      if (consumed) {
        this.scene.remove(p.mesh);
      } else {
        remainingProj.push(p);
      }
    }
    this.projectiles = remainingProj;
  }

  dispose() {
    this.clearAliens();
    this.envMap.dispose();
    this.carbonTex.dispose();
    this.brushedTex.dispose();
    this.chitinTex.dispose();
    this.glowTex.dispose();
    this.flareTex.dispose();
    this.sparkGeo.dispose();
    this.casingGeo.dispose();
    this.renderer.dispose();
  }
}
