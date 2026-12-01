import './style.css';
import { familyOf } from './render/morphology';
import { FALL_SECONDS, World3D, type ViewMode } from './render3d/scene';
import {
  DEFAULT_CONFIG,
  createStepper,
  createWorld,
  descendsFrom,
  spawn,
  type Genome,
  type Organism,
  type Remains,
  type World,
  type WorldEvent,
} from './sim';
import { cloudEnabled, fetchRecent, fetchSpecimen, fetchStats, fileSpecimen, updateSpecimen } from './ui/cloud';
import { createGenesisPanel } from './ui/genesis';
import { Descendants, newHistory, record, type History } from './ui/history';
import { createObservatoryPanel } from './ui/observatory';
import { createPlatePanel } from './ui/plate';
import { createSpecimenPanel, specimenNumber, type ShareState } from './ui/specimen';
import { clearWorld, loadWorld, saveWorld, type Share } from './ui/storage';

/**
 * The piece has three acts, and the camera is how they are told.
 *
 *   life    the camera stays with one body: the one the visitor made, or one they chose
 *   fall    it dies; the camera goes down with it to the bed
 *   after   the camera waits at the grave while time runs fast, and the
 *           visitor watches what the dead go on to change
 *
 * Outside the acts there is the overview, where the whole world can be seen
 * and a new lifeform placed, and the studio, where one is made.
 */

const config = DEFAULT_CONFIG;

/** Simulation speed in the overview, used to work out how much happened while the page was closed. */
const TICKS_PER_SECOND = 48;
const MAX_CATCH_UP = 30_000;
/** A new world is run this far before it is shown, so the first thing a visitor sees already has a past. */
const PREHISTORY = 6000;
const CATCH_UP_PER_FRAME = 500;
const SAVE_EVERY_MS = 10_000;
/** Ticks per frame in each mode, before the visitor's own speed setting. A life is watched slowly. */
const PACE: Record<ViewMode, number> = { overview: 0.8, follow: 0.3, fall: 0.2, after: 4, studio: 0.5 };
/** A visitor's lifeform starts well fed, so it has a life worth watching. */
const VISITOR_ENERGY = 88;
/** Seconds without input before the piece starts showing itself. */
const IDLE_SECONDS = 14;
/** Seconds a visitor is left at the grave of their own lifeform before its plate is offered. */
const PLATE_AFTER = 28;
/** Seconds the unattended camera waits at a grave before moving on. */
const AUTO_LINGER = 16;

const wrapEl = document.querySelector<HTMLDivElement>('#world-wrap')!;
const canvas = document.querySelector<HTMLCanvasElement>('#world')!;
const markersEl = document.querySelector<HTMLDivElement>('#markers')!;
const hud = document.querySelector<HTMLDivElement>('#hud')!;
const caption = document.querySelector<HTMLDivElement>('#caption')!;
const toolbar = document.querySelector<HTMLDivElement>('#toolbar')!;
const createButton = document.querySelector<HTMLButtonElement>('#create')!;
const memoryButton = document.querySelector<HTMLButtonElement>('#memory')!;
const scene = new World3D(canvas, config);

const seedParam = new URLSearchParams(location.search).get('seed');
let world: World = createWorld(Number(seedParam ?? 1), config);
let step = createStepper(config);
let paused = false;
/** The visitor's own multiplier on the pace of the current mode. */
let speed = 1;
let tickDebt = 0;
let showLife = true;
const params = new URLSearchParams(location.search);
let catchUp = Number(params.get('age') ?? PREHISTORY);
let lastSave = performance.now();
let lastFrame = performance.now();
let history: History = newHistory();
const descendants = new Descendants();

// --- The acts ---------------------------------------------------------------------

let mode: ViewMode = 'overview';
/** The body the camera is with, living or (in fall and after) dead. */
let subjectId: number | null = null;
let anchor: [number, number] = [config.size / 2, config.size / 2];
let fallStarted = 0;
let afterStarted = 0;
/** A genome waiting for the visitor to choose its place, or null. */
let pending: Genome | null = null;
/** Lifeforms this visitor has released into the current world. */
const mine = new Set<number>();
/** For each of the dead: the ids of births its remains went on to rewrite. */
const rewrittenBy = new Map<number, number[]>();

