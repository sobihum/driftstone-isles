// The view of the isles: three.js draws the voxel grid as one BufferGeometry per 16 x 16 chunk,
// with face culling, a painted canvas atlas, a gradient sky, a low sun, drifting clouds and fog.
// No shadows and no image files: every texture here is painted into a canvas at boot.
import * as THREE from 'three';
import { AIR, BLOCKS, FLOATSTONE, GLOW, SKYCRYSTAL, SKY, TILE, UPFALL } from './config.js';

const TILE_PX = 32;
const ATLAS_COLS = 4;
const ATLAS_ROWS = 4;
const ATLAS_SIZE = TILE_PX * ATLAS_COLS;

/** The six cube faces: outward normal, four corners (counter-clockwise from outside) and a shade. */
/** a quad's two triangles, as indices into FACES' four corners. */
const QUAD = [0, 1, 2, 0, 2, 3];

const FACES = [
  { normal: [1, 0, 0], corners: [[1, 0, 1], [1, 0, 0], [1, 1, 0], [1, 1, 1]], shade: 0.86, side: 'side' },
  { normal: [-1, 0, 0], corners: [[0, 0, 0], [0, 0, 1], [0, 1, 1], [0, 1, 0]], shade: 0.78, side: 'side' },
  { normal: [0, 0, 1], corners: [[0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]], shade: 0.82, side: 'side' },
  { normal: [0, 0, -1], corners: [[1, 0, 0], [0, 0, 0], [0, 1, 0], [1, 1, 0]], shade: 0.72, side: 'side' },
  { normal: [0, 1, 0], corners: [[0, 1, 1], [1, 1, 1], [1, 1, 0], [0, 1, 0]], shade: 1.0, side: 'top' },
  { normal: [0, -1, 0], corners: [[0, 0, 0], [1, 0, 0], [1, 0, 1], [0, 0, 1]], shade: 0.56, side: 'bottom' },
];

/**
 * The UV corners of a three-quarter window inside a tile. Each face takes its own window, so two
 * stone blocks show different crops of the tile instead of the same wallpaper stamp; the window
 * stays a pixel inside the tile so linear filtering never reads a neighbour.
 */
function tileUv(tile, ox = 0.5, oy = 0.5) {
  const col = tile % ATLAS_COLS;
  const row = Math.floor(tile / ATLAS_COLS);
  const span = TILE_PX * 0.75;
  const pad = 1;
  const reach = TILE_PX - span - pad * 2;
  const x0 = col * TILE_PX + pad + ox * reach;
  const y0 = row * TILE_PX + pad + oy * reach;
  return {
    u0: x0 / ATLAS_SIZE,
    v0: y0 / ATLAS_SIZE,
    u1: (x0 + span) / ATLAS_SIZE,
    v1: (y0 + span) / ATLAS_SIZE,
  };
}

/** A stable value in [0, 1) from a cell's coordinates; drives tint and face-window variety. */
function hashBlock(x, y, z) {
  let h = Math.imul(x + 1, 374761393) ^ Math.imul(y + 7, 668265263) ^ Math.imul(z + 13, 1440662683);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h >>> 8) & 255) / 255;
}

/**
 * Paint the whole atlas: eleven procedural block tiles in a 4 x 4 grid. Every tile is drawn with
 * structure rather than noise: turf clumps, stone strata, sand ripples, bark ridges and gem facets
 * each keep a small palette, so a block still reads as that material when the frame is shrunk to a
 * thumbnail.
 */
function createAtlasTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = ATLAS_SIZE;
  canvas.height = ATLAS_SIZE;
  const g = canvas.getContext('2d');
  g.imageSmoothingEnabled = false;
  g.fillStyle = '#000000';
  g.fillRect(0, 0, ATLAS_SIZE, ATLAS_SIZE);

  const at = (tile) => ({ x: (tile % ATLAS_COLS) * TILE_PX, y: Math.floor(tile / ATLAS_COLS) * TILE_PX });

  /** A tile-local painter with its own deterministic random stream, so tiles never inherit each
   * other's patterns and the same build always paints the same atlas. */
  function paint(tile) {
    const origin = at(tile);
    let seed = (0x51f15e ^ Math.imul(tile + 1, 2654435761)) >>> 0;
    const random = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    const int = (lo, hi) => lo + Math.floor(random() * (hi - lo + 1));
    const pick = (list) => list[Math.floor(random() * list.length)];
    const rect = (x, y, w, h, color) => {
      g.fillStyle = color;
      g.fillRect(origin.x + x, origin.y + y, w, h);
    };
    // Coordinates wrap, so a patch near an edge never spills into the neighbouring tile.
    const wrapRect = (x, y, w, h, color) => rect(((x % 32) + 32) % 32, ((y % 32) + 32) % 32, w, h, color);
    const fill = (color) => rect(0, 0, TILE_PX, TILE_PX, color);
    return { random, int, pick, rect, wrapRect, fill };
  }

  // ---- grass: a packed turf top and a hanging soil edge ----
  // Broad, close-valued clumps plus single-pixel grain: the turf keeps a texture up close without
  // turning into high-contrast camouflage when it fills half the frame, and still reads as a
  // solid green field when the shot is shrunk to a thumbnail.
  // A turf field is never one green: broad shaded patches sit under a scatter of sunlit tufts and a
  // fine grain of dry strands. The patches are large enough to survive minification at frame size,
  // while the single-pixel grain gives a close-up surface something to look at.
  const grassTop = paint(TILE.grassTop);
  grassTop.fill('#417c35');
  for (let i = 0; i < 14; i += 1) {
    const size = grassTop.int(7, 12);
    grassTop.wrapRect(grassTop.int(-4, 27), grassTop.int(-4, 27), size, size,
      grassTop.pick(['#3b7430', '#3e7a33', '#468136', '#497f35']));
  }
  for (let i = 0; i < 40; i += 1) {
    const size = grassTop.int(2, 4);
    grassTop.wrapRect(grassTop.int(0, 30), grassTop.int(0, 30), size, size,
      grassTop.pick(['#38702e', '#478537', '#4d8a3c', '#356b2b']));
  }
  for (let i = 0; i < 96; i += 1) {
    grassTop.wrapRect(grassTop.int(0, 31), grassTop.int(0, 31), 1, 1,
      grassTop.pick(['#3a7130', '#33682a', '#4a8a3d', '#529044', '#457f38']));
  }
  // Short blades: two-pixel strokes leaning one way, so the surface has a direction of growth.
  for (let i = 0; i < 26; i += 1) {
    const x = grassTop.int(0, 31);
    const y = grassTop.int(1, 30);
    const color = grassTop.pick(['#529044', '#457f38', '#356c2c']);
    grassTop.wrapRect(x, y, 1, 2, color);
    if (grassTop.random() < 0.6) grassTop.wrapRect(x + 1, y + 1, 1, 1, color);
  }

  const grassSide = paint(TILE.grassSide);
  grassSide.fill('#7a4f31');
  for (let i = 0; i < 22; i += 1) {
    const size = grassSide.int(2, 3);
    grassSide.wrapRect(grassSide.int(0, 29), grassSide.int(11, 29), size, size,
      grassSide.pick(['#73492c', '#825637', '#6c4429']));
  }
  for (let x = 0; x < TILE_PX; x += 1) {
    const lip = 5 + Math.floor(grassSide.random() * 4);
    grassSide.rect(x, 0, 1, lip, grassSide.random() < 0.5 ? '#417c35' : '#457f38');
    grassSide.rect(x, lip - 1, 1, 1, '#396f2e');
    if (grassSide.random() < 0.3) grassSide.rect(x, lip, 1, grassSide.int(1, 2), '#3d7731');
  }

  const dirt = paint(TILE.dirt);
  dirt.fill('#7a4f31');
  for (let y = 0; y < TILE_PX; y += 7) if (dirt.random() < 0.7) dirt.rect(0, y, TILE_PX, 3, '#74492c');
  for (let i = 0; i < 12; i += 1) dirt.wrapRect(dirt.int(0, 29), dirt.int(0, 29), 3, 2, dirt.pick(['#825637', '#6f4629', '#855c3c']));
  for (let i = 0; i < 8; i += 1) dirt.wrapRect(dirt.int(0, 31), dirt.int(0, 31), 2, 1, '#6a4327');

  // ---- stone: broad strata, one hairline crack, chipped edges ----
  const stone = paint(TILE.stone);
  stone.fill('#838990');
  for (let y = 0; y < TILE_PX; y += 6) {
    stone.rect(0, y, TILE_PX, 3, stone.random() < 0.5 ? '#7e848b' : '#888e95');
  }
  for (let i = 0; i < 10; i += 1) stone.wrapRect(stone.int(0, 28), stone.int(0, 28), 3, 2, stone.pick(['#7b8189', '#8d939a', '#767c84']));
  for (let c = 0; c < 2; c += 1) {
    let x = stone.int(0, 31);
    let y = stone.int(4, 26);
    for (let n = 0; n < 9; n += 1) {
      stone.rect(x, y, 1, 2, '#737980');
      x += 1;
      if (stone.random() < 0.5) y += 1;
      if (x > 31 || y > 30) break;
    }
  }

  // ---- sand: soft wind ripples over warm grains ----
  const sand = paint(TILE.sand);
  sand.fill('#ddca8f');
  for (let row = 0; row < 5; row += 1) {
    const base = sand.int(0, 31);
    for (let x = 0; x < TILE_PX; x += 1) {
      const y = base + Math.round(Math.sin((x / TILE_PX) * Math.PI * 2 + row) * 2);
      sand.wrapRect(x, y, 2, 1, '#d4c083');
      sand.wrapRect(x, y + 2, 2, 1, '#e6d7a1');
    }
  }
  for (let i = 0; i < 16; i += 1) sand.wrapRect(sand.int(0, 31), sand.int(0, 31), 1, 1, sand.pick(['#c9b478', '#efdfaf']));

  // ---- wood: bark ridges on the side, growth rings on the cut ----
  const woodSide = paint(TILE.woodSide);
  woodSide.fill('#68432a');
  let barkX = 0;
  while (barkX < TILE_PX) {
    const width = woodSide.int(1, 4);
    woodSide.rect(barkX, 0, width, TILE_PX, woodSide.pick(['#5a3922', '#7a5233', '#653f26', '#4f311d']));
    if (width > 2) woodSide.rect(barkX, 0, 1, TILE_PX, '#85593a');
    barkX += width;
  }
  for (let i = 0; i < 3; i += 1) {
    const x = woodSide.int(1, 26);
    const y = woodSide.int(1, 27);
    woodSide.rect(x, y, 3, 2, '#3f2617');
    woodSide.rect(x + 1, y - 1, 1, 1, '#8d6340');
  }

  const woodTop = paint(TILE.woodTop);
  woodTop.fill('#5b3a23');
  const woodCx = at(TILE.woodTop).x + 16;
  const woodCy = at(TILE.woodTop).y + 16;
  g.fillStyle = '#8a6038';
  g.beginPath();
  g.arc(woodCx, woodCy, 13.5, 0, Math.PI * 2);
  g.fill();
  for (let r = 2; r < 13; r += 3) {
    g.strokeStyle = r % 2 === 0 ? '#6c4a29' : '#a1733f';
    g.lineWidth = 1;
    g.beginPath();
    g.arc(woodCx, woodCy, r, 0, Math.PI * 2);
    g.stroke();
  }
  for (let c = 0; c < 4; c += 1) {
    const angle = (c / 4) * Math.PI * 2 + woodTop.random() * 0.5;
    for (let r = 4; r < 14; r += 1) woodTop.rect(16 + Math.cos(angle) * r, 16 + Math.sin(angle) * r, 1, 1, '#5b3a23');
  }

  // ---- leaves: dense clumps with sunny tips and dark gaps ----
  const leaf = paint(TILE.leaf);
  leaf.fill('#356a2b');
  for (let i = 0; i < 34; i += 1) {
    const size = leaf.int(3, 6);
    leaf.wrapRect(leaf.int(-2, 29), leaf.int(-2, 29), size, size,
      leaf.pick(['#3b7431', '#447f37', '#4f8f42', '#326128']));
  }
  for (let i = 0; i < 8; i += 1) leaf.wrapRect(leaf.int(0, 30), leaf.int(0, 30), 2, 1, '#5c9c4b');
  for (let i = 0; i < 8; i += 1) leaf.wrapRect(leaf.int(0, 30), leaf.int(0, 30), 2, 2, '#2a5623');

  // ---- floatstone: faceted violet rock with lit seams ----
  const floatstone = paint(TILE.floatstone);
  floatstone.fill('#241e46');
  for (let i = 0; i < 8; i += 1) {
    const width = floatstone.int(5, 12);
    const height = floatstone.int(4, 9);
    const x = floatstone.int(0, 31 - width);
    const y = floatstone.int(0, 31 - height);
    floatstone.rect(x, y, width, height, floatstone.pick(['#342b66', '#3d3478', '#463c88', '#2b2455']));
    floatstone.rect(x, y, width, 1, '#6b5dc2');
    floatstone.rect(x, y + height - 1, width, 1, '#1b1638');
  }
  for (let i = 0; i < 3; i += 1) {
    let x = floatstone.int(2, 28);
    let y = floatstone.int(2, 28);
    for (let n = 0; n < 6; n += 1) {
      floatstone.rect(x, y, 1, 1, n === 0 ? '#d6ccff' : '#7d6ede');
      x += 1;
      y += floatstone.random() < 0.5 ? 1 : 0;
      if (x > 31 || y > 31) break;
    }
  }

  // ---- skycrystal: nested diamonds, white at the heart ----
  // The whole block is the gem: a bright cyan shell with pale cut facets, dark only where the
  // facets meet, so the crystal cube itself reads as light rather than a dark box with a gem on it.
  const gem = paint(TILE.skycrystal);
  gem.fill('#35b9cd');
  for (let i = 0; i < 14; i += 1) gem.wrapRect(gem.int(0, 29), gem.int(0, 29), 2, 2, gem.pick(['#2ea8bc', '#41c9db', '#58d8e8', '#2694a8']));
  const gx = at(TILE.skycrystal).x + 16;
  const gy = at(TILE.skycrystal).y + 16;
  const diamondAt = (rx, ry, color) => {
    g.fillStyle = color;
    g.beginPath();
    g.moveTo(gx, gy - ry);
    g.lineTo(gx + rx, gy);
    g.lineTo(gx, gy + ry);
    g.lineTo(gx - rx, gy);
    g.closePath();
    g.fill();
  };
  diamondAt(14, 14, '#7fe9f6');
  diamondAt(11, 12, '#a6f4fd');
  diamondAt(8, 9, '#d6feff');
  diamondAt(4, 5, '#ffffff');
  // A dark rim at the cube's edges makes the pale facets look cut instead of flat.
  gem.rect(0, 0, 32, 1, '#13616f');
  gem.rect(0, 31, 32, 1, '#13616f');
  gem.rect(0, 0, 1, 32, '#13616f');
  gem.rect(31, 0, 1, 32, '#13616f');
  for (const [sx, sy] of [[4, 6], [26, 9], [6, 25], [25, 24]]) gem.rect(sx, sy, 1, 1, '#eaffff');

  // ---- bedrock: heavy slate chunks ----
  const bedrock = paint(TILE.bedrock);
  bedrock.fill('#23262e');
  for (let i = 0; i < 12; i += 1) {
    const width = bedrock.int(3, 8);
    bedrock.rect(bedrock.int(0, 31 - width), bedrock.int(0, 29), width, bedrock.int(2, 5), bedrock.pick(['#1a1d23', '#343a45', '#3f4653', '#2b2f38']));
  }
  for (let i = 0; i < 10; i += 1) bedrock.wrapRect(bedrock.int(0, 31), bedrock.int(0, 31), 1, 1, '#4d5563');

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.magFilter = THREE.NearestFilter;
  // Linear minification (no mips, so no atlas bleed between tiles): distant blocks soften instead
  // of crawling with aliased speckle.
  texture.minFilter = THREE.LinearFilter;
  texture.generateMipmaps = false;
  texture.wrapS = THREE.ClampToEdgeWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.flipY = false;
  texture.needsUpdate = true;
  return texture;
}

