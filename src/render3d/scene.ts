import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import type { Genome, Organism, Remains, SimConfig, World, WorldEvent } from '../sim';
import { HERO_PARTICLES, PARTICLES, buildBody } from './bodies';
import { BED_FRAG, BED_VERT, BODY_VERT, HAZE_FRAG, HAZE_VERT, POINT_FRAG, RISE_VERT, SNOW_VERT } from './glsl';

/**
 * The world in three dimensions.
 *
 * The simulation is flat. The third dimension is given to death:
 *
 *   y = 0        the living, each a body of particles
 *   in between   the dead, falling
 *   y = -DEPTH   the bed, raised over time by everything that has fallen
 *
 * This class only reads the world. It owns the camera, and can answer two
 * questions about the picture: what is under a point of the screen, and
 * where on the screen a point of the world is.
 */

/** Bodies that can be on screen at once: the living, the falling, one preview. */
const SLOTS = 420;
const PREVIEW_SLOT = SLOTS - 1;
/** How far below the living the bed lies, and how high remains can raise it. */
export const DEPTH = 34;
const RELIEF = 10;
/** Radius of a body in world units. */
const BODY_RADIUS = 4.2;
/** Real seconds from a death to the last particle going into the ground. */
export const FALL_SECONDS = 13;
/** Ticks a newborn takes to gather itself. */
const GATHER_TICKS = 90;
const RISE_EFFECTS = 96;
const RISE_PARTICLES = 22;
const SNOW = 3600;
const SNOW_SPAN = 230;

export type ViewMode = 'overview' | 'follow' | 'fall' | 'after' | 'studio';

export interface ViewState {
  mode: ViewMode;
  /** The body the camera stays with in follow mode. */
  subjectId: number | null;
  /** Where the camera stays in fall and after modes, in world units. */
  anchor: [number, number];
  /** Real seconds since the fall began. */
  fallFor: number;
  /** Ids of the lifeforms this visitor created. */
  mine: ReadonlySet<number>;
  /** False hides the living, leaving the falling and the bed. */
  showLife: boolean;
}

interface Dying {
  slot: number;
  since: number;
  x: number;
  y: number;
  settled: boolean;
}

/** Settings of the camera for each mode: distance, tilt, and where things fade. */
const RIG: Record<ViewMode, { distance: number; pitch: number; fade: [number, number]; min: number; max: number }> = {
  overview: { distance: 150, pitch: 0.95, fade: [108, 124], min: 70, max: 190 },
  follow: { distance: 16, pitch: 0.42, fade: [62, 104], min: 11, max: 90 },
  fall: { distance: 26, pitch: 0.4, fade: [58, 100], min: 12, max: 60 },
  after: { distance: 30, pitch: -0.1, fade: [62, 104], min: 14, max: 80 },
  studio: { distance: 14, pitch: 0.45, fade: [48, 90], min: 12, max: 40 },
};

export class World3D {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly composer: EffectComposer;
  private readonly bloom: UnrealBloomPass;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(46, 1, 0.5, 700);

  // Bodies
  private readonly bodyData = new Float32Array(SLOTS * 16);
  private readonly bodyTexture: THREE.DataTexture;
  private readonly bodyGeometry = new THREE.BufferGeometry();
  private readonly restAttr: THREE.BufferAttribute;
  private readonly animAttr: THREE.BufferAttribute;
  private readonly sizeAttr: THREE.BufferAttribute;
  private readonly colorAttr: THREE.BufferAttribute;
  private readonly spinAttr: THREE.BufferAttribute;
  private readonly slotOf = new Map<number, number>();
  private readonly warmth = new Map<number, number>();
  // What is drawn follows the simulation through two soft stages, so that a
  // world counted in ticks moves without steps, and bodies turn without twitching.
  private readonly easeX = new Float32Array(SLOTS);
  private readonly easeY = new Float32Array(SLOTS);
  private readonly driftX = new Float32Array(SLOTS);
  private readonly driftY = new Float32Array(SLOTS);
  private readonly lagMid = new Float32Array(SLOTS);
  private readonly lagTail = new Float32Array(SLOTS);
  private readonly free: number[] = [];
  private dying: Dying[] = [];
  private previewGenome: Genome | null = null;

  // The one body the camera is with, drawn again from many more particles.
  private readonly hero: THREE.Points;
  private readonly bodyMaterial: THREE.ShaderMaterial;
  private heroSlot = -1;
  private heroGenome: Genome | null = null;

  // Ground
  private readonly sediment: Float32Array;
  /** How recently each place was fallen on. It fades in real time; the height does not. */
  private readonly fresh: Float32Array;
  private freshAt = 0;
  private readonly sedimentPixels: Uint8Array;
  private readonly sedimentTexture: THREE.DataTexture;
  private readonly trailPixels: Uint8Array;
  private readonly trailTexture: THREE.DataTexture;
  private readonly remainsById = new Map<number, Remains>();

  // Rising gold
  private readonly riseGeometry = new THREE.BufferGeometry();
  private riseNext = 0;

