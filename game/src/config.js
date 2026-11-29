// Every tuning number of Driftstone Isles in one place: the grid, the nine block kinds, the
// player's body and reach, the Upfall cadence and the sky palette. One block is one metre.

/** The fixed simulation step, in seconds. */
export const STEP = 1 / 60;

/** The voxel grid. The main isle is 64 x 64 columns around the middle; sy leaves sky to drift into. */
export const WORLD = {
  sx: 96,
  sy: 112,
  sz: 96,
  chunk: 16,
  surface: 52,
  radius: 32,
  voidY: -20,
};

export const AIR = 0;
export const GRASS = 1;
export const DIRT = 2;
export const STONE = 3;
export const SAND = 4;
export const WOOD = 5;
export const LEAF = 6;
export const FLOATSTONE = 7;
export const SKYCRYSTAL = 8;
export const BEDROCK = 9;

/** Atlas tile numbers, laid out four across by four down. */
export const TILE = {
  grassTop: 0,
  grassSide: 1,
  dirt: 2,
  stone: 3,
  sand: 4,
  woodSide: 5,
  woodTop: 6,
  leaf: 7,
  floatstone: 8,
  skycrystal: 9,
  bedrock: 10,
};

/**
 * Each block kind: its name, whether it collides, the atlas tile for its top, side and bottom faces,
 * its hotbar colour, and whether it is a goal crystal.
 */
export const BLOCKS = [
  { name: 'Air', solid: false, tiles: null, color: null },
  { name: 'Grass', solid: true, tiles: { top: TILE.grassTop, side: TILE.grassSide, bottom: TILE.dirt }, color: '#5d9c48' },
  { name: 'Dirt', solid: true, tiles: { top: TILE.dirt, side: TILE.dirt, bottom: TILE.dirt }, color: '#8a5d3b' },
  { name: 'Stone', solid: true, tiles: { top: TILE.stone, side: TILE.stone, bottom: TILE.stone }, color: '#7d838c' },
  { name: 'Sand', solid: true, tiles: { top: TILE.sand, side: TILE.sand, bottom: TILE.sand }, color: '#d9c27c' },
  { name: 'Wood', solid: true, tiles: { top: TILE.woodTop, side: TILE.woodSide, bottom: TILE.woodTop }, color: '#6f4a2c' },
  { name: 'Leaf', solid: true, tiles: { top: TILE.leaf, side: TILE.leaf, bottom: TILE.leaf }, color: '#4f8f3e' },
  { name: 'Floatstone', solid: true, tiles: { top: TILE.floatstone, side: TILE.floatstone, bottom: TILE.floatstone }, color: '#8a7cf0' },
  { name: 'Skycrystal', solid: true, tiles: { top: TILE.skycrystal, side: TILE.skycrystal, bottom: TILE.skycrystal }, color: '#8ff7ff', crystal: true },
  { name: 'Bedrock', solid: true, tiles: { top: TILE.bedrock, side: TILE.bedrock, bottom: TILE.bedrock }, color: '#2b2f38' },
];

/** Hotbar slots 1 to 5, in order. */
export const HOTBAR = [DIRT, STONE, SAND, WOOD, FLOATSTONE];

/** The body, in metres and seconds. Reach is how far a block can be mined or placed. */
export const PLAYER = {
  half: 0.3,
  height: 1.8,
  eye: 1.62,
  speed: 5.2,
  jump: 9.2,
  gravity: 29,
  reach: 5,
  look: 0.0022,
  spawnYaw: -2.35,
};

/** Rolled up at spawn so a fresh survey can build before it has mined anything. */
export const STARTER = 12;

/**
 * The Upfall: any solid block cut loose from bedrock becomes a floater. It climbs at `rise`
 * metres per second, sways with a slight drift, glows for `glowTime` when it detaches, then fades
 * out over the last stretch of `maxRise` metres.
 */
export const UPFALL = {
  rise: 1.5,
  drift: 0.055,
  sway: 0.13,
  swayRate: 0.85,
  glowTime: 0.85,
  fadeFrom: 19,
  maxRise: 24,
};

export const CRYSTAL_TOTAL = 6;

/**
 * Sky, fog and light. Colours are hex strings so CSS and three.js can share them. The nadir is the
 * palest of the blues: the world below the isles dissolves into mist, so a fall reads as depth and
 * distant islets still separate from the haze at thumbnail size.
 */
export const SKY = {
  zenith: '#0f3a5e',
  high: '#4a92ba',
  horizon: '#94cbdd',
  nadir: '#a8cdda',
  fog: '#9dc7d9',
  fogDensity: 0.0049,
  sun: '#fff3cf',
};

/**
 * The glow of the two light-bearing blocks, in world units. Crystals throw the wider halo; the
 * atlas already paints them bright, and these layers add the bloom that makes them read at a
 * glance.
 */
export const GLOW = {
  crystalSize: 3.0,
  floatstoneSize: 1.7,
  pulse: 0.18,
};

export const MESSAGES = {
  crystal: () => 'Crystal found!',
  bedrock: 'Bedrock: the isles will not give it up',
  upfall: 'Your footing is drifting up!',
  empty: (name) => `No ${name.toLowerCase()} left: mine some first`,
  void: 'The void takes you',
};
