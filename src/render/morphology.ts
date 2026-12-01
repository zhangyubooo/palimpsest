import type { Genome } from '../sim';

/**
 * Bodies. A lifeform is drawn as a line figure that is a pure function of its
 * genome, the direction it is travelling in, and time.
 *
 * There are four body plans. Which one a genome builds is decided by two
 * genes that behaviour does not use, `symmetry` and `fiberDensity`, so body
 * plan is inherited, drifts, and is pulled by remains like any other trait:
 *
 *                     fiberDensity < 0.5     fiberDensity >= 0.5
 *   symmetry <  0.5   filament               colonial
 *   symmetry >= 0.5   radial                 orbiform
 *
 * Within a plan the same two genes set the details (how many limbs, rings or
 * cells), `extension` sets the size, and `metabolism` sets how fast it moves.
 * A body is never rigid: limbs sweep back, tails undulate, cells lag behind.
 */

export type Family = 'radial' | 'filament' | 'orbiform' | 'colonial';

export const FAMILY_NAME: Record<Family, string> = {
  radial: 'Radial',
  filament: 'Filament',
  orbiform: 'Orbiform',
  colonial: 'Colonial',
};

export function familyOf(genome: Genome): Family {
  if (genome.symmetry < 0.5) return genome.fiberDensity < 0.5 ? 'filament' : 'colonial';
  return genome.fiberDensity < 0.5 ? 'radial' : 'orbiform';
}

/** The two body genes that put a new genome in the middle of a family's quadrant. */
export function bodyGenesFor(family: Family): { symmetry: number; fiberDensity: number } {
  return {
    symmetry: family === 'filament' || family === 'colonial' ? 0.25 : 0.75,
    fiberDensity: family === 'filament' || family === 'radial' ? 0.25 : 0.75,
  };
}

const BONE = [227, 226, 216];
const COOL = [150, 198, 186];
const WARM = [238, 200, 150];

/**
 * A body's colour: bone, leaning cool or warm with its `traceAffinity` gene.
 * Kin look alike, so regions of the world take on their own tone.
 */
export function tintOf(genome: Genome): [number, number, number] {
  const t = genome.traceAffinity;
  const lean = Math.abs(t - 0.5) * 2; // 0 in the middle, 1 at either end
  const toward = t < 0.5 ? COOL : WARM;
  const k = 0.75 * lean;
  return [0, 1, 2].map((i) => Math.round(BONE[i] + (toward[i] - BONE[i]) * k)) as [number, number, number];
}

export interface DrawOptions {
  /** Radius, in canvas pixels, of the space a typical body fills. Tails may reach past it. */
  radius: number;
  /** Seconds, for movement. Pass 0 for a still specimen. */
  time?: number;
  /** Direction of travel in radians. Defaults to pointing right. */
  heading?: number;
  /** 0 at rest, 1 at full speed. Bodies stretch and trail more when moving. */
  speed?: number;
  color?: string;
  alpha?: number;
  /** 0..1. As a body decays its lines break into shorter and shorter pieces. */
  decay?: number;
}

/** Small local PRNG so drawing never touches the simulation's random stream. */
function seeded(seed: number): () => number {
  let s = seed | 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), s | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Everything a body plan needs, worked out once per draw. */
interface Pose {
  ctx: CanvasRenderingContext2D;
  genome: Genome;
  random: () => number;
  R: number;
  time: number;
  heading: number;
  speed: number;
  alpha: number;
  decay: number;
  /** Position inside the family's quadrant, 0..1 on each axis. Sets the details. */
  s: number;
  f: number;
  /** Animation rate. */
  rate: number;
}

