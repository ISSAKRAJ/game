import * as THREE from 'three';
import { PLAYER_PALETTE, type PlayerColorKey } from '../../shared/protocol';
import {
  createCarbonMetalTexture,
  createChitinTexture,
  createEnergyBallMaterial,
  createHexShieldMaterial,
  createTacticalEnvMap,
} from './proceduralTextures';

export type AlienKind = 'wraith_drone' | 'xenon_stalker' | 'apex_leviathan';

export interface AlienEntity {
  id: string;
  kind: AlienKind;
  name: string;
  mesh: THREE.Group;
  coreMat: THREE.MeshStandardMaterial;
  armorMat: THREE.MeshStandardMaterial;
  spinRings: THREE.Mesh[];
  blades: THREE.Mesh[];
  hp: number;
  maxHp: number;
  shieldHp: number;
  maxShieldHp: number;
  yaw: number;
  pitch: number;
  distance: number;
  baseDistance: number;
  orbitSpeed: number;
  bobPhase: number;
  attackTimer: number;
  hitFlash: number;
  radiusWorld: number;
}

export interface ProjectedEntityHud {
  id: string;
  kind: 'alien' | 'holobot';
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
  bearingRad: number; // angle relative to view forward (-PI..PI)
  isBoss: boolean;
  colorHex: string;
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

interface ActiveProjectile {
  id: string;
  mesh: THREE.Group;
  shaderMat?: THREE.ShaderMaterial;
  velocity: THREE.Vector3;
  age: number;
  maxAge: number;
  isFriendly: boolean;
  isEnergyBall: boolean;
  damage: number;
  splashRadius: number;
  targetAlienId?: string;
  colorHex: string;
  fromName?: string;
  onResolveHit?: (
    alien: AlienEntity,
    damage: number,
    isCrit: boolean,
    screenX: number,
    screenY: number
  ) => void;
}

interface SparkParticle {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  age: number;
  maxAge: number;
  rotSpeed: THREE.Vector3;
}

interface LaserBeam {
  mesh: THREE.Mesh;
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

export class ArThreeEngine {
  private canvas: HTMLCanvasElement;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private envMap: THREE.Texture;

  // Textures
  private carbonTex: THREE.CanvasTexture;
  private chitinTex: THREE.CanvasTexture;

  // Player first-person rail-carbine
  private weaponRig: THREE.Group;
  private weaponSlide: THREE.Group;
  private heatSinkMat!: THREE.MeshStandardMaterial;
  private barrelCoreMat!: THREE.MeshStandardMaterial;
  private muzzleFlashGroup: THREE.Group;
  private muzzleLight: THREE.PointLight;
  private recoilOffset = 0;
  private recoilPitch = 0;
  private muzzleFlashTimer = 0;
  private weaponHeat = 0; // 0..1

  // Charging Energy Ball in left/underbarrel projection
  private chargeGroup: THREE.Group;
  private chargeMat: THREE.ShaderMaterial;
  private chargeRings: THREE.Mesh[] = [];
  private currentCharge = 0;
  private isCharging = false;

  // Player Defensive Shield dome
  private playerShieldMesh: THREE.Mesh;
  private playerShieldMat: THREE.ShaderMaterial;
  private playerShieldOpacity = 0;
  private playerShieldActive = false;
  private playerShieldPulse = 0;

  // Camera orientation (gyro + manual mouse/touch drag)
  private lookYaw = 0;
  private lookPitch = 0;
  private baseGyroAlpha: number | null = null;
  private baseGyroBeta: number | null = null;
  private gyroYawOffset = 0;
  private gyroPitchOffset = 0;
  private screenShake = 0;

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
    screenY: number
  ) => void;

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
    this.renderer.toneMappingExposure = 1.22;

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(62, 16 / 9, 0.05, 80);
    this.scene.add(this.camera);

    this.envMap = createTacticalEnvMap(this.renderer);
    this.scene.environment = this.envMap;

    this.carbonTex = createCarbonMetalTexture();
    this.chitinTex = createChitinTexture('#ff2e63');

    // Tactical multi-point lighting
    const hemi = new THREE.HemisphereLight(0x9bd6ff, 0x1e2436, 0.85);
    this.scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(0xeef8ff, 2.2);
    keyLight.position.set(4, 7, 5);
    this.scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x00e5ff, 1.35);
    rimLight.position.set(-5, 2, -4);
    this.scene.add(rimLight);

    // Build first-person weapon rig attached to camera
    this.weaponRig = new THREE.Group();
    this.weaponSlide = new THREE.Group();
    this.muzzleFlashGroup = new THREE.Group();
    this.muzzleLight = new THREE.PointLight(0x00f0ff, 0, 5);
    this.buildRailCarbine();
    this.camera.add(this.weaponRig);

    // Build charging plasma singularity orb near forward-left palm
    this.chargeMat = createEnergyBallMaterial('#00f0ff');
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

