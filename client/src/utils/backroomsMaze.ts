export interface GridPoint {
  x: number;
  y: number;
}

export interface PropPlacement {
  x: number;
  y: number;
  /** Facing angle in radians (facing toward the open room) */
  rotY: number;
  kind: 'desk' | 'papers' | 'speaker';
  closeness: number;
}

export interface BackroomsMaze {
  width: number;
  height: number;
  cellSize: number;
  wallHeight: number;
  /** 1 = wall, 0 = walkable floor */
  grid: number[][];
  start: GridPoint;
  goal: GridPoint;
  /** Initial camera yaw (radians) facing directly down the first open corridor */
  startYaw: number;
  /** Shortest-path cell distance from every walkable cell to the goal (-1 for walls) */
  distToGoal: number[][];
  maxDist: number;
  /** Cells that hold ceiling fluorescent fixtures */
  lightCells: Array<{ x: number; y: number; closeness: number; phase: number; dead: boolean }>;
  /** Deep corridor spots for eerie shadow-watcher silhouettes */
  watcherSpots: Array<{ x: number; y: number; lookX: number; lookY: number }>;
  /** Rare walls carrying subtle handwritten notes ("x,y" -> { kind, index }) */
  scrawledWalls: Map<string, { kind: 'deadend' | 'corridor'; index: number }>;
  /** Select clean walls that have 90s beige wall electrical outlets */
  outletWalls: Set<string>;
  /** Abandoned 90s office props (desks, scattered papers/books, wall speakers) */
  props: PropPlacement[];
}

const DIRS: Array<[number, number]> = [
  [0, -1], // North (-Z)
  [1, 0],  // East (+X)
  [0, 1],  // South (+Z)
  [-1, 0]  // West (-X)
];

