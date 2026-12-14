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
import { collectBackroomsMemories } from '../utils/backroomsMemories';
import { applyWorldBlendShader, createHighResBackroomsTextures } from '../utils/backroomsGraphics';

interface BackroomsModeProps {
  onCollect: () => void;
  onExit: () => void;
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
  const [breathUi, setBreathUi] = useState(0);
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
    const worldW = maze.width * cs;
    const worldH = maze.height * cs;

    // Renderer with smooth antialiasing, filmic tone mapping, and soft PCF shadows
    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance'
    });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(container.clientWidth, container.clientHeight);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.14;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const fogColor = new THREE.Color('#cfc797');
    scene.background = fogColor.clone();
    const fog = new THREE.FogExp2(fogColor.getHex(), 0.02);
    scene.fog = fog;

    const initAspect = container.clientWidth / Math.max(1, container.clientHeight);
    const computeFov = (aspect: number) => (aspect < 1 ? 94 : 86);

    const camera = new THREE.PerspectiveCamera(
      computeFov(initAspect),
      initAspect,
      0.08,
      60
    );
    camera.rotation.order = 'YXZ';

    const { deadEndMessages, corridorMessages } = collectBackroomsMemories();
    const textures = createHighResBackroomsTextures(
      renderer.capabilities.getMaxAnisotropy(),
      maze,
      deadEndMessages,
      corridorMessages
    );

    textures.carpetBright.repeat.set(maze.width * 1.5, maze.height * 1.5);
    textures.carpetDark.repeat.set(maze.width * 1.5, maze.height * 1.5);
    textures.carpetNormal.repeat.set(maze.width * 1.5, maze.height * 1.5);
    textures.ceilingBright.repeat.set(maze.width, maze.height);
    textures.ceilingDark.repeat.set(maze.width, maze.height);
    textures.ceilingNormal.repeat.set(maze.width, maze.height);

    // Bright soft 90s pastel office ambient + warm carpet bounce fill
    const hemiLight = new THREE.HemisphereLight('#fffdf2', '#a89660', 1.44);
    scene.add(hemiLight);

    // Realistic shadow-casting handheld flashlight (fades in smoothly as overhead lights die out)
    const flashlight = new THREE.SpotLight('#ffebc0', 0.05, 24, Math.PI / 3.9, 0.82, 1.55);
    flashlight.position.set(0.06, -0.08, 0);
    flashlight.target.position.set(0, -0.15, -4);
    flashlight.castShadow = true;
    flashlight.shadow.mapSize.width = 512;
    flashlight.shadow.mapSize.height = 512;
    flashlight.shadow.camera.near = 0.25;
    flashlight.shadow.camera.far = 22;
    flashlight.shadow.bias = -0.0008;
    camera.add(flashlight);
    camera.add(flashlight.target);

    // Subtle soft fill light around the player to mimic realistic bounce light in darkness
    const personalBounce = new THREE.PointLight('#d8c494', 0.12, 4.5, 2.0);
    camera.add(personalBounce);
    scene.add(camera);

    // === CONTINUOUSLY BLENDED FLOOR & CEILING (1024x1024 + Normal Maps + World Shader Blend) ===
    const floorMat = new THREE.MeshStandardMaterial({
      map: textures.carpetBright,
      normalMap: textures.carpetNormal,
      normalScale: new THREE.Vector2(0.45, 0.45),
      roughness: 0.94,
      metalness: 0.0
    });
    applyWorldBlendShader(floorMat, textures.carpetDark, textures.closenessMap, worldW, worldH, wh, false);

    const floorMesh = new THREE.Mesh(new THREE.PlaneGeometry(worldW, worldH), floorMat);
    floorMesh.rotation.x = -Math.PI / 2;
    floorMesh.position.set(worldW / 2, 0, worldH / 2);
    floorMesh.receiveShadow = true;
    scene.add(floorMesh);

    const ceilMat = new THREE.MeshStandardMaterial({
      map: textures.ceilingBright,
      normalMap: textures.ceilingNormal,
      normalScale: new THREE.Vector2(0.55, 0.55),
      roughness: 0.9,
      metalness: 0.04
    });
    applyWorldBlendShader(ceilMat, textures.ceilingDark, textures.closenessMap, worldW, worldH, wh, false);

    const ceilMesh = new THREE.Mesh(new THREE.PlaneGeometry(worldW, worldH), ceilMat);
    ceilMesh.rotation.x = Math.PI / 2;
    ceilMesh.position.set(worldW / 2, wh, worldH / 2);
    scene.add(ceilMesh);

    // === SEAMLESSLY BLENDED MAZE WALLS (ZERO hard pastel->dark seams!) ===
    const standardWalls: Array<{ x: number; y: number }> = [];
    const outletWalls: Array<{ x: number; y: number }> = [];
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
        } else {
          standardWalls.push({ x, y });
        }
      }
    }

    const wallGeo = new THREE.BoxGeometry(cs, wh, cs);
    const dummy = new THREE.Object3D();

    const buildBlendedWallInstances = (
      cells: Array<{ x: number; y: number }>,
      brightMap: THREE.CanvasTexture,
      blendWithDark: boolean
    ) => {
      if (cells.length === 0) return null;
      const mat = new THREE.MeshStandardMaterial({
        map: brightMap,
        normalMap: textures.wallNormal,
        normalScale: new THREE.Vector2(0.42, 0.42),
        roughnessMap: textures.wallRoughness,
        roughness: 0.9,
        metalness: 0.02
      });
      if (blendWithDark) {
        applyWorldBlendShader(mat, textures.wallDark, textures.closenessMap, worldW, worldH, wh, true);
      } else {
        // Subtle world darkening on handwritten walls so writing stays readable while still blending smoothly
        applyWorldBlendShader(mat, brightMap, textures.closenessMap, worldW, worldH, wh, true);
      }

      const mesh = new THREE.InstancedMesh(wallGeo, mat, cells.length);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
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
      buildBlendedWallInstances(standardWalls, textures.wallPastel, true),
      buildBlendedWallInstances(outletWalls, textures.wallPastelOutlet, true),
      ...deadEndBuckets.map((cells, i) =>
        buildBlendedWallInstances(cells, textures.deadEndWalls[i % textures.deadEndWalls.length], false)
      ),
      ...corridorBuckets.map((cells, i) =>
        buildBlendedWallInstances(cells, textures.corridorWalls[i % textures.corridorWalls.length], false)
      )
    ].filter(Boolean) as Array<{ mesh: THREE.InstancedMesh; mat: THREE.MeshStandardMaterial }>;

    // === ARCHITECTURAL SMOOTHING: Rounded Corner Trim & 3D Baseboard Plinths (eliminates jagged corners!) ===
    const trimDisposables: Array<{ dispose: () => void }> = [];
    const cornerPositions: Array<{ x: number; z: number }> = [];
    for (let gy = 0; gy < maze.height - 1; gy++) {
      for (let gx = 0; gx < maze.width - 1; gx++) {
        // Check 2x2 grid neighborhood around corner vertex (gx+1, gy+1)
        const w00 = maze.grid[gy][gx] === 1 ? 1 : 0;
        const w10 = maze.grid[gy][gx + 1] === 1 ? 1 : 0;
        const w01 = maze.grid[gy + 1][gx] === 1 ? 1 : 0;
        const w11 = maze.grid[gy + 1][gx + 1] === 1 ? 1 : 0;
        const sum = w00 + w10 + w01 + w11;
        // Exposed convex/concave architectural corner where walls meet floor
        if (sum === 1 || sum === 3) {
          cornerPositions.push({ x: (gx + 1) * cs, z: (gy + 1) * cs });
        }
      }
    }
    if (cornerPositions.length > 0) {
      // Smooth rounded vertical corner bead (softens hard 90-degree wall edges!)
      const cornerGeo = new THREE.CylinderGeometry(0.048, 0.048, wh, 10);
      const cornerMat = new THREE.MeshStandardMaterial({
        map: textures.wallPastel,
        roughness: 0.86,
        metalness: 0.02
      });
      applyWorldBlendShader(cornerMat, textures.wallDark, textures.closenessMap, worldW, worldH, wh, true);
      const cornerMesh = new THREE.InstancedMesh(cornerGeo, cornerMat, cornerPositions.length);
      cornerPositions.forEach((cp, i) => {
        dummy.position.set(cp.x, wh / 2, cp.z);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        cornerMesh.setMatrixAt(i, dummy.matrix);
      });
      cornerMesh.instanceMatrix.needsUpdate = true;
      scene.add(cornerMesh);
      trimDisposables.push(cornerGeo, cornerMat);
    }

    // Protruding 3D Baseboard Molding along exposed wall faces so floor & wall blend architecturally
    const baseboardSegments: Array<{ x: number; z: number; rotY: number }> = [];
    for (let y = 1; y < maze.height - 1; y++) {
      for (let x = 1; x < maze.width - 1; x++) {
        if (maze.grid[y][x] !== 0) continue;
        const center = gridToWorld(x, y, cs);
        const half = cs / 2 - 0.015;
        if (maze.grid[y - 1][x] === 1) baseboardSegments.push({ x: center.x, z: center.z - half, rotY: 0 });
        if (maze.grid[y + 1][x] === 1) baseboardSegments.push({ x: center.x, z: center.z + half, rotY: Math.PI });
        if (maze.grid[y][x - 1] === 1) baseboardSegments.push({ x: center.x - half, z: center.z, rotY: Math.PI / 2 });
        if (maze.grid[y][x + 1] === 1) baseboardSegments.push({ x: center.x + half, z: center.z, rotY: -Math.PI / 2 });
      }
    }
    if (baseboardSegments.length > 0) {
      const bbGeo = new THREE.BoxGeometry(cs, 0.13, 0.035);
      const bbMat = new THREE.MeshStandardMaterial({
        map: textures.wallPastel,
        color: '#dfd5a6',
        roughness: 0.65,
        metalness: 0.04
      });
      applyWorldBlendShader(bbMat, textures.wallDark, textures.closenessMap, worldW, worldH, wh, true);
      const bbMesh = new THREE.InstancedMesh(bbGeo, bbMat, baseboardSegments.length);
      bbMesh.receiveShadow = true;
      baseboardSegments.forEach((seg, i) => {
        dummy.position.set(seg.x, 0.065, seg.z);
        dummy.rotation.set(0, seg.rotY, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        bbMesh.setMatrixAt(i, dummy.matrix);
      });
      bbMesh.instanceMatrix.needsUpdate = true;
      scene.add(bbMesh);
      trimDisposables.push(bbGeo, bbMat);
    }

    // === DETAILED ABANDONED 90s OFFICE PROPS (smooth beveled geometry + real shadow casting) ===
    const propDisposables: Array<{ dispose: () => void }> = [];
    const deskWoodMat = new THREE.MeshStandardMaterial({ color: '#4d4230', roughness: 0.84, metalness: 0.05 });
    const deskDarkMat = new THREE.MeshStandardMaterial({ color: '#272118', roughness: 0.88, metalness: 0.08 });
    const metalHandleMat = new THREE.MeshStandardMaterial({ color: '#7a7362', roughness: 0.4, metalness: 0.65 });
    const paperMat1 = new THREE.MeshStandardMaterial({ color: '#cfc5a1', roughness: 0.94 });
    const paperMat2 = new THREE.MeshStandardMaterial({ color: '#7d6e4c', roughness: 0.94 });
    const speakerFrameMat = new THREE.MeshStandardMaterial({ color: '#d0cbb8', roughness: 0.72 });
    const speakerGrillMat = new THREE.MeshStandardMaterial({ color: '#6e6856', roughness: 0.88 });
    propDisposables.push(deskWoodMat, deskDarkMat, metalHandleMat, paperMat1, paperMat2, speakerFrameMat, speakerGrillMat);

    for (const prop of maze.props) {
      const pos = gridToWorld(prop.x, prop.y, cs);
      if (prop.kind === 'desk') {
        const g = new THREE.Group();
        g.position.set(pos.x - Math.sin(prop.rotY) * 1.15, 0, pos.z - Math.cos(prop.rotY) * 1.15);
        g.rotation.y = prop.rotY + (Math.random() - 0.5) * 0.14;

        const topGeo = new THREE.BoxGeometry(1.48, 0.065, 0.74);
        const top = new THREE.Mesh(topGeo, deskWoodMat);
        top.position.y = 0.78;
        top.castShadow = true;
        top.receiveShadow = true;
        g.add(top);

        // Soft front lip trim
        const lipGeo = new THREE.CylinderGeometry(0.032, 0.032, 1.48, 10);
        const lip = new THREE.Mesh(lipGeo, deskWoodMat);
        lip.rotation.z = Math.PI / 2;
        lip.position.set(0, 0.78, 0.37);
        g.add(lip);

        const bodyGeo = new THREE.BoxGeometry(0.56, 0.74, 0.66);
        const drawers = new THREE.Mesh(bodyGeo, deskDarkMat);
        drawers.position.set(-0.4, 0.37, 0);
        drawers.castShadow = true;
        drawers.receiveShadow = true;
        g.add(drawers);

        // Slightly pulled-out lower drawer with metallic handle
        const ajarGeo = new THREE.BoxGeometry(0.5, 0.19, 0.34);
        const ajar = new THREE.Mesh(ajarGeo, deskWoodMat);
        ajar.position.set(-0.4, 0.22, 0.27);
        ajar.castShadow = true;
        g.add(ajar);

        const handleGeo = new THREE.CylinderGeometry(0.01, 0.01, 0.14, 8);
        const handle1 = new THREE.Mesh(handleGeo, metalHandleMat);
        handle1.rotation.z = Math.PI / 2;
        handle1.position.set(-0.4, 0.22, 0.45);
        const handle2 = new THREE.Mesh(handleGeo, metalHandleMat);
        handle2.rotation.z = Math.PI / 2;
        handle2.position.set(-0.4, 0.54, 0.34);
        g.add(handle1, handle2);

        const legGeo = new THREE.BoxGeometry(0.075, 0.74, 0.64);
        const leg = new THREE.Mesh(legGeo, deskDarkMat);
        leg.position.set(0.65, 0.37, 0);
        leg.castShadow = true;
        g.add(leg);

        // Stray folder left on top of the desk
        const folderGeo = new THREE.BoxGeometry(0.32, 0.018, 0.24);
        const folder = new THREE.Mesh(folderGeo, paperMat1);
        folder.position.set(0.22, 0.822, 0.04);
        folder.rotation.y = 0.32;
        g.add(folder);

        propDisposables.push(topGeo, lipGeo, bodyGeo, ajarGeo, handleGeo, legGeo, folderGeo);
        scene.add(g);
      } else if (prop.kind === 'papers') {
        const g = new THREE.Group();
        g.position.set(pos.x, 0.012, pos.z);
        const count = 5 + Math.floor(Math.random() * 5);
        for (let i = 0; i < count; i++) {
          const isBook = i % 3 === 0;
          const pGeo = new THREE.BoxGeometry(
            isBook ? 0.28 : 0.22,
            isBook ? 0.032 : 0.006,
            isBook ? 0.36 : 0.29
          );
          const mesh = new THREE.Mesh(pGeo, isBook ? paperMat2 : paperMat1);
          mesh.position.set((Math.random() - 0.5) * 2.1, isBook ? 0.016 : 0.003, (Math.random() - 0.5) * 2.1);
          mesh.rotation.y = Math.random() * Math.PI * 2;
          mesh.receiveShadow = true;
          g.add(mesh);
          propDisposables.push(pGeo);
        }
        scene.add(g);
      } else if (prop.kind === 'speaker') {
        const g = new THREE.Group();
        const wallDist = cs / 2 - 0.035;
        g.position.set(
          pos.x - Math.sin(prop.rotY) * wallDist,
          2.08,
          pos.z - Math.cos(prop.rotY) * wallDist
        );
        g.rotation.y = prop.rotY;
        g.rotation.z = (Math.random() - 0.5) * 0.05;

        const boxGeo = new THREE.BoxGeometry(0.36, 0.36, 0.055);
        const box = new THREE.Mesh(boxGeo, speakerFrameMat);
        box.castShadow = true;
        g.add(box);

        const grillGeo = new THREE.CylinderGeometry(0.115, 0.115, 0.062, 24);
        const grill = new THREE.Mesh(grillGeo, speakerGrillMat);
        grill.rotation.x = Math.PI / 2;
        g.add(grill);

        propDisposables.push(boxGeo, grillGeo);
        scene.add(g);
      }
    }

    // === REALISTIC RECESSED FLUORESCENT TROFFERS + SOFT CEILING BLOOM HALOS + VOLUMETRIC HAZE ===
    const panelGeo = new THREE.BoxGeometry(1.52, 0.045, 0.62);
    const frameGeo = new THREE.BoxGeometry(1.66, 0.035, 0.74);
    const haloGeo = new THREE.PlaneGeometry(3.2, 2.2);
    const coneGeo = new THREE.CylinderGeometry(0.45, 1.85, wh * 0.92, 16, 1, true);
    const frameMat = new THREE.MeshStandardMaterial({ color: '#78725a', roughness: 0.55, metalness: 0.25 });

    interface LightFixture {
      worldX: number;
      worldZ: number;
      closeness: number;
      phase: number;
      dead: boolean;
      mat: THREE.MeshBasicMaterial;
      haloMat: THREE.MeshBasicMaterial;
      coneMat: THREE.MeshBasicMaterial;
      intensity: number;
    }

    const fixtures: LightFixture[] = [];
    const frameInstances = new THREE.InstancedMesh(frameGeo, frameMat, Math.max(1, maze.lightCells.length));

    maze.lightCells.forEach((lc, idx) => {
      const pos = gridToWorld(lc.x, lc.y, cs);
      const rotY = (lc.x + lc.y) % 2 === 0 ? 0 : Math.PI / 2;
      dummy.position.set(pos.x, wh - 0.016, pos.z);
      dummy.rotation.set(0, rotY, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      frameInstances.setMatrixAt(idx, dummy.matrix);

      const panelMat = new THREE.MeshBasicMaterial({
        color: lc.dead ? '#151410' : '#ffffff'
      });
      const panelMesh = new THREE.Mesh(panelGeo, panelMat);
      panelMesh.position.set(pos.x, wh - 0.028, pos.z);
      panelMesh.rotation.y = rotY;
      scene.add(panelMesh);

      // Soft emissive ceiling bloom halo right below each fixture (like Screenshot 1!)
      const haloMat = new THREE.MeshBasicMaterial({
        map: textures.lightHalo,
        color: '#fffef0',
        transparent: true,
        opacity: lc.dead ? 0 : 0.45,
        blending: THREE.AdditiveBlending,
        depthWrite: false
      });
      const haloMesh = new THREE.Mesh(haloGeo, haloMat);
      haloMesh.rotation.x = Math.PI / 2;
      haloMesh.rotation.z = rotY;
      haloMesh.position.set(pos.x, wh - 0.055, pos.z);
      scene.add(haloMesh);

      // Ultra-subtle volumetric hazy air glow cone beneath active lights
      const coneMat = new THREE.MeshBasicMaterial({
        color: '#fff8dc',
        transparent: true,
        opacity: lc.dead ? 0 : 0.024,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        depthWrite: false
      });
      const coneMesh = new THREE.Mesh(coneGeo, coneMat);
      coneMesh.position.set(pos.x, wh * 0.52, pos.z);
      scene.add(coneMesh);

      fixtures.push({
        worldX: pos.x,
        worldZ: pos.z,
        closeness: lc.closeness,
        phase: lc.phase,
        dead: lc.dead,
        mat: panelMat,
        haloMat,
        coneMat,
        intensity: lc.dead ? 0 : 1
      });
    });
    frameInstances.instanceMatrix.needsUpdate = true;
    scene.add(frameInstances);

    // Pooled dynamic PointLights (6 closest active ceiling fixtures)
    const LIGHT_POOL_SIZE = 6;
    const lightPool: THREE.PointLight[] = [];
    for (let i = 0; i < LIGHT_POOL_SIZE; i++) {
      const pl = new THREE.PointLight('#fffef2', 0, 16, 1.45);
      pl.position.set(0, wh - 0.28, 0);
      scene.add(pl);
      lightPool.push(pl);
    }

    // Subtle floating dust motes (catch flashlight beam in dark areas)
    const dustCount = 360;
    const dustPositions = new Float32Array(dustCount * 3);
    for (let i = 0; i < dustCount; i++) {
      dustPositions[i * 3] = Math.random() * worldW;
      dustPositions[i * 3 + 1] = 0.2 + Math.random() * (wh - 0.4);
      dustPositions[i * 3 + 2] = Math.random() * worldH;
    }
    const dustGeo = new THREE.BufferGeometry();
    dustGeo.setAttribute('position', new THREE.BufferAttribute(dustPositions, 3));
    const dustMat = new THREE.PointsMaterial({
      color: '#dfd4aa',
      size: 0.036,
      transparent: true,
      opacity: 0.08,
      depthWrite: false
    });
    const dustPoints = new THREE.Points(dustGeo, dustMat);
    scene.add(dustPoints);

    // === SMOOTH ORGANIC SHADOW WATCHERS (high-segment curved silhouettes, no jagged polygons) ===
    interface WatcherEntity {
      group: THREE.Group;
      worldX: number;
      worldZ: number;
      vanishing: boolean;
      vanishProgress: number;
      gone: boolean;
    }
    const watchers: WatcherEntity[] = [];
    const watcherProfile = [
      new THREE.Vector2(0.24, 0.0),
      new THREE.Vector2(0.19, 0.75),
      new THREE.Vector2(0.16, 1.55),
      new THREE.Vector2(0.24, 2.02), // subtle hunched shoulders
      new THREE.Vector2(0.11, 2.24), // neck
      new THREE.Vector2(0.16, 2.48), // head
      new THREE.Vector2(0.11, 2.66),
      new THREE.Vector2(0.0, 2.72)
    ];
    const watcherLatheGeo = new THREE.LatheGeometry(watcherProfile, 20);
    const eyeGeo = new THREE.SphereGeometry(0.017, 12, 12);

    for (const spot of maze.watcherSpots) {
      const wp = gridToWorld(spot.x, spot.y, cs);
      const lp = gridToWorld(spot.lookX, spot.lookY, cs);
      const group = new THREE.Group();
      group.position.set(wp.x, 0, wp.z);
      group.lookAt(lp.x, 0, lp.z);

      const bodyMat = new THREE.MeshBasicMaterial({ color: '#030203', transparent: true, opacity: 0.94 });
      const bodyMesh = new THREE.Mesh(watcherLatheGeo, bodyMat);
      group.add(bodyMesh);

      const eyeMat = new THREE.MeshBasicMaterial({ color: '#efe4c8', transparent: true, opacity: 0.85 });
      const leftEye = new THREE.Mesh(eyeGeo, eyeMat);
      leftEye.position.set(-0.048, 2.5, 0.138);
      const rightEye = new THREE.Mesh(eyeGeo, eyeMat);
      rightEye.position.set(0.048, 2.5, 0.138);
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

    // === GOAL COLLECTIBLE: SMOOTH HIGH-DETAIL VOID RELIC ===
    const goalPos = gridToWorld(maze.goal.x, maze.goal.y, cs);
    const relicGroup = new THREE.Group();
    relicGroup.position.set(goalPos.x, 1.52, goalPos.z);

    const relicCoreMat = new THREE.MeshStandardMaterial({
      color: '#12080a',
      emissive: '#ff421c',
      emissiveIntensity: 1.7,
      roughness: 0.14,
      metalness: 0.9
    });
    const relicCoreGeo = new THREE.IcosahedronGeometry(0.32, 1);
    const relicCore = new THREE.Mesh(relicCoreGeo, relicCoreMat);
    relicGroup.add(relicCore);

    const ringGeo1 = new THREE.TorusGeometry(0.54, 0.018, 16, 64);
    const ringMat1 = new THREE.MeshStandardMaterial({
      color: '#d9a452',
      emissive: '#ff8a2b',
      emissiveIntensity: 0.75,
      roughness: 0.25,
      metalness: 0.85
    });
    const ring1 = new THREE.Mesh(ringGeo1, ringMat1);
    relicGroup.add(ring1);

    const ringGeo2 = new THREE.TorusGeometry(0.72, 0.013, 16, 64);
    const ringMat2 = new THREE.MeshStandardMaterial({
      color: '#a33322',
      emissive: '#ff3b24',
      emissiveIntensity: 0.6,
      roughness: 0.3,
      metalness: 0.8
    });
    const ring2 = new THREE.Mesh(ringGeo2, ringMat2);
    relicGroup.add(ring2);

    const beamGeo = new THREE.CylinderGeometry(0.14, 0.95, wh, 28, 1, true);
    const beamMat = new THREE.MeshBasicMaterial({
      color: '#ff4b26',
      transparent: true,
      opacity: 0.095,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false
    });
    const beamMesh = new THREE.Mesh(beamGeo, beamMat);
    beamMesh.position.y = wh / 2 - 1.52;
    relicGroup.add(beamMesh);

    const emberCount = 56;
    const emberPos = new Float32Array(emberCount * 3);
    for (let i = 0; i < emberCount; i++) {
      const a = (i / emberCount) * Math.PI * 2;
      const r = 0.42 + Math.random() * 0.72;
      emberPos[i * 3] = Math.cos(a) * r;
      emberPos[i * 3 + 1] = (Math.random() - 0.5) * 1.75;
      emberPos[i * 3 + 2] = Math.sin(a) * r;
    }
    const emberGeo = new THREE.BufferGeometry();
    emberGeo.setAttribute('position', new THREE.BufferAttribute(emberPos, 3));
    const emberMat = new THREE.PointsMaterial({
      color: '#ff9b52',
      size: 0.06,
      transparent: true,
      opacity: 0.82,
      blending: THREE.AdditiveBlending,
      depthWrite: false
    });
    const emberPoints = new THREE.Points(emberGeo, emberMat);
    relicGroup.add(emberPoints);

    const relicLight = new THREE.PointLight('#ff4d22', 4.6, 17, 1.45);
    relicGroup.add(relicLight);
    scene.add(relicGroup);

    // Player & physiological breathing state
    const startPos = gridToWorld(maze.start.x, maze.start.y, cs);
    const playerPos = new THREE.Vector3(startPos.x, 1.6, startPos.z);
    let currentYaw = maze.startYaw;
    let currentPitch = 0;
    let currentSpeed = 0;
    let bobPhase = 0;
    let breathPhase = 0;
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

    // Smooth art-directed color ramps
    const colorPastelFog = new THREE.Color('#cfc797');
    const colorSepiaFog = new THREE.Color('#272213');
    const colorVoidFog = new THREE.Color('#040302');
    const colorTmp = new THREE.Color();

    const colorBrightTube = new THREE.Color('#ffffff');
    const colorMurkyTube = new THREE.Color('#b8a45c');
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
        personalBounce.intensity = Math.max(0, personalBounce.intensity * (1 - dt * 5));
        renderer.toneMappingExposure = Math.max(0.05, 1.14 * (1 - pull));
      }

      // 3. Subtle physiological breathing motion (quickens & deepens subtly as dread builds)
      const rawCloseness = sampleCloseness(maze, playerPos.x, playerPos.z);
      smoothedCloseness += (rawCloseness - smoothedCloseness) * Math.min(1, dt * 2.2);
      const c = smoothedCloseness;

      const breathRate = 1.45 + c * 1.15; // ~0.23Hz calm -> ~0.41Hz tense
      breathPhase += dt * breathRate;
      const breathWave = Math.sin(breathPhase); // -1..+1
      const breathAmpY = 0.011 + c * 0.014;
      const breathRoll = Math.sin(breathPhase * 0.5) * (0.0025 + c * 0.004);
      const walkBobY = Math.sin(bobPhase) * 0.048 * Math.min(1, Math.abs(currentSpeed) / 2.5);
      const walkBobX = Math.cos(bobPhase * 0.5) * 0.018 * Math.min(1, Math.abs(currentSpeed) / 2.5);

      camera.position.set(
        playerPos.x + Math.cos(currentYaw) * walkBobX,
        1.6 + walkBobY + breathWave * breathAmpY,
        playerPos.z - Math.sin(currentYaw) * walkBobX
      );
      camera.rotation.set(currentPitch + breathWave * (0.003 + c * 0.004), currentYaw, breathRoll, 'YXZ');

      // 4. Smooth Lighting & Fog Progression (Bright 90s Pastel -> Murky Dark -> Abyss)
      const darkT = THREE.MathUtils.clamp((c - 0.12) / 0.88, 0, 1);
      if (darkT < 0.55) {
        colorTmp.copy(colorPastelFog).lerp(colorSepiaFog, darkT / 0.55);
      } else {
        colorTmp.copy(colorSepiaFog).lerp(colorVoidFog, (darkT - 0.55) / 0.45);
      }
      fog.color.copy(colorTmp);
      (scene.background as THREE.Color).copy(colorTmp);
      fog.density = 0.019 + Math.pow(darkT, 1.45) * 0.16;

      if (!collectingRef.current) {
        hemiLight.intensity = Math.max(0.032, 1.44 * Math.pow(1 - darkT, 1.95));
        const flashSputter = darkT > 0.74 && Math.sin(t * 25) * Math.sin(t * 11.7) > 0.88 ? 0.45 : 1.0;
        const flashIntensity = (darkT > 0.2 ? Math.pow((darkT - 0.2) / 0.8, 1.05) * 2.85 : 0.04) * flashSputter;
        flashlight.intensity = flashIntensity;
        // Flashlight subtly shifts with your breath
        flashlight.target.position.set(breathRoll * 4, -0.15 + breathWave * 0.04, -4);
        personalBounce.intensity = 0.08 + darkT * 0.22;
        renderer.toneMappingExposure = 1.15 - darkT * 0.22;
      }

      // 5. Realistic Fluorescent Ceiling Tubes + Bloom Halos + Subtle Volumetric Cones
      let globalFlickerAvg = 1;
      for (const fx of fixtures) {
        if (fx.dead) {
          fx.intensity = 0;
          fx.mat.color.copy(colorDeadPanel);
          fx.haloMat.opacity = 0;
          fx.coneMat.opacity = 0;
          continue;
        }
        const fxDark = THREE.MathUtils.clamp((fx.closeness - 0.16) / 0.84, 0, 1);
        const microVoltage = 0.96 + 0.04 * Math.sin(t * 7.5 + fx.phase);
        const sputterWave = Math.sin(t * (3.0 + fxDark * 13) + fx.phase) * Math.sin(t * 17.7 + fx.phase * 1.9);
        let level = (1.0 - fxDark * 0.74) * microVoltage;
        if (fxDark > 0.18 && sputterWave > 1.0 - fxDark * 0.52) {
          level *= 0.16 + Math.random() * 0.34;
        }
        if (collectingRef.current) level *= Math.max(0, 1 - collectElapsed * 3.5);
        fx.intensity = Math.max(0, level);

        if (fxDark < 0.55) {
          colorPanelTmp.copy(colorBrightTube).lerp(colorMurkyTube, fxDark / 0.55);
        } else {
          colorPanelTmp.copy(colorMurkyTube).lerp(colorDyingTube, (fxDark - 0.55) / 0.45);
        }
        fx.mat.color.copy(colorDeadPanel).lerp(colorPanelTmp, Math.min(1, fx.intensity * 1.25));
        fx.haloMat.color.copy(colorPanelTmp);
        fx.haloMat.opacity = fx.intensity * (0.46 - fxDark * 0.22);
        fx.coneMat.color.copy(colorPanelTmp);
        fx.coneMat.opacity = fx.intensity * (0.02 + fxDark * 0.018);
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
        const fxDark = THREE.MathUtils.clamp((fx.closeness - 0.16) / 0.84, 0, 1);
        pl.position.set(fx.worldX, wh - 0.28, fx.worldZ);
        pl.intensity = fx.intensity * (4.6 - fxDark * 3.2);
        pl.distance = 16 - fxDark * 5.5;
        if (fxDark < 0.55) {
          pl.color.copy(colorBrightTube).lerp(colorMurkyTube, fxDark / 0.55);
        } else {
          pl.color.copy(colorMurkyTube).lerp(colorDyingTube, (fxDark - 0.55) / 0.45);
        }
        activeSum += fx.intensity;
        activeCount++;
      }
      globalFlickerAvg = activeCount > 0 ? activeSum / activeCount : 0.2;

      // 6. Animate Void Relic
      relicCore.rotation.y = t * 0.95;
      relicCore.rotation.x = Math.sin(t * 0.7) * 0.35;
      ring1.rotation.x = t * 0.75;
      ring1.rotation.y = t * 0.5;
      ring2.rotation.y = -t * 0.6;
      ring2.rotation.z = t * 0.45;
      emberPoints.rotation.y = t * 0.38;
      if (!collectingRef.current) {
        relicGroup.position.y = 1.52 + Math.sin(t * 1.9) * 0.13;
        relicLight.intensity = 4.3 + Math.sin(t * 3.6) * 1.1;
        beamMat.opacity = 0.085 + Math.sin(t * 2.8) * 0.03;
      }

      // 7. Floating dust motes
      dustPoints.position.y = Math.sin(t * 0.42) * 0.12;
      dustMat.opacity = 0.05 + darkT * 0.46;

      // 8. Shadow Watchers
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
          window.setTimeout(() => setGlitchFlash(false), 240);
        }

        if (w.vanishing) {
          w.vanishProgress += dt * 1.85;
          w.group.position.y = -w.vanishProgress * 0.75;
          w.group.scale.setScalar(Math.max(0.01, 1 - w.vanishProgress * 0.32));
          w.group.traverse((obj) => {
            if (obj instanceof THREE.Mesh && obj.material instanceof THREE.MeshBasicMaterial) {
              obj.material.opacity = Math.max(0, 0.94 * (1 - w.vanishProgress));
            }
          });
          if (w.vanishProgress >= 1) {
            w.gone = true;
            w.group.visible = false;
          }
        }
      }

      // 9. Hot/Cold Path Check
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

      // 10. Goal check + smooth UI sync (including subtle breathing pulse on tunnel vision)
      if (startedRef.current && !collectingRef.current) {
        const distToGoal = Math.hypot(playerPos.x - goalPos.x, playerPos.z - goalPos.z);
        if (distToGoal < 1.75) {
          triggerCollect();
        } else {
          uiSyncAccum += dt;
          if (uiSyncAccum >= 0.08) {
            uiSyncAccum = 0;
            setClosenessUi(c);
            setBreathUi(breathWave);
            setOnRightPathUi(smoothedRightWay > 0.35);
            setNearRelic(distToGoal < 3.8);
          }
        }
      }

      // 11. Realistic Acoustic Audio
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
      haloGeo.dispose();
      coneGeo.dispose();
      frameMat.dispose();
      floorMat.dispose();
      ceilMat.dispose();
      dustGeo.dispose();
      dustMat.dispose();
      emberGeo.dispose();
      emberMat.dispose();
      relicCoreGeo.dispose();
      relicCoreMat.dispose();
      ringGeo1.dispose();
      ringMat1.dispose();
      ringGeo2.dispose();
      ringMat2.dispose();
      beamGeo.dispose();
      beamMat.dispose();
      watcherLatheGeo.dispose();
      eyeGeo.dispose();
      wallGroups.forEach((g) => g.mat.dispose());
      fixtures.forEach((f) => {
        f.mat.dispose();
        f.haloMat.dispose();
        f.coneMat.dispose();
      });
      trimDisposables.forEach((d) => d.dispose());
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

  // Claustrophobic Tunnel Vision with subtle synchronized breathing pulse (NO camera zoom!)
  const tunnelT = Math.max(0, Math.min(1, (closenessUi - 0.14) / 0.86));
  const breathShift = breathUi * (0.8 + tunnelT * 2.2);
  const innerClearPct = Math.max(10, Math.round(64 - Math.pow(tunnelT, 1.15) * 49 + breathShift));
  const midFadePct = Math.max(26, Math.round(92 - Math.pow(tunnelT, 1.1) * 54 + breathShift * 1.1));
  const outerAlpha = (0.22 + Math.pow(tunnelT, 0.85) * 0.76).toFixed(2);

  return (
    <div
      data-backrooms-exempt="true"
      className="fixed inset-0 z-[200] bg-black select-none overflow-hidden touch-none"
    >
      {/* 3D WebGL Canvas */}
      <div ref={mountRef} className="absolute inset-0 w-full h-full" />

      {/* Progressive Tunnel-Vision Darkness Mask with subtle breathing aperture */}
      <div
        className="pointer-events-none absolute inset-0"
        style={{
          background: `radial-gradient(circle at 50% 50%, rgba(0,0,0,0) ${innerClearPct}%, rgba(4,3,2,${(Number(outerAlpha) * 0.72).toFixed(2)}) ${midFadePct}%, rgba(2,2,1,${outerAlpha}) 100%)`
        }}
      />

      {/* Subtle 90s VHS Scanline Texture */}
      <div
        className="pointer-events-none absolute inset-0 opacity-[0.055]"
        style={{
          backgroundImage: 'repeating-linear-gradient(0deg, rgba(255,255,255,0.2) 0px, rgba(0,0,0,0.6) 1px, transparent 2px, transparent 4px)'
        }}
      />

      {/* Watcher Encounter Glitch Flash */}
      {glitchFlash && (
        <div className="pointer-events-none absolute inset-0 bg-red-950/30 mix-blend-difference animate-pulse" />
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
                backgroundColor: nearRelic ? 'rgba(255, 130, 70, 0.9)' : 'rgba(255, 244, 210, 0.28)'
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
                Listen closely — eerie sounds echo down the right hallways. If it goes quiet, you took a wrong turn.
              </div>
            </div>

            <div className="text-left font-mono text-[11px] text-amber-200/70 bg-black/45 border border-amber-400/15 rounded-lg p-3 mb-5 space-y-1.5">
              <div>• <strong className="text-amber-200">Walk:</strong> Touch &amp; hold anywhere on screen (or <span className="text-amber-300">W / ↑</span>)</div>
              <div>• <strong className="text-amber-200">Turn:</strong> Move your phone with the gyroscope (or drag / <span className="text-amber-300">A D</span>)</div>
              <div>• <strong className="text-amber-200">Goal:</strong> Follow the sounds into the dark and collect the relic</div>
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
