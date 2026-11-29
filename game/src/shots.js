// The screenshot scenes behind ?shot=start|play|twist|end. Each one rebuilds the isles from the
// run's seed and then plays the real rules forward: blocks are mined and placed through the game,
// the Upfall detaches and lifts loose stone, and the twist ride is carried by the same floater
// support the player uses. Only the eye is staged, so the same seed always gives the same frame.
import { AIR, FLOATSTONE, LEAF, STEP, STONE, WOOD } from './config.js';
import { MODE_PLAY, MODE_TITLE } from './game.js';

/** One fixed step with nothing held and no slot change. */
const IDLE = { forward: 0, strafe: 0, jump: false, dig: false, place: false, slot: -1 };

/** Let the game run for `seconds` of fixed steps with the given controls. */
function advance(game, seconds, controls = IDLE) {
  const steps = Math.max(0, Math.round(seconds / STEP));
  for (let i = 0; i < steps; i += 1) game.step(STEP, controls);
}

/** Put the feet at (x, y, z) and aim the eye at a point. */
function stand(player, x, y, z, tx, ty, tz) {
  player.body.x = x;
  player.body.y = y;
  player.body.z = z;
  player.velocity.x = 0;
  player.velocity.y = 0;
  player.velocity.z = 0;
  player.onGround = false;
  lookAt(player, tx, ty, tz);
}

/** Aim the eye from wherever the body is at a point. */
function lookAt(player, tx, ty, tz) {
  const dx = tx - player.body.x;
  const dy = ty - (player.body.y + 1.62);
  const dz = tz - player.body.z;
  player.yaw = Math.atan2(-dx, -dz);
  player.pitch = Math.atan2(dy, Math.hypot(dx, dz));
}

/** The walkable ground height of a column: trunks and leaves do not count as floor. */
function groundTop(world, x, z) {
  const xi = Math.floor(x);
  const zi = Math.floor(z);
  for (let y = world.height - 1; y >= 0; y -= 1) {
    const id = world.get(xi, y, zi);
    if (id === LEAF || id === WOOD) continue;
    if (id !== AIR) return y;
  }
  return -1;
}

/** How far north of a tree the ground stays walkable, so the body can back away from it. */
function retreatRoom(world, tree) {
  let room = 0;
  let previous = groundTop(world, tree.x + 0.5, tree.z - 1.5);
  for (let d = 2.5; d < 20; d += 0.5) {
    const ground = groundTop(world, tree.x + 0.5, tree.z - d);
    // Even one block up is a wall: the body walks downhill but never steps up.
    if (ground < 0 || ground > previous) break;
    room = d;
    previous = ground;
  }
  return room;
}

/** Collect a crystal through the game's own breakBlock path. */
function collect(game, crystal) {
  game.digAt(crystal.x, crystal.y, crystal.z);
}

/** Recover the buried crystals, plus every sky crystal except one to leave in view. */
function collectUpTo(game, count, keep = null) {
  const { crystals } = game.world.state;
  const buried = crystals.filter((c) => c.kind === 'buried' && !c.collected);
  const sky = crystals.filter((c) => c.kind === 'sky' && !c.collected && c !== keep);
  const chosen = [...buried, ...sky].slice(0, count);
  for (const crystal of chosen) collect(game, crystal);
  return chosen;
}

/** Lay one block through the world's placement rule. */
function put(world, x, y, z, id) {
  world.place(x, y, z, id);
}

/**
 * Build the tower and the bridge the survey used to reach the crystal islet: a stone tower up
 * from the main isle and a floatstone span level with the islet's grass, joined at both ends.
 */
function buildBridge(world, island) {
  const z = island.z;
  const startX = island.x - 13;
  const ground = groundTop(world, startX - 1, z);
  // The islet's western edge on the bridge's row: the first tall column coming from the west.
  let edge = island.x + 12;
  for (let x = island.x - 10; x <= island.x + 12; x += 1) {
    if (world.topAt(x, z) > ground + 8) {
      edge = x;
      break;
    }
  }
  const bridgeY = world.topAt(edge, z);
  for (let dz = 0; dz <= 1; dz += 1) {
    for (let x = startX - 1; x <= startX; x += 1) {
      const base = groundTop(world, x, z + dz);
      if (base < 0) continue;
      for (let y = base + 1; y <= bridgeY - 1; y += 1) put(world, x, y, z + dz, STONE);
    }
    // Stop one block short of the islet: the span meets its grass face.
    for (let x = startX; x < edge; x += 1) put(world, x, bridgeY, z + dz, FLOATSTONE);
  }
  return { bridgeY, startX, edge, z };
}

