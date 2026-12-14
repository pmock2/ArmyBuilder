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
  wallClean: THREE.CanvasTexture;
  wallDecay: THREE.CanvasTexture;
  wallMemories: THREE.CanvasTexture[];
  wallBump: THREE.CanvasTexture;
  carpet: THREE.CanvasTexture;
  carpetBump: THREE.CanvasTexture;
  ceiling: THREE.CanvasTexture;
  dispose: () => void;
}

function drawHandwrittenLine(
  ctx: CanvasRenderingContext2D,
  text: string,
  centerX: number,
  y: number,
  fontSize: number,
  color: string,
  dripColor?: string
) {
  ctx.font = `700 ${fontSize}px "Segoe Print", "Bradley Hand", "Comic Sans MS", "Courier New", cursive`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';

  // Measure total width with jitter
  const chars = Array.from(text);
  const widths = chars.map((ch) => ctx.measureText(ch).width * 0.96);
  const totalW = widths.reduce((a, b) => a + b, 0);
  let cursorX = centerX - totalW / 2;

  chars.forEach((ch, idx) => {
    const jitterY = (Math.random() - 0.5) * 6;
    const tilt = (Math.random() - 0.5) * 0.14;
    ctx.save();
    ctx.translate(cursorX + widths[idx] / 2, y + jitterY);
    ctx.rotate(tilt);

    // Faint double-stroke smudge so it looks frantically hand-scrawled
    ctx.fillStyle = color;
    ctx.globalAlpha = 0.86;
    ctx.fillText(ch, -widths[idx] / 2, 0);
    ctx.globalAlpha = 0.35;
    ctx.fillText(ch, -widths[idx] / 2 + 1.4, 1.2);

    // Occasional ink/grime drip down from letters
    if (dripColor && ch.trim() && Math.random() < 0.28) {
      const dripLen = 14 + Math.random() * 44;
      ctx.fillStyle = dripColor;
      ctx.globalAlpha = 0.45;
      ctx.fillRect(0, fontSize * 0.25, 1.8, dripLen);
    }
    ctx.restore();
    cursorX += widths[idx];
  });
}

