import control from '../data/control.json';
import type { World } from '../sim';
import type { SharedSpecimen, SharedStats } from './cloud';
import { Descendants, FAMILIES, TRACKED, type History } from './history';

/**
 * The observatory: four charts of what the world has been doing, drawn by
 * hand on canvas in the same palette as the world itself.
 *
 *   1. Species     how many bodies of each family, over time
 *   2. Drift       the population mean of five genes, over time
 *   3. Blood and ground   for every death: descendants left vs strangers rewritten
 *   4. Control     gene diversity with the remains pull on and off
 */

const INK = '#e3e2d8';
const DIM = '#69776e';
const RULE = '#222824';
const FAMILY_COLOR = ['#e3e2d8', '#96c6ba', '#c7ac77', '#69776e'];
const FAMILY_LABEL = ['Radial', 'Filament', 'Orbiform', 'Colonial'];
const GENE_COLOR = ['#e3e2d8', '#c7ac77', '#96c6ba', '#b45d42', '#b6cb94'];
const GENE_LABEL = ['Curiosity', 'Resilience', 'Sociality', 'Metabolism', 'Memory'];
const FONT = '10px ui-monospace, SFMono-Regular, Menlo, monospace';

export interface ObservatoryPanel {
  open(): void;
  close(): void;
  isOpen(): boolean;
  /** Called every frame; redraws about once a second while open. */
  update(world: World, history: History, mine: readonly number[]): void;
  /** Fills the shared-archive section. Pass null to hide it. */
  setShared(state: { stats: SharedStats; recent: SharedSpecimen[] } | 'loading' | 'unavailable' | null): void;
}

interface Plot {
  ctx: CanvasRenderingContext2D;
  /** Plot area in CSS pixels. */
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Sizes a canvas for the screen and returns the plot area inside its margins. */
function prepare(canvas: HTMLCanvasElement, right = 62): Plot {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  if (canvas.width !== Math.round(width * dpr)) {
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
  }
  const ctx = canvas.getContext('2d')!;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, width, height);
  ctx.font = FONT;
  ctx.lineJoin = 'round';
  return { ctx, x: 30, y: 6, w: width - 30 - right, h: height - 24 };
}

function frame(p: Plot, yLabels: [number, string][], xLabels: [number, string][]): void {
  const { ctx } = p;
  ctx.strokeStyle = RULE;
  ctx.fillStyle = DIM;
  ctx.lineWidth = 1;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'right';
  for (const [t, label] of yLabels) {
    const y = p.y + p.h * (1 - t);
    ctx.beginPath();
    ctx.moveTo(p.x, y);
    ctx.lineTo(p.x + p.w, y);
    ctx.stroke();
    ctx.fillText(label, p.x - 6, y);
  }
  ctx.textBaseline = 'top';
  for (const [t, label] of xLabels) {
    ctx.textAlign = t < 0.05 ? 'left' : t > 0.95 ? 'right' : 'center';
    ctx.fillText(label, p.x + p.w * t, p.y + p.h + 6);
  }
}

const ticksLabel = (tick: number) => (tick >= 1000 ? `${Math.round(tick / 1000)}k` : String(tick));

/** Labels at the right-hand end of lines, nudged apart so they never overlap. */
function endLabels(p: Plot, items: { y: number; text: string; color: string }[]): void {
  const sorted = [...items].sort((a, b) => a.y - b.y);
  for (let i = 1; i < sorted.length; i++) sorted[i].y = Math.max(sorted[i].y, sorted[i - 1].y + 11);
  const overflow = sorted.length ? sorted[sorted.length - 1].y - (p.y + p.h) : 0;
  if (overflow > 0) for (const s of sorted) s.y -= overflow;
  p.ctx.textAlign = 'left';
  p.ctx.textBaseline = 'middle';
  for (const s of sorted) {
    p.ctx.fillStyle = s.color;
    p.ctx.fillText(s.text, p.x + p.w + 6, s.y);
  }
}