/** start: the title over a wide look at the whole floating isle and its high neighbours. */
function stageStart(game) {
  game.run.mode = MODE_TITLE;
  const { world, player } = game;
  const cx = world.state.spawn.x;
  const cz = world.state.spawn.z;
  stand(player, cx + 42, 88, cz + 42, cx - 3, 56, cz - 3);
}

/**
 * play: a survey under way on the main isle. The lowest trunk of a tree by the spawn is mined
 * through the target the eye raycasts, so the tree really comes loose; the body backs off while it
 * climbs, then the eye follows it.
 */
function stagePlay(game) {
  game.run.mode = MODE_PLAY;
  const { world, player } = game;
  const spawn = world.state.spawn;

  // A little progress on the survey before the frame.
  advance(game, 35);
  collectUpTo(game, 2);
  advance(game, 3);

  // A tree south of the spawn with the most open ground behind it: cut at its lowest trunk block,
  // the body can back away to watch the whole tree come loose.
  const open = world.state.trees.filter((entry) => entry.z > spawn.z + 10);
  const tree = (open.length ? open : world.state.trees).reduce((best, entry) => {
    const room = retreatRoom(world, entry);
    const d = Math.hypot(entry.x - spawn.x, entry.z - spawn.z);
    if (!best || room > best.room || (room === best.room && d < best.d)) return { ...entry, room, d };
    return best;
  }, null);
  const sx = tree.x + 0.5;
  const sz = tree.z - 1.9;
  const feet = groundTop(world, sx, sz) + 1;
  const tx = tree.x + 0.5;
  const ty = tree.y + 1.5;
  const tz = tree.z + 0.5;
  stand(player, sx, feet, sz, tx, ty, tz);
  advance(game, 0.35);
  game.updateTarget();
  if (game.target) advance(game, 0.05, { ...IDLE, dig: true });
  // If the seed put another block under the crosshair, still take the trunk itself.
  if (world.get(tree.x, tree.y + 1, tree.z) !== AIR) game.digAt(tree.x, tree.y + 1, tree.z);

  // Back away from the drifting tree, then follow it up.
  advance(game, 2.6, { ...IDLE, forward: -1 });
  const floaters = world.floaters;
  if (floaters.length) {
    let cx = 0;
    let cy = 0;
    let cz = 0;
    for (const f of floaters) {
      cx += f.x + 0.5;
      cy += f.y + 0.5;
      cz += f.z + 0.5;
    }
    lookAt(player, cx / floaters.length, cy / floaters.length, cz / floaters.length);
  } else {
    lookAt(player, tree.x + 0.5, tree.y + 6, tree.z + 0.5);
  }
  // Tilt down a little so the isle's grass stays in the bottom of the frame under the drifting
  // tree, instead of the shot reading as sky with a tree pinned to it.
  player.pitch -= 0.24;
}

/**
 * A standable spot for the raft: solid main-isle ground with open sky above the deck, a dozen or
 * so metres out from the islet. Returns the farthest such spot, or null when the ring is all rim.
 */
function raftSpot(world, island) {
  for (let ring = 12; ring <= 18; ring += 2) {
    let best = null;
    for (let a = 0; a < 24; a += 1) {
      const angle = (a / 24) * Math.PI * 2;
      const x = Math.round(island.x + Math.cos(angle) * ring);
      const z = Math.round(island.z + Math.sin(angle) * ring);
      const ground = groundTop(world, x + 0.5, z + 0.5);
      if (ground < 40) continue;
      // The deck sits three above the ground, so the column and its headroom must be clear.
      let clear = true;
      for (let dz = -1; dz <= 1 && clear; dz += 1) {
        for (let dx = -1; dx <= 1; dx += 1) {
          for (let dy = 1; dy <= 4; dy += 1) {
            if (world.get(x + dx, ground + dy, z + dz) !== AIR) {
              clear = false;
              break;
            }
          }
        }
      }
      if (clear) best = { x, z, ground, ring };
    }
    if (best) return best;
  }
  return null;
}

