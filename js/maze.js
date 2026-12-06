/**
 * Procedural 3D Maze Generator & Pathfinder
 * Grid representation: 1 = wall, 0 = floor
 */

const DIRS = [
  { dx: 0, dz: -1 }, // North (-Z)
  { dx: 1, dz: 0 },  // East  (+X)
  { dx: 0, dz: 1 },  // South (+Z)
  { dx: -1, dz: 0 }, // West  (-X)
];

function shuffle(arr) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

/**
 * Generates an odd-sized maze grid with start, farthest exit, and collectible relics.
 * @param {number} size Odd grid dimension (e.g. 9, 13, 17)
 * @param {number} relicCount Number of collectible relics to place
 */
export function generateMaze(size, relicCount = 3) {
  const n = size % 2 === 0 ? size + 1 : size;
  const grid = Array.from({ length: n }, () => new Uint8Array(n).fill(1));

  const start = { x: 1, z: 1 };
  grid[start.z][start.x] = 0;

  // Iterative Recursive Backtracker (DFS)
  const stack = [start];
  while (stack.length > 0) {
    const curr = stack[stack.length - 1];
    const candidates = [];

    for (const d of DIRS) {
      const nx = curr.x + d.dx * 2;
      const nz = curr.z + d.dz * 2;
      if (nx > 0 && nx < n - 1 && nz > 0 && nz < n - 1 && grid[nz][nx] === 1) {
        candidates.push({ nx, nz, wx: curr.x + d.dx, wz: curr.z + d.dz });
      }
    }

    if (candidates.length > 0) {
      const next = candidates[Math.floor(Math.random() * candidates.length)];
      grid[next.wz][next.wx] = 0;
      grid[next.nz][next.nx] = 0;
      stack.push({ x: next.nx, z: next.nz });
    } else {
      stack.pop();
    }
  }

  // Braid ~10% of dead-ends to create subtle loops and richer navigation
  const deadEnds = [];
  for (let z = 1; z < n - 1; z += 2) {
    for (let x = 1; x < n - 1; x += 2) {
      if (x === start.x && z === start.z) continue;
      let wallNeighbors = [];
      let openCount = 0;
      for (const d of DIRS) {
        const wx = x + d.dx;
        const wz = z + d.dz;
        const nx = x + d.dx * 2;
        const nz = z + d.dz * 2;
        if (grid[wz][wx] === 0) {
          openCount++;
        } else if (nx > 0 && nx < n - 1 && nz > 0 && nz < n - 1) {
          wallNeighbors.push({ wx, wz });
        }
      }
      if (openCount === 1 && wallNeighbors.length > 0) {
        deadEnds.push({ x, z, wallNeighbors });
      }
    }
  }

  shuffle(deadEnds);
  const braidCount = Math.floor(deadEnds.length * 0.12);
  for (let i = 0; i < braidCount; i++) {
    const pick = deadEnds[i].wallNeighbors[
      Math.floor(Math.random() * deadEnds[i].wallNeighbors.length)
    ];
    grid[pick.wz][pick.wx] = 0;
  }

  // BFS from start to compute distances & place exit at the farthest cell
  const distMap = computeDistanceMap(grid, n, start.x, start.z);
  let exit = { x: n - 2, z: n - 2 };
  let maxDist = -1;
  for (let z = 1; z < n - 1; z++) {
    for (let x = 1; x < n - 1; x++) {
      if (grid[z][x] === 0 && distMap[z][x] > maxDist) {
        maxDist = distMap[z][x];
        exit = { x, z };
      }
    }
  }

  // Determine initial facing angle so player looks down an open corridor
  let startYaw = 0;
  for (const d of DIRS) {
    if (grid[start.z + d.dz][start.x + d.dx] === 0) {
      // Forward vector in renderer: (-sin(yaw), -cos(yaw)) or (sin(yaw), -cos(yaw))
      // Using standard: yaw=0 looks North (-Z), yaw=PI/2 looks East (+X)
      startYaw = Math.atan2(d.dx, -d.dz);
      break;
    }
  }

  // Place collectible relics in interesting cells (preferring alcoves/dead-ends away from start & exit)
  const relicCandidates = [];
  for (let z = 1; z < n - 1; z++) {
    for (let x = 1; x < n - 1; x++) {
      if (grid[z][x] !== 0) continue;
      if ((x === start.x && z === start.z) || (x === exit.x && z === exit.z)) continue;
      if (distMap[z][x] < 3) continue;

      let openNeighbors = 0;
      for (const d of DIRS) {
        if (grid[z + d.dz][x + d.dx] === 0) openNeighbors++;
      }
      relicCandidates.push({
        x,
        z,
        dist: distMap[z][x],
        isDeadEnd: openNeighbors === 1,
      });
    }
  }

  shuffle(relicCandidates);
  // Prioritize dead-ends first, then spread them out
  relicCandidates.sort((a, b) => Number(b.isDeadEnd) - Number(a.isDeadEnd));

  const relics = [];
  for (const cand of relicCandidates) {
    if (relics.length >= relicCount) break;
    const tooClose = relics.some(
      (r) => Math.abs(r.x - cand.x) + Math.abs(r.z - cand.z) < 3
    );
    if (!tooClose) {
      relics.push({ x: cand.x, z: cand.z, collected: false });
    }
  }
  // Fallback if map is small
  for (const cand of relicCandidates) {
    if (relics.length >= relicCount) break;
    if (!relics.some((r) => r.x === cand.x && r.z === cand.z)) {
      relics.push({ x: cand.x, z: cand.z, collected: false });
    }
  }

  // Fog-of-war explored grid
  const explored = Array.from({ length: n }, () => new Uint8Array(n).fill(0));

  return {
    size: n,
    grid,
    explored,
    start,
    startYaw,
    exit,
    relics,
  };
}