/** True while nobody is touching anything and the piece is showing itself. */
let unattended = false;
let lastInput = performance.now();
const touched = () => {
  lastInput = performance.now();
  unattended = false;
};

function follow(id: number): void {
  subjectId = id;
  mode = 'follow';
  caption.hidden = true;
}

function leave(): void {
  mode = 'overview';
  subjectId = null;
  caption.hidden = true;
  if (location.hash.startsWith('#/specimen')) location.hash = '';
}

function beginFall(id: number, x: number, y: number, now: number): void {
  subjectId = id;
  anchor = [x, y];
  mode = 'fall';
  fallStarted = now;
  showCaption(`${specimenNumber(id)} has died.`, []);
}

/** The oldest living body: the one most likely to show a whole ending soon. */
function eldest(): Organism | null {
  if (world.organisms.length === 0) return null;
  const left = (o: Organism) => o.age / (config.baseLifespan * (0.7 + 0.6 * o.genome.resilience));
  return world.organisms.reduce((best, o) => (left(o) > left(best) ? o : best));
}

function showCaption(text: string, actions: [string, () => void][]): void {
  caption.hidden = false;
  caption.innerHTML = `<div class="caption-text"></div><div class="caption-actions"></div>`;
  caption.querySelector<HTMLDivElement>('.caption-text')!.textContent = text;
  const row = caption.querySelector<HTMLDivElement>('.caption-actions')!;
  for (const [label, action] of actions) {
    const button = document.createElement('button');
    button.textContent = label;
    button.addEventListener('click', () => {
      touched();
      action();
    });
    row.append(button);
  }
}

/** What the caption says at the grave, refreshed as the numbers grow. */
function describeAfter(): void {
  const id = subjectId;
  const dead = id === null ? undefined : world.remains.find((r) => r.id === id);
  if (!dead || id === null) return;
  descendants.update(world);
  const blood = descendants.of(id);
  const living = (ids: number[]) => ids.map((x) => world.organisms.find((o) => o.id === x)).filter((o): o is Organism => !!o);
  const heirs = world.organisms.filter((o) => descendsFrom(world, o.id, id));
  const strangers = living(rewrittenBy.get(id) ?? []).filter((o) => !descendsFrom(world, o.id, id));

  const actions: [string, () => void][] = [['KEEP ITS PLATE', () => openPlate(id)]];
  if (strangers.length) actions.push(['FOLLOW ONE IT REWROTE', () => follow(strangers[strangers.length - 1].id)]);
  if (heirs.length) actions.push(['FOLLOW A DESCENDANT', () => follow(heirs[heirs.length - 1].id)]);
  actions.push(['ARCHIVE', () => (location.hash = `#/specimen/${id}`)]);
  actions.push(['CREATE ANOTHER', openGenesis]);
  actions.push(['LEAVE', leave]);
  showCaption(
    `${specimenNumber(id)} lived ${(dead.deathTick - dead.birthTick).toLocaleString('en-US')} ticks.  ` +
      `By blood it reached ${blood}.  Through the ground it has changed ${dead.influence} that were never its own.`,
    actions,
  );
}

// --- The plate: what is taken away --------------------------------------------------------

const plate = createPlatePanel(
  document.querySelector<HTMLDivElement>('#plate')!,
  () => touched(),
  () => openGenesis(),
);
/** The dead whose plate has already been offered without being asked for. */
const offered = new Set<number>();

function openPlate(id: number): void {
  const dead = world.remains.find((r) => r.id === id);
  if (!dead) return;
  descendants.update(world);
  const share = shares.get(id);
  offered.add(id);
  plate.open({
    id,
    genome: dead.genome,
    generation: dead.generation,
    lifespan: dead.deathTick - dead.birthTick,
    descendants: descendants.of(id),
    influence: dead.influence,
    tick: world.tick,
    url: share ? `${location.origin}${location.pathname}#/shared/${share.cloudId}` : null,
    mine: mine.has(id),
  });
}

