import type { Genome } from '../sim';

/**
 * Bodies made of particles.
 *
 * A body is PARTICLES points held in a shape. This file works out the shape:
 * for a genome it returns where each particle rests, in body space, and how
 * each one moves. The vertex shader does the moving, so a body costs nothing
 * per frame on the CPU once it has been built.
 *
 * Body space: +x is the direction of travel, +y is up, and 1 unit is the
 * body's radius.
 *
 * There are no fixed body plans. Every body is grown from the same four
 * parts, and the genome decides how much of each it has:
 *
 *   arms     strands from the core. `symmetry` turns them from a bundle of
 *            tails streaming behind into limbs reaching every way; other
 *            genes set their number, length, curl, fray and forking.
 *   shells   membranes around the core: whole, petalled, or a spinning band.
 *   cells    small bodies of their own, tied to the core by threads.
 *   dust     a faint cloud that gives the body its glow.
 *
 * So the four named families (see render/morphology.ts) are the corners of a
 * continuous space, and most bodies are somewhere between them.
 *
 * Per particle:
 *   rest   x, y, z
 *   anim   drag       how far it trails behind when the body moves (0..1)
 *          wavePhase  where it sits along the body's travelling wave
 *          waveAmp    how far the wave throws it sideways
 *          breath     how much it joins the slow in-and-out (signed)
 *   size   relative point size
 *   color  its own colour, from a palette the genome sets
 *   spin   how fast it circles the body's upright axis
 */
export const PARTICLES = 320;

export interface BodyTemplate {
  rest: Float32Array; // PARTICLES * 3
  anim: Float32Array; // PARTICLES * 4
  size: Float32Array; // PARTICLES
  color: Float32Array; // PARTICLES * 3
  spin: Float32Array; // PARTICLES
}

type Vec = [number, number, number];

function seeded(seed: number): () => number {
  let s = seed | 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), s | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The i-th of n points spread evenly over a unit sphere. */
function onSphere(i: number, n: number, turn: number): Vec {
  const y = n === 1 ? 0 : 1 - (2 * (i + 0.5)) / n;
  const r = Math.sqrt(Math.max(0, 1 - y * y));
  const a = i * 2.399963229728653 + turn; // golden angle
  return [Math.cos(a) * r, y, Math.sin(a) * r];
}