export function drawLifeform(
  ctx: CanvasRenderingContext2D,
  genome: Genome,
  cx: number,
  cy: number,
  options: DrawOptions,
): void {
  const decay = options.decay ?? 0;
  const pose: Pose = {
    ctx,
    genome,
    random: seeded(genome.seed),
    R: options.radius,
    time: options.time ?? 0,
    heading: options.heading ?? 0,
    speed: options.speed ?? 0,
    alpha: options.alpha ?? 1,
    decay,
    s: (genome.symmetry * 2) % 1,
    f: (genome.fiberDensity * 2) % 1,
    rate: 0.9 + 2.6 * genome.metabolism,
  };

  ctx.save();
  ctx.translate(cx, cy);
  ctx.strokeStyle = options.color ?? '#e3e2d8';
  ctx.fillStyle = options.color ?? '#e3e2d8';
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  if (decay > 0) ctx.setLineDash([Math.max(1, 7 * (1 - decay)), 1 + decay * 6]);

  const family = familyOf(genome);
  if (family === 'radial') radial(pose);
  else if (family === 'filament') filament(pose);
  else if (family === 'orbiform') orbiform(pose);
  else colonial(pose);

  ctx.restore();
}

/** Signed smallest turn from angle a to angle b. */
function turn(a: number, b: number): number {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  else if (d < -Math.PI) d += Math.PI * 2;
  return d;
}

/**
 * Radial: a core with long limbs. The limbs sweep back as it moves, the way
 * a jellyfish's do, and each carries a few fibres.
 */
