import { familyOf } from '../render/morphology';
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
 * body's radius. The four body plans are the same four as in the 2D plates
 * (see render/morphology.ts), now in three dimensions.
 *
 * Per particle:
 *   rest   x, y, z
 *   anim   drag       how far it trails behind when the body moves (0..1)
 *          wavePhase  where it sits along the body's travelling wave
 *          waveAmp    how far the wave throws it sideways
 *          breath     how much it joins the slow in-and-out (signed)
 *   size   relative point size
 */
export const PARTICLES = 200;

export interface BodyTemplate {
  rest: Float32Array; // PARTICLES * 3
  anim: Float32Array; // PARTICLES * 4
  size: Float32Array; // PARTICLES
}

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
function onSphere(i: number, n: number, turn: number): [number, number, number] {
  const y = n === 1 ? 0 : 1 - (2 * (i + 0.5)) / n;
  const r = Math.sqrt(Math.max(0, 1 - y * y));
  const a = i * 2.399963229728653 + turn; // golden angle
  return [Math.cos(a) * r, y, Math.sin(a) * r];
}

/** Collects particles and pads or trims the result to exactly PARTICLES. */
class Builder {
  private rest: number[] = [];
  private anim: number[] = [];
  private size: number[] = [];

  get count(): number {
    return this.size.length;
  }
  get room(): number {
    return PARTICLES - this.count;
  }

  add(x: number, y: number, z: number, drag: number, wavePhase: number, waveAmp: number, breath: number, size: number): void {
    if (this.count >= PARTICLES) return;
    this.rest.push(x, y, z);
    this.anim.push(drag, wavePhase, waveAmp, breath);
    this.size.push(size);
  }

  /** A small dense cluster: a core, a head, a nucleus. */
  cluster(random: () => number, n: number, cx: number, cy: number, cz: number, rx: number, ry: number, rz: number, drag: number, size: number): void {
    for (let i = 0; i < n; i++) {
      const [dx, dy, dz] = onSphere(i, n, random() * 6.28);
      const r = Math.cbrt(random());
      this.add(cx + dx * rx * r, cy + dy * ry * r, cz + dz * rz * r, drag, random() * 6.28, 0.01, 0.4, size);
    }
  }

  finish(random: () => number): BodyTemplate {
    // Anything left over thickens the centre.
    while (this.count < PARTICLES) {
      const [dx, dy, dz] = onSphere(this.count, 40, random() * 6.28);
      this.add(dx * 0.06, dy * 0.06, dz * 0.06, 0, 0, 0.01, 0.4, 1.2);
    }
    return {
      rest: new Float32Array(this.rest),
      anim: new Float32Array(this.anim),
      size: new Float32Array(this.size),
    };
  }
}

