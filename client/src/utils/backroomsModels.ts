import * as THREE from 'three';

export interface ModelResources {
  dispose: () => void;
}

/**
 * Helper that tracks geometries and materials created for a model group so cleanup is leak-free.
 */
class ResourceTracker {
  private geos: THREE.BufferGeometry[] = [];
  private mats: THREE.Material[] = [];
  private texs: THREE.Texture[] = [];

  geo<T extends THREE.BufferGeometry>(g: T): T {
    this.geos.push(g);
    return g;
  }

  mat<T extends THREE.Material>(m: T): T {
    this.mats.push(m);
    return m;
  }

  tex<T extends THREE.Texture>(t: T): T {
    this.texs.push(t);
    return t;
  }

  dispose(): void {
    this.geos.forEach((g) => g.dispose());
    this.mats.forEach((m) => m.dispose());
    this.texs.forEach((t) => t.dispose());
  }
}

/**
 * Real 3D recessed fluorescent ceiling troffer with aluminum frame, recessed cavity,
 * dual T8 glass tubes (HDR emissive for real UnrealBloomPass glow), and louver ribs.
 */
export function createFluorescentTrofferFactory() {
  const tracker = new ResourceTracker();

  const frameGeo = tracker.geo(new THREE.BoxGeometry(1.48, 0.055, 0.68));
  const cavityGeo = tracker.geo(new THREE.BoxGeometry(1.36, 0.04, 0.56));
  const tubeGeo = tracker.geo(new THREE.CylinderGeometry(0.028, 0.028, 1.3, 14));
  const diffuserGeo = tracker.geo(new THREE.PlaneGeometry(1.38, 0.58));
  const ribGeo = tracker.geo(new THREE.BoxGeometry(0.014, 0.02, 0.58));

  const frameMat = tracker.mat(
    new THREE.MeshStandardMaterial({
      color: '#c8c3b2',
      roughness: 0.42,
      metalness: 0.55
    })
  );
  const cavityMat = tracker.mat(
    new THREE.MeshStandardMaterial({
      color: '#22211d',
      roughness: 0.65,
      metalness: 0.2
    })
  );
  const ribMat = tracker.mat(
    new THREE.MeshStandardMaterial({
      color: '#8f8b7a',
      roughness: 0.48,
      metalness: 0.45
    })
  );

  return {
    createInstance(dead: boolean) {
      const group = new THREE.Group();

      const frame = new THREE.Mesh(frameGeo, frameMat);
      frame.position.y = -0.02;
      group.add(frame);

      const cavity = new THREE.Mesh(cavityGeo, cavityMat);
      cavity.position.y = -0.032;
      group.add(cavity);

      // Dual HDR emissive T8 fluorescent glass tubes
      const tubeMat = tracker.mat(
        new THREE.MeshStandardMaterial({
          color: dead ? '#3d3c36' : '#ffffff',
          emissive: dead ? '#000000' : '#fffdf0',
          emissiveIntensity: dead ? 0 : 4.2,
          roughness: 0.18,
          metalness: 0.05,
          toneMapped: false
        })
      );

      for (const zOff of [-0.14, 0.14]) {
        const tube = new THREE.Mesh(tubeGeo, tubeMat);
        tube.rotation.z = Math.PI / 2;
        tube.position.set(0, -0.044, zOff);
        group.add(tube);
      }

      // Frosted prismatic acrylic diffuser lens below the tubes
      const diffuserMat = tracker.mat(
        new THREE.MeshStandardMaterial({
          color: dead ? '#2a2923' : '#fffdf4',
          emissive: dead ? '#000000' : '#fffbe6',
          emissiveIntensity: dead ? 0 : 2.1,
          roughness: 0.32,
          metalness: 0.05,
          transparent: true,
          opacity: dead ? 0.68 : 0.86,
          toneMapped: false
        })
      );
      const diffuser = new THREE.Mesh(diffuserGeo, diffuserMat);
      diffuser.rotation.x = Math.PI / 2;
      diffuser.position.y = -0.052;
      group.add(diffuser);

      // Thin architectural parabolic louver cross-ribs
      for (const xOff of [-0.44, 0, 0.44]) {
        const rib = new THREE.Mesh(ribGeo, ribMat);
        rib.position.set(xOff, -0.056, 0);
        group.add(rib);
      }

      return { group, tubeMat, diffuserMat };
    },
    dispose: () => tracker.dispose()
  };
}

