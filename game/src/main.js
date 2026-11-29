// Boot and the one loop: input is read once a frame, the game advances in fixed 1/60 s steps and
// the three.js view draws what is there. Title, play, paused, won and lost screens live in index.html.
//
// ?seed=N fixes the world. ?shot=start|play|twist|end (with &seed=N) stages that scene instead of
// running the loop, paints it twice and sets window.__shotReady for a screenshot.
import { createAudio } from './audio.js';
import { BLOCKS, CRYSTAL_TOTAL, HOTBAR, STEP } from './config.js';
import { createGame, MODE_LOST, MODE_PAUSED, MODE_PLAY, MODE_TITLE, MODE_WON } from './game.js';
import { createInput } from './input.js';
import { createRecords } from './records.js';
import { createRenderer } from './render.js';
import { stageShot } from './shots.js';

const MAX_FRAME = 0.2;
const params = new URLSearchParams(window.location.search);
const shot = params.get('shot');
const seedParam = Number.parseInt(params.get('seed') ?? '', 10);
const seed = Number.isInteger(seedParam) ? seedParam : Math.floor(Math.random() * 4294967296);

const canvas = document.getElementById('game');
const game = createGame(seed);
const view = createRenderer(canvas, game.world);
const audio = createAudio();
const records = createRecords();

const dom = {
  hud: document.getElementById('hud'),
  title: document.getElementById('title'),
  pause: document.getElementById('pause'),
  win: document.getElementById('win'),
  lose: document.getElementById('lose'),
  toast: document.getElementById('toast'),
  pips: document.getElementById('pips'),
  count: document.getElementById('crystalCount'),
  clock: document.getElementById('clock'),
  height: document.getElementById('height'),
  hotbar: document.getElementById('hotbar'),
  titleBest: document.getElementById('titleBest'),
  winResult: document.getElementById('winResult'),
  winBest: document.getElementById('winBest'),
  loseResult: document.getElementById('loseResult'),
};

const pips = [];
for (let i = 0; i < CRYSTAL_TOTAL; i += 1) {
  const pip = document.createElement('span');
  pip.className = 'pip';
  dom.pips.appendChild(pip);
  pips.push(pip);
}

const slots = [];
const slotCounts = [];
HOTBAR.forEach((id, i) => {
  const slot = document.createElement('div');
  slot.className = 'slot';
  slot.innerHTML = `<span class="key">${i + 1}</span><span class="swatch" style="background:${BLOCKS[id].color}"></span><span class="label">${BLOCKS[id].name}</span><span class="count">0</span>`;
  dom.hotbar.appendChild(slot);
  slots.push(slot);
  slotCounts.push(slot.querySelector('.count'));
});