// --- Labels over the picture -----------------------------------------------------------

const tags = new Map<number, HTMLDivElement>();
function tagFor(id: number): HTMLDivElement {
  let el = tags.get(id);
  if (!el) {
    el = document.createElement('div');
    el.className = 'tag';
    markersEl.append(el);
    tags.set(id, el);
  }
  return el;
}

function updateTags(): void {
  const wanted = new Set<number>(mine);
  if (subjectId !== null && mode !== 'overview') wanted.add(subjectId);
  for (const [id, el] of tags) {
    if (!wanted.has(id)) {
      el.remove();
      tags.delete(id);
    }
  }
  for (const id of wanted) {
    const alive = world.organisms.find((o) => o.id === id);
    const dead = alive ? undefined : world.remains.find((r) => r.id === id);
    const at = alive ?? dead;
    const el = tagFor(id);
    // While it is falling the label would only be in the way.
    if (!at || (mode === 'fall' && id === subjectId)) {
      el.hidden = true;
      continue;
    }
    const height = alive ? 5.5 : scene.floorHeight(at.x, at.y) + 2.5;
    const { u, v, visible } = scene.project(at.x, at.y, height);
    el.hidden = !visible;
    if (!visible) continue;
    el.style.left = `${u * 100}%`;
    el.style.top = `${v * 100}%`;
    el.classList.toggle('dead', !alive);
    el.textContent = alive
      ? `${specimenNumber(id)}${mine.has(id) ? ' · yours' : ''} · energy ${Math.round(alive.energy)}`
      : `${specimenNumber(id)} · rewrote ${dead!.influence}`;
  }
}

// --- Archive -------------------------------------------------------------------------------

const specimen = createSpecimenPanel(
  document.querySelector<HTMLDivElement>('#specimen')!,
  config,
  () => world,
  (id) => {
    location.hash = id === null ? '' : `#/specimen/${id}`;
  },
  (id) => shareStateOf(id),
);

