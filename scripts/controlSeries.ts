/**
 * Writes src/data/control.json: gene diversity over time with the remains
 * pull on and off, for the chart in the observatory. Same experiment as
 * `npm run control`, sampled along the way instead of only at the end.
 *
 *   npm run control:series
 */
import { writeFileSync } from 'node:fs';
import { DEFAULT_CONFIG, GENE_KEYS, createStepper, createWorld, type SimConfig, type World } from '../src/sim';

const TICKS = 30_000;
const EVERY = 1_000;
const SEEDS = [1, 2, 3, 4];

/** Mean standard deviation of the genes across the living population. */
export function diversity(world: World): number {
  const pop = world.organisms;
  if (pop.length === 0) return 0;
  let total = 0;
  for (const key of GENE_KEYS) {
    const mean = pop.reduce((acc, o) => acc + o.genome[key], 0) / pop.length;
    total += Math.sqrt(pop.reduce((acc, o) => acc + (o.genome[key] - mean) ** 2, 0) / pop.length);
  }
  return total / GENE_KEYS.length;
}

function series(config: SimConfig): number[][] {
  return SEEDS.map((seed) => {
    const world = createWorld(seed, config);
    const step = createStepper(config);
    const values = [diversity(world)];
    for (let t = 1; t <= TICKS; t++) {
      step(world);
      if (t % EVERY === 0) values.push(diversity(world));
    }
    return values;
  });
}

function summarise(runs: number[][]) {
  const n = runs[0].length;
  const round = (v: number) => Math.round(v * 1000) / 1000;
  return {
    mean: Array.from({ length: n }, (_, i) => round(runs.reduce((acc, r) => acc + r[i], 0) / runs.length)),
    min: Array.from({ length: n }, (_, i) => round(Math.min(...runs.map((r) => r[i])))),
    max: Array.from({ length: n }, (_, i) => round(Math.max(...runs.map((r) => r[i])))),
  };
}

const on = summarise(series(DEFAULT_CONFIG));
const off = summarise(series({ ...DEFAULT_CONFIG, remainsPull: 0 }));
const out = {
  ticks: Array.from({ length: on.mean.length }, (_, i) => i * EVERY),
  seeds: SEEDS,
  pull: DEFAULT_CONFIG.remainsPull,
  on,
  off,
};
writeFileSync(new URL('../src/data/control.json', import.meta.url), JSON.stringify(out) + '\n');
console.log(`wrote src/data/control.json  final diversity: on ${on.mean.at(-1)}  off ${off.mean.at(-1)}`);
