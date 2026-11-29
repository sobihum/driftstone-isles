// The surveyor: a first-person body that walks, jumps and falls through the grid. Movement is
// resolved one axis at a time against the voxel AABBs, which keeps wall sliding and landing crisp.
import { PLAYER, WORLD } from './config.js';

const EPS = 0.0001;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

function blocked(world, x, y, z) {
  const h = PLAYER.half;
  const minX = Math.floor(x - h + EPS);
  const maxX = Math.floor(x + h - EPS);
  const minY = Math.floor(y + EPS);
  const maxY = Math.floor(y + PLAYER.height - EPS);
  const minZ = Math.floor(z - h + EPS);
  const maxZ = Math.floor(z + h - EPS);
  for (let by = minY; by <= maxY; by += 1) {
    for (let bz = minZ; bz <= maxZ; bz += 1) {
      for (let bx = minX; bx <= maxX; bx += 1) {
        if (world.solid(bx, by, bz)) return true;
      }
    }
  }
  return false;
}

export function createPlayer(world) {
  const player = {
    body: { x: world.state.spawn.x, y: world.state.spawn.y, z: world.state.spawn.z },
    velocity: { x: 0, y: 0, z: 0 },
    yaw: PLAYER.spawnYaw,
    pitch: -0.06,
    onGround: false,
    feet: 0,
  };

  player.reset = () => {
    player.body.x = world.state.spawn.x;
    player.body.y = world.state.spawn.y;
    player.body.z = world.state.spawn.z;
    player.velocity.x = 0;
    player.velocity.y = 0;
    player.velocity.z = 0;
    player.yaw = PLAYER.spawnYaw;
    player.pitch = -0.06;
    player.onGround = false;
  };

  /** Mouse look, in pixels. */
  player.applyLook = (dx, dy) => {
    if (!dx && !dy) return;
    player.yaw -= dx * PLAYER.look;
    player.pitch = clamp(player.pitch - dy * PLAYER.look, -1.45, 1.45);
  };

  player.eye = () => ({ x: player.body.x, y: player.body.y + PLAYER.eye, z: player.body.z });

  player.direction = () => {
    const cp = Math.cos(player.pitch);
    return { x: -Math.sin(player.yaw) * cp, y: Math.sin(player.pitch), z: -Math.cos(player.yaw) * cp };
  };

  /**
   * Carry the body by a small offset, for a floater's drift under the player's feet. Each axis is
   * tested against the grid, so riding a drifting block never pushes the body into stone.
   */
  player.shift = (dx, dy, dz) => {
    const body = player.body;
    if (dx) {
      body.x += dx;
      if (blocked(world, body.x, body.y, body.z)) body.x -= dx;
    }
    if (dz) {
      body.z += dz;
      if (blocked(world, body.x, body.y, body.z)) body.z -= dz;
    }
    if (dy) {
      body.y += dy;
      if (blocked(world, body.x, body.y, body.z)) body.y -= dy;
    }
  };

  /**
   * Advance one fixed step: look is applied by the caller, `move.forward`, `move.strafe` are in
   * [-1, 1], and `jump` is held. Returns true on the step a jump starts.
   */
  player.update = (dt, move, jump) => {
    const forward = move.forward;
    const strafe = move.strafe;
    let wx = -Math.sin(player.yaw) * forward + Math.cos(player.yaw) * strafe;
    let wz = -Math.cos(player.yaw) * forward - Math.sin(player.yaw) * strafe;
    const length = Math.hypot(wx, wz);
    if (length > 1) {
      wx /= length;
      wz /= length;
    }
    const speed = PLAYER.speed;
    const accel = (player.onGround ? 46 : 14) * dt;
    const approach = (value, target) => {
      if (value < target) return Math.min(target, value + accel);
      return Math.max(target, value - accel);
    };
    player.velocity.x = approach(player.velocity.x, wx * speed);
    player.velocity.z = approach(player.velocity.z, wz * speed);

    let jumped = false;
    if (jump && player.onGround) {
      player.velocity.y = PLAYER.jump;
      player.onGround = false;
      jumped = true;
    }
    player.velocity.y = Math.max(-38, player.velocity.y - PLAYER.gravity * dt);

    const body = player.body;
    body.x += player.velocity.x * dt;
    if (blocked(world, body.x, body.y, body.z)) {
      body.x -= player.velocity.x * dt;
      player.velocity.x = 0;
    }
    body.z += player.velocity.z * dt;
    if (blocked(world, body.x, body.y, body.z)) {
      body.z -= player.velocity.z * dt;
      player.velocity.z = 0;
    }

    const dy = player.velocity.y * dt;
    body.y += dy;
    player.onGround = false;
    if (blocked(world, body.x, body.y, body.z)) {
      body.y -= dy;
      if (dy < 0) player.onGround = true;
      player.velocity.y = 0;
    }
    // The run ends in the void long before this floor; it only keeps the body's arithmetic sane.
    if (body.y < -200) {
      body.y = -200;
      player.velocity.y = 0;
    }
    return jumped;
  };

  return player;
}
