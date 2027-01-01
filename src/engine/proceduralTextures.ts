import * as THREE from 'three';

/**
 * Creates a woven carbon-fiber & brushed metal bump/roughness texture pair
 * so PBR metallic surfaces exhibit realistic micro-detail instead of flat plastic.
 */
export function createCarbonMetalTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#202630';
  ctx.fillRect(0, 0, size, size);

  const cell = 8;
  for (let y = 0; y < size; y += cell) {
    for (let x = 0; x < size; x += cell) {
      const alt = ((x / cell + y / cell) & 1) === 0;
      const grad = ctx.createLinearGradient(x, y, x + cell, y + cell);
      if (alt) {
        grad.addColorStop(0, '#181d25');
        grad.addColorStop(0.5, '#3b4759');
        grad.addColorStop(1, '#141920');
      } else {
        grad.addColorStop(0, '#2f3948');
        grad.addColorStop(0.5, '#171c23');
        grad.addColorStop(1, '#313b4b');
      }
      ctx.fillStyle = grad;
      ctx.fillRect(x, y, cell, cell);
    }
  }

  ctx.strokeStyle = 'rgba(255, 255, 255, 0.05)';
  ctx.lineWidth = 1;
  for (let i = 0; i < 160; i++) {
    const sy = Math.random() * size;
    ctx.beginPath();
    ctx.moveTo(0, sy);
    ctx.lineTo(size, sy + (Math.random() - 0.5) * 3);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(4, 4);
  return tex;
}

/**
 * Longitudinal brushed titanium texture for rail barrels, receiver shrouds, and sniper optics.
 */
export function createBrushedTitaniumTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#8b95a5';
  ctx.fillRect(0, 0, size, size);

  for (let i = 0; i < 320; i++) {
    const y = Math.random() * size;
    const bright = Math.random() > 0.45;
    ctx.strokeStyle = bright
      ? `rgba(255,255,255,${0.05 + Math.random() * 0.14})`
      : `rgba(20,26,34,${0.08 + Math.random() * 0.16})`;
    ctx.lineWidth = 0.7 + Math.random() * 1.4;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(size, y + (Math.random() - 0.5) * 1.5);
    ctx.stroke();
  }

  // Subtle machined panel seams
  ctx.strokeStyle = 'rgba(0, 0, 0, 0.35)';
  ctx.lineWidth = 2;
  ctx.strokeRect(4, 4, size - 8, size * 0.46);
  ctx.strokeRect(4, size * 0.5, size - 8, size * 0.46);

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 1);
  return tex;
}

/**
 * Creates a biomech alien exoskeleton bump/pattern texture with high-contrast plates and glowing veins.
 */
export function createChitinTexture(accentHex = '#ff2e63'): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#181e2b';
  ctx.fillRect(0, 0, size, size);

  // Armor panel bevel grid
  ctx.strokeStyle = 'rgba(200, 225, 255, 0.14)';
  ctx.lineWidth = 1.5;
  for (let r = 0; r < 6; r++) {
    const y = (r / 6) * size;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(size, y);
    ctx.stroke();
  }

  // Hex-organic rib striations & energy veins
  for (let i = 0; i < 20; i++) {
    const y = (i / 20) * size;
    const glowing = i % 4 === 0;
    ctx.strokeStyle = glowing ? accentHex : 'rgba(130, 165, 210, 0.22)';
    ctx.globalAlpha = glowing ? 0.55 : 0.45;
    ctx.lineWidth = glowing ? 2 : 1.5;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.bezierCurveTo(size * 0.33, y + 12, size * 0.66, y - 12, size, y);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;

  for (let i = 0; i < 280; i++) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    const r = 1 + Math.random() * 2.2;
    ctx.fillStyle = Math.random() > 0.5 ? 'rgba(0,0,0,0.4)' : 'rgba(255,255,255,0.08)';
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 2);
  return tex;
}

/**
 * Soft radial HDR-style glow sprite texture (preserves alpha transparency over live AR video).
 */
export function createGlowSpriteTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const half = size / 2;

  const grad = ctx.createRadialGradient(half, half, 0, half, half, half);
  grad.addColorStop(0.0, 'rgba(255, 255, 255, 1.0)');
  grad.addColorStop(0.18, 'rgba(255, 255, 255, 0.85)');
  grad.addColorStop(0.45, 'rgba(255, 255, 255, 0.28)');
  grad.addColorStop(0.75, 'rgba(255, 255, 255, 0.06)');
  grad.addColorStop(1.0, 'rgba(255, 255, 255, 0.0)');

  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  return new THREE.CanvasTexture(canvas);
}

