import type { DeathEvent, Genome, SimConfig, World, WorldEvent } from '../sim';
import type { Camera } from './camera';
import { drawLifeform, tintOf } from './morphology';

/** Space a typical body fills, as a radius in world units. */
const BODY_RADIUS = 6.5;
/** Ticks a newborn takes to grow to full size. */
const GROWTH_TICKS = 150;
/** Ticks a body takes to break up and sink into the ground. */
const DYING_TICKS = 500;
/** Every this many ticks the imprints fade a little. */
const FADE_EVERY = 600;
const FADE_KEEP = 0.97;
const IMPRINT_ALPHA = 0.6;
/** Bodies are marks below the first zoom, full figures above the second, and cross-fade between. */
const FIGURE_ZOOM: [number, number] = [1.3, 1.9];
/** Resolution of the stored imprint picture: pixels per world unit. */
const STORE_SCALE = 8;
/** Above this zoom, imprints are redrawn as sharp lines instead of taken from the store. */
const VECTOR_IMPRINTS_FROM = 1.6;

const DECAY = [180, 93, 66];
const MEMORY = [199, 172, 119];
const VITALITY = [182, 203, 148];

function rgb(c: readonly number[]): string {
  return `rgb(${c[0]}, ${c[1]}, ${c[2]})`;
}
function mix(a: readonly number[], b: readonly number[], t: number): number[] {
  return a.map((v, i) => Math.round(v + (b[i] - v) * t));
}
/** A steady, arbitrary direction for a body that is no longer moving. */
const restingHeading = (id: number) => id * 2.4;

/**
 * Draws the bodies, with Canvas 2D, on two canvases laid over the WebGL ground:
 *
 *   imprints  what the dead leave: the outline of each body, pressed into the
 *             ground where it fell, fading very slowly
 *   life      the living, and the dying as they break up and sink
 *
 * Both are drawn through the camera. Seen from far away a body is a small
 * mark with a wake; close up it is the full figure, moving.
 * Like the WebGL renderer, this only reads the world.
 */
export class LifeLayer {
  private readonly life: CanvasRenderingContext2D;
  private readonly imprints: CanvasRenderingContext2D;
  /** Every imprint, drawn once at a fixed scale. Blitted when the camera is far out. */
  private readonly store: HTMLCanvasElement;
  private readonly storeCtx: CanvasRenderingContext2D;
  private dying: DeathEvent[] = [];
  /** Size of the view in CSS pixels. */
  private width = 0;
  private height = 0;
  private dpr = 1;
  private lastFade = 0;

  constructor(
    private readonly lifeCanvas: HTMLCanvasElement,
    private readonly imprintCanvas: HTMLCanvasElement,
    private readonly config: SimConfig,
  ) {
    this.life = lifeCanvas.getContext('2d')!;
    this.imprints = imprintCanvas.getContext('2d')!;
    this.store = document.createElement('canvas');
    this.store.width = this.store.height = config.size * STORE_SCALE;
    this.storeCtx = this.store.getContext('2d')!;
  }

  /** Deaths reported by the engine start their break-up here. */
  addEvents(events: readonly WorldEvent[]): void {
    for (const e of events) if (e.type === 'death') this.dying.push(e);
  }

  /**
   * Redraws the stored imprints from the world's remains. Needed whenever the
   * store cannot be trusted: a new or loaded world, or a fast-forward that
   * skipped the animations.
   */
  rebuild(world: World): void {
    this.storeCtx.clearRect(0, 0, this.store.width, this.store.height);
    this.dying = [];
    for (const r of world.remains) {
      const alpha = this.imprintAlpha(world.tick - r.deathTick);
      if (alpha >= 0.03) this.stamp(r.id, r.genome, r.x, r.y, alpha);
    }
    this.lastFade = world.tick;
  }

  private imprintAlpha(age: number): number {
    return IMPRINT_ALPHA * FADE_KEEP ** (age / FADE_EVERY);
  }

  private stamp(id: number, genome: Genome, x: number, y: number, alpha: number): void {
    drawLifeform(this.storeCtx, genome, x * STORE_SCALE, y * STORE_SCALE, {
      radius: BODY_RADIUS * STORE_SCALE * 0.9,
      heading: restingHeading(id),
      color: rgb(MEMORY),
      alpha,
    });
  }