function createBackroomsTextures(maxAnisotropy: number, memories: BackroomsWallMemory[]): TexturePack {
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

  // Helper to paint classic Level 0 mono-yellow vertical arrow/damask wallpaper
  const paintWallpaper = (
    ctx: CanvasRenderingContext2D,
    decayLevel: number,
    memory?: BackroomsWallMemory
  ) => {
    const W = 512;
    const H = 512;

    // Base sickly yellow-ochre (darkens with decay)
    const baseColor = decayLevel === 0 ? '#c8b672' : '#857444';
    ctx.fillStyle = baseColor;
    ctx.fillRect(0, 0, W, H);

    // Subtle vertical wallpaper stripe bands
    for (let x = 0; x < W; x += 32) {
      ctx.fillStyle = x % 64 === 0
        ? (decayLevel === 0 ? 'rgba(145, 126, 62, 0.22)' : 'rgba(42, 34, 16, 0.32)')
        : (decayLevel === 0 ? 'rgba(235, 222, 160, 0.14)' : 'rgba(130, 114, 68, 0.12)');
      ctx.fillRect(x, 0, 16, H);
    }

    // Classic Backrooms chevron / vertical dotted-arrow pattern
    ctx.strokeStyle = decayLevel === 0 ? 'rgba(116, 98, 46, 0.32)' : 'rgba(34, 26, 12, 0.42)';
    ctx.lineWidth = 2;
    for (let x = 16; x < W; x += 64) {
      for (let y = 16; y < H - 48; y += 48) {
        ctx.beginPath();
        ctx.moveTo(x - 9, y + 10);
        ctx.lineTo(x, y - 4);
        ctx.lineTo(x + 9, y + 10);
        ctx.stroke();

        ctx.beginPath();
        ctx.moveTo(x, y - 4);
        ctx.lineTo(x, y + 22);
        ctx.stroke();
      }
    }

    // Paper grain noise
    for (let i = 0; i < 4200; i++) {
      const nx = Math.random() * W;
      const ny = Math.random() * H;
      const alpha = 0.04 + Math.random() * 0.06;
      ctx.fillStyle = Math.random() > 0.5 ? `rgba(40,32,12,${alpha})` : `rgba(255,245,205,${alpha * 0.7})`;
      ctx.fillRect(nx, ny, 2, 2);
    }

    // Wallpaper vertical seam
    ctx.fillStyle = 'rgba(45, 35, 16, 0.26)';
    ctx.fillRect(255, 0, 2, H);

    // Ceiling grime gradient at top
    const topGrad = ctx.createLinearGradient(0, 0, 0, 95);
    topGrad.addColorStop(0, decayLevel === 0 ? 'rgba(38, 30, 14, 0.42)' : 'rgba(12, 9, 6, 0.82)');
    topGrad.addColorStop(1, 'rgba(38, 30, 14, 0)');
    ctx.fillStyle = topGrad;
    ctx.fillRect(0, 0, W, 95);

    // Damp floor stain wicking up from baseboard
    const botGrad = ctx.createLinearGradient(0, H - 150, 0, H - 36);
    botGrad.addColorStop(0, 'rgba(34, 24, 10, 0)');
    botGrad.addColorStop(1, decayLevel === 0 ? 'rgba(46, 34, 14, 0.52)' : 'rgba(14, 10, 6, 0.88)');
    ctx.fillStyle = botGrad;
    ctx.fillRect(0, H - 150, W, 114);

    // Mold blotches & water drips on decaying walls
    if (decayLevel > 0) {
      for (let i = 0; i < 20; i++) {
        const bx = Math.random() * W;
        const by = Math.random() * (H - 40);
        const br = 18 + Math.random() * 58;
        const g = ctx.createRadialGradient(bx, by, 2, bx, by, br);
        g.addColorStop(0, 'rgba(12, 9, 7, 0.58)');
        g.addColorStop(0.6, 'rgba(28, 22, 12, 0.26)');
        g.addColorStop(1, 'rgba(28, 22, 12, 0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(bx, by, br, 0, Math.PI * 2);
        ctx.fill();
      }
      for (let i = 0; i < 14; i++) {
        const dx = Math.random() * W;
        const len = 55 + Math.random() * 210;
        ctx.fillStyle = 'rgba(14, 10, 7, 0.38)';
        ctx.fillRect(dx, 0, 2 + Math.random() * 3, len);
      }
    }

    // Eerie personalized handwritten memory scrawled across the wall
    if (memory) {
      ctx.save();
      const baseTilt = (Math.random() - 0.5) * 0.12;
      ctx.translate(W * 0.5, H * 0.46);
      ctx.rotate(baseTilt);
      ctx.translate(-W * 0.5, -H * 0.46);

      const inkColor =
        memory.style === 'blood'
          ? 'rgba(54, 10, 8, 0.88)'
          : memory.style === 'scratch'
          ? 'rgba(18, 13, 8, 0.82)'
          : 'rgba(16, 14, 11, 0.86)';
      const dripColor =
        memory.style === 'blood' ? 'rgba(48, 8, 6, 0.72)' : 'rgba(18, 14, 9, 0.45)';

      // Subtle smudged halo behind handwriting so it reads clearly even in dim lighting
      const smudge = ctx.createRadialGradient(W * 0.5, H * 0.46, 20, W * 0.5, H * 0.46, 210);
      smudge.addColorStop(0, 'rgba(205, 188, 128, 0.22)');
      smudge.addColorStop(1, 'rgba(205, 188, 128, 0)');
      ctx.fillStyle = smudge;
      ctx.fillRect(20, 120, W - 40, 260);

      const startY = memory.lines.length > 1 ? H * 0.40 : H * 0.46;
      memory.lines.forEach((line, idx) => {
        const size = line.length > 18 ? 27 : line.length > 13 ? 32 : 36;
        drawHandwrittenLine(ctx, line, W * 0.5, startY + idx * 54, size, inkColor, dripColor);
      });

      if (memory.subtext) {
        drawHandwrittenLine(
          ctx,
          memory.subtext,
          W * 0.5 + 12,
          startY + memory.lines.length * 54 + 10,
          20,
          inkColor
        );
      }

      // Frantic claw/tally scratches near the corner of the writing
      ctx.strokeStyle = inkColor;
      ctx.globalAlpha = 0.45;
      ctx.lineWidth = 2;
      for (let s = 0; s < 5; s++) {
        ctx.beginPath();
        ctx.moveTo(64 + s * 11, 145 + (s % 2) * 8);
        ctx.lineTo(58 + s * 11, 192 + (s % 2) * 6);
        ctx.stroke();
      }
      ctx.restore();
    }

    // Wooden baseboard trim at bottom
    ctx.fillStyle = decayLevel === 0 ? '#5c492c' : '#261d12';
    ctx.fillRect(0, H - 36, W, 36);
    ctx.fillStyle = decayLevel === 0 ? '#786039' : '#382a1a';
    ctx.fillRect(0, H - 36, W, 5);
    ctx.fillStyle = 'rgba(0,0,0,0.5)';
    ctx.fillRect(0, H - 40, W, 4);
  };

  const cWallClean = makeCanvas();
  paintWallpaper(cWallClean.getContext('2d')!, 0);

  const cWallDecay = makeCanvas();
  paintWallpaper(cWallDecay.getContext('2d')!, 1);

  const wallMemories = memories.map((mem, idx) => {
    const c = makeCanvas();
    // Mix clean & slightly decayed wallpaper so early-corridor memories blend naturally too
    paintWallpaper(c.getContext('2d')!, idx % 2 === 0 ? 0 : 1, mem);
    return prep(c, 1, 1, true);
  });

  // Wall bump map
  const cWallBump = makeCanvas();
  const wbCtx = cWallBump.getContext('2d')!;
  wbCtx.fillStyle = '#808080';
  wbCtx.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 6500; i++) {
    const v = 100 + Math.floor(Math.random() * 55);
    wbCtx.fillStyle = `rgb(${v},${v},${v})`;
    wbCtx.fillRect(Math.random() * 512, Math.random() * 512, 2, 3);
  }
  wbCtx.fillStyle = '#303030';
  wbCtx.fillRect(255, 0, 2, 512);
  wbCtx.fillStyle = '#d0d0d0';
  wbCtx.fillRect(0, 476, 512, 36);

  // Damp office carpet texture
  const cCarpet = makeCanvas();
  const cpCtx = cCarpet.getContext('2d')!;
  cpCtx.fillStyle = '#8b794a';
  cpCtx.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 16000; i++) {
    const x = Math.random() * 512;
    const y = Math.random() * 512;
    const r = Math.random();
    cpCtx.fillStyle = r < 0.35
      ? 'rgba(56, 46, 22, 0.35)'
      : r < 0.7
      ? 'rgba(166, 146, 90, 0.25)'
      : 'rgba(110, 94, 52, 0.3)';
    cpCtx.fillRect(x, y, 2, 2);
  }
  // Damp stains on carpet
  for (let i = 0; i < 14; i++) {
    const x = Math.random() * 512;
    const y = Math.random() * 512;
    const rad = 28 + Math.random() * 75;
    const g = cpCtx.createRadialGradient(x, y, 4, x, y, rad);
    g.addColorStop(0, 'rgba(38, 30, 14, 0.42)');
    g.addColorStop(1, 'rgba(38, 30, 14, 0)');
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
    const v = 70 + Math.floor(Math.random() * 115);
    cbCtx.fillStyle = `rgb(${v},${v},${v})`;
    cbCtx.fillRect(Math.random() * 512, Math.random() * 512, 2, 2);
  }

  // Acoustic drop-ceiling tile texture
  const cCeil = makeCanvas();
  const ceCtx = cCeil.getContext('2d')!;
  ceCtx.fillStyle = '#a89f7f';
  ceCtx.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 9000; i++) {
    const v = Math.random() > 0.6 ? 'rgba(42, 38, 26, 0.25)' : 'rgba(220, 214, 185, 0.16)';
    ceCtx.fillStyle = v;
    ceCtx.fillRect(Math.random() * 512, Math.random() * 512, 2, 2);
  }
  // Water stain ring on one tile
  const wr = ceCtx.createRadialGradient(145, 360, 14, 145, 360, 72);
  wr.addColorStop(0, 'rgba(92, 74, 42, 0.22)');
  wr.addColorStop(0.75, 'rgba(72, 56, 30, 0.42)');
  wr.addColorStop(1, 'rgba(72, 56, 30, 0)');
  ceCtx.fillStyle = wr;
  ceCtx.beginPath();
  ceCtx.arc(145, 360, 72, 0, Math.PI * 2);
  ceCtx.fill();

  // Metal T-bar acoustic tile grid (2x2 tiles per cell)
  ceCtx.strokeStyle = '#5e5846';
  ceCtx.lineWidth = 8;
  ceCtx.strokeRect(4, 4, 504, 504);
  ceCtx.beginPath();
  ceCtx.moveTo(256, 0);
  ceCtx.lineTo(256, 512);
  ceCtx.moveTo(0, 256);
  ceCtx.lineTo(512, 256);
  ceCtx.stroke();

  const wallClean = prep(cWallClean, 1, 1, true);
  const wallDecay = prep(cWallDecay, 1, 1, true);
  const wallBump = prep(cWallBump, 1, 1, false);
  const carpet = prep(cCarpet, 1, 1, true);
  const carpetBump = prep(cCarpetBump, 1, 1, false);
  const ceiling = prep(cCeil, 1, 1, true);

  return {
    wallClean,
    wallDecay,
    wallMemories,
    wallBump,
    carpet,
    carpetBump,
    ceiling,
    dispose: () => {
      wallClean.dispose();
      wallDecay.dispose();
      wallMemories.forEach((t) => t.dispose());
      wallBump.dispose();
      carpet.dispose();
      carpetBump.dispose();
      ceiling.dispose();
    }
  };
}

