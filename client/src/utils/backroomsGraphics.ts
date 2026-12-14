import * as THREE from 'three';
import { BackroomsMaze } from './backroomsMaze';
import { BackroomsWallMemory } from './backroomsMemories';

export interface PhotoPBRTexturePack {
  wallBright: THREE.Texture;
  wallDark: THREE.Texture;
  wallNormal: THREE.CanvasTexture;
  wallRoughness: THREE.CanvasTexture;
  carpet: THREE.Texture;
  carpetNormal: THREE.CanvasTexture;
  ceiling: THREE.Texture;
  ceilingNormal: THREE.CanvasTexture;
  closenessMap: THREE.DataTexture;
  dispose: () => void;
}

/**
 * Loads an image from public assets cleanly and resolves when decoded.
 */
function loadHtmlImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = (err) => reject(err);
    img.src = url;
  });
}

/**
 * Derives a true tangent-space Sobel Normal Map + physically plausible Roughness Map
 * directly from a real loaded photographic texture image.
 */
function deriveNormalAndRoughnessFromImage(
  img: HTMLImageElement,
  normalStrength: number,
  baseRoughness: number,
  roughnessVariance: number,
  targetSize = 512
): { normalTex: THREE.CanvasTexture; roughnessTex: THREE.CanvasTexture } {
  const srcCanvas = document.createElement('canvas');
  srcCanvas.width = targetSize;
  srcCanvas.height = targetSize;
  const srcCtx = srcCanvas.getContext('2d')!;
  srcCtx.drawImage(img, 0, 0, targetSize, targetSize);
  const srcData = srcCtx.getImageData(0, 0, targetSize, targetSize).data;

  // Luminance buffer
  const lum = new Float32Array(targetSize * targetSize);
  for (let i = 0; i < lum.length; i++) {
    const idx = i * 4;
    lum[i] = (0.299 * srcData[idx] + 0.587 * srcData[idx + 1] + 0.114 * srcData[idx + 2]) / 255;
  }

  const nCanvas = document.createElement('canvas');
  nCanvas.width = targetSize;
  nCanvas.height = targetSize;
  const nCtx = nCanvas.getContext('2d')!;
  const nImg = nCtx.createImageData(targetSize, targetSize);
  const nDst = nImg.data;

  const rCanvas = document.createElement('canvas');
  rCanvas.width = targetSize;
  rCanvas.height = targetSize;
  const rCtx = rCanvas.getContext('2d')!;
  const rImg = rCtx.createImageData(targetSize, targetSize);
  const rDst = rImg.data;

  const sample = (x: number, y: number) => {
    const cx = (x + targetSize) % targetSize;
    const cy = (y + targetSize) % targetSize;
    return lum[cy * targetSize + cx];
  };

  for (let y = 0; y < targetSize; y++) {
    for (let x = 0; x < targetSize; x++) {
      const tl = sample(x - 1, y - 1);
      const t = sample(x, y - 1);
      const tr = sample(x + 1, y - 1);
      const l = sample(x - 1, y);
      const c = sample(x, y);
      const r = sample(x + 1, y);
      const bl = sample(x - 1, y + 1);
      const b = sample(x, y + 1);
      const br = sample(x + 1, y + 1);

      const dx = (tr + 2 * r + br) - (tl + 2 * l + bl);
      const dy = (bl + 2 * b + br) - (tl + 2 * t + tr);

      let nx = -dx * normalStrength;
      let ny = -dy * normalStrength;
      let nz = 1.0;
      const invLen = 1 / Math.hypot(nx, ny, nz);
      nx *= invLen;
      ny *= invLen;
      nz *= invLen;

      const idx = (y * targetSize + x) * 4;
      nDst[idx] = Math.round((nx * 0.5 + 0.5) * 255);
      nDst[idx + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      nDst[idx + 2] = Math.round((nz * 0.5 + 0.5) * 255);
      nDst[idx + 3] = 255;

      // Darker stained regions slightly smoother (damp sheen), bright dry regions more matte
      const rough = Math.max(0.25, Math.min(0.98, baseRoughness + (c - 0.5) * roughnessVariance));
      const rv = Math.round(rough * 255);
      rDst[idx] = rv;
      rDst[idx + 1] = rv;
      rDst[idx + 2] = rv;
      rDst[idx + 3] = 255;
    }
  }

  nCtx.putImageData(nImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);

  const normalTex = new THREE.CanvasTexture(nCanvas);
  normalTex.wrapS = THREE.RepeatWrapping;
  normalTex.wrapT = THREE.RepeatWrapping;
  normalTex.generateMipmaps = true;
  normalTex.minFilter = THREE.LinearMipmapLinearFilter;

  const roughnessTex = new THREE.CanvasTexture(rCanvas);
  roughnessTex.wrapS = THREE.RepeatWrapping;
  roughnessTex.wrapT = THREE.RepeatWrapping;
  roughnessTex.generateMipmaps = true;
  roughnessTex.minFilter = THREE.LinearMipmapLinearFilter;

  return { normalTex, roughnessTex };
}

/**
 * Loads all 4 photorealistic PBR textures from /textures/backrooms/ and derives real
 * Sobel Normal & Roughness maps directly from the photographs.
 */
export async function loadPhotoPBRTextures(
  baseUrl: string,
  maxAnisotropy: number,
  maze: BackroomsMaze
): Promise<PhotoPBRTexturePack> {
  const prefix = `${baseUrl}textures/backrooms/`;
  const [imgBright, imgDark, imgCarpet, imgCeiling] = await Promise.all([
    loadHtmlImage(`${prefix}wallpaper_bright.jpg`),
    loadHtmlImage(`${prefix}wallpaper_dark.jpg`),
    loadHtmlImage(`${prefix}carpet.jpg`),
    loadHtmlImage(`${prefix}ceiling.jpg`)
  ]);

  const aniso = Math.min(16, maxAnisotropy);
  const wrapColor = (img: HTMLImageElement, rx = 1, ry = 1) => {
    const tex = new THREE.Texture(img);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(rx, ry);
    tex.anisotropy = aniso;
    tex.generateMipmaps = true;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    return tex;
  };

  const wallBright = wrapColor(imgBright, 1, 1);
  const wallDark = wrapColor(imgDark, 1, 1);
  const carpet = wrapColor(imgCarpet, maze.width * 1.4, maze.height * 1.4);
  const ceiling = wrapColor(imgCeiling, maze.width, maze.height);

  const wallMaps = deriveNormalAndRoughnessFromImage(imgBright, 2.4, 0.82, 0.24, 512);
  wallMaps.normalTex.anisotropy = aniso;
  wallMaps.roughnessTex.anisotropy = aniso;

  const carpetMaps = deriveNormalAndRoughnessFromImage(imgCarpet, 2.2, 0.92, 0.14, 512);
  carpetMaps.normalTex.repeat.set(maze.width * 1.4, maze.height * 1.4);
  carpetMaps.normalTex.anisotropy = aniso;
  carpetMaps.roughnessTex.dispose();

  const ceilingMaps = deriveNormalAndRoughnessFromImage(imgCeiling, 2.8, 0.88, 0.16, 512);
  ceilingMaps.normalTex.repeat.set(maze.width, maze.height);
  ceilingMaps.normalTex.anisotropy = aniso;
  ceilingMaps.roughnessTex.dispose();

  const closenessMap = createClosenessDataTexture(maze);

  return {
    wallBright,
    wallDark,
    wallNormal: wallMaps.normalTex,
    wallRoughness: wallMaps.roughnessTex,
    carpet,
    carpetNormal: carpetMaps.normalTex,
    ceiling,
    ceilingNormal: ceilingMaps.normalTex,
    closenessMap,
    dispose: () => {
      wallBright.dispose();
      wallDark.dispose();
      wallMaps.normalTex.dispose();
      wallMaps.roughnessTex.dispose();
      carpet.dispose();
      carpetMaps.normalTex.dispose();
      ceiling.dispose();
      ceilingMaps.normalTex.dispose();
      closenessMap.dispose();
    }
  };
}

/**
 * Renders subtle, shaky, realistic pencil/charcoal handwriting onto a transparent 1024x512 decal
 * texture that floats flush against the real photographic wallpaper (preserving full photo PBR!).
 */
export function createWallNoteDecalTexture(memory: BackroomsWallMemory): THREE.CanvasTexture {
  const W = 1024;
  const H = 512;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, W, H);

  ctx.save();
  const tilt = (Math.random() - 0.5) * 0.08;
  ctx.translate(W * 0.5, H * 0.5);
  ctx.rotate(tilt);

  const inkColor =
    memory.style === 'stain'
      ? 'rgba(48, 12, 8, 0.78)'
      : memory.style === 'charcoal'
      ? 'rgba(18, 15, 11, 0.78)'
      : 'rgba(34, 30, 22, 0.72)';

  const lineSpacing = 66;
  const startY = -((memory.lines.length - 1) * lineSpacing) / 2;

  memory.lines.forEach((line, lineIdx) => {
    const fontSize = line.length > 22 ? 34 : 40;
    ctx.font = `600 ${fontSize}px "Segoe Print", "Bradley Hand", "Courier New", cursive`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';

    const chars = Array.from(line);
    const widths = chars.map((ch) => ctx.measureText(ch).width * 0.94);
    const totalW = widths.reduce((a, b) => a + b, 0);
    let cursorX = -totalW / 2;
    const baseY = startY + lineIdx * lineSpacing;

    chars.forEach((ch, idx) => {
      const jy = (Math.random() - 0.5) * 6;
      const jt = (Math.random() - 0.5) * 0.1;
      ctx.save();
      ctx.translate(cursorX + widths[idx] / 2, baseY + jy);
      ctx.rotate(jt);
      ctx.fillStyle = inkColor;
      ctx.globalAlpha = 0.82;
      ctx.fillText(ch, -widths[idx] / 2, 0);
      ctx.globalAlpha = 0.28;
      ctx.fillText(ch, -widths[idx] / 2 + 2, 1.5);
      ctx.restore();
      cursorX += widths[idx];
    });
  });

  if (Math.random() < 0.5) {
    ctx.strokeStyle = inkColor;
    ctx.globalAlpha = 0.35;
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.moveTo(-140, startY + memory.lines.length * lineSpacing - 10);
    ctx.quadraticCurveTo(0, startY + memory.lines.length * lineSpacing + 4, 130, startY + memory.lines.length * lineSpacing - 14);
    ctx.stroke();
  }
  ctx.restore();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

/**
 * Builds a bilinear-filtered, two-pass blurred world-space closeness DataTexture
 * (0 = bright 90s pastel start, 1 = deep dark abandoned goal).
 */
export function createClosenessDataTexture(maze: BackroomsMaze): THREE.DataTexture {
  const W = maze.width;
  const H = maze.height;
  const raw = new Float32Array(W * H);

  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const d = maze.distToGoal[y][x];
      if (d >= 0) {
        raw[y * W + x] = Math.max(0, Math.min(1, 1 - d / maze.maxDist));
      } else {
        let sum = 0;
        let cnt = 0;
        for (let oy = -1; oy <= 1; oy++) {
          for (let ox = -1; ox <= 1; ox++) {
            const nx = x + ox;
            const ny = y + oy;
            if (nx >= 0 && nx < W && ny >= 0 && ny < H && maze.distToGoal[ny][nx] >= 0) {
              sum += 1 - maze.distToGoal[ny][nx] / maze.maxDist;
              cnt++;
            }
          }
        }
        raw[y * W + x] = cnt > 0 ? sum / cnt : 0.5;
      }
    }
  }

  let cur = raw;
  for (let pass = 0; pass < 2; pass++) {
    const next = new Float32Array(W * H);
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        let sum = 0;
        let weight = 0;
        for (let oy = -1; oy <= 1; oy++) {
          for (let ox = -1; ox <= 1; ox++) {
            const nx = Math.max(0, Math.min(W - 1, x + ox));
            const ny = Math.max(0, Math.min(H - 1, y + oy));
            const w = ox === 0 && oy === 0 ? 4 : ox === 0 || oy === 0 ? 2 : 1;
            sum += cur[ny * W + nx] * w;
            weight += w;
          }
        }
        next[y * W + x] = sum / weight;
      }
    }
    cur = next;
  }

  const rgba = new Uint8Array(W * H * 4);
  for (let i = 0; i < W * H; i++) {
    const v = Math.round(Math.max(0, Math.min(1, cur[i])) * 255);
    rgba[i * 4] = v;
    rgba[i * 4 + 1] = v;
    rgba[i * 4 + 2] = v;
    rgba[i * 4 + 3] = 255;
  }

  const tex = new THREE.DataTexture(rgba, W, H, THREE.RGBAFormat);
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearFilter;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Injects continuous world-space bright -> dark photorealistic texture blending + architectural
 * contact ambient occlusion into MeshStandardMaterial via onBeforeCompile.
 */