export function buildBody(genome: Genome): BodyTemplate {
  const random = seeded(genome.seed);
  const b = new Builder();
  // Position inside the family's quadrant of the two body genes: the details.
  const s = (genome.symmetry * 2) % 1;
  const f = (genome.fiberDensity * 2) % 1;
  const ext = genome.extension;
  const family = familyOf(genome);

  if (family === 'radial') {
    // A core with long limbs reaching out in every direction, like an urchin.
    b.cluster(random, 26, 0, 0, 0, 0.1, 0.1, 0.1, 0, 1.5);
    const limbs = 5 + Math.floor(s * 4);
    const perLimb = Math.floor(b.room / limbs);
    const turn = random() * 6.28;
    for (let l = 0; l < limbs; l++) {
      let [dx, dy, dz] = onSphere(l, limbs, turn);
      dy *= 0.7; // a little flattened, so it reads from above
      const len = (0.55 + 0.45 * ext) * (0.85 + random() * 0.15);
      for (let j = 0; j < perLimb; j++) {
        const t = (j + 1) / perLimb;
        // Some particles stray from the limb: its fibres.
        const stray = random() < 0.15 + 0.3 * f ? 0.13 * (1 - t) + 0.02 : 0.018;
        b.add(
          dx * (0.1 + t * len) + (random() - 0.5) * stray,
          dy * (0.1 + t * len) + (random() - 0.5) * stray,
          dz * (0.1 + t * len) + (random() - 0.5) * stray,
          t * t * 0.9,
          l * 1.7 + t * 3,
          0.06 * t,
          0.6,
          j === perLimb - 1 ? 1.9 : 1.15 - 0.4 * t,
        );
      }
    }
  } else if (family === 'filament') {
    // A head and one long tail. A wave runs down the tail.
    const length = 1.1 + 1.0 * ext;
    const headX = length * 0.3;
    b.cluster(random, 36, headX, 0, 0, 0.17, 0.1, 0.1, 0, 1.5);
    const cilia = 24 + Math.floor(f * 16);
    const tail = b.room - cilia;
    for (let j = 0; j < tail; j++) {
      const t = (j + 1) / tail;
      const spread = 0.035 * (1 - t) + 0.008;
      b.add(headX - t * length, (random() - 0.5) * spread, (random() - 0.5) * spread, 0, t * 11, 0.24 * t, 0.2, 1.3 - 0.7 * t);
    }
    // Cilia: a sleeve of fine hairs around the front of the body, swept back.
    for (let j = 0; j < cilia; j++) {
      const t = random() * 0.45;
      const a = random() * 6.28;
      const out = 0.07 + random() * 0.14;
      b.add(headX - t * length - out * 0.6, Math.cos(a) * out, Math.sin(a) * out, 0.25, t * 11, 0.24 * t + 0.03, 0.5, 0.7);
    }
  } else if (family === 'orbiform') {
    // Nested shells around a heavy nucleus.
    const shells = 2 + Math.floor(f * 3);
    const outer = 0.45 + 0.3 * ext;
    b.cluster(random, 22, 0, 0, 0, 0.07, 0.07, 0.07, 0.3, 1.7);
    const spicules = 6 + Math.floor(s * 7);
    const forShells = b.room - spicules * 3;
    let weight = 0;
    for (let j = 0; j < shells; j++) weight += (j + 1) * (j + 1);
    for (let j = 0; j < shells; j++) {
      const radius = (outer * (j + 1)) / shells;
      const n = Math.floor((forShells * (j + 1) * (j + 1)) / weight);
      const lobes = 3 + j + Math.floor(s * 3);
      const phase = random() * 6.28;
      const turn = random() * 6.28;
      for (let i = 0; i < n; i++) {
        const [dx, dy, dz] = onSphere(i, n, turn);
        const r = radius * (1 + 0.07 * Math.sin(lobes * Math.atan2(dz, dx) + phase));
        // Neighbouring shells breathe against each other.
        b.add(dx * r, dy * r, dz * r, 0, j * 2 + Math.atan2(dz, dx), 0.02, j % 2 === 0 ? 1 : -1, j === shells - 1 ? 1.1 : 0.8);
      }
    }
    const turn = random() * 6.28;
    for (let i = 0; i < spicules; i++) {
      const [dx, dy, dz] = onSphere(i, spicules, turn);
      for (let k = 1; k <= 3; k++) {
        const r = outer * (1.04 + 0.1 * k);
        b.add(dx * r, dy * r, dz * r, 0.1 * k, i, 0.02 * k, 1, 0.75);
      }
    }
  } else {
    // Several cells held together by threads. The rear ones are dragged along.
    const cells = 4 + Math.floor(s * 4);
    const spread = 0.45 + 0.34 * ext;
    const centres: [number, number, number, number][] = [];
    const turn = random() * 6.28;
    for (let c = 0; c < cells; c++) {
      const [dx, dy, dz] = onSphere(c, cells, turn);
      const d = spread * (0.6 + 0.4 * random());
      centres.push([dx * d, dy * d * 0.6, dz * d, (1 - dx) / 2]);
    }
    b.cluster(random, 8, 0, 0, 0, 0.04, 0.04, 0.04, 0.15, 1.4);
    const threadPoints = 5;
    const forCells = b.room - cells * 2 * threadPoints;
    const perCell = Math.floor(forCells / cells);
    centres.forEach(([cx, cy, cz, rear], c) => {
      const radius = (0.1 + 0.07 * random()) * (1 + 0.25 * f);
      const drag = rear * 0.4;
      const t0 = random() * 6.28;
      for (let i = 0; i < perCell - 3; i++) {
        const [dx, dy, dz] = onSphere(i, perCell - 3, t0);
        b.add(cx + dx * radius, cy + dy * radius, cz + dz * radius, drag, c * 2.1, 0.05, 0.8, 1.0);
      }
      b.cluster(random, 3, cx, cy, cz, radius * 0.25, radius * 0.25, radius * 0.25, drag, 1.6);
      // Threads to the hub and to the next cell.
      const [nx, ny, nz, nrear] = centres[(c + 1) % cells];
      for (let k = 1; k <= threadPoints; k++) {
        const t = k / (threadPoints + 1);
        b.add(cx * t, cy * t, cz * t, drag * t, c * 2.1, 0.05 * t, 0.3, 0.6);
        b.add(cx + (nx - cx) * t, cy + (ny - cy) * t, cz + (nz - cz) * t, drag + (nrear * 0.4 - drag) * t, c * 2.1 + t, 0.05, 0.3, 0.6);
      }
    });
  }
  return b.finish(random);
}