/** A soft round blob, used by the sun's glow and its core. */
function createGlowTexture(inner = 'rgba(255,255,255,1)', outer = 'rgba(255,255,255,0)') {
  return textureFrom(64, (g) => {
    const gradient = g.createRadialGradient(32, 32, 1, 32, 32, 31);
    gradient.addColorStop(0, inner);
    gradient.addColorStop(0.4, inner);
    gradient.addColorStop(1, outer);
    g.fillStyle = gradient;
    g.fillRect(0, 0, 64, 64);
  });
}

/** Draw into a fresh canvas and wrap it as an sRGB texture. */
function textureFrom(size, paint) {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  paint(canvas.getContext('2d'));
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}

/** How far a cloud may drift before it wraps back around, in metres. */
const CLOUD_SPAN = 340;

/** A puffy cloud: overlapping soft discs with a denser middle, so it reads as a shape, not a blur. */
function createCloudTexture() {
  return textureFrom(128, (g) => {
    const lobes = [
      [46, 74, 34], [64, 62, 38], [86, 72, 30], [56, 84, 26], [78, 86, 24], [38, 82, 22],
    ];
    for (const [x, y, r] of lobes) {
      const gradient = g.createRadialGradient(x, y, r * 0.2, x, y, r);
      gradient.addColorStop(0, 'rgba(255,255,255,0.95)');
      gradient.addColorStop(0.7, 'rgba(252,254,255,0.6)');
      gradient.addColorStop(1, 'rgba(250,253,255,0)');
      g.fillStyle = gradient;
      g.fillRect(0, 0, 128, 128);
    }
  });
}

