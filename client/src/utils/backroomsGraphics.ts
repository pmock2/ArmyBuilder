import * as THREE from 'three';
import { BackroomsMaze } from './backroomsMaze';
import { BackroomsWallMemory } from './backroomsMemories';

export interface HighResTexturePack {
  wallPastel: THREE.CanvasTexture;
  wallPastelOutlet: THREE.CanvasTexture;
  wallDark: THREE.CanvasTexture;
  wallNormal: THREE.CanvasTexture;
  wallRoughness: THREE.CanvasTexture;
  deadEndWalls: THREE.CanvasTexture[];
  corridorWalls: THREE.CanvasTexture[];
  carpetBright: THREE.CanvasTexture;
  carpetDark: THREE.CanvasTexture;
  carpetNormal: THREE.CanvasTexture;
  ceilingBright: THREE.CanvasTexture;
  ceilingDark: THREE.CanvasTexture;
  ceilingNormal: THREE.CanvasTexture;
  lightHalo: THREE.CanvasTexture;
  closenessMap: THREE.DataTexture;
  dispose: () => void;
}

/**
 * Converts a grayscale height canvas into a true tangent-space RGB Normal Map using a Sobel kernel.
 */
function heightCanvasToNormalCanvas(heightCanvas: HTMLCanvasElement, strength = 2.2): HTMLCanvasElement {
  const w = heightCanvas.width;
  const h = heightCanvas.height;
  const srcCtx = heightCanvas.getContext('2d')!;
  const srcData = srcCtx.getImageData(0, 0, w, h).data;

  const out = document.createElement('canvas');
  out.width = w;
  out.height = h;
  const outCtx = out.getContext('2d')!;
  const outImg = outCtx.createImageData(w, h);
  const dst = outImg.data;

  const sample = (x: number, y: number) => {
    const cx = (x + w) % w;
    const cy = (y + h) % h;
    return srcData[(cy * w + cx) * 4] / 255;
  };

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const tl = sample(x - 1, y - 1);
      const t = sample(x, y - 1);
      const tr = sample(x + 1, y - 1);
      const l = sample(x - 1, y);
      const r = sample(x + 1, y);
      const bl = sample(x - 1, y + 1);
      const b = sample(x, y + 1);
      const br = sample(x + 1, y + 1);

      const dx = (tr + 2 * r + br) - (tl + 2 * l + bl);
      const dy = (bl + 2 * b + br) - (tl + 2 * t + tr);

      let nx = -dx * strength;
      let ny = -dy * strength;
      let nz = 1.0;
      const invLen = 1 / Math.hypot(nx, ny, nz);
      nx *= invLen;
      ny *= invLen;
      nz *= invLen;

      const idx = (y * w + x) * 4;
      dst[idx] = Math.round((nx * 0.5 + 0.5) * 255);
      dst[idx + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      dst[idx + 2] = Math.round((nz * 0.5 + 0.5) * 255);
      dst[idx + 3] = 255;
    }
  }
  outCtx.putImageData(outImg, 0, 0);
  return out;
}

/**
 * Draws small, shaky, faint handwriting directly into a 1024x1024 wall texture.
 */