function radial(p: Pose): void {
  const { ctx, genome, random, R } = p;
  const limbs = 5 + Math.floor(p.s * 4);
  const fibres = Math.floor(p.f * 4);
  const length = R * (0.55 + 0.45 * genome.extension);
  const core = R * (0.07 + 0.06 * genome.resilience);
  const offset = random() * Math.PI * 2;
  const back = p.heading + Math.PI;

  for (let i = 0; i < limbs; i++) {
    const base = offset + (i / limbs) * Math.PI * 2 + (random() - 0.5) * 0.2;
    const reach = length * (0.8 + random() * 0.2);
    const sway = 0.16 * Math.sin(p.time * p.rate + i * 1.7);
    // The faster it goes, the further each limb is dragged towards the rear.
    const sweep = turn(base, back) * 0.42 * p.speed;
    const mid = base + sway + sweep * 0.4;
    const tip = base + sway * 1.8 + sweep;

    const sx = Math.cos(base) * core;
    const sy = Math.sin(base) * core;
    const mx = Math.cos(mid) * reach * 0.55;
    const my = Math.sin(mid) * reach * 0.55;
    const ex = Math.cos(tip) * reach;
    const ey = Math.sin(tip) * reach;

    ctx.globalAlpha = 0.9 * p.alpha;
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.quadraticCurveTo(mx, my, ex, ey);
    ctx.stroke();

    ctx.globalAlpha = 0.5 * p.alpha;
    ctx.lineWidth = 0.8;
    for (let k = 0; k < fibres; k++) {
      const t = (k + 1) / (fibres + 1);
      const px = (1 - t) * (1 - t) * sx + 2 * (1 - t) * t * mx + t * t * ex;
      const py = (1 - t) * (1 - t) * sy + 2 * (1 - t) * t * my + t * t * ey;
      const angle = tip + (k % 2 === 0 ? 1 : -1) * (0.9 + random() * 0.4);
      const fl = reach * (0.12 + 0.12 * (1 - t));
      ctx.beginPath();
      ctx.moveTo(px, py);
      ctx.lineTo(px + Math.cos(angle) * fl, py + Math.sin(angle) * fl);
      ctx.stroke();
    }

    if (p.decay < 0.5) {
      ctx.globalAlpha = 0.9 * p.alpha;
      ctx.beginPath();
      ctx.arc(ex, ey, Math.max(1, R * 0.02), 0, Math.PI * 2);
      ctx.fill();
    }
  }

  ctx.globalAlpha = 0.95 * p.alpha;
  ctx.lineWidth = 1 + 1.2 * genome.resilience;
  ctx.beginPath();
  ctx.arc(0, 0, core, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(0, 0, core * 0.35, 0, Math.PI * 2);
  ctx.fill();
}

/**
 * Filament: a head and one long tail. A wave runs down the tail from head to
 * tip, larger when it swims fast. Short cilia line the front of the body.
 */
function filament(p: Pose): void {
  const { ctx, genome, random, R } = p;
  const length = R * (1.1 + 1.0 * genome.extension);
  const segments = 18;
  const dx = Math.cos(p.heading);
  const dy = Math.sin(p.heading);
  const nx = -dy;
  const ny = dx;
  const phase = random() * Math.PI * 2;
  const amplitude = R * 0.2 * (0.45 + 0.75 * p.speed);
  // The head leads; the body is drawn so that its middle sits on the position.
  const hx = dx * length * 0.32;
  const hy = dy * length * 0.32;

  const xs: number[] = [];
  const ys: number[] = [];
  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    const wave = amplitude * t * Math.sin(p.time * p.rate * 1.6 - i * 0.6 + phase);
    xs.push(hx - dx * t * length + nx * wave);
    ys.push(hy - dy * t * length + ny * wave);
  }

  // The tail thins towards its tip, so it is stroked in three pieces.
  for (let part = 0; part < 3; part++) {
    const from = Math.floor((part * segments) / 3);
    const to = Math.floor(((part + 1) * segments) / 3);
    ctx.globalAlpha = (0.95 - part * 0.2) * p.alpha;
    ctx.lineWidth = (1.9 - part * 0.55) * (0.8 + 0.4 * genome.resilience);
    ctx.beginPath();
    ctx.moveTo(xs[from], ys[from]);
    for (let i = from + 1; i <= to; i++) ctx.lineTo(xs[i], ys[i]);
    ctx.stroke();
  }

  // Cilia: pairs of hairs along the front third, beating in turn.
  const pairs = 2 + Math.floor(p.f * 5);
  ctx.globalAlpha = 0.5 * p.alpha;
  ctx.lineWidth = 0.8;
  for (let k = 0; k < pairs; k++) {
    const i = 1 + Math.floor((k / pairs) * (segments * 0.45));
    const beat = 0.5 * Math.sin(p.time * p.rate * 2 - k * 0.9);
    const len = R * (0.2 - 0.1 * (k / pairs));
    for (const side of [1, -1]) {
      const angle = p.heading + Math.PI + side * (1.0 + beat * 0.5);
      ctx.beginPath();
      ctx.moveTo(xs[i], ys[i]);
      ctx.lineTo(xs[i] + Math.cos(angle) * len, ys[i] + Math.sin(angle) * len);
      ctx.stroke();
    }
  }

  // Head, with a pair of feelers on the more elaborate bodies.
  const head = R * (0.09 + 0.05 * genome.resilience);
  ctx.globalAlpha = 0.95 * p.alpha;
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.ellipse(hx, hy, head * 1.5, head, p.heading, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(hx, hy, head * 0.35, 0, Math.PI * 2);
  ctx.fill();
  if (p.s > 0.4) {
    ctx.globalAlpha = 0.6 * p.alpha;
    ctx.lineWidth = 0.8;
    for (const side of [1, -1]) {
      const angle = p.heading + side * (0.45 + 0.12 * Math.sin(p.time * p.rate + side));
      ctx.beginPath();
      ctx.moveTo(hx + dx * head * 1.4, hy + dy * head * 1.4);
      ctx.lineTo(hx + Math.cos(angle) * R * 0.34, hy + Math.sin(angle) * R * 0.34);
      ctx.stroke();
    }
  }
}

/**
 * Orbiform: nested membranes around a nucleus. Each membrane ripples at its
 * own pace, the nucleus lags behind when the body moves, and short spicules
 * stand out from the outer wall.
 */
function orbiform(p: Pose): void {
  const { ctx, genome, random, R } = p;
  const rings = 2 + Math.floor(p.f * 3);
  const outer = R * (0.42 + 0.3 * genome.extension);
  const spicules = 6 + Math.floor(p.s * 7);
  const points = 48;
  const breath = 1 + 0.05 * Math.sin(p.time * p.rate * 0.7);

  for (let j = 0; j < rings; j++) {
    const radius = (outer * (j + 1)) / rings * breath;
    const lobes = 3 + j + Math.floor(p.s * 3);
    const phase = random() * Math.PI * 2;
    const spin = p.time * p.rate * 0.35 * (j % 2 === 0 ? 1 : -1);
    const ripple = 0.05 + 0.03 * (rings - j);
    ctx.globalAlpha = (j === rings - 1 ? 0.9 : 0.45 + 0.12 * j) * p.alpha;
    ctx.lineWidth = j === rings - 1 ? 1 + 1.1 * genome.resilience : 0.9;
    ctx.beginPath();
    for (let i = 0; i <= points; i++) {
      const a = (i / points) * Math.PI * 2;
      const r = radius * (1 + ripple * Math.sin(lobes * a + phase + spin));
      if (i === 0) ctx.moveTo(Math.cos(a) * r, Math.sin(a) * r);
      else ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
    }
    ctx.closePath();
    ctx.stroke();
  }

  const start = random() * Math.PI * 2;
  ctx.globalAlpha = 0.55 * p.alpha;
  ctx.lineWidth = 0.8;
  for (let i = 0; i < spicules; i++) {
    const a = start + (i / spicules) * Math.PI * 2;
    const len = outer * (0.16 + 0.1 * random()) * (1 + 0.2 * Math.sin(p.time * p.rate + i));
    ctx.beginPath();
    ctx.moveTo(Math.cos(a) * outer * 1.04, Math.sin(a) * outer * 1.04);
    ctx.lineTo(Math.cos(a) * (outer * 1.04 + len), Math.sin(a) * (outer * 1.04 + len));
    ctx.stroke();
  }

  // The nucleus is heavy: it trails the centre while the body is moving.
  const lag = outer * 0.22 * p.speed;
  ctx.globalAlpha = 0.95 * p.alpha;
  ctx.beginPath();
  ctx.arc(-Math.cos(p.heading) * lag, -Math.sin(p.heading) * lag, Math.max(1.2, outer * 0.1), 0, Math.PI * 2);
  ctx.fill();
}

/**
 * Colonial: several cells held together by threads. One cell leads; the rest
 * are pulled along and bob on their tethers.
 */
function colonial(p: Pose): void {
  const { ctx, genome, random, R } = p;
  const count = 4 + Math.floor(p.s * 4);
  const spread = R * (0.42 + 0.34 * genome.extension);
  const dx = Math.cos(p.heading);
  const dy = Math.sin(p.heading);
  const start = random() * Math.PI * 2;

  const xs: number[] = [];
  const ys: number[] = [];
  const sizes: number[] = [];
  for (let i = 0; i < count; i++) {
    const a = start + (i / count) * Math.PI * 2 + (random() - 0.5) * 0.5;
    const d = spread * (0.6 + 0.4 * random());
    const bob = R * 0.045 * Math.sin(p.time * p.rate + i * 2.1);
    // Cells at the rear are dragged further behind than cells at the front.
    const rear = (1 - (Math.cos(a) * dx + Math.sin(a) * dy)) / 2;
    const drag = R * 0.28 * p.speed * rear;
    xs.push(Math.cos(a) * (d + bob) - dx * drag);
    ys.push(Math.sin(a) * (d + bob) - dy * drag);
    sizes.push(R * (0.09 + 0.07 * random()) * (1 + 0.25 * p.f));
  }

  // Threads: each cell to the next around the ring, and to the hub.
  ctx.globalAlpha = 0.45 * p.alpha;
  ctx.lineWidth = 0.8;
  for (let i = 0; i < count; i++) {
    const j = (i + 1) % count;
    ctx.beginPath();
    ctx.moveTo(xs[i], ys[i]);
    ctx.quadraticCurveTo((xs[i] + xs[j]) * 0.32, (ys[i] + ys[j]) * 0.32, xs[j], ys[j]);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(xs[i], ys[i]);
    ctx.stroke();
  }

  for (let i = 0; i < count; i++) {
    ctx.globalAlpha = 0.92 * p.alpha;
    ctx.lineWidth = 1 + 0.9 * genome.resilience;
    ctx.beginPath();
    ctx.arc(xs[i], ys[i], sizes[i], 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(xs[i], ys[i], sizes[i] * 0.3, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.globalAlpha = 0.8 * p.alpha;
  ctx.beginPath();
  ctx.arc(0, 0, Math.max(1, R * 0.03), 0, Math.PI * 2);
  ctx.fill();
}
