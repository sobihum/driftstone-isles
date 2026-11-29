// Keyboard, mouse and pointer lock. `frame()` is read once per rendered frame and resets the
// edge-triggered bits (digits, restart, pause, confirm); held keys and buttons stay held.
const SLOT_KEYS = ['Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5'];

export function createInput(canvas) {
  const keys = new Set();
  const pressed = new Set();
  const mouse = { left: false, right: false };
  const clicked = { left: false, right: false };
  let lookX = 0;
  let lookY = 0;
  let locked = false;

  function onKeyDown(event) {
    if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Tab'].includes(event.code)) event.preventDefault();
    if (!event.repeat) pressed.add(event.code);
    keys.add(event.code);
  }
  function onKeyUp(event) {
    keys.delete(event.code);
  }
  function onMouseDown(event) {
    if (event.button === 0) {
      mouse.left = true;
      clicked.left = true;
    } else if (event.button === 2) {
      mouse.right = true;
      clicked.right = true;
    }
  }
  function onMouseUp(event) {
    if (event.button === 0) mouse.left = false;
    else if (event.button === 2) mouse.right = false;
  }
  function onMouseMove(event) {
    if (!locked) return;
    lookX += event.movementX;
    lookY += event.movementY;
  }
  function onLockChange() {
    locked = document.pointerLockElement === canvas;
  }

  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  window.addEventListener('mouseup', onMouseUp);
  window.addEventListener('blur', () => {
    keys.clear();
    mouse.left = false;
    mouse.right = false;
  });
  canvas.addEventListener('mousedown', onMouseDown);
  canvas.addEventListener('mousemove', onMouseMove);
  canvas.addEventListener('contextmenu', (event) => event.preventDefault());
  document.addEventListener('pointerlockchange', onLockChange);

  return {
    /** Request pointer lock; call from a real user gesture. */
    lock() {
      try {
        // Newer browsers return a promise that rejects when lock is refused (for example in
        // headless Chrome); swallow it so a refused lock never surfaces as a console error.
        const request = canvas.requestPointerLock();
        if (request && typeof request.catch === 'function') request.catch(() => {});
      } catch {
        // Pointer lock can be refused; play still works by clicking the canvas.
      }
    },
    isLocked: () => locked,
    /** Everything the loop needs for one frame, consuming edge-triggered actions. */
    frame() {
      let slot = -1;
      for (let i = 0; i < SLOT_KEYS.length; i += 1) if (pressed.has(SLOT_KEYS[i])) slot = i;
      const frame = {
        forward: (keys.has('KeyW') || keys.has('ArrowUp') ? 1 : 0) - (keys.has('KeyS') || keys.has('ArrowDown') ? 1 : 0),
        strafe: (keys.has('KeyD') || keys.has('ArrowRight') ? 1 : 0) - (keys.has('KeyA') || keys.has('ArrowLeft') ? 1 : 0),
        jump: keys.has('Space'),
        look: { x: lookX, y: lookY },
        slot,
        // A click that begins and ends between two frames still counts: the edge bits are folded
        // into the held state for the one frame that samples them, then cleared below.
        dig: mouse.left || clicked.left,
        place: mouse.right || clicked.right,
        clickedDig: clicked.left,
        clickedPlace: clicked.right,
        restart: pressed.has('KeyR'),
        pause: pressed.has('Escape') || pressed.has('KeyP'),
        confirm: pressed.has('Enter') || pressed.has('Space'),
      };
      lookX = 0;
      lookY = 0;
      clicked.left = false;
      clicked.right = false;
      pressed.clear();
      return frame;
    },
    clearMouse() {
      mouse.left = false;
      mouse.right = false;
    },
  };
}