function computeDistanceMap(grid, n, sx, sz) {
  const dist = Array.from({ length: n }, () => new Int32Array(n).fill(-1));
  const queue = [{ x: sx, z: sz }];
  dist[sz][sx] = 0;
  let head = 0;

  while (head < queue.length) {
    const { x, z } = queue[head++];
    for (const d of DIRS) {
      const nx = x + d.dx;
      const nz = z + d.dz;
      if (nx >= 0 && nx < n && nz >= 0 && nz < n && grid[nz][nx] === 0 && dist[nz][nx] === -1) {
        dist[nz][nx] = dist[z][x] + 1;
        queue.push({ x: nx, z: nz });
      }
    }
  }
  return dist;
}

/**
 * Finds shortest path from (sx, sz) to (tx, tz) using BFS.
 * Returns array of {x, z} cells including start and target.
 */
export function findShortestPath(maze, sx, sz, tx, tz) {
  const { grid, size: n } = maze;
  const startX = Math.max(0, Math.min(n - 1, Math.floor(sx)));
  const startZ = Math.max(0, Math.min(n - 1, Math.floor(sz)));

  if (grid[startZ][startX] === 1) return [];

  const visited = Array.from({ length: n }, () => new Uint8Array(n));
  const parent = Array.from({ length: n }, () => new Array(n).fill(null));
  const queue = [{ x: startX, z: startZ }];
  visited[startZ][startX] = 1;
  let head = 0;

  while (head < queue.length) {
    const curr = queue[head++];
    if (curr.x === tx && curr.z === tz) {
      const path = [];
      let node = curr;
      while (node) {
        path.push(node);
        node = parent[node.z][node.x];
      }
      return path.reverse();
    }

    for (const d of DIRS) {
      const nx = curr.x + d.dx;
      const nz = curr.z + d.dz;
      if (nx >= 0 && nx < n && nz >= 0 && nz < n && grid[nz][nx] === 0 && !visited[nz][nx]) {
        visited[nz][nx] = 1;
        parent[nz][nx] = curr;
        queue.push({ x: nx, z: nz });
      }
    }
  }
  return [];
}