export function applyWorldBlendShader(
  mat: THREE.MeshStandardMaterial,
  darkMap: THREE.Texture | null,
  closenessMap: THREE.DataTexture,
  worldWidth: number,
  worldHeight: number,
  wallHeight: number,
  isWall: boolean
): void {
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uDarkMap = { value: darkMap || mat.map };
    shader.uniforms.uHasDarkMap = { value: darkMap ? 1.0 : 0.0 };
    shader.uniforms.uClosenessMap = { value: closenessMap };
    shader.uniforms.uWorldSize = { value: new THREE.Vector2(worldWidth, worldHeight) };
    shader.uniforms.uWallHeight = { value: wallHeight };

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vBackroomsWorldPos;`
      )
      .replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
        vec4 brWp = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          brWp = instanceMatrix * brWp;
        #endif
        brWp = modelMatrix * brWp;
        vBackroomsWorldPos = brWp.xyz;`
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform sampler2D uDarkMap;
        uniform float uHasDarkMap;
        uniform sampler2D uClosenessMap;
        uniform vec2 uWorldSize;
        uniform float uWallHeight;
        varying vec3 vBackroomsWorldPos;`
      )
      .replace(
        '#include <map_fragment>',
        `#ifdef USE_MAP
          vec4 sampledBright = texture2D( map, vMapUv );
          vec2 worldUv = clamp(vBackroomsWorldPos.xz / uWorldSize, 0.0, 1.0);
          float rawClose = texture2D(uClosenessMap, worldUv).r;
          float organic = sin(vBackroomsWorldPos.x * 1.05 + vBackroomsWorldPos.z * 0.78) * 0.05
                        + cos(vBackroomsWorldPos.x * 0.48 - vBackroomsWorldPos.z * 1.29 + vBackroomsWorldPos.y * 0.85) * 0.04;
          float blendT = smoothstep(0.14, 0.86, clamp(rawClose + organic, 0.0, 1.0));
          vec4 blendedTex = sampledBright;
          if (uHasDarkMap > 0.5) {
            vec4 sampledDark = texture2D( uDarkMap, vMapUv );
            blendedTex = mix(sampledBright, sampledDark, blendT);
          } else {
            // Smooth moisture-stain darkening & sepia shift for carpet and ceiling
            float stain = 0.5 + 0.5 * sin(vBackroomsWorldPos.x * 1.7 + cos(vBackroomsWorldPos.z * 1.4));
            vec3 dampTint = mix(vec3(1.0), vec3(0.46, 0.42, 0.31) * (0.85 + 0.25 * stain), blendT);
            blendedTex.rgb *= dampTint;
          }
          ${
            isWall
              ? `
          // Architectural contact AO along baseboard (y=0) and drop-ceiling seam (y=wallHeight)
          float floorAo = mix(0.64, 1.0, smoothstep(0.0, 0.48, vBackroomsWorldPos.y));
          float ceilAo = mix(0.74, 1.0, smoothstep(0.0, 0.38, uWallHeight - vBackroomsWorldPos.y));
          blendedTex.rgb *= floorAo * ceilAo;
          `
              : ''
          }
          diffuseColor *= blendedTex;
        #endif`
      );
  };
  mat.customProgramCacheKey = () =>
    `backrooms-photo-blend-${isWall ? 'wall' : 'plane'}-${darkMap ? darkMap.uuid : 'tint'}`;
}