const smoothstep = (t) => t * t * (3 - 2 * t);
const mix = (a, b, t) => a + (b - a) * t;

/**
 * Smooth value noise over the map: a broad field of light and shade several blocks across. It is
 * sampled at a coarse scale so the meadow gets soft sunlit patches instead of one flat green, and
 * every material gets a little large-scale structure rather than a single uniform colour.
 */
function fieldTint(x, z) {
  const xi = Math.floor(x);
  const zi = Math.floor(z);
  const sx = smoothstep(x - xi);
  const sz = smoothstep(z - zi);
  const top = mix(hashBlock(xi, 0, zi), hashBlock(xi + 1, 0, zi), sx);
  const bottom = mix(hashBlock(xi, 0, zi + 1), hashBlock(xi + 1, 0, zi + 1), sx);
  return mix(top, bottom, sz);
}

/**
 * A stable brightness around 1 from a block's coordinates: the soft field above, plus a fine
 * per-block grain so two stone blocks never read as the same copy-pasted slab.
 */
function blockTint(x, y, z) {
  const field = 0.95 + fieldTint(x * 0.16, z * 0.16) * 0.1;
  return (0.93 + hashBlock(x, y, z) * 0.14) * field;
}

/**
 * One chunk's visible faces as a BufferGeometry (null when nothing is exposed), plus the centres of
 * its light-bearing blocks for the glow layer.
 */
function buildChunkGeometry(world, cx, cz) {
  const positions = [];
  const normals = [];
  const uvs = [];
  const colors = [];
  const indices = [];
  const glows = [];
  const { width, height, depth, cells, chunk } = world;
  const x0 = cx * chunk;
  const z0 = cz * chunk;
  const x1 = Math.min(x0 + chunk, width);
  const z1 = Math.min(z0 + chunk, depth);

  for (let y = 0; y < height; y += 1) {
    for (let z = z0; z < z1; z += 1) {
      for (let x = x0; x < x1; x += 1) {
        const id = cells[x + width * (z + depth * y)];
        if (id === AIR) continue;
        const block = BLOCKS[id];
        if (!block.solid || !block.tiles) continue;
        // Crystal and floatstone read as their own light rather than a shaded surface.
        if (id === SKYCRYSTAL || id === FLOATSTONE) {
          glows.push({ x: x + 0.5, y: y + 0.5, z: z + 0.5, crystal: id === SKYCRYSTAL });
        }
        const tint = blockTint(x, y, z);
        const boost = id === SKYCRYSTAL ? 1.1 : id === FLOATSTONE ? 1.12 : 1;
        for (let fi = 0; fi < FACES.length; fi += 1) {
          const face = FACES[fi];
          const nx = x + face.normal[0];
          const ny = y + face.normal[1];
          const nz = z + face.normal[2];
          if (world.solid(nx, ny, nz)) continue;
          const tile = block.tiles[face.side];
          // A separate crop per face: the same tile reads as a different cut of stone.
          const uv = tileUv(tile, hashBlock(x + fi * 17, y + fi * 31, z + fi * 7), hashBlock(z + fi * 13, x + fi * 29, y + fi * 3));
          const base = positions.length / 3;
          const shade = Math.min(2, face.shade * tint * boost);
          for (let c = 0; c < 4; c += 1) {
            const corner = face.corners[c];
            // Local to the chunk: the mesh is placed at its chunk's corner.
            positions.push(x - x0 + corner[0], y + corner[1], z - z0 + corner[2]);
            normals.push(face.normal[0], face.normal[1], face.normal[2]);
            uvs.push(c === 1 || c === 2 ? uv.u1 : uv.u0, c >= 2 ? uv.v0 : uv.v1);
            colors.push(shade, shade, shade);
          }
          indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
        }
      }
    }
  }

  if (indices.length === 0) return { geometry: null, glows };
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.setIndex(indices);
  geometry.computeBoundingSphere();
  return { geometry, glows };
}

/** The gradient dome: deep haze at the horizon, blue overhead, pale mist below. */
function createSky() {
  const geometry = new THREE.SphereGeometry(460, 32, 20);
  const material = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      zenith: { value: new THREE.Color(SKY.zenith) },
      high: { value: new THREE.Color(SKY.high) },
      horizon: { value: new THREE.Color(SKY.horizon) },
      nadir: { value: new THREE.Color(SKY.nadir) },
    },
    vertexShader: `
      varying vec3 vPos;
      void main() {
        vPos = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      varying vec3 vPos;
      uniform vec3 zenith;
      uniform vec3 high;
      uniform vec3 horizon;
      uniform vec3 nadir;
      void main() {
        float h = normalize(vPos).y;
        vec3 color;
        if (h > 0.0) {
          color = mix(high, zenith, pow(clamp(h, 0.0, 1.0), 0.8));
          color = mix(horizon, color, clamp(h * 4.0, 0.0, 1.0));
        } else {
          color = mix(horizon, nadir, pow(clamp(-h, 0.0, 1.0), 0.5));
        }
        // A whisper of ordered noise keeps the wide gradient from banding on 8-bit screens.
        color += (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) / 255.0;
        gl_FragColor = vec4(color, 1.0);
        #include <colorspace_fragment>
      }
    `,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false;
  mesh.renderOrder = -10;
  return mesh;
}

