import './style.css';
import { Camera } from './render/camera';
import { LifeLayer } from './render/lifeLayer';
import { WorldRenderer } from './render/renderer';
import {
  DEFAULT_CONFIG,
  createStepper,
  createWorld,
  descendsFrom,
  spawn,
  type Genome,
  type Remains,
  type World,
} from './sim';
import { familyOf } from './render/morphology';
import { cloudEnabled, fetchRecent, fetchSpecimen, fetchStats, fileSpecimen, updateSpecimen } from './ui/cloud';
import { Director } from './ui/director';
import { createGenesisPanel } from './ui/genesis';
import { Descendants, newHistory, record, type History } from './ui/history';
import { createObservatoryPanel } from './ui/observatory';
import { createSpecimenPanel, specimenNumber, type ShareState } from './ui/specimen';
import { clearWorld, loadWorld, saveWorld, type Share } from './ui/storage';

const config = DEFAULT_CONFIG;

/** Simulation speed at x2, used to work out how much happened while the page was closed. */
const TICKS_PER_SECOND = 120;
/** The most a returning visitor's world is fast-forwarded. */
const MAX_CATCH_UP = 30_000;
const CATCH_UP_PER_FRAME = 500;
const SAVE_EVERY_MS = 10_000;

const wrapEl = document.querySelector<HTMLDivElement>('#world-wrap')!;
const canvas = document.querySelector<HTMLCanvasElement>('#world')!;
const markersEl = document.querySelector<HTMLDivElement>('#markers')!;
const hud = document.querySelector<HTMLDivElement>('#hud')!;
const toolbar = document.querySelector<HTMLDivElement>('#toolbar')!;
const createButton = document.querySelector<HTMLButtonElement>('#create')!;
const memoryButton = document.querySelector<HTMLButtonElement>('#memory')!;
const renderer = new WorldRenderer(canvas, config);
const lifeLayer = new LifeLayer(
  document.querySelector<HTMLCanvasElement>('#life')!,
  document.querySelector<HTMLCanvasElement>('#imprints')!,
  config,
);

const seedParam = new URLSearchParams(location.search).get('seed');
let world: World = createWorld(Number(seedParam ?? 1), config);
let step = createStepper(config);
let paused = false;
let ticksPerFrame = 2;
let showLife = true;
/** Ticks still to run, without drawing, to catch up on time away. */
let catchUp = 0;
let lastSave = performance.now();

/** A genome waiting for the visitor to choose its place, or null. */
let pending: Genome | null = null;
/** Statistics over time, for the observatory. */
let history: History = newHistory();

// --- Camera ---------------------------------------------------------------------
const camera = new Camera(config.size);
const director = new Director(config);
/** Zoom the camera settles at when it starts following a body. */
const FOLLOW_ZOOM = 5.5;
/** Seconds without input before the director takes the camera back. */
const IDLE_SECONDS = 20;
/** Whether the director may take over at all. Toggled with A. */
let auto = true;
/** Whether the camera is tied to the specimen that is open. */
let following = false;
let lastInput = -Infinity;
let directing = false;
let lastFrame = performance.now();
const touched = () => {
  lastInput = performance.now();
};

// --- Markers: rings over the canvas that follow particular lifeforms ---------

interface Marker {
  id: number;
  el: HTMLDivElement;
  label: HTMLSpanElement;
}
/** Lifeforms this visitor has released into the current world. */
const mine: Marker[] = [];

function makeMarker(id: number, className = ''): Marker {
  const el = document.createElement('div');
  el.className = `marker ${className}`;
  const label = document.createElement('span');
  el.append(label);
  markersEl.append(el);
  return { id, el, label };
}
/** The ring around whichever specimen is open in the archive. */
const selected = makeMarker(0, 'selected');
selected.el.hidden = true;

function countDescendants(id: number): number {
  let count = 0;
  for (let other = id + 1; other < world.parents.length; other++) {
    if (descendsFrom(world, other, id)) count++;
  }
  return count;
}