function drawSubtleHandwritingHiRes(ctx: CanvasRenderingContext2D, memory: BackroomsWallMemory) {
  const W = ctx.canvas.width;
  const H = ctx.canvas.height;
  const scale = W / 512;

  ctx.save();
  const offsetX = W * (0.48 + (Math.random() - 0.5) * 0.08);
  const offsetY = H * (0.45 + (Math.random() - 0.5) * 0.07);
  const tilt = (Math.random() - 0.5) * 0.08;
  ctx.translate(offsetX, offsetY);
  ctx.rotate(tilt);

  const inkColor =
    memory.style === 'stain'
      ? 'rgba(54, 14, 9, 0.72)'
      : memory.style === 'charcoal'
      ? 'rgba(22, 18, 13, 0.74)'
      : 'rgba(40, 36, 26, 0.68)';

  const lineSpacing = 30 * scale;
  const startY = -((memory.lines.length - 1) * lineSpacing) / 2;

  memory.lines.forEach((line, lineIdx) => {
    const fontSize = Math.round((line.length > 22 ? 17 : 20) * scale);
    ctx.font = `600 ${fontSize}px "Segoe Print", "Bradley Hand", "Courier New", cursive`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';

    const chars = Array.from(line);
    const widths = chars.map((ch) => ctx.measureText(ch).width * 0.94);
    const totalW = widths.reduce((a, b) => a + b, 0);
    let cursorX = -totalW / 2;
    const baseY = startY + lineIdx * lineSpacing;

    chars.forEach((ch, idx) => {
      const jy = (Math.random() - 0.5) * 3.2 * scale;
      const jt = (Math.random() - 0.5) * 0.11;
      ctx.save();
      ctx.translate(cursorX + widths[idx] / 2, baseY + jy);
      ctx.rotate(jt);
      ctx.fillStyle = inkColor;
      ctx.globalAlpha = 0.78;
      ctx.fillText(ch, -widths[idx] / 2, 0);
      ctx.globalAlpha = 0.24;
      ctx.fillText(ch, -widths[idx] / 2 + 1.1 * scale, 0.9 * scale);
      ctx.restore();
      cursorX += widths[idx];
    });
  });

  if (Math.random() < 0.55) {
    ctx.strokeStyle = inkColor;
    ctx.globalAlpha = 0.34;
    ctx.lineWidth = 1.4 * scale;
    ctx.beginPath();
    ctx.moveTo(-64 * scale, startY + memory.lines.length * lineSpacing - 4 * scale);
    ctx.quadraticCurveTo(
      0,
      startY + memory.lines.length * lineSpacing + 2 * scale,
      62 * scale,
      startY + memory.lines.length * lineSpacing - 6 * scale
    );
    ctx.stroke();
  }

  ctx.restore();
}

/**
 * Builds a bilinear-filtered world-space closeness DataTexture (0 = bright pastel start, 1 = dark goal)
 * so EVERY wall, floor, and ceiling pixel smoothly blends bright <-> dark textures with zero hard seams.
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
        // Wall cell: average closeness of surrounding walkable floor cells for smooth bleed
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

  // Two-pass box blur so texture transitions glide organically down corridors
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
 * Injects continuous world-space bright->dark texture blending + soft architectural floor/ceiling
 * contact ambient occlusion directly into MeshStandardMaterial via onBeforeCompile.
 */
export function applyWorldBlendShader(
  mat: THREE.MeshStandardMaterial,
  darkMap: THREE.Texture,
  closenessMap: THREE.DataTexture,
  worldWidth: number,
  worldHeight: number,
  wallHeight: number,
  isWall: boolean
): void {
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uDarkMap = { value: darkMap };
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
        uniform sampler2D uClosenessMap;
        uniform vec2 uWorldSize;
        uniform float uWallHeight;
        varying vec3 vBackroomsWorldPos;`
      )
      .replace(
        '#include <map_fragment>',
        `#ifdef USE_MAP
          vec4 sampledBright = texture2D( map, vMapUv );
          vec4 sampledDark = texture2D( uDarkMap, vMapUv );
          vec2 worldUv = clamp(vBackroomsWorldPos.xz / uWorldSize, 0.0, 1.0);
          float rawClose = texture2D(uClosenessMap, worldUv).r;
          // Subtle organic spatial noise breakup so bright->dark transitions feel natural, never striped
          float organic = sin(vBackroomsWorldPos.x * 1.15 + vBackroomsWorldPos.z * 0.73) * 0.045
                        + cos(vBackroomsWorldPos.x * 0.51 - vBackroomsWorldPos.z * 1.37 + vBackroomsWorldPos.y * 0.9) * 0.035;
          float blendT = smoothstep(0.14, 0.86, clamp(rawClose + organic, 0.0, 1.0));
          vec4 blendedTex = mix(sampledBright, sampledDark, blendT);
          ${
            isWall
              ? `
          // Soft contact ambient occlusion where wall meets carpet (y=0) and ceiling (y=wallHeight)
          float floorAo = mix(0.68, 1.0, smoothstep(0.0, 0.42, vBackroomsWorldPos.y));
          float ceilAo = mix(0.76, 1.0, smoothstep(0.0, 0.36, uWallHeight - vBackroomsWorldPos.y));
          blendedTex.rgb *= floorAo * ceilAo;
          `
              : `
          // Slight subtle darkening toward deeper rooms on horizontal surfaces
          blendedTex.rgb *= mix(1.0, 0.72, blendT);
          `
          }
          diffuseColor *= blendedTex;
        #endif`
      );
  };
  mat.customProgramCacheKey = () => `backrooms-world-blend-${isWall ? 'wall' : 'plane'}-${darkMap.uuid}`;
}

