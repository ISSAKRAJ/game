import { PLAYER_PALETTE, type PlayerState } from '../../shared/protocol';
import type { ScreenBox } from '../vision/cameraManager';
import type { TrackedPerson } from '../vision/personDetector';
import type { ProjectedEntityHud, RadarIncomingBlip } from './arThreeEngine';
import type { WeaponSpec } from '../game/arsenal';

export interface FloatingDamageText {
  id: string;
  x: number;
  y: number;
  text: string;
  color: string;
  scale: number;
  age: number;
  maxAge: number;
}

export interface TargetBoxMeta {
  id: string;
  kind: 'person' | 'holobot' | 'alien';
  trackId?: string;
  box: ScreenBox;
  name: string;
  colorHex: string;
  hp: number;
  maxHp: number;
  shieldActive: boolean;
  shieldEnergy: number;
  maxShieldEnergy: number;
  distance?: number;
  isBoss?: boolean;
}

export interface HudRect {
  x: number;
  y: number;
  size: number;
}

export class TacticalHudCanvas {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private backdropCanvas: HTMLCanvasElement | null = null;
  private backdropCtx: CanvasRenderingContext2D | null = null;
  private hitMarkerAge = 0;
  private hitMarkerColor = '#ffffff';
  private hitMarkerCrit = false;
  private recoilBloom = 0;
  private floatingTexts: FloatingDamageText[] = [];
  private trailHpMap = new Map<string, number>();

  // Battle Recorder state
  private recorder: MediaRecorder | null = null;
  private recordedChunks: Blob[] = [];
  private recordCanvas: HTMLCanvasElement | null = null;
  private recordCtx: CanvasRenderingContext2D | null = null;
  private isRecording = false;
  private recordingStartMs = 0;

