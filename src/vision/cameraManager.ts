export type CameraFacing = 'environment' | 'user';

export interface CameraStartResult {
  stream: MediaStream | null;
  facing: CameraFacing;
  simulated: boolean;
  notice: string | null;
}

export interface ScreenBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

export async function startCameraStream(
  videoEl: HTMLVideoElement,
  preferredFacing: CameraFacing = 'environment'
): Promise<CameraStartResult> {
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    const isSecure = window.isSecureContext;
    return {
      stream: null,
      facing: preferredFacing,
      simulated: true,
      notice: isSecure
        ? 'Camera API unavailable in this browser. Running Tactical Holo-Grid Simulation.'
        : 'Mobile camera requires HTTPS (or localhost). Open the HTTPS LAN link for live camera AR.',
    };
  }

  const attempts: MediaStreamConstraints[] = [
    {
      video: {
        facingMode: { ideal: preferredFacing },
        width: { ideal: 1280 },
        height: { ideal: 720 },
        frameRate: { ideal: 30, max: 60 },
      },
      audio: false,
    },
    {
      video: true,
      audio: false,
    },
  ];

  let lastErr: unknown = null;
  for (const constraints of attempts) {
    try {
      const stream = await navigator.mediaDevices.getUserMedia(constraints);
      videoEl.srcObject = stream;
      videoEl.playsInline = true;
      videoEl.muted = true;
      await videoEl.play();

      const track = stream.getVideoTracks()[0];
      const settings = track?.getSettings();
      const actualFacing: CameraFacing =
        settings?.facingMode === 'user' ? 'user' : preferredFacing;

      return {
        stream,
        facing: actualFacing,
        simulated: false,
        notice: null,
      };
    } catch (err) {
      lastErr = err;
    }
  }

  const errMsg = lastErr instanceof Error ? lastErr.message : 'Camera permission denied';
  return {
    stream: null,
    facing: preferredFacing,
    simulated: true,
    notice: `Camera offline (${errMsg}). Running Tactical Holo-Grid Arena.`,
  };
}

export function stopCameraStream(stream: MediaStream | null, videoEl?: HTMLVideoElement | null) {
  if (stream) {
    for (const track of stream.getTracks()) {
      track.stop();
    }
  }
  if (videoEl) {
    videoEl.srcObject = null;
  }
}

/**
 * Projects a bounding box in raw video pixel coordinates onto screen CSS pixels
 * matching CSS `object-fit: cover` and optional horizontal mirror (selfie mode).
 */
export function videoBoxToScreenBox(
  originX: number,
  originY: number,
  boxWidth: number,
  boxHeight: number,
  videoWidth: number,
  videoHeight: number,
  screenWidth: number,
  screenHeight: number,
  mirrored = false
): ScreenBox {
  if (videoWidth <= 0 || videoHeight <= 0) {
    return { x: originX, y: originY, width: boxWidth, height: boxHeight };
  }

  const scale = Math.max(screenWidth / videoWidth, screenHeight / videoHeight);
  const renderedWidth = videoWidth * scale;
  const renderedHeight = videoHeight * scale;
  const offsetX = (screenWidth - renderedWidth) / 2;
  const offsetY = (screenHeight - renderedHeight) / 2;

  let sx = offsetX + originX * scale;
  const sw = boxWidth * scale;
  const sy = offsetY + originY * scale;
  const sh = boxHeight * scale;

  if (mirrored) {
    sx = screenWidth - (sx + sw);
  }

  return { x: sx, y: sy, width: sw, height: sh };
}