function drawSpecies(canvas: HTMLCanvasElement, history: History): void {
  const p = prepare(canvas, 92);
  const samples = history.samples;
  if (samples.length < 2) return;
  const t0 = samples[0].tick;
  const t1 = samples[samples.length - 1].tick;
  const peak = Math.max(10, ...samples.map((s) => s.families.reduce((a, b) => a + b, 0)));
  const top = Math.ceil(peak / 50) * 50;
  frame(
    p,
    [[0, '0'], [0.5, String(top / 2)], [1, String(top)]],
    [[0, ticksLabel(t0)], [1, `${ticksLabel(t1)} ticks`]],
  );
  const X = (tick: number) => p.x + ((tick - t0) / (t1 - t0)) * p.w;
  const Y = (v: number) => p.y + p.h * (1 - v / top);

  // Stacked from the bottom: each family's band sits on the ones before it.
  const base = samples.map(() => 0);
  const labels: { y: number; text: string; color: string }[] = [];
  FAMILIES.forEach((_, f) => {
    const upper = samples.map((s, i) => base[i] + s.families[f]);
    p.ctx.beginPath();
    samples.forEach((s, i) => (i === 0 ? p.ctx.moveTo(X(s.tick), Y(upper[i])) : p.ctx.lineTo(X(s.tick), Y(upper[i]))));
    for (let i = samples.length - 1; i >= 0; i--) p.ctx.lineTo(X(samples[i].tick), Y(base[i]));
    p.ctx.closePath();
    p.ctx.globalAlpha = 0.72;
    p.ctx.fillStyle = FAMILY_COLOR[f];
    p.ctx.fill();
    p.ctx.globalAlpha = 1;
    const last = samples.length - 1;
    labels.push({
      y: Y((upper[last] + base[last]) / 2),
      text: `${FAMILY_LABEL[f]} ${samples[last].families[f]}`,
      color: FAMILY_COLOR[f],
    });
    upper.forEach((v, i) => (base[i] = v));
  });
  endLabels(p, labels);
}

function drawDrift(canvas: HTMLCanvasElement, history: History): void {
  const p = prepare(canvas, 80);
  const samples = history.samples;
  if (samples.length < 2) return;
  const t0 = samples[0].tick;
  const t1 = samples[samples.length - 1].tick;
  frame(p, [[0, '0'], [0.5, '.5'], [1, '1']], [[0, ticksLabel(t0)], [1, `${ticksLabel(t1)} ticks`]]);
  const X = (tick: number) => p.x + ((tick - t0) / (t1 - t0)) * p.w;
  const Y = (v: number) => p.y + p.h * (1 - v);
  const labels: { y: number; text: string; color: string }[] = [];
  TRACKED.forEach((_, g) => {
    p.ctx.strokeStyle = GENE_COLOR[g];
    p.ctx.lineWidth = 1.4;
    p.ctx.beginPath();
    samples.forEach((s, i) => (i === 0 ? p.ctx.moveTo(X(s.tick), Y(s.genes[g])) : p.ctx.lineTo(X(s.tick), Y(s.genes[g]))));
    p.ctx.stroke();
    labels.push({ y: Y(samples[samples.length - 1].genes[g]), text: GENE_LABEL[g], color: GENE_COLOR[g] });
  });
  endLabels(p, labels);
}