function placeMarker(m: Marker, describe: boolean): void {
  const alive = world.organisms.find((o) => o.id === m.id);
  const dead = alive ? undefined : world.remains.find((r) => r.id === m.id);
  const at = alive ?? dead;
  const [u, v] = at ? camera.toView(at.x, at.y) : [-1, -1];
  m.el.hidden = !at || u < 0 || u > 1 || v < 0 || v > 1;
  if (!at || m.el.hidden) return;
  m.el.style.left = `${u * 100}%`;
  m.el.style.top = `${v * 100}%`;
  m.el.classList.toggle('dead', !alive);
  // Near the right edge the label goes on the left, so it is not cut off.
  m.el.classList.toggle('left', u > 0.55);
  if (!describe) return;
  // Counting descendants walks the family tree, so only do it now and then.
  if (world.tick % 30 === 0 || m.label.textContent === '') {
    const descendants = countDescendants(m.id);
    m.label.textContent = alive
      ? `${specimenNumber(m.id)} · yours · energy ${Math.round(alive.energy)} · ${descendants} descendants`
      : `${specimenNumber(m.id)} · died · ${descendants} descendants · rewrote ${dead!.influence} strangers`;
  }
}

// --- Archive -------------------------------------------------------------------

const specimen = createSpecimenPanel(
  document.querySelector<HTMLDivElement>('#specimen')!,
  config,
  () => world,
  (id) => {
    // The address bar is the source of truth, so a specimen has a link.
    location.hash = id === null ? '' : `#/specimen/${id}`;
  },
  (id) => shareStateOf(id),
);

function route(): void {
  const shared = location.hash.match(/^#\/shared\/(\d+)$/);
  if (shared) {
    // A specimen from the shared archive: fetched, not part of this world.
    const cloudId = Number(shared[1]);
    selected.el.hidden = true;
    following = false;
    specimen.showShared('loading', cloudId);
    void fetchSpecimen(cloudId).then((found) => {
      if (location.hash === `#/shared/${cloudId}`) specimen.showShared(found ?? 'missing', cloudId);
    });
    return;
  }
  const match = location.hash.match(/^#\/specimen\/(\d+)$/);
  if (match) {
    selected.id = Number(match[1]);
    selected.label.textContent = specimenNumber(selected.id);
    specimen.open(selected.id);
    // Opening a specimen brings the camera to it.
    following = true;
    camera.release();
    camera.setTargetZoom(Math.max(camera.targetZoom, FOLLOW_ZOOM));
  } else {
    specimen.close();
    selected.el.hidden = true;
    following = false;
  }
}
addEventListener('hashchange', route);

// --- Genesis -------------------------------------------------------------------

const genesis = createGenesisPanel(document.querySelector<HTMLDivElement>('#genesis')!, {
  onChoosePlace(genome) {
    pending = genome;
    wrapEl.classList.add('placing');
  },
  onCancel() {
    pending = null;
    wrapEl.classList.remove('placing');
    toolbar.hidden = genesis.isOpen();
  },
});

function openGenesis(): void {
  observatory.close();
  genesis.open();
  toolbar.hidden = true;
  touched();
}
createButton.addEventListener('click', openGenesis);

// --- Observatory ---------------------------------------------------------------

const observatory = createObservatoryPanel(document.querySelector<HTMLDivElement>('#observatory')!, () => {
  toolbar.hidden = false;
});

function openObservatory(): void {
  observatory.open();
  toolbar.hidden = true;
  touched();
  if (!cloudEnabled) return;
  observatory.setShared('loading');
  void Promise.all([fetchStats(), fetchRecent()]).then(([stats, recent]) => {
    observatory.setShared(stats && recent ? { stats, recent } : 'unavailable');
  });
}
document.querySelector<HTMLButtonElement>('#observe')!.addEventListener('click', openObservatory);

function toggleMemory(): void {
  showLife = !showLife;
  memoryButton.textContent = showLife ? 'MEMORY' : 'LIVING';
}
memoryButton.addEventListener('click', toggleMemory);

function overview(): void {
  following = false;
  camera.lookAt(camera.x, camera.y, camera.minZoom);
}
document.querySelector<HTMLButtonElement>('#overview')!.addEventListener('click', overview);

// --- Shared archive ----------------------------------------------------------------
// When one of the visitor's own lifeforms dies it is filed with the server,
// and what it goes on to leave behind is sent again from time to time.

const shares = new Map<number, Share>();
const filing = new Set<number>();
const failed = new Set<number>();
const descendants = new Descendants();
let lastSync = 0;
const SYNC_EVERY_MS = 30_000;

function shareStateOf(id: number): ShareState {
  if (!mine.some((m) => m.id === id) || !world.remains.some((r) => r.id === id)) return null;
  const share = shares.get(id);
  if (share) return { cloudId: share.cloudId };
  if (!cloudEnabled || failed.has(id)) return 'unavailable';
  return 'filing';
}

function syncShares(now: number): void {
  if (!cloudEnabled || mine.length === 0) return;
  descendants.update(world);
  const due = now - lastSync > SYNC_EVERY_MS;
  for (const m of mine) {
    const r = world.remains.find((x) => x.id === m.id);
    if (!r) continue; // still alive
    const legacy = { descendants: descendants.of(r.id), influence: r.influence, kinInfluence: r.kinInfluence };
    const total = legacy.descendants + legacy.influence + legacy.kinInfluence;
    const share = shares.get(r.id);

    if (!share) {
      if (filing.has(r.id) || failed.has(r.id)) continue;
      filing.add(r.id);
      void fileSpecimen({
        worldSeed: world.seed,
        localId: r.id,
        family: familyOf(r.genome),
        genome: r.genome,
        generation: r.generation,
        lifespan: r.deathTick - r.birthTick,
        cause: r.cause,
        x: r.x,
        y: r.y,
        path: r.path.slice(0, 400),
        ...legacy,
      }).then((filed) => {
        filing.delete(r.id);
        if (!filed) {
          failed.add(r.id); // not retried until the page is reloaded
          return;
        }
        shares.set(r.id, { localId: r.id, cloudId: filed.specimen.id, editToken: filed.editToken, sent: total });
        save();
      });
    } else if (due && total > share.sent) {
      share.sent = total;
      void updateSpecimen(share.cloudId, share.editToken, legacy);
    }
  }
  if (due) lastSync = now;
}

// --- World lifecycle -------------------------------------------------------------

function save(): void {
  lastSave = performance.now();
  void saveWorld({
    world,
    mine: mine.map((m) => m.id),
    savedAt: Date.now(),
    history,
    shares: [...shares.values()],
  }).catch(() => undefined);
}

function reset(newSeed: number): void {
  world = createWorld(newSeed, config);
  step = createStepper(config);
  for (const m of mine) m.el.remove();
  mine.length = 0;
  shares.clear();
  filing.clear();
  failed.clear();
  history = newHistory();
  catchUp = 0;
  lifeLayer.rebuild(world);
  camera.jumpTo(config.size / 2, config.size / 2, camera.minZoom);
  location.hash = '';
  void clearWorld();
}

// A world saved earlier is picked up again, unless the address asks for a particular seed.
if (seedParam === null) {
  void loadWorld().then((saved) => {
    if (!saved || saved.world.food.length !== config.size * config.size) return;
    world = saved.world;
    step = createStepper(config);
    for (const id of saved.mine) mine.push(makeMarker(id));
    for (const share of saved.shares ?? []) shares.set(share.localId, share);
    history = saved.history ?? newHistory();
    const away = Math.max(0, Date.now() - saved.savedAt) / 1000;
    catchUp = Math.min(MAX_CATCH_UP, Math.floor(away * TICKS_PER_SECOND));
    lifeLayer.rebuild(world);
    route();
  });
}
addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') save();
});
addEventListener('pagehide', save);