/**
 * Real 3D beige 1990s electrical wall outlet faceplate with recessed dual sockets.
 */
export function createWallOutletFactory() {
  const tracker = new ResourceTracker();

  const plateGeo = tracker.geo(new THREE.BoxGeometry(0.11, 0.16, 0.012));
  const socketGeo = tracker.geo(new THREE.CylinderGeometry(0.022, 0.022, 0.015, 16));
  const slotGeo = tracker.geo(new THREE.BoxGeometry(0.005, 0.015, 0.018));
  const screwGeo = tracker.geo(new THREE.CylinderGeometry(0.004, 0.004, 0.016, 8));

  const plateMat = tracker.mat(
    new THREE.MeshStandardMaterial({ color: '#cfc699', roughness: 0.42, metalness: 0.05 })
  );
  const socketMat = tracker.mat(
    new THREE.MeshStandardMaterial({ color: '#bdb488', roughness: 0.55, metalness: 0.05 })
  );
  const slotMat = tracker.mat(new THREE.MeshStandardMaterial({ color: '#1b1912', roughness: 0.9 }));
  const screwMat = tracker.mat(new THREE.MeshStandardMaterial({ color: '#9c9470', roughness: 0.35, metalness: 0.7 }));

  return {
    createInstance() {
      const g = new THREE.Group();
      const plate = new THREE.Mesh(plateGeo, plateMat);
      g.add(plate);

      for (const yOff of [-0.036, 0.036]) {
        const sock = new THREE.Mesh(socketGeo, socketMat);
        sock.rotation.x = Math.PI / 2;
        sock.position.set(0, yOff, 0.002);
        g.add(sock);

        const s1 = new THREE.Mesh(slotGeo, slotMat);
        s1.position.set(-0.009, yOff + 0.003, 0.004);
        const s2 = new THREE.Mesh(slotGeo, slotMat);
        s2.position.set(0.009, yOff + 0.003, 0.004);
        g.add(s1, s2);
      }

      const screw = new THREE.Mesh(screwGeo, screwMat);
      screw.rotation.x = Math.PI / 2;
      screw.position.set(0, 0, 0.003);
      g.add(screw);
      return g;
    },
    dispose: () => tracker.dispose()
  };
}

/**
 * Detailed 1990s vintage office desk with beveled laminate top, open drawer with manila folders,
 * dusty beige CRT computer monitor, mechanical keyboard, and swivel office chair!
 */