function route(): void {
  const shared = location.hash.match(/^#\/shared\/(\d+)$/);
  if (shared) {
    const cloudId = Number(shared[1]);
    specimen.showShared('loading', cloudId);
    void fetchSpecimen(cloudId).then((found) => {
      if (location.hash === `#/shared/${cloudId}`) specimen.showShared(found ?? 'missing', cloudId);
    });
    return;
  }
  const match = location.hash.match(/^#\/specimen\/(\d+)$/);
  if (!match) {
    specimen.close();
    return;
  }
  const id = Number(match[1]);
  specimen.open(id);
  // Opening the page of a living body goes to it; of a dead one, to its grave.
  const alive = world.organisms.find((o) => o.id === id);
  const dead = world.remains.find((r) => r.id === id);
  if (alive && subjectId !== id) follow(id);
  else if (dead && subjectId !== id) {
    subjectId = id;
    anchor = [dead.x, dead.y];
    mode = 'after';
    afterStarted = performance.now();
    describeAfter();
  }
}
addEventListener('hashchange', route);

// --- Genesis ---------------------------------------------------------------------------------

const genesis = createGenesisPanel(document.querySelector<HTMLDivElement>('#genesis')!, {
  onGenome(genome) {
    scene.setPreview(genome);
  },
  onChoosePlace(genome) {
    // The body is made; now the visitor looks over the world for where it begins.
    pending = genome;
    scene.setPreview(null);
    mode = 'overview';
    subjectId = null;
    showLife = false;
    wrapEl.classList.add('placing');
  },
  onCancel() {
    pending = null;
    scene.setPreview(null);
    wrapEl.classList.remove('placing');
    showLife = memoryButton.textContent !== 'LIVING';
    toolbar.hidden = genesis.isOpen();
    if (genesis.isOpen()) mode = 'studio';
    else if (mode === 'studio') mode = 'overview';
  },
});

function openGenesis(): void {
  observatory.close();
  if (location.hash) location.hash = '';
  caption.hidden = true;
  subjectId = null;
  mode = 'studio';
  genesis.open();
  toolbar.hidden = true;
  touched();
}
createButton.addEventListener('click', openGenesis);

// --- Observatory --------------------------------------------------------------------------------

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
document.querySelector<HTMLButtonElement>('#overview')!.addEventListener('click', () => {
  touched();
  leave();
});

// --- Shared archive ----------------------------------------------------------------------------------

const shares = new Map<number, Share>();
const filing = new Set<number>();
const failed = new Set<number>();
let lastSync = 0;
const SYNC_EVERY_MS = 30_000;

function shareStateOf(id: number): ShareState {
  if (!mine.has(id) || !world.remains.some((r) => r.id === id)) return null;
  const share = shares.get(id);
  if (share) return { cloudId: share.cloudId };
  if (!cloudEnabled || failed.has(id)) return 'unavailable';
  return 'filing';
}

function syncShares(now: number): void {
  if (!cloudEnabled || mine.size === 0) return;
  descendants.update(world);
  const due = now - lastSync > SYNC_EVERY_MS;
  for (const id of mine) {
    const r = world.remains.find((x) => x.id === id);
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

// --- World lifecycle ------------------------------------------------------------------------------------

function save(): void {
  lastSave = performance.now();
  void saveWorld({
    world,
    mine: [...mine],
    savedAt: Date.now(),
    history,
    shares: [...shares.values()],
  }).catch(() => undefined);
}

function reset(newSeed: number): void {
  world = createWorld(newSeed, config);
  step = createStepper(config);
  mine.clear();
  rewrittenBy.clear();
  shares.clear();
  filing.clear();
  failed.clear();
  history = newHistory();
  catchUp = PREHISTORY;
  leave();
  void clearWorld();
}

// A world saved earlier is picked up again, unless the address asks for a particular seed.
if (seedParam === null) {
  void loadWorld().then((saved) => {
    if (!saved || saved.world.food.length !== config.size * config.size) return;
    world = saved.world;
    step = createStepper(config);
    catchUp = 0;
    for (const id of saved.mine) mine.add(id);
    for (const share of saved.shares ?? []) shares.set(share.localId, share);
    history = saved.history ?? newHistory();
    const away = Math.max(0, Date.now() - saved.savedAt) / 1000;
    catchUp = Math.min(MAX_CATCH_UP, Math.floor(away * TICKS_PER_SECOND));
    route();
  });
}
addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') save();
});
addEventListener('pagehide', save);

// --- Input ----------------------------------------------------------------------------------------------

addEventListener('keydown', (e) => {
  if ((e.target as HTMLElement).tagName === 'INPUT') return;
  touched();
  if (e.code === 'Space') {
    paused = !paused;
    e.preventDefault();
  } else if (e.code === 'ArrowRight') speed = Math.min(16, speed * 2);
  else if (e.code === 'ArrowLeft') speed = Math.max(0.125, speed / 2);
  else if (e.code === 'KeyR') reset(world.seed + 1);
  else if (e.code === 'KeyM') toggleMemory();
  else if (e.code === 'KeyG' && !genesis.isOpen()) openGenesis();
  else if (e.code === 'KeyD') {
    if (observatory.isOpen()) {
      observatory.close();
      toolbar.hidden = false;
    } else if (!genesis.isOpen()) openObservatory();
  } else if (e.code === 'Digit0' || e.code === 'KeyO') leave();
  else if (e.code === 'KeyA') lastInput = -Infinity; // hand the camera back to the piece now
  else if (e.code === 'Escape') {
    if (plate.isOpen()) plate.close();
    else if (location.hash) location.hash = '';
    else leave();
  }
});

/** Pointer position as a fraction of the view. */
function toView(e: { clientX: number; clientY: number }): [number, number] {
  const rect = canvas.getBoundingClientRect();
  return [(e.clientX - rect.left) / rect.width, (e.clientY - rect.top) / rect.height];
}

wrapEl.addEventListener(
  'wheel',
  (e) => {
    e.preventDefault();
    touched();
    scene.zoomBy(Math.exp(-e.deltaY * 0.0016));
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

/** A tap or click that was not a drag: place the pending lifeform, or go to a body. */
function tap(e: PointerEvent): void {
  const [u, v] = toView(e);
  const reach = (e.pointerType === 'touch' ? 9 : 6) * (mode === 'overview' ? 1.3 : 1);
  const onLiving = scene.pointAt(u, v, 0);

  if (pending) {
    if (!onLiving) return;
    const organism = spawn(world, config, pending, onLiving[0], onLiving[1], null, 0, VISITOR_ENERGY);
    mine.add(organism.id);
    pending = null;
    wrapEl.classList.remove('placing');
    genesis.close();
    toolbar.hidden = false;
    showLife = true;
    memoryButton.textContent = 'MEMORY';
    follow(organism.id);
    showCaption(`${specimenNumber(organism.id)} begins.`, []);
    setTimeout(() => {
      if (mode === 'follow' && subjectId === organism.id) caption.hidden = true;
    }, 4500);
    save();
    return;
  }

  const body = showLife && onLiving ? nearest(world.organisms, onLiving[0], onLiving[1], reach) : null;
  if (body) {
    follow(body.id);
    return;
  }
  // No living body there: perhaps a grave on the bed.
  const onBed = scene.pointAt(u, v, scene.floorHeight(anchor[0], anchor[1]));
  const grave = onBed ? nearest(world.remains, onBed[0], onBed[1], reach * 0.7) : null;
  if (grave) location.hash = `#/specimen/${grave.id}`;
}

// One pointer drags to turn the camera (or slide the overview); two pinch to
// move closer or further; a press that does not move is a tap.
const pointers = new Map<number, { x: number; y: number }>();
let dragged = false;
let pressAt: { x: number; y: number } | null = null;
let pinchDistance = 0;

wrapEl.addEventListener('pointerdown', (e) => {
  touched();
  wrapEl.setPointerCapture(e.pointerId);
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (pointers.size === 1) {
    dragged = false;
    pressAt = { x: e.clientX, y: e.clientY };
  } else if (pointers.size === 2) {
    const [a, b] = [...pointers.values()];
    pinchDistance = Math.hypot(a.x - b.x, a.y - b.y);
    dragged = true; // two fingers are never a tap
  }
});

wrapEl.addEventListener('pointermove', (e) => {
  const known = pointers.get(e.pointerId);
  if (pointers.size === 2 && known) {
    known.x = e.clientX;
    known.y = e.clientY;
    const [a, b] = [...pointers.values()];
    const distance = Math.hypot(a.x - b.x, a.y - b.y);
    if (pinchDistance > 0 && distance > 0) scene.zoomBy(distance / pinchDistance);
    pinchDistance = distance;
    return;
  }
  if (known && pressAt) {
    if (!dragged && Math.hypot(e.clientX - pressAt.x, e.clientY - pressAt.y) < 6) return;
    dragged = true;
    wrapEl.classList.add('dragging');
    scene.drag(e.clientX - known.x, e.clientY - known.y, mode);
    known.x = e.clientX;
    known.y = e.clientY;
    return;
  }
  if (pending) {
    const at = scene.pointAt(...toView(e), 0);
    if (at) describeGround(at[0], at[1]);
  }
});

function release(e: PointerEvent, cancelled: boolean): void {
  const wasOnly = pointers.size === 1 && pointers.has(e.pointerId);
  pointers.delete(e.pointerId);
  wrapEl.classList.remove('dragging');
  pressAt = null;
  pinchDistance = 0;
  if (wasOnly && !dragged && !cancelled) tap(e);
}
wrapEl.addEventListener('pointerup', (e) => release(e, false));
wrapEl.addEventListener('pointercancel', (e) => release(e, true));

// --- Frame ---------------------------------------------------------------------------------------------------

function handle(events: WorldEvent[], now: number): void {
  if (events.length === 0) return;
  scene.addEvents(events, world);
  for (const e of events) {
    if (e.type === 'birth') {
      if (e.pulledBy !== null && !e.revived) {
        const list = rewrittenBy.get(e.pulledBy);
        if (list) list.push(e.id);
        else rewrittenBy.set(e.pulledBy, [e.id]);
      }
    } else if (e.id === subjectId && mode === 'follow') {
      beginFall(e.id, e.x, e.y, now);
    }
  }
}

function frame(now: number): void {
  const dt = Math.min(0.1, (now - lastFrame) / 1000);
  lastFrame = now;

  if (catchUp > 0) {
    const batch = Math.min(CATCH_UP_PER_FRAME, catchUp);
    for (let i = 0; i < batch; i++) step(world);
    catchUp -= batch;
    if (catchUp === 0) {
      scene.rebuild(world);
      route();
    }
  } else if (!paused) {
    // Fractions of a tick are carried over, so a life can be watched at half speed.
    tickDebt += PACE[mode] * speed;
    while (tickDebt >= 1) {
      handle(step(world), now);
      tickDebt -= 1;
    }
  }
  record(history, world);

  // The acts move on by themselves.
  if (catchUp > 0) {
    // Nothing is told while the world is still being brought up to date.
  } else if (mode === 'follow' && subjectId !== null && !world.organisms.some((o) => o.id === subjectId)) {
    // It died while we were not stepping (a loaded world, say): go to where it lies.
    const dead = world.remains.find((r) => r.id === subjectId);
    if (dead) beginFall(dead.id, dead.x, dead.y, now);
    else leave();
  }
  if (mode === 'fall' && now - fallStarted > FALL_SECONDS * 850) {
    mode = 'after';
    afterStarted = now;
    describeAfter();
  }
  if (mode === 'after' && Math.floor(now / 1000) !== Math.floor((now - dt * 1000) / 1000)) describeAfter();

  // Left alone, the piece shows itself: it finds the eldest and stays to the end.
  const busy = genesis.isOpen() || pending !== null || observatory.isOpen() || specimen.current() !== null || plate.isOpen();
  // A visit has an end: some time after their own lifeform has gone into the ground, the visitor is handed its plate.
  if (!busy && !unattended && catchUp === 0 && mode === 'after' && subjectId !== null && mine.has(subjectId)) {
    if (!offered.has(subjectId) && now - afterStarted > PLATE_AFTER * 1000) openPlate(subjectId);
  }
  if (!busy && catchUp === 0 && now - lastInput > IDLE_SECONDS * 1000) {
    if (mode === 'overview' || (unattended && mode === 'after' && now - afterStarted > AUTO_LINGER * 1000)) {
      const next = eldest();
      if (next) {
        follow(next.id);
        unattended = true;
      }
    }
  }

  scene.render(
    world,
    { mode, subjectId, anchor, fallFor: (now - fallStarted) / 1000, mine, showLife: showLife && !pending },
    now / 1000,
    dt,
  );
  updateTags();
  specimen.update(world);
  observatory.update(world, history, [...mine]);
  if (catchUp === 0) syncShares(now);
  if (now - lastSave > SAVE_EVERY_MS && catchUp === 0) save();

  const label =
    catchUp > 0
      ? `THE WORLD IS GROWING OLDER · ${catchUp}`
      : pending
        ? 'CHOOSE WHERE IT BEGINS'
        : mode === 'follow'
          ? `WITH ${specimenNumber(subjectId ?? 0)}`
          : mode === 'fall'
            ? 'THE FALL'
            : mode === 'after'
              ? 'AFTER'
              : mode === 'studio'
                ? 'GENESIS'
                : showLife
                  ? 'THE WORLD'
                  : 'MEMORY';
  hud.textContent =
    `${label}${unattended ? ' · UNATTENDED' : ''}${paused ? ' · PAUSED' : ''}${speed !== 1 ? ` · x${speed}` : ''}\n` +
    `TICK ${world.tick.toLocaleString('en-US')}   LIVING ${world.organisms.length}   DEAD ${world.totalDeaths.toLocaleString('en-US')}   GENERATION ${world.maxGeneration}`;
  requestAnimationFrame(frame);
}
if (catchUp === 0) route();
requestAnimationFrame(frame);

if (import.meta.env.DEV) {
  // For looking at a particular moment while developing.
  Object.assign(window, {
    palimpsest: { scene, openPlate, world: () => world, follow, leave, openGenesis, eldest, state: () => ({ mode, subjectId }) },
  });
}