// --- Input -------------------------------------------------------------------------

addEventListener('keydown', (e) => {
  if ((e.target as HTMLElement).tagName === 'INPUT') return;
  touched();
  if (e.code === 'KeyA') {
    auto = !auto;
    if (auto) lastInput = -Infinity; // hand over straight away
    return;
  }
  if (e.code === 'Digit0' || e.code === 'KeyO') {
    overview();
    return;
  }
  if (e.code === 'KeyD') {
    if (observatory.isOpen()) {
      observatory.close();
      toolbar.hidden = false;
    } else if (!genesis.isOpen()) openObservatory();
    return;
  }
  if (e.code === 'Space') {
    paused = !paused;
    e.preventDefault();
  } else if (e.code === 'ArrowRight') ticksPerFrame = Math.min(32, ticksPerFrame * 2);
  else if (e.code === 'ArrowLeft') ticksPerFrame = Math.max(1, ticksPerFrame / 2);
  else if (e.code === 'KeyR') reset(world.seed + 1);
  else if (e.code === 'KeyM') toggleMemory();
  else if (e.code === 'KeyG' && !genesis.isOpen()) openGenesis();
  else if (e.code === 'Escape') location.hash = '';
});

/** Pointer position as a fraction of the view. */
function toView(e: { clientX: number; clientY: number }): [number, number] {
  const rect = canvas.getBoundingClientRect();
  return [(e.clientX - rect.left) / rect.width, (e.clientY - rect.top) / rect.height];
}
/** Pointer position in world units. */
function toWorld(e: { clientX: number; clientY: number }): [number, number] {
  return camera.toWorld(...toView(e));
}
/** How close, in world units, a click has to be. Tighter when zoomed in. */
const pickReach = (base: number) => base / Math.sqrt(camera.zoom);