/**
 * Custom GLSL Post-Processing ShaderPass for found-footage 90s VHS optics:
 * subtle chromatic aberration, organic animated film grain, and claustrophobic breathing tunnel vision.
 */
export const BackroomsFilmShader = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    uTime: { value: 0 },
    uCloseness: { value: 0 },
    uBreath: { value: 0 },
    uGlitch: { value: 0 },
    uBlackout: { value: 0 }
  },
  vertexShader: `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: `
    uniform sampler2D tDiffuse;
    uniform float uTime;
    uniform float uCloseness;
    uniform float uBreath;
    uniform float uGlitch;
    uniform float uBlackout;
    varying vec2 vUv;

    float hash12(vec2 p) {
      vec3 p3 = fract(vec3(p.xyx) * 0.1031);
      p3 += dot(p3, p3.yzx + 33.33);
      return fract((p3.x + p3.y) * p3.z);
    }

    void main() {
      vec2 centered = vUv - 0.5;
      float dist = length(centered);

      // Subtle optical lens chromatic aberration (intensifies gently with dread & watcher glitch)
      float ca = (0.0009 + uCloseness * 0.0022 + uGlitch * 0.009) * dist;
      vec2 dir = dist > 0.0001 ? centered / dist : vec2(0.0);

      float r = texture2D(tDiffuse, vUv + dir * ca).r;
      float g = texture2D(tDiffuse, vUv).g;
      float b = texture2D(tDiffuse, vUv - dir * ca).b;
      vec3 col = vec3(r, g, b);

      // Authentic subtle 90s VHS tape grain
      float grain = (hash12(vUv * 540.0 + fract(uTime * 17.3)) - 0.5) * (0.032 + uCloseness * 0.045);
      col += grain;

      // Subtle scanline micro-modulation
      float scan = sin(vUv.y * 780.0) * 0.012;
      col -= scan;

      // Claustrophobic Tunnel Vision with subtle synchronized physiological breathing (NO zoom!)
      float tunnelT = clamp((uCloseness - 0.14) / 0.86, 0.0, 1.0);
      float breathShift = uBreath * (0.008 + tunnelT * 0.022);
      float innerR = mix(0.58, 0.14, pow(tunnelT, 1.15)) + breathShift;
      float outerR = mix(0.95, 0.44, pow(tunnelT, 1.05)) + breathShift * 1.1;
      float vig = smoothstep(innerR, outerR, dist);
      float vigStrength = mix(0.26, 0.985, pow(tunnelT, 0.85));
      col = mix(col, vec3(0.006, 0.005, 0.004), vig * vigStrength);

      // Watcher encounter brief color inversion flash
      if (uGlitch > 0.01) {
        col = mix(col, vec3(col.r * 1.35, col.g * 0.55, col.b * 0.55), uGlitch * 0.55);
      }

      // Relic collection blackout fade
      col *= (1.0 - clamp(uBlackout, 0.0, 1.0));

      gl_FragColor = vec4(col, 1.0);
    }
  `
};