  private buildRailCarbine() {
    const gunmetalMat = new THREE.MeshStandardMaterial({
      color: 0x222933,
      metalness: 0.88,
      roughness: 0.3,
      bumpMap: this.carbonTex,
      bumpScale: 0.008,
    });
    const titaniumMat = new THREE.MeshStandardMaterial({
      color: 0x4b5869,
      metalness: 0.92,
      roughness: 0.24,
    });
    const gripMat = new THREE.MeshStandardMaterial({
      color: 0x11151b,
      metalness: 0.25,
      roughness: 0.78,
      bumpMap: this.carbonTex,
      bumpScale: 0.015,
    });
    this.barrelCoreMat = new THREE.MeshStandardMaterial({
      color: 0x00f0ff,
      emissive: new THREE.Color(0x00d9ff),
      emissiveIntensity: 2.0,
      metalness: 0.2,
      roughness: 0.2,
    });
    this.heatSinkMat = new THREE.MeshStandardMaterial({
      color: 0x00b4d8,
      emissive: new THREE.Color(0x0090cc),
      emissiveIntensity: 1.1,
      metalness: 0.6,
      roughness: 0.3,
    });

    // Main lower receiver & stock shoulder frame
    const receiver = new THREE.Mesh(new THREE.BoxGeometry(0.095, 0.115, 0.52), gunmetalMat);
    receiver.position.set(0, 0, -0.04);
    this.weaponSlide.add(receiver);

    // Angled pistol grip
    const grip = new THREE.Mesh(new THREE.BoxGeometry(0.062, 0.16, 0.085), gripMat);
    grip.position.set(0, -0.11, 0.14);
    grip.rotation.x = 0.28;
    this.weaponSlide.add(grip);

    // Angled tactical foregrip
    const foregrip = new THREE.Mesh(new THREE.BoxGeometry(0.048, 0.11, 0.065), gripMat);
    foregrip.position.set(0, -0.095, -0.16);
    foregrip.rotation.x = -0.22;
    this.weaponSlide.add(foregrip);

    // Upper titanium shroud
    const upperShroud = new THREE.Mesh(new THREE.BoxGeometry(0.086, 0.055, 0.58), titaniumMat);
    upperShroud.position.set(0, 0.068, -0.12);
    this.weaponSlide.add(upperShroud);

    // Twin magnetic railgun barrels (left & right)
    const railGeo = new THREE.BoxGeometry(0.022, 0.038, 0.44);
    const leftRail = new THREE.Mesh(railGeo, titaniumMat);
    leftRail.position.set(-0.034, 0.035, -0.39);
    const rightRail = new THREE.Mesh(railGeo, titaniumMat);
    rightRail.position.set(0.034, 0.035, -0.39);
    this.weaponSlide.add(leftRail, rightRail);

    // Glowing internal plasma accelerator core
    const plasmaCore = new THREE.Mesh(
      new THREE.CylinderGeometry(0.012, 0.012, 0.45, 12),
      this.barrelCoreMat
    );
    plasmaCore.rotation.x = Math.PI / 2;
    plasmaCore.position.set(0, 0.035, -0.37);
    this.weaponSlide.add(plasmaCore);

    // 4 Side Heat-Sink Radiator Vents (glow hotter when firing rapidly)
    for (let i = 0; i < 4; i++) {
      const finL = new THREE.Mesh(new THREE.BoxGeometry(0.016, 0.028, 0.032), this.heatSinkMat);
      finL.position.set(-0.05, 0.02, -0.06 - i * 0.055);
      const finR = finL.clone();
      finR.position.x = 0.05;
      this.weaponSlide.add(finL, finR);
    }

    // Holographic Reflex Sight on top rail
    const sightFrame = new THREE.Mesh(new THREE.BoxGeometry(0.062, 0.014, 0.09), gunmetalMat);
    sightFrame.position.set(0, 0.102, -0.04);
    const sightHoodL = new THREE.Mesh(new THREE.BoxGeometry(0.008, 0.048, 0.068), gunmetalMat);
    sightHoodL.position.set(-0.027, 0.128, -0.04);
    const sightHoodR = sightHoodL.clone();
    sightHoodR.position.x = 0.027;
    const sightTop = new THREE.Mesh(new THREE.BoxGeometry(0.062, 0.008, 0.068), gunmetalMat);
    sightTop.position.set(0, 0.152, -0.04);
    const holoGlass = new THREE.Mesh(
      new THREE.PlaneGeometry(0.046, 0.038),
      new THREE.MeshPhysicalMaterial({
        color: 0x20a4f3,
        transparent: true,
        opacity: 0.28,
        roughness: 0.08,
        metalness: 0.1,
        transmission: 0.5,
      })
    );
    holoGlass.position.set(0, 0.128, -0.04);
    const holoDot = new THREE.Mesh(
      new THREE.RingGeometry(0.003, 0.0055, 16),
      new THREE.MeshBasicMaterial({ color: 0x00ffff, side: THREE.DoubleSide })
    );
    holoDot.position.set(0, 0.128, -0.038);
    this.weaponSlide.add(sightFrame, sightHoodL, sightHoodR, sightTop, holoGlass, holoDot);

    // Subtle underbarrel laser emitter beam
    const laserMat = new THREE.MeshBasicMaterial({
      color: 0x00f0ff,
      transparent: true,
      opacity: 0.24,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const laserBeam = new THREE.Mesh(new THREE.CylinderGeometry(0.0014, 0.0014, 14, 6), laserMat);
    laserBeam.rotation.x = Math.PI / 2;
    laserBeam.position.set(0, -0.015, -7.55);
    this.weaponSlide.add(laserBeam);

    // Muzzle flash star geometry at barrel tip
    const flashMat = new THREE.MeshBasicMaterial({
      color: 0x7df9ff,
      transparent: true,
      opacity: 0.9,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    for (let i = 0; i < 3; i++) {
      const plane = new THREE.Mesh(new THREE.PlaneGeometry(0.26, 0.07), flashMat);
      plane.rotation.z = (i * Math.PI) / 3;
      this.muzzleFlashGroup.add(plane);
    }
    const flashCore = new THREE.Mesh(
      new THREE.SphereGeometry(0.045, 10, 10),
      new THREE.MeshBasicMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 0.95,
        blending: THREE.AdditiveBlending,
      })
    );
    this.muzzleFlashGroup.add(flashCore);
    this.muzzleFlashGroup.position.set(0, 0.035, -0.64);
    this.muzzleFlashGroup.visible = false;
    this.muzzleLight.position.set(0, 0.04, -0.66);

    this.weaponSlide.add(this.muzzleFlashGroup, this.muzzleLight);
    this.weaponRig.add(this.weaponSlide);
    this.weaponRig.position.set(0.28, -0.27, -0.42);
    this.weaponRig.rotation.set(0.03, 0.07, -0.02);
  }

  private buildChargeOrbGroup(): THREE.Group {
    const group = new THREE.Group();
    const core = new THREE.Mesh(new THREE.SphereGeometry(0.14, 28, 28), this.chargeMat);
    group.add(core);

    for (let i = 0; i < 2; i++) {
      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(0.19, 0.008, 8, 36),
        new THREE.MeshBasicMaterial({
          color: i === 0 ? 0x00f0ff : 0xffffff,
          transparent: true,
          opacity: 0.85,
          blending: THREE.AdditiveBlending,
        })
      );
      ring.rotation.x = i === 0 ? 0.9 : -0.6;
      ring.rotation.y = i === 0 ? 0.4 : 1.1;
      group.add(ring);
      this.chargeRings.push(ring);
    }

    group.position.set(-0.22, -0.15, -0.78);
    return group;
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
      screenY: number
    ) => void;
  }) {
    this.onEnemyAttack = cbs.onEnemyAttack;
    this.onAlienKilled = cbs.onAlienKilled;
    this.onAlienDamaged = cbs.onAlienDamaged;
  }

  resize(width: number, height: number) {
    if (width <= 0 || height <= 0) return;
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
  }

  applyGyroOrientation(alpha: number | null, beta: number | null) {
    if (alpha === null || beta === null) return;
    if (this.baseGyroAlpha === null || this.baseGyroBeta === null) {
      this.baseGyroAlpha = alpha;
      this.baseGyroBeta = beta;
    }
    let dAlpha = alpha - this.baseGyroAlpha;
    if (dAlpha > 180) dAlpha -= 360;
    if (dAlpha < -180) dAlpha += 360;
    const dBeta = THREE.MathUtils.clamp(beta - this.baseGyroBeta, -65, 65);
    this.gyroYawOffset = THREE.MathUtils.degToRad(dAlpha);
    this.gyroPitchOffset = THREE.MathUtils.degToRad(dBeta) * 0.75;
  }

  addLookDelta(dx: number, dy: number) {
    this.lookYaw -= dx * 0.0032;
    this.lookPitch = THREE.MathUtils.clamp(this.lookPitch - dy * 0.0028, -0.85, 0.85);
  }

  resetLook() {
    this.lookYaw = 0;
    this.lookPitch = 0;
    this.baseGyroAlpha = null;
    this.baseGyroBeta = null;
    this.gyroYawOffset = 0;
    this.gyroPitchOffset = 0;
  }

  triggerScreenShake(amount = 0.04) {
    this.screenShake = Math.min(0.12, this.screenShake + amount);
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
  }

  setWeaponHeat(heat: number) {
    this.weaponHeat = THREE.MathUtils.clamp(heat, 0, 1);
  }

  /**
   * Builds a high-detail articulated biomech alien in Three.js.
   */
  spawnAlien(kind: AlienKind, wave: number): AlienEntity {
    const id = `alien-${this.entityCounter++}`;
    const group = new THREE.Group();

    const accentColor =
      kind === 'apex_leviathan' ? 0xff9f1c : kind === 'xenon_stalker' ? 0xff2e63 : 0x00e5ff;

    const armorMat = new THREE.MeshStandardMaterial({
      color: kind === 'apex_leviathan' ? 0x1b1e29 : 0x151924,
      metalness: 0.85,
      roughness: 0.28,
      bumpMap: this.chitinTex,
      bumpScale: 0.025,
    });
    const coreMat = new THREE.MeshStandardMaterial({
      color: accentColor,
      emissive: new THREE.Color(accentColor),
      emissiveIntensity: 2.3,
      metalness: 0.3,
      roughness: 0.2,
    });
    const darkMetalMat = new THREE.MeshStandardMaterial({
      color: 0x0b0e14,
      metalness: 0.9,
      roughness: 0.35,
    });

    const spinRings: THREE.Mesh[] = [];
    const blades: THREE.Mesh[] = [];
    let maxHp = 85;
    let maxShieldHp = 0;
    let name = 'Wraith-IX Drone';
    let baseDistance = 8.5 + Math.random() * 4.5;
    let radiusWorld = 0.85;

    if (kind === 'wraith_drone') {
      maxHp = 65 + wave * 12;
      name = 'WRAITH-IX RECON';
      radiusWorld = 0.8;

      const hull = new THREE.Mesh(new THREE.OctahedronGeometry(0.42, 1), armorMat);
      hull.scale.set(1.25, 0.72, 1.45);
      group.add(hull);

      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.14, 16, 16), coreMat);
      eye.position.set(0, 0.02, 0.48);
      group.add(eye);

      // Swept stealth wings
      for (const side of [-1, 1]) {
        const wing = new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.05, 0.36), armorMat);
        wing.position.set(side * 0.62, 0.04, -0.05);
        wing.rotation.z = side * -0.22;
        wing.rotation.y = side * 0.28;
        group.add(wing);

        const tip = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.04, 0.22), coreMat);
        tip.position.set(side * 0.98, -0.03, -0.14);
        group.add(tip);
        blades.push(wing);
      }

      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.62, 0.025, 10, 32), coreMat);
      ring.rotation.x = Math.PI / 2;
      group.add(ring);
      spinRings.push(ring);
    } else if (kind === 'xenon_stalker') {
      maxHp = 135 + wave * 22;
      name = 'XENON VANGUARD';
      baseDistance = 9.5 + Math.random() * 4;
      radiusWorld = 1.05;

      // Armored biomech torso + glowing rib core
      const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.18, 0.9, 8), armorMat);
      group.add(torso);
      const ribCore = new THREE.Mesh(new THREE.OctahedronGeometry(0.24, 1), coreMat);
      ribCore.position.set(0, 0.1, 0.18);
      group.add(ribCore);

      // Crested predator head & dual optic visor
      const head = new THREE.Mesh(new THREE.ConeGeometry(0.24, 0.52, 6), armorMat);
      head.rotation.x = Math.PI / 2 + 0.3;
      head.position.set(0, 0.66, 0.12);
      group.add(head);

      for (const side of [-1, 1]) {
        const visor = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.032, 0.08), coreMat);
        visor.position.set(side * 0.09, 0.66, 0.24);
        visor.rotation.z = side * -0.25;
        group.add(visor);

        const pauldron = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.22, 0.36), armorMat);
        pauldron.position.set(side * 0.44, 0.36, 0);
        pauldron.rotation.z = side * -0.35;
        group.add(pauldron);

        // Energy Scythe blades
        const scythe = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.85, 0.16), darkMetalMat);
        scythe.position.set(side * 0.62, -0.05, 0.15);
        scythe.rotation.z = side * 0.25;
        const edge = new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.78, 0.05), coreMat);
        edge.position.set(side * -0.04, 0, 0.07);
        scythe.add(edge);
        group.add(scythe);
        blades.push(scythe);
      }
    } else {
      // APEX LEVIATHAN BOSS
      maxHp = 480 + wave * 90;
      maxShieldHp = 140;
      name = 'APEX LEVIATHAN [BOSS]';
      baseDistance = 12.0;
      radiusWorld = 1.65;

      const coreSphere = new THREE.Mesh(new THREE.IcosahedronGeometry(0.68, 1), coreMat);
      group.add(coreSphere);

      const shell = new THREE.Mesh(new THREE.DodecahedronGeometry(0.88, 0), armorMat);
      shell.scale.set(1.15, 0.9, 1.15);
      group.add(shell);

      for (let i = 0; i < 2; i++) {
        const ring = new THREE.Mesh(
          new THREE.TorusGeometry(1.35 + i * 0.32, 0.055, 10, 40),
          i === 0 ? armorMat : coreMat
        );
        ring.rotation.x = i === 0 ? 0.55 : -0.6;
        ring.rotation.y = i * 0.9;
        group.add(ring);
        spinRings.push(ring);
      }

      // Twin heavy plasma cannons
      for (const side of [-1, 1]) {
        const cannon = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.18, 1.1, 8), darkMetalMat);
        cannon.rotation.x = Math.PI / 2;
        cannon.position.set(side * 1.15, -0.1, 0.25);
        const muzzle = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.12, 8), coreMat);
        muzzle.rotation.x = Math.PI / 2;
        muzzle.position.set(side * 1.15, -0.1, 0.82);
        group.add(cannon, muzzle);
        blades.push(cannon);
      }
    }

    // Spawn within a readable forward arc (-65deg..+65deg initially, then roams around!)
    const yaw = (Math.random() - 0.5) * 1.8;
    const pitch = (Math.random() - 0.35) * 0.45;
    const entity: AlienEntity = {
      id,
      kind,
      name,
      mesh: group,
      coreMat,
      armorMat,
      spinRings,
      blades,
      hp: maxHp,
      maxHp,
      shieldHp: maxShieldHp,
      maxShieldHp,
      yaw,
      pitch,
      distance: baseDistance,
      baseDistance,
      orbitSpeed: (Math.random() > 0.5 ? 1 : -1) * (0.14 + Math.random() * 0.22),
      bobPhase: Math.random() * Math.PI * 2,
      attackTimer: 1.8 + Math.random() * 2.2,
      hitFlash: 0,
      radiusWorld,
    };

    this.updateAlienPosition(entity);
    this.scene.add(group);
    this.aliens.push(entity);
    return entity;
  }

  private updateAlienPosition(a: AlienEntity) {
    const cosP = Math.cos(a.pitch);
    a.mesh.position.set(
      Math.sin(a.yaw) * cosP * a.distance,
      Math.sin(a.pitch) * a.distance + 0.15,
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

  /**
   * Syncs 3D Holographic opponents (for Holo-Bots in Room Mode or virtual training).
   */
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
          opacity: 0.9,
        });
        const visorMat = new THREE.MeshStandardMaterial({
          color: palette.hex,
          emissive: new THREE.Color(palette.hex),
          emissiveIntensity: 2.2,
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
          yaw: (idx % 2 === 0 ? -0.35 : 0.35) + (Math.random() - 0.5) * 0.2,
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
   * Fires a 3D laser/plasma bolt from weapon muzzle toward aim screen point (nx, ny in -1..1 NDC).
   */
  fireBlasterVisual(
    ndcX: number,
    ndcY: number,
    colorHex = '#00f0ff',
    onAlienHit?: (
      alien: AlienEntity,
      damage: number,
      isCrit: boolean,
      sx: number,
      sy: number
    ) => void
  ): { hitAlien: AlienEntity | null; isCrit: boolean; hitIncomingId: string | null } {
    this.recoilOffset = 0.085;
    this.recoilPitch = 0.075;
    this.muzzleFlashTimer = 0.055;
    this.muzzleFlashGroup.visible = true;
    this.muzzleFlashGroup.rotation.z = Math.random() * Math.PI;
    this.muzzleLight.color.set(colorHex);
    this.muzzleLight.intensity = 6.5;

    const raycaster = new THREE.Raycaster();
    raycaster.setFromCamera(new THREE.Vector2(ndcX, ndcY), this.camera);

    // 1. Check if shooting down an incoming enemy Energy Ball!
    for (const proj of this.projectiles) {
      if (proj.isFriendly || !proj.isEnergyBall) continue;
      const dist = raycaster.ray.distanceToPoint(proj.mesh.position);
      if (dist < 0.65) {
        this.spawnExplosionParticles(proj.mesh.position.clone(), proj.colorHex, 24, 1.3);
        this.scene.remove(proj.mesh);
        proj.age = proj.maxAge + 1;
        return { hitAlien: null, isCrit: false, hitIncomingId: proj.id };
      }
    }

    // 2. Raycast against Aliens in 3D space
    let hitPoint = raycaster.ray.origin
      .clone()
      .add(raycaster.ray.direction.clone().multiplyScalar(24));
    let hitAlien: AlienEntity | null = null;
    let isCrit = false;

    const alienIntersects = raycaster.intersectObjects(
      this.aliens.map((a) => a.mesh),
      true
    );

    if (alienIntersects.length > 0) {
      const hit = alienIntersects[0];
      hitPoint = hit.point.clone();
      let obj: THREE.Object3D | null = hit.object;
      while (obj && obj.parent !== this.scene) {
        obj = obj.parent;
      }
      hitAlien = this.aliens.find((a) => a.mesh === obj) || null;
      if (hitAlien) {
        const localY = hitPoint.y - hitAlien.mesh.position.y;
        isCrit = localY > hitAlien.radiusWorld * 0.22;
        const dmg = isCrit ? 34 : 22;
        const projPos = this.worldToScreen(hitPoint);
        this.spawnExplosionParticles(hitPoint, colorHex, 12, 0.8);
        onAlienHit?.(hitAlien, dmg, isCrit, projPos.x, projPos.y);
      }
    }

    // Spawn 3D tracer beam from gun muzzle world pos to hitPoint
    this.camera.updateMatrixWorld(true);
    const muzzleWorld = new THREE.Vector3();
    this.muzzleFlashGroup.getWorldPosition(muzzleWorld);
    this.spawnLaserBeam(muzzleWorld, hitPoint, colorHex);

    return { hitAlien, isCrit, hitIncomingId: null };
  }

  /**
   * Launches a visible 3D Energy Ball forward along aim ray.
   */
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
      sy: number
    ) => void
  ) {
    const raycaster = new THREE.Raycaster();
    raycaster.setFromCamera(new THREE.Vector2(ndcX, ndcY), this.camera);

    this.camera.updateMatrixWorld(true);
    const spawnPos = new THREE.Vector3();
    this.chargeGroup.getWorldPosition(spawnPos);

    const aimFar = raycaster.ray.origin
      .clone()
      .add(raycaster.ray.direction.clone().multiplyScalar(14));
    const dir = aimFar.sub(spawnPos).normalize();

    const orbGroup = new THREE.Group();
    const shaderMat = createEnergyBallMaterial(colorHex);
    const scale = 0.75 + charge * 0.75;
    const sphere = new THREE.Mesh(new THREE.SphereGeometry(0.24 * scale, 24, 24), shaderMat);
    orbGroup.add(sphere);

    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(0.32 * scale, 0.014, 8, 32),
      new THREE.MeshBasicMaterial({
        color: colorHex,
        transparent: true,
        opacity: 0.9,
        blending: THREE.AdditiveBlending,
      })
    );
    ring.rotation.x = 1.0;
    orbGroup.add(ring);

    const orbLight = new THREE.PointLight(colorHex, 3.2, 6);
    orbGroup.add(orbLight);

    orbGroup.position.copy(spawnPos);
    this.scene.add(orbGroup);

    this.recoilOffset = 0.14;
    this.recoilPitch = 0.11;

    this.projectiles.push({
      id: `p-${this.entityCounter++}`,
      mesh: orbGroup,
      shaderMat,
      velocity: dir.multiplyScalar(17 + charge * 5),
      age: 0,
      maxAge: 2.2,
      isFriendly: true,
      isEnergyBall: true,
      damage: Math.round(68 + charge * 58),
      splashRadius: 2.6,
      colorHex,
      onResolveHit,
    });
  }

  /**
   * Spawns a dramatic incoming enemy Energy Ball or Plasma Bolt flying toward player camera.
   */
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
      const mesh = new THREE.Mesh(new THREE.SphereGeometry(0.34, 24, 24), shaderMat);
      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(0.45, 0.018, 8, 32),
        new THREE.MeshBasicMaterial({
          color: colorHex,
          transparent: true,
          opacity: 0.9,
          blending: THREE.AdditiveBlending,
        })
      );
      ring.rotation.x = 0.8;
      group.add(mesh, ring);
    } else {
      const bolt = new THREE.Mesh(
        new THREE.SphereGeometry(0.11, 12, 12),
        new THREE.MeshBasicMaterial({ color: colorHex })
      );
      const halo = new THREE.Mesh(
        new THREE.SphereGeometry(0.19, 12, 12),
        new THREE.MeshBasicMaterial({
          color: colorHex,
          transparent: true,
          opacity: 0.45,
          blending: THREE.AdditiveBlending,
        })
      );
      group.add(bolt, halo);
    }

    group.position.copy(start);
    this.scene.add(group);

    this.projectiles.push({
      id,
      mesh: group,
      shaderMat,
      velocity: vel,
      age: 0,
      maxAge: travelSec,
      isFriendly: false,
      isEnergyBall,
      damage,
      splashRadius: 0,
      colorHex,
      fromName,
    });
  }

  spawnShockwaveEffect(colorHex = '#00f0ff') {
    const mat = new THREE.MeshBasicMaterial({
      color: colorHex,
      transparent: true,
      opacity: 0.9,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(new THREE.RingGeometry(0.2, 0.42, 48), mat);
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
    this.triggerScreenShake(0.06);
  }

  damageAlien(
    alien: AlienEntity,
    rawDmg: number,
    isCrit: boolean
  ): { killed: boolean; blocked: boolean; actualDmg: number } {
    alien.hitFlash = 1.0;
    let actualDmg = rawDmg;
    let blocked = false;

    if (alien.shieldHp > 0) {
      blocked = true;
      const absorbed = Math.min(alien.shieldHp, rawDmg);
      alien.shieldHp -= absorbed;
      actualDmg = Math.max(2, Math.round(rawDmg * 0.25));
    }

    alien.hp = Math.max(0, alien.hp - actualDmg);
    const posScreen = this.worldToScreen(alien.mesh.position);
    this.onAlienDamaged?.(alien, actualDmg, isCrit, blocked, posScreen.x, posScreen.y);

    if (alien.hp <= 0) {
      this.spawnExplosionParticles(
        alien.mesh.position.clone(),
        alien.kind === 'apex_leviathan' ? '#ff9f1c' : '#00f0ff',
        alien.kind === 'apex_leviathan' ? 42 : 24,
        alien.kind === 'apex_leviathan' ? 1.8 : 1.15
      );
      this.scene.remove(alien.mesh);
      this.aliens = this.aliens.filter((a) => a.id !== alien.id);
      this.onAlienKilled?.(alien, posScreen.x, posScreen.y);
      return { killed: true, blocked, actualDmg };
    }
    return { killed: false, blocked, actualDmg };
  }

  private spawnLaserBeam(start: THREE.Vector3, end: THREE.Vector3, colorHex: string) {
    const dist = start.distanceTo(end);
    if (dist < 0.1) return;
    const mat = new THREE.MeshBasicMaterial({
      color: colorHex,
      transparent: true,
      opacity: 0.95,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const geom = new THREE.CylinderGeometry(0.014, 0.022, dist, 6);
    geom.rotateX(Math.PI / 2);
    const mesh = new THREE.Mesh(geom, mat);
    mesh.position.copy(start).lerp(end, 0.5);
    mesh.lookAt(end);
    this.scene.add(mesh);
    this.beams.push({ mesh, age: 0, maxAge: 0.11 });
  }

  spawnExplosionParticles(pos: THREE.Vector3, colorHex: string, count = 20, scale = 1.0) {
    const geom = new THREE.OctahedronGeometry(0.06 * scale, 0);
    for (let i = 0; i < count; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: i % 3 === 0 ? 0xffffff : colorHex,
        transparent: true,
        opacity: 1,
        blending: THREE.AdditiveBlending,
      });
      const mesh = new THREE.Mesh(geom, mat);
      mesh.position.copy(pos);
      const vel = new THREE.Vector3(
        (Math.random() - 0.5) * 2,
        (Math.random() - 0.5) * 2,
        (Math.random() - 0.5) * 2
      )
        .normalize()
        .multiplyScalar((2.5 + Math.random() * 5.5) * scale);
      this.scene.add(mesh);
      this.particles.push({
        mesh,
        vel,
        age: 0,
        maxAge: 0.45 + Math.random() * 0.35,
        rotSpeed: new THREE.Vector3(Math.random() * 8, Math.random() * 8, Math.random() * 8),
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
      const toEntity = a.mesh.position.clone().sub(this.camera.position).normalize();
      const bearingRad = Math.atan2(toEntity.dot(right), toEntity.dot(forward));
      const p = this.worldToScreen(a.mesh.position);
      const pixelSize = Math.max(46, (a.radiusWorld * 1.9 * h) / Math.max(1.5, a.distance));
      const visible = p.inFront && p.x > -80 && p.x < w + 80 && p.y > -80 && p.y < h + 80;
      results.push({
        id: a.id,
        kind: 'alien',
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
        isBoss: a.kind === 'apex_leviathan',
        colorHex:
          a.kind === 'apex_leviathan'
            ? '#ff9f1c'
            : a.kind === 'xenon_stalker'
              ? '#ff2e63'
              : '#00e5ff',
      });
    }

    for (const bot of this.holoBots.values()) {
      if (!bot.config.alive) continue;
      const pos = bot.group.position.clone();
      const toEntity = pos.clone().sub(this.camera.position).normalize();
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
        isBoss: false,
        colorHex: palette.hex,
      });
    }

    return results;
  }

  getActiveAliensCount(): number {
    return this.aliens.length;
  }

  /**
   * Strips active shields and deals EMP AOE damage across all live aliens.
   */
  applyEmpBlastToAllAliens(damage: number): number {
    let hitCount = 0;
    for (const alien of [...this.aliens]) {
      alien.shieldHp = 0;
      this.spawnExplosionParticles(alien.mesh.position.clone(), '#ffb800', 14, 1.0);
      this.damageAlien(alien, damage, true);
      hitCount += 1;
    }
    return hitCount;
  }

  update(dt: number, elapsed: number) {
    // 1. Update camera orientation + screen shake
    const targetYaw = this.lookYaw + this.gyroYawOffset;
    const targetPitch = THREE.MathUtils.clamp(this.lookPitch + this.gyroPitchOffset, -1.0, 1.0);
    const euler = new THREE.Euler(targetPitch, targetYaw, 0, 'YXZ');
    this.camera.quaternion.setFromEuler(euler);

    if (this.screenShake > 0.001) {
      this.camera.position.set(
        (Math.random() - 0.5) * this.screenShake,
        (Math.random() - 0.5) * this.screenShake,
        0
      );
      this.screenShake = Math.max(0, this.screenShake - dt * 0.25);
    } else {
      this.camera.position.set(0, 0, 0);
    }

    // 2. Weapon recoil & heat glow
    this.recoilOffset = Math.max(0, this.recoilOffset - dt * 0.58);
    this.recoilPitch = Math.max(0, this.recoilPitch - dt * 0.48);
    const idleSwayX = Math.sin(elapsed * 1.9) * 0.004;
    const idleSwayY = Math.cos(elapsed * 2.8) * 0.003;
    this.weaponSlide.position.set(idleSwayX, idleSwayY, this.recoilOffset);
    this.weaponSlide.rotation.set(this.recoilPitch, 0, 0);

    if (this.muzzleFlashTimer > 0) {
      this.muzzleFlashTimer -= dt;
      if (this.muzzleFlashTimer <= 0) {
        this.muzzleFlashGroup.visible = false;
        this.muzzleLight.intensity = 0;
      }
    }

    const coolColor = new THREE.Color(0x00b4d8);
    const hotColor = new THREE.Color(0xff3d00);
    const heatCol = coolColor.lerp(hotColor, this.weaponHeat);
    this.heatSinkMat.color.copy(heatCol);
    this.heatSinkMat.emissive.copy(heatCol);
    this.heatSinkMat.emissiveIntensity = 0.8 + this.weaponHeat * 2.4;

    // 3. Charging Energy Ball animation
    if (this.isCharging) {
      this.chargeGroup.visible = true;
      const sc = 0.35 + this.currentCharge * 0.95;
      this.chargeGroup.scale.setScalar(sc);
      this.chargeMat.uniforms.uTime.value = elapsed;
      this.chargeMat.uniforms.uIntensity.value = 0.75 + this.currentCharge * 0.55;
      this.chargeRings.forEach((ring, idx) => {
        ring.rotation.z += dt * (4 + idx * 3);
        ring.rotation.x += dt * (2.5 - idx * 1.5);
      });
    } else {
      this.chargeGroup.visible = false;
    }

    // 4. Player Defensive Shield shader update
    const targetOpacity = this.playerShieldActive ? 0.86 : 0;
    this.playerShieldOpacity += (targetOpacity - this.playerShieldOpacity) * Math.min(1, dt * 14);
    this.playerShieldPulse = Math.max(0, this.playerShieldPulse - dt * 3.2);
    this.playerShieldMesh.visible = this.playerShieldOpacity > 0.02;
    this.playerShieldMat.uniforms.uTime.value = elapsed;
    this.playerShieldMat.uniforms.uOpacity.value = this.playerShieldOpacity;
    this.playerShieldMat.uniforms.uImpactPulse.value = this.playerShieldPulse;

    // 5. Animate Aliens + trigger enemy attacks
    for (const a of this.aliens) {
      a.yaw += a.orbitSpeed * dt;
      a.bobPhase += dt * (a.kind === 'wraith_drone' ? 2.6 : 1.7);
      a.distance = a.baseDistance + Math.sin(a.bobPhase * 0.7) * 0.9;
      a.pitch = Math.sin(a.bobPhase * 0.45) * 0.25 + 0.08;
      this.updateAlienPosition(a);

      a.spinRings.forEach((ring, idx) => {
        ring.rotation.z += dt * (2.2 + idx * 1.2);
        ring.rotation.y += dt * (idx === 0 ? 0.8 : -1.1);
      });
      a.blades.forEach((blade, idx) => {
        blade.rotation.x = Math.sin(elapsed * 3.2 + idx) * 0.14;
      });

      if (a.hitFlash > 0) {
        a.hitFlash = Math.max(0, a.hitFlash - dt * 6);
        a.armorMat.emissive.setHex(0xffffff);
        a.armorMat.emissiveIntensity = a.hitFlash * 0.65;
      } else {
        a.armorMat.emissiveIntensity = 0;
      }

      a.attackTimer -= dt;
      if (a.attackTimer <= 0) {
        const isBossBall = a.kind === 'apex_leviathan' && Math.random() < 0.65;
        a.attackTimer =
          a.kind === 'apex_leviathan'
            ? 2.2 + Math.random() * 1.3
            : a.kind === 'xenon_stalker'
              ? 2.8 + Math.random() * 1.8
              : 3.6 + Math.random() * 2.4;

        const projId = `enemy-${this.entityCounter++}`;
        const travelSec = isBossBall ? 1.15 : 0.85;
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

    // 6. Animate Holo-Bots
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

    // 7. Update Projectiles & Check Collisions
    const remainingProj: ActiveProjectile[] = [];
    for (const p of this.projectiles) {
      p.age += dt;
      p.mesh.position.addScaledVector(p.velocity, dt);
      if (p.shaderMat) {
        p.shaderMat.uniforms.uTime.value = elapsed;
      }
      p.mesh.rotation.y += dt * 4.5;

      // Friendly Energy Ball collision vs Aliens
      let consumed = false;
      if (p.isFriendly && p.isEnergyBall) {
        for (const a of this.aliens) {
          if (p.mesh.position.distanceTo(a.mesh.position) <= a.radiusWorld + 0.45) {
            consumed = true;
            this.spawnExplosionParticles(p.mesh.position.clone(), p.colorHex, 34, 1.5);
            const screen = this.worldToScreen(a.mesh.position);
            p.onResolveHit?.(a, p.damage, true, screen.x, screen.y);
            // AOE splash to nearby aliens
            for (const other of [...this.aliens]) {
              if (
                other.id !== a.id &&
                other.mesh.position.distanceTo(p.mesh.position) <= p.splashRadius
              ) {
                const s2 = this.worldToScreen(other.mesh.position);
                p.onResolveHit?.(other, Math.round(p.damage * 0.5), false, s2.x, s2.y);
              }
            }
            break;
          }
        }
      }

      if (!consumed && p.age >= p.maxAge) {
        consumed = true;
        if (!p.isFriendly) {
          // Enemy projectile reached player!
          this.onEnemyAttack?.({
            kind: p.isEnergyBall ? 'energy_ball' : 'plasma_bolt',
            damage: p.damage,
            fromName: p.fromName || 'Hostile',
            colorHex: p.colorHex,
            projectileId: p.id,
          });
          if (p.isEnergyBall) {
            this.spawnExplosionParticles(p.mesh.position.clone(), p.colorHex, 18, 1.0);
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

    // 8. Beams, Shockwaves, Sparks
    this.beams = this.beams.filter((b) => {
      b.age += dt;
      if (b.age >= b.maxAge) {
        this.scene.remove(b.mesh);
        b.mesh.geometry.dispose();
        (b.mesh.material as THREE.Material).dispose();
        return false;
      }
      (b.mesh.material as THREE.MeshBasicMaterial).opacity = 1 - b.age / b.maxAge;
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
      s.mat.opacity = (1 - prog) * 0.85;
      return true;
    });

    this.particles = this.particles.filter((pt) => {
      pt.age += dt;
      if (pt.age >= pt.maxAge) {
        this.scene.remove(pt.mesh);
        (pt.mesh.material as THREE.Material).dispose();
        return false;
      }
      pt.mesh.position.addScaledVector(pt.vel, dt);
      pt.vel.multiplyScalar(0.95);
      pt.mesh.rotation.x += pt.rotSpeed.x * dt;
      pt.mesh.rotation.y += pt.rotSpeed.y * dt;
      const mat = pt.mesh.material as THREE.MeshBasicMaterial;
      mat.opacity = 1 - pt.age / pt.maxAge;
      return true;
    });

    this.renderer.render(this.scene, this.camera);
  }

  dispose() {
    this.clearAliens();
    this.envMap.dispose();
    this.carbonTex.dispose();
    this.chitinTex.dispose();
    this.renderer.dispose();
  }
}