/** Zooms by `factor` about a point of the view. While following, only the distance changes. */
function zoomBy(factor: number, at: { clientX: number; clientY: number }): void {
  if (following) camera.setTargetZoom(camera.targetZoom * factor);
  else camera.zoomAt(...toView(at), factor);
}

wrapEl.addEventListener(
  'wheel',
  (e) => {
    e.preventDefault();
    touched();
    zoomBy(Math.exp(-e.deltaY * 0.0016), e);
  },
  { passive: false },
);

/** The nearest of `things` to (x, y) within `reach`, measured around the world's edges. */
function nearest<T extends { x: number; y: number }>(things: readonly T[], x: number, y: number, reach: number): T | null {
  let best: T | null = null;
  let bestDist = reach;
  for (const thing of things) {
    let dx = Math.abs(thing.x - x);
    let dy = Math.abs(thing.y - y);
    if (dx > config.size / 2) dx = config.size - dx;
    if (dy > config.size / 2) dy = config.size - dy;
    const dist = Math.sqrt(dx * dx + dy * dy);
    if (dist < bestDist) {
      bestDist = dist;
      best = thing;
    }
  }
  return best;
}

function describeGround(x: number, y: number): void {
  const r: Remains | null = nearest(world.remains, x, y, config.remainsRadius);
  genesis.setGroundInfo(
    r
      ? `BENEATH THIS PLACE\n${specimenNumber(r.id)} · generation ${r.generation}\nrewrote ${r.influence} strangers, ${r.kinInfluence} of its own line`
      : 'BENEATH THIS PLACE\nNo one has died here yet.',
  );
}

/** A tap or click that was not a drag: pick a body, or place the pending lifeform. */
function tap(e: PointerEvent): void {
  const [x, y] = toWorld(e);
  // A finger is blunter than a mouse pointer.
  const reach = e.pointerType === 'touch' ? 1.8 : 1;
  if (!pending) {
    // The living are picked first; in memory view, or where no one is, the dead.
    const hit =
      (showLife && nearest(world.organisms, x, y, pickReach(5) * reach)) ||
      nearest(world.remains, x, y, pickReach(3.5) * reach);
    if (hit) location.hash = `#/specimen/${hit.id}`;
    return;
  }
  const organism = spawn(world, config, pending, x, y, null, 0, config.startEnergy);
  mine.push(makeMarker(organism.id));

  pending = null;
  wrapEl.classList.remove('placing');
  genesis.close();
  toolbar.hidden = false;
  if (!showLife) toggleMemory();
  save();
}

// One pointer drags to pan; two pinch to zoom; a press that does not move is a tap.
// Pointer events cover mouse, pen and touch with the same code.
const pointers = new Map<number, { x: number; y: number }>();
let dragFrom: { x: number; y: number; cx: number; cy: number } | null = null;
let dragged = false;
let pinchDistance = 0;

wrapEl.addEventListener('pointerdown', (e) => {
  touched();
  wrapEl.setPointerCapture(e.pointerId);
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (pointers.size === 1) {
    dragged = false;
    dragFrom = pending ? null : { x: e.clientX, y: e.clientY, cx: camera.x, cy: camera.y };
    if (pending) describeGround(...toWorld(e));
  } else if (pointers.size === 2) {
    const [a, b] = [...pointers.values()];
    pinchDistance = Math.hypot(a.x - b.x, a.y - b.y);
    dragged = true; // two fingers are never a tap
    dragFrom = null;
  }
});