/** Returns the sentence that goes under the chart. */
function drawBloodAndGround(
  canvas: HTMLCanvasElement,
  world: World,
  descendants: Descendants,
  mine: readonly number[],
): string {
  const p = prepare(canvas, 12);
  const dead = world.remains;
  if (dead.length === 0) return 'No one has died yet.';
  let maxX = 4;
  let maxY = 4;
  for (const r of dead) {
    maxX = Math.max(maxX, descendants.of(r.id));
    maxY = Math.max(maxY, r.influence);
  }
  // Square-root axes: most of the dead sit near zero, a few are far out.
  const sx = (v: number) => Math.sqrt(v / maxX);
  const sy = (v: number) => Math.sqrt(v / maxY);
  frame(
    p,
    [[0, '0'], [sy(maxY / 4), String(Math.round(maxY / 4))], [1, String(maxY)]],
    [[0, '0'], [sx(maxX / 4), String(Math.round(maxX / 4))], [1, `${maxX} descendants`]],
  );

  let throughGround = 0;
  let neither = 0;
  const own = new Set(mine);
  p.ctx.fillStyle = '#c7ac77';
  for (const r of dead) {
    const d = descendants.of(r.id);
    if (r.influence > d) throughGround++;
    if (r.influence === 0 && d === 0) neither++;
    if (own.has(r.id)) continue;
    // Counts are whole numbers, so dots would pile up exactly on each other.
    // Each is nudged by a small amount fixed by its id.
    const jx = (((r.id * 7919) % 100) / 100 - 0.5) * 5;
    const jy = (((r.id * 104729) % 100) / 100 - 0.5) * 5;
    p.ctx.globalAlpha = 0.4;
    p.ctx.beginPath();
    p.ctx.arc(p.x + sx(d) * p.w + jx, p.y + p.h * (1 - sy(r.influence)) + jy, 1.8, 0, Math.PI * 2);
    p.ctx.fill();
  }
  // The visitor's own dead, ringed so they can be found.
  p.ctx.globalAlpha = 1;
  p.ctx.strokeStyle = INK;
  p.ctx.lineWidth = 1.2;
  for (const r of dead) {
    if (!own.has(r.id)) continue;
    p.ctx.beginPath();
    p.ctx.arc(p.x + sx(descendants.of(r.id)) * p.w, p.y + p.h * (1 - sy(r.influence)), 4.5, 0, Math.PI * 2);
    p.ctx.stroke();
  }
  // Rotated label for the vertical axis.
  p.ctx.save();
  p.ctx.translate(8, p.y + p.h / 2);
  p.ctx.rotate(-Math.PI / 2);
  p.ctx.fillStyle = DIM;
  p.ctx.textAlign = 'center';
  p.ctx.textBaseline = 'middle';
  p.ctx.fillText('strangers rewritten', 0, 0);
  p.ctx.restore();

  const share = Math.round((throughGround / dead.length) * 100);
  return `Of ${dead.length.toLocaleString('en-US')} dead, ${share}% changed more strangers through the ground than they left descendants. ${neither.toLocaleString('en-US')} left nothing at all.`;
}

function drawControl(canvas: HTMLCanvasElement, history: History): void {
  const p = prepare(canvas, 80);
  const ticks = control.ticks;
  const t1 = ticks[ticks.length - 1];
  const top = 0.3;
  frame(p, [[0, '0'], [0.5, '.15'], [1, '.3']], [[0, '0'], [1, `${ticksLabel(t1)} ticks`]]);
  const X = (tick: number) => p.x + (tick / t1) * p.w;
  const Y = (v: number) => p.y + p.h * (1 - Math.min(v, top) / top);

  const series: [typeof control.on, string, string][] = [
    [control.off, DIM, 'pull off'],
    [control.on, '#c7ac77', 'pull on'],
  ];
  const labels: { y: number; text: string; color: string }[] = [];
  for (const [data, color, text] of series) {
    // The band is the range across seeds; the line is their mean.
    p.ctx.fillStyle = color;
    p.ctx.globalAlpha = 0.18;
    p.ctx.beginPath();
    ticks.forEach((t, i) => (i === 0 ? p.ctx.moveTo(X(t), Y(data.max[i])) : p.ctx.lineTo(X(t), Y(data.max[i]))));
    for (let i = ticks.length - 1; i >= 0; i--) p.ctx.lineTo(X(ticks[i]), Y(data.min[i]));
    p.ctx.closePath();
    p.ctx.fill();
    p.ctx.globalAlpha = 1;
    p.ctx.strokeStyle = color;
    p.ctx.lineWidth = 1.5;
    p.ctx.beginPath();
    ticks.forEach((t, i) => (i === 0 ? p.ctx.moveTo(X(t), Y(data.mean[i])) : p.ctx.lineTo(X(t), Y(data.mean[i]))));
    p.ctx.stroke();
    labels.push({ y: Y(data.mean[data.mean.length - 1]), text, color });
  }

  // This world, as far as it has got, over the top.
  const live = history.samples.filter((s) => s.tick <= t1);
  if (live.length > 1) {
    p.ctx.strokeStyle = INK;
    p.ctx.lineWidth = 1.2;
    p.ctx.setLineDash([3, 3]);
    p.ctx.beginPath();
    live.forEach((s, i) => (i === 0 ? p.ctx.moveTo(X(s.tick), Y(s.diversity)) : p.ctx.lineTo(X(s.tick), Y(s.diversity))));
    p.ctx.stroke();
    p.ctx.setLineDash([]);
    labels.push({ y: Y(live[live.length - 1].diversity), text: 'this world', color: INK });
  }
  endLabels(p, labels);
}