export function createHighResBackroomsTextures(
  maxAnisotropy: number,
  maze: BackroomsMaze,
  deadEndMessages: BackroomsWallMemory[],
  corridorMessages: BackroomsWallMemory[]
): HighResTexturePack {
  const RES = 1024;
  const makeCanvas = (w = RES, h = RES) => {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    return c;
  };

  const prep = (c: HTMLCanvasElement, repeatX = 1, repeatY = 1, isColor = true) => {
    const t = new THREE.CanvasTexture(c);
    t.wrapS = THREE.RepeatWrapping;
    t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(repeatX, repeatY);
    t.anisotropy = Math.min(16, maxAnisotropy);
    t.generateMipmaps = true;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.magFilter = THREE.LinearFilter;
    if (isColor) t.colorSpace = THREE.SRGBColorSpace;
    return t;
  };

  // === 1. WALLPAPER (1024x1024) — Bright 90s Pastel & Deep Stained Dark ===
  const paintWallpaper = (
    ctx: CanvasRenderingContext2D,
    mode: 'pastel' | 'dark',
    opts?: { outlet?: boolean; memory?: BackroomsWallMemory }
  ) => {
    const W = RES;
    const H = RES;

    if (mode === 'pastel') {
      ctx.fillStyle = '#e3dba5';
      ctx.fillRect(0, 0, W, H);

      // High-res alternating soft vertical paper ribs
      for (let x = 0; x < W; x += 32) {
        ctx.fillStyle = x % 64 === 0 ? 'rgba(182, 174, 118, 0.22)' : 'rgba(248, 244, 206, 0.2)';
        ctx.fillRect(x, 0, 16, H);
      }

      // Fine crisp 90s vertical chevron / dotted-arrow damask (matches Screenshot 1!)
      ctx.strokeStyle = 'rgba(146, 142, 94, 0.46)';
      ctx.lineWidth = 2.2;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      for (let x = 24; x < W; x += 64) {
        for (let y = 20; y < H - 56; y += 64) {
          ctx.beginPath();
          ctx.moveTo(x - 11, y + 15);
          ctx.lineTo(x, y - 6);
          ctx.lineTo(x + 11, y + 15);
          ctx.stroke();

          ctx.beginPath();
          ctx.moveTo(x, y - 6);
          ctx.lineTo(x, y + 32);
          ctx.stroke();

          // Tiny secondary inner chevron
          ctx.beginPath();
          ctx.moveTo(x - 6, y + 26);
          ctx.lineTo(x, y + 16);
          ctx.lineTo(x + 6, y + 26);
          ctx.stroke();
        }
        // Subtle dotted accent column
        ctx.fillStyle = 'rgba(144, 138, 92, 0.38)';
        for (let y = 44; y < H - 56; y += 64) {
          ctx.beginPath();
          ctx.arc(x + 32, y, 2.2, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // Smooth organic paper fiber & subtle aging mottling
      for (let i = 0; i < 18; i++) {
        const bx = Math.random() * W;
        const by = Math.random() * H;
        const br = 65 + Math.random() * 140;
        const g = ctx.createRadialGradient(bx, by, 8, bx, by, br);
        g.addColorStop(0, 'rgba(176, 164, 108, 0.12)');
        g.addColorStop(1, 'rgba(176, 164, 108, 0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(bx, by, br, 0, Math.PI * 2);
        ctx.fill();
      }
      for (let i = 0; i < 8500; i++) {
        ctx.fillStyle = Math.random() > 0.5 ? 'rgba(110,100,62,0.045)' : 'rgba(255,252,226,0.05)';
        ctx.fillRect(Math.random() * W, Math.random() * H, 2, 2);
      }

      // Subtle vertical wallpaper sheet seam
      ctx.fillStyle = 'rgba(128, 120, 74, 0.2)';
      ctx.fillRect(512, 0, 2, H);

      // Soft top-edge & bottom-edge gradient transitions
      const topG = ctx.createLinearGradient(0, 0, 0, 96);
      topG.addColorStop(0, 'rgba(92, 86, 52, 0.22)');
      topG.addColorStop(1, 'rgba(92, 86, 52, 0)');
      ctx.fillStyle = topG;
      ctx.fillRect(0, 0, W, 96);

      // Clean 90s molded tan baseboard
      ctx.fillStyle = '#bfb37e';
      ctx.fillRect(0, H - 44, W, 44);
      ctx.fillStyle = '#d4ca96';
      ctx.fillRect(0, H - 44, W, 6);
      ctx.fillStyle = 'rgba(84, 74, 42, 0.34)';
      ctx.fillRect(0, H - 48, W, 4);

      if (opts?.outlet) {
        const ox = 372;
        const oy = H - 172;
        ctx.fillStyle = 'rgba(65, 58, 34, 0.28)';
        ctx.fillRect(ox + 4, oy + 4, 52, 76);
        ctx.fillStyle = '#cbc18d';
        ctx.fillRect(ox, oy, 52, 76);
        ctx.strokeStyle = '#9c9264';
        ctx.lineWidth = 2.5;
        ctx.strokeRect(ox, oy, 52, 76);
        ctx.fillStyle = '#4e472d';
        ctx.fillRect(ox + 14, oy + 14, 5, 14);
        ctx.fillRect(ox + 31, oy + 14, 5, 14);
        ctx.fillRect(ox + 23, oy + 31, 6, 6);
        ctx.fillRect(ox + 14, oy + 44, 5, 14);
        ctx.fillRect(ox + 31, oy + 44, 5, 14);
        ctx.fillRect(ox + 23, oy + 60, 6, 6);
      }
    } else {
      // Deep murky sepia-olive stained wall (blended smoothly over pastel via world-space shader)
      ctx.fillStyle = '#635633';
      ctx.fillRect(0, 0, W, H);

      // Same aligned chevron motif so blending pastel -> dark NEVER ghosts or misaligns!
      ctx.strokeStyle = 'rgba(32, 26, 14, 0.36)';
      ctx.lineWidth = 2.2;
      for (let x = 24; x < W; x += 64) {
        for (let y = 20; y < H - 56; y += 64) {
          ctx.beginPath();
          ctx.moveTo(x - 11, y + 15);
          ctx.lineTo(x, y - 6);
          ctx.lineTo(x + 11, y + 15);
          ctx.stroke();
          ctx.beginPath();
          ctx.moveTo(x, y - 6);
          ctx.lineTo(x, y + 32);
          ctx.stroke();
        }
      }

      // Organic damp water damage & mold clouds
      const topG = ctx.createLinearGradient(0, 0, 0, 240);
      topG.addColorStop(0, 'rgba(10, 8, 5, 0.85)');
      topG.addColorStop(1, 'rgba(10, 8, 5, 0)');
      ctx.fillStyle = topG;
      ctx.fillRect(0, 0, W, 240);

      const botG = ctx.createLinearGradient(0, H - 340, 0, H - 44);
      botG.addColorStop(0, 'rgba(12, 9, 5, 0)');
      botG.addColorStop(1, 'rgba(10, 8, 4, 0.92)');
      ctx.fillStyle = botG;
      ctx.fillRect(0, H - 340, W, 296);

      for (let i = 0; i < 32; i++) {
        const bx = Math.random() * W;
        const by = Math.random() * (H - 56);
        const br = 45 + Math.random() * 145;
        const g = ctx.createRadialGradient(bx, by, 6, bx, by, br);
        g.addColorStop(0, 'rgba(12, 10, 6, 0.56)');
        g.addColorStop(0.55, 'rgba(26, 20, 10, 0.24)');
        g.addColorStop(1, 'rgba(26, 20, 10, 0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(bx, by, br, 0, Math.PI * 2);
        ctx.fill();
      }

      // Vertical water-leak streaks
      for (let i = 0; i < 20; i++) {
        const dx = Math.random() * W;
        const len = 110 + Math.random() * 440;
        const lg = ctx.createLinearGradient(0, 0, 0, len);
        lg.addColorStop(0, 'rgba(10, 8, 5, 0.55)');
        lg.addColorStop(1, 'rgba(10, 8, 5, 0)');
        ctx.fillStyle = lg;
        ctx.fillRect(dx, 0, 3 + Math.random() * 6, len);
      }

      // Dark damp baseboard (aligned exactly to pastel baseboard height H - 44!)
      ctx.fillStyle = '#241e12';
      ctx.fillRect(0, H - 44, W, 44);
      ctx.fillStyle = '#332a19';
      ctx.fillRect(0, H - 44, W, 6);
    }

    if (opts?.memory) {
      drawSubtleHandwritingHiRes(ctx, opts.memory);
    }
  };

  const cPastel = makeCanvas();
  paintWallpaper(cPastel.getContext('2d')!, 'pastel');

  const cPastelOutlet = makeCanvas();
  paintWallpaper(cPastelOutlet.getContext('2d')!, 'pastel', { outlet: true });

  const cDark = makeCanvas();
  paintWallpaper(cDark.getContext('2d')!, 'dark');

  const deadEndWalls = deadEndMessages.map((mem) => {
    const c = makeCanvas();
    paintWallpaper(c.getContext('2d')!, 'pastel', { memory: mem });
    return prep(c, 1, 1, true);
  });

  const corridorWalls = corridorMessages.map((mem) => {
    const c = makeCanvas();
    paintWallpaper(c.getContext('2d')!, 'pastel', { memory: mem });
    return prep(c, 1, 1, true);
  });

  // High-res wall heightfield -> Sobel Normal Map & Roughness Map
  const cWallH = makeCanvas();
  const whCtx = cWallH.getContext('2d')!;
  whCtx.fillStyle = '#808080';
  whCtx.fillRect(0, 0, RES, RES);
  // Subtle damask emboss relief
  whCtx.strokeStyle = '#929292';
  whCtx.lineWidth = 2.4;
  for (let x = 24; x < RES; x += 64) {
    for (let y = 20; y < RES - 56; y += 64) {
      whCtx.beginPath();
      whCtx.moveTo(x - 11, y + 15);
      whCtx.lineTo(x, y - 6);
      whCtx.lineTo(x + 11, y + 15);
      whCtx.stroke();
    }
  }
  for (let i = 0; i < 12000; i++) {
    const v = 116 + Math.floor(Math.random() * 26);
    whCtx.fillStyle = `rgb(${v},${v},${v})`;
    whCtx.fillRect(Math.random() * RES, Math.random() * RES, 2, 2);
  }
  // Wallpaper seam groove + 3D raised baseboard bevel
  whCtx.fillStyle = '#545454';
  whCtx.fillRect(511, 0, 3, RES);
  whCtx.fillStyle = '#b8b8b8';
  whCtx.fillRect(0, RES - 44, RES, 44);
  whCtx.fillStyle = '#d4d4d4';
  whCtx.fillRect(0, RES - 46, RES, 5);
  const cWallNormal = heightCanvasToNormalCanvas(cWallH, 1.9);

  // Wall roughness map (matte paper ~0.88, slightly smoother satin baseboard ~0.58, slightly damper stains)
  const cWallRough = makeCanvas();
  const wrCtx = cWallRough.getContext('2d')!;
  wrCtx.fillStyle = '#e0e0e0';
  wrCtx.fillRect(0, 0, RES, RES);
  for (let i = 0; i < 20; i++) {
    const bx = Math.random() * RES;
    const by = Math.random() * (RES - 50);
    const br = 50 + Math.random() * 120;
    const g = wrCtx.createRadialGradient(bx, by, 5, bx, by, br);
    g.addColorStop(0, 'rgba(155,155,155,0.45)'); // slightly damp sheen
    g.addColorStop(1, 'rgba(155,155,155,0)');
    wrCtx.fillStyle = g;
    wrCtx.beginPath();
    wrCtx.arc(bx, by, br, 0, Math.PI * 2);
    wrCtx.fill();
  }
  wrCtx.fillStyle = '#989898'; // satin baseboard
  wrCtx.fillRect(0, RES - 44, RES, 44);

  // === 2. PLUSH OFFICE CARPET (1024x1024) — Bright Camel & Dark Damp + Normal Map ===
  const paintCarpet = (ctx: CanvasRenderingContext2D, dark: boolean) => {
    ctx.fillStyle = dark ? '#4c4128' : '#ac9663';
    ctx.fillRect(0, 0, RES, RES);

    // Woven loop-pile horizontal/vertical micro-tufts
    for (let i = 0; i < 42000; i++) {
      const x = Math.random() * RES;
      const y = Math.random() * RES;
      const r = Math.random();
      if (dark) {
        ctx.fillStyle = r < 0.4 ? 'rgba(22,18,10,0.34)' : r < 0.75 ? 'rgba(92,78,48,0.25)' : 'rgba(48,40,24,0.3)';
      } else {
        ctx.fillStyle = r < 0.34 ? 'rgba(116,96,54,0.24)' : r < 0.72 ? 'rgba(208,188,138,0.22)' : 'rgba(150,128,80,0.22)';
      }
      ctx.fillRect(x, y, 2, 2);
    }

    // Soft organic foot-traffic / moisture variation
    const patches = dark ? 22 : 12;
    for (let i = 0; i < patches; i++) {
      const x = Math.random() * RES;
      const y = Math.random() * RES;
      const rad = 70 + Math.random() * 170;
      const g = ctx.createRadialGradient(x, y, 10, x, y, rad);
      g.addColorStop(0, dark ? 'rgba(14,11,6,0.48)' : 'rgba(92,76,42,0.18)');
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(x, y, rad, 0, Math.PI * 2);
      ctx.fill();
    }
  };

  const cCarpetBright = makeCanvas();
  paintCarpet(cCarpetBright.getContext('2d')!, false);
  const cCarpetDark = makeCanvas();
  paintCarpet(cCarpetDark.getContext('2d')!, true);

  const cCarpetH = makeCanvas();
  const chCtx = cCarpetH.getContext('2d')!;
  chCtx.fillStyle = '#808080';
  chCtx.fillRect(0, 0, RES, RES);
  for (let i = 0; i < 36000; i++) {
    const v = 90 + Math.floor(Math.random() * 76);
    chCtx.fillStyle = `rgb(${v},${v},${v})`;
    chCtx.fillRect(Math.random() * RES, Math.random() * RES, 2, 2);
  }
  const cCarpetNormal = heightCanvasToNormalCanvas(cCarpetH, 1.5);

  // === 3. ACOUSTIC DROP CEILING (1024x1024) — Bright Cream & Dark Grimy + Normal Map ===
  const paintCeiling = (ctx: CanvasRenderingContext2D, dark: boolean) => {
    ctx.fillStyle = dark ? '#5a543c' : '#d6ce9f';
    ctx.fillRect(0, 0, RES, RES);

    // Fine acoustic ceiling tile pinholes & fissures
    for (let i = 0; i < 24000; i++) {
      const x = Math.random() * RES;
      const y = Math.random() * RES;
      ctx.fillStyle = Math.random() > 0.55
        ? (dark ? 'rgba(18,16,10,0.34)' : 'rgba(92,86,60,0.16)')
        : (dark ? 'rgba(100,94,68,0.14)' : 'rgba(246,242,216,0.16)');
      ctx.fillRect(x, y, 2, 2);
    }

    if (dark) {
      // Water stain rings on sagging acoustic tiles
      for (let i = 0; i < 4; i++) {
        const x = 140 + Math.random() * 740;
        const y = 140 + Math.random() * 740;
        const r = 70 + Math.random() * 130;
        const g = ctx.createRadialGradient(x, y, r * 0.2, x, y, r);
        g.addColorStop(0, 'rgba(32,26,14,0.22)');
        g.addColorStop(0.75, 'rgba(24,18,10,0.48)');
        g.addColorStop(1, 'rgba(24,18,10,0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Crisp recessed metal T-bar acoustic grid (2x2 tiles per cell)
    ctx.strokeStyle = dark ? '#2a271c' : '#857e5e';
    ctx.lineWidth = 14;
    ctx.strokeRect(7, 7, RES - 14, RES - 14);
    ctx.beginPath();
    ctx.moveTo(RES / 2, 0);
    ctx.lineTo(RES / 2, RES);
    ctx.moveTo(0, RES / 2);
    ctx.lineTo(RES, RES / 2);
    ctx.stroke();

    // Fine bright bevel highlight along T-bars
    ctx.strokeStyle = dark ? 'rgba(90,84,62,0.3)' : 'rgba(245,240,214,0.45)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(RES / 2 - 5, 0);
    ctx.lineTo(RES / 2 - 5, RES);
    ctx.moveTo(0, RES / 2 - 5);
    ctx.lineTo(RES, RES / 2 - 5);
    ctx.stroke();
  };

  const cCeilBright = makeCanvas();
  paintCeiling(cCeilBright.getContext('2d')!, false);
  const cCeilDark = makeCanvas();
  paintCeiling(cCeilDark.getContext('2d')!, true);

  const cCeilH = makeCanvas();
  const ceHCtx = cCeilH.getContext('2d')!;
  ceHCtx.fillStyle = '#929292';
  ceHCtx.fillRect(0, 0, RES, RES);
  for (let i = 0; i < 16000; i++) {
    const v = 122 + Math.floor(Math.random() * 34);
    ceHCtx.fillStyle = `rgb(${v},${v},${v})`;
    ceHCtx.fillRect(Math.random() * RES, Math.random() * RES, 2, 2);
  }
  ceHCtx.strokeStyle = '#383838';
  ceHCtx.lineWidth = 16;
  ceHCtx.strokeRect(8, 8, RES - 16, RES - 16);
  ceHCtx.beginPath();
  ceHCtx.moveTo(RES / 2, 0);
  ceHCtx.lineTo(RES / 2, RES);
  ceHCtx.moveTo(0, RES / 2);
  ceHCtx.lineTo(RES, RES / 2);
  ceHCtx.stroke();
  const cCeilNormal = heightCanvasToNormalCanvas(cCeilH, 2.3);

  // === 4. SOFT RADIAL FLUORESCENT LIGHT HALO (256x256) ===
  const cHalo = makeCanvas(256, 256);
  const hCtx = cHalo.getContext('2d')!;
  const hg = hCtx.createRadialGradient(128, 128, 6, 128, 128, 126);
  hg.addColorStop(0, 'rgba(255, 254, 240, 0.85)');
  hg.addColorStop(0.32, 'rgba(255, 250, 220, 0.32)');
  hg.addColorStop(0.68, 'rgba(240, 226, 175, 0.08)');
  hg.addColorStop(1, 'rgba(240, 226, 175, 0)');
  hCtx.fillStyle = hg;
  hCtx.fillRect(0, 0, 256, 256);

  const wallPastel = prep(cPastel, 1, 1, true);
  const wallPastelOutlet = prep(cPastelOutlet, 1, 1, true);
  const wallDark = prep(cDark, 1, 1, true);
  const wallNormal = prep(cWallNormal, 1, 1, false);
  const wallRoughness = prep(cWallRough, 1, 1, false);
  const carpetBright = prep(cCarpetBright, 1, 1, true);
  const carpetDark = prep(cCarpetDark, 1, 1, true);
  const carpetNormal = prep(cCarpetNormal, 1, 1, false);
  const ceilingBright = prep(cCeilBright, 1, 1, true);
  const ceilingDark = prep(cCeilDark, 1, 1, true);
  const ceilingNormal = prep(cCeilNormal, 1, 1, false);
  const lightHalo = prep(cHalo, 1, 1, true);
  lightHalo.wrapS = THREE.ClampToEdgeWrapping;
  lightHalo.wrapT = THREE.ClampToEdgeWrapping;

  const closenessMap = createClosenessDataTexture(maze);

  return {
    wallPastel,
    wallPastelOutlet,
    wallDark,
    wallNormal,
    wallRoughness,
    deadEndWalls,
    corridorWalls,
    carpetBright,
    carpetDark,
    carpetNormal,
    ceilingBright,
    ceilingDark,
    ceilingNormal,
    lightHalo,
    closenessMap,
    dispose: () => {
      wallPastel.dispose();
      wallPastelOutlet.dispose();
      wallDark.dispose();
      wallNormal.dispose();
      wallRoughness.dispose();
      deadEndWalls.forEach((t) => t.dispose());
      corridorWalls.forEach((t) => t.dispose());
      carpetBright.dispose();
      carpetDark.dispose();
      carpetNormal.dispose();
      ceilingBright.dispose();
      ceilingDark.dispose();
      ceilingNormal.dispose();
      lightHalo.dispose();
      closenessMap.dispose();
    }
  };
}
