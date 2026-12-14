import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { Compass, Headphones, LogOut, Sparkles, Volume2, VolumeX } from 'lucide-react';
import {
  BackroomsMaze,
  generateBackroomsMaze,
  getOptimalGoalDirection,
  gridToWorld,
  resolveCircleMazeCollision,
  sampleCloseness
} from '../utils/backroomsMaze';
import { BackroomsAudioEngine } from '../utils/backroomsAudio';
import { BackroomsWallMemory, collectBackroomsMemories } from '../utils/backroomsMemories';

interface BackroomsModeProps {
  onCollect: () => void;
  onExit: () => void;
}

interface TexturePack {
  wallPastel: THREE.CanvasTexture;
  wallPastelOutlet: THREE.CanvasTexture;
  wallDark: THREE.CanvasTexture;
  deadEndWalls: THREE.CanvasTexture[];
  corridorWalls: THREE.CanvasTexture[];
  wallBump: THREE.CanvasTexture;
  carpet: THREE.CanvasTexture;
  carpetBump: THREE.CanvasTexture;
  ceiling: THREE.CanvasTexture;
  dispose: () => void;
}

/**
 * Draws small, shaky, faint handwriting directly into the wallpaper so it feels discovered
 * up close (especially at dead ends) rather than plastered like a billboard.
 */
function drawSubtleHandwriting(
  ctx: CanvasRenderingContext2D,
  memory: BackroomsWallMemory
) {
  const W = 512;
  const H = 512;

  ctx.save();
  const offsetX = W * (0.48 + (Math.random() - 0.5) * 0.08);
  const offsetY = H * (0.45 + (Math.random() - 0.5) * 0.07);
  const tilt = (Math.random() - 0.5) * 0.09;
  ctx.translate(offsetX, offsetY);
  ctx.rotate(tilt);

  const inkColor =
    memory.style === 'stain'
      ? 'rgba(56, 16, 10, 0.72)'
      : memory.style === 'charcoal'
      ? 'rgba(24, 20, 14, 0.72)'
      : 'rgba(42, 38, 28, 0.68)';

  const lineSpacing = 30;
  const startY = -((memory.lines.length - 1) * lineSpacing) / 2;

  memory.lines.forEach((line, lineIdx) => {
    const fontSize = line.length > 22 ? 17 : 20;
    ctx.font = `600 ${fontSize}px "Segoe Print", "Bradley Hand", "Courier New", cursive`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';

    const chars = Array.from(line);
    const widths = chars.map((ch) => ctx.measureText(ch).width * 0.94);
    const totalW = widths.reduce((a, b) => a + b, 0);
    let cursorX = -totalW / 2;
    const baseY = startY + lineIdx * lineSpacing;

    chars.forEach((ch, idx) => {
      const jy = (Math.random() - 0.5) * 3.2;
      const jt = (Math.random() - 0.5) * 0.12;
      ctx.save();
      ctx.translate(cursorX + widths[idx] / 2, baseY + jy);
      ctx.rotate(jt);
      ctx.fillStyle = inkColor;
      ctx.globalAlpha = 0.78;
      ctx.fillText(ch, -widths[idx] / 2, 0);
      // Faint nervous double-trace
      ctx.globalAlpha = 0.25;
      ctx.fillText(ch, -widths[idx] / 2 + 0.9, 0.8);
      ctx.restore();
      cursorX += widths[idx];
    });
  });

  // Subtle thin underline or tiny tally marks
  if (Math.random() < 0.5) {
    ctx.strokeStyle = inkColor;
    ctx.globalAlpha = 0.35;
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(-65, startY + memory.lines.length * lineSpacing - 4);
    ctx.quadraticCurveTo(0, startY + memory.lines.length * lineSpacing + 2, 62, startY + memory.lines.length * lineSpacing - 6);
    ctx.stroke();
  }

  ctx.restore();
}

