import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { RectAreaLightUniformsLib } from 'three/examples/jsm/lights/RectAreaLightUniformsLib.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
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
import {
  applyWorldBlendShader,
  BackroomsFilmShader,
  createWallNoteDecalTexture,
  loadPhotoPBRTextures
} from '../utils/backroomsGraphics';
import {
  createExitSignModel,
  createFallenDebrisCluster,
  createFluorescentTrofferFactory,
  createVintageDeskAndChairSet,
  createWallIntercomModel,
  createWallOutletFactory
} from '../utils/backroomsModels';

interface BackroomsModeProps {
  onCollect: () => void;
  onExit: () => void;
}

function triggerHaptic(pattern: number | number[]): void {
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate(pattern);
    }
  } catch {
    // Ignore on unsupported browsers (e.g., iOS Safari)
  }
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
  const [sceneReady, setSceneReady] = useState(false);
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
      triggerHaptic(0);
    };
  }, []);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    let cancelled = false;
    let cleanupScene: (() => void) | null = null;

    const initScene = async () => {
      RectAreaLightUniformsLib.init();

      const maze: BackroomsMaze = generateBackroomsMaze(11, 11);
      const cs = maze.cellSize;
      const wh = maze.wallHeight;
      const worldW = maze.width * cs;
      const worldH = maze.height * cs;

      const width = container.clientWidth;
      const height = Math.max(1, container.clientHeight);

      // Modern PBR WebGL Renderer with ACES Filmic Tone Mapping & Soft PCF Shadows
      const renderer = new THREE.WebGLRenderer({
        antialias: true,
        powerPreference: 'high-performance'
      });
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      renderer.setSize(width, height);
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.08;
      renderer.shadowMap.enabled = true;
      renderer.shadowMap.type = THREE.PCFSoftShadowMap;

      // Load real photographic PBR textures & derive real Sobel normal/roughness maps
      const baseUrl = import.meta.env.BASE_URL || './';
      const textures = await loadPhotoPBRTextures(baseUrl, renderer.capabilities.getMaxAnisotropy(), maze);
      if (cancelled) {
        textures.dispose();
        renderer.dispose();
        return;
      }

      container.appendChild(renderer.domElement);

      const scene = new THREE.Scene();
      const fogColor = new THREE.Color('#cfc797');
      scene.background = fogColor.clone();
      const fog = new THREE.FogExp2(fogColor.getHex(), 0.018);
      scene.fog = fog;

      // Real PMREM environment map for physical specular reflections on metal, glass, & damp stains
      const pmrem = new THREE.PMREMGenerator(renderer);
      const roomEnv = new RoomEnvironment();
      const envRT = pmrem.fromScene(roomEnv, 0.04);
      scene.environment = envRT.texture;
      roomEnv.dispose();
      pmrem.dispose();

      const initAspect = width / height;
      const computeFov = (aspect: number) => (aspect < 1 ? 94 : 86);
      const camera = new THREE.PerspectiveCamera(computeFov(initAspect), initAspect, 0.08, 60);
      camera.rotation.order = 'YXZ';

      // === REAL HDR POST-PROCESSING PIPELINE (UnrealBloomPass + Custom VHS Film/TunnelVision ShaderPass) ===
      const composer = new EffectComposer(renderer);
      const renderPass = new RenderPass(scene, camera);
      composer.addPass(renderPass);

      const bloomPass = new UnrealBloomPass(
        new THREE.Vector2(width, height),
        0.55, // strength — real optical glow around HDR fluorescent tubes, EXIT signs & Void Relic
        0.48, // radius
        0.92  // threshold — only true HDR emissives bloom!
      );
      composer.addPass(bloomPass);

      const filmPass = new ShaderPass(BackroomsFilmShader);
      composer.addPass(filmPass);

      const outputPass = new OutputPass();
      composer.addPass(outputPass);

      // === REAL PHYSICAL LIGHTING ===
      // Soft flat 90s office ambient bounce at start, fading to deep shadow in the dark half
      const hemiLight = new THREE.HemisphereLight('#fffdf0', '#9e8e5c', 0.92);
      scene.add(hemiLight);

      // Shadow-casting handheld flashlight (emerges as overhead troffers fail)
      const flashlight = new THREE.SpotLight('#ffebd0', 0.05, 26, Math.PI / 3.8, 0.8, 1.45);
      flashlight.position.set(0.06, -0.08, 0);
      flashlight.target.position.set(0, -0.14, -4);
      flashlight.castShadow = true;
      flashlight.shadow.mapSize.width = 1024;
      flashlight.shadow.mapSize.height = 1024;
      flashlight.shadow.camera.near = 0.2;
      flashlight.shadow.camera.far = 24;
      flashlight.shadow.bias = -0.0005;
      camera.add(flashlight);
      camera.add(flashlight.target);

      const personalBounce = new THREE.PointLight('#d8c494', 0.08, 4.5, 2.0);
      camera.add(personalBounce);
      scene.add(camera);

      // Real overhead shadow-casting SpotLight anchored to the single closest active ceiling troffer
      const heroCeilingSpot = new THREE.SpotLight('#fffef2', 0, 15, Math.PI / 2.2, 0.85, 1.5);
      heroCeilingSpot.castShadow = true;
      heroCeilingSpot.shadow.mapSize.width = 512;
      heroCeilingSpot.shadow.mapSize.height = 512;
      heroCeilingSpot.shadow.camera.near = 0.2;
      heroCeilingSpot.shadow.camera.far = 14;
      heroCeilingSpot.shadow.bias = -0.0008;
      scene.add(heroCeilingSpot);
      scene.add(heroCeilingSpot.target);

      // Pool of 6 REAL LTC RectAreaLights for authentic rectangular fluorescent troffer illumination!
      const RECT_LIGHT_POOL_SIZE = 6;
      const rectLightPool: THREE.RectAreaLight[] = [];
      for (let i = 0; i < RECT_LIGHT_POOL_SIZE; i++) {
        const rl = new THREE.RectAreaLight('#fffef2', 0, 1.4, 0.6);
        rl.rotation.x = -Math.PI / 2; // pointing straight down onto carpet & walls
        scene.add(rl);
        rectLightPool.push(rl);
      }

      // === PHOTOREALISTIC FLOOR & CEILING WITH SEAMLESS WORLD-SPACE DARKENING ===
      const floorMat = new THREE.MeshStandardMaterial({
        map: textures.carpet,
        normalMap: textures.carpetNormal,
        normalScale: new THREE.Vector2(0.65, 0.65),
        roughness: 0.92,
        metalness: 0.0,
        envMapIntensity: 0.18
      });
      applyWorldBlendShader(floorMat, null, textures.closenessMap, worldW, worldH, wh, false);

      const floorMesh = new THREE.Mesh(new THREE.PlaneGeometry(worldW, worldH), floorMat);
      floorMesh.rotation.x = -Math.PI / 2;
      floorMesh.position.set(worldW / 2, 0, worldH / 2);
      floorMesh.receiveShadow = true;
      scene.add(floorMesh);

      const ceilMat = new THREE.MeshStandardMaterial({
        map: textures.ceiling,
        normalMap: textures.ceilingNormal,
        normalScale: new THREE.Vector2(0.8, 0.8),
        roughness: 0.88,
        metalness: 0.05,
        envMapIntensity: 0.25
      });
      applyWorldBlendShader(ceilMat, null, textures.closenessMap, worldW, worldH, wh, false);

      const ceilMesh = new THREE.Mesh(new THREE.PlaneGeometry(worldW, worldH), ceilMat);
      ceilMesh.rotation.x = Math.PI / 2;
      ceilMesh.position.set(worldW / 2, wh, worldH / 2);
      scene.add(ceilMesh);

      // === PHOTOREALISTIC MAZE WALLS (SEAMLESS BRIGHT -> DARK PHOTO BLEND + NORMAL/ROUGHNESS) ===
      const wallCells: Array<{ x: number; y: number }> = [];
      for (let y = 0; y < maze.height; y++) {
        for (let x = 0; x < maze.width; x++) {
          if (maze.grid[y][x] !== 1) continue;
          const hasAdjFloor =
            (x > 0 && maze.grid[y][x - 1] === 0) ||
            (x < maze.width - 1 && maze.grid[y][x + 1] === 0) ||
            (y > 0 && maze.grid[y - 1][x] === 0) ||
            (y < maze.height - 1 && maze.grid[y + 1][x] === 0);
          if (hasAdjFloor) wallCells.push({ x, y });
        }
      }

      const wallGeo = new THREE.BoxGeometry(cs, wh, cs);
      const wallMat = new THREE.MeshStandardMaterial({
        map: textures.wallBright,
        normalMap: textures.wallNormal,
        normalScale: new THREE.Vector2(0.55, 0.55),
        roughnessMap: textures.wallRoughness,
        roughness: 0.86,
        metalness: 0.02,
        envMapIntensity: 0.24
      });
      applyWorldBlendShader(wallMat, textures.wallDark, textures.closenessMap, worldW, worldH, wh, true);

      const dummy = new THREE.Object3D();
      const wallMesh = new THREE.InstancedMesh(wallGeo, wallMat, Math.max(1, wallCells.length));
      wallMesh.castShadow = true;
      wallMesh.receiveShadow = true;
      wallCells.forEach((cell, i) => {
        const pos = gridToWorld(cell.x, cell.y, cs);
        dummy.position.set(pos.x, wh / 2, pos.z);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        wallMesh.setMatrixAt(i, dummy.matrix);
      });
      wallMesh.instanceMatrix.needsUpdate = true;
      scene.add(wallMesh);

      // === ARCHITECTURAL TRIM: ROUNDED CORNER BEADS + 3D BASEBOARD MOLDINGS + CROWN TRIM ===
      const disposables: Array<{ dispose: () => void }> = [wallGeo, wallMat, floorMat, ceilMat];

      const cornerPositions: Array<{ x: number; z: number }> = [];
      for (let gy = 0; gy < maze.height - 1; gy++) {
        for (let gx = 0; gx < maze.width - 1; gx++) {
          const sum =
            (maze.grid[gy][gx] === 1 ? 1 : 0) +
            (maze.grid[gy][gx + 1] === 1 ? 1 : 0) +
            (maze.grid[gy + 1][gx] === 1 ? 1 : 0) +
            (maze.grid[gy + 1][gx + 1] === 1 ? 1 : 0);
          if (sum === 1 || sum === 3) {
            cornerPositions.push({ x: (gx + 1) * cs, z: (gy + 1) * cs });
          }
        }
      }
      if (cornerPositions.length > 0) {
        const cornerGeo = new THREE.CylinderGeometry(0.042, 0.042, wh, 12);
        const cornerMat = new THREE.MeshStandardMaterial({
          map: textures.wallBright,
          roughness: 0.84,
          metalness: 0.02,
          envMapIntensity: 0.22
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
        disposables.push(cornerGeo, cornerMat);
      }

      // Continuous 3D Baseboard Plinths + Real 3D Wall Outlets on exposed bright walls
      const outletFactory = createWallOutletFactory();
      disposables.push(outletFactory);

      const baseboardSegs: Array<{ x: number; z: number; rotY: number }> = [];
      const DIRS4: Array<[number, number, number]> = [
        [0, -1, 0],
        [0, 1, Math.PI],
        [-1, 0, Math.PI / 2],
        [1, 0, -Math.PI / 2]
      ];
      for (let y = 1; y < maze.height - 1; y++) {
        for (let x = 1; x < maze.width - 1; x++) {
          if (maze.grid[y][x] !== 0) continue;
          const center = gridToWorld(x, y, cs);
          const half = cs / 2 - 0.016;
          for (const [dx, dy, rotY] of DIRS4) {
            const wx = x + dx;
            const wy = y + dy;
            if (maze.grid[wy][wx] !== 1) continue;
            baseboardSegs.push({
              x: center.x + dx * half,
              z: center.z + dy * half,
              rotY
            });

            // Mount real 3D beige 90s electrical outlet near the floor on select walls
            if (maze.outletWalls.has(`${wx},${wy}`) && Math.random() < 0.35) {
              const outlet = outletFactory.createInstance();
              outlet.position.set(
                center.x + dx * (cs / 2 - 0.008) - dy * 0.45,
                0.38,
                center.z + dy * (cs / 2 - 0.008) + dx * 0.45
              );
              outlet.rotation.y = rotY;
              scene.add(outlet);
            }
          }
        }
      }

      if (baseboardSegs.length > 0) {
        const bbGeo = new THREE.BoxGeometry(cs, 0.135, 0.036);
        const bbMat = new THREE.MeshStandardMaterial({
          map: textures.wallBright,
          color: '#d4c998',
          roughness: 0.56,
          metalness: 0.05,
          envMapIntensity: 0.3
        });
        applyWorldBlendShader(bbMat, textures.wallDark, textures.closenessMap, worldW, worldH, wh, true);
        const bbMesh = new THREE.InstancedMesh(bbGeo, bbMat, baseboardSegs.length);
        bbMesh.receiveShadow = true;
        baseboardSegs.forEach((seg, i) => {
          dummy.position.set(seg.x, 0.068, seg.z);
          dummy.rotation.set(0, seg.rotY, 0);
          dummy.scale.set(1, 1, 1);
          dummy.updateMatrix();
          bbMesh.setMatrixAt(i, dummy.matrix);
        });
        bbMesh.instanceMatrix.needsUpdate = true;
        scene.add(bbMesh);
        disposables.push(bbGeo, bbMat);
      }

      // === SUBTLE HANDWRITTEN MEMORY DECALS (transparent overlays flush over real photographic wallpaper!) ===
      const { deadEndMessages, corridorMessages } = collectBackroomsMemories();
      const decalGeo = new THREE.PlaneGeometry(1.75, 0.88);
      disposables.push(decalGeo);

      maze.scrawledWalls.forEach((info, key) => {
        const [wx, wy] = key.split(',').map(Number);
        const memList = info.kind === 'deadend' ? deadEndMessages : corridorMessages;
        const mem = memList[info.index % memList.length];
        if (!mem) return;

        // Find the adjacent open corridor cell that faces this wall
        const openSide = DIRS4.find(([dx, dy]) => {
          const nx = wx + dx;
          const ny = wy + dy;
          return nx >= 0 && nx < maze.width && ny >= 0 && ny < maze.height && maze.grid[ny][nx] === 0;
        });
        if (!openSide) return;
        const [ox, oy] = openSide;
        const wCenter = gridToWorld(wx, wy, cs);
        const decalTex = createWallNoteDecalTexture(mem);
        const decalMat = new THREE.MeshStandardMaterial({
          map: decalTex,
          transparent: true,
          roughness: 0.92,
          depthWrite: false,
          polygonOffset: true,
          polygonOffsetFactor: -1
        });
        const decalMesh = new THREE.Mesh(decalGeo, decalMat);
        decalMesh.position.set(
          wCenter.x + ox * (cs / 2 + 0.008),
          1.54 + (Math.random() - 0.5) * 0.16,
          wCenter.z + oy * (cs / 2 + 0.008)
        );
        decalMesh.rotation.y = Math.atan2(ox, oy);
        scene.add(decalMesh);
        disposables.push(decalTex, decalMat);
      });

      // === DETAILED 3D FURNITURE, DEBRIS, INTERCOMS & GLOWING RED EXIT SIGNS ===
      const exitSigns: Array<{ signMat: THREE.MeshStandardMaterial; light: THREE.PointLight; phase: number }> = [];

      for (const prop of maze.props) {
        const pos = gridToWorld(prop.x, prop.y, cs);
        if (prop.kind === 'desk') {
          const set = createVintageDeskAndChairSet();
          set.group.position.set(
            pos.x - Math.sin(prop.rotY) * 1.15,
            0,
            pos.z - Math.cos(prop.rotY) * 1.15
          );
          set.group.rotation.y = prop.rotY + (Math.random() - 0.5) * 0.12;
          scene.add(set.group);
          disposables.push(set);
        } else if (prop.kind === 'papers') {
          const debris = createFallenDebrisCluster();
          debris.group.position.set(pos.x, 0, pos.z);
          scene.add(debris.group);
          disposables.push(debris);
        } else if (prop.kind === 'speaker') {
          const intercom = createWallIntercomModel();
          const wallDist = cs / 2 - 0.032;
          intercom.group.position.set(
            pos.x - Math.sin(prop.rotY) * wallDist,
            2.12,
            pos.z - Math.cos(prop.rotY) * wallDist
          );
          intercom.group.rotation.y = prop.rotY;
          scene.add(intercom.group);
          disposables.push(intercom);
        }
      }

      // Mount 2 eerie ceiling-hung glowing red EXIT signs in mid-to-deep corridors
      const exitCandidates = maze.lightCells.filter((lc) => lc.closeness > 0.35 && lc.closeness < 0.85 && !lc.dead);
      exitCandidates.slice(0, 2).forEach((lc) => {
        const pos = gridToWorld(lc.x, lc.y, cs);
        const exitSign = createExitSignModel();
        exitSign.group.position.set(pos.x, wh - 0.28, pos.z);
        exitSign.group.rotation.y = (lc.x + lc.y) % 2 === 0 ? 0 : Math.PI / 2;
        scene.add(exitSign.group);
        exitSigns.push({ signMat: exitSign.signMat, light: exitSign.light, phase: Math.random() * 6 });
        disposables.push(exitSign);
      });

      // === REAL RECESSED 3D FLUORESCENT TROFFERS (HDR Emissive T8 Tubes -> Real UnrealBloomPass!) ===
      const trofferFactory = createFluorescentTrofferFactory();
      disposables.push(trofferFactory);

      interface LightFixture {
        worldX: number;
        worldZ: number;
        rotY: number;
        closeness: number;
        phase: number;
        dead: boolean;
        tubeMat: THREE.MeshStandardMaterial;
        diffuserMat: THREE.MeshStandardMaterial;
        intensity: number;
      }

      const fixtures: LightFixture[] = [];
      for (const lc of maze.lightCells) {
        const pos = gridToWorld(lc.x, lc.y, cs);
        const rotY = (lc.x + lc.y) % 2 === 0 ? 0 : Math.PI / 2;
        const troffer = trofferFactory.createInstance(lc.dead);
        troffer.group.position.set(pos.x, wh, pos.z);
        troffer.group.rotation.y = rotY;
        scene.add(troffer.group);

        fixtures.push({
          worldX: pos.x,
          worldZ: pos.z,
          rotY,
          closeness: lc.closeness,
          phase: lc.phase,
          dead: lc.dead,
          tubeMat: troffer.tubeMat,
          diffuserMat: troffer.diffuserMat,
          intensity: lc.dead ? 0 : 1
        });
      }

      // === SMOOTH SCULPTED SHADOW WATCHERS ===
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
        new THREE.Vector2(0.22, 0.0),
        new THREE.Vector2(0.18, 0.78),
        new THREE.Vector2(0.15, 1.56),
        new THREE.Vector2(0.24, 2.04),
        new THREE.Vector2(0.10, 2.26),
        new THREE.Vector2(0.15, 2.48),
        new THREE.Vector2(0.10, 2.66),
        new THREE.Vector2(0.0, 2.72)
      ];
      const watcherLatheGeo = new THREE.LatheGeometry(watcherProfile, 24);
      const eyeGeo = new THREE.SphereGeometry(0.016, 12, 12);
      disposables.push(watcherLatheGeo, eyeGeo);

      for (const spot of maze.watcherSpots) {
        const wp = gridToWorld(spot.x, spot.y, cs);
        const lp = gridToWorld(spot.lookX, spot.lookY, cs);
        const group = new THREE.Group();
        group.position.set(wp.x, 0, wp.z);
        group.lookAt(lp.x, 0, lp.z);

        const bodyMat = new THREE.MeshStandardMaterial({
          color: '#040304',
          roughness: 0.96,
          transparent: true,
          opacity: 0.96
        });
        const bodyMesh = new THREE.Mesh(watcherLatheGeo, bodyMat);
        bodyMesh.castShadow = true;
        group.add(bodyMesh);

        const eyeMat = new THREE.MeshStandardMaterial({
          color: '#fff6dc',
          emissive: '#f5e4bc',
          emissiveIntensity: 2.2,
          transparent: true,
          opacity: 0.9,
          toneMapped: false
        });
        const leftEye = new THREE.Mesh(eyeGeo, eyeMat);
        leftEye.position.set(-0.046, 2.5, 0.135);
        const rightEye = new THREE.Mesh(eyeGeo, eyeMat);
        rightEye.position.set(0.046, 2.5, 0.135);
        group.add(leftEye, rightEye);

        disposables.push(bodyMat, eyeMat);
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

      // === GOAL COLLECTIBLE: HIGH-DETAIL HDR VOID RELIC (real UnrealBloomPass glow, ZERO fake cones!) ===
      const goalPos = gridToWorld(maze.goal.x, maze.goal.y, cs);
      const relicGroup = new THREE.Group();
      relicGroup.position.set(goalPos.x, 1.52, goalPos.z);

      const relicCoreGeo = new THREE.IcosahedronGeometry(0.3, 2);
      const relicCoreMat = new THREE.MeshStandardMaterial({
        color: '#180709',
        emissive: '#ff421c',
        emissiveIntensity: 3.4,
        roughness: 0.14,
        metalness: 0.92,
        toneMapped: false
      });
      const relicCore = new THREE.Mesh(relicCoreGeo, relicCoreMat);
      relicGroup.add(relicCore);

      const ringGeo1 = new THREE.TorusGeometry(0.54, 0.018, 20, 72);
      const ringMat1 = new THREE.MeshStandardMaterial({
        color: '#e5b25b',
        emissive: '#ff9633',
        emissiveIntensity: 1.8,
        roughness: 0.22,
        metalness: 0.9,
        toneMapped: false
      });
      const ring1 = new THREE.Mesh(ringGeo1, ringMat1);
      relicGroup.add(ring1);

      const ringGeo2 = new THREE.TorusGeometry(0.72, 0.013, 20, 72);
      const ringMat2 = new THREE.MeshStandardMaterial({
        color: '#b83c26',
        emissive: '#ff3b22',
        emissiveIntensity: 1.5,
        roughness: 0.25,
        metalness: 0.85,
        toneMapped: false
      });
      const ring2 = new THREE.Mesh(ringGeo2, ringMat2);
      relicGroup.add(ring2);

      const emberCount = 52;
      const emberPos = new Float32Array(emberCount * 3);
      for (let i = 0; i < emberCount; i++) {
        const a = (i / emberCount) * Math.PI * 2;
        const r = 0.42 + Math.random() * 0.72;
        emberPos[i * 3] = Math.cos(a) * r;
        emberPos[i * 3 + 1] = (Math.random() - 0.5) * 1.65;
        emberPos[i * 3 + 2] = Math.sin(a) * r;
      }
      const emberGeo = new THREE.BufferGeometry();
      emberGeo.setAttribute('position', new THREE.BufferAttribute(emberPos, 3));
      const emberMat = new THREE.PointsMaterial({
        color: '#ff9e52',
        size: 0.055,
        transparent: true,
        opacity: 0.85,
        blending: THREE.AdditiveBlending,
        depthWrite: false
      });
      const emberPoints = new THREE.Points(emberGeo, emberMat);
      relicGroup.add(emberPoints);

      const relicLight = new THREE.PointLight('#ff4d22', 6.5, 18, 1.4);
      relicLight.castShadow = true;
      relicLight.shadow.mapSize.width = 512;
      relicLight.shadow.mapSize.height = 512;
      relicGroup.add(relicLight);
      scene.add(relicGroup);
      disposables.push(relicCoreGeo, relicCoreMat, ringGeo1, ringMat1, ringGeo2, ringMat2, emberGeo, emberMat);

      // Player, breathing, & haptic heartbeat state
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
      let glitchAmount = 0;
      let hapticHeartbeatTimer = 0;

      camera.position.copy(playerPos);
      camera.rotation.set(currentPitch, currentYaw, 0, 'YXZ');

      const triggerCollect = () => {
        if (collectingRef.current) return;
        collectingRef.current = true;
        setCollecting(true);
        setNearRelic(false);
        triggerHaptic([85, 55, 145]);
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
        composer.setSize(w, h);
        bloomPass.resolution.set(w, h);
      };
      window.addEventListener('resize', onResize);

      // Physical light & fog color ramps
      const colorPastelFog = new THREE.Color('#cfc797');
      const colorSepiaFog = new THREE.Color('#252012');
      const colorVoidFog = new THREE.Color('#040302');
      const colorTmp = new THREE.Color();

      const colorBrightTube = new THREE.Color('#fffef2');
      const colorMurkyTube = new THREE.Color('#c9b263');
      const colorDyingTube = new THREE.Color('#7a411d');
      const colorPanelTmp = new THREE.Color();
      const forwardVec = new THREE.Vector3();
      const toWatcherVec = new THREE.Vector3();

      let animId = 0;
      let prevTime = performance.now();
      let uiSyncAccum = 0;
      let smoothedRightWay = 1;
      let lastCellDist = maze.maxDist;
      let wrongTurnPenalty = 0;

      setSceneReady(true);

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
          const pull = Math.min(1, collectElapsed / 1.5);
          relicGroup.position.lerp(
            new THREE.Vector3(
              playerPos.x - Math.sin(currentYaw) * 0.85,
              playerPos.y - 0.1,
              playerPos.z - Math.cos(currentYaw) * 0.85
            ),
            dt * 4.5
          );
          relicLight.intensity = Math.max(0, 7 * (1 - pull * 1.1));
          hemiLight.intensity = Math.max(0, hemiLight.intensity * (1 - dt * 4));
          flashlight.intensity = Math.max(0, flashlight.intensity * (1 - dt * 5));
          personalBounce.intensity = Math.max(0, personalBounce.intensity * (1 - dt * 5));
          filmPass.uniforms.uBlackout.value = Math.min(1, pull * 1.15);
        }

        // Smooth closeness & subtle physiological breathing
        const rawCloseness = sampleCloseness(maze, playerPos.x, playerPos.z);
        smoothedCloseness += (rawCloseness - smoothedCloseness) * Math.min(1, dt * 2.2);
        const c = smoothedCloseness;

        const breathRate = 1.45 + c * 1.15;
        breathPhase += dt * breathRate;
        const breathWave = Math.sin(breathPhase);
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

        // Smooth Lighting & Fog progression
        const darkT = THREE.MathUtils.clamp((c - 0.12) / 0.88, 0, 1);
        if (darkT < 0.55) {
          colorTmp.copy(colorPastelFog).lerp(colorSepiaFog, darkT / 0.55);
        } else {
          colorTmp.copy(colorSepiaFog).lerp(colorVoidFog, (darkT - 0.55) / 0.45);
        }
        fog.color.copy(colorTmp);
        (scene.background as THREE.Color).copy(colorTmp);
        fog.density = 0.017 + Math.pow(darkT, 1.45) * 0.155;

        if (!collectingRef.current) {
          hemiLight.intensity = Math.max(0.025, 0.96 * Math.pow(1 - darkT, 1.9));
          const flashSputter = darkT > 0.75 && Math.sin(t * 25) * Math.sin(t * 11.7) > 0.88 ? 0.42 : 1.0;
          flashlight.intensity = (darkT > 0.2 ? Math.pow((darkT - 0.2) / 0.8, 1.05) * 3.8 : 0.04) * flashSputter;
          flashlight.target.position.set(breathRoll * 4, -0.14 + breathWave * 0.04, -4);
          personalBounce.intensity = 0.06 + darkT * 0.18;
          bloomPass.strength = 0.46 + darkT * 0.34;
        }

        // Real HDR Emissive Troffers + Real LTC RectAreaLight Pool + Real Hero Shadow SpotLight
        let globalFlickerAvg = 1;
        for (const fx of fixtures) {
          if (fx.dead) {
            fx.intensity = 0;
            fx.tubeMat.emissiveIntensity = 0;
            fx.diffuserMat.emissiveIntensity = 0;
            continue;
          }
          const fxDark = THREE.MathUtils.clamp((fx.closeness - 0.16) / 0.84, 0, 1);
          const microVoltage = 0.97 + 0.03 * Math.sin(t * 7.5 + fx.phase);
          const sputterWave = Math.sin(t * (3.0 + fxDark * 13) + fx.phase) * Math.sin(t * 17.7 + fx.phase * 1.9);
          let level = (1.0 - fxDark * 0.74) * microVoltage;
          if (fxDark > 0.18 && sputterWave > 1.0 - fxDark * 0.52) {
            level *= 0.14 + Math.random() * 0.34;
          }
          if (collectingRef.current) level *= Math.max(0, 1 - collectElapsed * 3.5);
          fx.intensity = Math.max(0, level);

          if (fxDark < 0.55) {
            colorPanelTmp.copy(colorBrightTube).lerp(colorMurkyTube, fxDark / 0.55);
          } else {
            colorPanelTmp.copy(colorMurkyTube).lerp(colorDyingTube, (fxDark - 0.55) / 0.45);
          }
          fx.tubeMat.emissive.copy(colorPanelTmp);
          fx.tubeMat.emissiveIntensity = fx.intensity * 4.4;
          fx.diffuserMat.emissive.copy(colorPanelTmp);
          fx.diffuserMat.emissiveIntensity = fx.intensity * 1.95;
        }

        const scored = fixtures
          .map((fx) => ({
            fx,
            d2: (fx.worldX - playerPos.x) ** 2 + (fx.worldZ - playerPos.z) ** 2
          }))
          .sort((a, b) => a.d2 - b.d2);

        let activeSum = 0;
        let activeCount = 0;
        let heroAssigned = false;

        for (let i = 0; i < RECT_LIGHT_POOL_SIZE; i++) {
          const rl = rectLightPool[i];
          const entry = scored[i];
          if (!entry || entry.fx.dead || entry.fx.intensity <= 0.01) {
            rl.intensity = 0;
            continue;
          }
          const fx = entry.fx;
          const fxDark = THREE.MathUtils.clamp((fx.closeness - 0.16) / 0.84, 0, 1);
          rl.position.set(fx.worldX, wh - 0.08, fx.worldZ);
          rl.rotation.set(-Math.PI / 2, 0, fx.rotY);
          rl.intensity = fx.intensity * (5.6 - fxDark * 3.9);
          if (fxDark < 0.55) {
            rl.color.copy(colorBrightTube).lerp(colorMurkyTube, fxDark / 0.55);
          } else {
            rl.color.copy(colorMurkyTube).lerp(colorDyingTube, (fxDark - 0.55) / 0.45);
          }

          if (!heroAssigned) {
            heroAssigned = true;
            heroCeilingSpot.position.set(fx.worldX, wh - 0.12, fx.worldZ);
            heroCeilingSpot.target.position.set(fx.worldX, 0, fx.worldZ);
            heroCeilingSpot.color.copy(rl.color);
            heroCeilingSpot.intensity = fx.intensity * (3.2 - fxDark * 2.1);
          }

          activeSum += fx.intensity;
          activeCount++;
        }
        if (!heroAssigned) heroCeilingSpot.intensity = 0;
        globalFlickerAvg = activeCount > 0 ? activeSum / activeCount : 0.2;

        // Subtle eerie flicker on ceiling-hung red EXIT signs
        for (const es of exitSigns) {
          const flick = Math.sin(t * 9.3 + es.phase) * Math.sin(t * 23.1 + es.phase) > 0.84 ? 0.35 : 1.0;
          es.signMat.emissiveIntensity = (collectingRef.current ? 0 : 2.6) * flick;
          es.light.intensity = (collectingRef.current ? 0 : 1.5) * flick;
        }

        // Animate Void Relic
        relicCore.rotation.y = t * 0.95;
        relicCore.rotation.x = Math.sin(t * 0.7) * 0.35;
        ring1.rotation.x = t * 0.75;
        ring1.rotation.y = t * 0.5;
        ring2.rotation.y = -t * 0.6;
        ring2.rotation.z = t * 0.45;
        emberPoints.rotation.y = t * 0.38;
        if (!collectingRef.current) {
          relicGroup.position.y = 1.52 + Math.sin(t * 1.9) * 0.13;
          relicLight.intensity = 5.8 + Math.sin(t * 3.6) * 1.4;
          relicCoreMat.emissiveIntensity = 3.2 + Math.sin(t * 3.6) * 0.85;
        }

        // Shadow Watchers (with subtle breathing sway + haptic jolt on encounter)
        camera.getWorldDirection(forwardVec);
        for (const w of watchers) {
          if (w.gone) continue;
          const dist = Math.hypot(w.worldX - playerPos.x, w.worldZ - playerPos.z);
          toWatcherVec.set(w.worldX - playerPos.x, 0, w.worldZ - playerPos.z).normalize();
          const lookingAt = forwardVec.x * toWatcherVec.x + forwardVec.z * toWatcherVec.z;

          if (!w.vanishing) {
            w.group.rotation.z = Math.sin(t * 1.4 + w.worldX) * 0.025;
            if (dist < 7.5 || (dist < 13 && lookingAt > 0.86)) {
              w.vanishing = true;
              glitchAmount = 1.0;
              triggerHaptic([45, 30, 85]);
              if (audioRef.current && !mutedRef.current) {
                audioRef.current.playWatcherSting();
              }
            }
          } else {
            w.vanishProgress += dt * 1.85;
            w.group.position.y = -w.vanishProgress * 0.75;
            w.group.scale.setScalar(Math.max(0.01, 1 - w.vanishProgress * 0.32));
            w.group.traverse((obj) => {
              if (obj instanceof THREE.Mesh && obj.material instanceof THREE.MeshStandardMaterial) {
                obj.material.opacity = Math.max(0, 0.94 * (1 - w.vanishProgress));
              }
            });
            if (w.vanishProgress >= 1) {
              w.gone = true;
              w.group.visible = false;
            }
          }
        }
        glitchAmount = Math.max(0, glitchAmount - dt * 3.8);

        // Hot/Cold Path Check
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

        // Haptic Heartbeat Feedback — starts subtly around closeness 0.30, pounds faster & stronger near the goal!
        if (startedRef.current && !collectingRef.current && c > 0.28) {
          const hbNorm = THREE.MathUtils.clamp((c - 0.28) / 0.72, 0, 1);
          const intervalSec = 1.38 - hbNorm * 0.84; // 1.38s calm -> 0.54s pounding fast!
          hapticHeartbeatTimer += dt;
          if (hapticHeartbeatTimer >= intervalSec) {
            hapticHeartbeatTimer = 0;
            const lubMs = Math.round(22 + hbNorm * 42);
            const gapMs = Math.round(135 - hbNorm * 40);
            const dubMs = Math.round(14 + hbNorm * 28);
            triggerHaptic([lubMs, gapMs, dubMs]);
          }
        }

        // Update GPU Film + Tunnel-Vision Post-Processing Uniforms
        filmPass.uniforms.uTime.value = t;
        filmPass.uniforms.uCloseness.value = c;
        filmPass.uniforms.uBreath.value = breathWave;
        filmPass.uniforms.uGlitch.value = glitchAmount;

        // Goal proximity check & HUD sync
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

        // Realistic Acoustic Audio
        if (audioRef.current && startedRef.current && !mutedRef.current && !collectingRef.current) {
          audioRef.current.update(c, globalFlickerAvg, smoothedRightWay, dt);
        }

        composer.render();
      };

      animId = window.requestAnimationFrame(animate);

      cleanupScene = () => {
        window.cancelAnimationFrame(animId);
        window.removeEventListener('resize', onResize);
        window.removeEventListener('keydown', onKeyDown);
        window.removeEventListener('keyup', onKeyUp);
        canvasEl.removeEventListener('pointerdown', onPointerDown);
        canvasEl.removeEventListener('pointermove', onPointerMove);
        canvasEl.removeEventListener('pointerup', onPointerUpOrCancel);
        canvasEl.removeEventListener('pointercancel', onPointerUpOrCancel);
        triggerHaptic(0);

        disposables.forEach((d) => d.dispose());
        envRT.dispose();
        composer.dispose();
        textures.dispose();
        renderer.dispose();
        if (canvasEl.parentElement === container) {
          container.removeChild(canvasEl);
        }
      };
    };

    void initScene();

    return () => {
      cancelled = true;
      if (cleanupScene) cleanupScene();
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
    // Subtle initial tactile confirmation pulse
    triggerHaptic(24);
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

  return (
    <div
      data-backrooms-exempt="true"
      className="fixed inset-0 z-[200] bg-black select-none overflow-hidden touch-none"
    >
      {/* 3D WebGL PBR + HDR Post-Processed Canvas */}
      <div ref={mountRef} className="absolute inset-0 w-full h-full" />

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
                disabled={!sceneReady}
                className="w-full py-3 px-4 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 disabled:opacity-50 border border-amber-400/60 text-amber-100 font-mono text-sm font-semibold tracking-widest uppercase transition shadow-[0_0_25px_rgba(245,180,60,0.22)]"
              >
                {sceneReady ? 'Step Into The Hallway' : 'Loading Level 0...'}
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
          className="absolute inset-0 z-40 flex flex-col items-center justify-center bg-black/80 transition-opacity duration-1000"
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