  draw(world: World, camera: Camera, seconds: number, showLife: boolean): void {
    // Keep both canvases the size of the WebGL canvas they sit on.
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const width = this.lifeCanvas.clientWidth;
    const height = this.lifeCanvas.clientHeight;
    if (width > 0 && (width !== this.width || height !== this.height || dpr !== this.dpr)) {
      this.width = width;
      this.height = height;
      this.dpr = dpr;
      for (const canvas of [this.lifeCanvas, this.imprintCanvas]) {
        canvas.width = Math.round(width * dpr);
        canvas.height = Math.round(height * dpr);
      }
    }
    if (this.width === 0 || this.height === 0) return;
    // Everything below is in CSS pixels; this makes lines one CSS pixel wide on any screen.
    this.life.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.imprints.setTransform(dpr, 0, 0, dpr, 0, 0);

    const pxPerUnit = this.width / camera.spanX;
    const bodyPx = BODY_RADIUS * pxPerUnit;
    // 0 = marks only, 1 = figures only.
    const detail = Math.min(1, Math.max(0, (camera.zoom - FIGURE_ZOOM[0]) / (FIGURE_ZOOM[1] - FIGURE_ZOOM[0])));
    const figures = detail > 0.5;
    const toPx = (x: number, y: number): [number, number] => {
      const [u, v] = camera.toView(x, y);
      return [u * this.width, v * this.height];
    };
    const margin = bodyPx * 2.5;
    const visible = (px: number, py: number) =>
      px > -margin && px < this.width + margin && py > -margin && py < this.height + margin;

    // Imprints sink: every so often all of them lose a little.
    while (world.tick - this.lastFade >= FADE_EVERY) {
      const ctx = this.storeCtx;
      ctx.globalCompositeOperation = 'destination-out';
      ctx.fillStyle = `rgba(0, 0, 0, ${1 - FADE_KEEP})`;
      ctx.fillRect(0, 0, this.store.width, this.store.height);
      ctx.globalCompositeOperation = 'source-over';
      this.lastFade += FADE_EVERY;
    }

    // --- Imprints ------------------------------------------------------------
    const ground = this.imprints;
    ground.clearRect(0, 0, this.width, this.height);
    if (camera.zoom < VECTOR_IMPRINTS_FROM) {
      // Far out: lay the stored picture down, repeated where the world wraps.
      const worldPx = this.config.size * pxPerUnit;
      const [ox, oy] = [this.width / 2 - camera.x * pxPerUnit, this.height / 2 - camera.y * pxPerUnit];
      for (let j = -1; j <= 1; j++) {
        for (let i = -1; i <= 1; i++) {
          const x = ox + i * worldPx;
          const y = oy + j * worldPx;
          if (x < this.width && x + worldPx > 0 && y < this.height && y + worldPx > 0) {
            ground.drawImage(this.store, x, y, worldPx, worldPx);
          }
        }
      }
    } else {
      // Close up the stored picture would be a blur, so the imprints in view are drawn again as lines.
      for (const r of world.remains) {
        const alpha = this.imprintAlpha(world.tick - r.deathTick);
        if (alpha < 0.04 || world.tick - r.deathTick < DYING_TICKS) continue;
        const [px, py] = toPx(r.x, r.y);
        if (!visible(px, py)) continue;
        drawLifeform(ground, r.genome, px, py, {
          radius: bodyPx * 0.9,
          heading: restingHeading(r.id),
          color: rgb(MEMORY),
          alpha,
        });
      }
    }

    // --- The dying -------------------------------------------------------------
    // Bone turns to rust, the lines break, the body shrinks into the ground,
    // and what is left is pressed into the imprint store in gold.
    const ctx = this.life;
    ctx.clearRect(0, 0, this.width, this.height);
    this.dying = this.dying.filter((d) => {
      const t = (world.tick - d.tick) / DYING_TICKS;
      if (t >= 1 || t < 0) {
        if (t >= 1) this.stamp(d.id, d.genome, d.x, d.y, IMPRINT_ALPHA);
        return false;
      }
      const [px, py] = toPx(d.x, d.y);
      if (!visible(px, py)) return true;
      const tint = tintOf(d.genome);
      const color = t < 0.4 ? mix(tint, DECAY, t / 0.4) : mix(DECAY, MEMORY, (t - 0.4) / 0.6);
      if (figures) {
        drawLifeform(ctx, d.genome, px, py, {
          radius: bodyPx * (1 - 0.1 * t),
          heading: restingHeading(d.id),
          color: rgb(color),
          alpha: 1 - 0.4 * t,
          decay: t,
        });
      } else {
        // Far out, a death is a ring that opens and fades.
        ctx.globalAlpha = 0.8 * (1 - t);
        ctx.strokeStyle = rgb(color);
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.arc(px, py, 2 + bodyPx * 0.9 * t, 0, Math.PI * 2);
        ctx.stroke();
      }
      return true;
    });
    ctx.globalAlpha = 1;
    if (!showLife) return;

    // --- The living ------------------------------------------------------------
    for (const o of world.organisms) {
      const [px, py] = toPx(o.x, o.y);
      if (!visible(px, py)) continue;
      const speed = Math.min(1, Math.sqrt(o.vx * o.vx + o.vy * o.vy) / this.config.baseSpeed);
      const heading = speed > 0.02 ? Math.atan2(o.vy, o.vx) : o.heading;
      const vigour = 0.4 + 0.6 * (o.energy / this.config.maxEnergy);
      const youth = Math.max(0, 1 - o.age / GROWTH_TICKS);
      const color = rgb(mix(tintOf(o.genome), VITALITY, youth * 0.7));

      if (detail > 0) {
        drawLifeform(ctx, o.genome, px, py, {
          radius: bodyPx * (1 - 0.6 * youth),
          time: seconds + o.id, // each body keeps its own time, so they never move in step
          heading,
          speed,
          color,
          alpha: vigour * detail,
        });
      }
      if (detail < 1) this.mark(ctx, px, py, heading, speed, color, vigour * (1 - detail), bodyPx);
    }
    ctx.globalAlpha = 1;
  }

  /** The far-away form of a body: a point and the wake behind it. */
  private mark(
    ctx: CanvasRenderingContext2D,
    px: number,
    py: number,
    heading: number,
    speed: number,
    color: string,
    alpha: number,
    bodyPx: number,
  ): void {
    const wake = bodyPx * (0.25 + 0.6 * speed);
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.lineCap = 'round';
    ctx.lineWidth = 1;
    ctx.globalAlpha = 0.45 * alpha;
    ctx.beginPath();
    ctx.moveTo(px, py);
    ctx.lineTo(px - Math.cos(heading) * wake, py - Math.sin(heading) * wake);
    ctx.stroke();
    ctx.globalAlpha = alpha;
    ctx.beginPath();
    ctx.arc(px, py, 1.2 + bodyPx * 0.05, 0, Math.PI * 2);
    ctx.fill();
  }
}