function formatTime(seconds) {
  const total = Math.max(0, Math.floor(seconds));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

let shownMessage = '';
// The finished run's time and the resulting best, filled when the win event is played.
let winSummary = null;

/** Push the run's state onto the HUD and the screens. */
function updateHud() {
  const { run } = game;
  const playing = run.mode === MODE_PLAY || run.mode === MODE_PAUSED;
  dom.hud.classList.toggle('off', !playing);
  dom.title.classList.toggle('hidden', run.mode !== MODE_TITLE);
  dom.pause.classList.toggle('hidden', run.mode !== MODE_PAUSED);
  dom.win.classList.toggle('hidden', run.mode !== MODE_WON);
  dom.lose.classList.toggle('hidden', run.mode !== MODE_LOST);

  dom.count.textContent = `${run.crystals} / ${CRYSTAL_TOTAL}`;
  dom.clock.textContent = formatTime(run.time);
  dom.height.textContent = String(Math.round(game.player.body.y));
  pips.forEach((pip, i) => pip.classList.toggle('on', i < run.crystals));
  slots.forEach((slot, i) => slot.classList.toggle('active', i === run.slot));
  HOTBAR.forEach((id, i) => {
    const held = run.inventory[id] ?? 0;
    slotCounts[i].textContent = held;
    slots[i].classList.toggle('empty', held === 0);
  });

  if (run.message !== shownMessage) {
    shownMessage = run.message;
    dom.toast.textContent = run.message;
  }
  dom.toast.classList.toggle('show', Boolean(run.message));

  if (run.mode === MODE_TITLE) {
    const best = records.best();
    dom.titleBest.textContent = best === null ? 'BEST SURVEY · —' : `BEST SURVEY · ${formatTime(best)}`;
  }

  if (run.mode === MODE_WON) {
    const time = winSummary ? winSummary.time : run.time;
    dom.winResult.textContent = `SURVEY COMPLETE · ${formatTime(time)}`;
    dom.winBest.textContent = winSummary
      ? `${winSummary.improved ? 'NEW BEST' : 'BEST'} · ${formatTime(winSummary.best)}`
      : '';
  }
  if (run.mode === MODE_LOST) dom.loseResult.textContent = `CRYSTALS COLLECTED · ${run.crystals} / ${CRYSTAL_TOTAL}`;
}

/** Start or resume play, taking the pointer and waking the browser's audio. */
function takeControl(input) {
  audio.wake();
  input.lock();
}

/** Play the sounds for whatever the last steps emitted. */
function playEvents() {
  for (const event of game.events) {
    if (event.type === 'mine') {
      audio.mine();
      view.burst(event.x + 0.5, event.y + 0.5, event.z + 0.5, BLOCKS[event.id].color);
    } else if (event.type === 'place') audio.place();
    else if (event.type === 'detach') audio.whoosh();
    else if (event.type === 'jump') audio.jump();
    else if (event.type === 'bedrock') audio.bedrock();
    else if (event.type === 'crystal') {
      audio.crystal(event.count);
      view.crystalBurst(event.x + 0.5, event.y + 0.5, event.z + 0.5);
    }
    else if (event.type === 'win') {
      audio.win();
      const time = game.run.time;
      winSummary = { time, ...records.submit(time) };
    } else if (event.type === 'lose') audio.lose();
  }
  game.events.length = 0;
}

function runShot(name) {
  stageShot(name, game);
  let painted = 0;
  function paint() {
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        view.draw(1 / 60, game);
        updateHud();
        painted += 1;
        if (painted < 2) paint();
        else window.__shotReady = true;
      });
    });
  }
  paint();
}

function runGame() {
  const input = createInput(canvas);
  let accumulator = 0;
  let last = performance.now();

  function beginRun() {
    game.start();
    winSummary = null;
    takeControl(input);
  }

  function restartRun() {
    game.restart();
    winSummary = null;
    takeControl(input);
  }

  // The overlay's buttons: their clicks never reach the canvas, so they cannot also mine.
  for (const button of document.querySelectorAll('[data-action]')) {
    button.addEventListener('click', (event) => {
      event.stopPropagation();
      if (button.dataset.action === 'restart') restartRun();
      else if (button.dataset.action === 'start' && game.run.mode === MODE_TITLE) beginRun();
    });
  }

  document.addEventListener('pointerlockchange', () => {
    if (game.run.mode === MODE_PLAY && !input.isLocked()) game.run.mode = MODE_PAUSED;
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && game.run.mode === MODE_PLAY) {
      game.run.mode = MODE_PAUSED;
      document.exitPointerLock?.();
    }
  });

  function frame(now) {
    requestAnimationFrame(frame);
    const dt = Math.min((now - last) / 1000, MAX_FRAME);
    last = now;

    const controls = input.frame();
    if (controls.look.x || controls.look.y) game.player.applyLook(controls.look.x, controls.look.y);

    const { run } = game;
    if (controls.restart) {
      restartRun();
    } else if (run.mode === MODE_PLAY) {
      if (controls.pause) {
        run.mode = MODE_PAUSED;
        document.exitPointerLock?.();
      }
    } else if (run.mode === MODE_PAUSED) {
      if (controls.confirm || controls.clickedDig || controls.pause) {
        run.mode = MODE_PLAY;
        takeControl(input);
      }
    } else if (run.mode === MODE_TITLE) {
      if (controls.confirm || controls.clickedDig) beginRun();
    } else if (run.mode === MODE_WON || run.mode === MODE_LOST) {
      if (controls.confirm || controls.clickedDig) restartRun();
    }

    accumulator += dt;
    let steps = 0;
    while (accumulator >= STEP && steps < 5) {
      game.step(STEP, controls);
      accumulator -= STEP;
      steps += 1;
    }
    if (steps === 5) accumulator = 0;
    playEvents();

    if ((run.mode === MODE_WON || run.mode === MODE_LOST) && document.pointerLockElement) {
      document.exitPointerLock?.();
    }

    view.draw(dt, game);
    updateHud();
  }

  updateHud();
  requestAnimationFrame(frame);
}

if (shot) runShot(shot);
else runGame();

// A small handle for the console and for automated checks: read the live run without a build step.
window.__drift = { game, view };