export function createVintageDeskAndChairSet(): {
  group: THREE.Group;
  dispose: () => void;
} {
  const tracker = new ResourceTracker();
  const group = new THREE.Group();

  const deskTopMat = tracker.mat(
    new THREE.MeshStandardMaterial({ color: '#5c4d36', roughness: 0.62, metalness: 0.06 })
  );
  const deskMetalMat = tracker.mat(
    new THREE.MeshStandardMaterial({ color: '#2b2822', roughness: 0.58, metalness: 0.35 })
  );
  const chromeMat = tracker.mat(
    new THREE.MeshStandardMaterial({ color: '#9d988c', roughness: 0.25, metalness: 0.85 })
  );
  const beigePlasticMat = tracker.mat(
    new THREE.MeshStandardMaterial({ color: '#b5ab8a', roughness: 0.52, metalness: 0.04 })
  );
  const crtGlassMat = tracker.mat(
    new THREE.MeshStandardMaterial({
      color: '#121a16',
      roughness: 0.12,
      metalness: 0.25
    })
  );
  const folderMat = tracker.mat(
    new THREE.MeshStandardMaterial({ color: '#cbb982', roughness: 0.88 })
  );
  const chairFabricMat = tracker.mat(
    new THREE.MeshStandardMaterial({ color: '#383229', roughness: 0.92 })
  );

  // --- DESK ---
  const desk = new THREE.Group();

  // Desktop slab + rounded front bullnose edge
  const top = new THREE.Mesh(tracker.geo(new THREE.BoxGeometry(1.52, 0.055, 0.76)), deskTopMat);
  top.position.y = 0.76;
  top.castShadow = true;
  top.receiveShadow = true;
  desk.add(top);

  const bullnose = new THREE.Mesh(tracker.geo(new THREE.CylinderGeometry(0.0275, 0.0275, 1.52, 14)), deskTopMat);
  bullnose.rotation.z = Math.PI / 2;
  bullnose.position.set(0, 0.76, 0.38);
  desk.add(bullnose);

  // Rear modesty panel
  const modesty = new THREE.Mesh(tracker.geo(new THREE.BoxGeometry(1.42, 0.44, 0.03)), deskMetalMat);
  modesty.position.set(0, 0.52, -0.32);
  modesty.castShadow = true;
  desk.add(modesty);

  // Left drawer pedestal (3 drawers, bottom one pulled slightly ajar with folders!)
  const pedestal = new THREE.Mesh(tracker.geo(new THREE.BoxGeometry(0.48, 0.71, 0.68)), deskMetalMat);
  pedestal.position.set(-0.48, 0.37, -0.02);
  pedestal.castShadow = true;
  pedestal.receiveShadow = true;
  desk.add(pedestal);

  const drawerFaceGeo = tracker.geo(new THREE.BoxGeometry(0.44, 0.18, 0.03));
  const handleGeo = tracker.geo(new THREE.CylinderGeometry(0.008, 0.008, 0.13, 10));
  [0.58, 0.37].forEach((y) => {
    const face = new THREE.Mesh(drawerFaceGeo, deskTopMat);
    face.position.set(-0.48, y, 0.33);
    face.castShadow = true;
    desk.add(face);
    const handle = new THREE.Mesh(handleGeo, chromeMat);
    handle.rotation.z = Math.PI / 2;
    handle.position.set(-0.48, y, 0.355);
    desk.add(handle);
  });

  // Pulled-out lower drawer with manila folders sticking out
  const openDrawer = new THREE.Group();
  openDrawer.position.set(-0.48, 0.16, 0.45);
  const odBox = new THREE.Mesh(tracker.geo(new THREE.BoxGeometry(0.43, 0.18, 0.38)), deskMetalMat);
  odBox.castShadow = true;
  openDrawer.add(odBox);
  const odFace = new THREE.Mesh(drawerFaceGeo, deskTopMat);
  odFace.position.z = 0.19;
  openDrawer.add(odFace);
  const odHandle = new THREE.Mesh(handleGeo, chromeMat);
  odHandle.rotation.z = Math.PI / 2;
  odHandle.position.z = 0.215;
  openDrawer.add(odHandle);
  for (let i = 0; i < 3; i++) {
    const f = new THREE.Mesh(tracker.geo(new THREE.BoxGeometry(0.32, 0.012, 0.24)), folderMat);
    f.position.set((i - 1) * 0.03, 0.095 + i * 0.014, 0.01);
    f.rotation.y = (i - 1) * 0.12;
    openDrawer.add(f);
  }
  desk.add(openDrawer);

  // Right tubular steel legs
  const legGeo = tracker.geo(new THREE.CylinderGeometry(0.022, 0.022, 0.73, 12));
  for (const zOff of [-0.3, 0.3]) {
    const leg = new THREE.Mesh(legGeo, deskMetalMat);
    leg.position.set(0.68, 0.365, zOff);
    leg.castShadow = true;
    desk.add(leg);
  }
  const crossbar = new THREE.Mesh(tracker.geo(new THREE.CylinderGeometry(0.016, 0.016, 0.6, 10)), deskMetalMat);
  crossbar.rotation.x = Math.PI / 2;
  crossbar.position.set(0.68, 0.14, 0);
  desk.add(crossbar);

  // --- 1990s BEIGE CRT MONITOR & KEYBOARD ON DESK ---
  const crt = new THREE.Group();
  crt.position.set(0.18, 0.79, -0.1);
  crt.rotation.y = -0.22;

  const standBase = new THREE.Mesh(tracker.geo(new THREE.CylinderGeometry(0.14, 0.17, 0.04, 18)), beigePlasticMat);
  standBase.position.y = 0.02;
  crt.add(standBase);
  const standNeck = new THREE.Mesh(tracker.geo(new THREE.CylinderGeometry(0.06, 0.08, 0.06, 14)), beigePlasticMat);
  standNeck.position.y = 0.06;
  crt.add(standNeck);
  const bezel = new THREE.Mesh(tracker.geo(new THREE.BoxGeometry(0.42, 0.36, 0.18)), beigePlasticMat);
  bezel.position.set(0, 0.26, 0.02);
  bezel.castShadow = true;
  crt.add(bezel);
  const rearTube = new THREE.Mesh(tracker.geo(new THREE.BoxGeometry(0.32, 0.27, 0.24)), beigePlasticMat);
  rearTube.position.set(0, 0.26, -0.16);
  rearTube.castShadow = true;
  crt.add(rearTube);
  const screen = new THREE.Mesh(tracker.geo(new THREE.BoxGeometry(0.34, 0.27, 0.015)), crtGlassMat);
  screen.position.set(0, 0.265, 0.108);
  crt.add(screen);
  desk.add(crt);

  // Mechanical 90s keyboard slightly askew
  const kb = new THREE.Mesh(tracker.geo(new THREE.BoxGeometry(0.44, 0.026, 0.16)), beigePlasticMat);
  kb.position.set(0.16, 0.8, 0.18);
  kb.rotation.y = -0.1;
  kb.rotation.x = 0.07;
  kb.castShadow = true;
  desk.add(kb);

  // --- SWIVEL 1990s OFFICE CHAIR (pushed slightly back & turned) ---
  const chair = new THREE.Group();
  chair.position.set(0.26, 0, 0.78);
  chair.rotation.y = Math.PI + 0.42;

  const pole = new THREE.Mesh(tracker.geo(new THREE.CylinderGeometry(0.026, 0.032, 0.42, 14)), chromeMat);
  pole.position.y = 0.25;
  pole.castShadow = true;
  chair.add(pole);

  // 5-star caster base
  const spokeGeo = tracker.geo(new THREE.BoxGeometry(0.32, 0.028, 0.038));
  const wheelGeo = tracker.geo(new THREE.CylinderGeometry(0.026, 0.026, 0.022, 12));
  for (let i = 0; i < 5; i++) {
    const angle = (i / 5) * Math.PI * 2;
    const spoke = new THREE.Mesh(spokeGeo, deskMetalMat);
    spoke.position.set(Math.cos(angle) * 0.15, 0.06, Math.sin(angle) * 0.15);
    spoke.rotation.y = -angle;
    chair.add(spoke);

    const wheel = new THREE.Mesh(wheelGeo, deskMetalMat);
    wheel.rotation.z = Math.PI / 2;
    wheel.position.set(Math.cos(angle) * 0.29, 0.026, Math.sin(angle) * 0.29);
    chair.add(wheel);
  }

  // Cushioned seat + curved backrest
  const seat = new THREE.Mesh(tracker.geo(new THREE.BoxGeometry(0.46, 0.075, 0.44)), chairFabricMat);
  seat.position.y = 0.47;
  seat.castShadow = true;
  seat.receiveShadow = true;
  chair.add(seat);

  const spine = new THREE.Mesh(tracker.geo(new THREE.BoxGeometry(0.05, 0.42, 0.03)), deskMetalMat);
  spine.position.set(0, 0.67, -0.22);
  spine.rotation.x = -0.12;
  chair.add(spine);

  const backrest = new THREE.Mesh(tracker.geo(new THREE.BoxGeometry(0.44, 0.36, 0.07)), chairFabricMat);
  backrest.position.set(0, 0.84, -0.23);
  backrest.rotation.x = -0.1;
  backrest.castShadow = true;
  chair.add(backrest);

  group.add(desk, chair);
  return { group, dispose: () => tracker.dispose() };
}

