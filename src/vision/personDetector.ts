import { FilesetResolver, ObjectDetector } from '@mediapipe/tasks-vision';
import type { PlayerState, RgbColor } from '../../shared/protocol';
import { videoBoxToScreenBox, type ScreenBox } from './cameraManager';

export interface TrackedPerson {
  trackId: string;
  screenBox: ScreenBox;
  videoBox: ScreenBox;
  confidence: number;
  torsoRgb: RgbColor;
  assignedPlayerId: string | null;
  lastSeenMs: number;
}

interface InternalTrack {
  id: string;
  vx: number;
  vy: number;
  vw: number;
  vh: number;
  confidence: number;
  torsoRgb: RgbColor;
  lastSeenMs: number;
}

function iou(a: ScreenBox, b: ScreenBox): number {
  const x1 = Math.max(a.x, b.x);
  const y1 = Math.max(a.y, b.y);
  const x2 = Math.min(a.x + a.width, b.x + b.width);
  const y2 = Math.min(a.y + a.height, b.y + b.height);
  if (x2 <= x1 || y2 <= y1) return 0;
  const inter = (x2 - x1) * (y2 - y1);
  const union = a.width * a.height + b.width * b.height - inter;
  return union > 0 ? inter / union : 0;
}

function colorDistanceSq(a: RgbColor, b: RgbColor): number {
  const dr = a.r - b.r;
  const dg = a.g - b.g;
  const db = a.b - b.b;
  return dr * dr * 0.3 + dg * dg * 0.59 + db * db * 0.11;
}

export class PersonDetectorService {
  private detector: ObjectDetector | null = null;
  private loadingPromise: Promise<boolean> | null = null;
  private ready = false;
  private sampleCanvas: HTMLCanvasElement;
  private sampleCtx: CanvasRenderingContext2D | null;
  private tracks: InternalTrack[] = [];
  private nextTrackNum = 1;
  private manualPins = new Map<string, string>(); // trackId -> playerId
  private lastTimestamp = -1;

  constructor() {
    this.sampleCanvas = document.createElement('canvas');
    this.sampleCanvas.width = 48;
    this.sampleCanvas.height = 48;
    this.sampleCtx = this.sampleCanvas.getContext('2d', { willReadFrequently: true });
  }

  async init(): Promise<boolean> {
    if (this.ready && this.detector) return true;
    if (this.loadingPromise) return this.loadingPromise;

    this.loadingPromise = (async () => {
      try {
        const vision = await FilesetResolver.forVisionTasks('/mediapipe/wasm');
        for (const delegate of ['GPU', 'CPU'] as const) {
          try {
            this.detector = await ObjectDetector.createFromOptions(vision, {
              baseOptions: {
                modelAssetPath: '/models/efficientdet_lite0.tflite',
                delegate,
              },
              runningMode: 'VIDEO',
              scoreThreshold: 0.4,
              maxResults: 8,
              categoryAllowlist: ['person'],
            });
            this.ready = true;
            return true;
          } catch {
            // Try CPU fallback if GPU delegate fails on a mobile browser
          }
        }
        return false;
      } catch (err) {
        console.warn('[PersonDetector] Failed to load MediaPipe ObjectDetector:', err);
        return false;
      }
    })();

    return this.loadingPromise;
  }

  isReady(): boolean {
    return this.ready && this.detector !== null;
  }

  pinTrackToPlayer(trackId: string, playerId: string) {
    this.manualPins.set(trackId, playerId);
  }

  clearPins() {
    this.manualPins.clear();
  }

  sampleTorsoRgbFromVideo(
    video: HTMLVideoElement,
    box: { x: number; y: number; width: number; height: number }
  ): RgbColor {
    if (!this.sampleCtx || video.videoWidth <= 0 || video.videoHeight <= 0) {
      return { r: 0, g: 240, b: 255 };
    }
    const sx = Math.max(0, box.x + box.width * 0.28);
    const sy = Math.max(0, box.y + box.height * 0.26);
    const sw = Math.max(4, box.width * 0.44);
    const sh = Math.max(4, box.height * 0.34);

    this.sampleCtx.drawImage(video, sx, sy, sw, sh, 0, 0, 16, 16);
    const pixels = this.sampleCtx.getImageData(0, 0, 16, 16).data;
    let r = 0;
    let g = 0;
    let b = 0;
    const count = 256;
    for (let i = 0; i < pixels.length; i += 4) {
      r += pixels[i];
      g += pixels[i + 1];
      b += pixels[i + 2];
    }
    return {
      r: Math.round(r / count),
      g: Math.round(g / count),
      b: Math.round(b / count),
    };
  }

  sampleCenterOutfitRgb(video: HTMLVideoElement): RgbColor {
    const w = video.videoWidth || 640;
    const h = video.videoHeight || 480;
    return this.sampleTorsoRgbFromVideo(video, {
      x: w * 0.35,
      y: h * 0.35,
      width: w * 0.3,
      height: h * 0.3,
    });
  }

