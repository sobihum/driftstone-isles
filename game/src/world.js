// The voxel grid and its rules. Generation grows a floating main isle with hills, sand, trees,
// veins and buried skycrystals, plus high islets with bedrock hearts. The Upfall is here too:
// a flood-fill walks outward from every bedrock block through face-adjacent solids, and anything
// solid it cannot reach is cut loose: it leaves the grid as a floater that climbs at a steady rate,
// sways a little, glows as it detaches and fades out high above the isles.
import {
  AIR, BEDROCK, BLOCKS, CRYSTAL_TOTAL, DIRT, FLOATSTONE, GRASS,
  LEAF, PLAYER, SAND, SKYCRYSTAL, STONE, UPFALL, WOOD, WORLD,
} from './config.js';
import { createNoise } from './random.js';

const { sx, sy, sz, chunk, surface, radius } = WORLD;
const PLANE = sx * sz;
const CHUNKS_X = Math.ceil(sx / chunk);
const CHUNKS_Z = Math.ceil(sz / chunk);

const insideXZ = (x, z) => x >= 0 && z >= 0 && x < sx && z < sz;

/** A stable float in [0, 1) from an integer, so each detach batch keeps its own sway. */
const hash01 = (n) => {
  const s = Math.sin(n * 12.9898) * 43758.5453;
  return s - Math.floor(s);
};

