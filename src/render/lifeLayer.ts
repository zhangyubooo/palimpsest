import type { DeathEvent, Organism, SimConfig, World, WorldEvent } from '../sim';
import { drawLifeform } from './morphology';

/** Reach of the largest possible body, in world units. */
const BODY_RADIUS = 6.5;
/** Ticks a newborn takes to grow to full size. */
const GROWTH_TICKS = 150;
/** Ticks a body takes to break up and sink into the ground. */
const DYING_TICKS = 500;
/** Every this many ticks the imprints fade a little. */
const FADE_EVERY = 600;
const FADE_KEEP = 0.97;
const IMPRINT_ALPHA = 0.6;

const BONE = [227, 226, 216];
const VITALITY = [182, 203, 148];
const DECAY = [180, 93, 66];
const MEMORY = [199, 172, 119];

function mix(a: number[], b: number[], t: number): string {
  const c = a.map((v, i) => Math.round(v + (b[i] - v) * t));
  return `rgb(${c[0]}, ${c[1]}, ${c[2]})`;
}

/**
 * Draws the bodies, with Canvas 2D, on two canvases laid over the WebGL ground:
 *
 *   imprints  what the dead leave: the outline of each body, pressed into the
 *             ground where it fell, fading very slowly
 *   life      the living, and the dying as they break up and sink
 *
 * Like the WebGL renderer, this only reads the world.
 */
export class LifeLayer {
  private readonly life: CanvasRenderingContext2D;
  private readonly imprints: CanvasRenderingContext2D;
  /** One pre-drawn picture per living body, so a frame is mostly drawImage calls. */
  private sprites = new Map<number, HTMLCanvasElement>();
  private dying: DeathEvent[] = [];
  private side = 0;
  private lastFade = 0;
  private frames = 0;

  constructor(
    private readonly lifeCanvas: HTMLCanvasElement,
    private readonly imprintCanvas: HTMLCanvasElement,
    private readonly config: SimConfig,
  ) {
    this.life = lifeCanvas.getContext('2d')!;
    this.imprints = imprintCanvas.getContext('2d')!;
  }

  private get pixelsPerUnit(): number {
    return this.side / this.config.size;
  }

  /** Deaths reported by the engine start their break-up here. */
  addEvents(events: readonly WorldEvent[]): void {
    for (const e of events) if (e.type === 'death') this.dying.push(e);
  }

  /**
   * Redraws every imprint from the world's remains. Needed whenever the
   * imprint canvas cannot be trusted: a new or loaded world, a resize, or a
   * fast-forward that skipped the animations.
   */
  rebuild(world: World): void {
    const ctx = this.imprints;
    ctx.clearRect(0, 0, this.side, this.side);
    this.dying = [];
    for (const r of world.remains) {
      const fades = (world.tick - r.deathTick) / FADE_EVERY;
      const alpha = IMPRINT_ALPHA * FADE_KEEP ** fades;
      if (alpha < 0.03) continue;
      this.stamp(r.genome, r.x, r.y, alpha);
    }
    this.lastFade = world.tick;
  }

  private stamp(genome: Organism['genome'], x: number, y: number, alpha: number): void {
    drawLifeform(this.imprints, genome, x * this.pixelsPerUnit, y * this.pixelsPerUnit, {
      radius: BODY_RADIUS * this.pixelsPerUnit * 0.9,
      color: mix(MEMORY, MEMORY, 0),
      alpha,
    });
  }

  private sprite(o: Organism): HTMLCanvasElement {
    let sprite = this.sprites.get(o.id);
    if (!sprite) {
      const radius = BODY_RADIUS * this.pixelsPerUnit;
      sprite = document.createElement('canvas');
      sprite.width = sprite.height = Math.ceil(radius * 2 + 6);
      drawLifeform(sprite.getContext('2d')!, o.genome, sprite.width / 2, sprite.height / 2, { radius });
      this.sprites.set(o.id, sprite);
    }
    return sprite;
  }

  draw(world: World, seconds: number, showLife: boolean): void {
    // Keep both canvases the size of the WebGL canvas they sit on.
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const side = Math.round(this.lifeCanvas.clientWidth * dpr);
    if (side > 0 && side !== this.side) {
      this.side = side;
      this.lifeCanvas.width = this.lifeCanvas.height = side;
      this.imprintCanvas.width = this.imprintCanvas.height = side;
      this.sprites.clear();
      this.rebuild(world);
    }
    if (this.side === 0) return;
    const scale = this.pixelsPerUnit;

    // Imprints sink: every so often all of them lose a little.
    while (world.tick - this.lastFade >= FADE_EVERY) {
      const ctx = this.imprints;
      ctx.globalCompositeOperation = 'destination-out';
      ctx.fillStyle = `rgba(0, 0, 0, ${1 - FADE_KEEP})`;
      ctx.fillRect(0, 0, this.side, this.side);
      ctx.globalCompositeOperation = 'source-over';
      this.lastFade += FADE_EVERY;
    }

    const ctx = this.life;
    ctx.clearRect(0, 0, this.side, this.side);

    // The dying: bone turns to rust, the lines break, the body shrinks into
    // the ground, and what is left is pressed into the imprint layer in gold.
    this.dying = this.dying.filter((d) => {
      const t = (world.tick - d.tick) / DYING_TICKS;
      if (t >= 1 || t < 0) {
        if (t >= 1) this.stamp(d.genome, d.x, d.y, IMPRINT_ALPHA);
        return false;
      }
      const color = t < 0.4 ? mix(BONE, DECAY, t / 0.4) : mix(DECAY, MEMORY, (t - 0.4) / 0.6);
      drawLifeform(ctx, d.genome, d.x * scale, d.y * scale, {
        radius: BODY_RADIUS * scale * (1 - 0.1 * t),
        color,
        alpha: 1 - 0.4 * t,
        decay: t,
      });
      return true;
    });

    if (showLife) {
      for (const o of world.organisms) {
        const sprite = this.sprite(o);
        const growth = Math.min(1, 0.35 + (0.65 * o.age) / GROWTH_TICKS);
        const breath = 1 + 0.05 * Math.sin(seconds * (0.8 + 2.4 * o.genome.metabolism) + o.id);
        const size = sprite.width * growth * breath;
        ctx.save();
        ctx.translate(o.x * scale, o.y * scale);
        // A slow turn, steady for each body, so the world is never still.
        ctx.rotate(o.id * 1.7 + world.tick * 0.0015 * (0.3 + o.genome.metabolism));
        ctx.globalAlpha = 0.4 + 0.6 * (o.energy / this.config.maxEnergy);
        ctx.drawImage(sprite, -size / 2, -size / 2, size, size);
        if (o.age < GROWTH_TICKS) {
          // Newborns carry a trace of green until they are grown.
          ctx.globalAlpha *= 1 - o.age / GROWTH_TICKS;
          ctx.fillStyle = mix(VITALITY, VITALITY, 0);
          ctx.beginPath();
          ctx.arc(0, 0, 2.2 * dpr, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      }
    }

    // Forget the pictures of bodies that are gone.
    if (++this.frames % 300 === 0 && this.sprites.size > world.organisms.length * 2) {
      const alive = new Set(world.organisms.map((o) => o.id));
      for (const id of this.sprites.keys()) if (!alive.has(id)) this.sprites.delete(id);
    }
  }
}