/**
 * Detailed 3D wall-mounted 1990s PA intercom speaker with louvered metallic grille.
 */
export function createWallIntercomModel(): { group: THREE.Group; dispose: () => void } {
  const tracker = new ResourceTracker();
  const group = new THREE.Group();

  const housingMat = tracker.mat(
    new THREE.MeshStandardMaterial({ color: '#d4cfc0', roughness: 0.55, metalness: 0.12 })
  );
  const grillMat = tracker.mat(
    new THREE.MeshStandardMaterial({ color: '#585447', roughness: 0.72, metalness: 0.35 })
  );
  const ledMat = tracker.mat(
    new THREE.MeshStandardMaterial({
      color: '#ff2b1c',
      emissive: '#ff2414',
      emissiveIntensity: 2.2,
      toneMapped: false
    })
  );

  const box = new THREE.Mesh(tracker.geo(new THREE.BoxGeometry(0.36, 0.36, 0.065)), housingMat);
  box.castShadow = true;
  group.add(box);

  const grill = new THREE.Mesh(tracker.geo(new THREE.CylinderGeometry(0.115, 0.115, 0.02, 28)), grillMat);
  grill.rotation.x = Math.PI / 2;
  grill.position.z = 0.032;
  group.add(grill);

  // Horizontal grille louver slats
  const slatGeo = tracker.geo(new THREE.BoxGeometry(0.21, 0.01, 0.012));
  for (let i = -3; i <= 3; i++) {
    const slat = new THREE.Mesh(slatGeo, housingMat);
    slat.position.set(0, i * 0.026, 0.041);
    group.add(slat);
  }

  // Tiny dim red power indicator LED
  const led = new THREE.Mesh(tracker.geo(new THREE.SphereGeometry(0.008, 10, 10)), ledMat);
  led.position.set(0.13, -0.13, 0.036);
  group.add(led);

  return { group, dispose: () => tracker.dispose() };
}