export function createObservatoryPanel(root: HTMLElement, onClose: () => void): ObservatoryPanel {
  root.innerHTML = `
    <button class="close" data-action="close" aria-label="Close">×</button>
    <div class="panel-title">OBSERVATORY <span>/ WHAT THE WORLD HAS BEEN DOING</span></div>

    <div class="chart-title">SPECIES</div>
    <p class="chart-note">Living bodies of each body plan. A plan is inherited, so a band that thins is a line dying out.</p>
    <canvas class="chart" data-chart="species"></canvas>

    <div class="chart-title">DRIFT</div>
    <p class="chart-note">Population mean of five genes. Nobody steers these; they move because genes change who survives.</p>
    <canvas class="chart" data-chart="drift"></canvas>

    <div class="chart-title">BLOOD AND GROUND</div>
    <p class="chart-note">One dot per death. Across: descendants it left. Up: strangers its remains rewrote.</p>
    <canvas class="chart tall" data-chart="blood"></canvas>
    <p class="chart-finding" data-finding="blood"></p>

    <div class="chart-title">CONTROL</div>
    <p class="chart-note">Gene diversity with the remains pull on and off: mean and range of ${control.seeds.length} worlds, run ahead of time by <code>npm run control:series</code>. Dashed: this world.</p>
    <canvas class="chart" data-chart="control"></canvas>
    <p class="chart-finding">With the pull on, diversity settles near ${control.on.mean.at(-1)}; with it off, near ${control.off.mean.at(-1)}. The dead make the living more alike.</p>

    <div class="shared" data-shared></div>
  `;
  const canvas = (name: string) => root.querySelector<HTMLCanvasElement>(`[data-chart="${name}"]`)!;
  const finding = root.querySelector<HTMLParagraphElement>('[data-finding="blood"]')!;
  const descendants = new Descendants();
  let lastDraw = -Infinity;

  root.addEventListener('click', (e) => {
    if ((e.target as HTMLElement).closest('[data-action="close"]')) {
      panel.close();
      onClose();
    }
  });

  const shared = root.querySelector<HTMLDivElement>('[data-shared]')!;
  const panel: ObservatoryPanel = {
    setShared(state) {
      if (state === null) {
        shared.innerHTML = '';
        return;
      }
      const head = '<div class="chart-title">SHARED ARCHIVE</div>';
      if (state === 'loading' || state === 'unavailable') {
        shared.innerHTML = `${head}<p class="chart-note">${
          state === 'loading'
            ? 'Asking the archive. It may take up to a minute to wake.'
            : 'The shared archive is not reachable right now. Everything else works without it.'
        }</p>`;
        return;
      }
      const { stats, recent } = state;
      const n = (v: number) => v.toLocaleString('en-US');
      shared.innerHTML = `${head}
        <p class="chart-note">Lifeforms written by visitors, kept after their deaths, from every world.</p>
        <dl class="facts">
          <div><dt>Specimens filed</dt><dd>${n(stats.specimens)}</dd></div>
          <div><dt>Worlds</dt><dd>${n(stats.worlds)}</dd></div>
          <div><dt>Descendants left</dt><dd>${n(stats.descendants)}</dd></div>
          <div class="memory"><dt>Strangers rewritten</dt><dd>${n(stats.strangersRewritten)}</dd></div>
        </dl>
        <div class="lineage">${
          recent.length
            ? recent
                .map((s) => `<a class="dead" href="#/shared/${s.id}">S-${String(s.id).padStart(4, '0')}</a>`)
                .join(' ')
            : '<span class="dim">Nothing filed yet. The first lifeform you create and outlive will be.</span>'
        }</div>`;
    },
    open() {
      root.hidden = false;
      lastDraw = -Infinity;
    },
    close() {
      root.hidden = true;
    },
    isOpen: () => !root.hidden,
    update(world, history, mine) {
      if (root.hidden) return;
      const now = performance.now();
      if (now - lastDraw < 1000) return;
      lastDraw = now;
      descendants.update(world);
      drawSpecies(canvas('species'), history);
      drawDrift(canvas('drift'), history);
      finding.textContent = drawBloodAndGround(canvas('blood'), world, descendants, mine);
      drawControl(canvas('control'), history);
    },
  };
  return panel;
}
