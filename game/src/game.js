// The run itself: mining and building through the target cell, collecting the six skycrystals,
// losing to the void, and restarting. Rendering and sound live elsewhere; this module only emits
// small events for the presentation layer to play.
import {
  AIR, BEDROCK, BLOCKS, CRYSTAL_TOTAL, DIRT, GRASS, HOTBAR, MESSAGES, PLAYER, SKYCRYSTAL, STARTER,
  STEP, WORLD,
} from './config.js';
import { createPlayer } from './player.js';
import { createRandom } from './random.js';
import { createWorld } from './world.js';

export const MODE_TITLE = 'title';
export const MODE_PLAY = 'play';
export const MODE_PAUSED = 'paused';
export const MODE_WON = 'won';
export const MODE_LOST = 'lost';

const MESSAGE_TIME = 2.6;

export function createGame(seed) {
  let currentSeed = seed >>> 0;
  let world = createWorld(createRandom(currentSeed));
  let player = createPlayer(world);
  // How many of each block kind the survey carries: mined blocks add to it, building spends it.
  const inventory = new Uint16Array(BLOCKS.length);

  const run = {
    mode: MODE_TITLE,
    crystals: 0,
    time: 0,
    wonAt: 0,
    slot: 0,
    message: '',
    messageTimer: 0,
    digClock: 0,
    placeClock: 0,
    seed: currentSeed,
    inventory,
  };
  const events = [];
  let target = null;

  function setMessage(text) {
    run.message = text;
    run.messageTimer = MESSAGE_TIME;
  }

  function emit(type, detail = {}) {
    events.push({ type, ...detail });
  }

  function resetRun() {
    run.crystals = 0;
    run.time = 0;
    run.wonAt = 0;
    run.slot = 0;
    run.message = '';
    run.messageTimer = 0;
    run.digClock = 0;
    run.placeClock = 0;
    run.seed = currentSeed;
    inventory.fill(0);
    for (const id of HOTBAR) inventory[id] = STARTER;
    events.length = 0;
    player.reset();
    target = null;
  }

  /** Fresh isles from this run's seed (used by staged screenshots). */
  function reset() {
    world = createWorld(createRandom(currentSeed));
    player = createPlayer(world);
    resetRun();
    run.mode = MODE_PLAY;
  }

  /** Start from the title screen: the world is already built and untouched. */
  function start() {
    resetRun();
    run.mode = MODE_PLAY;
  }

  /** R: a new seed, a new survey. */
  function restart() {
    currentSeed = (currentSeed + 1) >>> 0;
    reset();
  }

  function updateTarget() {
    if (!world) {
      target = null;
      return;
    }
    target = world.raycast(player.eye(), player.direction(), PLAYER.reach);
  }

  function win() {
    run.mode = MODE_WON;
    run.wonAt = run.time;
    setMessage('The isles awaken');
    emit('win');
  }

  function lose() {
    run.mode = MODE_LOST;
    emit('lose');
  }

  /** Break one block into the inventory and account for crystals. Returns the removed id. */
  function breakBlock(x, y, z) {
    const id = world.get(x, y, z);
    if (id === AIR) return AIR;
    if (id === BEDROCK) {
      setMessage(MESSAGES.bedrock);
      emit('bedrock');
      return BEDROCK;
    }
    const removed = world.dig(x, y, z);
    if (removed === AIR) return AIR;
    // Digging grass yields dirt: the turf comes away from the soil and only the soil keeps.
    const gained = removed === GRASS ? DIRT : removed;
    inventory[gained] = Math.min(65535, inventory[gained] + 1);
    if (removed === SKYCRYSTAL) {
      world.collectCrystal(x, y, z);
      run.crystals += 1;
      setMessage(MESSAGES.crystal(run.crystals));
      emit('crystal', { count: run.crystals, x, y, z });
      if (run.crystals >= CRYSTAL_TOTAL) win();
    } else {
      emit('mine', { id: removed, x, y, z });
    }
    return removed;
  }

  function mineTarget() {
    if (!target) return false;
    return breakBlock(target.x, target.y, target.z) !== AIR;
  }

  function cellTouchesPlayer(x, y, z) {
    const body = player.body;
    const h = PLAYER.half;
    return (
      x + 1 > body.x - h && x < body.x + h &&
      z + 1 > body.z - h && z < body.z + h &&
      y + 1 > body.y + 0.001 && y < body.y + PLAYER.height - 0.001
    );
  }

  function placeTarget() {
    if (!target) return false;
    const x = target.x + target.nx;
    const y = target.y + target.ny;
    const z = target.z + target.nz;
    if (cellTouchesPlayer(x, y, z)) return false;
    const id = HOTBAR[run.slot] ?? DIRT;
    if (!inventory[id]) {
      setMessage(MESSAGES.empty(BLOCKS[id].name));
      return false;
    }
    if (!world.place(x, y, z, id)) return false;
    inventory[id] -= 1;
    emit('place', { id, x, y, z });
    return true;
  }

  /**
   * Ride the Upfall: if a floater's top face is under the feet, stand on it instead of falling
   * through and take its drift, so a detached pillar carries the player up like a lift.
   */
  function rideFloaters() {
    if (player.velocity.y > 0.01) return;
    const support = world.supportUnder(player.body);
    if (!support) return;
    const top = support.y + 1;
    const lift = top - player.body.y;
    // shift() refuses a lift that would push the body into the grid, so a lift under a low
    // ceiling stalls the rider instead of burying them in stone.
    if (lift > 0) player.shift(0, lift, 0);
    player.velocity.y = 0;
    player.onGround = true;
    player.shift(support.dxStep, 0, support.dzStep);
  }

  function step(dt, controls) {
    if (run.messageTimer > 0) {
      run.messageTimer -= dt;
      if (run.messageTimer <= 0) run.message = '';
    }
    if (run.mode !== MODE_PLAY) return;
    run.time += dt;
    if (controls.slot >= 0 && controls.slot < HOTBAR.length) run.slot = controls.slot;

    const detached = world.floatStep(dt);
    if (detached) {
      emit('detach', { count: detached });
      // A fresh Crystal found! keeps the toast; the drift note waits for a quiet HUD.
      if (run.messageTimer <= 0) setMessage(MESSAGES.upfall);
    }

    const jumped = player.update(dt, { forward: controls.forward, strafe: controls.strafe }, controls.jump);
    if (jumped) emit('jump');
    rideFloaters();

    updateTarget();

    run.digClock = Math.max(0, run.digClock - dt);
    run.placeClock = Math.max(0, run.placeClock - dt);
    if (controls.dig && run.digClock <= 0) {
      if (mineTarget()) run.digClock = 0.17;
      else run.digClock = 0.12;
    }
    if (controls.place && run.placeClock <= 0) {
      if (placeTarget()) run.placeClock = 0.22;
      else run.placeClock = 0.15;
    }

    if (player.body.y < WORLD.voidY) lose();
  }

  const game = {
    run,
    events,
    get world() {
      return world;
    },
    get player() {
      return player;
    },
    get target() {
      return target;
    },
    setTarget(next) {
      target = next;
    },
    step,
    start,
    reset,
    restart,
    setMessage,
    breakBlock,
    updateTarget,
    digAt: (x, y, z) => breakBlock(x, y, z),
    placeAt: (x, y, z, id) => world.place(x, y, z, id),
    blocks: BLOCKS,
  };
  return game;
}