  // Deterministic skyline silhouette seed
  private skyline: Array<{ x: number; w: number; h: number; beacon: boolean }> = [];

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d')!;
    for (let i = 0; i < 24; i++) {
      this.skyline.push({
        x: i / 24,
        w: 0.025 + ((i * 37) % 10) * 0.004,
        h: 0.06 + ((i * 53) % 14) * 0.011,
        beacon: i % 4 === 0,
      });
    }
  }

  setBackdropCanvas(canvas: HTMLCanvasElement | null) {
    this.backdropCanvas = canvas;
    this.backdropCtx = canvas ? canvas.getContext('2d') : null;
  }

  resize(width: number, height: number) {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = Math.floor(width * dpr);
    this.canvas.height = Math.floor(height * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (this.backdropCanvas && this.backdropCtx) {
      this.backdropCanvas.width = Math.floor(width * dpr);
      this.backdropCanvas.height = Math.floor(height * dpr);
      this.backdropCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
  }

  triggerHitMarker(color = '#ffffff', crit = false) {
    this.hitMarkerAge = 0.24;
    this.hitMarkerColor = color;
    this.hitMarkerCrit = crit;
  }

  addRecoilBloom(amount = 10) {
    this.recoilBloom = Math.min(30, this.recoilBloom + amount);
  }

  spawnFloatingText(x: number, y: number, text: string, color = '#00f0ff', scale = 1) {
    this.floatingTexts.push({
      id: `${Date.now()}-${Math.random()}`,
      x: x + (Math.random() - 0.5) * 20,
      y: y - 10,
      text,
      color,
      scale,
      age: 0,
      maxAge: 0.92,
    });
  }

  buildTargets({
    trackedPeople,
    roomPlayers,
    projectedEntities,
    myPlayerId,
  }: {
    trackedPeople: TrackedPerson[];
    roomPlayers: PlayerState[];
    projectedEntities: ProjectedEntityHud[];
    myPlayerId: string | null;
  }): TargetBoxMeta[] {
    const targets: TargetBoxMeta[] = [];
    const playerById = new Map(roomPlayers.map((p) => [p.id, p]));

    for (const tr of trackedPeople) {
      const player = tr.assignedPlayerId ? playerById.get(tr.assignedPlayerId) : undefined;
      if (player && player.id === myPlayerId) continue;
      const palette = player ? PLAYER_PALETTE[player.color] : PLAYER_PALETTE.cyan;
      targets.push({
        id: player ? player.id : tr.trackId,
        kind: 'person',
        trackId: tr.trackId,
        box: tr.screenBox,
        name: player ? player.name : 'UNIDENTIFIED CONTACT',
        colorHex: palette.hex,
        hp: player ? player.hp : 100,
        maxHp: player ? player.maxHp : 100,
        shieldActive: player ? player.shieldActive : false,
        shieldEnergy: player ? player.shieldEnergy : 0,
        maxShieldEnergy: player ? player.maxShieldEnergy : 100,
      });
    }

    for (const ent of projectedEntities) {
      if (!ent.visible) continue;
      targets.push({
        id: ent.id,
        kind: ent.kind,
        box: {
          x: ent.screenX - ent.width / 2,
          y: ent.screenY - ent.height / 2,
          width: ent.width,
          height: ent.height,
        },
        name: ent.name,
        colorHex: ent.colorHex,
        hp: ent.hp,
        maxHp: ent.maxHp,
        shieldActive: ent.shieldActive,
        shieldEnergy: ent.shieldHp,
        maxShieldEnergy: ent.maxShieldHp,
        distance: ent.distance,
        isBoss: ent.isBoss,
      });
    }

    return targets;
  }

  render({
    dt,
    elapsed,
    width,
    height,
    simulatedCamera,
    aimX,
    aimY,
    weaponHeat,
    overheated,
    energyCharge,
    shieldEnergy,
    shieldActive,
    weaponSpec,
    accentHex,
    targets,
    projectedEntities,
    incomingBlips,
    cameraYaw,
    radarRect,
    damageFlash,
    incomingWarning,
  }: {
    dt: number;
    elapsed: number;
    width: number;
    height: number;
    simulatedCamera: boolean;
    aimX: number;
    aimY: number;
    weaponHeat: number;
    overheated: boolean;
    energyCharge: number;
    shieldEnergy: number;
    shieldActive: boolean;
    weaponSpec: WeaponSpec;
    accentHex: string;
    targets: TargetBoxMeta[];
    projectedEntities: ProjectedEntityHud[];
    incomingBlips: RadarIncomingBlip[];
    cameraYaw: number;
    radarRect: HudRect;
    damageFlash: number;
    incomingWarning: boolean;
  }) {
    const ctx = this.ctx;
    ctx.clearRect(0, 0, width, height);

    if (this.backdropCtx) {
      if (simulatedCamera) {
        this.drawAtmosphericHoloArena(this.backdropCtx, width, height, elapsed, cameraYaw);
      } else {
        this.backdropCtx.clearRect(0, 0, width, height);
      }
    }

    // Subtle visor vignette & safe corner ticks
    this.drawVisorFrame(ctx, width, height, shieldActive, damageFlash);

    // Determine aimed target & de-conflict floating nameplate Y positions so enemies stay clear!
    let lockedTarget: TargetBoxMeta | null = null;
    const placedPlates: Array<{ x1: number; x2: number; y1: number; y2: number }> = [];
    const sortedTargets = [...targets].sort((a, b) => a.box.y - b.box.y);

    const isPortrait = width < 680;
    const isShortLandscape = height < 500 && width > height;
    const safeLeft = isPortrait ? 10 : isShortLandscape ? 112 : 164;
    const safeRight = isPortrait ? 10 : isShortLandscape ? 128 : 176;
    const safeTop = isPortrait ? 108 : isShortLandscape ? 54 : 74;
    const safeBot = isPortrait ? 138 : isShortLandscape ? 82 : 108;

    for (const t of sortedTargets) {
      const isAimed =
        aimX >= t.box.x - 16 &&
        aimX <= t.box.x + t.box.width + 16 &&
        aimY >= t.box.y - 16 &&
        aimY <= t.box.y + t.box.height + 16;
      if (isAimed) lockedTarget = t;

      const maxBarW = Math.min(168, Math.max(92, width - safeLeft - safeRight - 16));
      const barW = Math.max(Math.min(114, maxBarW), Math.min(maxBarW, t.box.width * 0.96));
      const maxBarX = Math.max(safeLeft, width - safeRight - barW);
      const barX = Math.max(safeLeft, Math.min(maxBarX, t.box.x + t.box.width / 2 - barW / 2));
      let barY = Math.max(safeTop, Math.min(height - safeBot, t.box.y - 20));

      // Vertical de-overlap nudging
      for (const prev of placedPlates) {
        const horizOverlap = barX < prev.x2 + 6 && barX + barW > prev.x1 - 6;
        const vertOverlap = Math.abs(barY - prev.y1) < 28;
        if (horizOverlap && vertOverlap) {
          barY = Math.max(safeTop, prev.y1 - 30);
        }
      }
      placedPlates.push({ x1: barX, x2: barX + barW, y1: barY, y2: barY + 26 });

      this.drawTargetOverlay(ctx, t, isAimed, elapsed, dt, barX, barY, barW);
    }

    // Off-screen directional threat indicators strictly inside safe inner frame
    this.drawOffscreenIndicators(ctx, width, height, projectedEntities);

    // Fixed-order Live Tactical Alien Radar (exact anchor matching Left Rail slot)
    this.drawLiveAlienRadar(ctx, radarRect, elapsed, cameraYaw, projectedEntities, incomingBlips);

    // Weapon-specific Dynamic Reticle
    this.recoilBloom = Math.max(0, this.recoilBloom - dt * 52);
    this.hitMarkerAge = Math.max(0, this.hitMarkerAge - dt);
    this.drawReticle(
      ctx,
      aimX,
      aimY,
      lockedTarget !== null,
      weaponHeat,
      overheated,
      energyCharge,
      shieldEnergy,
      shieldActive,
      weaponSpec,
      accentHex
    );

    // Slim non-intrusive incoming warning at top edge below bar
    if (incomingWarning) {
      const pulse = 0.55 + 0.45 * Math.sin(elapsed * 16);
      ctx.save();
      ctx.fillStyle = `rgba(255, 46, 99, ${0.22 * pulse})`;
      ctx.fillRect(0, 0, width, height);
      ctx.fillStyle = 'rgba(18, 6, 12, 0.88)';
      ctx.strokeStyle = 'rgba(255, 46, 99, 0.8)';
      ctx.lineWidth = 1.5;
      const bw = Math.min(390, width - 24);
      const bx = (width - bw) / 2;
      const by = isPortrait ? 104 : isShortLandscape ? 50 : 66;
      ctx.fillRect(bx, by, bw, 26);
      ctx.strokeRect(bx, by, bw, 26);
      ctx.font = `800 ${width < 420 ? 9 : 11}px Orbitron, sans-serif`;
      ctx.textAlign = 'center';
      ctx.fillStyle = '#ffd5df';
      ctx.fillText(
        width < 420 ? 'INCOMING ORB — SHIELD [Q]' : 'INCOMING PLASMA ORB — SHIELD [Q] OR SHOOT IT',
        width / 2,
        by + 17
      );
      ctx.restore();
    }

    // Crisp Floating Damage & Credit Popups
    this.floatingTexts = this.floatingTexts.filter((ft) => {
      ft.age += dt;
      if (ft.age >= ft.maxAge) return false;
      const p = ft.age / ft.maxAge;
      const alpha = 1 - Math.pow(p, 1.75);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.font = `800 ${Math.round(16 * ft.scale)}px Orbitron, sans-serif`;
      ctx.textAlign = 'center';
      ctx.fillStyle = 'rgba(4, 7, 14, 0.9)';
      ctx.fillText(ft.text, ft.x + 1.5, ft.y - p * 44 + 1.5);
      ctx.fillStyle = ft.color;
      ctx.fillText(ft.text, ft.x, ft.y - p * 44);
      ctx.restore();
      return true;
    });
  }

  /**
   * Upgraded atmospheric sci-fi orbital arena backdrop with skyline parallax tied to cameraYaw.
   */
  private drawAtmosphericHoloArena(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    elapsed: number,
    cameraYaw: number
  ) {
    ctx.save();
    const horizon = h * 0.58;

    // Sky gradient: deep obsidian-teal zenith -> atmospheric cyan-slate horizon
    const sky = ctx.createLinearGradient(0, 0, 0, horizon);
    sky.addColorStop(0, '#040812');
    sky.addColorStop(0.55, '#091829');
    sky.addColorStop(0.88, '#0f2b42');
    sky.addColorStop(1, '#164259');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, w, horizon);

    // Subtle solar horizon halo shifting slightly with camera yaw for 360° depth
    const yawWrap = ((cameraYaw % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
    const sunX = w * 0.5 - ((yawWrap > Math.PI ? yawWrap - Math.PI * 2 : yawWrap) / Math.PI) * w * 0.45;
    const sunGlow = ctx.createRadialGradient(sunX, horizon, 10, sunX, horizon, w * 0.46);
    sunGlow.addColorStop(0, 'rgba(0, 240, 255, 0.24)');
    sunGlow.addColorStop(0.42, 'rgba(25, 255, 140, 0.08)');
    sunGlow.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = sunGlow;
    ctx.fillRect(0, 0, w, h);

    // Distant silhouetted monolith skyline scrolling smoothly with 360° yaw!
    const parallaxOffset = (-cameraYaw / (Math.PI * 2)) * w;
    for (let rep = -1; rep <= 1; rep++) {
      for (const b of this.skyline) {
        const bx = ((b.x * w + parallaxOffset + rep * w) % w + w) % w - b.w * w * 0.5;
        const bw = b.w * w;
        const bh = b.h * h;
        ctx.fillStyle = 'rgba(5, 12, 22, 0.85)';
        ctx.fillRect(bx, horizon - bh, bw, bh);
        ctx.strokeStyle = 'rgba(0, 240, 255, 0.08)';
        ctx.lineWidth = 1;
        ctx.strokeRect(bx, horizon - bh, bw, bh);
        if (b.beacon) {
          const blink = 0.4 + 0.6 * Math.sin(elapsed * 2.5 + b.x * 19);
          ctx.fillStyle = `rgba(255, 90, 95, ${blink * 0.7})`;
          ctx.beginPath();
          ctx.arc(bx + bw / 2, horizon - bh - 3, 2, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }

    // Crisp dark metallic floor deck
    const floor = ctx.createLinearGradient(0, horizon, 0, h);
    floor.addColorStop(0, '#071422');
    floor.addColorStop(0.35, '#050b16');
    floor.addColorStop(1, '#02040a');
    ctx.fillStyle = floor;
    ctx.fillRect(0, horizon, w, h - horizon);

    // Horizon glowing seam
    ctx.strokeStyle = 'rgba(0, 240, 255, 0.42)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(0, horizon);
    ctx.lineTo(w, horizon);
    ctx.stroke();

    // Subtle perspective grid lines
    ctx.strokeStyle = 'rgba(0, 240, 255, 0.11)';
    ctx.lineWidth = 1;
    const yawFrac = (cameraYaw * 3) % 1;
    for (let i = -12; i <= 12; i++) {
      const idx = i + yawFrac;
      ctx.beginPath();
      ctx.moveTo(w / 2 + idx * 24, horizon);
      ctx.lineTo(w / 2 + idx * 175, h);
      ctx.stroke();
    }
    const scroll = (elapsed * 26) % 44;
    for (let r = 0; r < 11; r++) {
      const t = (r * 44 + scroll) / 484;
      const y = horizon + Math.pow(t, 1.65) * (h - horizon);
      ctx.strokeStyle = `rgba(0, 240, 255, ${0.04 + t * 0.13})`;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
      ctx.stroke();
    }

    // Crisp subtle starfield in upper sky
    ctx.fillStyle = 'rgba(210, 242, 255, 0.35)';
    for (let i = 0; i < 40; i++) {
      const sx = (((i * 197 + cameraYaw * -220) % w) + w) % w;
      const sy = ((i * 89) % Math.floor(horizon * 0.72));
      const sz = i % 5 === 0 ? 1.8 : 1.0;
      ctx.fillRect(sx, sy, sz, sz);
    }

    ctx.restore();
  }

  private drawVisorFrame(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    shieldActive: boolean,
    damageFlash: number
  ) {
    ctx.save();
    if (damageFlash > 0.01) {
      const dmgGrad = ctx.createRadialGradient(w / 2, h / 2, w * 0.22, w / 2, h / 2, w * 0.65);
      dmgGrad.addColorStop(0, 'rgba(255, 25, 65, 0)');
      dmgGrad.addColorStop(1, `rgba(255, 25, 65, ${damageFlash * 0.62})`);
      ctx.fillStyle = dmgGrad;
      ctx.fillRect(0, 0, w, h);
    }

    if (shieldActive) {
      const shGrad = ctx.createRadialGradient(w / 2, h / 2, w * 0.28, w / 2, h / 2, w * 0.7);
      shGrad.addColorStop(0, 'rgba(0, 229, 255, 0)');
      shGrad.addColorStop(1, 'rgba(0, 229, 255, 0.24)');
      ctx.fillStyle = shGrad;
      ctx.fillRect(0, 0, w, h);
    }

    ctx.strokeStyle = 'rgba(0, 240, 255, 0.14)';
    ctx.lineWidth = 1;
    const x1 = Math.max(158, w * 0.14);
    const x2 = Math.min(w - 158, w * 0.86);
    const y1 = 68;
    const y2 = h - 92;
    const len = 18;
    ctx.beginPath();
    ctx.moveTo(x1, y1 + len);
    ctx.lineTo(x1, y1);
    ctx.lineTo(x1 + len, y1);
    ctx.moveTo(x2 - len, y1);
    ctx.lineTo(x2, y1);
    ctx.lineTo(x2, y1 + len);
    ctx.moveTo(x1, y2 - len);
    ctx.lineTo(x1, y2);
    ctx.lineTo(x1 + len, y2);
    ctx.moveTo(x2 - len, y2);
    ctx.lineTo(x2, y2);
    ctx.lineTo(x2, y2 - len);
    ctx.stroke();
    ctx.restore();
  }

  private drawTargetOverlay(
    ctx: CanvasRenderingContext2D,
    t: TargetBoxMeta,
    isAimed: boolean,
    elapsed: number,
    dt: number,
    barX: number,
    barY: number,
    barW: number
  ) {
    const { x, y, width: bw, height: bh } = t.box;
    ctx.save();

    const prevTrail = this.trailHpMap.get(t.id) ?? t.hp;
    const nextTrail = prevTrail > t.hp ? Math.max(t.hp, prevTrail - dt * 48) : t.hp;
    this.trailHpMap.set(t.id, nextTrail);

    // Holographic shield ellipse over tracked live people in PvP
    if (t.shieldActive && t.kind === 'person') {
      const cx = x + bw / 2;
      const cy = y + bh / 2;
      const rx = bw * 0.58;
      const ry = bh * 0.54;
      const grad = ctx.createRadialGradient(cx, cy, rx * 0.25, cx, cy, Math.max(rx, ry));
      grad.addColorStop(0, 'rgba(0, 229, 255, 0.04)');
      grad.addColorStop(0.75, 'rgba(0, 229, 255, 0.16)');
      grad.addColorStop(1, 'rgba(0, 229, 255, 0.52)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(130, 245, 255, 0.85)';
      ctx.lineWidth = 2;
      ctx.setLineDash([8, 6]);
      ctx.lineDashOffset = -elapsed * 32;
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // Minimal crisp corner lock brackets (keeps enemy silhouette crystal clear!)
    const bracketColor = isAimed ? '#ff2e63' : t.colorHex;
    ctx.strokeStyle = isAimed ? bracketColor : `${bracketColor}aa`;
    ctx.lineWidth = isAimed ? 2.4 : 1.4;
    const corner = Math.max(9, Math.min(20, Math.min(bw, bh) * 0.18));

    ctx.beginPath();
    ctx.moveTo(x, y + corner);
    ctx.lineTo(x, y);
    ctx.lineTo(x + corner, y);
    ctx.moveTo(x + bw - corner, y);
    ctx.lineTo(x + bw, y);
    ctx.lineTo(x + bw, y + corner);
    ctx.moveTo(x, y + bh - corner);
    ctx.lineTo(x, y + bh);
    ctx.lineTo(x + corner, y + bh);
    ctx.moveTo(x + bw - corner, y + bh);
    ctx.lineTo(x + bw, y + bh);
    ctx.lineTo(x + bw, y + bh - corner);
    ctx.stroke();

    // Compact slim Health Bar + Nameplate
    const barH = t.isBoss ? 7 : 5;
    ctx.fillStyle = 'rgba(5, 9, 18, 0.78)';
    ctx.fillRect(barX - 3, barY - 14, barW + 6, 22 + (t.shieldActive ? 5 : 0));
    ctx.strokeStyle = isAimed ? 'rgba(255,46,99,0.65)' : 'rgba(255,255,255,0.12)';
    ctx.lineWidth = 1;
    ctx.strokeRect(barX - 3, barY - 14, barW + 6, 22 + (t.shieldActive ? 5 : 0));

    ctx.font = '700 9px Orbitron, sans-serif';
    ctx.fillStyle = isAimed ? '#fff' : '#d6e6fa';
    ctx.textAlign = 'left';
    const cleanLabel = t.name
      .toUpperCase()
      .replace('WRAITH-IX RECON', 'WRAITH-IX')
      .replace('XENON VANGUARD', 'VANGUARD')
      .replace('APEX LEVIATHAN', 'LEVIATHAN')
      .slice(0, 15);
    ctx.fillText(cleanLabel, barX, barY - 4);
    ctx.textAlign = 'right';
    ctx.fillStyle = t.isBoss ? '#ffb800' : '#8cb2cf';
    const rightTxt =
      t.distance !== undefined ? `${t.distance.toFixed(0)}m` : `${Math.max(0, Math.round(t.hp))}`;
    ctx.fillText(rightTxt, barX + barW, barY - 4);

    // Track & Drain Trail
    ctx.fillStyle = 'rgba(255, 255, 255, 0.14)';
    ctx.fillRect(barX, barY, barW, barH);
    const trailFrac = Math.max(0, Math.min(1, nextTrail / Math.max(1, t.maxHp)));
    ctx.fillStyle = 'rgba(255, 255, 255, 0.55)';
    ctx.fillRect(barX, barY, barW * trailFrac, barH);

    // Active HP fill
    const hpFrac = Math.max(0, Math.min(1, t.hp / Math.max(1, t.maxHp)));
    ctx.fillStyle = hpFrac > 0.55 ? '#19ff8c' : hpFrac > 0.25 ? '#ffb800' : '#ff2e63';
    ctx.fillRect(barX, barY, barW * hpFrac, barH);

    if (t.shieldActive) {
      const shFrac = Math.max(0, Math.min(1, t.shieldEnergy / Math.max(1, t.maxShieldEnergy)));
      ctx.fillStyle = '#00f0ff';
      ctx.fillRect(barX, barY + barH + 2, barW * shFrac, 3);
    }

    ctx.restore();
  }

  private drawOffscreenIndicators(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    entities: ProjectedEntityHud[]
  ) {
    const isPortrait = w < 680;
    const isShortLandscape = h < 500 && w > h;
    const padX = isPortrait ? 22 : isShortLandscape ? 116 : Math.max(168, w * 0.145);
    const safeTop = isPortrait ? 124 : isShortLandscape ? 60 : 82;
    const safeBot = isPortrait ? h - 148 : isShortLandscape ? h - 84 : h - 104;
    const cx = w / 2;
    const cy = (safeTop + safeBot) / 2;
    const rx = Math.max(88, w / 2 - padX);
    const ry = Math.max(80, (safeBot - safeTop) / 2 - 14);

    for (const ent of entities) {
      if (ent.visible) continue;
      const angle = ent.bearingRad;
      const edgeX = cx + Math.sin(angle) * rx;
      const edgeY = cy - Math.cos(angle) * ry;

      ctx.save();
      ctx.translate(edgeX, edgeY);
      ctx.rotate(angle);
      ctx.fillStyle = ent.isBoss ? '#ff9f1c' : ent.kind === 'holobot' ? ent.colorHex : '#ff2e63';
      ctx.beginPath();
      ctx.moveTo(0, -10);
      ctx.lineTo(7, 7);
      ctx.lineTo(0, 3);
      ctx.lineTo(-7, 7);
      ctx.closePath();
      ctx.fill();
      ctx.restore();

      ctx.save();
      ctx.font = '700 8px Orbitron, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = '#e8f4ff';
      ctx.fillText(`${Math.round(ent.distance)}m`, edgeX, edgeY + 18);
      ctx.restore();
    }
  }

  /**
   * High-contrast Live Tactical Alien Radar locked strictly inside the Left Rail rect.
   */
  private drawLiveAlienRadar(
    ctx: CanvasRenderingContext2D,
    rect: HudRect,
    elapsed: number,
    cameraYaw: number,
    entities: ProjectedEntityHud[],
    incomingBlips: RadarIncomingBlip[]
  ) {
    const { x, y, size } = rect;
    const cx = x + size / 2;
    const cy = y + size / 2;
    const r = size / 2 - (size < 105 ? 9 : 11);
    const maxRange = 18;

    ctx.save();

    // Rounded square tactical frame
    ctx.fillStyle = 'rgba(4, 9, 18, 0.82)';
    ctx.strokeStyle = 'rgba(0, 240, 255, 0.36)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.roundRect(x, y, size, size, 10);
    ctx.fill();
    ctx.stroke();

    // Clip sweep & blips inside radar disc
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, r - 4, 0, Math.PI * 2);
    ctx.clip();

    // Concentric range rings (6m, 12m, 18m)
    for (const frac of [0.33, 0.66, 1.0]) {
      ctx.strokeStyle = frac === 1 ? 'rgba(0,240,255,0.28)' : 'rgba(0,240,255,0.14)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(cx, cy, (r - 6) * frac, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Crosshairs
    ctx.strokeStyle = 'rgba(0, 240, 255, 0.12)';
    ctx.beginPath();
    ctx.moveTo(cx - r, cy);
    ctx.lineTo(cx + r, cy);
    ctx.moveTo(cx, cy - r);
    ctx.lineTo(cx, cy + r);
    ctx.stroke();

    // Live camera FOV wedge (always pointing UP!)
    ctx.fillStyle = 'rgba(0, 240, 255, 0.12)';
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.arc(cx, cy, r - 5, -Math.PI * 0.69, -Math.PI * 0.31);
    ctx.closePath();
    ctx.fill();

    // Rotating phosphor sweep arc
    const sweepAngle = (elapsed * 2.1) % (Math.PI * 2);
    const sweepGrad = ctx.createRadialGradient(cx, cy, 0, cx, cy, r - 4);
    sweepGrad.addColorStop(0, 'rgba(0, 240, 255, 0.05)');
    sweepGrad.addColorStop(1, 'rgba(0, 240, 255, 0.28)');
    ctx.fillStyle = sweepGrad;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.arc(cx, cy, r - 4, sweepAngle - 0.55, sweepAngle);
    ctx.closePath();
    ctx.fill();

    ctx.strokeStyle = 'rgba(0, 240, 255, 0.72)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + Math.cos(sweepAngle) * (r - 4), cy + Math.sin(sweepAngle) * (r - 4));
    ctx.stroke();

    // Helper: project world (wx, wz) relative to player's live heading cameraYaw!
    const cosY = Math.cos(cameraYaw);
    const sinY = Math.sin(cameraYaw);
    const toRadar = (wx: number, wz: number) => {
      const rx = wx * cosY + wz * sinY;
      const rz = -wx * sinY + wz * cosY;
      const d = Math.hypot(rx, rz);
      const clamped = Math.min(d, maxRange);
      const scale = ((r - 9) / maxRange) * (d > 0.001 ? clamped / d : 0);
      return {
        px: cx + rx * scale,
        py: cy + rz * scale,
      };
    };

    // Alien motion trails & live directional icons
    for (const ent of entities) {
      if (ent.trail.length > 1) {
        ctx.strokeStyle = ent.isBoss ? 'rgba(255,159,28,0.48)' : `${ent.colorHex}66`;
        ctx.lineWidth = ent.isBoss ? 2 : 1.3;
        ctx.beginPath();
        ent.trail.forEach((pt, idx) => {
          const rp = toRadar(pt.x, pt.z);
          if (idx === 0) ctx.moveTo(rp.px, rp.py);
          else ctx.lineTo(rp.px, rp.py);
        });
        ctx.stroke();
      }

      const rp = toRadar(ent.worldX, ent.worldZ);

      // Attacking flash pulse ring
      if (ent.attackFlash > 0.05) {
        ctx.strokeStyle = `rgba(255, 46, 99, ${ent.attackFlash})`;
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.arc(rp.px, rp.py, 5 + (1 - ent.attackFlash) * 9, 0, Math.PI * 2);
        ctx.stroke();
      }

      ctx.fillStyle = ent.isBoss ? '#ff9f1c' : ent.kind === 'holobot' ? ent.colorHex : ent.alienKind === 'xenon_stalker' ? '#ff2e63' : '#00f0ff';
      if (ent.isBoss) {
        // Boss hexagon pip
        ctx.beginPath();
        for (let k = 0; k < 6; k++) {
          const a = (k * Math.PI) / 3;
          const bx = rp.px + Math.cos(a) * 5.2;
          const by = rp.py + Math.sin(a) * 5.2;
          if (k === 0) ctx.moveTo(bx, by);
          else ctx.lineTo(bx, by);
        }
        ctx.closePath();
        ctx.fill();
      } else if (ent.alienKind === 'xenon_stalker') {
        ctx.beginPath();
        ctx.moveTo(rp.px, rp.py - 4.2);
        ctx.lineTo(rp.px + 3.8, rp.py + 3.4);
        ctx.lineTo(rp.px - 3.8, rp.py + 3.4);
        ctx.closePath();
        ctx.fill();
      } else {
        ctx.beginPath();
        ctx.arc(rp.px, rp.py, 3.1, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Live incoming projectile blips & trajectory threat lines
    for (const blip of incomingBlips) {
      const rp = toRadar(blip.x, blip.z);
      ctx.strokeStyle = 'rgba(255, 65, 95, 0.45)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(rp.px, rp.py);
      ctx.lineTo(cx, cy);
      ctx.stroke();
      ctx.fillStyle = blip.isEnergyBall ? '#ffb800' : '#ff2e63';
      ctx.beginPath();
      ctx.arc(rp.px, rp.py, blip.isEnergyBall ? 3 : 2, 0, Math.PI * 2);
      ctx.fill();
    }

    // Center player chevron
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.moveTo(cx, cy - 5);
    ctx.lineTo(cx + 3.6, cy + 4);
    ctx.lineTo(cx, cy + 2);
    ctx.lineTo(cx - 3.6, cy + 4);
    ctx.closePath();
    ctx.fill();

    ctx.restore();

    // Rotating cardinal compass ticks (N / E / S / W)
    const dirs: Array<{ label: string; angle: number; col: string }> = [
      { label: 'N', angle: 0, col: '#00f0ff' },
      { label: 'E', angle: Math.PI / 2, col: '#8ba4bd' },
      { label: 'S', angle: Math.PI, col: '#8ba4bd' },
      { label: 'W', angle: -Math.PI / 2, col: '#8ba4bd' },
    ];
    ctx.font = '800 8px Orbitron, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const d of dirs) {
      const a = d.angle + cameraYaw - Math.PI / 2;
      const lx = cx + Math.cos(a) * (r + 5);
      const ly = cy + Math.sin(a) * (r + 5);
      ctx.fillStyle = d.col;
      ctx.fillText(d.label, lx, ly);
    }

    ctx.restore();
  }

  private drawReticle(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    locked: boolean,
    heat: number,
    overheated: boolean,
    charge: number,
    shieldEnergy: number,
    shieldActive: boolean,
    weaponSpec: WeaponSpec,
    accentHex: string
  ) {
    ctx.save();
    const bloom = this.recoilBloom * 0.6;
    const spread = (weaponSpec.reticleStyle === 'scatter' ? 20 : weaponSpec.reticleStyle === 'nova' ? 18 : 11) + bloom - (locked ? 3 : 0);
    const col = locked ? '#ff2e63' : overheated ? '#ffb800' : accentHex;

    // Weapon heat arc (right side)
    if (heat > 0.02) {
      ctx.strokeStyle = overheated || heat > 0.78 ? '#ff2e63' : '#ffb800';
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.arc(x, y, spread + 14, -Math.PI * 0.38, -Math.PI * 0.38 + Math.PI * 0.76 * heat);
      ctx.stroke();
    }

    // Shield energy arc (left side)
    ctx.strokeStyle = shieldActive ? '#7df9ff' : 'rgba(0, 229, 255, 0.38)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    const shFrac = Math.max(0, Math.min(1, shieldEnergy / 100));
    ctx.arc(x, y, spread + 14, Math.PI * 0.62, Math.PI * 0.62 + Math.PI * 0.76 * shFrac);
    ctx.stroke();

    // Energy Orb charge ring
    if (charge > 0.02) {
      ctx.strokeStyle = '#7df9ff';
      ctx.lineWidth = 3.2;
      ctx.beginPath();
      ctx.arc(x, y, spread + 21, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * charge);
      ctx.stroke();
    }

    ctx.strokeStyle = col;
    ctx.lineWidth = 2;

    if (weaponSpec.reticleStyle === 'scatter') {
      // Wide curved shotgun choke brackets
      ctx.beginPath();
      ctx.arc(x, y, spread, Math.PI * 0.72, Math.PI * 1.28);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(x, y, spread, -Math.PI * 0.28, Math.PI * 0.28);
      ctx.stroke();
    } else if (weaponSpec.reticleStyle === 'sniper') {
      // Crisp sniper rangefinder cross + mil-dots
      ctx.beginPath();
      ctx.moveTo(x - spread - 16, y);
      ctx.lineTo(x - 5, y);
      ctx.moveTo(x + 5, y);
      ctx.lineTo(x + spread + 16, y);
      ctx.moveTo(x, y - spread - 14);
      ctx.lineTo(x, y - 5);
      ctx.moveTo(x, y + 5);
      ctx.lineTo(x, y + spread + 14);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(255, 184, 0, 0.5)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(x, y, spread + 8, 0, Math.PI * 2);
      ctx.stroke();
    } else if (weaponSpec.reticleStyle === 'diamond') {
      // Agile SMG diamond brackets
      ctx.beginPath();
      ctx.moveTo(x, y - spread - 5);
      ctx.lineTo(x + spread + 5, y);
      ctx.lineTo(x, y + spread + 5);
      ctx.lineTo(x - spread - 5, y);
      ctx.closePath();
      ctx.strokeStyle = locked ? 'rgba(255,46,99,0.75)' : `${col}aa`;
      ctx.lineWidth = 1.5;
      ctx.stroke();
    } else if (weaponSpec.reticleStyle === 'nova') {
      // Heavy mortar blast ring
      ctx.setLineDash([6, 5]);
      ctx.beginPath();
      ctx.arc(x, y, spread + 4, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    } else {
      // Standard rail carbine cross + ring
      ctx.strokeStyle = locked ? 'rgba(255, 46, 99, 0.65)' : 'rgba(0, 240, 255, 0.42)';
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      ctx.arc(x, y, spread + 8, 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = col;
      ctx.lineWidth = 2;
      const tick = 7;
      ctx.beginPath();
      ctx.moveTo(x - spread - tick, y);
      ctx.lineTo(x - spread, y);
      ctx.moveTo(x + spread, y);
      ctx.lineTo(x + spread + tick, y);
      ctx.moveTo(x, y - spread - tick);
      ctx.lineTo(x, y - spread);
      ctx.moveTo(x, y + spread);
      ctx.lineTo(x, y + spread + tick);
      ctx.stroke();
    }

    // Center dot
    ctx.fillStyle = locked ? '#ff2e63' : '#ffffff';
    ctx.beginPath();
    ctx.arc(x, y, 2.2, 0, Math.PI * 2);
    ctx.fill();

    // Hit Marker X
    if (this.hitMarkerAge > 0) {
      const a = Math.min(1, this.hitMarkerAge / 0.16);
      ctx.globalAlpha = a;
      ctx.strokeStyle = this.hitMarkerCrit ? '#ffb800' : this.hitMarkerColor;
      ctx.lineWidth = this.hitMarkerCrit ? 2.8 : 2.1;
      const inR = 6;
      const outR = this.hitMarkerCrit ? 18 : 13;
      ctx.beginPath();
      ctx.moveTo(x - outR, y - outR);
      ctx.lineTo(x - inR, y - inR);
      ctx.moveTo(x + outR, y - outR);
      ctx.lineTo(x + inR, y - inR);
      ctx.moveTo(x - outR, y + outR);
      ctx.lineTo(x - inR, y + inR);
      ctx.moveTo(x + outR, y + outR);
      ctx.lineTo(x + inR, y + inR);
      ctx.stroke();
    }

    if (overheated) {
      ctx.font = '800 9px Orbitron, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = '#ffb800';
      ctx.fillText('COOLING VENT', x, y + spread + 28);
    }

    ctx.restore();
  }

  // COMPOSITED AR BATTLE RECORDER
  startRecording(
    videoEl: HTMLVideoElement,
    webglCanvas: HTMLCanvasElement,
    mirrored = false
  ): boolean {
    if (this.isRecording || typeof MediaRecorder === 'undefined') return false;
    const width = Math.max(640, this.canvas.clientWidth || 1280);
    const height = Math.max(360, this.canvas.clientHeight || 720);

    const recCanvas = document.createElement('canvas');
    recCanvas.width = width;
    recCanvas.height = height;
    const recCtx = recCanvas.getContext('2d')!;
    this.recordCanvas = recCanvas;
    this.recordCtx = recCtx;

    const stream = recCanvas.captureStream(30);
    const mimeTypes = [
      'video/webm;codecs=vp9',
      'video/webm;codecs=vp8',
      'video/webm',
      'video/mp4',
    ];
    const mimeType = mimeTypes.find((m) => MediaRecorder.isTypeSupported(m));
    this.recordedChunks = [];
    try {
      this.recorder = mimeType
        ? new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 4_500_000 })
        : new MediaRecorder(stream);
    } catch {
      return false;
    }

    this.recorder.ondataavailable = (e) => {
      if (e.data && e.data.size > 0) this.recordedChunks.push(e.data);
    };
    this.recorder.start(250);
    this.isRecording = true;
    this.recordingStartMs = Date.now();

    const drawFrame = () => {
      if (!this.isRecording || !this.recordCtx || !this.recordCanvas) return;
      const w = this.recordCanvas.width;
      const h = this.recordCanvas.height;
      this.recordCtx.clearRect(0, 0, w, h);

      if (videoEl.readyState >= 2 && videoEl.videoWidth > 0) {
        const vw = videoEl.videoWidth;
        const vh = videoEl.videoHeight;
        const scale = Math.max(w / vw, h / vh);
        const rw = vw * scale;
        const rh = vh * scale;
        this.recordCtx.save();
        if (mirrored) {
          this.recordCtx.translate(w, 0);
          this.recordCtx.scale(-1, 1);
        }
        this.recordCtx.drawImage(videoEl, (w - rw) / 2, (h - rh) / 2, rw, rh);
        this.recordCtx.restore();
      } else if (this.backdropCanvas) {
        this.recordCtx.drawImage(this.backdropCanvas, 0, 0, w, h);
      } else {
        this.recordCtx.fillStyle = '#050814';
        this.recordCtx.fillRect(0, 0, w, h);
      }

      this.recordCtx.drawImage(webglCanvas, 0, 0, w, h);
      this.recordCtx.drawImage(this.canvas, 0, 0, w, h);
      requestAnimationFrame(drawFrame);
    };
    requestAnimationFrame(drawFrame);
    return true;
  }

  stopRecording(): Promise<string | null> {
    return new Promise((resolve) => {
      if (!this.recorder || !this.isRecording) {
        resolve(null);
        return;
      }
      this.isRecording = false;
      this.recorder.onstop = () => {
        if (this.recordedChunks.length === 0) {
          resolve(null);
          return;
        }
        const blob = new Blob(this.recordedChunks, {
          type: this.recorder?.mimeType || 'video/webm',
        });
        const url = URL.createObjectURL(blob);
        this.recorder = null;
        this.recordCanvas = null;
        this.recordCtx = null;
        resolve(url);
      };
      this.recorder.stop();
    });
  }

  getRecordingElapsedSec(): number {
    if (!this.isRecording) return 0;
    return Math.floor((Date.now() - this.recordingStartMs) / 1000);
  }
}