function createBackroomsTextures(
  maxAnisotropy: number,
  deadEndMessages: BackroomsWallMemory[],
  corridorMessages: BackroomsWallMemory[]
): TexturePack {
  const makeCanvas = (w = 512, h = 512) => {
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
    t.anisotropy = Math.min(8, maxAnisotropy);
    if (isColor) t.colorSpace = THREE.SRGBColorSpace;
    return t;
  };

  /**
   * Paints authentic 90s pastel cream-yellow Level 0 wallpaper (matching Screenshot 1)
   * OR dark murky stained abandoned-office walls (matching Screenshot 2).
   */
  const paintWallpaper = (
    ctx: CanvasRenderingContext2D,
    mode: 'pastel' | 'dark',
    opts?: { outlet?: boolean; memory?: BackroomsWallMemory }
  ) => {
    const W = 512;
    const H = 512;

    if (mode === 'pastel') {
      // Bright, uncanny 90s VHS pastel cream-yellow (Screenshot 1)
      ctx.fillStyle = '#e0d8a2';
      ctx.fillRect(0, 0, W, H);

      // Fine vertical alternating wallpaper bands
      for (let x = 0; x < W; x += 24) {
        ctx.fillStyle = x % 48 === 0 ? 'rgba(182, 174, 118, 0.24)' : 'rgba(244, 240, 200, 0.18)';
        ctx.fillRect(x, 0, 12, H);
      }

      // Delicate fine vertical chevron/arrow damask motif (high frequency like Screenshot 1)
      ctx.strokeStyle = 'rgba(148, 144, 96, 0.44)';
      ctx.lineWidth = 1.4;
      for (let x = 12; x < W; x += 32) {
        for (let y = 10; y < H - 30; y += 32) {
          ctx.beginPath();
          ctx.moveTo(x - 6, y + 8);
          ctx.lineTo(x, y - 3);
          ctx.lineTo(x + 6, y + 8);
          ctx.stroke();

          ctx.beginPath();
          ctx.moveTo(x, y - 3);
          ctx.lineTo(x, y + 16);
          ctx.stroke();
        }
        // Subtle dotted accent between columns
        ctx.fillStyle = 'rgba(146, 140, 92, 0.36)';
        for (let y = 24; y < H - 30; y += 32) {
          ctx.fillRect(x + 15, y, 2, 2);
        }
      }

      // Fine 90s film/wallpaper micro-grain
      for (let i = 0; i < 3200; i++) {
        const nx = Math.random() * W;
        const ny = Math.random() * H;
        ctx.fillStyle = Math.random() > 0.5 ? 'rgba(110,100,62,0.05)' : 'rgba(255,252,226,0.06)';
        ctx.fillRect(nx, ny, 2, 2);
      }

      // Faint wallpaper panel seam
      ctx.fillStyle = 'rgba(128, 120, 74, 0.22)';
      ctx.fillRect(256, 0, 1.5, H);

      // Gentle ambient occlusion at ceiling & carpet line
      const topG = ctx.createLinearGradient(0, 0, 0, 56);
      topG.addColorStop(0, 'rgba(92, 86, 52, 0.24)');
      topG.addColorStop(1, 'rgba(92, 86, 52, 0)');
      ctx.fillStyle = topG;
      ctx.fillRect(0, 0, W, 56);

      // Clean thin cream-tan 90s baseboard molding (Screenshot 1)
      ctx.fillStyle = '#bfb37e';
      ctx.fillRect(0, H - 22, W, 22);
      ctx.fillStyle = '#cfc593';
      ctx.fillRect(0, H - 22, W, 3);
      ctx.fillStyle = 'rgba(84, 74, 42, 0.32)';
      ctx.fillRect(0, H - 24, W, 2);

      // Optional 90s beige dual wall electrical outlet near floor (iconic detail from Screenshot 1!)
      if (opts?.outlet) {
        const ox = 188;
        const oy = H - 86;
        ctx.fillStyle = 'rgba(65, 58, 34, 0.28)';
        ctx.fillRect(ox + 2, oy + 2, 26, 38);
        ctx.fillStyle = '#c8be8a';
        ctx.fillRect(ox, oy, 26, 38);
        ctx.strokeStyle = '#9c9264';
        ctx.lineWidth = 1.5;
        ctx.strokeRect(ox, oy, 26, 38);
        // Two socket slots
        ctx.fillStyle = '#524b30';
        ctx.fillRect(ox + 7, oy + 7, 3, 7);
        ctx.fillRect(ox + 15, oy + 7, 3, 7);
        ctx.fillRect(ox + 11, oy + 15, 3, 3);
        ctx.fillRect(ox + 7, oy + 22, 3, 7);
        ctx.fillRect(ox + 15, oy + 22, 3, 7);
        ctx.fillRect(ox + 11, oy + 30, 3, 3);
      }
    } else {
      // Deep creepy murky sepia-olive abandoned office wall (matching Screenshot 2)
      ctx.fillStyle = '#6f623c';
      ctx.fillRect(0, 0, W, H);

      // Faded peeling pattern barely visible beneath grime
      ctx.strokeStyle = 'rgba(38, 32, 16, 0.28)';
      ctx.lineWidth = 1.3;
      for (let x = 12; x < W; x += 32) {
        for (let y = 10; y < H - 30; y += 32) {
          ctx.beginPath();
          ctx.moveTo(x - 6, y + 8);
          ctx.lineTo(x, y - 3);
          ctx.lineTo(x + 6, y + 8);
          ctx.stroke();
        }
      }

      // Heavy grime, water stains, and dark mold smudges along floor & ceiling
      const topG = ctx.createLinearGradient(0, 0, 0, 120);
      topG.addColorStop(0, 'rgba(10, 9, 5, 0.88)');
      topG.addColorStop(1, 'rgba(10, 9, 5, 0)');
      ctx.fillStyle = topG;
      ctx.fillRect(0, 0, W, 120);

      const botG = ctx.createLinearGradient(0, H - 170, 0, H - 22);
      botG.addColorStop(0, 'rgba(14, 11, 6, 0)');
      botG.addColorStop(1, 'rgba(10, 8, 4, 0.92)');
      ctx.fillStyle = botG;
      ctx.fillRect(0, H - 170, W, 148);

      for (let i = 0; i < 22; i++) {
        const bx = Math.random() * W;
        const by = Math.random() * (H - 30);
        const br = 22 + Math.random() * 68;
        const g = ctx.createRadialGradient(bx, by, 2, bx, by, br);
        g.addColorStop(0, 'rgba(12, 10, 6, 0.62)');
        g.addColorStop(1, 'rgba(12, 10, 6, 0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(bx, by, br, 0, Math.PI * 2);
        ctx.fill();
      }

      // Dark damp baseboard
      ctx.fillStyle = '#241e12';
      ctx.fillRect(0, H - 24, W, 24);
    }

    if (opts?.memory) {
      drawSubtleHandwriting(ctx, opts.memory);
    }
  };

  const cPastel = makeCanvas();
  paintWallpaper(cPastel.getContext('2d')!, 'pastel');

  const cPastelOutlet = makeCanvas();
  paintWallpaper(cPastelOutlet.getContext('2d')!, 'pastel', { outlet: true });

  const cDark = makeCanvas();
  paintWallpaper(cDark.getContext('2d')!, 'dark');

  const deadEndWalls = deadEndMessages.map((mem, idx) => {
    const c = makeCanvas();
    paintWallpaper(c.getContext('2d')!, idx === 0 ? 'pastel' : 'dark', { memory: mem });
    return prep(c, 1, 1, true);
  });

  const corridorWalls = corridorMessages.map((mem, idx) => {
    const c = makeCanvas();
    paintWallpaper(c.getContext('2d')!, idx === 0 ? 'pastel' : 'dark', { memory: mem });
    return prep(c, 1, 1, true);
  });

  // Wall bump map
  const cWallBump = makeCanvas();
  const wbCtx = cWallBump.getContext('2d')!;
  wbCtx.fillStyle = '#808080';
  wbCtx.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 5500; i++) {
    const v = 108 + Math.floor(Math.random() * 44);
    wbCtx.fillStyle = `rgb(${v},${v},${v})`;
    wbCtx.fillRect(Math.random() * 512, Math.random() * 512, 2, 2);
  }
  wbCtx.fillStyle = '#505050';
  wbCtx.fillRect(256, 0, 2, 512);
  wbCtx.fillStyle = '#c8c8c8';
  wbCtx.fillRect(0, 490, 512, 22);

  // Warm camel-tan plush office carpet (matching Screenshot 1)
  const cCarpet = makeCanvas();
  const cpCtx = cCarpet.getContext('2d')!;
  cpCtx.fillStyle = '#a99361';
  cpCtx.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 18000; i++) {
    const x = Math.random() * 512;
    const y = Math.random() * 512;
    const r = Math.random();
    cpCtx.fillStyle = r < 0.34
      ? 'rgba(112, 92, 52, 0.28)'
      : r < 0.72
      ? 'rgba(202, 182, 130, 0.24)'
      : 'rgba(148, 126, 78, 0.24)';
    cpCtx.fillRect(x, y, 2, 2);
  }
  // Soft subtle damp variation
  for (let i = 0; i < 9; i++) {
    const x = Math.random() * 512;
    const y = Math.random() * 512;
    const rad = 36 + Math.random() * 82;
    const g = cpCtx.createRadialGradient(x, y, 4, x, y, rad);
    g.addColorStop(0, 'rgba(92, 76, 42, 0.22)');
    g.addColorStop(1, 'rgba(92, 76, 42, 0)');
    cpCtx.fillStyle = g;
    cpCtx.beginPath();
    cpCtx.arc(x, y, rad, 0, Math.PI * 2);
    cpCtx.fill();
  }

  const cCarpetBump = makeCanvas();
  const cbCtx = cCarpetBump.getContext('2d')!;
  cbCtx.fillStyle = '#808080';
  cbCtx.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 14000; i++) {
    const v = 82 + Math.floor(Math.random() * 94);
    cbCtx.fillStyle = `rgb(${v},${v},${v})`;
    cbCtx.fillRect(Math.random() * 512, Math.random() * 512, 2, 2);
  }

  // Light cream acoustic drop-ceiling tiles with recessed grid lines (matching both screenshots)
  const cCeil = makeCanvas();
  const ceCtx = cCeil.getContext('2d')!;
  ceCtx.fillStyle = '#d3cb9e';
  ceCtx.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 8000; i++) {
    ceCtx.fillStyle = Math.random() > 0.55 ? 'rgba(92, 86, 62, 0.18)' : 'rgba(242, 238, 210, 0.18)';
    ceCtx.fillRect(Math.random() * 512, Math.random() * 512, 2, 2);
  }
  // Subtle recessed dark acoustic tile grid (2x2 tiles per cell)
  ceCtx.strokeStyle = '#7d7758';
  ceCtx.lineWidth = 7;
  ceCtx.strokeRect(3.5, 3.5, 505, 505);
  ceCtx.beginPath();
  ceCtx.moveTo(256, 0);
  ceCtx.lineTo(256, 512);
  ceCtx.moveTo(0, 256);
  ceCtx.lineTo(512, 256);
  ceCtx.stroke();

  const wallPastel = prep(cPastel, 1, 1, true);
  const wallPastelOutlet = prep(cPastelOutlet, 1, 1, true);
  const wallDark = prep(cDark, 1, 1, true);
  const wallBump = prep(cWallBump, 1, 1, false);
  const carpet = prep(cCarpet, 1, 1, true);
  const carpetBump = prep(cCarpetBump, 1, 1, false);
  const ceiling = prep(cCeil, 1, 1, true);

  return {
    wallPastel,
    wallPastelOutlet,
    wallDark,
    deadEndWalls,
    corridorWalls,
    wallBump,
    carpet,
    carpetBump,
    ceiling,
    dispose: () => {
      wallPastel.dispose();
      wallPastelOutlet.dispose();
      wallDark.dispose();
      deadEndWalls.forEach((t) => t.dispose());
      corridorWalls.forEach((t) => t.dispose());
      wallBump.dispose();
      carpet.dispose();
      carpetBump.dispose();
      ceiling.dispose();
    }
  };
}

const _zee = new THREE.Vector3(0, 0, 1);
const _euler = new THREE.Euler();
const _q0 = new THREE.Quaternion();
const _q1 = new THREE.Quaternion(-Math.sqrt(0.5), 0, 0, Math.sqrt(0.5));
const _outQuat = new THREE.Quaternion();
const _outEuler = new THREE.Euler(0, 0, 0, 'YXZ');

function deviceOrientationToYawPitch(
  alphaDeg: number,
  betaDeg: number,
  gammaDeg: number,
  screenOrientDeg: number
): { yaw: number; pitch: number } {
  const alpha = THREE.MathUtils.degToRad(alphaDeg);
  const beta = THREE.MathUtils.degToRad(betaDeg);
  const gamma = THREE.MathUtils.degToRad(gammaDeg);
  const orient = THREE.MathUtils.degToRad(screenOrientDeg);

  _euler.set(beta, alpha, -gamma, 'YXZ');
  _outQuat.setFromEuler(_euler);
  _outQuat.multiply(_q1);
  _outQuat.multiply(_q0.setFromAxisAngle(_zee, -orient));

  _outEuler.setFromQuaternion(_outQuat, 'YXZ');
  return {
    yaw: _outEuler.y,
    pitch: THREE.MathUtils.clamp(_outEuler.x, -0.55, 0.55)
  };
}