export function createWorld(random) {
  const noise = createNoise(random);
  const cells = new Uint8Array(sx * sy * sz);
  const visited = new Uint8Array(cells.length);
  // Every detached block currently climbing. Each floater carries its own continuous position,
  // so a whole loose pillar shares one sway phase and rises as a rigid stack.
  const floaters = [];
  let floaterBatch = 0;
  const heights = new Int16Array(sx * sz);
  const dirty = new Set();
  // Set whenever a block changes so the next Upfall tick knows the bedrock flood-fill is stale.
  let reflowPending = true;
  const state = {
    crystals: [],
    trees: [],
    skyIslands: [],
    bedrock: [],
    scars: [],
    spawn: { x: sx / 2, y: 0, z: sz / 2 },
    drifting: 0,
  };

  const index = (x, y, z) => x + sx * (z + sz * y);
  const inside = (x, y, z) => x >= 0 && y >= 0 && z >= 0 && x < sx && y < sy && z < sz;
  const get = (x, y, z) => (inside(x, y, z) ? cells[index(x, y, z)] : AIR);
  const solid = (x, y, z) => BLOCKS[get(x, y, z)].solid;

  /** Mark a chunk (and its neighbours, whose boundary faces may open) for remeshing. */
  function markDirty(x, z) {
    const cx = Math.floor(x / chunk);
    const cz = Math.floor(z / chunk);
    for (let dz = -1; dz <= 1; dz += 1) {
      for (let dx = -1; dx <= 1; dx += 1) {
        const ax = cx + dx;
        const az = cz + dz;
        if (ax >= 0 && az >= 0 && ax < CHUNKS_X && az < CHUNKS_Z) dirty.add(az * CHUNKS_X + ax);
      }
    }
  }

  const setCell = (x, y, z, id) => {
    if (!inside(x, y, z)) return;
    const i = index(x, y, z);
    if (cells[i] === id) return;
    cells[i] = id;
    reflowPending = true;
    markDirty(x, z);
  };

  /** A column's surface block index inside the main isle, or -1 when outside it. */
  const makeColumn = (x, z) => {
    const nx = (x + 0.5 - sx / 2) / radius;
    const nz = (z + 0.5 - sz / 2) / radius;
    const d = Math.pow(Math.pow(Math.abs(nx), 4) + Math.pow(Math.abs(nz), 4), 0.25);
    const edge = 0.93 + noise.fbm2(x * 0.085, z * 0.085, 3) * 0.07;
    if (d > edge) return null;
    const rim = Math.min(1, Math.max(0, 1 - d / edge));
    const spawnDist = Math.hypot(x + 0.5 - sx / 2, z + 0.5 - sz / 2);
    const flat = Math.min(1, Math.max(0, (spawnDist - 4) / 11));
    let top = surface + noise.fbm2(x * 0.038, z * 0.038, 4) * 4.2 + noise.noise2(x * 0.14, z * 0.14) * 0.8;
    top = surface + (top - surface) * flat - Math.pow(1 - rim, 2.1) * 3.2;
    const depth = 16 + 11 * Math.pow(rim, 1.35) + noise.fbm2(x * 0.06 + 40, z * 0.06 - 17, 3) * 2;
    return {
      top: Math.round(top),
      bottom: Math.round(top - depth),
      rim,
      flat,
    };
  };

  function generate() {
    cells.fill(AIR);
    heights.fill(-1);
    dirty.clear();
    state.crystals.length = 0;
    state.trees.length = 0;
    state.skyIslands.length = 0;
    state.bedrock.length = 0;
    state.scars.length = 0;
    state.drifting = 0;
    floaters.length = 0;

    // Sand pockets, chosen before the columns so the loop can stamp them in.
    const sandPockets = [];
    for (let i = 0; i < 6; i += 1) {
      const angle = random() * Math.PI * 2;
      const dist = random.range(8, 24);
      sandPockets.push({
        x: sx / 2 + Math.cos(angle) * dist,
        z: sz / 2 + Math.sin(angle) * dist,
        r: random.range(2.2, 4.2),
      });
    }

    // The main isle.
    for (let z = 0; z < sz; z += 1) {
      for (let x = 0; x < sx; x += 1) {
        const col = makeColumn(x, z);
        if (!col) continue;
        heights[x + z * sx] = col.top;
        let sandy = false;
        for (const pocket of sandPockets) {
          if (Math.hypot(x - pocket.x, z - pocket.z) < pocket.r * (0.8 + noise.noise2(x * 0.3, z * 0.3) * 0.35)) {
            sandy = true;
            break;
          }
        }
        for (let y = col.bottom; y <= col.top; y += 1) {
          const below = col.top - y;
          let id = STONE;
          if (y <= col.bottom + 1) id = BEDROCK;
          else if (below === 0) id = sandy && !(col.flat > 0.15) ? SAND : GRASS;
          else if (below <= (sandy ? 2 : 3)) id = sandy ? SAND : DIRT;
          setCell(x, y, z, id);
          if (id === BEDROCK) state.bedrock.push(index(x, y, z));
        }
      }
    }

    // Floatstone veins deep in the stone.
    for (let vein = 0; vein < 11; vein += 1) {
      const angle = random() * Math.PI * 2;
      const dist = random.range(4, 21);
      const vx = Math.round(sx / 2 + Math.cos(angle) * dist);
      const vz = Math.round(sz / 2 + Math.sin(angle) * dist);
      const top = heights[vx + vz * sx];
      if (top < 1) continue;
      const vy = top - random.int(14, 25);
      const count = random.int(7, 14);
      for (let n = 0; n < count; n += 1) {
        const x = vx + random.int(-2, 2);
        const y = vy + random.int(-2, 2);
        const z = vz + random.int(-2, 2);
        if (get(x, y, z) === STONE) setCell(x, y, z, FLOATSTONE);
      }
    }

    // Three skycrystals buried in the main isle: one shallow one within a short walk as an opener,
    // then two deeper and farther out, so the first minutes climb a small ladder of their own.
    const buriedAngles = [0.35, 2.45, 4.4];
    const buriedDepth = [[8, 10], [13, 16], [16, 19]];
    const buriedDist = [[8, 13], [14, 20], [18, 26]];
    for (let n = 0; n < 3; n += 1) {
      const angle = buriedAngles[n] + random.range(-0.2, 0.2);
      const dist = random.range(buriedDist[n][0], buriedDist[n][1]);
      const x = Math.max(4, Math.min(sx - 5, Math.round(sx / 2 + Math.cos(angle) * dist)));
      const z = Math.max(4, Math.min(sz - 5, Math.round(sz / 2 + Math.sin(angle) * dist)));
      const top = heights[x + z * sx];
      if (top < 1) continue;
      const wanted = top - random.int(buriedDepth[n][0], buriedDepth[n][1]);
      let placed = false;
      for (let offset = 0; offset < 7 && !placed; offset += 1) {
        for (const dir of offset === 0 ? [0] : [-offset, offset]) {
          const y = wanted + dir;
          if (get(x, y, z) === STONE) {
            setCell(x, y, z, SKYCRYSTAL);
            state.crystals.push({ x, y, z, kind: 'buried', collected: false });
            placed = true;
            break;
          }
        }
      }
      // A violet scar on the turf marks the shaft: the same floatstone that draws the crystal up
      // from the deep also stains the ground above it, so a buried crystal can be found by eye
      // instead of by blind digging.
      if (placed) plantScar(x, z);
    }

    // Voxel trees: a wood trunk and a rounded leaf crown.
    let treeTries = 0;
    while (state.trees.length < 7 && treeTries < 220) {
      treeTries += 1;
      const angle = random() * Math.PI * 2;
      const dist = random.range(9, 22);
      const x = Math.round(sx / 2 + Math.cos(angle) * dist);
      const z = Math.round(sz / 2 + Math.sin(angle) * dist);
      if (!insideXZ(x, z)) continue;
      const top = heights[x + z * sx];
      if (top < 1 || get(x, top, z) !== GRASS) continue;
      if (state.trees.some((t) => Math.hypot(t.x - x, t.z - z) < 5.5)) continue;
      let slope = 0;
      for (const [ox, oz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const h = heights[Math.max(0, Math.min(sx - 1, x + ox)) + Math.max(0, Math.min(sz - 1, z + oz)) * sx];
        if (h > 0) slope = Math.max(slope, Math.abs(h - top));
      }
      if (slope > 2) continue;
      const trunk = random.int(4, 6);
      for (let y = 1; y <= trunk; y += 1) setCell(x, top + y, z, WOOD);
      const crownY = top + trunk;
      for (let dy = -1; dy <= 2; dy += 1) {
        for (let dz = -2; dz <= 2; dz += 1) {
          for (let dx = -2; dx <= 2; dx += 1) {
            if (dx * dx + dz * dz + dy * dy * 1.6 > 5.6) continue;
            if (get(x + dx, crownY + dy, z + dz) === AIR) setCell(x + dx, crownY + dy, z + dz, LEAF);
          }
        }
      }
      setCell(x, crownY + 2, z, LEAF);
      state.trees.push({ x, y: top, z, trunk });
    }

    generateSkyIslands();

    // Spawn on the flattened middle of the main isle.
    const spawnTop = topAt(sx / 2, sz / 2);
    state.spawn = { x: sx / 2 + 0.5, y: spawnTop + 1.03, z: sz / 2 + 0.5 };

    for (let cz = 0; cz < CHUNKS_Z; cz += 1) {
      for (let cx = 0; cx < CHUNKS_X; cx += 1) dirty.add(cz * CHUNKS_X + cx);
    }
    reflow();
    reflowPending = false;
  }

  /**
   * Mark a buried crystal's column with a small cross of floatstone on the surface. The scar is
   * solid and sits on the bedrock-connected isle, so it neither drifts away nor needs a new block
   * kind; its glow is what catches the eye from across the meadow.
   */
  function plantScar(x, z) {
    const top = heights[x + z * sx];
    if (top < 1) return;
    for (const [dx, dz] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const px = x + dx;
      const pz = z + dz;
      if (!insideXZ(px, pz)) continue;
      const py = heights[px + pz * sx];
      if (py !== top) continue;
      const current = get(px, py, pz);
      if (current === GRASS || current === SAND) setCell(px, py, pz, FLOATSTONE);
    }
    state.scars.push({ x, z, y: top });
  }

  function generateSkyIslands() {
    const planned = [];
    let tries = 0;
    while (planned.length < 5 && tries < 400) {
      tries += 1;
      const angle = random() * Math.PI * 2;
      const dist = random.range(13, 31);
      const x = Math.round(sx / 2 + Math.cos(angle) * dist);
      const z = Math.round(sz / 2 + Math.sin(angle) * dist);
      const islandRadius = random.range(2.8, 5.2);
      if (x - islandRadius < 5 || x + islandRadius > sx - 5) continue;
      if (z - islandRadius < 5 || z + islandRadius > sz - 5) continue;
      if (planned.some((p) => Math.hypot(p.x - x, p.z - z) < 10)) continue;
      planned.push({ x, z, radius: islandRadius, feature: 'plain' });
    }
    /**
     * The islets climb in bands from the nearest to the farthest, so every seed has the same
     * ladder: a short bridge (or a single pillar-lift ride) to the closest islet, then a taller
     * one, then a summit high enough that the Upfall alone cannot carry you there - it takes a
     * connected span, or a ride and a span built from it.
     */
    const bands = [[10, 13], [15, 18], [20, 23], [24, 27], [28, 31]];
    // Three islets carry a skycrystal; the other two carry the floatstone a builder wants.
    const features = ['crystal', 'floatstone', 'crystal', 'floatstone', 'crystal'];
    planned.sort((a, b) => Math.hypot(a.x - sx / 2, a.z - sz / 2) - Math.hypot(b.x - sx / 2, b.z - sz / 2));
    planned.forEach((island, n) => {
      const band = bands[Math.min(n, bands.length - 1)];
      island.baseTop = surface + random.int(band[0], band[1]);
      island.feature = features[n] ?? 'plain';
      const { x: ix, z: iz, radius: r, baseTop } = island;
      const reach = Math.ceil(r);
      for (let dz = -reach; dz <= reach; dz += 1) {
        for (let dx = -reach; dx <= reach; dx += 1) {
          const d = Math.hypot(dx, dz) / r;
          if (d > 1 + noise.fbm2((ix + dx) * 0.5, (iz + dz) * 0.5, 2) * 0.16) continue;
          const top = baseTop + Math.round((1 - d) * 1.6 + noise.noise2((ix + dx) * 0.4, (iz + dz) * 0.4) * 0.8);
          const depth = 2 + Math.round((1 - d) * 3.2);
          const bottom = top - depth;
          // A small bedrock heart under the middle holds the whole islet: every block of it is
          // face-adjacent to the heart through stone, so none of it drifts away.
          const heart = Math.abs(dx) <= 1 && Math.abs(dz) <= 1;
          for (let y = bottom; y <= top; y += 1) {
            let id = STONE;
            if (heart && y <= bottom + 1) id = BEDROCK;
            else if (y === top) id = GRASS;
            else if (y >= top - 1) id = DIRT;
            setCell(ix + dx, y, iz + dz, id);
            if (id === BEDROCK) state.bedrock.push(index(ix + dx, y, iz + dz));
          }
        }
      }
      const top = topAt(ix, iz);
      if (island.feature === 'crystal') {
        setCell(ix, top + 1, iz, SKYCRYSTAL);
        state.crystals.push({ x: ix, y: top + 1, z: iz, kind: 'sky', collected: false });
      } else if (island.feature === 'floatstone') {
        for (let dz = -1; dz <= 1; dz += 1) {
          for (let dx = -1; dx <= 1; dx += 1) {
            if (Math.abs(dx) + Math.abs(dz) > 1) continue;
            setCell(ix + dx, top + 1, iz + dz, FLOATSTONE);
          }
        }
        setCell(ix, top + 2, iz, FLOATSTONE);
      } else if (island.feature === 'tree') {
        for (let y = 1; y <= 3; y += 1) setCell(ix, top + y, iz, WOOD);
        for (let dz = -1; dz <= 1; dz += 1) {
          for (let dx = -1; dx <= 1; dx += 1) {
            setCell(ix + dx, top + 4, iz + dz, LEAF);
          }
        }
        setCell(ix, top + 5, iz, LEAF);
      }
      island.top = topAt(ix, iz);
      state.skyIslands.push(island);
    });
  }

  /**
   * Cut every solid block that cannot walk to bedrock through shared faces loose: it leaves the
   * grid and joins the floaters. Runs after each edit; returns how many blocks detached.
   */
  function reflow() {
    visited.fill(0);
    const stack = [];
    for (let n = 0; n < state.bedrock.length; n += 1) {
      const i = state.bedrock[n];
      if (cells[i] !== 0 && !visited[i]) {
        visited[i] = 1;
        stack.push(i);
      }
    }
    while (stack.length) {
      const i = stack.pop();
      const x = i % sx;
      const z = ((i / sx) | 0) % sz;
      const y = (i / PLANE) | 0;
      for (let k = 0; k < 6; k += 1) {
        let nx = x;
        let ny = y;
        let nz = z;
        if (k === 0) nx -= 1;
        else if (k === 1) nx += 1;
        else if (k === 2) nz -= 1;
        else if (k === 3) nz += 1;
        else if (k === 4) ny -= 1;
        else ny += 1;
        if (nx < 0 || nz < 0 || ny < 0 || nx >= sx || nz >= sz || ny >= sy) continue;
        const j = nx + sx * (nz + sz * ny);
        if (visited[j] || cells[j] === AIR) continue;
        visited[j] = 1;
        stack.push(j);
      }
    }
    // Collect first so the whole batch shares one sway phase and drift: a loose pillar stays rigid.
    const loose = [];
    for (let i = 0; i < cells.length; i += 1) {
      if (cells[i] !== AIR && !visited[i]) loose.push(i);
    }
    if (!loose.length) {
      state.drifting = floaters.length;
      return 0;
    }
    floaterBatch += 1;
    const phaseX = hash01(floaterBatch * 1.7) * Math.PI * 2;
    const phaseZ = hash01(floaterBatch * 3.1 + 0.4) * Math.PI * 2;
    const driftAngle = hash01(floaterBatch * 5.3 + 0.9) * Math.PI * 2;
    const driftX = Math.cos(driftAngle) * UPFALL.drift;
    const driftZ = Math.sin(driftAngle) * UPFALL.drift;
    for (let n = 0; n < loose.length; n += 1) {
      const i = loose[n];
      const id = cells[i];
      const x = i % sx;
      const z = ((i / sx) | 0) % sz;
      const y = (i / PLANE) | 0;
      cells[i] = AIR;
      markDirty(x, z);
      floaters.push({
        id, x0: x, y0: y, z0: z, x, y, z,
        phaseX, phaseZ, driftX, driftZ,
        age: 0, rise: 0, glow: 1, dxStep: 0, dzStep: 0,
      });
    }
    state.drifting = floaters.length;
    return loose.length;
  }

  /**
   * Advance the Upfall by dt: reflow if an edit left blocks unmoored, then climb every floater at
   * UPFALL.rise metres a second, drifting and fading. Returns how many blocks detached this step.
   */
  function floatStep(dt) {
    let detached = 0;
    if (reflowPending) {
      reflowPending = false;
      detached = reflow();
    }
    if (!floaters.length) return detached;
    let write = 0;
    for (let n = 0; n < floaters.length; n += 1) {
      const f = floaters[n];
      const px = f.x;
      const pz = f.z;
      f.age += dt;
      f.rise += UPFALL.rise * dt;
      // The sway eases in over half a second so a detached block does not jump sideways.
      const sway = UPFALL.sway * Math.min(1, f.age * 2);
      const t = f.age * UPFALL.swayRate;
      f.x = f.x0 + Math.sin(t + f.phaseX) * sway + f.driftX * f.age;
      f.z = f.z0 + Math.cos(t + f.phaseZ) * sway + f.driftZ * f.age;
      f.y = f.y0 + f.rise;
      f.dxStep = f.x - px;
      f.dzStep = f.z - pz;
      if (f.glow > 0) f.glow = Math.max(0, f.glow - dt / UPFALL.glowTime);
      if (f.rise >= UPFALL.maxRise) continue;
      floaters[write] = f;
      write += 1;
    }
    floaters.length = write;
    state.drifting = floaters.length;
    return detached;
  }

  /**
   * The floater whose top face the body is standing on, if any. Its dxStep/dzStep are the drift it
   * moved this step, so the player can be carried with it like a moving platform.
   */
  function supportUnder(body) {
    const h = PLAYER.half;
    let best = null;
    for (let n = 0; n < floaters.length; n += 1) {
      const f = floaters[n];
      const top = f.y + 1;
      if (top < body.y - 0.1 || top > body.y + 0.35) continue;
      if (f.x >= body.x + h || f.x + 1 <= body.x - h) continue;
      if (f.z >= body.z + h || f.z + 1 <= body.z - h) continue;
      if (!best || top > best.y + 1) best = f;
    }
    return best;
  }

  /** Remove a mineable block; returns the id removed, or AIR when nothing could be removed. */
  function dig(x, y, z) {
    const id = get(x, y, z);
    if (id === AIR || id === BEDROCK || !inside(x, y, z)) return AIR;
    setCell(x, y, z, AIR);
    return id;
  }

  /** Put a block into an empty cell; false when the cell is taken or outside the grid. */
  function place(x, y, z, id) {
    if (!inside(x, y, z) || get(x, y, z) !== AIR) return false;
    setCell(x, y, z, id);
    return true;
  }

  /** The topmost solid cell of a column, or -1 when the column is empty. */
  function topAt(x, z) {
    const xi = Math.floor(x);
    const zi = Math.floor(z);
    if (!insideXZ(xi, zi)) return -1;
    for (let y = sy - 1; y >= 0; y -= 1) if (BLOCKS[cells[index(xi, y, zi)]].solid) return y;
    return -1;
  }

  /**
   * Voxel raycast by grid traversal. Returns the first solid cell along the ray, with the face
   * normal that was crossed, or null. Origin and direction are in world units.
   */
  function raycast(origin, direction, maxDistance) {
    const dx = direction.x;
    const dy = direction.y;
    const dz = direction.z;
    let x = Math.floor(origin.x);
    let y = Math.floor(origin.y);
    let z = Math.floor(origin.z);
    const stepX = dx > 0 ? 1 : -1;
    const stepY = dy > 0 ? 1 : -1;
    const stepZ = dz > 0 ? 1 : -1;
    const tDeltaX = dx === 0 ? Infinity : Math.abs(1 / dx);
    const tDeltaY = dy === 0 ? Infinity : Math.abs(1 / dy);
    const tDeltaZ = dz === 0 ? Infinity : Math.abs(1 / dz);
    let tMaxX = dx === 0 ? Infinity : ((dx > 0 ? x + 1 - origin.x : origin.x - x) * tDeltaX);
    let tMaxY = dy === 0 ? Infinity : ((dy > 0 ? y + 1 - origin.y : origin.y - y) * tDeltaY);
    let tMaxZ = dz === 0 ? Infinity : ((dz > 0 ? z + 1 - origin.z : origin.z - z) * tDeltaZ);
    let normal = { x: 0, y: 0, z: 0 };
    let travelled = 0;
    for (let guard = 0; guard < 512; guard += 1) {
      if (inside(x, y, z) && BLOCKS[cells[index(x, y, z)]].solid) {
        return { x, y, z, id: cells[index(x, y, z)], nx: normal.x, ny: normal.y, nz: normal.z };
      }
      if (tMaxX < tMaxY && tMaxX < tMaxZ) {
        travelled = tMaxX;
        x += stepX;
        normal = { x: -stepX, y: 0, z: 0 };
        if (travelled > maxDistance) break;
        tMaxX += tDeltaX;
      } else if (tMaxY < tMaxZ) {
        travelled = tMaxY;
        y += stepY;
        normal = { x: 0, y: -stepY, z: 0 };
        if (travelled > maxDistance) break;
        tMaxY += tDeltaY;
      } else {
        travelled = tMaxZ;
        z += stepZ;
        normal = { x: 0, y: 0, z: -stepZ };
        if (travelled > maxDistance) break;
        tMaxZ += tDeltaZ;
      }
    }
    return null;
  }

  function takeDirty() {
    if (!dirty.size) return [];
    const list = Array.from(dirty);
    dirty.clear();
    return list;
  }

  /** Mark a crystal at these coordinates collected; returns the crystal entry or null. */
  function collectCrystal(x, y, z) {
    const crystal = state.crystals.find((c) => !c.collected && c.x === x && c.y === y && c.z === z);
    if (crystal) crystal.collected = true;
    return crystal ?? null;
  }

  generate();

  return {
    state,
    cells,
    get,
    solid,
    dig,
    place,
    setCell,
    topAt,
    raycast,
    floatStep,
    reflow,
    supportUnder,
    floaters,
    floatingCount: () => floaters.length,
    takeDirty,
    collectCrystal,
    markAllDirty: () => {
      for (let cz = 0; cz < CHUNKS_Z; cz += 1) for (let cx = 0; cx < CHUNKS_X; cx += 1) dirty.add(cz * CHUNKS_X + cx);
    },
    width: sx,
    depth: sz,
    height: sy,
    chunk,
    chunksX: CHUNKS_X,
    chunksZ: CHUNKS_Z,
    crystalTotal: CRYSTAL_TOTAL,
  };
}