function shuffle<T>(arr: T[]): T[] {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function bfsDistances(grid: number[][], origin: GridPoint): number[][] {
  const h = grid.length;
  const w = grid[0].length;
  const dist = Array.from({ length: h }, () => Array(w).fill(-1));
  const queue: GridPoint[] = [origin];
  dist[origin.y][origin.x] = 0;

  let head = 0;
  while (head < queue.length) {
    const cur = queue[head++];
    const d = dist[cur.y][cur.x];
    for (const [dx, dy] of DIRS) {
      const nx = cur.x + dx;
      const ny = cur.y + dy;
      if (nx >= 0 && nx < w && ny >= 0 && ny < h && grid[ny][nx] === 0 && dist[ny][nx] === -1) {
        dist[ny][nx] = d + 1;
        queue.push({ x: nx, y: ny });
      }
    }
  }
  return dist;
}

export function generateBackroomsMaze(width = 11, height = 11): BackroomsMaze {
  const W = width % 2 === 0 ? width + 1 : width;
  const H = height % 2 === 0 ? height + 1 : height;
  const cellSize = 4.0;
  const wallHeight = 3.25;

  const grid: number[][] = Array.from({ length: H }, () => Array(W).fill(1));
  const start: GridPoint = { x: 1, y: 1 };
  grid[start.y][start.x] = 0;

  // 1. Recursive backtracker to carve a guaranteed solvable labyrinth
  const stack: GridPoint[] = [start];
  while (stack.length > 0) {
    const cur = stack[stack.length - 1];
    const neighbors = shuffle(DIRS).filter(([dx, dy]) => {
      const nx = cur.x + dx * 2;
      const ny = cur.y + dy * 2;
      return nx > 0 && nx < W - 1 && ny > 0 && ny < H - 1 && grid[ny][nx] === 1;
    });

    if (neighbors.length === 0) {
      stack.pop();
      continue;
    }

    const [dx, dy] = neighbors[0];
    grid[cur.y + dy][cur.x + dx] = 0;
    grid[cur.y + dy * 2][cur.x + dx * 2] = 0;
    stack.push({ x: cur.x + dx * 2, y: cur.y + dy * 2 });
  }

  // 2. Find the farthest walkable cell from Start to place the Goal
  const distFromStart = bfsDistances(grid, start);
  let goal: GridPoint = { x: W - 2, y: H - 2 };
  let bestStartDist = -1;
  for (let y = 1; y < H - 1; y++) {
    for (let x = 1; x < W - 1; x++) {
      if (grid[y][x] === 0 && distFromStart[y][x] > bestStartDist) {
        bestStartDist = distFromStart[y][x];
        goal = { x, y };
      }
    }
  }

  // 3. Carve 2 subtle liminal openings so it feels authentically Backrooms-like (preserving dead ends!)
  const candidateWalls: Array<{ x: number; y: number }> = [];
  for (let y = 2; y < H - 2; y++) {
    for (let x = 2; x < W - 2; x++) {
      if (grid[y][x] !== 1) continue;
      if (Math.abs(x - start.x) + Math.abs(y - start.y) <= 2) continue;
      if (Math.abs(x - goal.x) + Math.abs(y - goal.y) <= 2) continue;

      const horizOpen = grid[y][x - 1] === 0 && grid[y][x + 1] === 0 && grid[y - 1][x] === 1 && grid[y + 1][x] === 1;
      const vertOpen = grid[y - 1][x] === 0 && grid[y + 1][x] === 0 && grid[y][x - 1] === 1 && grid[y][x + 1] === 1;
      if (horizOpen) {
        const diff = Math.abs(distFromStart[y][x - 1] - distFromStart[y][x + 1]);
        if (diff >= 2 && diff <= 5) candidateWalls.push({ x, y });
      } else if (vertOpen) {
        const diff = Math.abs(distFromStart[y - 1][x] - distFromStart[y + 1][x]);
        if (diff >= 2 && diff <= 5) candidateWalls.push({ x, y });
      }
    }
  }
  for (const w of shuffle(candidateWalls).slice(0, 2)) {
    grid[w.y][w.x] = 0;
  }

  // 4. Recompute exact BFS distance field to the Goal
  const distToGoal = bfsDistances(grid, goal);
  const maxDist = Math.max(1, distToGoal[start.y][start.x]);

  // 5. Initial camera yaw facing directly down the open hallway from Start
  let startYaw = 0;
  if (grid[start.y][start.x + 1] === 0) startYaw = -Math.PI / 2;
  else if (grid[start.y + 1][start.x] === 0) startYaw = Math.PI;
  else if (grid[start.y - 1][start.x] === 0) startYaw = 0;
  else if (grid[start.y][start.x - 1] === 0) startYaw = Math.PI / 2;

  // 6. Overhead fluorescent fixtures (dense & bright near start, dying out in the dark half)
  const lightCells: BackroomsMaze['lightCells'] = [];
  for (let y = 1; y < H - 1; y++) {
    for (let x = 1; x < W - 1; x++) {
      if (grid[y][x] !== 0) continue;
      const d = distToGoal[y][x];
      const closeness = d >= 0 ? Math.max(0, Math.min(1, 1 - d / maxDist)) : 0;
      const isStart = x === start.x && y === start.y;
      const isGoal = x === goal.x && y === goal.y;
      if (isStart || isGoal || (x + y) % 2 === 0 || (closeness < 0.25 && (x % 2 === 1 && y % 2 === 1))) {
        const dead = !isStart && !isGoal && closeness > 0.48 && Math.random() < (closeness - 0.38) * 0.9;
        lightCells.push({
          x,
          y,
          closeness,
          phase: Math.random() * Math.PI * 2,
          dead
        });
      }
    }
  }

  // 7. Find true DEAD-END cells (walkable cells with exactly 1 walkable neighbor, excluding start & goal)
  const deadEndWalls: Array<{ wx: number; wy: number; cellX: number; cellY: number; closeness: number }> = [];
  for (let y = 1; y < H - 1; y++) {
    for (let x = 1; x < W - 1; x++) {
      if (grid[y][x] !== 0) continue;
      if ((x === start.x && y === start.y) || (x === goal.x && y === goal.y)) continue;
      const openDirs = DIRS.filter(([dx, dy]) => grid[y + dy][x + dx] === 0);
      if (openDirs.length === 1) {
        // The wall directly opposite the single entrance is the dead-end back wall!
        const [edx, edy] = openDirs[0];
        const wx = x - edx;
        const wy = y - edy;
        if (wx >= 0 && wx < W && wy >= 0 && wy < H && grid[wy][wx] === 1) {
          const d = distToGoal[y][x];
          deadEndWalls.push({
            wx,
            wy,
            cellX: x,
            cellY: y,
            closeness: d >= 0 ? 1 - d / maxDist : 0.5
          });
        }
      }
    }
  }

  // 8. Place RARE, subtle handwritten messages: up to 3 on true dead-end walls + ONLY 2-3 along deeper corridors
  const scrawledWalls = new Map<string, { kind: 'deadend' | 'corridor'; index: number }>();
  shuffle(deadEndWalls).slice(0, 3).forEach((de, idx) => {
    scrawledWalls.set(`${de.wx},${de.wy}`, { kind: 'deadend', index: idx });
  });

  const corridorScrawlCandidates: Array<{ x: number; y: number }> = [];
  for (let y = 1; y < H - 1; y++) {
    for (let x = 1; x < W - 1; x++) {
      if (grid[y][x] !== 1) continue;
      if (scrawledWalls.has(`${x},${y}`)) continue;
      let maxAdjC = -1;
      for (const [dx, dy] of DIRS) {
        const nx = x + dx;
        const ny = y + dy;
        if (nx >= 0 && nx < W && ny >= 0 && ny < H && distToGoal[ny][nx] >= 0) {
          const c = 1 - distToGoal[ny][nx] / maxDist;
          if (c > maxAdjC) maxAdjC = c;
        }
      }
      if (maxAdjC >= 0.22 && maxAdjC <= 0.85) {
        corridorScrawlCandidates.push({ x, y });
      }
    }
  }
  shuffle(corridorScrawlCandidates).slice(0, 3).forEach((w, idx) => {
    scrawledWalls.set(`${w.x},${w.y}`, { kind: 'corridor', index: idx });
  });

  // 9. Select clean bright-area walls to display 90s beige wall electrical outlets (like Screenshot 1!)
  const outletWalls = new Set<string>();
  for (let y = 1; y < H - 1; y++) {
    for (let x = 1; x < W - 1; x++) {
      if (grid[y][x] !== 1 || scrawledWalls.has(`${x},${y}`)) continue;
      let minAdjC = 2;
      for (const [dx, dy] of DIRS) {
        const nx = x + dx;
        const ny = y + dy;
        if (nx >= 0 && nx < W && ny >= 0 && ny < H && distToGoal[ny][nx] >= 0) {
          const c = 1 - distToGoal[ny][nx] / maxDist;
          if (c < minAdjC) minAdjC = c;
        }
      }
      if (minAdjC < 0.45 && Math.random() < 0.28) {
        outletWalls.add(`${x},${y}`);
      }
    }
  }

  // 10. Place eerie abandoned office props (desks, scattered papers/books, wall speakers) in mid-to-deep rooms
  const props: PropPlacement[] = [];
  const usedPropCells = new Set<string>([`${start.x},${start.y}`, `${goal.x},${goal.y}`]);

  // Desks pushed neatly against the back wall of deeper alcoves / corners (never blocking hallways!)
  for (const de of shuffle(deadEndWalls)) {
    if (props.filter((p) => p.kind === 'desk').length >= 3) break;
    if (usedPropCells.has(`${de.cellX},${de.cellY}`)) continue;
    const dx = de.cellX - de.wx;
    const dy = de.cellY - de.wy;
    const rotY = Math.atan2(dx, dy);
    props.push({ x: de.cellX, y: de.cellY, rotY, kind: 'desk', closeness: de.closeness });
    usedPropCells.add(`${de.cellX},${de.cellY}`);
  }

  // Scattered papers/books & wall intercom speakers in deeper corridors (closeness >= 0.38)
  const deepCells: Array<{ x: number; y: number; closeness: number; wallRotY: number }> = [];
  for (let y = 1; y < H - 1; y++) {
    for (let x = 1; x < W - 1; x++) {
      if (grid[y][x] !== 0 || usedPropCells.has(`${x},${y}`)) continue;
      const d = distToGoal[y][x];
      const closeness = d >= 0 ? 1 - d / maxDist : 0;
      if (closeness < 0.35) continue;
      const adjWall = DIRS.find(([dx, dy]) => grid[y + dy][x + dx] === 1);
      if (adjWall) {
        const rotY = Math.atan2(-adjWall[0], -adjWall[1]);
        deepCells.push({ x, y, closeness, wallRotY: rotY });
      }
    }
  }
  const shuffledDeep = shuffle(deepCells);
  shuffledDeep.slice(0, 6).forEach((cell) => {
    props.push({ x: cell.x, y: cell.y, rotY: Math.random() * Math.PI * 2, kind: 'papers', closeness: cell.closeness });
  });
  shuffledDeep.slice(6, 11).forEach((cell) => {
    props.push({ x: cell.x, y: cell.y, rotY: cell.wallRotY, kind: 'speaker', closeness: cell.closeness });
  });

  // 11. Choose 2-3 eerie corridor watcher spots in deeper passages
  const watcherCandidates: Array<{ x: number; y: number; lookX: number; lookY: number }> = [];
  for (let y = 1; y < H - 1; y++) {
    for (let x = 1; x < W - 1; x++) {
      if (grid[y][x] !== 0) continue;
      if ((x === start.x && y === start.y) || (x === goal.x && y === goal.y)) continue;
      const d = distToGoal[y][x];
      const closeness = d >= 0 ? 1 - d / maxDist : 0;
      if (closeness < 0.38 || closeness > 0.9) continue;

      for (const [dx, dy] of DIRS) {
        if (
          x + dx * 2 >= 0 && x + dx * 2 < W &&
          y + dy * 2 >= 0 && y + dy * 2 < H &&
          grid[y + dy][x + dx] === 0 &&
          grid[y + dy * 2][x + dx * 2] === 0
        ) {
          watcherCandidates.push({ x, y, lookX: x + dx, lookY: y + dy });
          break;
        }
      }
    }
  }
  const watcherSpots = shuffle(watcherCandidates).slice(0, 3);

  return {
    width: W,
    height: H,
    cellSize,
    wallHeight,
    grid,
    start,
    goal,
    startYaw,
    distToGoal,
    maxDist,
    lightCells,
    watcherSpots,
    scrawledWalls,
    outletWalls,
    props
  };
}

export function gridToWorld(gx: number, gy: number, cellSize: number): { x: number; z: number } {
  return {
    x: (gx + 0.5) * cellSize,
    z: (gy + 0.5) * cellSize
  };
}

export function resolveCircleMazeCollision(
  maze: BackroomsMaze,
  x: number,
  z: number,
  radius: number
): { x: number; z: number } {
  let px = x;
  let pz = z;
  const cs = maze.cellSize;

  const minGx = Math.max(0, Math.floor((px - radius) / cs));
  const maxGx = Math.min(maze.width - 1, Math.floor((px + radius) / cs));
  const minGy = Math.max(0, Math.floor((pz - radius) / cs));
  const maxGy = Math.min(maze.height - 1, Math.floor((pz + radius) / cs));

  for (let gy = minGy; gy <= maxGy; gy++) {
    for (let gx = minGx; gx <= maxGx; gx++) {
      if (maze.grid[gy][gx] !== 1) continue;

      const rx0 = gx * cs;
      const rx1 = (gx + 1) * cs;
      const rz0 = gy * cs;
      const rz1 = (gy + 1) * cs;

      const closestX = Math.max(rx0, Math.min(px, rx1));
      const closestZ = Math.max(rz0, Math.min(pz, rz1));

      const dx = px - closestX;
      const dz = pz - closestZ;
      const distSq = dx * dx + dz * dz;

      if (distSq < radius * radius) {
        const dist = Math.sqrt(distSq);
        if (dist > 0.0001) {
          const overlap = radius - dist;
          px += (dx / dist) * overlap;
          pz += (dz / dist) * overlap;
        } else {
          px += radius * 0.5;
        }
      }
    }
  }

  return { x: px, z: pz };
}

export function sampleCloseness(maze: BackroomsMaze, worldX: number, worldZ: number): number {
  const cs = maze.cellSize;
  const gx = Math.max(0, Math.min(maze.width - 1, Math.floor(worldX / cs)));
  const gy = Math.max(0, Math.min(maze.height - 1, Math.floor(worldZ / cs)));

  let d = maze.distToGoal[gy][gx];
  if (d < 0) {
    for (const [dx, dy] of DIRS) {
      const nx = gx + dx;
      const ny = gy + dy;
      if (nx >= 0 && nx < maze.width && ny >= 0 && ny < maze.height && maze.distToGoal[ny][nx] >= 0) {
        d = maze.distToGoal[ny][nx];
        break;
      }
    }
  }
  if (d < 0) return 0;

  const goalPos = gridToWorld(maze.goal.x, maze.goal.y, cs);
  const euclidCells = Math.hypot(worldX - goalPos.x, worldZ - goalPos.z) / cs;
  const effectiveDist = d <= 2 ? Math.min(d, euclidCells) : d;
  return Math.max(0, Math.min(1, 1 - effectiveDist / maze.maxDist));
}

export function getOptimalGoalDirection(
  maze: BackroomsMaze,
  worldX: number,
  worldZ: number
): { dx: number; dz: number; cellDist: number } {
  const cs = maze.cellSize;
  const gx = Math.max(0, Math.min(maze.width - 1, Math.floor(worldX / cs)));
  const gy = Math.max(0, Math.min(maze.height - 1, Math.floor(worldZ / cs)));
  const curDist = maze.distToGoal[gy][gx];

  const goalWorld = gridToWorld(maze.goal.x, maze.goal.y, cs);
  if (curDist <= 1) {
    const dx = goalWorld.x - worldX;
    const dz = goalWorld.z - worldZ;
    const len = Math.hypot(dx, dz) || 1;
    return { dx: dx / len, dz: dz / len, cellDist: Math.max(0, curDist) };
  }

  let bestNx = gx;
  let bestNy = gy;
  let bestDist = curDist >= 0 ? curDist : Infinity;

  for (const [ox, oy] of DIRS) {
    const nx = gx + ox;
    const ny = gy + oy;
    if (nx >= 0 && nx < maze.width && ny >= 0 && ny < maze.height) {
      const nd = maze.distToGoal[ny][nx];
      if (nd >= 0 && nd < bestDist) {
        bestDist = nd;
        bestNx = nx;
        bestNy = ny;
      }
    }
  }

  const target = gridToWorld(bestNx, bestNy, cs);
  const dx = target.x - worldX;
  const dz = target.z - worldZ;
  const len = Math.hypot(dx, dz) || 1;
  return { dx: dx / len, dz: dz / len, cellDist: curDist >= 0 ? curDist : maze.maxDist };
}