/** Puffy cloud clusters of soft sprites, drifting slowly east. */
function createClouds() {
  const texture = createCloudTexture();
  const group = new THREE.Group();
  let seed = 0x2c1d77;
  const random = () => {
    seed = (Math.imul(seed, 1103515245) + 12345) >>> 0;
    return seed / 4294967296;
  };
  for (let n = 0; n < 22; n += 1) {
    const cloud = new THREE.Group();
    const puffs = 3 + Math.floor(random() * 4);
    for (let i = 0; i < puffs; i += 1) {
      const material = new THREE.SpriteMaterial({
        map: texture,
        color: 0xf7fdff,
        transparent: true,
        opacity: 0.62 + random() * 0.28,
        depthWrite: false,
        fog: true,
      });
      const sprite = new THREE.Sprite(material);
      const size = 22 + random() * 26;
      sprite.scale.set(size, size * (0.55 + random() * 0.18), 1);
      sprite.position.set((random() - 0.5) * 24, (random() - 0.5) * 3, (random() - 0.5) * 10);
      cloud.add(sprite);
    }
    // Well above the isles, so a cloud reads as weather rather than a fog bank in your face. The
    // drift wraps at the edge of its own band, so no cloud ever jumps across the sky.
    cloud.position.set(
      (random() - 0.5) * CLOUD_SPAN * 2,
      156 + random() * 78,
      (random() - 0.5) * CLOUD_SPAN * 2,
    );
    cloud.userData.speed = 0.7 + random() * 1.3;
    cloud.userData.drift = (random() - 0.5) * 0.35;
    group.add(cloud);
  }
  return group;
}

/**
 * Build the view for `world`: chunk meshes, sky, sun, clouds and fog. draw(dt, game) follows the
 * player's eye, rebuilds any chunk the world marked dirty and draws one frame.
 */