/**
 * Extracts yaw & pitch from DeviceOrientationEvent (alpha, beta, gamma) using quaternion math
 * so portrait/landscape phone orientation works smoothly without gimbal flips.
 */
const _zee = new THREE.Vector3(0, 0, 1);
const _euler = new THREE.Euler();
const _q0 = new THREE.Quaternion();
const _q1 = new THREE.Quaternion(-Math.sqrt(0.5), 0, 0, Math.sqrt(0.5)); // -PI/2 around X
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

  // Shared live refs for controls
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

  // Fade out control hint after player begins exploring
  useEffect(() => {
    if (!started) return;
    const t = window.setTimeout(() => setShowHint(false), 7000);
    const interval = window.setInterval(() => setElapsedSec((s) => s + 1), 1000);
    return () => {
      window.clearTimeout(t);
      window.clearInterval(interval);
    };
  }, [started]);

  // Prevent page scroll/bounce while inside the 3D Backrooms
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

  // Main Three.js scene + game loop
  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const maze: BackroomsMaze = generateBackroomsMaze(11, 11);
    const cs = maze.cellSize;
    const wh = maze.wallHeight;

    // Renderer
    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance'
    });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(container.clientWidth, container.clientHeight);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const fogColor = new THREE.Color('#9a8f63');
    scene.background = fogColor.clone();
    const fog = new THREE.FogExp2(fogColor.getHex(), 0.048);
    scene.fog = fog;

    const initAspect = container.clientWidth / Math.max(1, container.clientHeight);
    const computeFov = (aspect: number) => (aspect < 1 ? 94 : 86);

    const camera = new THREE.PerspectiveCamera(
      computeFov(initAspect),
      initAspect,
      0.1,
      55
    );
    camera.rotation.order = 'YXZ';

    const wallMemories = collectBackroomsMemories(8);
    const textures = createBackroomsTextures(renderer.capabilities.getMaxAnisotropy(), wallMemories);
    const floorTileCountX = maze.width;
    const floorTileCountZ = maze.height;
    textures.carpet.repeat.set(floorTileCountX * 1.5, floorTileCountZ * 1.5);
    textures.carpetBump.repeat.set(floorTileCountX * 1.5, floorTileCountZ * 1.5);
    textures.ceiling.repeat.set(floorTileCountX, floorTileCountZ);

    // Ambient + Hemisphere lighting (dynamically dimmed as closeness increases)
    const hemiLight = new THREE.HemisphereLight('#fff2c2', '#4d4126', 0.72);
    scene.add(hemiLight);

    // Handheld dim flashlight attached to camera (emerges as overhead lights fail deeper in the maze)
    const flashlight = new THREE.SpotLight('#ffe7b0', 0.35, 22, Math.PI / 4.2, 0.72, 1.55);
    flashlight.position.set(0, 0, 0);
    flashlight.target.position.set(0, -0.15, -4);
    camera.add(flashlight);
    camera.add(flashlight.target);
    scene.add(camera);

    // Floor & Ceiling planes
    const worldW = maze.width * cs;
    const worldH = maze.height * cs;

    const floorMat = new THREE.MeshStandardMaterial({
      map: textures.carpet,
      bumpMap: textures.carpetBump,
      bumpScale: 0.04,
      roughness: 0.94,
      metalness: 0.0
    });
    const floorMesh = new THREE.Mesh(new THREE.PlaneGeometry(worldW, worldH), floorMat);
    floorMesh.rotation.x = -Math.PI / 2;
    floorMesh.position.set(worldW / 2, 0, worldH / 2);
    scene.add(floorMesh);

    const ceilMat = new THREE.MeshStandardMaterial({
      map: textures.ceiling,
      roughness: 0.92,
      metalness: 0.02
    });
    const ceilMesh = new THREE.Mesh(new THREE.PlaneGeometry(worldW, worldH), ceilMat);
    ceilMesh.rotation.x = Math.PI / 2;
    ceilMesh.position.set(worldW / 2, wh, worldH / 2);
    scene.add(ceilMesh);

    // Maze Walls — bucketed into Clean, Decaying, and Personalized Memory Scrawl instanced meshes
    const cleanWalls: Array<{ x: number; y: number }> = [];
    const decayWalls: Array<{ x: number; y: number }> = [];
    const memoryWallBuckets: Array<Array<{ x: number; y: number }>> = Array.from(
      { length: Math.max(1, textures.wallMemories.length) },
      () => []
    );

    for (let y = 0; y < maze.height; y++) {
      for (let x = 0; x < maze.width; x++) {
        if (maze.grid[y][x] !== 1) continue;
        // Skip completely buried interior walls with no adjacent floor
        const hasAdjFloor =
          (x > 0 && maze.grid[y][x - 1] === 0) ||
          (x < maze.width - 1 && maze.grid[y][x + 1] === 0) ||
          (y > 0 && maze.grid[y - 1][x] === 0) ||
          (y < maze.height - 1 && maze.grid[y + 1][x] === 0);
        if (!hasAdjFloor) continue;

        const memVariant = maze.scrawledWalls.get(`${x},${y}`);
        if (memVariant !== undefined) {
          memoryWallBuckets[memVariant % memoryWallBuckets.length].push({ x, y });
          continue;
        }
        // Determine closeness from nearest adjacent floor cell
        let maxC = 0;
        for (const [dx, dy] of [[0, -1], [1, 0], [0, 1], [-1, 0]]) {
          const nx = x + dx;
          const ny = y + dy;
          if (nx >= 0 && nx < maze.width && ny >= 0 && ny < maze.height && maze.distToGoal[ny][nx] >= 0) {
            const c = 1 - maze.distToGoal[ny][nx] / maze.maxDist;
            if (c > maxC) maxC = c;
          }
        }
        if (maxC >= 0.45) decayWalls.push({ x, y });
        else cleanWalls.push({ x, y });
      }
    }

    const wallGeo = new THREE.BoxGeometry(cs, wh, cs);
    const dummy = new THREE.Object3D();

    const buildWallInstances = (cells: Array<{ x: number; y: number }>, map: THREE.CanvasTexture, roughness: number) => {
      if (cells.length === 0) return null;
      const mat = new THREE.MeshStandardMaterial({
        map,
        bumpMap: textures.wallBump,
        bumpScale: 0.03,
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
      buildWallInstances(cleanWalls, textures.wallClean, 0.85),
      buildWallInstances(decayWalls, textures.wallDecay, 0.92),
      ...memoryWallBuckets.map((cells, idx) =>
        buildWallInstances(cells, textures.wallMemories[idx % textures.wallMemories.length], 0.9)
      )
    ].filter(Boolean) as Array<{ mesh: THREE.InstancedMesh; mat: THREE.MeshStandardMaterial }>;

    // Overhead Fluorescent Light Panels
    const panelGeo = new THREE.BoxGeometry(1.5, 0.06, 0.72);
    const frameGeo = new THREE.BoxGeometry(1.62, 0.04, 0.84);
    const frameMat = new THREE.MeshStandardMaterial({ color: '#3b372c', roughness: 0.7 });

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
      dummy.position.set(pos.x, wh - 0.02, pos.z);
      dummy.rotation.set(0, (lc.x + lc.y) % 2 === 0 ? 0 : Math.PI / 2, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      frameInstances.setMatrixAt(idx, dummy.matrix);

      const panelMat = new THREE.MeshBasicMaterial({
        color: lc.dead ? '#171612' : '#fff8dc'
      });
      const panelMesh = new THREE.Mesh(panelGeo, panelMat);
      panelMesh.position.set(pos.x, wh - 0.035, pos.z);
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

    // Pooled PointLights dynamically attached to the 6 nearest overhead fixtures for buttery mobile FPS
    const LIGHT_POOL_SIZE = 6;
    const lightPool: THREE.PointLight[] = [];
    for (let i = 0; i < LIGHT_POOL_SIZE; i++) {
      const pl = new THREE.PointLight('#fff3c4', 0, 12.5, 1.75);
      pl.position.set(0, wh - 0.25, 0);
      scene.add(pl);
      lightPool.push(pl);
    }

    // Floating dust / ash motes throughout the maze
    const dustCount = 420;
    const dustPositions = new Float32Array(dustCount * 3);
    for (let i = 0; i < dustCount; i++) {
      dustPositions[i * 3] = Math.random() * worldW;
      dustPositions[i * 3 + 1] = 0.2 + Math.random() * (wh - 0.4);
      dustPositions[i * 3 + 2] = Math.random() * worldH;
    }
    const dustGeo = new THREE.BufferGeometry();
    dustGeo.setAttribute('position', new THREE.BufferAttribute(dustPositions, 3));
    const dustMat = new THREE.PointsMaterial({
      color: '#e5d8a8',
      size: 0.045,
      transparent: true,
      opacity: 0.42,
      depthWrite: false
    });
    const dustPoints = new THREE.Points(dustGeo, dustMat);
    scene.add(dustPoints);

    // Eerie Shadow Watchers lurking in deeper side corridors (slip away when spotted or approached)
    interface WatcherEntity {
      group: THREE.Group;
      worldX: number;
      worldZ: number;
      vanishing: boolean;
      vanishProgress: number;
      gone: boolean;
    }
    const watchers: WatcherEntity[] = [];
    const watcherBodyMat = new THREE.MeshBasicMaterial({ color: '#030203', transparent: true, opacity: 0.95 });
    const watcherEyeMat = new THREE.MeshBasicMaterial({ color: '#f5e7c4', transparent: true, opacity: 0.9 });

    for (const spot of maze.watcherSpots) {
      const wp = gridToWorld(spot.x, spot.y, cs);
      const lp = gridToWorld(spot.lookX, spot.lookY, cs);
      const group = new THREE.Group();
      group.position.set(wp.x, 0, wp.z);
      group.lookAt(lp.x, 0, lp.z);

      // Tall spindly silhouette
      const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.24, 2.35, 8), watcherBodyMat.clone());
      torso.position.y = 1.18;
      group.add(torso);

      const head = new THREE.Mesh(new THREE.SphereGeometry(0.19, 10, 10), watcherBodyMat.clone());
      head.scale.set(0.85, 1.25, 0.85);
      head.position.y = 2.48;
      group.add(head);

      // Two faint pale pinpoint eyes
      const eyeGeo = new THREE.SphereGeometry(0.022, 6, 6);
      const leftEye = new THREE.Mesh(eyeGeo, watcherEyeMat.clone());
      leftEye.position.set(-0.06, 2.51, 0.14);
      const rightEye = new THREE.Mesh(eyeGeo, watcherEyeMat.clone());
      rightEye.position.set(0.06, 2.51, 0.14);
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
    relicGroup.position.set(goalPos.x, 1.55, goalPos.z);

    const relicCoreMat = new THREE.MeshStandardMaterial({
      color: '#16090c',
      emissive: '#ff421c',
      emissiveIntensity: 1.55,
      roughness: 0.18,
      metalness: 0.85
    });
    const relicCore = new THREE.Mesh(new THREE.OctahedronGeometry(0.36, 0), relicCoreMat);
    relicGroup.add(relicCore);

    const ringMat1 = new THREE.MeshBasicMaterial({ color: '#ffb84d', wireframe: true, transparent: true, opacity: 0.82 });
    const ring1 = new THREE.Mesh(new THREE.TorusGeometry(0.58, 0.022, 8, 28), ringMat1);
    relicGroup.add(ring1);

    const ringMat2 = new THREE.MeshBasicMaterial({ color: '#ff3b24', wireframe: true, transparent: true, opacity: 0.65 });
    const ring2 = new THREE.Mesh(new THREE.TorusGeometry(0.76, 0.018, 8, 32), ringMat2);
    relicGroup.add(ring2);

    // Subtle volumetric-style floor-to-ceiling beacon beam around the relic
    const beamMat = new THREE.MeshBasicMaterial({
      color: '#ff4b26',
      transparent: true,
      opacity: 0.11,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false
    });
    const beamMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.95, wh, 16, 1, true), beamMat);
    beamMesh.position.y = wh / 2 - 1.55;
    relicGroup.add(beamMesh);

    // Relic orbiting ember particles
    const emberCount = 48;
    const emberPos = new Float32Array(emberCount * 3);
    for (let i = 0; i < emberCount; i++) {
      const a = (i / emberCount) * Math.PI * 2;
      const r = 0.45 + Math.random() * 0.7;
      emberPos[i * 3] = Math.cos(a) * r;
      emberPos[i * 3 + 1] = (Math.random() - 0.5) * 1.8;
      emberPos[i * 3 + 2] = Math.sin(a) * r;
    }
    const emberGeo = new THREE.BufferGeometry();
    emberGeo.setAttribute('position', new THREE.BufferAttribute(emberPos, 3));
    const emberMat = new THREE.PointsMaterial({
      color: '#ff944d',
      size: 0.075,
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
    const playerPos = new THREE.Vector3(startPos.x, 1.62, startPos.z);
    let currentYaw = maze.startYaw;
    let currentPitch = 0;
    let currentSpeed = 0;
    let bobPhase = 0;
    let lastFootstepHalf = 0;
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

    // Keyboard & Pointer Controls (touch-and-hold walks; drag turns; WASD/Arrows work on desktop)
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
        // ignore capture errors
      }
    };
    const onPointerMove = (e: PointerEvent) => {
      if (activePointerId !== e.pointerId || !startedRef.current || collectingRef.current) return;
      const dx = e.clientX - lastPointerX;
      const dy = e.clientY - lastPointerY;
      lastPointerX = e.clientX;
      lastPointerY = e.clientY;
      // Allow subtle drag-to-turn on desktop or if user drags deliberately on touch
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

    // Resize handling (updates dynamic FOV for portrait vs landscape)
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

    // Color interpolation scratch objects for progressive darkness & horror
    const colorBrightFog = new THREE.Color('#9e9266');
    const colorMidFog = new THREE.Color('#302819');
    const colorDeepFog = new THREE.Color('#040204');
    const colorTmp = new THREE.Color();

    const colorBrightLight = new THREE.Color('#fff4c8');
    const colorSicklyLight = new THREE.Color('#d8b25a');
    const colorDreadLight = new THREE.Color('#a32a18');
    const colorDeadPanel = new THREE.Color('#13110d');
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
        // 1. Update camera orientation from Gyroscope + Drag/Keyboard offsets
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
          // Smooth shortest-angle interpolation to eliminate micro-jitter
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

        // 2. Movement (touch-and-hold walks forward; W/Up forward, S/Down backward)
        let moveDir = 0;
        if (walkingTouchRef.current || keysRef.current.has('KeyW') || keysRef.current.has('ArrowUp')) {
          moveDir += 1;
        }
        if (keysRef.current.has('KeyS') || keysRef.current.has('ArrowDown')) {
          moveDir -= 0.7;
        }

        // Slightly heavier, tense pace near the end
        const maxSpeed = 3.55 - smoothedCloseness * 0.45;
        const targetSpeed = moveDir * maxSpeed;
        currentSpeed += (targetSpeed - currentSpeed) * Math.min(1, dt * 9);

        if (Math.abs(currentSpeed) > 0.02) {
          const moveX = -Math.sin(currentYaw) * currentSpeed * dt;
          const moveZ = -Math.cos(currentYaw) * currentSpeed * dt;
          const resolved = resolveCircleMazeCollision(maze, playerPos.x + moveX, playerPos.z + moveZ, 0.52);
          playerPos.x = resolved.x;
          playerPos.z = resolved.z;

          bobPhase += Math.abs(currentSpeed) * dt * 2.55;
          const stepHalf = Math.floor(bobPhase / Math.PI);
          if (stepHalf !== lastFootstepHalf) {
            lastFootstepHalf = stepHalf;
            if (audioRef.current && !mutedRef.current) {
              audioRef.current.playFootstep(smoothedCloseness);
            }
          }
        }
      } else if (collectingRef.current) {
        // Dramatic relic collection pull-in & blackout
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
        renderer.toneMappingExposure = Math.max(0.05, 1.05 * (1 - pull));
      }

      const bobY = Math.sin(bobPhase) * 0.055 * Math.min(1, Math.abs(currentSpeed) / 2.5);
      camera.position.set(playerPos.x, 1.62 + bobY, playerPos.z);
      camera.rotation.set(currentPitch, currentYaw, 0, 'YXZ');

      // 3. Sample closeness to Goal (0 = start, 1 = goal) & smoothly escalate dread
      const rawCloseness = sampleCloseness(maze, playerPos.x, playerPos.z);
      smoothedCloseness += (rawCloseness - smoothedCloseness) * Math.min(1, dt * 2.5);
      const c = smoothedCloseness;

      // Progressive fog color & density
      if (c < 0.5) {
        colorTmp.copy(colorBrightFog).lerp(colorMidFog, c * 2);
      } else {
        colorTmp.copy(colorMidFog).lerp(colorDeepFog, (c - 0.5) * 2);
      }
      fog.color.copy(colorTmp);
      (scene.background as THREE.Color).copy(colorTmp);
      fog.density = 0.044 + Math.pow(c, 1.35) * 0.145;

      // Ambient light dies off dramatically near the goal
      if (!collectingRef.current) {
        hemiLight.intensity = Math.max(0.045, 0.72 * Math.pow(1 - c, 1.7));
        // Flashlight fades in as overhead lights die, with subtle nervous sputter when very deep
        const flashFlicker = c > 0.72 && Math.sin(t * 27) * Math.sin(t * 11.3) > 0.86 ? 0.35 : 1.0;
        flashlight.intensity = (0.28 + c * 2.35) * flashFlicker;
        flashlight.color.copy(colorBrightLight).lerp(colorSicklyLight, c * 0.7);
      }

      // 4. Update fluorescent ceiling fixtures (flicker worsens with closeness) & bind 6 nearest PointLights
      let globalFlickerAvg = 1;
      for (const fx of fixtures) {
        if (fx.dead) {
          fx.intensity = 0;
          fx.mat.color.copy(colorDeadPanel);
          continue;
        }
        // Higher closeness = faster, harsher electrical dropout & crimson-amber tint
        const flickerChance = 0.1 + fx.closeness * 0.85;
        const wave = Math.sin(t * (3.5 + fx.closeness * 14) + fx.phase) * Math.sin(t * 19.3 + fx.phase * 2.1);
        let level = 1.0 - fx.closeness * 0.65;
        if (wave > 1.0 - flickerChance * 0.55) {
          level *= 0.18 + Math.random() * 0.35;
        }
        if (collectingRef.current) level *= Math.max(0, 1 - collectElapsed * 3);
        fx.intensity = Math.max(0, level);

        if (fx.closeness < 0.55) {
          colorPanelTmp.copy(colorBrightLight).lerp(colorSicklyLight, fx.closeness / 0.55);
        } else {
          colorPanelTmp.copy(colorSicklyLight).lerp(colorDreadLight, (fx.closeness - 0.55) / 0.45);
        }
        fx.mat.color.copy(colorDeadPanel).lerp(colorPanelTmp, Math.min(1, fx.intensity * 1.15));
      }

      // Sort fixtures by squared distance to player and assign the 6 nearest active ones to lightPool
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
        pl.position.set(fx.worldX, wh - 0.28, fx.worldZ);
        pl.intensity = fx.intensity * (2.6 - fx.closeness * 1.45);
        pl.distance = 12.5 - fx.closeness * 3.5;
        if (fx.closeness < 0.55) {
          pl.color.copy(colorBrightLight).lerp(colorSicklyLight, fx.closeness / 0.55);
        } else {
          pl.color.copy(colorSicklyLight).lerp(colorDreadLight, (fx.closeness - 0.55) / 0.45);
        }
        activeSum += fx.intensity;
        activeCount++;
      }
      globalFlickerAvg = activeCount > 0 ? activeSum / activeCount : 0.2;

      // 5. Animate Void Relic at Goal
      relicCore.rotation.y = t * 1.15;
      relicCore.rotation.x = Math.sin(t * 0.8) * 0.35;
      ring1.rotation.x = t * 0.9;
      ring1.rotation.y = t * 0.6;
      ring2.rotation.y = -t * 0.75;
      ring2.rotation.z = t * 0.55;
      emberPoints.rotation.y = t * 0.45;
      if (!collectingRef.current) {
        relicGroup.position.y = 1.55 + Math.sin(t * 2.1) * 0.14;
        relicLight.intensity = 4.2 + Math.sin(t * 4.2) * 1.2;
        beamMat.opacity = 0.09 + Math.sin(t * 3.1) * 0.035;
      }

      // 6. Animate floating dust motes gently
      dustPoints.position.y = Math.sin(t * 0.45) * 0.14;
      dustMat.opacity = 0.25 + c * 0.42;

      // 7. Shadow Watchers — slip away eerily when spotted or approached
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
              obj.material.opacity = Math.max(0, 0.95 * (1 - w.vanishProgress));
            }
          });
          if (w.vanishProgress >= 1) {
            w.gone = true;
            w.group.visible = false;
          }
        }
      }

      // 8. Hot/Cold Path Check: eerie sounds swell when heading the right way, cut to silence on wrong turns
      const optimal = getOptimalGoalDirection(maze, playerPos.x, playerPos.z);
      if (optimal.cellDist > lastCellDist) {
        // Player just stepped deeper into a wrong branch / away from the goal -> immediate silence!
        wrongTurnPenalty = 1.0;
      } else if (optimal.cellDist < lastCellDist) {
        // Player made real progress along the shortest path -> reward immediately
        wrongTurnPenalty = 0;
      }
      lastCellDist = optimal.cellDist;
      wrongTurnPenalty = Math.max(0, wrongTurnPenalty - dt * 0.45);

      const lookX = -Math.sin(currentYaw);
      const lookZ = -Math.cos(currentYaw);
      const facingDot = lookX * optimal.dx + lookZ * optimal.dz; // +1 facing optimal path, -1 facing opposite
      let targetRightWay = 0;
      if (facingDot > 0.22) {
        targetRightWay = Math.min(1, (facingDot - 0.15) / 0.72);
      }
      if (wrongTurnPenalty > 0.3 && facingDot < 0.55) {
        targetRightWay = 0;
      }
      // Drop fast on wrong turns (abrupt eerie silence), rise smoothly when back on track
      const rightWayLerp = targetRightWay < smoothedRightWay ? dt * 6.5 : dt * 3.2;
      smoothedRightWay += (targetRightWay - smoothedRightWay) * Math.min(1, rightWayLerp);

      // 9. Check Goal proximity for Relic collection
      if (startedRef.current && !collectingRef.current) {
        const distToGoal = Math.hypot(playerPos.x - goalPos.x, playerPos.z - goalPos.z);
        if (distToGoal < 1.75) {
          triggerCollect();
        } else {
          uiSyncAccum += dt;
          if (uiSyncAccum >= 0.14) {
            uiSyncAccum = 0;
            setClosenessUi(c);
            setOnRightPathUi(smoothedRightWay > 0.35);
            setNearRelic(distToGoal < 3.8);
          }
        }
      }

      // 10. Update Procedural Audio (Hot/Cold directional eerie cues)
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
      textures.dispose();
      renderer.dispose();
      if (canvasEl.parentElement === container) {
        container.removeChild(canvasEl);
      }
    };
  }, [onCollect]);

  // Attach DeviceOrientation listener once started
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

  // Clean up audio on unmount
  useEffect(() => {
    return () => {
      if (audioRef.current) {
        audioRef.current.dispose();
        audioRef.current = null;
      }
    };
  }, []);

  const handleEnterBackrooms = async () => {
    // Request iOS 13+ gyroscope permission inside the user tap gesture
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

    // Initialize WebAudio inside the user gesture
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

  // Dynamic vignette darkness & subtle horror pulse as player nears the goal
  const vignetteStrength = 0.42 + closenessUi * 0.54;

  return (
    <div
      data-backrooms-exempt="true"
      className="fixed inset-0 z-[200] bg-black select-none overflow-hidden touch-none"
    >
      {/* 3D WebGL Canvas */}
      <div ref={mountRef} className="absolute inset-0 w-full h-full" />

      {/* Progressive Darkness Vignette & Subtle Scanline/Grain */}
      <div
        className="pointer-events-none absolute inset-0 transition-opacity duration-300"
        style={{
          background: `radial-gradient(circle at 50% 50%, rgba(0,0,0,0) ${Math.max(12, 48 - closenessUi * 34)}%, rgba(0,0,0,${vignetteStrength.toFixed(2)}) 100%)`
        }}
      />
      <div
        className="pointer-events-none absolute inset-0 opacity-[0.07]"
        style={{
          backgroundImage: 'repeating-linear-gradient(0deg, rgba(255,255,255,0.2) 0px, rgba(0,0,0,0.6) 1px, transparent 2px, transparent 4px)'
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

            <div className="text-right font-mono text-[11px] tracking-widest text-amber-100/65 bg-black/45 px-2.5 py-1 rounded border border-amber-200/15 backdrop-blur-sm">
              <div className="flex items-center justify-end gap-1.5">
                <span className="inline-block w-2 h-2 rounded-full bg-red-500 animate-pulse" />
                <span>REC {formatTimer(elapsedSec)}</span>
              </div>
              <div className="text-[10px] text-amber-200/55">
                {closenessUi > 0.78
                  ? "IT'S RIGHT HERE"
                  : !onRightPathUi
                  ? '...DEAD SILENCE...'
                  : closenessUi > 0.45
                  ? 'WHISPERS GROWING LOUDER'
                  : 'FOLLOW THE SOUND'}
              </div>
            </div>
          </div>

          {/* Subtle center reticle */}
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
            <div
              className="w-1.5 h-1.5 rounded-full transition-colors duration-500"
              style={{
                backgroundColor: nearRelic ? 'rgba(255, 130, 70, 0.9)' : 'rgba(255, 244, 210, 0.32)'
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

          {/* Subtle Control Hint (auto-fades) */}
          {showHint && (
            <div className="pointer-events-none absolute bottom-6 left-1/2 -translate-x-1/2 w-[90%] max-w-sm text-center px-4 py-2 rounded-lg bg-black/65 border border-amber-200/20 text-amber-100/80 font-mono text-xs backdrop-blur-sm">
              {gyroStatus === 'active'
                ? 'Touch & hold screen to walk · Turn your phone to look around'
                : 'Touch & hold screen to walk · Move phone (gyro) or drag / WASD to turn'}
            </div>
          )}
        </>
      )}

      {/* Entry Screen (unlocks iOS Gyroscope + WebAudio on tap) */}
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
              The hum of damp fluorescent lights stretches into a maze that shouldn&apos;t exist.
              Find what is waiting in the dark at the end of the corridors.
            </p>

            {/* Headphones / Volume Up Callout */}
            <div className="flex items-center gap-2.5 text-left rounded-lg bg-amber-500/15 border border-amber-400/45 px-3 py-2.5 mb-4">
              <Headphones className="w-5 h-5 text-amber-300 flex-shrink-0 animate-pulse" />
              <div className="font-mono text-[11px] leading-snug text-amber-100/90">
                <strong className="text-amber-200 uppercase tracking-wider">Turn your volume up or use headphones.</strong>{' '}
                Listen closely — eerie sounds guide you the right way. If it goes silent, you made a wrong turn.
              </div>
            </div>

            <div className="text-left font-mono text-[11px] text-amber-200/70 bg-black/45 border border-amber-400/15 rounded-lg p-3 mb-5 space-y-1.5">
              <div>• <strong className="text-amber-200">Walk:</strong> Touch &amp; hold anywhere on screen (or <span className="text-amber-300">W / ↑</span>)</div>
              <div>• <strong className="text-amber-200">Turn:</strong> Move your phone with the gyroscope (or drag / <span className="text-amber-300">A D</span>)</div>
              <div>• <strong className="text-amber-200">Goal:</strong> Follow the whispers into the dark and collect the relic</div>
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