wrapEl.addEventListener('pointermove', (e) => {
  const known = pointers.get(e.pointerId);
  if (known) {
    known.x = e.clientX;
    known.y = e.clientY;
  }

  if (pointers.size === 2) {
    const [a, b] = [...pointers.values()];
    const distance = Math.hypot(a.x - b.x, a.y - b.y);
    if (pinchDistance > 0 && distance > 0) {
      zoomBy(distance / pinchDistance, { clientX: (a.x + b.x) / 2, clientY: (a.y + b.y) / 2 });
    }
    pinchDistance = distance;
    return;
  }

  if (dragFrom && known) {
    const dx = e.clientX - dragFrom.x;
    const dy = e.clientY - dragFrom.y;
    if (!dragged && Math.hypot(dx, dy) < 6) return;
    dragged = true;
    following = false;
    wrapEl.classList.add('dragging');
    const unitsPerPx = camera.spanX / canvas.getBoundingClientRect().width;
    camera.jumpTo(dragFrom.cx - dx * unitsPerPx, dragFrom.cy - dy * unitsPerPx);
    return;
  }

  // Hovering, which only a mouse can do.
  const [x, y] = toWorld(e);
  if (pending) {
    describeGround(x, y);
  } else if (e.pointerType === 'mouse') {
    const hit = (showLife && nearest(world.organisms, x, y, pickReach(5))) || nearest(world.remains, x, y, pickReach(3.5));
    wrapEl.classList.toggle('pickable', !!hit);
  }
});

function release(e: PointerEvent, cancelled: boolean): void {
  const wasOnly = pointers.size === 1 && pointers.has(e.pointerId);
  pointers.delete(e.pointerId);
  wrapEl.classList.remove('dragging');
  dragFrom = null;
  pinchDistance = 0;
  if (wasOnly && !dragged && !cancelled) tap(e);
}
wrapEl.addEventListener('pointerup', (e) => release(e, false));
wrapEl.addEventListener('pointercancel', (e) => release(e, true));

// --- Frame ---------------------------------------------------------------------------

function frame(now: number): void {
  if (catchUp > 0) {
    const batch = Math.min(CATCH_UP_PER_FRAME, catchUp);
    for (let i = 0; i < batch; i++) step(world);
    catchUp -= batch;
    // The deaths that were skipped get their imprints all at once.
    if (catchUp === 0) lifeLayer.rebuild(world);
  } else if (!paused) {
    for (let i = 0; i < ticksPerFrame; i++) lifeLayer.addEvents(step(world));
  }
  record(history, world);

  // Camera: the director when nobody is doing anything, otherwise the visitor.
  const busy = genesis.isOpen() || pending !== null || specimen.current() !== null;
  const shouldDirect = auto && !busy && now - lastInput > IDLE_SECONDS * 1000 && catchUp === 0;
  if (shouldDirect && !directing) director.reset();
  directing = shouldDirect;
  if (directing) {
    director.update(world, camera, now / 1000);
  } else if (following && specimen.current() !== null) {
    const id = specimen.current();
    const subject = world.organisms.find((o) => o.id === id) ?? world.remains.find((r) => r.id === id);
    if (subject) camera.track(subject.x, subject.y);
  }
  camera.aspect = wrapEl.clientWidth / Math.max(1, wrapEl.clientHeight);
  camera.update((now - lastFrame) / 1000);
  lastFrame = now;

  // While choosing a place the visitor sees only the ground.
  renderer.draw(world, camera, { showLife: showLife && !pending });
  lifeLayer.draw(world, camera, now / 1000, showLife && !pending);
  for (const m of mine) placeMarker(m, true);
  if (specimen.current() !== null) placeMarker(selected, false);
  specimen.update(world);
  genesis.animate(now / 1000);
  observatory.update(world, history, mine.map((m) => m.id));
  if (catchUp === 0) syncShares(now);

  if (now - lastSave > SAVE_EVERY_MS && catchUp === 0) save();

  let rewritten = 0;
  for (const r of world.remains) rewritten += r.influence;
  const view =
    catchUp > 0
      ? `CATCHING UP ${catchUp}`
      : pending
        ? 'CHOOSING A PLACE'
        : directing
          ? `AUTO · ${director.shot}${director.subject ? ' ' + specimenNumber(director.subject) : ''}`
          : following && specimen.current() !== null
            ? `FOLLOWING ${specimenNumber(specimen.current()!)}`
            : showLife
              ? 'LIVING'
              : 'MEMORY';
  hud.textContent =
    `${view}   SEED ${world.seed}   TICK ${world.tick}   x${ticksPerFrame}${paused ? '   PAUSED' : ''}\n` +
    `POPULATION ${world.organisms.length}   GENERATION ${world.maxGeneration}   EXTINCT ${world.totalDeaths}   REWRITTEN ${rewritten}`;
  requestAnimationFrame(frame);
}
route();
requestAnimationFrame(frame);