const BackroomsMode: React.FC<BackroomsModeProps> = ({ onCollect, onExit }) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [started, setStarted] = useState(false);
  const [muted, setMuted] = useState(false);
  const [gyroActive, setGyroActive] = useState(false);
  const [gyroStatus, setGyroStatus] = useState<'pending' | 'active' | 'fallback'>('pending');
  const [closenessUi, setClosenessUi] = useState(0);
  const [onRightPathUi, setOnRightPathUi] = useState(true);
  const [nearRelic, setNearRelic] = useState(false);
  const [collecting, setCollecting] = useState(false);
  const [showHint, setShowHint] = useState(true);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [glitchFlash, setGlitchFlash] = useState(false);

  const audioRef = useRef<BackroomsAudioEngine | null>(null);
  const startedRef = useRef(false);
  const collectingRef = useRef(false);
  const mutedRef = useRef(false);

  const walkingTouchRef = useRef(false);
  const keysRef = useRef<Set<string>>(new Set());
  const dragYawOffsetRef = useRef(0);
  const dragPitchOffsetRef = useRef(0);
  const gyroRawYawRef = useRef<number | null>(null);
  const gyroRawPitchRef = useRef<number>(0);
  const gyroBaseYawRef = useRef<number | null>(null);
  const recenterRequestRef = useRef(false);
  const collectTriggerRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    startedRef.current = started;
  }, [started]);

  useEffect(() => {
    mutedRef.current = muted;
  }, [muted]);

  useEffect(() => {
    if (!started) return;
    const t = window.setTimeout(() => setShowHint(false), 7000);
    const interval = window.setInterval(() => setElapsedSec((s) => s + 1), 1000);
    return () => {
      window.clearTimeout(t);
      window.clearInterval(interval);
    };
  }, [started]);

  useEffect(() => {
    const prevOverflow = document.body.style.overflow;
    const prevTouch = document.body.style.touchAction;
    document.body.style.overflow = 'hidden';
    document.body.style.touchAction = 'none';
    return () => {
      document.body.style.overflow = prevOverflow;
      document.body.style.touchAction = prevTouch;
    };
  }, []);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const maze: BackroomsMaze = generateBackroomsMaze(11, 11);
    const cs = maze.cellSize;
    const wh = maze.wallHeight;

    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance'
    });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(container.clientWidth, container.clientHeight);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.15;
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const fogColor = new THREE.Color('#cfc797');
    scene.background = fogColor.clone();
    const fog = new THREE.FogExp2(fogColor.getHex(), 0.022);
    scene.fog = fog;

    const initAspect = container.clientWidth / Math.max(1, container.clientHeight);
    const computeFov = (aspect: number) => (aspect < 1 ? 94 : 86);

    const camera = new THREE.PerspectiveCamera(
      computeFov(initAspect),
      initAspect,
      0.1,
      58
    );
    camera.rotation.order = 'YXZ';

    const { deadEndMessages, corridorMessages } = collectBackroomsMemories();
    const textures = createBackroomsTextures(
      renderer.capabilities.getMaxAnisotropy(),
      deadEndMessages,
      corridorMessages
    );

    textures.carpet.repeat.set(maze.width * 1.5, maze.height * 1.5);
    textures.carpetBump.repeat.set(maze.width * 1.5, maze.height * 1.5);
    textures.ceiling.repeat.set(maze.width, maze.height);

    // Bright flat 90s pastel office lighting at start — decays smoothly into deep gloom
    const hemiLight = new THREE.HemisphereLight('#fffdf0', '#968656', 1.42);
    scene.add(hemiLight);

    // Dim handheld flashlight that kicks in only as overhead lights die out in the dark half
    const flashlight = new THREE.SpotLight('#ffecc2', 0.05, 22, Math.PI / 4.0, 0.78, 1.65);
    flashlight.position.set(0, 0, 0);
    flashlight.target.position.set(0, -0.14, -4);
    camera.add(flashlight);
    camera.add(flashlight.target);
    scene.add(camera);

    const worldW = maze.width * cs;
    const worldH = maze.height * cs;

    const floorMat = new THREE.MeshStandardMaterial({
      map: textures.carpet,
      bumpMap: textures.carpetBump,
      bumpScale: 0.032,
      roughness: 0.94,
      metalness: 0.0
    });
    const floorMesh = new THREE.Mesh(new THREE.PlaneGeometry(worldW, worldH), floorMat);
    floorMesh.rotation.x = -Math.PI / 2;
    floorMesh.position.set(worldW / 2, 0, worldH / 2);
    scene.add(floorMesh);

    const ceilMat = new THREE.MeshStandardMaterial({
      map: textures.ceiling,
      roughness: 0.9,
      metalness: 0.02
    });
    const ceilMesh = new THREE.Mesh(new THREE.PlaneGeometry(worldW, worldH), ceilMat);
    ceilMesh.rotation.x = Math.PI / 2;
    ceilMesh.position.set(worldW / 2, wh, worldH / 2);
    scene.add(ceilMesh);

    // Bucket walls into Pastel, Pastel+Outlet, Dark Abandoned, and Rare Dead-End / Corridor Notes
    const pastelWalls: Array<{ x: number; y: number }> = [];
    const outletWalls: Array<{ x: number; y: number }> = [];
    const darkWalls: Array<{ x: number; y: number }> = [];
    const deadEndBuckets: Array<Array<{ x: number; y: number }>> = Array.from(
      { length: Math.max(1, textures.deadEndWalls.length) },
      () => []
    );
    const corridorBuckets: Array<Array<{ x: number; y: number }>> = Array.from(
      { length: Math.max(1, textures.corridorWalls.length) },
      () => []
    );

    for (let y = 0; y < maze.height; y++) {
      for (let x = 0; x < maze.width; x++) {
        if (maze.grid[y][x] !== 1) continue;
        const hasAdjFloor =
          (x > 0 && maze.grid[y][x - 1] === 0) ||
          (x < maze.width - 1 && maze.grid[y][x + 1] === 0) ||
          (y > 0 && maze.grid[y - 1][x] === 0) ||
          (y < maze.height - 1 && maze.grid[y + 1][x] === 0);
        if (!hasAdjFloor) continue;

        const key = `${x},${y}`;
        const scrawl = maze.scrawledWalls.get(key);
        if (scrawl) {
          if (scrawl.kind === 'deadend') {
            deadEndBuckets[scrawl.index % deadEndBuckets.length].push({ x, y });
          } else {
            corridorBuckets[scrawl.index % corridorBuckets.length].push({ x, y });
          }
          continue;
        }

        if (maze.outletWalls.has(key)) {
          outletWalls.push({ x, y });
          continue;
        }

        let maxC = 0;
        for (const [dx, dy] of [[0, -1], [1, 0], [0, 1], [-1, 0]]) {
          const nx = x + dx;
          const ny = y + dy;
          if (nx >= 0 && nx < maze.width && ny >= 0 && ny < maze.height && maze.distToGoal[ny][nx] >= 0) {
            const c = 1 - maze.distToGoal[ny][nx] / maze.maxDist;
            if (c > maxC) maxC = c;
          }
        }
        if (maxC >= 0.5) darkWalls.push({ x, y });
        else pastelWalls.push({ x, y });
      }
    }

    const wallGeo = new THREE.BoxGeometry(cs, wh, cs);
    const dummy = new THREE.Object3D();

    const buildWallInstances = (cells: Array<{ x: number; y: number }>, map: THREE.CanvasTexture, roughness: number) => {
      if (cells.length === 0) return null;
      const mat = new THREE.MeshStandardMaterial({
        map,
        bumpMap: textures.wallBump,
        bumpScale: 0.025,
        roughness,
        metalness: 0.02
      });
      const mesh = new THREE.InstancedMesh(wallGeo, mat, cells.length);
      cells.forEach((cell, i) => {
        const pos = gridToWorld(cell.x, cell.y, cs);
        dummy.position.set(pos.x, wh / 2, pos.z);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        mesh.setMatrixAt(i, dummy.matrix);
      });
      mesh.instanceMatrix.needsUpdate = true;
      scene.add(mesh);
      return { mesh, mat };
    };

    const wallGroups = [
      buildWallInstances(pastelWalls, textures.wallPastel, 0.84),
      buildWallInstances(outletWalls, textures.wallPastelOutlet, 0.84),
      buildWallInstances(darkWalls, textures.wallDark, 0.93),
      ...deadEndBuckets.map((cells, i) =>
        buildWallInstances(cells, textures.deadEndWalls[i % textures.deadEndWalls.length], 0.9)
      ),
      ...corridorBuckets.map((cells, i) =>
        buildWallInstances(cells, textures.corridorWalls[i % textures.corridorWalls.length], 0.9)
      )
    ].filter(Boolean) as Array<{ mesh: THREE.InstancedMesh; mat: THREE.MeshStandardMaterial }>;

    // === ABANDONED 90s OFFICE PROPS (Screenshot 2 vibe: old desks, scattered books/papers, wall speakers) ===
    const propDisposables: Array<{ dispose: () => void }> = [];
    const deskWoodMat = new THREE.MeshStandardMaterial({ color: '#463d2c', roughness: 0.9 });
    const deskDarkMat = new THREE.MeshStandardMaterial({ color: '#241f16', roughness: 0.92 });
    const paperMat1 = new THREE.MeshStandardMaterial({ color: '#cfc5a1', roughness: 0.95 });
    const paperMat2 = new THREE.MeshStandardMaterial({ color: '#8f7e58', roughness: 0.95 });
    const speakerFrameMat = new THREE.MeshStandardMaterial({ color: '#cdc8b6', roughness: 0.78 });
    const speakerGrillMat = new THREE.MeshStandardMaterial({ color: '#78725f', roughness: 0.9 });
    propDisposables.push(deskWoodMat, deskDarkMat, paperMat1, paperMat2, speakerFrameMat, speakerGrillMat);

    for (const prop of maze.props) {
      const pos = gridToWorld(prop.x, prop.y, cs);
      if (prop.kind === 'desk') {
        const g = new THREE.Group();
        // Push desk back near the alcove wall so it never blocks turning around
        g.position.set(pos.x - Math.sin(prop.rotY) * 1.15, 0, pos.z - Math.cos(prop.rotY) * 1.15);
        g.rotation.y = prop.rotY + (Math.random() - 0.5) * 0.14;

        const topGeo = new THREE.BoxGeometry(1.45, 0.08, 0.72);
        const top = new THREE.Mesh(topGeo, deskWoodMat);
        top.position.y = 0.78;
        g.add(top);

        const bodyGeo = new THREE.BoxGeometry(0.56, 0.74, 0.66);
        const drawers = new THREE.Mesh(bodyGeo, deskDarkMat);
        drawers.position.set(-0.4, 0.37, 0);
        g.add(drawers);

        // Slightly ajar lower drawer (straight out of Screenshot 2!)
        const ajarGeo = new THREE.BoxGeometry(0.5, 0.2, 0.34);
        const ajar = new THREE.Mesh(ajarGeo, deskWoodMat);
        ajar.position.set(-0.4, 0.22, 0.26);
        g.add(ajar);

        const legGeo = new THREE.BoxGeometry(0.08, 0.74, 0.64);
        const leg = new THREE.Mesh(legGeo, deskDarkMat);
        leg.position.set(0.64, 0.37, 0);
        g.add(leg);

        propDisposables.push(topGeo, bodyGeo, ajarGeo, legGeo);
        scene.add(g);
      } else if (prop.kind === 'papers') {
        const g = new THREE.Group();
        g.position.set(pos.x, 0.015, pos.z);
        const count = 5 + Math.floor(Math.random() * 5);
        for (let i = 0; i < count; i++) {
          const isBook = i % 3 === 0;
          const pGeo = new THREE.BoxGeometry(
            isBook ? 0.28 : 0.22,
            isBook ? 0.035 : 0.008,
            isBook ? 0.36 : 0.29
          );
          const mesh = new THREE.Mesh(pGeo, isBook ? paperMat2 : paperMat1);
          mesh.position.set((Math.random() - 0.5) * 2.2, isBook ? 0.018 : 0.004, (Math.random() - 0.5) * 2.2);
          mesh.rotation.y = Math.random() * Math.PI * 2;
          g.add(mesh);
          propDisposables.push(pGeo);
        }
        scene.add(g);
      } else if (prop.kind === 'speaker') {
        // Crooked 90s square wall intercom speaker (like Screenshot 2!)
        const g = new THREE.Group();
        const wallDist = cs / 2 - 0.04;
        g.position.set(
          pos.x - Math.sin(prop.rotY) * wallDist,
          2.08,
          pos.z - Math.cos(prop.rotY) * wallDist
        );
        g.rotation.y = prop.rotY;
        g.rotation.z = (Math.random() - 0.5) * 0.06;

        const boxGeo = new THREE.BoxGeometry(0.36, 0.36, 0.06);
        const box = new THREE.Mesh(boxGeo, speakerFrameMat);
        g.add(box);

        const grillGeo = new THREE.CylinderGeometry(0.11, 0.11, 0.07, 16);
        const grill = new THREE.Mesh(grillGeo, speakerGrillMat);
        grill.rotation.x = Math.PI / 2;
        g.add(grill);

        propDisposables.push(boxGeo, grillGeo);
        scene.add(g);
      }
    }

    // Overhead Fluorescent Light Panels (crisp white bright tubes at start -> sickly dim / dead in the dark)
    const panelGeo = new THREE.BoxGeometry(1.55, 0.05, 0.62);
    const frameGeo = new THREE.BoxGeometry(1.66, 0.035, 0.72);
    const frameMat = new THREE.MeshStandardMaterial({ color: '#6b654d', roughness: 0.72 });

    interface LightFixture {
      worldX: number;
      worldZ: number;
      closeness: number;
      phase: number;
      dead: boolean;
      mat: THREE.MeshBasicMaterial;
      intensity: number;
    }

    const fixtures: LightFixture[] = [];
    const frameInstances = new THREE.InstancedMesh(frameGeo, frameMat, Math.max(1, maze.lightCells.length));

    maze.lightCells.forEach((lc, idx) => {
      const pos = gridToWorld(lc.x, lc.y, cs);
      dummy.position.set(pos.x, wh - 0.018, pos.z);
      dummy.rotation.set(0, (lc.x + lc.y) % 2 === 0 ? 0 : Math.PI / 2, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      frameInstances.setMatrixAt(idx, dummy.matrix);

      const panelMat = new THREE.MeshBasicMaterial({
        color: lc.dead ? '#14130f' : '#ffffff'
      });
      const panelMesh = new THREE.Mesh(panelGeo, panelMat);
      panelMesh.position.set(pos.x, wh - 0.032, pos.z);
      panelMesh.rotation.y = (lc.x + lc.y) % 2 === 0 ? 0 : Math.PI / 2;
      scene.add(panelMesh);

      fixtures.push({
        worldX: pos.x,
        worldZ: pos.z,
        closeness: lc.closeness,
        phase: lc.phase,
        dead: lc.dead,
        mat: panelMat,
        intensity: lc.dead ? 0 : 1
      });
    });
    frameInstances.instanceMatrix.needsUpdate = true;
    scene.add(frameInstances);

    // Pooled PointLights dynamically attached to the 6 nearest overhead fixtures
    const LIGHT_POOL_SIZE = 6;
    const lightPool: THREE.PointLight[] = [];
    for (let i = 0; i < LIGHT_POOL_SIZE; i++) {
      const pl = new THREE.PointLight('#fffef2', 0, 15, 1.5);
      pl.position.set(0, wh - 0.24, 0);
      scene.add(pl);
      lightPool.push(pl);
    }

    // Subtle floating dust motes (emerge mostly in the darker half)
    const dustCount = 340;
    const dustPositions = new Float32Array(dustCount * 3);
    for (let i = 0; i < dustCount; i++) {
      dustPositions[i * 3] = Math.random() * worldW;
      dustPositions[i * 3 + 1] = 0.2 + Math.random() * (wh - 0.4);
      dustPositions[i * 3 + 2] = Math.random() * worldH;
    }
    const dustGeo = new THREE.BufferGeometry();
    dustGeo.setAttribute('position', new THREE.BufferAttribute(dustPositions, 3));
    const dustMat = new THREE.PointsMaterial({
      color: '#d9cea2',
      size: 0.04,
      transparent: true,
      opacity: 0.12,
      depthWrite: false
    });
    const dustPoints = new THREE.Points(dustGeo, dustMat);
    scene.add(dustPoints);

    // Eerie Shadow Watchers lurking in darker corridors
    interface WatcherEntity {
      group: THREE.Group;
      worldX: number;
      worldZ: number;
      vanishing: boolean;
      vanishProgress: number;
      gone: boolean;
    }
    const watchers: WatcherEntity[] = [];
    const watcherBodyMat = new THREE.MeshBasicMaterial({ color: '#030203', transparent: true, opacity: 0.96 });
    const watcherEyeMat = new THREE.MeshBasicMaterial({ color: '#f5ead0', transparent: true, opacity: 0.9 });

    for (const spot of maze.watcherSpots) {
      const wp = gridToWorld(spot.x, spot.y, cs);
      const lp = gridToWorld(spot.lookX, spot.lookY, cs);
      const group = new THREE.Group();
      group.position.set(wp.x, 0, wp.z);
      group.lookAt(lp.x, 0, lp.z);

      const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.22, 2.35, 8), watcherBodyMat.clone());
      torso.position.y = 1.18;
      group.add(torso);

      const head = new THREE.Mesh(new THREE.SphereGeometry(0.18, 10, 10), watcherBodyMat.clone());
      head.scale.set(0.84, 1.28, 0.84);
      head.position.y = 2.48;
      group.add(head);

      const eyeGeo = new THREE.SphereGeometry(0.02, 6, 6);
      const leftEye = new THREE.Mesh(eyeGeo, watcherEyeMat.clone());
      leftEye.position.set(-0.055, 2.51, 0.135);
      const rightEye = new THREE.Mesh(eyeGeo, watcherEyeMat.clone());
      rightEye.position.set(0.055, 2.51, 0.135);
      group.add(leftEye, rightEye);

      scene.add(group);
      watchers.push({
        group,
        worldX: wp.x,
        worldZ: wp.z,
        vanishing: false,
        vanishProgress: 0,
        gone: false
      });
    }

    // === GOAL COLLECTIBLE: THE VOID RELIC ===
    const goalPos = gridToWorld(maze.goal.x, maze.goal.y, cs);
    const relicGroup = new THREE.Group();
    relicGroup.position.set(goalPos.x, 1.52, goalPos.z);

    const relicCoreMat = new THREE.MeshStandardMaterial({
      color: '#12080a',
      emissive: '#ff421c',
      emissiveIntensity: 1.65,
      roughness: 0.18,
      metalness: 0.88
    });
    const relicCore = new THREE.Mesh(new THREE.OctahedronGeometry(0.35, 0), relicCoreMat);
    relicGroup.add(relicCore);

    const ringMat1 = new THREE.MeshBasicMaterial({ color: '#ffb84d', wireframe: true, transparent: true, opacity: 0.82 });
    const ring1 = new THREE.Mesh(new THREE.TorusGeometry(0.56, 0.02, 8, 28), ringMat1);
    relicGroup.add(ring1);

    const ringMat2 = new THREE.MeshBasicMaterial({ color: '#ff3b24', wireframe: true, transparent: true, opacity: 0.62 });
    const ring2 = new THREE.Mesh(new THREE.TorusGeometry(0.74, 0.016, 8, 32), ringMat2);
    relicGroup.add(ring2);

    const beamMat = new THREE.MeshBasicMaterial({
      color: '#ff4b26',
      transparent: true,
      opacity: 0.1,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false
    });
    const beamMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.9, wh, 16, 1, true), beamMat);
    beamMesh.position.y = wh / 2 - 1.52;
    relicGroup.add(beamMesh);

    const emberCount = 48;
    const emberPos = new Float32Array(emberCount * 3);
    for (let i = 0; i < emberCount; i++) {
      const a = (i / emberCount) * Math.PI * 2;
      const r = 0.45 + Math.random() * 0.7;
      emberPos[i * 3] = Math.cos(a) * r;
      emberPos[i * 3 + 1] = (Math.random() - 0.5) * 1.75;
      emberPos[i * 3 + 2] = Math.sin(a) * r;
    }
    const emberGeo = new THREE.BufferGeometry();
    emberGeo.setAttribute('position', new THREE.BufferAttribute(emberPos, 3));
    const emberMat = new THREE.PointsMaterial({
      color: '#ff944d',
      size: 0.07,
      transparent: true,
      opacity: 0.85,
      blending: THREE.AdditiveBlending,
      depthWrite: false
    });
    const emberPoints = new THREE.Points(emberGeo, emberMat);
    relicGroup.add(emberPoints);

    const relicLight = new THREE.PointLight('#ff4d22', 4.5, 16, 1.5);
    relicGroup.add(relicLight);
    scene.add(relicGroup);

    // Player state
    const startPos = gridToWorld(maze.start.x, maze.start.y, cs);
    const playerPos = new THREE.Vector3(startPos.x, 1.6, startPos.z);
    let currentYaw = maze.startYaw;
    let currentPitch = 0;
    let currentSpeed = 0;
    let bobPhase = 0;
    let lastFootstepHalf = 0;
    let wasWalking = false;
    let smoothedCloseness = 0;
    let collectElapsed = 0;

    camera.position.copy(playerPos);
    camera.rotation.set(currentPitch, currentYaw, 0, 'YXZ');

    const triggerCollect = () => {
      if (collectingRef.current) return;
      collectingRef.current = true;
      setCollecting(true);
      setNearRelic(false);
      if (audioRef.current && !mutedRef.current) {
        audioRef.current.playCollectSequence();
      }
      window.setTimeout(() => {
        onCollect();
      }, 2500);
    };
    collectTriggerRef.current = triggerCollect;

    const onKeyDown = (e: KeyboardEvent) => {
      keysRef.current.add(e.code);
      if (e.code === 'KeyE' || e.code === 'Space') {
        const distToGoal = Math.hypot(playerPos.x - goalPos.x, playerPos.z - goalPos.z);
        if (distToGoal < 3.6) triggerCollect();
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      keysRef.current.delete(e.code);
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);

    let activePointerId: number | null = null;
    let lastPointerX = 0;
    let lastPointerY = 0;

    const canvasEl = renderer.domElement;
    const onPointerDown = (e: PointerEvent) => {
      if (!startedRef.current || collectingRef.current) return;
      activePointerId = e.pointerId;
      lastPointerX = e.clientX;
      lastPointerY = e.clientY;
      walkingTouchRef.current = true;
      try {
        canvasEl.setPointerCapture(e.pointerId);
      } catch {
        // ignore
      }
    };
    const onPointerMove = (e: PointerEvent) => {
      if (activePointerId !== e.pointerId || !startedRef.current || collectingRef.current) return;
      const dx = e.clientX - lastPointerX;
      const dy = e.clientY - lastPointerY;
      lastPointerX = e.clientX;
      lastPointerY = e.clientY;
      const sensitivity = e.pointerType === 'mouse' ? 0.0045 : 0.0028;
      dragYawOffsetRef.current -= dx * sensitivity;
      dragPitchOffsetRef.current = THREE.MathUtils.clamp(
        dragPitchOffsetRef.current - dy * sensitivity * 0.65,
        -0.45,
        0.45
      );
    };
    const onPointerUpOrCancel = (e: PointerEvent) => {
      if (activePointerId === e.pointerId) {
        activePointerId = null;
        walkingTouchRef.current = false;
      }
    };

    canvasEl.addEventListener('pointerdown', onPointerDown);
    canvasEl.addEventListener('pointermove', onPointerMove);
    canvasEl.addEventListener('pointerup', onPointerUpOrCancel);
    canvasEl.addEventListener('pointercancel', onPointerUpOrCancel);

    const onResize = () => {
      if (!container) return;
      const w = container.clientWidth;
      const h = Math.max(1, container.clientHeight);
      const nextAspect = w / h;
      camera.aspect = nextAspect;
      camera.fov = computeFov(nextAspect);
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };
    window.addEventListener('resize', onResize);

    // Art-directed color ramps: Bright 90s Pastel (Screenshot 1) -> Murky Abandoned Dark (Screenshot 2) -> Abyss
    const colorPastelFog = new THREE.Color('#cfc797');
    const colorSepiaFog = new THREE.Color('#272213');
    const colorVoidFog = new THREE.Color('#040302');
    const colorTmp = new THREE.Color();

    const colorBrightTube = new THREE.Color('#ffffff');
    const colorMurkyTube = new THREE.Color('#b5a15a');
    const colorDyingTube = new THREE.Color('#6b3b1e');
    const colorDeadPanel = new THREE.Color('#14130f');
    const colorPanelTmp = new THREE.Color();
    const forwardVec = new THREE.Vector3();
    const toWatcherVec = new THREE.Vector3();

    let animId = 0;
    let prevTime = performance.now();
    let uiSyncAccum = 0;
    let smoothedRightWay = 1;
    let lastCellDist = maze.maxDist;
    let wrongTurnPenalty = 0;

    const animate = (now: number) => {
      animId = window.requestAnimationFrame(animate);
      const dt = Math.min(0.05, (now - prevTime) / 1000);
      prevTime = now;
      const t = now * 0.001;

      if (startedRef.current && !collectingRef.current) {
        if (keysRef.current.has('ArrowLeft') || keysRef.current.has('KeyA')) {
          dragYawOffsetRef.current += 2.0 * dt;
        }
        if (keysRef.current.has('ArrowRight') || keysRef.current.has('KeyD')) {
          dragYawOffsetRef.current -= 2.0 * dt;
        }

        if (gyroRawYawRef.current !== null) {
          if (gyroBaseYawRef.current === null || recenterRequestRef.current) {
            gyroBaseYawRef.current = gyroRawYawRef.current;
            dragYawOffsetRef.current = currentYaw - maze.startYaw;
            recenterRequestRef.current = false;
          }
          const deltaGyroYaw = gyroRawYawRef.current - gyroBaseYawRef.current;
          const targetYaw = maze.startYaw + deltaGyroYaw + dragYawOffsetRef.current;
          const angleDiff = Math.atan2(Math.sin(targetYaw - currentYaw), Math.cos(targetYaw - currentYaw));
          currentYaw += angleDiff * Math.min(1, dt * 14);

          const targetPitch = THREE.MathUtils.clamp(gyroRawPitchRef.current + dragPitchOffsetRef.current, -0.52, 0.52);
          currentPitch += (targetPitch - currentPitch) * Math.min(1, dt * 10);
        } else {
          const targetYaw = maze.startYaw + dragYawOffsetRef.current;
          const angleDiff = Math.atan2(Math.sin(targetYaw - currentYaw), Math.cos(targetYaw - currentYaw));
          currentYaw += angleDiff * Math.min(1, dt * 16);
          currentPitch += (dragPitchOffsetRef.current - currentPitch) * Math.min(1, dt * 12);
        }

        let moveDir = 0;
        if (walkingTouchRef.current || keysRef.current.has('KeyW') || keysRef.current.has('ArrowUp')) {
          moveDir += 1;
        }
        if (keysRef.current.has('KeyS') || keysRef.current.has('ArrowDown')) {
          moveDir -= 0.7;
        }

        const maxSpeed = 3.5 - smoothedCloseness * 0.5;
        const targetSpeed = moveDir * maxSpeed;
        currentSpeed += (targetSpeed - currentSpeed) * Math.min(1, dt * 9);

        const isWalkingNow = Math.abs(currentSpeed) > 0.25;
        if (isWalkingNow && !wasWalking) {
          // Immediate tactile footstep when you begin walking
          if (audioRef.current && !mutedRef.current) {
            audioRef.current.playFootstep(smoothedCloseness);
          }
        }
        wasWalking = isWalkingNow;

        if (Math.abs(currentSpeed) > 0.02) {
          const moveX = -Math.sin(currentYaw) * currentSpeed * dt;
          const moveZ = -Math.cos(currentYaw) * currentSpeed * dt;
          const resolved = resolveCircleMazeCollision(maze, playerPos.x + moveX, playerPos.z + moveZ, 0.52);
          playerPos.x = resolved.x;
          playerPos.z = resolved.z;

          bobPhase += Math.abs(currentSpeed) * dt * 2.45;
          const stepHalf = Math.floor(bobPhase / Math.PI);
          if (stepHalf !== lastFootstepHalf) {
            lastFootstepHalf = stepHalf;
            if (audioRef.current && !mutedRef.current) {
              audioRef.current.playFootstep(smoothedCloseness);
            }
          }
        }
      } else if (collectingRef.current) {
        collectElapsed += dt;
        const pull = Math.min(1, collectElapsed / 1.4);
        relicGroup.position.lerp(
          new THREE.Vector3(
            playerPos.x - Math.sin(currentYaw) * 0.85,
            playerPos.y - 0.1,
            playerPos.z - Math.cos(currentYaw) * 0.85
          ),
          dt * 4.5
        );
        relicLight.intensity = Math.max(0, 6 * (1 - pull * 1.1));
        hemiLight.intensity = Math.max(0, hemiLight.intensity * (1 - dt * 4));
        flashlight.intensity = Math.max(0, flashlight.intensity * (1 - dt * 5));
        renderer.toneMappingExposure = Math.max(0.05, 1.15 * (1 - pull));
      }

      const bobY = Math.sin(bobPhase) * 0.052 * Math.min(1, Math.abs(currentSpeed) / 2.5);
      camera.position.set(playerPos.x, 1.6 + bobY, playerPos.z);
      camera.rotation.set(currentPitch, currentYaw, 0, 'YXZ');

      // 3. Smooth progression: Bright 90s Pastel (c=0..0.3) -> Creepy Murky Office (c=0.55) -> Deep Black Dread (c=1)
      const rawCloseness = sampleCloseness(maze, playerPos.x, playerPos.z);
      smoothedCloseness += (rawCloseness - smoothedCloseness) * Math.min(1, dt * 2.4);
      const c = smoothedCloseness;

      // Delay darkening slightly so the starting area stays unmistakably bright 90s pastel!
      const darkT = THREE.MathUtils.clamp((c - 0.12) / 0.88, 0, 1);
      if (darkT < 0.55) {
        colorTmp.copy(colorPastelFog).lerp(colorSepiaFog, darkT / 0.55);
      } else {
        colorTmp.copy(colorSepiaFog).lerp(colorVoidFog, (darkT - 0.55) / 0.45);
      }
      fog.color.copy(colorTmp);
      (scene.background as THREE.Color).copy(colorTmp);
      fog.density = 0.02 + Math.pow(darkT, 1.45) * 0.165;

      if (!collectingRef.current) {
        // High flat ambient in the pastel start, collapsing into heavy shadow in the deep half
        hemiLight.intensity = Math.max(0.035, 1.42 * Math.pow(1 - darkT, 2.0));
        const flashFlicker = darkT > 0.72 && Math.sin(t * 27) * Math.sin(t * 11.3) > 0.86 ? 0.3 : 1.0;
        flashlight.intensity = (darkT > 0.22 ? Math.pow((darkT - 0.22) / 0.78, 1.1) * 2.5 : 0.04) * flashFlicker;
        renderer.toneMappingExposure = 1.16 - darkT * 0.24;
      }

      // 4. Update fluorescent ceiling fixtures & bind 6 nearest PointLights
      let globalFlickerAvg = 1;
      for (const fx of fixtures) {
        if (fx.dead) {
          fx.intensity = 0;
          fx.mat.color.copy(colorDeadPanel);
          continue;
        }
        const fxDark = THREE.MathUtils.clamp((fx.closeness - 0.15) / 0.85, 0, 1);
        const flickerChance = fxDark * 0.9;
        const wave = Math.sin(t * (3.2 + fxDark * 15) + fx.phase) * Math.sin(t * 19.3 + fx.phase * 2.1);
        let level = 1.0 - fxDark * 0.76;
        if (fxDark > 0.15 && wave > 1.0 - flickerChance * 0.55) {
          level *= 0.12 + Math.random() * 0.3;
        }
        if (collectingRef.current) level *= Math.max(0, 1 - collectElapsed * 3);
        fx.intensity = Math.max(0, level);

        if (fxDark < 0.55) {
          colorPanelTmp.copy(colorBrightTube).lerp(colorMurkyTube, fxDark / 0.55);
        } else {
          colorPanelTmp.copy(colorMurkyTube).lerp(colorDyingTube, (fxDark - 0.55) / 0.45);
        }
        fx.mat.color.copy(colorDeadPanel).lerp(colorPanelTmp, Math.min(1, fx.intensity * 1.25));
      }

      const scored = fixtures
        .map((fx) => ({
          fx,
          d2: (fx.worldX - playerPos.x) ** 2 + (fx.worldZ - playerPos.z) ** 2
        }))
        .sort((a, b) => a.d2 - b.d2);

      let activeSum = 0;
      let activeCount = 0;
      for (let i = 0; i < LIGHT_POOL_SIZE; i++) {
        const pl = lightPool[i];
        const entry = scored[i];
        if (!entry || entry.fx.dead || entry.fx.intensity <= 0.01) {
          pl.intensity = 0;
          continue;
        }
        const fx = entry.fx;
        const fxDark = THREE.MathUtils.clamp((fx.closeness - 0.15) / 0.85, 0, 1);
        pl.position.set(fx.worldX, wh - 0.24, fx.worldZ);
        pl.intensity = fx.intensity * (4.4 - fxDark * 3.1);
        pl.distance = 15.5 - fxDark * 5.5;
        if (fxDark < 0.55) {
          pl.color.copy(colorBrightTube).lerp(colorMurkyTube, fxDark / 0.55);
        } else {
          pl.color.copy(colorMurkyTube).lerp(colorDyingTube, (fxDark - 0.55) / 0.45);
        }
        activeSum += fx.intensity;
        activeCount++;
      }
      globalFlickerAvg = activeCount > 0 ? activeSum / activeCount : 0.2;

      // 5. Animate Void Relic
      relicCore.rotation.y = t * 1.15;
      relicCore.rotation.x = Math.sin(t * 0.8) * 0.35;
      ring1.rotation.x = t * 0.9;
      ring1.rotation.y = t * 0.6;
      ring2.rotation.y = -t * 0.75;
      ring2.rotation.z = t * 0.55;
      emberPoints.rotation.y = t * 0.45;
      if (!collectingRef.current) {
        relicGroup.position.y = 1.52 + Math.sin(t * 2.1) * 0.14;
        relicLight.intensity = 4.2 + Math.sin(t * 4.2) * 1.2;
        beamMat.opacity = 0.09 + Math.sin(t * 3.1) * 0.035;
      }

      // 6. Floating dust motes (barely visible in bright pastel start, haunting in dark areas)
      dustPoints.position.y = Math.sin(t * 0.45) * 0.14;
      dustMat.opacity = 0.06 + darkT * 0.48;

      // 7. Shadow Watchers
      camera.getWorldDirection(forwardVec);
      for (const w of watchers) {
        if (w.gone) continue;
        const dist = Math.hypot(w.worldX - playerPos.x, w.worldZ - playerPos.z);
        toWatcherVec.set(w.worldX - playerPos.x, 0, w.worldZ - playerPos.z).normalize();
        const lookingAt = forwardVec.x * toWatcherVec.x + forwardVec.z * toWatcherVec.z;

        if (!w.vanishing && (dist < 7.5 || (dist < 13 && lookingAt > 0.86))) {
          w.vanishing = true;
          if (audioRef.current && !mutedRef.current) {
            audioRef.current.playWatcherSting();
          }
          setGlitchFlash(true);
          window.setTimeout(() => setGlitchFlash(false), 260);
        }

        if (w.vanishing) {
          w.vanishProgress += dt * 1.9;
          w.group.position.y = -w.vanishProgress * 0.8;
          w.group.scale.setScalar(Math.max(0.01, 1 - w.vanishProgress * 0.35));
          w.group.traverse((obj) => {
            if (obj instanceof THREE.Mesh && obj.material instanceof THREE.MeshBasicMaterial) {
              obj.material.opacity = Math.max(0, 0.96 * (1 - w.vanishProgress));
            }
          });
          if (w.vanishProgress >= 1) {
            w.gone = true;
            w.group.visible = false;
          }
        }
      }

      // 8. Hot/Cold Path Check: eerie sounds play ONLY on the right path, cut silent on wrong turns
      const optimal = getOptimalGoalDirection(maze, playerPos.x, playerPos.z);
      if (optimal.cellDist > lastCellDist) {
        wrongTurnPenalty = 1.0;
      } else if (optimal.cellDist < lastCellDist) {
        wrongTurnPenalty = 0;
      }
      lastCellDist = optimal.cellDist;
      wrongTurnPenalty = Math.max(0, wrongTurnPenalty - dt * 0.45);

      const lookX = -Math.sin(currentYaw);
      const lookZ = -Math.cos(currentYaw);
      const facingDot = lookX * optimal.dx + lookZ * optimal.dz;
      let targetRightWay = 0;
      if (facingDot > 0.22) {
        targetRightWay = Math.min(1, (facingDot - 0.15) / 0.72);
      }
      if (wrongTurnPenalty > 0.3 && facingDot < 0.55) {
        targetRightWay = 0;
      }
      const rightWayLerp = targetRightWay < smoothedRightWay ? dt * 6.5 : dt * 3.2;
      smoothedRightWay += (targetRightWay - smoothedRightWay) * Math.min(1, rightWayLerp);

      // 9. Goal proximity check
      if (startedRef.current && !collectingRef.current) {
        const distToGoal = Math.hypot(playerPos.x - goalPos.x, playerPos.z - goalPos.z);
        if (distToGoal < 1.75) {
          triggerCollect();
        } else {
          uiSyncAccum += dt;
          if (uiSyncAccum >= 0.12) {
            uiSyncAccum = 0;
            setClosenessUi(c);
            setOnRightPathUi(smoothedRightWay > 0.35);
            setNearRelic(distToGoal < 3.8);
          }
        }
      }

      // 10. Update Procedural Audio
      if (audioRef.current && startedRef.current && !mutedRef.current && !collectingRef.current) {
        audioRef.current.update(c, globalFlickerAvg, smoothedRightWay, dt);
      }

      renderer.render(scene, camera);
    };

    animId = window.requestAnimationFrame(animate);

    return () => {
      window.cancelAnimationFrame(animId);
      window.removeEventListener('resize', onResize);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      canvasEl.removeEventListener('pointerdown', onPointerDown);
      canvasEl.removeEventListener('pointermove', onPointerMove);
      canvasEl.removeEventListener('pointerup', onPointerUpOrCancel);
      canvasEl.removeEventListener('pointercancel', onPointerUpOrCancel);

      wallGeo.dispose();
      panelGeo.dispose();
      frameGeo.dispose();
      frameMat.dispose();
      floorMat.dispose();
      ceilMat.dispose();
      dustGeo.dispose();
      dustMat.dispose();
      emberGeo.dispose();
      emberMat.dispose();
      relicCoreMat.dispose();
      ringMat1.dispose();
      ringMat2.dispose();
      beamMat.dispose();
      wallGroups.forEach((g) => g.mat.dispose());
      fixtures.forEach((f) => f.mat.dispose());
      propDisposables.forEach((d) => d.dispose());
      textures.dispose();
      renderer.dispose();
      if (canvasEl.parentElement === container) {
        container.removeChild(canvasEl);
      }
    };
  }, [onCollect]);

  useEffect(() => {
    if (!started) return;

    const handleOrientation = (e: DeviceOrientationEvent) => {
      if (e.alpha === null || e.beta === null || e.gamma === null) return;
      const screenAngle =
        typeof window.screen?.orientation?.angle === 'number'
          ? window.screen.orientation.angle
          : ((window as unknown as { orientation?: number }).orientation || 0);

      const { yaw, pitch } = deviceOrientationToYawPitch(e.alpha, e.beta, e.gamma, screenAngle);
      gyroRawYawRef.current = yaw;
      gyroRawPitchRef.current = pitch;
      if (!gyroActive) {
        setGyroActive(true);
        setGyroStatus('active');
      }
    };

    window.addEventListener('deviceorientation', handleOrientation, true);
    const fallbackTimer = window.setTimeout(() => {
      if (gyroRawYawRef.current === null) {
        setGyroStatus('fallback');
      }
    }, 1800);

    return () => {
      window.removeEventListener('deviceorientation', handleOrientation, true);
      window.clearTimeout(fallbackTimer);
    };
  }, [started, gyroActive]);

  useEffect(() => {
    return () => {
      if (audioRef.current) {
        audioRef.current.dispose();
        audioRef.current = null;
      }
    };
  }, []);

  const handleEnterBackrooms = async () => {
    try {
      const DOE = DeviceOrientationEvent as unknown as {
        requestPermission?: () => Promise<'granted' | 'denied'>;
      };
      if (typeof DOE !== 'undefined' && typeof DOE.requestPermission === 'function') {
        const res = await DOE.requestPermission();
        if (res !== 'granted') {
          setGyroStatus('fallback');
        }
      }
    } catch {
      setGyroStatus('fallback');
    }

    if (!audioRef.current) {
      audioRef.current = new BackroomsAudioEngine();
    }
    if (!mutedRef.current) {
      audioRef.current.start();
    }

    setStarted(true);
  };

  const toggleMute = () => {
    setMuted((prev) => {
      const next = !prev;
      if (next && audioRef.current) {
        audioRef.current.dispose();
        audioRef.current = null;
      } else if (!next && startedRef.current) {
        audioRef.current = new BackroomsAudioEngine();
        audioRef.current.start();
      }
      return next;
    });
  };

  const formatTimer = (sec: number) => {
    const m = String(Math.floor(sec / 60)).padStart(2, '0');
    const s = String(sec % 60).padStart(2, '0');
    return `00:${m}:${s}`;
  };

  // Claustrophobic Tunnel Vision (NOT camera zoom!):
  // Starts wide & airy in the bright 90s pastel room, then closes in tightly around the edges near the goal
  const tunnelT = Math.max(0, Math.min(1, (closenessUi - 0.15) / 0.85));
  const innerClearPct = Math.round(64 - Math.pow(tunnelT, 1.15) * 49); // 64% -> 15%
  const midFadePct = Math.round(92 - Math.pow(tunnelT, 1.1) * 54);     // 92% -> 38%
  const outerAlpha = (0.24 + Math.pow(tunnelT, 0.85) * 0.74).toFixed(2); // 0.24 -> 0.98

  return (
    <div
      data-backrooms-exempt="true"
      className="fixed inset-0 z-[200] bg-black select-none overflow-hidden touch-none"
    >
      {/* 3D WebGL Canvas */}
      <div ref={mountRef} className="absolute inset-0 w-full h-full" />

      {/* Progressive Tunnel-Vision Darkness Mask (narrows peripheral vision without zooming camera) */}
      <div
        className="pointer-events-none absolute inset-0 transition-[background] duration-300"
        style={{
          background: `radial-gradient(circle at 50% 50%, rgba(0,0,0,0) ${innerClearPct}%, rgba(4,3,2,${(Number(outerAlpha) * 0.72).toFixed(2)}) ${midFadePct}%, rgba(2,2,1,${outerAlpha}) 100%)`
        }}
      />

      {/* Subtle 90s VHS Scanline Texture */}
      <div
        className="pointer-events-none absolute inset-0 opacity-[0.06]"
        style={{
          backgroundImage: 'repeating-linear-gradient(0deg, rgba(255,255,255,0.22) 0px, rgba(0,0,0,0.65) 1px, transparent 2px, transparent 4px)'
        }}
      />

      {/* Watcher Encounter Glitch Flash */}
      {glitchFlash && (
        <div className="pointer-events-none absolute inset-0 bg-red-950/35 mix-blend-difference animate-pulse" />
      )}

      {/* Found-Footage Minimal HUD */}
      {started && !collecting && (
        <>
          <div className="absolute top-3 left-3 right-3 flex items-center justify-between pointer-events-none">
            <div className="flex items-center gap-2 pointer-events-auto">
              <button
                onClick={onExit}
                className="flex items-center gap-1.5 px-2.5 py-1.5 rounded bg-black/55 hover:bg-black/80 border border-amber-200/20 text-amber-100/75 text-xs font-mono backdrop-blur-sm transition"
                title="Leave the Backrooms"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Wake Up</span>
              </button>
              <button
                onClick={toggleMute}
                className="p-1.5 rounded bg-black/55 hover:bg-black/80 border border-amber-200/20 text-amber-100/75 backdrop-blur-sm transition"
                title={muted ? 'Unmute audio' : 'Mute audio'}
              >
                {muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
              </button>
              {gyroStatus === 'active' && (
                <button
                  onClick={() => {
                    recenterRequestRef.current = true;
                  }}
                  className="flex items-center gap-1 px-2 py-1.5 rounded bg-black/55 hover:bg-black/80 border border-amber-200/20 text-amber-100/75 text-[11px] font-mono backdrop-blur-sm transition"
                  title="Recenter gyroscope heading"
                >
                  <Compass className="w-3.5 h-3.5" />
                  <span>Recenter</span>
                </button>
              )}
            </div>

            <div className="text-right font-mono text-[11px] tracking-widest text-amber-100/70 bg-black/45 px-2.5 py-1 rounded border border-amber-200/15 backdrop-blur-sm">
              <div className="flex items-center justify-end gap-1.5">
                <span className="inline-block w-2 h-2 rounded-full bg-red-500 animate-pulse" />
                <span>REC {formatTimer(elapsedSec)}</span>
              </div>
              <div className="text-[10px] text-amber-200/55">
                {closenessUi > 0.78
                  ? "IT'S RIGHT HERE"
                  : !onRightPathUi
                  ? '...QUIET...'
                  : closenessUi > 0.45
                  ? 'GETTING CLOSER'
                  : 'LEVEL 0'}
              </div>
            </div>
          </div>

          {/* Subtle center reticle */}
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
            <div
              className="w-1.5 h-1.5 rounded-full transition-colors duration-500"
              style={{
                backgroundColor: nearRelic ? 'rgba(255, 130, 70, 0.9)' : 'rgba(255, 244, 210, 0.3)'
              }}
            />
          </div>

          {/* Collect Prompt when near the Relic */}
          {nearRelic && (
            <div className="absolute bottom-20 left-1/2 -translate-x-1/2 z-20">
              <button
                onClick={() => collectTriggerRef.current?.()}
                className="flex items-center gap-2 px-6 py-3 rounded-full bg-gradient-to-r from-red-950/90 via-amber-950/90 to-red-950/90 border border-amber-400/60 text-amber-100 font-mono text-sm tracking-[0.2em] uppercase shadow-[0_0_30px_rgba(255,75,30,0.55)] animate-pulse"
              >
                <Sparkles className="w-4 h-4 text-amber-300" />
                <span>Take It</span>
              </button>
            </div>
          )}

          {/* Subtle Control Hint */}
          {showHint && (
            <div className="pointer-events-none absolute bottom-6 left-1/2 -translate-x-1/2 w-[90%] max-w-sm text-center px-4 py-2 rounded-lg bg-black/65 border border-amber-200/20 text-amber-100/80 font-mono text-xs backdrop-blur-sm">
              {gyroStatus === 'active'
                ? 'Touch & hold screen to walk · Turn your phone to look around'
                : 'Touch & hold screen to walk · Move phone (gyro) or drag / WASD to turn'}
            </div>
          )}
        </>
      )}

      {/* Entry Screen */}
      {!started && (
        <div className="absolute inset-0 z-30 flex flex-col items-center justify-center p-6 bg-black/80 backdrop-blur-sm text-center">
          <div className="max-w-md w-full rounded-xl border border-amber-500/30 bg-[#12100a]/95 p-6 shadow-[0_0_60px_rgba(180,150,70,0.18)]">
            <p className="font-mono text-[11px] uppercase tracking-[0.35em] text-amber-400/75 mb-2">
              // No-Clip Detected — Level 0
            </p>
            <h1 className="font-mono text-2xl sm:text-3xl font-bold tracking-wider text-amber-100 mb-3">
              It&apos;s Dark in Here
            </h1>
            <p className="text-xs sm:text-sm text-amber-100/70 leading-relaxed mb-4">
              The hum of fluorescent ceiling lights stretches into rooms that shouldn&apos;t exist.
              Find what is waiting in the dark at the end of the halls.
            </p>

            {/* Headphones / Volume Up Callout */}
            <div className="flex items-center gap-2.5 text-left rounded-lg bg-amber-500/15 border border-amber-400/45 px-3 py-2.5 mb-4">
              <Headphones className="w-5 h-5 text-amber-300 flex-shrink-0 animate-pulse" />
              <div className="font-mono text-[11px] leading-snug text-amber-100/90">
                <strong className="text-amber-200 uppercase tracking-wider">Turn your volume up or use headphones.</strong>{' '}
                Listen closely — eerie sounds guide you the right way. If it goes quiet, you made a wrong turn.
              </div>
            </div>

            <div className="text-left font-mono text-[11px] text-amber-200/70 bg-black/45 border border-amber-400/15 rounded-lg p-3 mb-5 space-y-1.5">
              <div>• <strong className="text-amber-200">Walk:</strong> Touch &amp; hold anywhere on screen (or <span className="text-amber-300">W / ↑</span>)</div>
              <div>• <strong className="text-amber-200">Turn:</strong> Move your phone with the gyroscope (or drag / <span className="text-amber-300">A D</span>)</div>
              <div>• <strong className="text-amber-200">Goal:</strong> Follow the eerie sounds into the dark and collect the relic</div>
            </div>

            <div className="flex flex-col gap-2.5">
              <button
                onClick={handleEnterBackrooms}
                className="w-full py-3 px-4 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/60 text-amber-100 font-mono text-sm font-semibold tracking-widest uppercase transition shadow-[0_0_25px_rgba(245,180,60,0.22)]"
              >
                Step Into The Hallway
              </button>
              <button
                onClick={onExit}
                className="w-full py-2 px-4 rounded-lg text-amber-200/50 hover:text-amber-200/80 font-mono text-xs transition"
              >
                Go Back
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Dramatic Relic Collection Blackout */}
      {collecting && (
        <div
          className="absolute inset-0 z-40 flex flex-col items-center justify-center bg-black transition-opacity duration-1000"
          style={{ animation: 'fadeInBlack 1.3s ease-in forwards' }}
        >
          <p className="font-mono text-2xl sm:text-4xl font-bold tracking-[0.28em] text-amber-100/90 uppercase animate-pulse px-4 text-center">
            It&apos;s Dark in Here
          </p>
          <p className="font-mono text-xs tracking-[0.3em] text-red-400/70 mt-3 uppercase">
            returning...
          </p>
        </div>
      )}
    </div>
  );
};

export default BackroomsMode;