/**
 * Crisp anisotropic 4-point star flare texture for muzzle flashes and railgun discharges.
 */
export function createMuzzleFlareTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const c = size / 2;

  // Soft circular core
  const core = ctx.createRadialGradient(c, c, 0, c, c, c * 0.42);
  core.addColorStop(0, 'rgba(255,255,255,1)');
  core.addColorStop(0.28, 'rgba(255,255,255,0.75)');
  core.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = core;
  ctx.fillRect(0, 0, size, size);

  // Horizontal & vertical spikes
  const drawSpike = (rx: number, ry: number) => {
    ctx.save();
    ctx.translate(c, c);
    ctx.scale(rx, ry);
    const g = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
    g.addColorStop(0, 'rgba(255,255,255,0.95)');
    g.addColorStop(0.4, 'rgba(255,255,255,0.35)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, 0, 1, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  };
  drawSpike(c * 0.96, c * 0.08);
  drawSpike(c * 0.08, c * 0.96);

  ctx.save();
  ctx.translate(c, c);
  ctx.rotate(Math.PI / 4);
  ctx.translate(-c, -c);
  drawSpike(c * 0.56, c * 0.045);
  drawSpike(c * 0.045, c * 0.56);
  ctx.restore();

  return new THREE.CanvasTexture(canvas);
}

/**
 * Generates an HDR-like studio reflection environment map using PMREMGenerator
 * so metallic gun receivers, chrome skins, holo-optics, and alien carapaces gleam sharply.
 */
export function createTacticalEnvMap(renderer: THREE.WebGLRenderer): THREE.Texture {
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();

  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color(0x070c16);

  const overhead = new THREE.Mesh(
    new THREE.PlaneGeometry(20, 6),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(3.0, 3.6, 4.4), side: THREE.DoubleSide })
  );
  overhead.position.set(0, 8, -1.5);
  overhead.rotation.x = Math.PI / 2;
  envScene.add(overhead);

  const overheadBack = new THREE.Mesh(
    new THREE.PlaneGeometry(16, 4),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(1.4, 2.2, 3.2), side: THREE.DoubleSide })
  );
  overheadBack.position.set(0, 7, 7);
  overheadBack.rotation.x = Math.PI / 2 + 0.35;
  envScene.add(overheadBack);

  const rimCyan = new THREE.Mesh(
    new THREE.PlaneGeometry(14, 7),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(0.35, 2.8, 3.6), side: THREE.DoubleSide })
  );
  rimCyan.position.set(-9, 2, 1.5);
  rimCyan.rotation.y = Math.PI / 2;
  envScene.add(rimCyan);

  const rimWarm = new THREE.Mesh(
    new THREE.PlaneGeometry(12, 6),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(3.2, 1.15, 0.55), side: THREE.DoubleSide })
  );
  rimWarm.position.set(9, 1.5, 2.5);
  rimWarm.rotation.y = -Math.PI / 2;
  envScene.add(rimWarm);

  const accentTopStrip = new THREE.Mesh(
    new THREE.PlaneGeometry(24, 1.4),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(0.8, 3.8, 3.2), side: THREE.DoubleSide })
  );
  accentTopStrip.position.set(0, 5.5, -10);
  envScene.add(accentTopStrip);

  const floorBounce = new THREE.Mesh(
    new THREE.PlaneGeometry(26, 26),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(0.34, 0.44, 0.62), side: THREE.DoubleSide })
  );
  floorBounce.position.set(0, -6, 0);
  floorBounce.rotation.x = -Math.PI / 2;
  envScene.add(floorBounce);

  const rt = pmrem.fromScene(envScene, 0.035);
  pmrem.dispose();
  return rt.texture;
}

/**
 * Custom GLSL plasma singularity shader for high-grade Energy Ball attacks & Nova Shells.
 */