  // The subject's wake
  private readonly wake: THREE.Points;
  private readonly wakePoints: number[] = [];
  private wakeSubject: number | null = null;

  private readonly uniforms: Record<string, THREE.IUniform>;
  private world: World | null = null;
  private frame = 0;
  private time = 0;

  // Camera
  private focusX: number;
  private focusY: number;
  private locked = false;
  private yaw = Math.PI * 0.5;
  private pitch = RIG.overview.pitch;
  private distance = RIG.overview.distance;
  private targetHeight = 0;
  private heading = 0;
  /** What the visitor has added with drag and wheel, on top of the mode's own framing. */
  private userYaw = 0;
  private userPitch = 0;
  private userZoom = 1;
  private lastMode: ViewMode = 'overview';

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly config: SimConfig,
  ) {
    const size = config.size;
    this.focusX = this.focusY = size / 2;

    // Colours in the shaders are written as they should appear, so nothing is converted on the way out.
    THREE.ColorManagement.enabled = false;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
    this.renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
    this.renderer.setClearColor(0x040706, 1);

    // Sediment and trail as textures the shaders can read.
    this.sediment = new Float32Array(size * size);
    this.fresh = new Float32Array(size * size);
    this.sedimentPixels = new Uint8Array(size * size * 4);
    this.sedimentTexture = new THREE.DataTexture(this.sedimentPixels, size, size, THREE.RGBAFormat);
    this.trailPixels = new Uint8Array(size * size * 4);
    this.trailTexture = new THREE.DataTexture(this.trailPixels, size, size, THREE.RGBAFormat);
    for (const texture of [this.sedimentTexture, this.trailTexture]) {
      texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
      texture.magFilter = texture.minFilter = THREE.LinearFilter;
      texture.needsUpdate = true;
    }

    this.bodyData.fill(0);
    for (let slot = 0; slot < SLOTS; slot++) this.bodyData[slot * 16 + 8] = -1; // every slot starts free
    this.bodyTexture = new THREE.DataTexture(this.bodyData, 4, SLOTS, THREE.RGBAFormat, THREE.FloatType);
    this.bodyTexture.magFilter = this.bodyTexture.minFilter = THREE.NearestFilter;
    this.bodyTexture.needsUpdate = true;
    for (let slot = PREVIEW_SLOT - 1; slot >= 0; slot--) this.free.push(slot);

    this.uniforms = {
      uBodies: { value: this.bodyTexture },
      uSediment: { value: this.sedimentTexture },
      uTrail: { value: this.trailTexture },
      uFocus: { value: new THREE.Vector2(this.focusX, this.focusY) },
      uWorldSize: { value: size },
      uTime: { value: 0 },
      uPixels: { value: 1000 },
      uFade: { value: new THREE.Vector2(...RIG.overview.fade) },
      uDepth: { value: DEPTH },
      uRelief: { value: RELIEF },
      uFallSeconds: { value: FALL_SECONDS },
      uSpan: { value: SNOW_SPAN },
    };

    // --- Bodies: every particle of every body in one draw call ---------------
    const total = SLOTS * PARTICLES;
    const slots = new Float32Array(total);
    const rand = new Float32Array(total * 4);
    for (let i = 0; i < total; i++) {
      slots[i] = Math.floor(i / PARTICLES);
      for (let k = 0; k < 4; k++) rand[i * 4 + k] = Math.random(); // look only: never reaches the simulation
    }
    this.restAttr = new THREE.BufferAttribute(new Float32Array(total * 3), 3);
    this.animAttr = new THREE.BufferAttribute(new Float32Array(total * 4), 4);
    this.sizeAttr = new THREE.BufferAttribute(new Float32Array(total), 1);
    this.colorAttr = new THREE.BufferAttribute(new Float32Array(total * 3), 3);
    this.spinAttr = new THREE.BufferAttribute(new Float32Array(total), 1);
    for (const attr of [this.restAttr, this.animAttr, this.sizeAttr, this.colorAttr, this.spinAttr]) attr.setUsage(THREE.DynamicDrawUsage);
    this.bodyGeometry.setAttribute('position', this.restAttr);
    this.bodyGeometry.setAttribute('aAnim', this.animAttr);
    this.bodyGeometry.setAttribute('aSize', this.sizeAttr);
    this.bodyGeometry.setAttribute('aColor', this.colorAttr);
    this.bodyGeometry.setAttribute('aSpin', this.spinAttr);
    this.bodyGeometry.setAttribute('aSlot', new THREE.BufferAttribute(slots, 1));
    this.bodyGeometry.setAttribute('aRand', new THREE.BufferAttribute(rand, 4));
    const bodies = this.points(this.bodyGeometry, BODY_VERT, { uSkip: { value: -1 }, uFine: { value: new THREE.Vector3(1, 1, 0) } });
    this.bodyMaterial = bodies.material as THREE.ShaderMaterial;
    this.scene.add(bodies);

    const heroGeometry = new THREE.BufferGeometry();
    const heroRand = new Float32Array(HERO_PARTICLES * 4);
    for (let i = 0; i < heroRand.length; i++) heroRand[i] = Math.random();
    heroGeometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(HERO_PARTICLES * 3), 3));
    heroGeometry.setAttribute('aAnim', new THREE.BufferAttribute(new Float32Array(HERO_PARTICLES * 4), 4));
    heroGeometry.setAttribute('aSize', new THREE.BufferAttribute(new Float32Array(HERO_PARTICLES), 1));
    heroGeometry.setAttribute('aColor', new THREE.BufferAttribute(new Float32Array(HERO_PARTICLES * 3), 3));
    heroGeometry.setAttribute('aSpin', new THREE.BufferAttribute(new Float32Array(HERO_PARTICLES), 1));
    heroGeometry.setAttribute('aSlot', new THREE.BufferAttribute(new Float32Array(HERO_PARTICLES), 1));
    heroGeometry.setAttribute('aRand', new THREE.BufferAttribute(heroRand, 4));
    this.hero = this.points(heroGeometry, BODY_VERT, { uSkip: { value: -1 }, uFine: { value: new THREE.Vector3(0.4, 1.1, 1) } });
    this.hero.visible = false;
    this.scene.add(this.hero);

    // --- Gold rising from remains into newborns -----------------------------------
    const riseTotal = RISE_EFFECTS * RISE_PARTICLES;
    const riseRand = new Float32Array(riseTotal * 4);
    for (let i = 0; i < riseRand.length; i++) riseRand[i] = Math.random();
    const riseStart = new Float32Array(riseTotal).fill(-1000);
    this.riseGeometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(riseTotal * 3), 3));
    this.riseGeometry.setAttribute('aSlot', new THREE.BufferAttribute(new Float32Array(riseTotal), 1));
    this.riseGeometry.setAttribute('aStart', new THREE.BufferAttribute(riseStart, 1));
    this.riseGeometry.setAttribute('aRand', new THREE.BufferAttribute(riseRand, 4));
    this.scene.add(this.points(this.riseGeometry, RISE_VERT));

    // --- Marine snow ------------------------------------------------------------------
    const snow = new THREE.BufferGeometry();
    const snowPos = new Float32Array(SNOW * 3);
    const snowRand = new Float32Array(SNOW * 4);
    for (let i = 0; i < SNOW; i++) {
      snowPos[i * 3] = Math.random() * SNOW_SPAN;
      snowPos[i * 3 + 1] = Math.random() * (DEPTH + 14);
      snowPos[i * 3 + 2] = Math.random() * SNOW_SPAN;
      for (let k = 0; k < 4; k++) snowRand[i * 4 + k] = Math.random();
    }
    snow.setAttribute('position', new THREE.BufferAttribute(snowPos, 3));
    snow.setAttribute('aRand', new THREE.BufferAttribute(snowRand, 4));
    this.scene.add(this.points(snow, SNOW_VERT));

    // --- The bed, and the haze of trails in the living plane --------------------------
    const half = 132;
    const grid = new THREE.PlaneGeometry(half * 2, half * 2, half * 2, half * 2);
    const bed = new THREE.Mesh(
      grid,
      new THREE.ShaderMaterial({ uniforms: this.uniforms, vertexShader: BED_VERT, fragmentShader: BED_FRAG, side: THREE.DoubleSide }),
    );
    bed.frustumCulled = false;
    this.scene.add(bed);

    const haze = new THREE.Mesh(
      new THREE.PlaneGeometry(half * 2, half * 2, 1, 1),
      new THREE.ShaderMaterial({
        uniforms: this.uniforms,
        vertexShader: HAZE_VERT,
        fragmentShader: HAZE_FRAG,
        transparent: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
      }),
    );
    haze.frustumCulled = false;
    this.scene.add(haze);

    // --- The wake of whoever the camera is with -----------------------------------------
    const wakeGeometry = new THREE.BufferGeometry();
    wakeGeometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(WAKE_LENGTH * 3), 3));
    wakeGeometry.setAttribute('color', new THREE.BufferAttribute(new Float32Array(WAKE_LENGTH * 3), 3));
    this.wake = new THREE.Points(
      wakeGeometry,
      new THREE.PointsMaterial({
        size: 0.12,
        vertexColors: true,
        transparent: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        sizeAttenuation: true,
      }),
    );
    this.wake.frustumCulled = false;
    this.scene.add(this.wake);

    // --- Bloom: light that spills a little past its source -------------------------------
    this.composer = new EffectComposer(this.renderer);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.5, 0.6, 0.14);
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());
  }

  private points(geometry: THREE.BufferGeometry, vertexShader: string, own: Record<string, THREE.IUniform> = {}): THREE.Points {
    const points = new THREE.Points(
      geometry,
      new THREE.ShaderMaterial({
        // The shared uniforms are shared by reference, so one update reaches every material.
        uniforms: { ...this.uniforms, ...own },
        vertexShader,
        fragmentShader: POINT_FRAG,
        transparent: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    points.frustumCulled = false;
    return points;
  }

  // ---------------------------------------------------------------- the ground

  private delta(from: number, to: number): number {
    const size = this.config.size;
    let d = (to - from) % size;
    if (d > size / 2) d -= size;
    else if (d < -size / 2) d += size;
    return d;
  }

  private wrap(v: number): number {
    const r = v % this.config.size;
    return r < 0 ? r + this.config.size : r;
  }

  /** A death raises the bed where it fell, most at the centre. */
  private settle(x: number, y: number, amount: number, glow = 1): void {
    const size = this.config.size;
    const reach = 5;
    const cx = Math.floor(x);
    const cy = Math.floor(y);
    for (let dy = -reach; dy <= reach; dy++) {
      for (let dx = -reach; dx <= reach; dx++) {
        const falloff = Math.exp(-(dx * dx + dy * dy) / 7);
        const at = this.wrap(cy + dy) * size + this.wrap(cx + dx);
        this.sediment[at] += amount * falloff;
        this.fresh[at] = Math.min(1, this.fresh[at] + 0.7 * glow * falloff);
      }
    }
  }

  /** Height of the bed, in scene units, under a world point. */
  floorHeight(x: number, y: number): number {
    const size = this.config.size;
    const s = this.sediment[Math.min(size - 1, Math.floor(this.wrap(y))) * size + Math.min(size - 1, Math.floor(this.wrap(x)))];
    return -DEPTH + (1 - Math.exp(-s * 0.3)) * RELIEF;
  }

  /** Start again from a world: forget every body, rebuild the bed from its remains. */
  rebuild(world: World): void {
    this.world = world;
    this.slotOf.clear();
    this.warmth.clear();
    this.dying = [];
    this.free.length = 0;
    for (let slot = PREVIEW_SLOT - 1; slot >= 0; slot--) {
      this.free.push(slot);
      this.bodyData[slot * 16 + 8] = -1;
    }
    this.sediment.fill(0);
    this.fresh.fill(0);
    this.remainsById.clear();
    for (const r of world.remains) {
      this.remainsById.set(r.id, r);
      // Those who died long before the picture began have already gone dark.
      this.settle(r.x, r.y, 1, 0.7 * Math.exp(-(world.tick - r.deathTick) / 700));
    }
    this.wakePoints.length = 0;
  }

  // ---------------------------------------------------------------- bodies

  private writeBody(slot: number, genome: Genome): void {
    const body = buildBody(genome);
    const at = slot * PARTICLES;
    this.restAttr.array.set(body.rest, at * 3);
    this.animAttr.array.set(body.anim, at * 4);
    this.sizeAttr.array.set(body.size, at);
    this.restAttr.addUpdateRange(at * 3, PARTICLES * 3);
    this.animAttr.addUpdateRange(at * 4, PARTICLES * 4);
    this.sizeAttr.addUpdateRange(at, PARTICLES);
    this.colorAttr.array.set(body.color, at * 3);
    this.spinAttr.array.set(body.spin, at);
    this.colorAttr.addUpdateRange(at * 3, PARTICLES * 3);
    this.spinAttr.addUpdateRange(at, PARTICLES);
    for (const attr of [this.restAttr, this.animAttr, this.sizeAttr, this.colorAttr, this.spinAttr]) attr.needsUpdate = true;
  }

  private takeSlot(): number {
    const slot = this.free.pop();
    if (slot !== undefined) return slot;
    // Everything is in use: the longest-falling body gives up its place early.
    const oldest = this.dying.shift();
    if (oldest) {
      if (!oldest.settled) this.settle(oldest.x, oldest.y, 1);
      return oldest.slot;
    }
    return 0;
  }

  /** Shows a body that is not in the world yet, at the focus. Null removes it. */
  setPreview(genome: Genome | null): void {
    this.previewGenome = genome;
    if (genome) this.writeBody(PREVIEW_SLOT, genome);
    else this.bodyData[PREVIEW_SLOT * 16 + 8] = -1;
  }

  /** How strongly a body carries the visitor's light: 1 for their own, less down the line. */
  private warmthOf(world: World, id: number, mine: ReadonlySet<number>): number {
    let value = 1;
    let current = id;
    for (let depth = 0; depth < 12 && current > 0; depth++) {
      if (mine.has(current)) return value;
      value *= 0.62;
      current = world.parents[current] ?? 0;
    }
    return 0;
  }

  /** Births start a rising thread of gold; deaths start a fall. */
  addEvents(events: readonly WorldEvent[], world: World): void {
    for (const e of events) {
      if (e.type === 'death') {
        const remains = world.remains.find((r) => r.id === e.id);
        if (remains) this.remainsById.set(e.id, remains);
        const slot = this.slotOf.get(e.id);
        if (slot === undefined) {
          this.settle(e.x, e.y, 1);
          continue;
        }
        this.slotOf.delete(e.id);
        this.bodyData[slot * 16 + 8] = 1; // dying
        this.bodyData[slot * 16 + 9] = 0;
        this.dying.push({ slot, since: this.time, x: e.x, y: e.y, settled: false });
      } else if (e.pulledBy !== null && !e.revived) {
        const from = this.remainsById.get(e.pulledBy);
        const child = world.organisms.find((o) => o.id === e.id);
        if (from && child) this.rise(from, this.slotFor(world, child, EMPTY));
      }
    }
  }

  private slotFor(world: World, o: Organism, mine: ReadonlySet<number>): number {
    let slot = this.slotOf.get(o.id);
    if (slot === undefined) {
      slot = this.takeSlot();
      this.slotOf.set(o.id, slot);
      this.writeBody(slot, o.genome);
      // It appears where it is, already facing the way it is going.
      this.bodyData[slot * 16] = o.x;
      this.bodyData[slot * 16 + 1] = o.y;
      this.bodyData[slot * 16 + 3] = Math.atan2(o.vy, o.vx);
      this.bodyData[slot * 16 + 4] = 0;
      this.easeX[slot] = o.x;
      this.easeY[slot] = o.y;
      this.driftX[slot] = o.vx;
      this.driftY[slot] = o.vy;
      this.lagMid[slot] = this.lagTail[slot] = this.bodyData[slot * 16 + 3];
      this.warmth.set(o.id, this.warmthOf(world, o.id, mine));
    }
    return slot;
  }

  private rise(from: Remains, slot: number): void {
    const position = this.riseGeometry.getAttribute('position') as THREE.BufferAttribute;
    const slots = this.riseGeometry.getAttribute('aSlot') as THREE.BufferAttribute;
    const start = this.riseGeometry.getAttribute('aStart') as THREE.BufferAttribute;
    const at = this.riseNext * RISE_PARTICLES;
    for (let i = at; i < at + RISE_PARTICLES; i++) {
      position.setXYZ(i, from.x + (Math.random() - 0.5) * 2, from.y + (Math.random() - 0.5) * 2, 0);
      slots.setX(i, slot);
      start.setX(i, this.time);
    }
    position.needsUpdate = slots.needsUpdate = start.needsUpdate = true;
    this.riseNext = (this.riseNext + 1) % RISE_EFFECTS;
  }

  /** Chooses which body, if any, is drawn in detail this frame, and grows it if it is new. */
  private chooseHero(world: World, view: ViewState): void {
    let slot = -1;
    let genome: Genome | null = null;
    if (this.previewGenome) {
      slot = PREVIEW_SLOT;
      genome = this.previewGenome;
    } else if (view.mode === 'follow' && view.subjectId !== null) {
      const o = world.organisms.find((x) => x.id === view.subjectId);
      const s = this.slotOf.get(view.subjectId);
      if (o && s !== undefined) {
        slot = s;
        genome = o.genome;
      }
    }
    // Once it dies it keeps its detail all the way down.
    if (slot < 0 && this.heroSlot >= 0 && this.dying.some((d) => d.slot === this.heroSlot)) {
      slot = this.heroSlot;
      genome = this.heroGenome;
    }
    if (slot !== this.heroSlot || genome !== this.heroGenome) {
      this.heroSlot = slot;
      this.heroGenome = genome;
      if (genome) {
        const body = buildBody(genome, HERO_PARTICLES);
        const g = this.hero.geometry;
        const set = (name: string, values: Float32Array) => {
          const attr = g.getAttribute(name) as THREE.BufferAttribute;
          (attr.array as Float32Array).set(values);
          attr.needsUpdate = true;
        };
        set('position', body.rest);
        set('aAnim', body.anim);
        set('aSize', body.size);
        set('aColor', body.color);
        set('aSpin', body.spin);
        set('aSlot', new Float32Array(HERO_PARTICLES).fill(slot));
      }
    }
    this.hero.visible = slot >= 0;
    this.bodyMaterial.uniforms.uSkip.value = slot;
  }

  // ---------------------------------------------------------------- camera input

  /** Drag: turn around the subject, or slide across the world in the overview. */
  drag(dxPixels: number, dyPixels: number, mode: ViewMode): void {
    if (mode === 'overview') {
      const scale = (this.distance * 1.1) / this.canvas.clientHeight;
      const sin = Math.sin(this.yaw);
      const cos = Math.cos(this.yaw);
      // Move the focus opposite to the drag, in the camera's own left-right and near-far.
      this.focusX = this.wrap(this.focusX + (dxPixels * sin + dyPixels * cos) * scale * -1);
      this.focusY = this.wrap(this.focusY + (-dxPixels * cos + dyPixels * sin) * scale * -1);
      return;
    }
    this.userYaw += dxPixels * 0.006;
    this.userPitch = Math.max(-0.5, Math.min(0.9, this.userPitch + dyPixels * 0.004));
  }

  zoomBy(factor: number): void {
    this.userZoom = Math.max(0.25, Math.min(4, this.userZoom / factor));
  }

  /** The point of the overview the camera is over, for placing a new lifeform. */
  get focus(): [number, number] {
    return [this.focusX, this.focusY];
  }

  // ---------------------------------------------------------------- questions about the picture

  /** The world point under a point of the screen, on the plane at `height`. Null if it misses. */
  pointAt(u: number, v: number, height = 0): [number, number] | null {
    const near = new THREE.Vector3(u * 2 - 1, 1 - v * 2, -1).unproject(this.camera);
    const far = new THREE.Vector3(u * 2 - 1, 1 - v * 2, 1).unproject(this.camera);
    const dy = far.y - near.y;
    if (Math.abs(dy) < 1e-6) return null;
    const t = (height - near.y) / dy;
    if (t < 0 || t > 1) return null;
    const x = near.x + (far.x - near.x) * t;
    const z = near.z + (far.z - near.z) * t;
    if (Math.hypot(x, z) > 130) return null;
    return [this.wrap(this.focusX + x), this.wrap(this.focusY + z)];
  }

  /** Where a world point is on screen, as fractions of the view. */
  project(x: number, y: number, height: number): { u: number; v: number; visible: boolean } {
    const p = new THREE.Vector3(this.delta(this.focusX, x), height, this.delta(this.focusY, y));
    const away = Math.hypot(p.x, p.z);
    p.project(this.camera);
    const u = (p.x + 1) / 2;
    const v = (1 - p.y) / 2;
    return { u, v, visible: p.z < 1 && u > 0 && u < 1 && v > 0 && v < 1 && away < (this.uniforms.uFade.value as THREE.Vector2).y };
  }

  // ---------------------------------------------------------------- frame

  render(world: World, view: ViewState, seconds: number, dt: number): void {
    if (world !== this.world) this.rebuild(world);
    this.time = seconds;
    this.frame++;
    const size = this.config.size;

    // --- Size ---
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const width = this.canvas.clientWidth;
    const height = this.canvas.clientHeight;
    if (width === 0 || height === 0) return;
    if (this.canvas.width !== Math.round(width * dpr) || this.canvas.height !== Math.round(height * dpr)) {
      this.renderer.setPixelRatio(dpr);
      this.renderer.setSize(width, height, false);
      this.composer.setPixelRatio(dpr);
      this.composer.setSize(width, height);
      this.camera.aspect = width / height;
      this.camera.updateProjectionMatrix();
    }

    // --- Bodies: one row of the texture each ---
    const data = this.bodyData;
    const subject = view.subjectId;
    const close = view.mode !== 'overview';
    const step = Math.max(dt, 1 / 240);
    const glide = 1 - Math.exp(-step * 9);
    const settle = 1 - Math.exp(-step * 3);
    const swing = 1 - Math.exp(-step * 3.2);
    const follow = 1 - Math.exp(-step * 2.2);
    for (const o of world.organisms) {
      const slot = this.slotFor(world, o, view.mine);
      const at = slot * 16;
      const g = o.genome;
      // The simulation moves in ticks; the picture glides after it in two stages.
      this.easeX[slot] = this.wrap(this.easeX[slot] + this.delta(this.easeX[slot], o.x) * glide);
      this.easeY[slot] = this.wrap(this.easeY[slot] + this.delta(this.easeY[slot], o.y) * glide);
      const movedX = this.delta(data[at], this.easeX[slot]) * glide;
      const movedY = this.delta(data[at + 1], this.easeY[slot]) * glide;
      data[at] = this.wrap(data[at] + movedX);
      data[at + 1] = this.wrap(data[at + 1] + movedY);
      data[at + 2] = Math.sin(seconds * 0.5 + o.id * 1.3) * 0.9; // each body rides a little up and down
      // It faces the way it is seen to be going, averaged over a moment, not
      // the way the last tick pushed it.
      this.driftX[slot] += (movedX / step - this.driftX[slot]) * settle;
      this.driftY[slot] += (movedY / step - this.driftY[slot]) * settle;
      const drift = Math.hypot(this.driftX[slot], this.driftY[slot]);
      if (drift > 0.6) {
        let turn = (Math.atan2(this.driftY[slot], this.driftX[slot]) - data[at + 3]) % (Math.PI * 2);
        if (turn > Math.PI) turn -= Math.PI * 2;
        else if (turn < -Math.PI) turn += Math.PI * 2;
        data[at + 3] += turn * swing;
      }
      // The middle of the body follows the head, and the tail follows the middle.
      this.lagMid[slot] += (data[at + 3] - this.lagMid[slot]) * follow;
      this.lagTail[slot] += (this.lagMid[slot] - this.lagTail[slot]) * follow;
      data[at + 15] = Math.max(-1.4, Math.min(1.4, this.lagMid[slot] - data[at + 3]));
      data[at + 7] = Math.max(-2.4, Math.min(2.4, this.lagTail[slot] - data[at + 3]));
      const speed = Math.min(1, Math.sqrt(o.vx * o.vx + o.vy * o.vy) / this.config.baseSpeed);
      data[at + 4] += (speed - data[at + 4]) * settle;
      data[at + 5] = o.energy / this.config.maxEnergy;
      data[at + 6] = Math.min(1, o.age / GATHER_TICKS);
      data[at + 8] = view.showLife ? 0 : -1;
      data[at + 9] = 0;
      const warmth = view.mine.has(o.id) ? 1 : (this.warmth.get(o.id) ?? 0);
      data[at + 10] = warmth;
      data[at + 11] = BODY_RADIUS * (0.8 + 0.3 * g.extension);
      data[at + 12] = 0.9 + 2.4 * g.metabolism;
      data[at + 13] = (o.id * 1.618) % 6.283;
      // Close up, the one the camera is with is brightest and strangers step back.
      data[at + 14] = !close || o.id === subject ? 1 : 0.5 + 0.5 * warmth;
    }

    // The falling.
    this.dying = this.dying.filter((d) => {
      const fallen = seconds - d.since;
      data[d.slot * 16 + 9] = fallen;
      // The bed rises as the body arrives, not before.
      if (!d.settled && fallen > FALL_SECONDS * 0.65) {
        this.settle(d.x, d.y, 1);
        d.settled = true;
      }
      if (fallen < FALL_SECONDS) return true;
      data[d.slot * 16 + 8] = -1;
      this.free.push(d.slot);
      return false;
    });

    // The preview floats at the focus, turning slowly.
    if (this.previewGenome) {
      const at = PREVIEW_SLOT * 16;
      const g = this.previewGenome;
      data.set(
        [
          this.focusX, this.focusY, 0, seconds * 0.25,
          0.45 + 0.3 * Math.sin(seconds * 0.6), 0.85, 1, 0.5 * Math.sin(seconds * 0.5),
          0, 0, 0.6, BODY_RADIUS * (0.8 + 0.3 * g.extension),
          0.9 + 2.4 * g.metabolism, 0, 1, 0.3 * Math.sin(seconds * 0.5 + 0.6),
        ],
        at,
      );
    }
    this.bodyTexture.needsUpdate = true;
    this.chooseHero(world, view);

    // --- Ground textures ---
    if (this.frame % 6 === 0) {
      // The glow of a grave fades over a minute or so of watching.
      const fade = Math.exp(-(seconds - this.freshAt) / 55);
      this.freshAt = seconds;
      const px = this.sedimentPixels;
      for (let i = 0, p = 0; i < this.sediment.length; i++, p += 4) {
        this.fresh[i] *= fade;
        px[p] = (1 - Math.exp(-this.sediment[i] * 0.3)) * 255;
        px[p + 1] = Math.min(255, (world.fertility[i] / this.config.fertilityMax) * 255);
        px[p + 2] = this.fresh[i] * 255;
      }
      this.sedimentTexture.needsUpdate = true;
    }
    if (this.frame % 2 === 0) {
      const px = this.trailPixels;
      for (let i = 0, p = 0; i < world.trail.length; i++, p += 4) px[p] = (1 - Math.exp(-world.trail[i] * 4)) * 255;
      this.trailTexture.needsUpdate = true;
    }

    // --- Camera ---
    this.aim(world, view, dt);

    // --- The subject's wake ---
    this.trace(world, view);

    this.uniforms.uTime.value = seconds;
    (this.uniforms.uFocus.value as THREE.Vector2).set(this.focusX, this.focusY);
    // Pixels per world unit at distance 1, for sizing points.
    this.uniforms.uPixels.value = (height * dpr) / (2 * Math.tan((this.camera.fov * Math.PI) / 360));
    this.composer.render();
    void size;
  }

  private aim(world: World, view: ViewState, dt: number): void {
    const rig = RIG[view.mode];
    if (view.mode !== this.lastMode) {
      // A new kind of shot starts from its own framing, not the visitor's last adjustment.
      this.userYaw = 0;
      this.userPitch = 0;
      this.userZoom = 1;
      this.locked = false;
      this.lastMode = view.mode;
    }
    const ease = (rate: number) => 1 - Math.exp(-rate * Math.min(dt, 0.1));

    // Where the camera is looking, on the ground plane.
    let wantX = this.focusX;
    let wantY = this.focusY;
    let wantHeight = 0;
    let wantYaw = this.yaw;
    let wantPitch = rig.pitch;

    if (view.mode === 'follow') {
      const o = world.organisms.find((x) => x.id === view.subjectId);
      if (o) {
        // Stay with the body as it is drawn, not as it is counted, so the two never shake apart.
        const slot = this.slotOf.get(o.id);
        wantX = slot === undefined ? o.x : this.bodyData[slot * 16];
        wantY = slot === undefined ? o.y : this.bodyData[slot * 16 + 1];
        if (slot !== undefined) {
          // Stay behind it, turning late and slowly, so the camera has weight.
          let turn = (this.bodyData[slot * 16 + 3] - this.heading) % (Math.PI * 2);
          if (turn > Math.PI) turn -= Math.PI * 2;
          else if (turn < -Math.PI) turn += Math.PI * 2;
          this.heading += turn * ease(0.6);
        }
        wantYaw = this.heading + Math.PI;
      }
    } else if (view.mode === 'fall') {
      [wantX, wantY] = view.anchor;
      const floor = this.floorHeight(wantX, wantY);
      // Go down with the body, a little behind it, and end low, looking up.
      const sunk = Math.max(0, view.fallFor - 1.2) * 3.4;
      wantHeight = Math.max(floor + 4, -sunk);
      const progress = Math.min(1, sunk / (DEPTH - 4));
      wantPitch = rig.pitch + (RIG.after.pitch - rig.pitch) * progress;
      wantYaw = this.yaw + dt * 0.05;
    } else if (view.mode === 'after') {
      [wantX, wantY] = view.anchor;
      wantHeight = this.floorHeight(wantX, wantY) + 5;
      wantYaw = this.yaw + dt * 0.04;
    } else if (view.mode === 'overview') {
      wantYaw = this.yaw + dt * 0.015;
    } else {
      wantYaw = this.yaw + dt * 0.1;
    }

    // Focus: glide to the subject, then stay exactly with it.
    if (view.mode !== 'overview' && view.mode !== 'studio') {
      const k = this.locked ? 1 : ease(2.4);
      this.focusX = this.wrap(this.focusX + this.delta(this.focusX, wantX) * k);
      this.focusY = this.wrap(this.focusY + this.delta(this.focusY, wantY) * k);
      if (Math.hypot(this.delta(this.focusX, wantX), this.delta(this.focusY, wantY)) < 0.6) this.locked = true;
    }

    let turn = (wantYaw - this.yaw) % (Math.PI * 2);
    if (turn > Math.PI) turn -= Math.PI * 2;
    else if (turn < -Math.PI) turn += Math.PI * 2;
    this.yaw += turn * ease(view.mode === 'follow' ? 1.6 : 3);
    this.pitch += (Math.max(-0.45, Math.min(1.35, wantPitch + this.userPitch)) - this.pitch) * ease(2);
    // A narrow screen needs to stand further back to hold the same body.
    const narrow = this.camera.aspect < 0.8 && (view.mode === 'studio' || view.mode === 'follow') ? 1.45 : 1;
    const wantDistance = Math.max(rig.min, Math.min(rig.max, rig.distance * narrow * this.userZoom));
    this.distance *= Math.exp(Math.log(wantDistance / this.distance) * ease(2));
    this.targetHeight += (wantHeight - this.targetHeight) * ease(view.mode === 'fall' ? 3 : 1.6);

    const fade = this.uniforms.uFade.value as THREE.Vector2;
    fade.x += (rig.fade[0] - fade.x) * ease(1.5);
    fade.y += (rig.fade[1] - fade.y) * ease(1.5);

    const yaw = this.yaw + this.userYaw;
    const flat = Math.cos(this.pitch) * this.distance;
    this.camera.position.set(Math.cos(yaw) * flat, this.targetHeight + Math.sin(this.pitch) * this.distance, Math.sin(yaw) * flat);
    // Never below the bed.
    const floor = this.floorHeight(this.focusX + this.camera.position.x, this.focusY + this.camera.position.z);
    if (this.camera.position.y < floor + 1.5) this.camera.position.y = floor + 1.5;
    // On a tall screen the Genesis drawer covers the bottom, so the body is framed higher.
    const lift = view.mode === 'studio' && this.camera.aspect < 0.8 ? this.distance * 0.22 : 0;
    this.camera.lookAt(0, this.targetHeight - lift, 0);
    this.camera.updateMatrixWorld();
  }

  private trace(world: World, view: ViewState): void {
    const id = view.mode === 'follow' ? view.subjectId : null;
    if (id !== this.wakeSubject) {
      this.wakeSubject = id;
      this.wakePoints.length = 0;
    }
    const o = id === null ? undefined : world.organisms.find((x) => x.id === id);
    const slot = o ? this.slotOf.get(o.id) : undefined;
    if (o && slot !== undefined && this.frame % 2 === 0) {
      this.wakePoints.push(this.bodyData[slot * 16], this.bodyData[slot * 16 + 1]);
      if (this.wakePoints.length > WAKE_LENGTH * 2) this.wakePoints.splice(0, 2);
    }
    const position = this.wake.geometry.getAttribute('position') as THREE.BufferAttribute;
    const color = this.wake.geometry.getAttribute('color') as THREE.BufferAttribute;
    const count = this.wakePoints.length / 2;
    for (let i = 0; i < count; i++) {
      const age = i / Math.max(1, count - 1); // 0 oldest, 1 newest
      position.setXYZ(i, this.delta(this.focusX, this.wakePoints[i * 2]), -0.3, this.delta(this.focusY, this.wakePoints[i * 2 + 1]));
      const glow = age * age * 0.55;
      color.setXYZ(i, glow, glow * 0.86, glow * 0.6);
    }
    position.needsUpdate = color.needsUpdate = true;
    this.wake.geometry.setDrawRange(0, count);
    this.wake.visible = count > 1;
  }
}

const WAKE_LENGTH = 220;
const EMPTY: ReadonlySet<number> = new Set();
