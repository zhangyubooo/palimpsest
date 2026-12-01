import { familyOf, type Family } from '../render/morphology';
import { GENE_KEYS, type World } from '../sim';

/**
 * The world's statistics over time, for the observatory. Sampled from the
 * world; never fed back into it. Saved with the world so the charts survive
 * a reload.
 */
export const FAMILIES: Family[] = ['radial', 'filament', 'orbiform', 'colonial'];
/** Genes whose population mean is tracked. */
export const TRACKED = ['curiosity', 'resilience', 'sociality', 'metabolism', 'traceAffinity'] as const;

export interface Sample {
  tick: number;
  /** Living bodies of each family, in FAMILIES order. */
  families: number[];
  /** Population mean of each gene, in TRACKED order. */
  genes: number[];
  /** Mean standard deviation of all genes. */
  diversity: number;
}

export interface History {
  /** Ticks between samples. Doubles whenever the list is thinned. */
  every: number;
  samples: Sample[];
}

const MAX_SAMPLES = 360;

export function newHistory(): History {
  return { every: 100, samples: [] };
}

export function diversityOf(world: World): number {
  const pop = world.organisms;
  if (pop.length === 0) return 0;
  let total = 0;
  for (const key of GENE_KEYS) {
    const mean = pop.reduce((acc, o) => acc + o.genome[key], 0) / pop.length;
    total += Math.sqrt(pop.reduce((acc, o) => acc + (o.genome[key] - mean) ** 2, 0) / pop.length);
  }
  return total / GENE_KEYS.length;
}

/** Takes a sample if enough ticks have passed since the last one. */
export function record(history: History, world: World): void {
  const last = history.samples.at(-1);
  if (last && world.tick - last.tick < history.every) return;

  const families = FAMILIES.map(() => 0);
  const genes = TRACKED.map(() => 0);
  for (const o of world.organisms) {
    families[FAMILIES.indexOf(familyOf(o.genome))]++;
    TRACKED.forEach((key, i) => (genes[i] += o.genome[key]));
  }
  const n = Math.max(1, world.organisms.length);
  history.samples.push({
    tick: world.tick,
    families,
    genes: genes.map((g) => g / n),
    diversity: diversityOf(world),
  });

  // Keep the list short: when it is full, drop every other sample and slow down.
  if (history.samples.length > MAX_SAMPLES) {
    history.samples = history.samples.filter((_, i) => i % 2 === 0);
    history.every *= 2;
  }
}

/**
 * How many descendants every id has, living or dead. Built by walking each
 * id's line of parents once, and extended as new ids are born.
 */
export class Descendants {
  private counts: number[] = [];
  private counted = 1;
  private world: World | null = null;

  update(world: World): void {
    if (world !== this.world || world.nextId < this.counted) {
      this.world = world;
      this.counts = [];
      this.counted = 1;
    }
    for (; this.counted < world.nextId; this.counted++) {
      let ancestor = world.parents[this.counted] ?? 0;
      while (ancestor > 0) {
        this.counts[ancestor] = (this.counts[ancestor] ?? 0) + 1;
        ancestor = world.parents[ancestor] ?? 0;
      }
    }
  }

  of(id: number): number {
    return this.counts[id] ?? 0;
  }
}