export function createEnergyBallMaterial(colorHex: string): THREE.ShaderMaterial {
  const c = new THREE.Color(colorHex);
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uColor: { value: c },
      uIntensity: { value: 1.0 },
    },
    vertexShader: `
      varying vec3 vNormal;
      varying vec3 vViewPos;
      varying vec3 vLocalPos;
      uniform float uTime;
      void main() {
        vLocalPos = position;
        float disp = sin(position.x * 7.5 + uTime * 8.5) *
                     cos(position.y * 7.5 - uTime * 6.8) *
                     sin(position.z * 7.5 + uTime * 7.8) * 0.05;
        vec3 displaced = position + normal * disp;
        vec4 mvPos = modelViewMatrix * vec4(displaced, 1.0);
        vViewPos = -mvPos.xyz;
        vNormal = normalize(normalMatrix * normal);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: `
      varying vec3 vNormal;
      varying vec3 vViewPos;
      varying vec3 vLocalPos;
      uniform float uTime;
      uniform vec3 uColor;
      uniform float uIntensity;

      float hash(vec3 p) {
        p = fract(p * 0.3183099 + 0.1);
        p *= 17.0;
        return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
      }

      float noise(vec3 x) {
        vec3 i = floor(x);
        vec3 f = fract(x);
        f = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(mix(hash(i + vec3(0,0,0)), hash(i + vec3(1,0,0)), f.x),
              mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),
          mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x),
              mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y), f.z
        );
      }

      float fbm(vec3 p) {
        float v = 0.0;
        float a = 0.5;
        for (int i = 0; i < 4; i++) {
          v += a * noise(p);
          p = p * 2.05 + vec3(uTime * 1.4, -uTime * 1.1, uTime * 0.9);
          a *= 0.5;
        }
        return v;
      }

      void main() {
        vec3 viewDir = normalize(vViewPos);
        float fresnel = pow(1.0 - max(dot(normalize(vNormal), viewDir), 0.0), 2.0);
        float turb = fbm(vLocalPos * 4.4 + vec3(0.0, uTime * 2.4, 0.0));
        float arcs = smoothstep(0.54, 0.84, turb);
        vec3 hotCore = vec3(1.0, 0.99, 0.95);
        vec3 col = mix(uColor * 1.45, hotCore, arcs * 0.78 + (1.0 - fresnel) * 0.48);
        float alpha = clamp((0.58 + fresnel * 0.78 + arcs * 0.48) * uIntensity, 0.0, 1.0);
        gl_FragColor = vec4(col * (1.25 + arcs * 0.85), alpha);
      }
    `,
  });
}

/**
 * Custom GLSL Hexagonal Aegis Shield Barrier shader with Fresnel rim and impact pulse.
 */
export function createHexShieldMaterial(colorHex = '#00e5ff'): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uColor: { value: new THREE.Color(colorHex) },
      uOpacity: { value: 0.0 },
      uImpactPulse: { value: 0.0 },
    },
    vertexShader: `
      varying vec2 vUv;
      varying vec3 vNormal;
      varying vec3 vViewPos;
      void main() {
        vUv = uv;
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vViewPos = -mvPos.xyz;
        vNormal = normalize(normalMatrix * normal);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: `
      varying vec2 vUv;
      varying vec3 vNormal;
      varying vec3 vViewPos;
      uniform float uTime;
      uniform vec3 uColor;
      uniform float uOpacity;
      uniform float uImpactPulse;

      float hexDist(vec2 p) {
        p = abs(p);
        float c = dot(p, normalize(vec2(1.0, 1.7320508)));
        return max(c, p.x);
      }

      float hexGrid(vec2 uv, float scale) {
        vec2 r = vec2(1.0, 1.7320508);
        vec2 h = r * 0.5;
        vec2 p = uv * scale;
        vec2 a = mod(p, r) - h;
        vec2 b = mod(p - h, r) - h;
        vec2 gv = dot(a, a) < dot(b, b) ? a : b;
        float d = 0.5 - hexDist(gv);
        return smoothstep(0.0, 0.055, d);
      }

      void main() {
        if (uOpacity <= 0.01) discard;
        vec3 viewDir = normalize(vViewPos);
        float fresnel = pow(1.0 - abs(dot(normalize(vNormal), viewDir)), 1.65);

        float hexEdge = 1.0 - hexGrid(vUv * vec2(2.4, 1.6), 14.0);
        float scan = 0.5 + 0.5 * sin(vUv.y * 28.0 - uTime * 6.5);
        float energyBand = smoothstep(0.75, 1.0, scan) * 0.45;

        vec3 base = mix(uColor, vec3(0.88, 0.99, 1.0), uImpactPulse * 0.78 + hexEdge * 0.38);
        float alpha = (hexEdge * 0.56 + fresnel * 0.68 + energyBand + uImpactPulse * 0.55) * uOpacity;
        gl_FragColor = vec4(base * (1.15 + uImpactPulse * 1.4), clamp(alpha, 0.0, 0.92));
      }
    `,
  });
}