  detectFrame(
    video: HTMLVideoElement,
    nowMs: number,
    screenWidth: number,
    screenHeight: number,
    mirrored: boolean,
    opponents: PlayerState[]
  ): TrackedPerson[] {
    if (!this.ready || !this.detector || video.readyState < 2 || video.videoWidth === 0) {
      return [];
    }

    const ts = Math.max(this.lastTimestamp + 1, Math.floor(nowMs));
    this.lastTimestamp = ts;

    let rawDetections: Array<{ box: ScreenBox; score: number }> = [];
    try {
      const result = this.detector.detectForVideo(video, ts);
      rawDetections = (result.detections || [])
        .filter((d) => d.boundingBox && (d.categories?.[0]?.score ?? 0) >= 0.4)
        .map((d) => ({
          box: {
            x: d.boundingBox!.originX,
            y: d.boundingBox!.originY,
            width: d.boundingBox!.width,
            height: d.boundingBox!.height,
          },
          score: d.categories?.[0]?.score ?? 0.5,
        }));
    } catch {
      return [];
    }

    // Match detections to existing smoothed tracks via IoU
    const usedTrackIds = new Set<string>();
    const ema = 0.44;

    for (const det of rawDetections) {
      let bestTrack: InternalTrack | null = null;
      let bestScore = 0.18;

      for (const tr of this.tracks) {
        if (usedTrackIds.has(tr.id)) continue;
        const overlap = iou(det.box, {
          x: tr.vx,
          y: tr.vy,
          width: tr.vw,
          height: tr.vh,
        });
        if (overlap > bestScore) {
          bestScore = overlap;
          bestTrack = tr;
        }
      }

      const torsoRgb = this.sampleTorsoRgbFromVideo(video, det.box);

      if (bestTrack) {
        usedTrackIds.add(bestTrack.id);
        bestTrack.vx = bestTrack.vx * (1 - ema) + det.box.x * ema;
        bestTrack.vy = bestTrack.vy * (1 - ema) + det.box.y * ema;
        bestTrack.vw = bestTrack.vw * (1 - ema) + det.box.width * ema;
        bestTrack.vh = bestTrack.vh * (1 - ema) + det.box.height * ema;
        bestTrack.confidence = det.score;
        bestTrack.torsoRgb = torsoRgb;
        bestTrack.lastSeenMs = nowMs;
      } else {
        const id = `trk-${this.nextTrackNum++}`;
        usedTrackIds.add(id);
        this.tracks.push({
          id,
          vx: det.box.x,
          vy: det.box.y,
          vw: det.box.width,
          vh: det.box.height,
          confidence: det.score,
          torsoRgb,
          lastSeenMs: nowMs,
        });
      }
    }

    // Keep track briefly during rapid motion (280ms grace window)
    this.tracks = this.tracks.filter((tr) => nowMs - tr.lastSeenMs <= 280);

    // Assign room opponents to live detected tracks
    const humanOpponents = opponents.filter((p) => !p.isBot && p.alive);
    const fallbackOpponents = opponents.filter((p) => p.alive);
    const pool = humanOpponents.length > 0 ? humanOpponents : fallbackOpponents;

    const assignedPlayerIds = new Set<string>();
    const trackAssignments = new Map<string, string | null>();

    // First honor manual pins
    for (const tr of this.tracks) {
      const pinned = this.manualPins.get(tr.id);
      if (pinned && pool.some((p) => p.id === pinned) && !assignedPlayerIds.has(pinned)) {
        trackAssignments.set(tr.id, pinned);
        assignedPlayerIds.add(pinned);
      }
    }

    // If single opponent, bind primary largest track immediately
    if (pool.length === 1) {
      const sorted = [...this.tracks].sort((a, b) => b.vw * b.vh - a.vw * a.vh);
      for (const tr of sorted) {
        if (!trackAssignments.has(tr.id)) {
          trackAssignments.set(tr.id, pool[0].id);
        }
      }
    } else if (pool.length > 1) {
      for (const tr of this.tracks) {
        if (trackAssignments.has(tr.id)) continue;
        let bestOpp: PlayerState | null = null;
        let bestDist = Infinity;
        for (const opp of pool) {
          if (assignedPlayerIds.has(opp.id)) continue;
          const dist = colorDistanceSq(tr.torsoRgb, opp.signatureRgb);
          if (dist < bestDist) {
            bestDist = dist;
            bestOpp = opp;
          }
        }
        if (bestOpp) {
          trackAssignments.set(tr.id, bestOpp.id);
          assignedPlayerIds.add(bestOpp.id);
        } else {
          trackAssignments.set(tr.id, pool[0].id);
        }
      }
    }

    return this.tracks.map((tr) => ({
      trackId: tr.id,
      videoBox: { x: tr.vx, y: tr.vy, width: tr.vw, height: tr.vh },
      screenBox: videoBoxToScreenBox(
        tr.vx,
        tr.vy,
        tr.vw,
        tr.vh,
        video.videoWidth,
        video.videoHeight,
        screenWidth,
        screenHeight,
        mirrored
      ),
      confidence: tr.confidence,
      torsoRgb: tr.torsoRgb,
      assignedPlayerId: trackAssignments.get(tr.id) ?? null,
      lastSeenMs: tr.lastSeenMs,
    }));
  }

  dispose() {
    this.detector?.close();
    this.detector = null;
    this.ready = false;
    this.tracks = [];
  }
}