/**
 * Glowing 1990s ceiling-hung red "EXIT" sign with real HDR emissive bloom & subtle crimson PointLight!
 */
export function createExitSignModel(): {
  group: THREE.Group;
  signMat: THREE.MeshStandardMaterial;
  light: THREE.PointLight;
  dispose: () => void;
} {
  const tracker = new ResourceTracker();
  const group = new THREE.Group();

  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#1b0403';
  ctx.fillRect(0, 0, 512, 256);
  ctx.strokeStyle = '#ff2a1a';
  ctx.lineWidth = 10;
  ctx.strokeRect(18, 18, 476, 220);
  ctx.fillStyle = '#ff2d1c';
  ctx.font = 'bold 148px "Arial Black", Impact, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('EXIT', 256, 134);

  const signTex = tracker.tex(new THREE.CanvasTexture(canvas));
  signTex.colorSpace = THREE.SRGBColorSpace;

  const housingMat = tracker.mat(
    new THREE.MeshStandardMaterial({ color: '#bdb8a6', roughness: 0.45, metalness: 0.4 })
  );
  const signMat = tracker.mat(
    new THREE.MeshStandardMaterial({
      map: signTex,
      emissiveMap: signTex,
      emissive: '#ff2818',
      emissiveIntensity: 2.6,
      roughness: 0.25,
      toneMapped: false
    })
  );

  // Mounting rod from ceiling
  const rod = new THREE.Mesh(tracker.geo(new THREE.CylinderGeometry(0.015, 0.015, 0.16, 10)), housingMat);
  rod.position.y = 0.2;
  group.add(rod);

  const body = new THREE.Mesh(tracker.geo(new THREE.BoxGeometry(0.62, 0.28, 0.09)), housingMat);
  group.add(body);

  const faceGeo = tracker.geo(new THREE.PlaneGeometry(0.56, 0.23));
  const front = new THREE.Mesh(faceGeo, signMat);
  front.position.z = 0.047;
  const back = new THREE.Mesh(faceGeo, signMat);
  back.rotation.y = Math.PI;
  back.position.z = -0.047;
  group.add(front, back);

  const light = new THREE.PointLight('#ff2e1c', 1.4, 7.5, 1.8);
  light.position.set(0, -0.18, 0);
  group.add(light);

  return { group, signMat, light, dispose: () => tracker.dispose() };
}

