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
        grad.addColorStop(0.5, '#343e4d');
        grad.addColorStop(1, '#151920');
      } else {
        grad.addColorStop(0, '#2a323f');
        grad.addColorStop(0.5, '#171c23');
        grad.addColorStop(1, '#2d3543');
      }
      ctx.fillStyle = grad;
      ctx.fillRect(x, y, cell, cell);
    }
  }

  // Subtle brushed scratches
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.035)';
  ctx.lineWidth = 1;
  for (let i = 0; i < 140; i++) {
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
 * Creates a biomech alien exoskeleton bump/pattern texture with organic plates and veins.
 */
export function createChitinTexture(accentHex = '#ff2e63'): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#12151e';
  ctx.fillRect(0, 0, size, size);

  // Hex-organic rib striations
  for (let i = 0; i < 24; i++) {
    const y = (i / 24) * size;
    ctx.strokeStyle = i % 3 === 0 ? accentHex : 'rgba(130, 150, 190, 0.16)';
    ctx.globalAlpha = i % 3 === 0 ? 0.35 : 0.4;
    ctx.lineWidth = i % 3 === 0 ? 1.5 : 2;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.bezierCurveTo(size * 0.33, y + 10, size * 0.66, y - 10, size, y);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;

  // Armor micro-pitting
  for (let i = 0; i < 260; i++) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    const r = 1 + Math.random() * 2.5;
    ctx.fillStyle = Math.random() > 0.5 ? 'rgba(0,0,0,0.45)' : 'rgba(255,255,255,0.05)';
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
 * Generates an HDR-like studio reflection environment map using PMREMGenerator
 * so metallic gun receivers, holo-optics, and alien carapaces get realistic specular highlights.
 */
export function createTacticalEnvMap(renderer: THREE.WebGLRenderer): THREE.Texture {
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();

  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color(0x060911);

  const overhead = new THREE.Mesh(
    new THREE.PlaneGeometry(18, 5),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(2.4, 3.0, 3.8), side: THREE.DoubleSide })
  );
  overhead.position.set(0, 8, -2);
  overhead.rotation.x = Math.PI / 2;
  envScene.add(overhead);

  const rimCyan = new THREE.Mesh(
    new THREE.PlaneGeometry(12, 6),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(0.3, 2.2, 3.0), side: THREE.DoubleSide })
  );
  rimCyan.position.set(-9, 2, 2);
  rimCyan.rotation.y = Math.PI / 2;
  envScene.add(rimCyan);

  const rimWarm = new THREE.Mesh(
    new THREE.PlaneGeometry(10, 6),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(2.6, 0.7, 0.45), side: THREE.DoubleSide })
  );
  rimWarm.position.set(9, 1, 3);
  rimWarm.rotation.y = -Math.PI / 2;
  envScene.add(rimWarm);

  const floorBounce = new THREE.Mesh(
    new THREE.PlaneGeometry(24, 24),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(0.25, 0.32, 0.45), side: THREE.DoubleSide })
  );
  floorBounce.position.set(0, -6, 0);
  floorBounce.rotation.x = -Math.PI / 2;
  envScene.add(floorBounce);

  const rt = pmrem.fromScene(envScene, 0.04);
  pmrem.dispose();
  return rt.texture;
}

/**
 * Custom GLSL plasma singularity shader for high-grade Energy Ball attacks.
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
        float disp = sin(position.x * 7.0 + uTime * 8.0) *
                     cos(position.y * 7.0 - uTime * 6.5) *
                     sin(position.z * 7.0 + uTime * 7.5) * 0.045;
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
        float fresnel = pow(1.0 - max(dot(normalize(vNormal), viewDir), 0.0), 2.1);
        float turb = fbm(vLocalPos * 4.2 + vec3(0.0, uTime * 2.2, 0.0));
        float arcs = smoothstep(0.56, 0.85, turb);
        vec3 hotCore = vec3(1.0, 0.98, 0.95);
        vec3 col = mix(uColor * 1.35, hotCore, arcs * 0.72 + (1.0 - fresnel) * 0.45);
        float alpha = clamp((0.55 + fresnel * 0.75 + arcs * 0.45) * uIntensity, 0.0, 1.0);
        gl_FragColor = vec4(col * (1.2 + arcs * 0.8), alpha);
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

        vec3 base = mix(uColor, vec3(0.85, 0.98, 1.0), uImpactPulse * 0.75 + hexEdge * 0.35);
        float alpha = (hexEdge * 0.52 + fresnel * 0.65 + energyBand + uImpactPulse * 0.55) * uOpacity;
        gl_FragColor = vec4(base * (1.1 + uImpactPulse * 1.4), clamp(alpha, 0.0, 0.92));
      }
    `,
  });
}