/**
 * A 5 x 5 floatstone raft with a low rim on its far side, the column under it cut loose. The deck
 * is wide enough that a rider looking up at an islet still sees the boards underfoot.
 */
function buildRaft(world, x, z) {
  const ground = groundTop(world, x + 0.5, z + 0.5);
  const deckY = ground + 3;
  put(world, x, ground + 1, z, FLOATSTONE);
  put(world, x, ground + 2, z, FLOATSTONE);
  for (let dz = -2; dz <= 2; dz += 1) {
    for (let dx = -2; dx <= 2; dx += 1) put(world, x + dx, deckY, z + dz, FLOATSTONE);
    put(world, x + 2, deckY + 1, z + dz, FLOATSTONE);
  }
  // Cutting the column's foot loose is what starts the lift.
  world.dig(x, ground + 1, z);
  return { feet: deckY + 1, x: x + 0.5, z: z + 0.5 };
}

/**
 * twist: the survey rides a cut-loose floatstone raft up toward a crystal islet, with the islet's
 * crystal in sight. The body stands on the raft and the ordinary floater support carries it.
 */
function stageTwist(game) {
  game.run.mode = MODE_PLAY;
  const { world, player } = game;

  // The nearest crystal islet to the rim we are climbing beside; its crystal stays in view.
  const spawn = world.state.spawn;
  const island = world.state.skyIslands
    .filter((entry) => entry.feature === 'crystal')
    .sort((a, b) => Math.hypot(a.x - spawn.x, a.z - spawn.z) - Math.hypot(b.x - spawn.x, b.z - spawn.z))[0];
  const crystal = world.state.crystals.find((c) => c.kind === 'sky' && c.x === island.x && c.z === island.z);

  advance(game, 42);
  collectUpTo(game, 4, crystal);
  advance(game, 2);

  // Far enough out that the islet's underside and the gap beneath it are both in frame, but on
  // ground that actually holds the column: the scene is staged from a real raft, not a pose.
  const spot = raftSpot(world, island) ?? { x: island.x - 10, z: island.z + 3 };
  const raft = buildRaft(world, spot.x, spot.z);
  stand(player, raft.x, raft.feet, raft.z, island.x + 0.5, island.top + 2.5, island.z + 0.5);
  advance(game, 5);

  // Keep the raft in the bottom of the frame and the islet above it.
  const ty = crystal ? crystal.y + 0.5 : island.top + 2;
  lookAt(player, island.x + 0.5, ty, island.z + 0.5);
  player.pitch -= 0.34;
}

/**
 * end: the survey's sixth crystal. Five are recovered, the tower and span to the last islet are
 * built, the last crystal is broken, and the camera sits on the span looking at the islet.
 */
function stageEnd(game) {
  game.run.mode = MODE_PLAY;
  const { world, player } = game;

  advance(game, 74);
  const all = world.state.crystals.filter((c) => !c.collected);
  const spawn = world.state.spawn;
  const island = world.state.skyIslands
    .filter((entry) => entry.feature === 'crystal')
    .sort((a, b) => Math.hypot(a.x - spawn.x, a.z - spawn.z) - Math.hypot(b.x - spawn.x, b.z - spawn.z))[0];
  const target = all.find((c) => c.kind === 'sky' && c.x === island.x && c.z === island.z);

  const bridge = buildBridge(world, island);
  for (const crystal of all) if (crystal !== target) collect(game, crystal);

  // Break the sixth from the islet itself, so the win is won by the game's own rule.
  if (target) {
    stand(player, target.x + 0.5, bridge.bridgeY + 1, target.z + 2.5, target.x + 0.5, target.y + 0.5, target.z + 0.5);
    collect(game, target);
  }

  // The win screen wants the islet and the span in view; stand on the bridge's near end.
  stand(
    player,
    bridge.startX + 1.5,
    bridge.bridgeY + 1,
    bridge.z + 1.5,
    island.x + 0.5,
    bridge.bridgeY + 1,
    island.z + 0.5,
  );
  // Turn the islet clear of the win panel, so both the span and the isle it reaches stay in view.
  player.yaw += 0.5;
  player.pitch -= 0.06;
}

/** Set `game` to the named scene, or to start when the name is unknown. */
export function stageShot(name, game) {
  game.reset();
  if (name === 'play') stagePlay(game);
  else if (name === 'twist') stageTwist(game);
  else if (name === 'end') stageEnd(game);
  else stageStart(game);
}