function smooth(a: number, b: number, v: number): number {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

function normalize(v: Vec): Vec {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
}

function hsl(h: number, s: number, l: number): Vec {
  const k = (n: number) => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return [f(0), f(8), f(4)];
}

/** Hue along the `traceAffinity` gene: blue, teal, pale, amber, rose. Kin look alike. */
const HUES: [number, number][] = [
  [0, 205],
  [0.25, 168],
  [0.5, 62],
  [0.75, 34],
  [1, -14],
];
function hueOf(t: number): number {
  for (let i = 1; i < HUES.length; i++) {
    if (t <= HUES[i][0]) {
      const k = (t - HUES[i - 1][0]) / (HUES[i][0] - HUES[i - 1][0]);
      return (HUES[i - 1][1] + (HUES[i][1] - HUES[i - 1][1]) * k + 360) % 360;
    }
  }
  return 346;
}

/** The colours a genome gives its body: a pale core, and tips and membranes that carry the hue. */
export function paletteOf(genome: Genome): { core: Vec; tip: Vec; veil: Vec } {
  const hue = hueOf(genome.traceAffinity);
  const strength = 0.3 + 0.5 * Math.abs(genome.traceAffinity - 0.5) * 2;
  return {
    core: hsl(hue, 0.25, 0.9),
    tip: hsl((hue + (genome.metabolism - 0.5) * 50 + 360) % 360, strength, 0.66),
    veil: hsl((hue + (genome.curiosity - 0.5) * 70 + 360) % 360, strength * 0.8, 0.6),
  };
}

function mix(a: Vec, b: Vec, t: number): Vec {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

/** Collects particles and pads or trims the result to exactly PARTICLES. */
class Builder {
  private rest: number[] = [];
  private anim: number[] = [];
  private size: number[] = [];
  private color: number[] = [];
  private spin: number[] = [];

  get count(): number {
    return this.size.length;
  }

  add(p: Vec, drag: number, wavePhase: number, waveAmp: number, breath: number, size: number, color: Vec, spin = 0): void {
    if (this.count >= PARTICLES) return;
    this.rest.push(p[0], p[1], p[2]);
    this.anim.push(drag, wavePhase, waveAmp, breath);
    this.size.push(size);
    this.color.push(color[0], color[1], color[2]);
    this.spin.push(spin);
  }

  finish(random: () => number, centre: Vec, color: Vec): BodyTemplate {
    // Anything left over thickens the core.
    while (this.count < PARTICLES) {
      const [dx, dy, dz] = onSphere(this.count, 40, random() * 6.28);
      const r = 0.07 * Math.cbrt(random());
      this.add([centre[0] + dx * r, centre[1] + dy * r, centre[2] + dz * r], 0, 0, 0.01, 0.4, 1.1, color);
    }
    return {
      rest: new Float32Array(this.rest),
      anim: new Float32Array(this.anim),
      size: new Float32Array(this.size),
      color: new Float32Array(this.color),
      spin: new Float32Array(this.spin),
    };
  }
}

export function buildBody(genome: Genome): BodyTemplate {
  const random = seeded(genome.seed);
  const b = new Builder();
  const { core, tip, veil } = paletteOf(genome);
  const ext = genome.extension;
  // How far the body is towards limbs-every-way (s) and towards membranes and cells (f).
  const s = smooth(0.25, 0.75, genome.symmetry);
  const f = smooth(0.25, 0.75, genome.fiberDensity);
  const flat = 0.45 + 0.5 * random(); // some bodies are flatter than others

  // The core sits forward in a body that trails, and in the middle of one that radiates.
  const centre: Vec = [(1 - s) * (0.35 + 0.25 * ext) * (1 - 0.6 * f), 0, 0];
  const at = (p: Vec): Vec => [centre[0] + p[0], centre[1] + p[1] * flat, centre[2] + p[2]];

  // --- Shares of the body -------------------------------------------------
  let wArms = 1 - 0.72 * f;
  let wShell = f * (0.2 + 0.8 * s);
  let wCells = f * (1 - s) + 0.12 * genome.sociality;
  const total = wArms + wShell + wCells;
  const nCore = Math.round(16 + 20 * genome.resilience);
  const nDust = 22;
  const free = PARTICLES - nCore - nDust;
  const nShell = Math.round((free * wShell) / total);
  const nCells = wCells / total < 0.08 ? 0 : Math.round((free * wCells) / total);
  const nArms = free - nShell - nCells;

  // --- Core ----------------------------------------------------------------
  for (let i = 0; i < nCore; i++) {
    const d = onSphere(i, nCore, random() * 6.28);
    const r = (0.06 + 0.06 * genome.resilience) * Math.cbrt(random());
    b.add(at([d[0] * r * 1.4, d[1] * r, d[2] * r]), 0, random() * 6.28, 0.01, 0.5, 1.5, core);
  }

  // --- Arms ----------------------------------------------------------------
  if (nArms > 12) {
    const arms = Math.max(1, Math.min(9, Math.round(1 + s * 5.5 + random() * 2 - 0.2 * f)));
    const per = Math.floor(nArms / arms);
    const turn = random() * 6.28;
    const curl = (random() < 0.5 ? -1 : 1) * (0.3 + 1.7 * genome.curiosity) * s; // spiral, seen from above
    const forked = genome.curiosity > 0.45 && per > 26;
    const fray = 0.02 + 0.12 * genome.fiberDensity;
    for (let l = 0; l < arms; l++) {
      const around = onSphere(l, arms, turn);
      around[1] *= 0.45; // limbs spread outward more than up and down
      // From a bundle of tails behind the body to limbs in every direction.
      const dir = normalize([
        -1 * (1 - s) + around[0] * (0.25 + 0.75 * s),
        around[1] * (0.25 + 0.75 * s),
        around[2] * (0.25 + 0.75 * s),
      ]);
      const side = normalize([-dir[2], 0.3 * (random() - 0.5), dir[0]]);
      const length = (0.55 + 0.75 * ext) * (1.7 - 0.85 * s) * (0.8 + 0.4 * random());
      for (let j = 0; j < per; j++) {
        const t = (j + 1) / per;
        const reach = 0.08 + t * length;
        const a = curl * t;
        // The limb, turned a little more the further out it goes.
        let p: Vec = [
          dir[0] * reach * Math.cos(a) - dir[2] * reach * Math.sin(a),
          dir[1] * reach,
          dir[0] * reach * Math.sin(a) + dir[2] * reach * Math.cos(a),
        ];
        if (forked && t > 0.6) {
          const out = (t - 0.6) * 0.55 * length * (j % 2 === 0 ? 1 : -1);
          p = [p[0] + side[0] * out, p[1] + side[1] * out, p[2] + side[2] * out];
        }
        const loose = random() < 0.12 + 0.3 * genome.fiberDensity ? fray * (1.2 - t) : 0.006;
        p = [p[0] + (random() - 0.5) * loose, p[1] + (random() - 0.5) * loose, p[2] + (random() - 0.5) * loose];
        const last = j >= per - (forked ? 2 : 1);
        b.add(
          at(p),
          t * t * 0.9 * s,
          l * 1.7 + t * (3 + 8 * (1 - s)),
          t * (0.05 + 0.2 * (1 - s)),
          0.6,
          last ? 1.9 : 1.2 - 0.6 * t,
          mix(core, tip, Math.pow(t, 0.7)),
        );
      }
    }
  }

  // --- Shells --------------------------------------------------------------
  if (nShell > 12) {
    const shells = 1 + Math.floor(random() * 2.99 * f);
    const outer = 0.36 + 0.34 * ext;
    let weight = 0;
    for (let j = 0; j < shells; j++) weight += (j + 1) * (j + 1);
    for (let j = 0; j < shells; j++) {
      const radius = (outer * (j + 1)) / shells;
      const n = Math.floor((nShell * (j + 1) * (j + 1)) / weight);
      const kind = Math.floor(random() * 3); // whole, petalled, band
      const lobes = 3 + Math.floor(random() * 5);
      const phase = random() * 6.28;
      const turn = random() * 6.28;
      const spin = kind === 2 ? (random() < 0.5 ? -1 : 1) * (0.25 + 0.5 * random()) : (random() - 0.5) * 0.16;
      for (let i = 0; i < n; i++) {
        let d = onSphere(i, n, turn);
        if (kind === 2) d = normalize([d[0], d[1] * 0.16, d[2]]); // pressed into a band
        const az = Math.atan2(d[2], d[0]);
        const depth = kind === 1 ? 0.3 : 0.07;
        const r = radius * (1 + depth * Math.sin(lobes * az + phase) * (1 - Math.abs(d[1])));
        // Neighbouring shells breathe against each other.
        b.add(at([d[0] * r, d[1] * r, d[2] * r]), 0.05, j * 2 + az, 0.02, j % 2 === 0 ? 1 : -1, 0.85, mix(veil, tip, j / shells), spin);
      }
    }
  }

  // --- Cells ---------------------------------------------------------------
  if (nCells > 0) {
    const cells = Math.max(2, Math.min(7, Math.round(2 + genome.sociality * 4 + random())));
    const thread = 4;
    const per = Math.floor(nCells / cells) - thread;
    const spread = 0.4 + 0.4 * ext;
    const turn = random() * 6.28;
    const spin = (random() < 0.5 ? -1 : 1) * (0.1 + 0.15 * random());
    for (let c = 0; c < cells && per > 5; c++) {
      const d = onSphere(c, cells, turn);
      const far = spread * (0.65 + 0.35 * random());
      const cc: Vec = [d[0] * far, d[1] * far * 0.7, d[2] * far];
      const radius = 0.07 + 0.08 * random();
      const drag = ((1 - d[0]) / 2) * 0.4;
      const t0 = random() * 6.28;
      for (let i = 0; i < per; i++) {
        const o = onSphere(i, per, t0);
        const r = i < 3 ? radius * 0.2 : radius;
        b.add(at([cc[0] + o[0] * r, cc[1] + o[1] * r, cc[2] + o[2] * r]), drag, c * 2.1, 0.05, 0.8, i < 3 ? 1.6 : 0.95, i < 3 ? core : mix(veil, tip, 0.5), spin);
      }
      // The thread that ties it to the core.
      for (let k = 1; k <= thread; k++) {
        const t = k / (thread + 1);
        b.add(at([cc[0] * t, cc[1] * t, cc[2] * t]), drag * t, c * 2.1 + t, 0.04 * t, 0.3, 0.6, mix(core, veil, t), spin);
      }
    }
  }

  // --- Dust ----------------------------------------------------------------
  for (let i = 0; i < nDust; i++) {
    const d = onSphere(i, nDust, random() * 6.28);
    const r = 0.5 + 0.75 * random();
    b.add(at([d[0] * r, d[1] * r, d[2] * r]), 0.5, random() * 6.28, 0.08, 1, 0.5, mix(tip, veil, random()), (random() - 0.5) * 0.5);
  }

  return b.finish(random, centre, core);
}
