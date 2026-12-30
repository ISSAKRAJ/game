import { PLAYER_PALETTE, type PlayerState } from '../../shared/protocol';
import type { ScreenBox } from '../vision/cameraManager';
import type { TrackedPerson } from '../vision/personDetector';
import type { ProjectedEntityHud } from './arThreeEngine';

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
  id: string; // playerId or alienId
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
  isBoss?: boolean;
}

export class TacticalHudCanvas {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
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

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d')!;
  }

  resize(width: number, height: number) {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = Math.floor(width * dpr);
    this.canvas.height = Math.floor(height * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  triggerHitMarker(color = '#ffffff', crit = false) {
    this.hitMarkerAge = 0.24;
    this.hitMarkerColor = color;
    this.hitMarkerCrit = crit;
  }

  addRecoilBloom(amount = 10) {
    this.recoilBloom = Math.min(28, this.recoilBloom + amount);
  }

  spawnFloatingText(x: number, y: number, text: string, color = '#00f0ff', scale = 1) {
    this.floatingTexts.push({
      id: `${Date.now()}-${Math.random()}`,
      x: x + (Math.random() - 0.5) * 26,
      y: y - 12,
      text,
      color,
      scale,
      age: 0,
      maxAge: 0.95,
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
    energyCharge,
    shieldEnergy,
    shieldActive,
    targets,
    projectedEntities,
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
    energyCharge: number;
    shieldEnergy: number;
    shieldActive: boolean;
    targets: TargetBoxMeta[];
    projectedEntities: ProjectedEntityHud[];
    damageFlash: number;
    incomingWarning: boolean;
  }) {
    const ctx = this.ctx;
    ctx.clearRect(0, 0, width, height);

    if (simulatedCamera) {
      this.drawSimulatedHoloBackdrop(ctx, width, height, elapsed);
    }

    // Subtle tactical visor vignette & horizon brackets
    this.drawVisorFrame(ctx, width, height, shieldActive, damageFlash);

    // Draw floating health bars, lock chevrons & live body shield domes on people & aliens
    let lockedTarget: TargetBoxMeta | null = null;
    for (const t of targets) {
      const isAimed =
        aimX >= t.box.x - 14 &&
        aimX <= t.box.x + t.box.width + 14 &&
        aimY >= t.box.y - 14 &&
        aimY <= t.box.y + t.box.height + 14;
      if (isAimed) lockedTarget = t;
      this.drawTargetOverlay(ctx, t, isAimed, elapsed, dt);
    }

    // Off-screen directional threat indicators & top-left tactical radar
    this.drawOffscreenIndicators(ctx, width, height, projectedEntities);
    this.drawRadar(ctx, width, height, projectedEntities, targets);

    // Reticle with charge ring, heat arc & hitmarker
    this.recoilBloom = Math.max(0, this.recoilBloom - dt * 55);
    this.hitMarkerAge = Math.max(0, this.hitMarkerAge - dt);
    this.drawReticle(
      ctx,
      aimX,
      aimY,
      lockedTarget !== null,
      weaponHeat,
      energyCharge,
      shieldEnergy,
      shieldActive
    );

    // Incoming Energy Ball Alert overlay
    if (incomingWarning) {
      const pulse = 0.55 + 0.45 * Math.sin(elapsed * 16);
      ctx.save();
      ctx.fillStyle = `rgba(255, 58, 92, ${0.22 * pulse})`;
      ctx.fillRect(0, 0, width, height);
      ctx.font = '800 14px Orbitron, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = '#ffccd5';
      ctx.fillText('WARNING: INCOMING PLASMA ORB — RAISE SHIELD OR INTERCEPT', width / 2, 94);
      ctx.restore();
    }

    // Floating Damage Numbers
    this.floatingTexts = this.floatingTexts.filter((ft) => {
      ft.age += dt;
      if (ft.age >= ft.maxAge) return false;
      const p = ft.age / ft.maxAge;
      const alpha = 1 - Math.pow(p, 1.8);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.font = `800 ${Math.round(18 * ft.scale)}px Orbitron, sans-serif`;
      ctx.textAlign = 'center';
      ctx.fillStyle = '#05080f';
      ctx.fillText(ft.text, ft.x + 1.5, ft.y - p * 46 + 1.5);
      ctx.fillStyle = ft.color;
      ctx.fillText(ft.text, ft.x, ft.y - p * 46);
      ctx.restore();
      return true;
    });
  }

  private drawSimulatedHoloBackdrop(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    elapsed: number
  ) {
    ctx.save();
    const grad = ctx.createRadialGradient(w / 2, h * 0.45, 40, w / 2, h / 2, Math.max(w, h) * 0.75);
    grad.addColorStop(0, '#0f1c2e');
    grad.addColorStop(0.6, '#070b14');
    grad.addColorStop(1, '#03050a');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    // Perspective tactical floor grid
    ctx.strokeStyle = 'rgba(0, 229, 255, 0.14)';
    ctx.lineWidth = 1;
    const horizon = h * 0.56;
    for (let i = -10; i <= 10; i++) {
      ctx.beginPath();
      ctx.moveTo(w / 2 + i * 24, horizon);
      ctx.lineTo(w / 2 + i * 165, h);
      ctx.stroke();
    }
    const scroll = (elapsed * 32) % 45;
    for (let r = 0; r < 10; r++) {
      const t = (r * 45 + scroll) / 450;
      const y = horizon + Math.pow(t, 1.55) * (h - horizon);
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
      ctx.stroke();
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
      const dmgGrad = ctx.createRadialGradient(w / 2, h / 2, w * 0.2, w / 2, h / 2, w * 0.65);
      dmgGrad.addColorStop(0, 'rgba(255, 25, 65, 0)');
      dmgGrad.addColorStop(1, `rgba(255, 25, 65, ${damageFlash * 0.65})`);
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

    // Subtle visor corner lines
    ctx.strokeStyle = 'rgba(0, 240, 255, 0.22)';
    ctx.lineWidth = 1.5;
    const pad = 16;
    const len = 24;
    // TL, TR, BL, BR
    ctx.beginPath();
    ctx.moveTo(pad, pad + len);
    ctx.lineTo(pad, pad);
    ctx.lineTo(pad + len, pad);
    ctx.moveTo(w - pad - len, pad);
    ctx.lineTo(w - pad, pad);
    ctx.lineTo(w - pad, pad + len);
    ctx.moveTo(pad, h - pad - len);
    ctx.lineTo(pad, h - pad);
    ctx.lineTo(pad + len, h - pad);
    ctx.moveTo(w - pad - len, h - pad);
    ctx.lineTo(w - pad, h - pad);
    ctx.lineTo(w - pad, h - pad - len);
    ctx.stroke();
    ctx.restore();
  }

  private drawTargetOverlay(
    ctx: CanvasRenderingContext2D,
    t: TargetBoxMeta,
    isAimed: boolean,
    elapsed: number,
    dt: number
  ) {
    const ctx2 = ctx;
    const { x, y, width: bw, height: bh } = t.box;
    ctx2.save();

    // Trail HP smoothing so health bar drain looks tactical and kinetic
    const prevTrail = this.trailHpMap.get(t.id) ?? t.hp;
    const nextTrail = prevTrail > t.hp ? Math.max(t.hp, prevTrail - dt * 42) : t.hp;
    this.trailHpMap.set(t.id, nextTrail);

    // 1. If live person/holobot has Defensive Shield active -> draw holographic hex barrier over body!
    if (t.shieldActive && t.kind === 'person') {
      const cx = x + bw / 2;
      const cy = y + bh / 2;
      const rx = bw * 0.58;
      const ry = bh * 0.54;
      const grad = ctx2.createRadialGradient(cx, cy, rx * 0.25, cx, cy, Math.max(rx, ry));
      grad.addColorStop(0, 'rgba(0, 229, 255, 0.04)');
      grad.addColorStop(0.75, 'rgba(0, 229, 255, 0.16)');
      grad.addColorStop(1, 'rgba(0, 229, 255, 0.52)');
      ctx2.fillStyle = grad;
      ctx2.beginPath();
      ctx2.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
      ctx2.fill();

      ctx2.strokeStyle = 'rgba(130, 245, 255, 0.85)';
      ctx2.lineWidth = 2;
      ctx2.setLineDash([8, 6]);
      ctx2.lineDashOffset = -elapsed * 32;
      ctx2.stroke();
      ctx2.setLineDash([]);
    }

    // 2. Tactical corner lock brackets
    const bracketColor = isAimed ? '#ff2e63' : t.colorHex;
    ctx2.strokeStyle = bracketColor;
    ctx2.lineWidth = isAimed ? 2.5 : 1.75;
    const corner = Math.max(10, Math.min(24, Math.min(bw, bh) * 0.2));

    ctx2.beginPath();
    // Top-left
    ctx2.moveTo(x, y + corner);
    ctx2.lineTo(x, y);
    ctx2.lineTo(x + corner, y);
    // Top-right
    ctx2.moveTo(x + bw - corner, y);
    ctx2.lineTo(x + bw, y);
    ctx2.lineTo(x + bw, y + corner);
    // Bottom-left
    ctx2.moveTo(x, y + bh - corner);
    ctx2.lineTo(x, y + bh);
    ctx2.lineTo(x + corner, y + bh);
    // Bottom-right
    ctx2.moveTo(x + bw - corner, y + bh);
    ctx2.lineTo(x + bw, y + bh);
    ctx2.lineTo(x + bw, y + bh - corner);
    ctx2.stroke();

    // Critical headshot zone indicator on live people when aimed
    if (t.kind === 'person' && isAimed) {
      ctx2.strokeStyle = 'rgba(255, 46, 99, 0.48)';
      ctx2.lineWidth = 1;
      ctx2.strokeRect(x + bw * 0.26, y + 4, bw * 0.48, bh * 0.18);
    }

    // 3. Floating Segmented Health Bar & Nameplate directly above person/alien
    const barW = Math.max(98, Math.min(186, bw * 0.92));
    const barH = t.isBoss ? 10 : 7;
    const barX = Math.max(12, x + bw / 2 - barW / 2);
    const barY = Math.max(34, y - 22);

    // Backing plate
    ctx2.fillStyle = 'rgba(5, 8, 16, 0.82)';
    ctx2.fillRect(barX - 4, barY - 19, barW + 8, 30);
    ctx2.strokeStyle = 'rgba(255, 255, 255, 0.14)';
    ctx2.lineWidth = 1;
    ctx2.strokeRect(barX - 4, barY - 19, barW + 8, 30);

    // Player / Alien name + HP text
    ctx2.font = '700 10px Orbitron, sans-serif';
    ctx2.fillStyle = '#e6f2ff';
    ctx2.textAlign = 'left';
    ctx2.fillText(t.name.toUpperCase().slice(0, 16), barX, barY - 6);
    ctx2.textAlign = 'right';
    ctx2.fillStyle = '#9db4cc';
    ctx2.fillText(`${Math.max(0, Math.round(t.hp))}`, barX + barW, barY - 6);

    // Health bar track
    ctx2.fillStyle = 'rgba(255, 255, 255, 0.12)';
    ctx2.fillRect(barX, barY, barW, barH);

    // Trail white/crimson drain bar
    const trailFrac = Math.max(0, Math.min(1, nextTrail / Math.max(1, t.maxHp)));
    ctx2.fillStyle = 'rgba(255, 255, 255, 0.55)';
    ctx2.fillRect(barX, barY, barW * trailFrac, barH);

    // Active HP fill
    const hpFrac = Math.max(0, Math.min(1, t.hp / Math.max(1, t.maxHp)));
    const hpCol = hpFrac > 0.55 ? '#19ff8c' : hpFrac > 0.25 ? '#ffb800' : '#ff2e63';
    ctx2.fillStyle = hpCol;
    ctx2.fillRect(barX, barY, barW * hpFrac, barH);

    // Shield energy thin overlay strip when shield is active
    if (t.shieldActive) {
      const shFrac = Math.max(0, Math.min(1, t.shieldEnergy / Math.max(1, t.maxShieldEnergy)));
      ctx2.fillStyle = '#00f0ff';
      ctx2.fillRect(barX, barY + barH + 2, barW * shFrac, 3);
      ctx2.font = '700 9px Orbitron, sans-serif';
      ctx2.textAlign = 'center';
      ctx2.fillStyle = '#7df9ff';
      ctx2.fillText('SHIELD ACTIVE', barX + barW / 2, barY - 23);
    }

    ctx2.restore();
  }

  private drawOffscreenIndicators(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    entities: ProjectedEntityHud[]
  ) {
    for (const ent of entities) {
      if (ent.visible) continue;
      const angle = ent.bearingRad;
      const edgeX = w / 2 + Math.sin(angle) * (w * 0.42);
      const edgeY = Math.max(85, Math.min(h - 110, h / 2 - Math.cos(angle) * (h * 0.32)));

      ctx.save();
      ctx.translate(edgeX, edgeY);
      ctx.rotate(angle);
      ctx.fillStyle = ent.isBoss ? '#ff9f1c' : '#ff2e63';
      ctx.beginPath();
      ctx.moveTo(0, -10);
      ctx.lineTo(8, 8);
      ctx.lineTo(0, 4);
      ctx.lineTo(-8, 8);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
  }

  private drawRadar(
    ctx: CanvasRenderingContext2D,
    _w: number,
    _h: number,
    entities: ProjectedEntityHud[],
    targets: TargetBoxMeta[]
  ) {
    if (entities.length === 0 && targets.length === 0) return;
    const cx = 56;
    const cy = 114;
    const r = 34;

    ctx.save();
    ctx.fillStyle = 'rgba(5, 10, 20, 0.72)';
    ctx.strokeStyle = 'rgba(0, 240, 255, 0.34)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Inner ring & forward cone
    ctx.strokeStyle = 'rgba(0, 240, 255, 0.16)';
    ctx.beginPath();
    ctx.arc(cx, cy, r * 0.5, 0, Math.PI * 2);
    ctx.stroke();

    ctx.fillStyle = 'rgba(0, 240, 255, 0.12)';
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.arc(cx, cy, r, -Math.PI * 0.68, -Math.PI * 0.32);
    ctx.closePath();
    ctx.fill();

    // Center player pip
    ctx.fillStyle = '#00f0ff';
    ctx.beginPath();
    ctx.arc(cx, cy, 3, 0, Math.PI * 2);
    ctx.fill();

    for (const ent of entities) {
      const distNorm = Math.min(1, ent.distance / 18) * (r - 5);
      const px = cx + Math.sin(ent.bearingRad) * distNorm;
      const py = cy - Math.cos(ent.bearingRad) * distNorm;
      ctx.fillStyle = ent.isBoss ? '#ff9f1c' : ent.kind === 'holobot' ? ent.colorHex : '#ff2e63';
      ctx.beginPath();
      ctx.arc(px, py, ent.isBoss ? 4 : 2.7, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  private drawReticle(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    locked: boolean,
    heat: number,
    charge: number,
    shieldEnergy: number,
    shieldActive: boolean
  ) {
    ctx.save();
    const spread = 12 + this.recoilBloom * 0.65 - (locked ? 3 : 0);
    const col = locked ? '#ff2e63' : '#00f0ff';

    // Outer tactical ring
    ctx.strokeStyle = locked ? 'rgba(255, 46, 99, 0.65)' : 'rgba(0, 240, 255, 0.42)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.arc(x, y, spread + 10, 0, Math.PI * 2);
    ctx.stroke();

    // Weapon heat arc (right side)
    if (heat > 0.02) {
      ctx.strokeStyle = heat > 0.78 ? '#ff2e63' : '#ffb800';
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.arc(x, y, spread + 15, -Math.PI * 0.4, -Math.PI * 0.4 + Math.PI * 0.8 * heat);
      ctx.stroke();
    }

    // Shield energy arc (left side)
    ctx.strokeStyle = shieldActive ? '#7df9ff' : 'rgba(0, 229, 255, 0.45)';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    const shFrac = Math.max(0, Math.min(1, shieldEnergy / 100));
    ctx.arc(x, y, spread + 15, Math.PI * 0.6, Math.PI * 0.6 + Math.PI * 0.8 * shFrac);
    ctx.stroke();

    // Energy ball charge ring
    if (charge > 0.02) {
      ctx.strokeStyle = '#7df9ff';
      ctx.lineWidth = 3.2;
      ctx.beginPath();
      ctx.arc(x, y, spread + 21, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * charge);
      ctx.stroke();
    }

    // Crosshair precision ticks
    ctx.strokeStyle = col;
    ctx.lineWidth = 2;
    const tick = 8;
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
      const outR = this.hitMarkerCrit ? 17 : 13;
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

    ctx.restore();
  }

  // =========================================================================
  // COMPOSITED AR BATTLE RECORDER (Camera Video + 3D WebGL + Tactical HUD)
  // =========================================================================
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
      if (e.data && e.data.size > 0) {
        this.recordedChunks.push(e.data);
      }
    };
    this.recorder.start(250);
    this.isRecording = true;
    this.recordingStartMs = Date.now();

    const drawFrame = () => {
      if (!this.isRecording || !this.recordCtx || !this.recordCanvas) return;
      const w = this.recordCanvas.width;
      const h = this.recordCanvas.height;
      this.recordCtx.clearRect(0, 0, w, h);

      // Layer 1: Camera feed with cover aspect ratio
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
      } else {
        this.recordCtx.fillStyle = '#050814';
        this.recordCtx.fillRect(0, 0, w, h);
      }

      // Layer 2: 3D WebGL canvas (Gun, Aliens, Energy Balls, Shield)
      this.recordCtx.drawImage(webglCanvas, 0, 0, w, h);
      // Layer 3: Tactical HUD canvas (Health bars on people, crosshair, damage numbers)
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