/**
 * Fallen broken acoustic ceiling tile + scattered curled papers & hardcover books on the carpet.
 */
export function createFallenDebrisCluster(): { group: THREE.Group; dispose: () => void } {
  const tracker = new ResourceTracker();
  const group = new THREE.Group();

  const tileMat = tracker.mat(new THREE.MeshStandardMaterial({ color: '#9c9472', roughness: 0.96 }));
  const paperMat = tracker.mat(new THREE.MeshStandardMaterial({ color: '#d4ccb0', roughness: 0.92, side: THREE.DoubleSide }));
  const bookMat1 = tracker.mat(new THREE.MeshStandardMaterial({ color: '#4d3a2c', roughness: 0.85 }));
  const bookMat2 = tracker.mat(new THREE.MeshStandardMaterial({ color: '#2b3942', roughness: 0.85 }));

  // Fallen broken ceiling panel
  const brokenTile = new THREE.Mesh(tracker.geo(new THREE.BoxGeometry(0.62, 0.025, 0.56)), tileMat);
  brokenTile.position.set((Math.random() - 0.5) * 0.6, 0.014, (Math.random() - 0.5) * 0.6);
  brokenTile.rotation.y = Math.random() * Math.PI;
  brokenTile.receiveShadow = true;
  brokenTile.castShadow = true;
  group.add(brokenTile);

  // Slightly curled sheets of paper
  const sheetGeo = tracker.geo(new THREE.PlaneGeometry(0.22, 0.29, 4, 4));
  const posAttr = sheetGeo.attributes.position;
  for (let i = 0; i < posAttr.count; i++) {
    const px = posAttr.getX(i);
    posAttr.setZ(i, px * px * 0.55); // gentle realistic curl!
  }
  sheetGeo.computeVertexNormals();

  for (let i = 0; i < 6; i++) {
    const sheet = new THREE.Mesh(sheetGeo, paperMat);
    sheet.rotation.x = -Math.PI / 2;
    sheet.rotation.z = Math.random() * Math.PI * 2;
    sheet.position.set((Math.random() - 0.5) * 2.1, 0.008 + i * 0.001, (Math.random() - 0.5) * 2.1);
    sheet.receiveShadow = true;
    group.add(sheet);
  }

  // Scattered dusty hardcover manuals
  const bookGeo = tracker.geo(new THREE.BoxGeometry(0.24, 0.036, 0.32));
  for (let i = 0; i < 3; i++) {
    const book = new THREE.Mesh(bookGeo, i % 2 === 0 ? bookMat1 : bookMat2);
    book.position.set((Math.random() - 0.5) * 1.9, 0.019, (Math.random() - 0.5) * 1.9);
    book.rotation.y = Math.random() * Math.PI * 2;
    book.castShadow = true;
    book.receiveShadow = true;
    group.add(book);
  }

  return { group, dispose: () => tracker.dispose() };
}