export function createRenderer(canvas, initialWorld) {
  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    powerPreference: 'high-performance',
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
  renderer.setSize(window.innerWidth, window.innerHeight, false);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.setClearColor(SKY.fog, 1);

  const scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2(SKY.fog, SKY.fogDensity);

  const camera = new THREE.PerspectiveCamera(74, window.innerWidth / window.innerHeight, 0.08, 620);
  camera.rotation.order = 'YXZ';

  const sky = createSky();
  sky.name = 'sky';
  scene.add(sky);

  const clouds = createClouds();
  clouds.name = 'clouds';
  scene.add(clouds);

  // The sun: one wide halo and a bright core, both kept at the same direction from the camera.
  const sunDirection = new THREE.Vector3(-0.42, 0.4, -0.82).normalize();
  const halo = new THREE.Sprite(new THREE.SpriteMaterial({
    map: createGlowTexture('rgba(255,238,186,0.55)', 'rgba(255,238,186,0)'),
    transparent: true,
    depthWrite: false,
    depthTest: false,
    fog: false,
    blending: THREE.AdditiveBlending,
  }));
  halo.name = 'sunHalo';
  halo.scale.set(64, 64, 1);
  const core = new THREE.Sprite(new THREE.SpriteMaterial({
    map: createGlowTexture('rgba(255,252,237,1)', 'rgba(255,241,201,0)'),
    transparent: true,
    depthWrite: false,
    depthTest: false,
    fog: false,
  }));
  core.name = 'sunCore';
  core.scale.set(21, 21, 1);
  scene.add(halo, core);

  const atlas = createAtlasTexture();
  const material = new THREE.MeshBasicMaterial({
    map: atlas,
    vertexColors: true,
    fog: true,
  });

  const highlight = new THREE.LineSegments(
    new THREE.EdgesGeometry(new THREE.BoxGeometry(1.004, 1.004, 1.004)),
    new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.55, fog: false }),
  );
  highlight.visible = false;
  scene.add(highlight);

  // ---- the Upfall: every drifting block is a full cube in one rebuilt buffer ----
  const floaterUniforms = THREE.UniformsUtils.merge([THREE.UniformsLib.fog]);
  floaterUniforms.map = { value: atlas };
  const floaterMaterial = new THREE.ShaderMaterial({
    uniforms: floaterUniforms,
    fog: true,
    transparent: true,
    vertexShader: `
      attribute vec4 aColor;
      varying vec4 vColor;
      varying vec2 vUv;
      #include <fog_pars_vertex>
      void main() {
        vUv = uv;
        vColor = aColor;
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }
    `,
    fragmentShader: `
      uniform sampler2D map;
      varying vec4 vColor;
      varying vec2 vUv;
      #include <fog_pars_fragment>
      void main() {
        vec4 tex = texture2D(map, vUv);
        gl_FragColor = vec4(tex.rgb * vColor.rgb, tex.a * vColor.a);
        #include <colorspace_fragment>
        #include <fog_fragment>
      }
    `,
  });

  // Six faces, two triangles each: 36 vertices per drifting block.
  const FLOATER_VERTS = 36;
  let floaterCap = 0;
  let floaterPos = null;
  let floaterCol = null;
  let floaterUv = null;
  const floaterGeometry = new THREE.BufferGeometry();
  const floaterMesh = new THREE.Mesh(floaterGeometry, floaterMaterial);
  floaterMesh.frustumCulled = false;
  floaterMesh.renderOrder = 1;
  scene.add(floaterMesh);

  function ensureFloaterCapacity(blocks) {
    if (blocks <= floaterCap) return;
    let cap = Math.max(256, floaterCap * 2);
    while (cap < blocks) cap *= 2;
    floaterCap = cap;
    const verts = cap * FLOATER_VERTS;
    floaterPos = new Float32Array(verts * 3);
    floaterCol = new Float32Array(verts * 4);
    floaterUv = new Float32Array(verts * 2);
    const position = new THREE.BufferAttribute(floaterPos, 3).setUsage(THREE.DynamicDrawUsage);
    const color = new THREE.BufferAttribute(floaterCol, 4).setUsage(THREE.DynamicDrawUsage);
    const uv = new THREE.BufferAttribute(floaterUv, 2).setUsage(THREE.DynamicDrawUsage);
    floaterGeometry.setAttribute('position', position);
    floaterGeometry.setAttribute('aColor', color);
    floaterGeometry.setAttribute('uv', uv);
  }

  /** Rebuild the drifting-block buffer: each block at its smooth position, glowing as it detaches. */
  function rebuildFloaters(list) {
    ensureFloaterCapacity(list.length);
    let v = 0;
    for (let n = 0; n < list.length; n += 1) {
      const f = list[n];
      const block = BLOCKS[f.id];
      if (!block.tiles) continue;
      const fade = UPFALL.maxRise - UPFALL.fadeFrom;
      const alpha = f.rise <= UPFALL.fadeFrom ? 1 : Math.max(0, 1 - (f.rise - UPFALL.fadeFrom) / fade);
      const glow = 1 + f.glow * 1.7;
      for (let fi = 0; fi < 6; fi += 1) {
        const face = FACES[fi];
        const uv = tileUv(block.tiles[face.side], hashBlock(f.x0 + fi * 17, f.y0, f.z0 + fi * 7), hashBlock(f.z0 + fi * 13, f.x0, f.y0 + fi * 3));
        const shade = Math.min(1.75, face.shade * glow);
        for (let k = 0; k < 6; k += 1) {
          const c = QUAD[k];
          const corner = face.corners[c];
          const p3 = v * 3;
          floaterPos[p3] = f.x + corner[0];
          floaterPos[p3 + 1] = f.y + corner[1];
          floaterPos[p3 + 2] = f.z + corner[2];
          const c4 = v * 4;
          floaterCol[c4] = shade;
          floaterCol[c4 + 1] = shade;
          floaterCol[c4 + 2] = shade;
          floaterCol[c4 + 3] = alpha;
          const p2 = v * 2;
          floaterUv[p2] = c === 1 || c === 2 ? uv.u1 : uv.u0;
          floaterUv[p2 + 1] = c >= 2 ? uv.v0 : uv.v1;
          v += 1;
        }
      }
    }
    floaterGeometry.setDrawRange(0, v);
    floaterMesh.visible = v > 0;
    if (!v) return;
    floaterGeometry.attributes.position.needsUpdate = true;
    floaterGeometry.attributes.aColor.needsUpdate = true;
    floaterGeometry.attributes.uv.needsUpdate = true;
  }

  // ---- block light: an additive halo on every crystal and floatstone block, plus a wider one on
  // the skycrystal so it is the brightest thing in the frame even at thumbnail size ----
  const MAX_GLOW_POINTS = 1600;
  const glowByChunk = new Map();
  // A wide, soft falloff: the halo should tint the air around a block, not put a white ball on it.
  const haloTexture = textureFrom(64, (g) => {
    const gradient = g.createRadialGradient(32, 32, 0, 32, 32, 31);
    gradient.addColorStop(0, 'rgba(255,255,255,0.62)');
    gradient.addColorStop(0.35, 'rgba(255,255,255,0.3)');
    gradient.addColorStop(0.7, 'rgba(255,255,255,0.08)');
    gradient.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gradient;
    g.fillRect(0, 0, 64, 64);
  });

  /** One pooled Points layer of soft halos; its buffer is refilled whenever the world changes. */
  function createGlowLayer(size) {
    const position = new Float32Array(MAX_GLOW_POINTS * 3);
    const color = new Float32Array(MAX_GLOW_POINTS * 3);
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(position, 3).setUsage(THREE.DynamicDrawUsage));
    geometry.setAttribute('color', new THREE.BufferAttribute(color, 3).setUsage(THREE.DynamicDrawUsage));
    const points = new THREE.Points(geometry, new THREE.PointsMaterial({
      size,
      map: haloTexture,
      transparent: true,
      depthWrite: false,
      vertexColors: true,
      blending: THREE.AdditiveBlending,
      sizeAttenuation: true,
      fog: true,
    }));
    points.frustumCulled = false;
    points.renderOrder = 3;
    scene.add(points);
    return { position, color, geometry, points, count: 0 };
  }

  const crystalGlow = createGlowLayer(GLOW.crystalSize);
  const stoneGlow = createGlowLayer(GLOW.floatstoneSize);

  function commitGlow(layer) {
    layer.geometry.setDrawRange(0, layer.count);
    layer.points.visible = layer.count > 0;
    if (!layer.count) return;
    layer.geometry.attributes.position.needsUpdate = true;
    layer.geometry.attributes.color.needsUpdate = true;
  }

  /** Refill both halo buffers: every light-bearing block in the grid, plus every drifting one. */
  function rebuildGlow(time) {
    let crystals = 0;
    let stones = 0;
    const addCrystal = (x, y, z, strength) => {
      if (crystals >= MAX_GLOW_POINTS) return;
      const pulse = 1 - GLOW.pulse + GLOW.pulse * Math.sin(time * 2.1 + x * 0.8 + z * 0.5);
      const i = crystals * 3;
      crystalGlow.position[i] = x;
      crystalGlow.position[i + 1] = y;
      crystalGlow.position[i + 2] = z;
      crystalGlow.color[i] = 0.22 * strength * pulse;
      crystalGlow.color[i + 1] = 0.62 * strength * pulse;
      crystalGlow.color[i + 2] = 0.8 * strength * pulse;
      crystals += 1;
    };
    const addStone = (x, y, z, strength) => {
      if (stones >= MAX_GLOW_POINTS) return;
      const i = stones * 3;
      stoneGlow.position[i] = x;
      stoneGlow.position[i + 1] = y;
      stoneGlow.position[i + 2] = z;
      stoneGlow.color[i] = 0.34 * strength;
      stoneGlow.color[i + 1] = 0.2 * strength;
      stoneGlow.color[i + 2] = 0.78 * strength;
      stones += 1;
    };
    for (const glows of glowByChunk.values()) {
      for (const glow of glows) {
        if (glow.crystal) addCrystal(glow.x, glow.y, glow.z, 0.9);
        else addStone(glow.x, glow.y, glow.z, 0.5);
      }
    }
    if (world) {
      for (const f of world.floaters) {
        if (f.id === SKYCRYSTAL) addCrystal(f.x + 0.5, f.y + 0.5, f.z + 0.5, 0.9 + f.glow * 0.5);
        else if (f.id === FLOATSTONE) addStone(f.x + 0.5, f.y + 0.5, f.z + 0.5, 0.22 + f.glow * 0.62);
      }
    }
    crystalGlow.count = crystals;
    stoneGlow.count = stones;
    commitGlow(crystalGlow);
    commitGlow(stoneGlow);
  }

  // ---- mining chips: a pooled Points cloud, lit and faded toward nothing as it dies ----
  const MAX_PARTICLES = 620;
  const particlePos = new Float32Array(MAX_PARTICLES * 3);
  const particleCol = new Float32Array(MAX_PARTICLES * 3);
  const particleBase = new Float32Array(MAX_PARTICLES * 3);
  const particleVel = new Float32Array(MAX_PARTICLES * 3);
  const particleLife = new Float32Array(MAX_PARTICLES);
  const particleSpan = new Float32Array(MAX_PARTICLES);
  const particleGravity = new Float32Array(MAX_PARTICLES);
  let particleCount = 0;

  const particleGeometry = new THREE.BufferGeometry();
  particleGeometry.setAttribute('position', new THREE.BufferAttribute(particlePos, 3).setUsage(THREE.DynamicDrawUsage));
  particleGeometry.setAttribute('color', new THREE.BufferAttribute(particleCol, 3).setUsage(THREE.DynamicDrawUsage));
  const particleMesh = new THREE.Points(particleGeometry, new THREE.PointsMaterial({
    size: 0.2,
    map: createGlowTexture('rgba(255,255,255,1)', 'rgba(255,255,255,0)'),
    transparent: true,
    depthWrite: false,
    vertexColors: true,
    blending: THREE.AdditiveBlending,
    sizeAttenuation: true,
  }));
  particleMesh.frustumCulled = false;
  scene.add(particleMesh);

