export interface GridPoint {
  x: number;
  y: number;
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
  /** Select visible corridor walls carrying handwritten memories (key: "x,y" -> variant index) */
  scrawledWalls: Map<string, number>;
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
  // Ensure odd dimensions for proper maze corridors & walls
  const W = width % 2 === 0 ? width + 1 : width;
  const H = height % 2 === 0 ? height + 1 : height;
  const cellSize = 4.0;
  const wallHeight = 3.4;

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

  // 3. Carve 2 subtle liminal Backrooms loops/openings (only where it won't trivialize start->goal)
  const candidateWalls: Array<{ x: number; y: number }> = [];
  for (let y = 2; y < H - 2; y++) {
    for (let x = 2; x < W - 2; x++) {
      if (grid[y][x] !== 1) continue;
      // Avoid carving right next to start or goal
      if (Math.abs(x - start.x) + Math.abs(y - start.y) <= 2) continue;
      if (Math.abs(x - goal.x) + Math.abs(y - goal.y) <= 2) continue;

      const horizOpen = grid[y][x - 1] === 0 && grid[y][x + 1] === 0 && grid[y - 1][x] === 1 && grid[y + 1][x] === 1;
      const vertOpen = grid[y - 1][x] === 0 && grid[y + 1][x] === 0 && grid[y][x - 1] === 1 && grid[y][x + 1] === 1;
      if (horizOpen) {
        const diff = Math.abs(distFromStart[y][x - 1] - distFromStart[y][x + 1]);
        if (diff >= 2 && diff <= 6) candidateWalls.push({ x, y });
      } else if (vertOpen) {
        const diff = Math.abs(distFromStart[y - 1][x] - distFromStart[y + 1][x]);
        if (diff >= 2 && diff <= 6) candidateWalls.push({ x, y });
      }
    }
  }
  const toOpen = shuffle(candidateWalls).slice(0, 3);
  for (const w of toOpen) {
    grid[w.y][w.x] = 0;
  }

  // 4. Recompute exact BFS distance field to the Goal
  const distToGoal = bfsDistances(grid, goal);
  const maxDist = Math.max(1, distToGoal[start.y][start.x]);

  // 5. Compute initial camera yaw facing directly down the open hallway from Start
  // In Three.js, camera looks toward -Z when yaw = 0; rotating +yaw turns left (-X), -yaw turns right (+X)
  let startYaw = 0;
  if (grid[start.y][start.x + 1] === 0) {
    startYaw = -Math.PI / 2; // East (+X)
  } else if (grid[start.y + 1][start.x] === 0) {
    startYaw = Math.PI; // South (+Z)
  } else if (grid[start.y - 1][start.x] === 0) {
    startYaw = 0; // North (-Z)
  } else if (grid[start.y][start.x - 1] === 0) {
    startYaw = Math.PI / 2; // West (-X)
  }

  // 6. Place overhead fluorescent fixtures on walkable cells
  const lightCells: BackroomsMaze['lightCells'] = [];
  for (let y = 1; y < H - 1; y++) {
    for (let x = 1; x < W - 1; x++) {
      if (grid[y][x] !== 0) continue;
      const d = distToGoal[y][x];
      const closeness = d >= 0 ? Math.max(0, Math.min(1, 1 - d / maxDist)) : 0;
      const isStart = x === start.x && y === start.y;
      const isGoal = x === goal.x && y === goal.y;
      // Place fixtures in a realistic spaced office-ceiling rhythm
      if (isStart || isGoal || ((x + y) % 2 === 0)) {
        // Deeper cells have higher chance of burned-out / dead fixtures
        const dead = !isStart && !isGoal && closeness > 0.55 && Math.random() < (closeness - 0.45) * 0.8;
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

  // 7. Choose 2-3 eerie corridor watcher spots in deeper passages
  const watcherCandidates: Array<{ x: number; y: number; lookX: number; lookY: number }> = [];
  for (let y = 1; y < H - 1; y++) {
    for (let x = 1; x < W - 1; x++) {
      if (grid[y][x] !== 0) continue;
      if ((x === start.x && y === start.y) || (x === goal.x && y === goal.y)) continue;
      const d = distToGoal[y][x];
      const closeness = d >= 0 ? 1 - d / maxDist : 0;
      if (closeness < 0.35 || closeness > 0.88) continue;

      // Prefer alcoves / straight corridor ends with a clear sightline of 2+ tiles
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

  // 8. Select visible corridor walls throughout the maze to carry handwritten memories & clues
  const scrawlCandidates: Array<{ x: number; y: number; closeness: number }> = [];
  for (let y = 1; y < H - 1; y++) {
    for (let x = 1; x < W - 1; x++) {
      if (grid[y][x] !== 1) continue;
      let maxAdjCloseness = -1;
      for (const [dx, dy] of DIRS) {
        const nx = x + dx;
        const ny = y + dy;
        if (nx >= 0 && nx < W && ny >= 0 && ny < H && distToGoal[ny][nx] >= 0) {
          const c = 1 - distToGoal[ny][nx] / maxDist;
          if (c > maxAdjCloseness) maxAdjCloseness = c;
        }
      }
      if (maxAdjCloseness >= 0.08) {
        scrawlCandidates.push({ x, y, closeness: maxAdjCloseness });
      }
    }
  }
  const scrawledWalls = new Map<string, number>();
  const pickedScrawls = shuffle(scrawlCandidates).slice(0, 18);
  pickedScrawls.forEach((cell, idx) => {
    scrawledWalls.set(`${cell.x},${cell.y}`, idx % 8);
  });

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
    scrawledWalls
  };
}

export function gridToWorld(gx: number, gy: number, cellSize: number): { x: number; z: number } {
  return {
    x: (gx + 0.5) * cellSize,
    z: (gy + 0.5) * cellSize
  };
}

/**
 * Smooth circle-vs-grid collision resolution so the player slides cleanly along walls
 * without snagging on corners or clipping through geometry.
 */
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
          // Rare fallback if center is exactly on wall edge
          px += radius * 0.5;
        }
      }
    }
  }

  return { x: px, z: pz };
}

/**
 * Computes smoothly interpolated closeness (0 = start, 1 = goal) for any world (x, z).
 */
export function sampleCloseness(maze: BackroomsMaze, worldX: number, worldZ: number): number {
  const cs = maze.cellSize;
  const gx = Math.max(0, Math.min(maze.width - 1, Math.floor(worldX / cs)));
  const gy = Math.max(0, Math.min(maze.height - 1, Math.floor(worldZ / cs)));

  let d = maze.distToGoal[gy][gx];
  if (d < 0) {
    // Fallback to nearest walkable neighbor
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

  // Blend cell BFS distance with exact Euclidean proximity inside the final stretch
  const goalPos = gridToWorld(maze.goal.x, maze.goal.y, cs);
  const euclidCells = Math.hypot(worldX - goalPos.x, worldZ - goalPos.z) / cs;
  const effectiveDist = d <= 2 ? Math.min(d, euclidCells) : d;
  return Math.max(0, Math.min(1, 1 - effectiveDist / maze.maxDist));
}

/**
 * Returns the unit horizontal direction vector (dx, dz) pointing along the optimal
 * BFS shortest path from the player's current world position toward the Goal.
 */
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