/**
   * Throw a handful of chips out of a broken block. Crystal pickups re-use it with a gentler
   * gravity and a longer life, so the motes hang and drift instead of falling like gravel.
   */
  function burst(x, y, z, color, { count = 13, speed = 2.3, lift = 0.8, spread = 0.8, gravity = 16, life = 0.45 } = {}) {
    const c = new THREE.Color(color);
    for (let n = 0; n < count; n += 1) {
      if (particleCount >= MAX_PARTICLES) break;
      const i = particleCount;
      particleCount += 1;
      const angle = Math.random() * Math.PI * 2;
      const out = 0.6 + Math.random() * speed;
      particlePos[i * 3] = x + (Math.random() - 0.5) * spread;
      particlePos[i * 3 + 1] = y + Math.random() * spread;
      particlePos[i * 3 + 2] = z + (Math.random() - 0.5) * spread;
      particleVel[i * 3] = Math.cos(angle) * out;
      particleVel[i * 3 + 1] = 0.8 + Math.random() * lift;
      particleVel[i * 3 + 2] = Math.sin(angle) * out;
      const tint = 0.75 + Math.random() * 0.5;
      particleBase[i * 3] = c.r * tint;
      particleBase[i * 3 + 1] = c.g * tint;
      particleBase[i * 3 + 2] = c.b * tint;
      particleSpan[i] = life * (0.7 + Math.random() * 0.6);
      particleLife[i] = particleSpan[i];
      particleGravity[i] = gravity;
    }
  }

  // ---- the moment of a pickup: one flash ring and a cloud of slow cyan sparks ----
  const flashTexture = createGlowTexture('rgba(226,255,255,1)', 'rgba(120,247,255,0)');
  const flashes = [];
  for (let i = 0; i < 3; i += 1) {
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({
      map: flashTexture,
      transparent: true,
      depthWrite: false,
      depthTest: false,
      blending: THREE.AdditiveBlending,
      opacity: 0,
    }));
    sprite.visible = false;
    sprite.renderOrder = 4;
    scene.add(sprite);
    flashes.push({ sprite, age: 0, life: 0 });
  }
  let flashCursor = 0;

  /** The pickup flourish: cyan motes plus a halo that swells and fades from the crystal's cell. */
  function crystalBurst(x, y, z) {
    burst(x, y, z, '#8ff8ff', { count: 26, speed: 2.8, lift: 2.6, spread: 0.9, gravity: 3.4, life: 1.0 });
    burst(x, y, z, '#ffffff', { count: 10, speed: 1.1, lift: 1.8, spread: 0.5, gravity: 1.2, life: 1.3 });
    const flash = flashes[flashCursor % flashes.length];
    flashCursor += 1;
    flash.sprite.position.set(x, y, z);
    flash.sprite.visible = true;
    flash.age = 0;
    flash.life = 0.62;
  }

  function updateFlashes(dt) {
    for (const flash of flashes) {
      if (!flash.sprite.visible) continue;
      flash.age += dt;
      const k = flash.age / flash.life;
      if (k >= 1) {
        flash.sprite.visible = false;
        continue;
      }
      const size = 2.2 + k * 7.5;
      flash.sprite.scale.set(size, size, 1);
      flash.sprite.material.opacity = (1 - k) * 0.75;
    }
  }

  function updateParticles(dt) {
    if (!particleCount) {
      particleGeometry.setDrawRange(0, 0);
      return;
    }
    let w = 0;
    for (let i = 0; i < particleCount; i += 1) {
      const life = particleLife[i] - dt;
      if (life <= 0) continue;
      particlePos[w * 3] = particlePos[i * 3] + particleVel[i * 3] * dt;
      particlePos[w * 3 + 1] = particlePos[i * 3 + 1] + particleVel[i * 3 + 1] * dt;
      particlePos[w * 3 + 2] = particlePos[i * 3 + 2] + particleVel[i * 3 + 2] * dt;
      particleVel[w * 3] = particleVel[i * 3];
      particleVel[w * 3 + 1] = particleVel[i * 3 + 1] - particleGravity[i] * dt;
      particleVel[w * 3 + 2] = particleVel[i * 3 + 2];
      particleGravity[w] = particleGravity[i];
      particleBase[w * 3] = particleBase[i * 3];
      particleBase[w * 3 + 1] = particleBase[i * 3 + 1];
      particleBase[w * 3 + 2] = particleBase[i * 3 + 2];
      particleSpan[w] = particleSpan[i];
      particleLife[w] = life;
      const k = life / particleSpan[i];
      particleCol[w * 3] = particleBase[i * 3] * k;
      particleCol[w * 3 + 1] = particleBase[i * 3 + 1] * k;
      particleCol[w * 3 + 2] = particleBase[i * 3 + 2] * k;
      w += 1;
    }
    particleCount = w;
    particleGeometry.setDrawRange(0, particleCount);
    particleGeometry.attributes.position.needsUpdate = true;
    particleGeometry.attributes.color.needsUpdate = true;
  }

  const chunks = new Map();
  let world = null;
  // Seconds the view has been drawing: drives the crystal pulse and nothing in the simulation.
  let clock = 0;

  function clearChunks() {
    for (const mesh of chunks.values()) {
      scene.remove(mesh);
      mesh.geometry.dispose();
    }
    chunks.clear();
    glowByChunk.clear();
  }

  function buildChunk(cx, cz) {
    const key = cz * world.chunksX + cx;
    const previous = chunks.get(key);
    if (previous) {
      scene.remove(previous);
      previous.geometry.dispose();
      chunks.delete(key);
    }
    const built = buildChunkGeometry(world, cx, cz);
    glowByChunk.set(key, built.glows);
    const geometry = built.geometry;
    if (!geometry) return;
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(cx * world.chunk, 0, cz * world.chunk);
    mesh.matrixAutoUpdate = false;
    mesh.updateMatrix();
    chunks.set(key, mesh);
    scene.add(mesh);
  }

  function setWorld(next) {
    clearChunks();
    world = next;
    for (let cz = 0; cz < world.chunksZ; cz += 1) {
      for (let cx = 0; cx < world.chunksX; cx += 1) buildChunk(cx, cz);
    }
    world.takeDirty();
  }

  function refreshDirty() {
    const dirty = world.takeDirty();
    for (const key of dirty) {
      const cx = key % world.chunksX;
      const cz = Math.floor(key / world.chunksX);
      buildChunk(cx, cz);
    }
  }

  function resize() {
    const width = window.innerWidth;
    const height = window.innerHeight;
    camera.aspect = width / Math.max(1, height);
    camera.updateProjectionMatrix();
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
    renderer.setSize(width, height, false);
  }
  window.addEventListener('resize', resize);

  setWorld(initialWorld);

  /** Draw one frame for `game`; dt is the frame's seconds, used only by the clouds. */
  function draw(dt, game) {
    if (game.world !== world) setWorld(game.world);
    refreshDirty();

    const player = game.player;
    const eye = player.eye();
    camera.position.set(eye.x, eye.y, eye.z);
    camera.rotation.x = player.pitch;
    camera.rotation.y = player.yaw;
    camera.rotation.z = 0;

    sky.position.copy(camera.position);
    halo.position.copy(camera.position).addScaledVector(sunDirection, 330);
    core.position.copy(camera.position).addScaledVector(sunDirection, 330);

    for (const cloud of clouds.children) {
      const data = cloud.userData;
      cloud.position.x += data.speed * dt;
      cloud.position.z += data.drift * dt;
      if (cloud.position.x > CLOUD_SPAN) cloud.position.x -= CLOUD_SPAN * 2;
      if (cloud.position.z > CLOUD_SPAN) cloud.position.z -= CLOUD_SPAN * 2;
    }

    const target = game.target;
    if (target) {
      highlight.visible = true;
      highlight.position.set(target.x + 0.5, target.y + 0.5, target.z + 0.5);
    } else {
      highlight.visible = false;
    }

    rebuildFloaters(world.floaters);
    rebuildGlow(clock);
    updateParticles(dt);
    updateFlashes(dt);
    clock += dt;

    renderer.render(scene, camera);
  }

  return {
    draw,
    resize,
    burst,
    crystalBurst,
    setWorld,
    get renderer() {
      return renderer;
    },
    get scene() {
      return scene;
    },
    get camera() {
      return camera;
    },
    get chunkCount() {
      return chunks.size;
    },
  };
}
